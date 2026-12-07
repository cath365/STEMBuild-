// Assembly kinematics: where every body really is, given its placed transform and the joints that
// move it. A revolute joint turns its child (and everything attached to the child) about the joint's
// pivot and axis; a prismatic joint slides it along the axis; a fixed joint carries it with its parent.
// The same poses feed the 3D view, the fit check and the interference check, so they always agree.

import { toWorld, type Transform, type Vec } from "./fit";
import type { Joint, WorkshopProject } from "./project";

/** Rigid transform: rotation (3×3, row-major) and translation. */
export type Pose = { r: number[]; t: Vec };

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const IDENTITY: Pose = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

/** The pose of a placed transform (about X, then Y, then Z: exactly as toWorld). */
export function poseOf(t: Transform): Pose {
  const [cx, cy, cz] = t.rot.map((d) => Math.cos(rad(d))), [sx, sy, sz] = t.rot.map((d) => Math.sin(rad(d)));
  // R = Rz · Ry · Rx
  return { r: [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ], t: [...t.pos] as Vec };
}
export function apply(p: Pose, v: Vec): Vec {
  const r = p.r;
  return [r[0] * v[0] + r[1] * v[1] + r[2] * v[2] + p.t[0], r[3] * v[0] + r[4] * v[1] + r[5] * v[2] + p.t[1], r[6] * v[0] + r[7] * v[1] + r[8] * v[2] + p.t[2]];
}
export function rotateVec(p: Pose, v: Vec): Vec { return apply({ r: p.r, t: [0, 0, 0] }, v); }
/** a ∘ b: first b, then a. */
export function mul(a: Pose, b: Pose): Pose {
  const r: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(a.r[i * 3] * b.r[j] + a.r[i * 3 + 1] * b.r[3 + j] + a.r[i * 3 + 2] * b.r[6 + j]);
  return { r, t: apply(a, b.t) };
}
export function invert(p: Pose): Pose {
  const r = [p.r[0], p.r[3], p.r[6], p.r[1], p.r[4], p.r[7], p.r[2], p.r[5], p.r[8]];
  const t = rotateVec({ r, t: [0, 0, 0] }, p.t);
  return { r, t: [-t[0], -t[1], -t[2]] };
}
/** Back to a placed transform (degrees about X, then Y, then Z). */
export function toTransform(p: Pose): Transform {
  const r = p.r;
  const sy = Math.max(-1, Math.min(1, -r[6]));
  const ry = Math.asin(sy);
  let rx: number, rz: number;
  if (Math.abs(sy) < 0.999999) { rx = Math.atan2(r[7], r[8]); rz = Math.atan2(r[3], r[0]); }
  else { rx = Math.atan2(-r[5], r[4]); rz = 0; }   // gimbal lock: put all of it into X
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  return { pos: p.t.map(round) as Vec, rot: [round(deg(rx)), round(deg(ry)), round(deg(rz))] };
}
const AXIS: Record<"x" | "y" | "z", Vec> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
/** Rotation by `angle` degrees about a line through `origin` along `axis` (Rodrigues). */
export function rotationAbout(origin: Vec, axis: Vec, angle: number): Pose {
  const n = Math.hypot(...axis), [x, y, z] = axis.map((v) => v / n), c = Math.cos(rad(angle)), s = Math.sin(rad(angle)), C = 1 - c;
  const r = [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
  const ro = rotateVec({ r, t: [0, 0, 0] }, origin);
  return { r, t: [origin[0] - ro[0], origin[1] - ro[1], origin[2] - ro[2]] };
}

/** What a joint does at a value, in its parent body's own coordinates (where its pivot and axis are defined). */
export function jointMotion(j: Joint, value = j.value): Pose {
  if (j.type === "revolute") return rotationAbout(j.origin, AXIS[j.axis], value);
  if (j.type === "prismatic") { const a = AXIS[j.axis]; return { r: IDENTITY.r, t: [a[0] * value, a[1] * value, a[2] * value] }; }
  return IDENTITY;
}

/**
 * Every body's actual pose. A jointed body keeps the place relative to its parent it had when placed,
 * moved by the joint about the joint's pivot (defined in the parent's coordinates). So moving or turning
 * the parent carries the whole mechanism, and chains compose (a gripper on an arm on a turntable).
 * A body is the child of at most one joint (the first one).
 */
export function posedBodies(p: WorkshopProject, values: Record<string, number> = {}): Map<string, Pose> {
  const byChild = new Map<string, Joint>();
  for (const j of p.joints) if (!byChild.has(j.child)) byChild.set(j.child, j);
  const base = new Map(p.bodies.map((b) => [b.id, poseOf(b.t)]));
  const out = new Map<string, Pose>();
  const visiting = new Set<string>();
  function resolve(id: string): Pose {
    const done = out.get(id);
    if (done) return done;
    const b = base.get(id)!;
    const j = byChild.get(id);
    if (!j || visiting.has(id) || !base.has(j.parent)) { out.set(id, b); return b; }
    visiting.add(id);
    const v = values[j.id] ?? j.value;
    // child = posed(parent) ∘ joint(value) ∘ (where the child sits in the parent's coordinates)
    const pose = mul(resolve(j.parent), mul(jointMotion(j, v), mul(invert(base.get(j.parent)!), b)));
    visiting.delete(id);
    out.set(id, pose);
    return pose;
  }
  for (const b of p.bodies) resolve(b.id);
  return out;
}

/** Move body B (keeping its rotation) so its local point `local` lands on the world point `target`. */
export function snapTo(t: Transform, local: Vec, target: Vec): Transform {
  const w = toWorld(t, local);
  return { pos: [t.pos[0] + target[0] - w[0], t.pos[1] + target[1] - w[1], t.pos[2] + target[2] - w[2]], rot: [...t.rot] as Vec };
}
/** Angle in degrees between two axis directions, ignoring sign (a screw goes through either way). */
export function axisAngle(a: Vec, b: Vec) {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b));
  return deg(Math.acos(Math.min(1, d)));
}
export const axisVec = (a: "x" | "y" | "z") => AXIS[a];

/** Bodies attached below `id` through joints (children, grandchildren, …). */
export function descendants(p: WorkshopProject, id: string): string[] {
  const out: string[] = [];
  const walk = (parent: string) => { for (const j of p.joints) if (j.parent === parent && !out.includes(j.child) && j.child !== id) { out.push(j.child); walk(j.child); } };
  walk(id);
  return out;
}
/** Place body `id` at `t`; everything jointed below it moves with it, keeping the mechanism intact. */
export function moveBody(p: WorkshopProject, id: string, t: Transform): WorkshopProject["bodies"] {
  const body = p.bodies.find((b) => b.id === id);
  if (!body) return p.bodies;
  const delta = mul(poseOf(t), invert(poseOf(body.t)));
  const carried = new Set(descendants(p, id));
  return p.bodies.map((b) => (b.id === id ? { ...b, t } : carried.has(b.id) ? { ...b, t: toTransform(mul(delta, poseOf(b.t))) } : b));
}

export type LocalBox = { min: Vec; max: Vec };
/** World-space bounding box of a body's local box in a pose (its 8 corners). */
export function worldBounds(pose: Pose, box: LocalBox): LocalBox {
  const lo: Vec = [Infinity, Infinity, Infinity], hi: Vec = [-Infinity, -Infinity, -Infinity];
  for (const x of [box.min[0], box.max[0]]) for (const y of [box.min[1], box.max[1]]) for (const z of [box.min[2], box.max[2]]) {
    const w = apply(pose, [x, y, z]);
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], w[i]); hi[i] = Math.max(hi[i], w[i]); }
  }
  return { min: lo, max: hi };
}
/**
 * Where to put a new part so it is visible and touches nothing: 30 mm to the right of everything
 * already in the assembly, lined up with its front edge, resting on the floor (z = 0).
 */
export function freeSpot(existing: LocalBox[], incoming: LocalBox, gap = 30): Vec {
  if (!existing.length) return [0 - incoming.min[0], 0 - incoming.min[1], 0 - incoming.min[2]];   // (0 − x, so no −0 in the inputs)
  const maxX = Math.max(...existing.map((b) => b.max[0])), minY = Math.min(...existing.map((b) => b.min[1]));
  return [maxX + gap - incoming.min[0], minY - incoming.min[1], 0 - incoming.min[2]];
}
