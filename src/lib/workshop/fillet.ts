// FILLET, as in AutoCAD: round a corner with an exact arc of the radius typed.
// - A corner of a rectangle or polyline: the corner gets that radius (the rectangle becomes a
//   polyline with the same four corners). Radius 0 makes a corner sharp again.
// - Every corner of a shape at once (the P option).
// - Two lines: both are trimmed (or extended) to where the arc meets them, and the arc is added; the
//   part of each line on the side clicked is kept. Radius 0 joins them in a sharp corner.
// - Two parallel lines: a half circle joins their ends (a slot end), its diameter the gap between them.
// A radius that does not fit (the edges are too short for it) is refused with a message.

import { corners, dist, isBent, outlinePolys, type SkPt, type SkShape } from "./sketch";

const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;
const r9 = (n: number) => Math.round(n * 1e9) / 1e9 + 0;
type Out = { shape: SkShape } | { error: string };

/** Can a corner of this shape be rounded? (Rectangles and polylines; not a component's guides.) */
export const canRound = (s: SkShape) => (s.kind === "rect" || s.kind === "poly") && !s.guide && !s.comp;
/** The corners a user can click on a shape (in the order its radii are kept). */
export function cornerPoints(s: SkShape): SkPt[] {
  if (s.kind === "rect") return outlinePolys(s)[0] ?? [];
  if (s.kind === "poly") return s.open ? s.pts.slice(1, -1) : s.pts;
  return [];
}

function asPoly(s: SkShape): SkShape {
  if (s.kind !== "rect") return s;
  // Same four corners, as a polyline (rounded corners live on polylines).
  return { ...s, kind: "poly", pts: outlinePolys(s)[0].map((p): SkPt => [p[0], p[1]]) };
}
function withRadii(s: SkShape, radii: number[], r: number): Out {
  const closed = !s.open;
  if (!corners(s.pts, radii, closed)) return { error: `A radius of ${r} mm is too big for this corner: its edges are too short. Use a smaller radius.` };
  const { radii: _old, ...rest } = s;
  void _old;
  return { shape: radii.some((x) => x > 0) ? { ...rest, radii } : rest };
}

/** Rounds corner `vertex` (an index into `cornerPoints(s)`) with radius r (0: sharp). */
export function filletCorner(src: SkShape, vertex: number, r: number): Out {
  if (!canRound(src)) return { error: "Only corners of rectangles and polylines can be rounded (or two lines)." };
  if (!(r >= 0)) return { error: "The radius cannot be negative." };
  const s = asPoly(src), n = s.pts.length;
  const i = s.open ? vertex + 1 : vertex;
  if (!(i >= 0 && i < n) || (s.open && (i === 0 || i === n - 1))) return { error: "The ends of an open polyline have no corner to round." };
  if (r > 0 && besideArc(s, i)) return { error: "This corner is next to a curved edge: only corners between two straight edges can be rounded." };
  const radii = s.radii?.length === n ? s.radii.slice() : new Array<number>(n).fill(0);
  radii[i] = r3(r);
  return withRadii(s, radii, r);
}
/** Is corner i at the end of a curved edge? */
const besideArc = (s: SkShape, i: number) => isBent(s, i) || isBent(s, (i - 1 + s.pts.length) % s.pts.length);
/** Rounds every corner between straight edges of a rectangle or polyline with radius r (0: all sharp). */
export function filletAll(src: SkShape, r: number): Out {
  if (!canRound(src)) return { error: "Only rectangles and polylines can have all their corners rounded." };
  if (!(r >= 0)) return { error: "The radius cannot be negative." };
  const s = asPoly(src), n = s.pts.length;
  const radii = s.pts.map((_, i) => ((s.open && (i === 0 || i === n - 1)) || besideArc(s, i) ? 0 : r3(r)));
  if (r > 0 && !radii.some((x) => x > 0)) return { error: "This shape has no corner between two straight edges to round." };
  return withRadii(s, radii, r);
}

/** The part of a line kept at a corner: its direction away from the corner, its far end, and how long it is. */
type Arm = { w: SkPt; far: SkPt; reach: number; farIsA: boolean };
/** Where two lines (extended) meet, and the part of each on the side it was clicked; or why there is no corner. */
export function lineCorner(l1: SkShape, at1: SkPt, l2: SkShape, at2: SkPt): { P: SkPt; k1: Arm; k2: Arm } | { error: string } {
  if (l1.kind !== "line" || l2.kind !== "line") return { error: "Pick two lines (or a corner of a rectangle or polyline)." };
  if (l1.id === l2.id) return { error: "Pick a second, different line." };
  const [a1, b1] = l1.pts, [a2, b2] = l2.pts;
  const d1: SkPt = [b1[0] - a1[0], b1[1] - a1[1]], d2: SkPt = [b2[0] - a2[0], b2[1] - a2[1]];
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12 * dist(a1, b1) * dist(a2, b2)) return { error: "The lines are parallel: they never meet, so there is no corner to work on." };
  const s = ((a2[0] - a1[0]) * d2[1] - (a2[1] - a1[1]) * d2[0]) / den;
  const P: SkPt = [a1[0] + s * d1[0], a1[1] + s * d1[1]];
  const keep = (a: SkPt, b: SkPt, at: SkPt): Arm => {
    const l = dist(a, b), u: SkPt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const side = (at[0] - P[0]) * u[0] + (at[1] - P[1]) * u[1] >= 0 ? 1 : -1, w: SkPt = [u[0] * side, u[1] * side];
    const ta = (a[0] - P[0]) * w[0] + (a[1] - P[1]) * w[1], tb = (b[0] - P[0]) * w[0] + (b[1] - P[1]) * w[1];
    return { w, far: ta >= tb ? a : b, reach: Math.max(ta, tb), farIsA: ta >= tb };
  };
  const k1 = keep(a1, b1, at1), k2 = keep(a2, b2, at2);
  if (k1.reach <= 1e-9 || k2.reach <= 1e-9) return { error: "Click each line on the part to keep, away from where they meet." };
  return { P, k1, k2 };
}
/** Each line from its far end to its new end T; one with nothing left is in `removed`. */
export function trimmedTo(cuts: [SkShape, Arm, SkPt][]): { lines: SkShape[]; removed: string[] } {
  const lines: SkShape[] = [], removed: string[] = [];
  for (const [l, k, T] of cuts) {
    if (dist(k.far, T) < 1e-6) { removed.push(l.id); continue; }
    lines.push({ ...l, pts: k.farIsA ? [l.pts[0], T] : [T, l.pts[1]] });
  }
  return { lines, removed };
}

/**
 * Two lines joined by an arc of radius r (0: a sharp corner where they meet). `at1` / `at2` are
 * where each line was clicked: that part of the line is kept. Returns the two changed lines (a line
 * used up entirely is left out) and the arc.
 */
export function filletLines(l1: SkShape, at1: SkPt, l2: SkShape, at2: SkPt, r: number, newId: () => string): { lines: SkShape[]; arc?: SkShape; removed: string[]; /** Two parallel lines: the half circle's diameter (the gap). */ semi?: number } | { error: string } {
  if (!(r >= 0)) return { error: "The radius cannot be negative." };
  if (r > 0 && parallel(l1, l2)) return filletParallel(l1, at1, l2, newId);
  const c = lineCorner(l1, at1, l2, at2);
  if ("error" in c) return c;
  const { P, k1, k2 } = c;
  const cos = Math.max(-1, Math.min(1, k1.w[0] * k2.w[0] + k1.w[1] * k2.w[1])), th = Math.acos(cos);
  if (th > Math.PI - 1e-9) return { error: "The lines run straight on into each other: there is no corner to round." };
  const t = r > 0 ? r / Math.tan(th / 2) : 0;
  if (t > k1.reach + 1e-9 || t > k2.reach + 1e-9) return { error: `A radius of ${r} mm is too big for these lines: they are too short for it. Use a smaller radius.` };
  // Kept to a billionth of a mm (not 0.001): the arc must meet both lines and keep its exact centre
  // and radius; this only clears floating-point noise (5.000000000000001 → 5).
  const T1: SkPt = [r9(P[0] + k1.w[0] * t), r9(P[1] + k1.w[1] * t)], T2: SkPt = [r9(P[0] + k2.w[0] * t), r9(P[1] + k2.w[1] * t)];
  const { lines, removed } = trimmedTo([[l1, k1, T1], [l2, k2, T2]]);
  if (!(r > 0)) return { lines, removed };
  // The arc's middle faces the corner it replaces.
  const bl = Math.hypot(k1.w[0] + k2.w[0], k1.w[1] + k2.w[1]), bis: SkPt = [(k1.w[0] + k2.w[0]) / bl, (k1.w[1] + k2.w[1]) / bl];
  const cd = r / Math.sin(th / 2), C: SkPt = [P[0] + bis[0] * cd, P[1] + bis[1] * cd];
  const M: SkPt = [r9(C[0] - bis[0] * r), r9(C[1] - bis[1] * r)];
  const arc: SkShape = { id: newId(), kind: "arc", pts: [T1, M, T2], h: l1.h, op: "add", v: 2 };
  return { lines, arc, removed };
}

/** Are two lines parallel (or on one straight line)? */
function parallel(l1: SkShape, l2: SkShape): boolean {
  if (l1.kind !== "line" || l2.kind !== "line" || l1.id === l2.id) return false;
  const [a1, b1] = l1.pts, [a2, b2] = l2.pts;
  const den = (b1[0] - a1[0]) * (b2[1] - a2[1]) - (b1[1] - a1[1]) * (b2[0] - a2[0]);
  return Math.abs(den) < 1e-12 * dist(a1, b1) * dist(a2, b2);
}
/**
 * FILLET on two parallel lines, as in AutoCAD: a half circle joins them (a slot end), whatever radius was
 * typed; its diameter is the gap between them. It starts at the end of the first line nearer where it was
 * clicked; the second line is trimmed or extended to end opposite it.
 */
function filletParallel(l1: SkShape, at1: SkPt, l2: SkShape, newId: () => string): { lines: SkShape[]; arc: SkShape; removed: string[]; semi: number } | { error: string } {
  const [a1, b1] = l1.pts, [a2, b2] = l2.pts, L = dist(a1, b1);
  const u: SkPt = [(b1[0] - a1[0]) / L, (b1[1] - a1[1]) / L], nrm: SkPt = [-u[1], u[0]];
  const gap = (a2[0] - a1[0]) * nrm[0] + (a2[1] - a1[1]) * nrm[1], D = Math.abs(gap);
  if (D < 1e-6) return { error: "The lines are on one straight line: there is no gap for a half circle to join." };
  const fromA = dist(at1, a1) <= dist(at1, b1), E1 = fromA ? a1 : b1, out: SkPt = fromA ? [-u[0], -u[1]] : u;
  const T2: SkPt = [r9(E1[0] + nrm[0] * gap), r9(E1[1] + nrm[1] * gap)];
  // The end of the second line toward the half circle moves to T2.
  const ta = (a2[0] - E1[0]) * out[0] + (a2[1] - E1[1]) * out[1], tb = (b2[0] - E1[0]) * out[0] + (b2[1] - E1[1]) * out[1];
  const pts: SkPt[] = ta >= tb ? [T2, b2] : [a2, T2];
  const M: SkPt = [r9((E1[0] + T2[0]) / 2 + out[0] * D / 2), r9((E1[1] + T2[1]) / 2 + out[1] * D / 2)];
  const arc: SkShape = { id: newId(), kind: "arc", pts: [E1, M, T2], h: l1.h, op: "add", v: 2 };
  const used = dist(pts[0], pts[1]) < 1e-6;
  return { lines: used ? [] : [{ ...l2, pts }], arc, removed: used ? [l2.id] : [], semi: r3(D) };
}
