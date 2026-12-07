// Fitting one part against another by faces, as in AutoCAD's 3D align / a CAD "mate": pick a face on
// the part to move and a face on the part it goes against, and the moving part turns and slides so
// the two faces lie flush (touching, facing each other) or aligned (level, facing the same way),
// optionally with a gap and centred on the other face. Everything is in Workshop coordinates (mm, Z up).

import * as THREE from "three";
import type { Transform, Vec } from "./fit";

/** A picked face: a point on it and its outward normal, both in the body's own coordinates. */
export type FacePick = { bodyId: string; point: Vec; normal: Vec };
export type MateMode = "flush" | "align";

const v = (a: Vec) => new THREE.Vector3(...a);
// Workshop rotations apply about X, then Y, then Z: three.js order "ZYX".
const quatOf = (t: Transform) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rot.map((d) => (d * Math.PI) / 180) as Vec, "ZYX"));
const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;   // + 0 turns −0 into 0

export function worldPoint(t: Transform, p: Vec) { return v(p).applyQuaternion(quatOf(t)).add(v(t.pos)); }
export function worldNormal(t: Transform, n: Vec) { return v(n).applyQuaternion(quatOf(t)).normalize(); }

/**
 * Where the moving body goes so its face meets the target face.
 * `gap` (mm) is the space left between the faces; `centre` slides it so the picked points coincide.
 */
export function mateTransform(moving: { t: Transform; face: FacePick }, target: { t: Transform; face: FacePick }, o: { mode?: MateMode; gap?: number; centre?: boolean } = {}): Transform {
  const mode = o.mode ?? "flush", gap = o.gap ?? 0;
  const nT = worldNormal(target.t, target.face.normal), pT = worldPoint(target.t, target.face.point);
  const nM = worldNormal(moving.t, moving.face.normal);
  const want = mode === "flush" ? nT.clone().negate() : nT.clone();
  // Turn the moving body (about its own origin) so its face points the right way.
  const turn = new THREE.Quaternion().setFromUnitVectors(nM, want);
  const q = turn.multiply(quatOf(moving.t));
  const pos = v(moving.t.pos);
  const pM = v(moving.face.point).applyQuaternion(q).add(pos);
  // Slide it: along the target's normal so the faces are `gap` apart, and sideways too when centring.
  const shift = o.centre
    ? pT.clone().addScaledVector(nT, gap).sub(pM)
    : nT.clone().multiplyScalar(gap - pM.clone().sub(pT).dot(nT));
  pos.add(shift);
  const e = new THREE.Euler().setFromQuaternion(q, "ZYX");
  const d = (a: number) => r3((a * 180) / Math.PI);
  return { pos: [r3(pos.x), r3(pos.y), r3(pos.z)], rot: [d(e.x), d(e.y), d(e.z)] };
}
