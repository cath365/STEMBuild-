// Mounting points of any body in the assembly — screw holes, shafts, hinge axes, faces — in the body's
// own coordinates, for designed parts (from their CAD mounts) and stock parts (from their drawings).

import type { EvalResult, MountKind } from "./cad";
import { STOCK_BY_ID } from "./catalog";
import type { Vec } from "./fit";
import { apply, axisAngle, axisVec, rotateVec, type Pose } from "./kinematics";
import type { Body } from "./project";

export type BodyMount = { id: string; name: string; kind: MountKind; at: Vec; axis: "x" | "y" | "z"; d: number };

export function mountsOf(b: Body, results: Record<string, { result?: EvalResult } | undefined>): BodyMount[] {
  if (b.kind === "stock") {
    const s = STOCK_BY_ID[b.stockId];
    return [
      ...s.holes.map((h, i) => ({ id: `hole-${i}`, name: h.name, kind: "screw" as const, at: h.at, axis: h.axis ?? "z", d: h.d })),
      ...(s.shaft ? [{ id: "shaft", name: b.stockId === "kit-wheel" ? "Wheel centre" : s.category === "Mechanical" ? "Screw axis" : "Shaft", kind: "shaft" as const, at: s.shaft.at, axis: s.shaft.axis, d: s.shaft.d }] : []),
    ];
  }
  return (results[b.partId]?.result?.mounts ?? []).map((m) => ({ id: m.id, name: m.name, kind: m.kind, at: m.at, axis: m.axis, d: m.d ?? 0 }));
}

export type MountPair = { a: BodyMount; b: BodyMount; gap: number; angle: number };
/**
 * Mounting points of body A that coincide with mounting points of body B in their current poses:
 * within `tol` mm, with axes within `maxAngle` degrees. Measured, not assumed.
 */
export function alignedMounts(aMounts: BodyMount[], aPose: Pose, bMounts: BodyMount[], bPose: Pose, tol = 0.5, maxAngle = 2): MountPair[] {
  const out: MountPair[] = [];
  for (const a of aMounts) {
    const wa = apply(aPose, a.at), da = rotateVec(aPose, axisVec(a.axis));
    for (const b of bMounts) {
      const wb = apply(bPose, b.at), db = rotateVec(bPose, axisVec(b.axis));
      // Holes on the same axis line up even if offset along it (a plate on top of a bracket): measure across the axis.
      const d: Vec = [wb[0] - wa[0], wb[1] - wa[1], wb[2] - wa[2]];
      const along = d[0] * da[0] + d[1] * da[1] + d[2] * da[2];
      const gap = Math.hypot(d[0] - da[0] * along, d[1] - da[1] * along, d[2] - da[2] * along);
      const angle = axisAngle(da, db);
      if (gap <= tol && angle <= maxAngle) out.push({ a, b, gap, angle });
    }
  }
  return out.sort((x, y) => x.gap - y.gap);
}
