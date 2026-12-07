// Copying placed parts, as in AutoCAD's ARRAY and MIRROR: a row of copies at a fixed step, copies
// round a centre, or a copy on the other side of a mirror line. Copies are new bodies of the same part
// (editing the part changes them all); they are not joined to anything until the learner fits them.

import * as THREE from "three";
import type { Transform, Vec } from "./fit";
import { wid, type Body, type WorkshopProject } from "./project";

const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;   // + 0 turns −0 into 0
const quatOf = (t: Transform) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rot.map((d) => (d * Math.PI) / 180) as Vec, "ZYX"));
function toT(pos: THREE.Vector3, q: THREE.Quaternion): Transform {
  const e = new THREE.Euler().setFromQuaternion(q, "ZYX");
  const d = (a: number) => r3((a * 180) / Math.PI);
  return { pos: [r3(pos.x), r3(pos.y), r3(pos.z)], rot: [d(e.x), d(e.y), d(e.z)] };
}
const copyOf = (b: Body, t: Transform, n: number): Body => ({ ...b, id: wid("b"), name: `${b.name} (${n})`, t });
const limitOk = (p: WorkshopProject, extra: number, max: number) => p.bodies.length + extra <= max;

/** `count` more copies, each `step` mm further on from the last (the original stays). */
export function arrayLinear(p: WorkshopProject, bodyId: string, count: number, step: Vec, maxBodies = 120): WorkshopProject | null {
  const b = p.bodies.find((x) => x.id === bodyId);
  if (!b || count < 1 || !limitOk(p, count, maxBodies)) return null;
  const copies = Array.from({ length: count }, (_, i) => copyOf(b, { pos: [r3(b.t.pos[0] + step[0] * (i + 1)), r3(b.t.pos[1] + step[1] * (i + 1)), r3(b.t.pos[2] + step[2] * (i + 1))], rot: [...b.t.rot] as Vec }, i + 2));
  return { ...p, bodies: [...p.bodies, ...copies] };
}

/** Copies round a vertical axis through `centre`, spread over `angle` degrees (360 = a full ring of `total` parts). */
export function arrayPolar(p: WorkshopProject, bodyId: string, total: number, centre: [number, number], angle = 360, maxBodies = 120): WorkshopProject | null {
  const b = p.bodies.find((x) => x.id === bodyId);
  if (!b || total < 2 || !limitOk(p, total - 1, maxBodies)) return null;
  const stepDeg = angle >= 360 ? 360 / total : angle / (total - 1);
  const copies: Body[] = [];
  for (let i = 1; i < total; i++) {
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (stepDeg * i * Math.PI) / 180);
    const pos = new THREE.Vector3(b.t.pos[0] - centre[0], b.t.pos[1] - centre[1], b.t.pos[2]).applyQuaternion(turn).add(new THREE.Vector3(centre[0], centre[1], 0));
    copies.push(copyOf(b, toT(pos, turn.multiply(quatOf(b.t))), i + 1));
  }
  return { ...p, bodies: [...p.bodies, ...copies] };
}

/**
 * A copy on the other side of the plane x = at (or y = at), placed as its mirror image. The copy is
 * the same part, so a symmetric part (a wall, a bracket) mirrors exactly; a handed part keeps its hand.
 */
/** `size` is the part's own bounding box (mm): its centre, not its corner, is reflected. */
export function mirrorCopy(p: WorkshopProject, bodyId: string, axis: "x" | "y", at: number, size: Vec, maxBodies = 120): WorkshopProject | null {
  const b = p.bodies.find((x) => x.id === bodyId);
  if (!b || !limitOk(p, 1, maxBodies)) return null;
  const M = new THREE.Matrix4().makeScale(axis === "x" ? -1 : 1, axis === "y" ? -1 : 1, 1);
  // Reflected placement: position mirrored; orientation M·R·M (a proper rotation), then flipped about the
  // mirror normal so the part faces back the way its mirror image would.
  const R = new THREE.Matrix4().makeRotationFromQuaternion(quatOf(b.t));
  const RM = M.clone().multiply(R).multiply(M);
  const q = new THREE.Quaternion().setFromRotationMatrix(RM);
  const half = new THREE.Vector3(size[0] / 2, size[1] / 2, size[2] / 2);
  const centre = half.clone().applyQuaternion(quatOf(b.t)).add(new THREE.Vector3(...b.t.pos));
  if (axis === "x") centre.x = 2 * at - centre.x; else centre.y = 2 * at - centre.y;
  const pos = centre.sub(half.applyQuaternion(q));
  return { ...p, bodies: [...p.bodies, { ...copyOf(b, toT(pos, q), 2), name: `${b.name} (mirror)` }] };
}
