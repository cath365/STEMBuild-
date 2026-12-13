// The bridge between the running firmware (Maker Studio's circuit simulation) and the 3D machine:
// sensors read the virtual world, actuators move the joints they drive.
//
// HC-SR04: distance to the nearest surface in front of the transducers, found by casting rays into
// the scene (real CAD shapes; stock parts as their outline boxes) across the module's beam (modelled
// as a ±7.5° cone of 9 rays) and taking the nearest hit. Range 2–400 cm; with nothing in range it
// reports its maximum. An approximation: real echoes depend on surface angle and material.
// Servo: a joint driven by a servo follows the angle the simulated pulse width sets, at the SG90's
// typical no-load speed (0.1 s per 60° at 4.8 V → 600 °/s), within the joint's limits. A servo
// without power does not move.
// DC motor: a joint driven by a motor turns at the speed the motor model gives (robotics/drivetrain.ts)
// for the battery, driver and code in the circuit. Nothing is loading the wheel yet: it spins as if the
// robot were held off the floor, unless the joint's own limits stop it (then the motor stalls).

import type { MeshData } from "./cad";
import { STOCK_BY_ID } from "./catalog";
import type { MotorDrive, MotorState } from "@/lib/robotics/drivetrain";
import type { Vec } from "./fit";
import { apply, invert, rotateVec, type Pose } from "./kinematics";
import type { Joint, WorkshopProject } from "./project";

export const SONAR = { minCm: 2, maxCm: 400, halfAngle: 7.5, origin: [22.5, 10, 15.5] as Vec, axis: [0, 0, 1] as Vec };
/** Distance sensors, and where their two transducers look out from (the robot-kit model sits a little higher in its box). */
export const SONAR_ORIGIN: Record<string, Vec> = { "hc-sr04": SONAR.origin, "kit-hcsr04": [22.6, 15.65, 15.2] };
export const SERVO_DEG_PER_S = 600;

/** Distance along a ray (origin, unit dir) to a triangle mesh, or null. Möller–Trumbore. */
function rayMesh(o: Vec, d: Vec, mesh: MeshData): number | null {
  const p = mesh.positions, idx = mesh.indices;
  let best: number | null = null;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], e2 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det, s = [o[0] - p[a], o[1] - p[a + 1], o[2] - p[a + 2]];
    const u = f * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]);
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = f * (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]);
    if (v < 0 || u + v > 1) continue;
    const dist = f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]);
    if (dist > 1e-6 && (best === null || dist < best)) best = dist;
  }
  return best;
}
const boxes = new WeakMap<MeshData, { min: Vec; size: Vec }>();
/** Can this ray meet the mesh at all? (Does it cross the mesh's own box, or start inside it?) Saves testing every triangle. */
function mayMeet(o: Vec, d: Vec, mesh: MeshData): boolean {
  let b = boxes.get(mesh);
  if (!b) {
    const min: Vec = [Infinity, Infinity, Infinity], max: Vec = [-Infinity, -Infinity, -Infinity], p = mesh.positions;
    for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < min[k]) min[k] = p[i]; if (p[i] > max[k]) max[k] = p[i]; }
    b = { min: [min[0] - 0.01, min[1] - 0.01, min[2] - 0.01], size: [max[0] - min[0] + 0.02, max[1] - min[1] + 0.02, max[2] - min[2] + 0.02] };
    boxes.set(mesh, b);
  }
  const from: Vec = [o[0] - b.min[0], o[1] - b.min[1], o[2] - b.min[2]], { size } = b;
  return from.every((v, i) => v >= 0 && v <= size[i]) || rayBox(from, d, size) !== null;
}
/** Distance along a ray to an axis-aligned box [0, size], or null (slab method). */
function rayBox(o: Vec, d: Vec, size: Vec): number | null {
  let lo = -Infinity, hi = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) { if (o[i] < 0 || o[i] > size[i]) return null; continue; }
    const t1 = (0 - o[i]) / d[i], t2 = (size[i] - o[i]) / d[i];
    lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
  }
  if (hi < Math.max(lo, 0)) return null;
  return lo > 1e-6 ? lo : null;   // starting inside a box (or behind it) is not an echo
}

export type Scene = { id: string; mesh?: MeshData; size?: Vec; pose: Pose }[];
/** Nearest surface along a world ray, ignoring `skip`. Each body is tested in its own coordinates. */
export function castRay(scene: Scene, origin: Vec, dir: Vec, skip: string): { mm: number; hit: string } | null {
  let best: { mm: number; hit: string } | null = null;
  for (const s of scene) {
    if (s.id === skip) continue;
    const inv = invert(s.pose);
    const o = apply(inv, origin), d = rotateVec(inv, dir);
    const t = s.mesh ? (mayMeet(o, d, s.mesh) ? rayMesh(o, d, s.mesh) : null) : s.size ? rayBox(o, d, s.size) : null;
    if (t !== null && (!best || t < best.mm)) best = { mm: t, hit: s.id };
  }
  return best;
}

/** What each HC-SR04 in the assembly measures now: distance in cm (its maximum when nothing is in range). */
export function sonarReadings(p: WorkshopProject, scene: Scene, poses: Map<string, Pose>): Record<string, { cm: number; hit: string | null }> {
  const out: Record<string, { cm: number; hit: string | null }> = {};
  for (const b of p.bodies) {
    if (b.kind !== "stock" || !SONAR_ORIGIN[b.stockId] || !b.studioPartId) continue;
    const pose = poses.get(b.id);
    if (!pose) continue;
    const origin = apply(pose, SONAR_ORIGIN[b.stockId]), axis = rotateVec(pose, SONAR.axis);
    // A ±7.5° cone: the axis and 8 rays around it.
    const side = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u: Vec = norm(cross(axis, side as Vec)), v = cross(axis, u);
    const tan = Math.tan((SONAR.halfAngle * Math.PI) / 180);
    const dirs: Vec[] = [axis, ...Array.from({ length: 8 }, (_, k) => { const a = (k / 8) * Math.PI * 2; return norm([axis[0] + tan * (Math.cos(a) * u[0] + Math.sin(a) * v[0]), axis[1] + tan * (Math.cos(a) * u[1] + Math.sin(a) * v[1]), axis[2] + tan * (Math.cos(a) * u[2] + Math.sin(a) * v[2])]); })];
    let near: { mm: number; hit: string } | null = null;
    for (const d of dirs) { const h = castRay(scene, origin, d, b.id); if (h && (!near || h.mm < near.mm)) near = h; }
    const cm = near ? near.mm / 10 : Infinity;
    out[b.studioPartId] = cm < SONAR.minCm ? { cm: SONAR.minCm, hit: near!.hit } : cm > SONAR.maxCm ? { cm: SONAR.maxCm, hit: null } : { cm, hit: near!.hit };
  }
  return out;
}
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec): Vec => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The scene the sensors see: every body in its pose (custom parts' meshes, stock outline boxes). */
export function sceneOf(p: WorkshopProject, poses: Map<string, Pose>, meshes: Record<string, { result?: { mesh: MeshData } } | undefined>): Scene {
  return p.bodies.flatMap((b): Scene => {
    const pose = poses.get(b.id);
    if (!pose) return [];
    if (b.kind === "stock") return [{ id: b.id, size: STOCK_BY_ID[b.stockId].size, pose }];
    const mesh = meshes[b.partId]?.result?.mesh;
    return mesh ? [{ id: b.id, mesh, pose }] : [];
  });
}

/** Where a servo-driven joint should be for a servo angle: sign × (angle − servo angle at joint 0), within limits. */
export function jointTarget(j: Joint, servoAngle: number): number {
  const d = j.drive;
  const v = (d?.sign ?? 1) * (servoAngle - (d?.servoAt0 ?? 0));
  return Math.max(j.min, Math.min(j.max, v));
}
/**
 * Move every driven joint towards what its actuator commands, no faster than the servo can turn.
 * `views` are the circuit simulation's part views (angle, powered).
 */
export function driveJoints(p: WorkshopProject, views: Record<string, { angle?: number; powered?: boolean } | undefined>, values: Record<string, number>, dt: number): { values: Record<string, number>; moving: Record<string, number> } {
  const next = { ...values }, moving: Record<string, number> = {};
  for (const j of p.joints) {
    if (!j.drive || j.drive.kind !== "servo-angle") continue;
    const view = views[j.drive.studioPartId];
    const cur = values[j.id] ?? j.value;
    if (!view?.powered || view.angle === undefined) { next[j.id] = cur; continue; }
    const target = jointTarget(j, view.angle);
    const step = SERVO_DEG_PER_S * Math.max(0, dt);
    const v = Math.abs(target - cur) <= step ? target : cur + Math.sign(target - cur) * step;
    next[j.id] = v;
    if (Math.abs(v - cur) > 1e-6) moving[j.id] = Math.abs(v - cur) / Math.max(dt, 1e-6);
  }
  return { values: next, moving };
}

/** A wheel: its joint turns all the way round, so its limits never stop it. */
export const turnsFreely = (j: Pick<Joint, "min" | "max">) => j.max - j.min >= 360;
const motorJoints = (p: WorkshopProject) => p.joints.filter((j) => j.type === "revolute" && j.drive?.kind === "motor-speed");

/** Motors whose joint is against one of its stops and is being pushed further into it. */
export function heldMotors(p: WorkshopProject, drives: Record<string, MotorDrive>, values: Record<string, number>): Set<string> {
  const held = new Set<string>();
  for (const j of motorJoints(p)) {
    const push = Math.sign(drives[j.drive!.studioPartId]?.duty ?? 0) * (j.drive!.sign ?? 1), v = values[j.id] ?? j.value;
    if (!turnsFreely(j) && ((push > 0 && v >= j.max) || (push < 0 && v <= j.min))) held.add(j.drive!.studioPartId);
  }
  return held;
}
/** Turn every motor-driven joint at its motor's speed for `dt` seconds. */
export function turnJoints(p: WorkshopProject, motors: Record<string, MotorState>, values: Record<string, number>, dt: number): Record<string, number> {
  const next = { ...values };
  for (const j of motorJoints(p)) {
    const m = motors[j.drive!.studioPartId];
    if (!m) continue;
    const v = (next[j.id] ?? j.value) + ((j.drive!.sign ?? 1) * m.w * Math.max(0, dt) * 180) / Math.PI;
    next[j.id] = turnsFreely(j) ? ((((v + 180) % 360) + 360) % 360) - 180 : Math.max(j.min, Math.min(j.max, v));
  }
  return next;
}
