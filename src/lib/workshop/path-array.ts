// Places along a path, for a path array (AR, then PA): `count` points spaced evenly by length along a
// line, polyline, arc, rectangle or circle, each with the direction of the path there. Exact: segments
// and arcs are measured as they are, not as a polyline of short pieces.

import type { SkPt } from "./sketch";
import { pieceAt, type Path } from "./trim";

type Piece = Path["pieces"][number];
const pieceLen = (pc: Piece) => (pc.kind === "seg" ? Math.hypot(pc.b[0] - pc.a[0], pc.b[1] - pc.a[1]) : Math.abs(pc.sweep) * pc.r);
/** Direction of travel along a piece at t (degrees, 0° = +X, anticlockwise). */
function headingAt(pc: Piece, t: number): number {
  const a = pc.kind === "seg"
    ? Math.atan2(pc.b[1] - pc.a[1], pc.b[0] - pc.a[0])
    : pc.a0 + pc.sweep * t + (pc.sweep >= 0 ? Math.PI / 2 : -Math.PI / 2);
  return (((a * 180) / Math.PI) % 360 + 360) % 360;
}

export const pathLength = (path: Path) => path.pieces.reduce((s, pc) => s + pieceLen(pc), 0);

export type Station = { p: SkPt; /** Direction of the path there (degrees). */ deg: number };

/** The point and direction `s` mm along the path (clamped to its ends). */
export function stationAt(path: Path, s: number): Station {
  let left = Math.max(0, s);
  for (let i = 0; i < path.pieces.length; i++) {
    const pc = path.pieces[i], L = pieceLen(pc);
    if (left <= L + 1e-12 || i === path.pieces.length - 1) {
      const t = L > 1e-12 ? Math.min(1, left / L) : 0;
      return { p: pieceAt(pc, t), deg: headingAt(pc, t) };
    }
    left -= L;
  }
  return { p: [0, 0], deg: 0 };
}

/**
 * `count` places spread evenly along the path, the first at its start. An open path has one at each
 * end; a closed one goes all the way round without doubling up at the start.
 */
export function pathStations(path: Path, count: number): Station[] {
  const L = pathLength(path), gaps = path.closed ? count : count - 1;
  return Array.from({ length: count }, (_, i) => stationAt(path, gaps > 0 ? (L * i) / gaps : 0));
}
