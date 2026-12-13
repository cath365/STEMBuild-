// Finds the driving robot in a Workshop assembly and works out what its physics needs from the CAD:
// which bodies move together, where they weigh, where each wheel touches the floor and which way
// each motor drives it. Nothing is assumed about how the learner built it: a motor wired or mounted
// the other way round drives the other way round.
//
// Weights: bought parts as in STEMBuild's engineering library (design/engineering.ts: typical weights,
// TT motor 30.6 g from Adafruit 3777); printed parts as solid PLA, 1.24 g/cm³ (hollow infill is lighter).
// Each part's weight is taken at the middle of its box.

import type { MeshData } from "@/lib/workshop/cad";
import { STOCK_BY_ID } from "@/lib/workshop/catalog";
import type { Vec } from "@/lib/workshop/fit";
import { apply, axisVec, mul, posedBodies, rotateVec, worldBounds, type LocalBox, type Pose } from "@/lib/workshop/kinematics";
import type { Body, WorkshopProject } from "@/lib/workshop/project";
import { supportLoads, type RoverSpec, type RoverWheel } from "./rover";

const WEIGHT_G: Record<string, number> = {
  "kit-uno": 25, "arduino-uno": 25, "arduino-nano": 7, "kit-l298n": 30, l298n: 30, "kit-hcsr04": 9, "hc-sr04": 9, "kit-battery": 110, "battery-4aa": 110,
  "kit-motor": 30.6, "tt-motor": 30.6, "kit-wheel": 35, "kit-caster": 10, "kit-servo": 9, sg90: 9, "m3-screw-10": 0.8, "test-object": 100,
};
const PLA = 1.24e-3;            // g per mm³
const UNKNOWN = 0.5e-3;         // g per mm³ of box, for parts with no listed weight
/** Rubber tyre on a smooth floor, and a ball caster rolling and scraping along: typical values, not measured. */
export const TYRE_GRIP = 0.7, CASTER_DRAG = 0.1;
/** How far the robot's supports may differ in height and still count as standing on the floor, mm. */
const LEVEL_MM = 3;

export type Meshes = Record<string, { result?: { mesh: MeshData; volume?: number; bbox?: { min: Vec; max: Vec } } } | undefined>;
/** Outline of something seen from above, in world mm. */
export type Footprint = { id: string; points: [number, number][]; z: [number, number] };
export type Robot = {
  spec: RoverSpec;
  /** Every body that moves with the robot. */
  bodies: Set<string>;
  /** Centre of mass on the floor plan (mm) and heading (rad) as placed in the project; the robot's forward is towards its sensor, or away from its caster. */
  centre: [number, number]; heading: number;
  /** How far the assembly must move down for its wheels to touch the floor, mm. */
  drop: number;
  outline: Footprint[];
  massG: number;
  /** Parts whose weight is only guessed from their size. */
  guessed: string[];
};
export type RobotResult = { robot: Robot | null; /** Why it cannot drive, or what to check, in plain words. */ problems: string[]; /** Its two driven wheels, once they can be placed (even when something else is still wrong). */ wheels?: RoverWheel[] };

const boxOf = (b: Body, meshes: Meshes): LocalBox | null => (b.kind === "stock" ? { min: [0, 0, 0], max: STOCK_BY_ID[b.stockId].size } : meshes[b.partId]?.result?.bbox ?? null);
/** Convex hull (Andrew's monotone chain), anticlockwise. */
function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => { const h: [number, number][] = []; for (const q of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half([...p].reverse())];
}
/** What a body covers on the floor plan: the shadow of its (turned) box. */
export function footprint(b: Body, pose: Pose, meshes: Meshes): Footprint | null {
  const box = boxOf(b, meshes);
  if (!box) return null;
  const pts: Vec[] = [];
  for (const x of [box.min[0], box.max[0]]) for (const y of [box.min[1], box.max[1]]) for (const z of [box.min[2], box.max[2]]) pts.push(apply(pose, [x, y, z]));
  const zs = pts.map((p) => p[2]);
  return { id: b.id, points: hull(pts.map((p) => [p[0], p[1]])), z: [Math.min(...zs), Math.max(...zs)] };
}

const isWheel = (b: Body | undefined) => b?.kind === "stock" && b.stockId === "kit-wheel";
/** Joints that make a wheel turn with a motor. */
const wheelJoints = (p: WorkshopProject) => p.joints.filter((j) => j.type === "revolute" && j.drive?.kind === "motor-speed" && isWheel(p.bodies.find((b) => b.id === j.child)));
/** Is there anything here that could be a driving robot? */
export const looksLikeRobot = (p: WorkshopProject) => wheelJoints(p).length > 0;

export function findRobot(p: WorkshopProject, meshes: Meshes): RobotResult {
  const joints = wheelJoints(p);
  if (joints.length !== 2) return { robot: null, problems: [joints.length ? `This simulation drives robots with exactly two motor-driven wheels; this one has ${joints.length}.` : "No wheel is driven by a motor yet. In Assemble, select a wheel on a motor’s shaft and choose the motor under Joint → Driven by."] };
  const name = (id: string) => p.bodies.find((b) => b.id === id)?.name ?? id;
  // Everything joined to the wheels, directly or through other parts.
  const bodies = new Set([joints[0].child]);
  for (let grew = true; grew;) { grew = false; for (const j of p.joints) if (bodies.has(j.parent) !== bodies.has(j.child)) { bodies.add(j.parent); bodies.add(j.child); grew = true; } }
  if (!bodies.has(joints[1].child)) return { robot: null, problems: [`${name(joints[0].child)} and ${name(joints[1].child)} are not joined to one robot. Fasten both motors to the same chassis.`] };
  const problems: string[] = [], guessed: string[] = [];
  const poses = posedBodies(p);

  // Wheels: centre, axle direction, and the way the motor rolls it along.
  const R = STOCK_BY_ID["kit-wheel"].size[0] / 2;
  const at = joints.map((j) => {
    const size = STOCK_BY_ID["kit-wheel"].size, wheel = poses.get(j.child)!;
    const axle = rotateVec(poses.get(j.parent)!, axisVec(j.axis));
    // Turning by +1 about the axle, with the bottom of the wheel held by the floor, moves the robot along axle × up.
    return { j, centre: apply(wheel, [size[0] / 2, size[1] / 2, size[2] / 2]), axle, roll: [axle[1], -axle[0]] as [number, number], sign: j.drive!.sign ?? 1 };
  });
  for (const w of at) if (Math.abs(w.axle[2]) > 0.05) problems.push(`${name(w.j.child)} is not upright: its axle must be level.`);
  if (Math.abs(at[0].roll[0] * at[1].roll[1] - at[0].roll[1] * at[1].roll[0]) > 0.05) problems.push("The two wheels do not point the same way.");
  const low = at.map((w) => w.centre[2] - R), drop = Math.min(...low);
  if (Math.abs(low[0] - low[1]) > LEVEL_MM) problems.push(`The wheels are at different heights (${Math.abs(low[0] - low[1]).toFixed(0)} mm apart), so the robot would lean.`);

  // Weight, its middle, and the outline from above.
  let m = 0, mx = 0, my = 0, inertia = 0;
  const masses: { g: number; x: number; y: number; own: number }[] = [], outline: Footprint[] = [];
  for (const b of p.bodies) {
    if (!bodies.has(b.id)) continue;
    const box = boxOf(b, meshes), pose = poses.get(b.id)!;
    if (!box) { problems.push(`${b.name} is still being built: try again in a moment.`); continue; }
    const size = [0, 1, 2].map((i) => box.max[i] - box.min[i]), volume = size[0] * size[1] * size[2];
    let g: number;
    if (b.kind === "custom") g = (meshes[b.partId]?.result?.volume ?? volume) * PLA;
    else if (WEIGHT_G[b.stockId] !== undefined) g = WEIGHT_G[b.stockId];
    else { g = volume * UNKNOWN; guessed.push(b.name); }
    const c = apply(pose, [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2) as Vec), w = worldBounds(pose, box);
    masses.push({ g, x: c[0], y: c[1], own: ((w.max[0] - w.min[0]) ** 2 + (w.max[1] - w.min[1]) ** 2) / 12 });
    m += g; mx += g * c[0]; my += g * c[1];
    const f = footprint(b, pose, meshes);
    if (f) outline.push(f);
  }
  if (!m) return { robot: null, problems };
  const centre: [number, number] = [mx / m, my / m];
  for (const q of masses) inertia += q.g * (q.own + (q.x - centre[0]) ** 2 + (q.y - centre[1]) ** 2);

  // The third point it stands on.
  const casters = p.bodies.filter((b) => bodies.has(b.id) && b.kind === "stock" && b.stockId === "kit-caster");
  if (casters.length !== 1) return { robot: null, problems: [...problems, casters.length ? `This simulation needs exactly one ball caster; this robot has ${casters.length}.` : "The robot has only its two wheels to stand on and would tip over. Fasten a ball caster (Mechanical → Ball caster) under the chassis."] };
  const size = STOCK_BY_ID["kit-caster"].size, foot = apply(poses.get(casters[0].id)!, [size[0] / 2, size[1] / 2, 0]);
  if (Math.abs(foot[2] - drop) > LEVEL_MM) problems.push(`The caster is ${Math.abs(foot[2] - drop).toFixed(0)} mm ${foot[2] > drop ? "above" : "below"} the bottom of the wheels, so the robot does not stand level.`);

  // Forwards: along the wheels, towards the distance sensor if it has one, otherwise away from the caster.
  const mid = [(at[0].centre[0] + at[1].centre[0]) / 2, (at[0].centre[1] + at[1].centre[1]) / 2];
  const eye = p.bodies.find((b) => bodies.has(b.id) && b.kind === "stock" && STOCK_BY_ID[b.stockId].studio === "ultrasonic");
  const eyeSize = eye?.kind === "stock" ? STOCK_BY_ID[eye.stockId].size : null;
  const e = eye && eyeSize ? apply(poses.get(eye.id)!, [eyeSize[0] / 2, eyeSize[1] / 2, eyeSize[2] / 2]) : null;
  const want = e ? [e[0] - mid[0], e[1] - mid[1]] : [mid[0] - foot[0], mid[1] - foot[1]];
  let f: [number, number] = at[0].roll;
  if (f[0] * want[0] + f[1] * want[1] < 0) f = [-f[0], -f[1]];
  const heading = Math.atan2(f[1], f[0]);
  const local = (x: number, y: number) => { const dx = (x - centre[0]) / 1000, dy = (y - centre[1]) / 1000; return { x: dx * f[0] + dy * f[1], y: -dx * f[1] + dy * f[0] }; };
  const wheels: RoverWheel[] = at.map((w) => ({ motor: w.j.drive!.studioPartId, ...local(w.centre[0], w.centre[1]), sign: (Math.sign(w.roll[0] * f[0] + w.roll[1] * f[1]) * w.sign || 1) as 1 | -1 }));
  if (wheels[0].motor === wheels[1].motor) problems.push("Both wheels are driven by the same motor. Give each wheel its own.");
  const spec: RoverSpec = { mass: m / 1000, yawInertia: inertia * 1e-9, wheelRadius: R / 1000, wheels, caster: local(foot[0], foot[1]), tyreGrip: TYRE_GRIP, casterDrag: CASTER_DRAG };
  if (!supportLoads(spec)) problems.push("The robot would tip over: its weight is not between its two wheels and its caster. Move the heavy parts (the battery) towards the middle.");
  const robot: Robot = { spec, bodies, centre, heading, drop, outline, massG: m, guessed };
  // Loose parts lying on the robot would fall off.
  const inside = new Set<string>();
  for (const b of p.bodies) { if (bodies.has(b.id)) continue; const q = footprint(b, poses.get(b.id)!, meshes); if (q && outline.some((o) => overlap(o.points, q.points) && q.z[0] < Math.max(...outline.map((x) => x.z[1])) + 5)) inside.add(b.name); }
  for (const n of inside) problems.push(`${n} touches the robot but is not fastened to it. Fasten it (Assemble → Fasten), or move it away.`);
  return { robot: problems.length ? null : robot, problems, wheels };
}
/** Do two convex outlines overlap? (Separating axis.) */
export function overlap(a: [number, number][], b: [number, number][]) {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length], nx = y2 - y1, ny = x1 - x2;
    const span = (q: [number, number][]) => { const d = q.map((v) => v[0] * nx + v[1] * ny); return [Math.min(...d), Math.max(...d)]; };
    const [a0, a1] = span(a), [b0, b1] = span(b);
    if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
  }
  return true;
}

/** Turn about the point (cx, cy) and slide, on the floor: how a driven body is moved from where it was placed. */
export type Motion = { cx: number; cy: number; turn: number; dx: number; dy: number; dz: number };
export const STILL: Motion = { cx: 0, cy: 0, turn: 0, dx: 0, dy: 0, dz: 0 };
export function motionPose(m: Motion): Pose {
  const c = Math.cos(m.turn), s = Math.sin(m.turn);
  return { r: [c, -s, 0, s, c, 0, 0, 0, 1], t: [m.cx + m.dx - c * m.cx + s * m.cy, m.cy + m.dy - s * m.cx - c * m.cy, m.dz] };
}
/** Poses of the assembly with the robot and the loose obstacles where the arena has moved them. */
export function drivenPoses(poses: Map<string, Pose>, robot: Robot, motion: Motion, moved: Record<string, Motion>): Map<string, Pose> {
  const out = new Map(poses), R = motionPose(motion);
  for (const id of robot.bodies) { const q = poses.get(id); if (q) out.set(id, mul(R, q)); }
  for (const [id, m] of Object.entries(moved)) { const q = poses.get(id); if (q) out.set(id, mul(motionPose(m), q)); }
  return out;
}
