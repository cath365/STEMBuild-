// The arena: the robot, walls and obstacles as a real physics world. Rapier (2D, seen from above)
// keeps solid things from passing through each other and shares out the push between them; the robot's
// own motors, tyres and caster are rover.ts. The floor is flat and level, so there are no ramps, and
// nothing tips over or is climbed. While nothing is near enough to touch, only the robot itself is
// computed (the result is the same and costs a third of the time). The two are solved in turn every millisecond, so wheels stalled
// against a wall creep round at a few rpm instead of standing perfectly still.
//
// Obstacles: the purple test cubes are cardboard boxes, 100 g, that slide when pushed hard enough.
// Everything else that is not part of the robot stands fixed.

import type RapierModule from "@dimforge/rapier2d-compat";
import type { Body, WorkshopProject } from "@/lib/workshop/project";
import { posedBodies, type Pose } from "@/lib/workshop/kinematics";
import type { Scene } from "@/lib/workshop/run";
import { footprint, STILL, type Meshes, type Motion, type Robot } from "./robot";
import { G, restingRover, stepRover, supportLoads, type RoverReading, type RoverState } from "./rover";
import type { MotorDrive } from "./drivetrain";

type Rapier = typeof RapierModule;
export const STEP_S = 0.001;
export const WALL_MM = { thick: 20, high: 100 };
export const ARENA = { min: 600, max: 4000, normal: 2000 };
/** Assumed: plastic against cardboard or wood, and a cardboard box sliding on the floor. */
export const TOUCH_FRICTION = 0.3, BOX_DRAG = 0.3, BOX_KG = 0.1;
const movable = (b: Body) => b.kind === "stock" && b.stockId === "test-object";

/** The four walls of a square arena centred on the project's origin, as the sensors see them. */
export function arenaWalls(sizeMm: number): Scene {
  const h = sizeMm / 2, t = WALL_MM.thick, long = sizeMm + 2 * t;
  const wall = (id: string, size: [number, number, number], x: number, y: number) => ({ id, size, pose: { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [x, y, 0] } as Pose });
  return [wall("arena wall", [t, long, WALL_MM.high], h, -h - t), wall("arena wall", [t, long, WALL_MM.high], -h - t, -h - t), wall("arena wall", [long, t, WALL_MM.high], -h - t, h), wall("arena wall", [long, t, WALL_MM.high], -h - t, -h - t)];
}

export type ArenaReading = RoverReading & {
  /** Forward speed of the robot, m/s, and how fast it turns, rad/s. */
  speed: number; turn: number;
  /** What the robot is touching now (body ids, or "arena wall"). */
  touching: string[];
};
export class Arena {
  private world: RapierModule.World;
  private body: RapierModule.RigidBody;
  private loose: { id: string; body: RapierModule.RigidBody; at: [number, number]; side: number }[] = [];
  private names = new Map<number, string>();
  private hull: RapierModule.Collider[] = [];
  private wheels: RoverState["wheels"] = {};
  private pushes: RoverState["pushes"];
  private left = 0;
  /** Things that can be touched, as circles round their middles (m), and the circle round the robot. */
  private round: { body: RapierModule.RigidBody; r: number }[] = [];
  private reach = 0;
  private half: number;
  private loads: ReturnType<typeof supportLoads>;
  private last: RoverReading = { amps: {}, batteries: {}, slip: {} };
  /** Everything touched since `takeTouched` was last called, however briefly. */
  private touched = new Set<string>();
  private sinceLook = 0;

  constructor(R: Rapier, p: WorkshopProject, private robot: Robot, meshes: Meshes, sizeMm: number) {
    this.loads = supportLoads(robot.spec);
    this.half = sizeMm / 2000;
    this.reach = Math.max(...robot.outline.flatMap((o) => o.points.map(([x, y]) => Math.hypot(x - robot.centre[0], y - robot.centre[1])))) / 1000;
    const w = (this.world = new R.World({ x: 0, y: 0 }));
    w.timestep = STEP_S; w.lengthUnit = 0.1;
    const solid = (d: RapierModule.ColliderDesc) => d.setRestitution(0).setFriction(TOUCH_FRICTION);
    for (const s of arenaWalls(sizeMm)) {
      const [x, y] = s.size!.map((v) => v / 2000);
      this.names.set(w.createCollider(solid(R.ColliderDesc.cuboid(x, y).setTranslation(s.pose.t[0] / 1000 + x, s.pose.t[1] / 1000 + y))).handle, s.id);
    }
    const local = (pts: [number, number][], c: [number, number], turn = 0) => new Float32Array(pts.flatMap(([x, y]) => { const dx = (x - c[0]) / 1000, dy = (y - c[1]) / 1000, k = Math.cos(turn), s = Math.sin(turn); return [dx * k + dy * s, -dx * s + dy * k]; }));
    this.body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(robot.centre[0] / 1000, robot.centre[1] / 1000).setRotation(robot.heading).setCanSleep(false).setAdditionalMassProperties(robot.spec.mass, { x: 0, y: 0 }, robot.spec.yawInertia));
    for (const o of robot.outline) { const d = R.ColliderDesc.convexHull(local(o.points, robot.centre, robot.heading)); if (d) this.hull.push(w.createCollider(solid(d).setDensity(0), this.body)); }
    const top = Math.max(...robot.outline.map((o) => o.z[1])) - robot.drop, poses = posedBodies(p);
    for (const b of p.bodies) {
      if (robot.bodies.has(b.id)) continue;
      const f = footprint(b, poses.get(b.id)!, meshes);
      if (!f || f.z[0] > top) continue;   // above the robot's head
      const c: [number, number] = [f.points.reduce((a, q) => a + q[0], 0) / f.points.length, f.points.reduce((a, q) => a + q[1], 0) / f.points.length];
      const d = R.ColliderDesc.convexHull(local(f.points, c));
      if (!d) continue;
      const side = Math.sqrt(area(f.points)) / 1000;
      const rb = w.createRigidBody((movable(b) ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.fixed()).setTranslation(c[0] / 1000, c[1] / 1000).setCanSleep(false));
      const col = w.createCollider(solid(movable(b) ? d.setMassProperties(BOX_KG, { x: 0, y: 0 }, (BOX_KG * side * side) / 6) : d), rb);
      this.names.set(col.handle, b.id);
      this.round.push({ body: rb, r: Math.max(...f.points.map(([x, y]) => Math.hypot(x - c[0], y - c[1]))) / 1000 });
      if (movable(b)) this.loose.push({ id: b.id, body: rb, at: c, side });
    }
  }

  private state(): RoverState {
    const t = this.body.translation(), v = this.body.linvel();
    return { x: t.x, y: t.y, heading: this.body.rotation(), vx: v.x, vy: v.y, turn: this.body.angvel(), wheels: this.wheels, pushes: this.pushes };
  }
  /** How many steps the robot can make before it could touch anything, whatever it does (it never reaches 1 m/s). */
  private freeSteps(): number {
    const t = this.body.translation();
    let gap = this.half - Math.max(Math.abs(t.x), Math.abs(t.y)) - this.reach;
    for (const o of this.round) { const q = o.body.translation(), v = o.body.linvel(); if (Math.hypot(v.x, v.y) > 1e-6 || Math.abs(o.body.angvel()) > 1e-6) return 0; gap = Math.min(gap, Math.hypot(q.x - t.x, q.y - t.y) - o.r - this.reach); }
    return Math.max(0, Math.floor((gap - 0.005) / (STEP_S * 1)));
  }
  /** Move on by `dt` seconds, in steps of 1 ms. */
  step(drives: Record<string, MotorDrive>, dt: number) {
    this.left += Math.max(0, dt);
    let free = this.freeSteps();
    if (free > 0 && this.left >= STEP_S) {
      let st = this.state();
      for (; free > 0 && this.left >= STEP_S; free--, this.left -= STEP_S) { const r = stepRover(this.robot.spec, st, drives, STEP_S, this.loads); st = r.state; this.last = r.reading; }
      this.wheels = st.wheels; this.pushes = st.pushes;
      this.body.setTranslation({ x: st.x, y: st.y }, true); this.body.setRotation(st.heading, true);
      this.body.setLinvel({ x: st.vx, y: st.vy }, true); this.body.setAngvel(st.turn, true);
      this.stale = true;
    }
    for (; this.left >= STEP_S; this.left -= STEP_S) {
      this.stale = false;
      const r = stepRover(this.robot.spec, this.state(), drives, STEP_S, this.loads);
      this.wheels = r.state.wheels; this.pushes = r.state.pushes; this.last = r.reading;
      this.body.setLinvel({ x: r.state.vx, y: r.state.vy }, true); this.body.setAngvel(r.state.turn, true);
      // The floor holds every loose box back with its friction, sliding and turning.
      for (const o of this.loose) {
        const v = o.body.linvel(), s = Math.hypot(v.x, v.y), k = s > 0 ? Math.max(0, s - BOX_DRAG * G * STEP_S) / s : 0;
        const a = o.body.angvel(), slow = (BOX_DRAG * G * 0.3826 * 6 * STEP_S) / o.side;   // mean distance from a square's middle: 0.3826 × side
        o.body.setLinvel({ x: v.x * k, y: v.y * k }, true); o.body.setAngvel(Math.sign(a) * Math.max(0, Math.abs(a) - slow), true);
      }
      this.world.step();
      // A knock can come and go between two frames, so look for contacts every few steps.
      if (++this.sinceLook >= 4) { this.sinceLook = 0; for (const n of this.contacts()) this.touched.add(n); }
    }
  }
  /** The robot was moved without the collision engine: nothing is touching, whatever it last found. */
  private stale = false;
  /** Where the robot is, as a movement from where it was placed in the project. */
  motion(): Motion { const t = this.body.translation(), [cx, cy] = this.robot.centre; return { cx, cy, turn: this.body.rotation() - this.robot.heading, dx: t.x * 1000 - cx, dy: t.y * 1000 - cy, dz: -this.robot.drop }; }
  moved(): Record<string, Motion> {
    return Object.fromEntries(this.loose.map((o) => { const t = o.body.translation(); return [o.id, { ...STILL, cx: o.at[0], cy: o.at[1], turn: o.body.rotation(), dx: t.x * 1000 - o.at[0], dy: t.y * 1000 - o.at[1] }]; }));
  }
  motors() { return Object.fromEntries(Object.entries(this.wheels).map(([id, w]) => [id, { w, amps: this.last.amps[id] ?? 0, torque: 0 }])); }
  private contacts(): Set<string> {
    const touching = new Set<string>();
    for (const c of this.hull) this.world.contactPairsWith(c, (o) => { const n = this.names.get(o.handle); if (n) this.world.contactPair(c, o, (m) => { if (m.numContacts() > 0) touching.add(n); }); });
    return touching;
  }
  /** What the robot touched since this was last asked, including knocks too short to see in a single reading. */
  takeTouched(): Set<string> { const t = new Set([...this.touched, ...(this.stale ? [] : this.contacts())]); this.touched.clear(); return t; }
  reading(): ArenaReading {
    const s = this.state(), touching = this.stale ? new Set<string>() : this.contacts();
    return { ...this.last, speed: s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading), turn: s.turn, touching: [...touching] };
  }
  dispose() { this.world.free(); }
}
const area = (p: [number, number][]) => Math.abs(p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return a + x * v - u * y; }, 0)) / 2;

let loading: Promise<Rapier> | null = null;
/** The physics engine, downloaded the first time a robot drives (about 1 MB). */
export function loadRapier(): Promise<Rapier> {
  loading ??= import("@dimforge/rapier2d-compat").then(async (m) => { const R = ((m as { default?: Rapier }).default ?? m) as Rapier; await R.init(); return R; });
  loading.catch(() => { loading = null; });
  return loading;
}
