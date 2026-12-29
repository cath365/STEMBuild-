// CHAMFER (CHA) on the drawing board, as in AutoCAD: cut a corner off straight. The distances are measured
// from the corner along each of its two edges, so one distance on a square corner is a 45° chamfer.
// - A corner of a rectangle or polyline (the rectangle becomes a polyline), or every corner (P).
// - Two lines: both are trimmed (or extended) and a third line joins them.
// - By length and angle (AutoCAD's A option, typed 2<30): 2 mm along the first edge, the cut at 30° to it;
//   the distance along the other edge follows from the corner's angle.
// The corner is really cut: to get it back, undo. Distances that do not fit the edges are refused.

import { canRound, lineCorner, trimmedTo } from "./fillet";
import { corners, dist, isBent, outlinePolys, shapeProblem, type SkDim, type SkPt, type SkShape } from "./sketch";

const r9 = (n: number) => Math.round(n * 1e9) / 1e9 + 0;
const rp = (p: SkPt): SkPt => [r9(p[0]), r9(p[1])];
/** How far from the corner, along each edge. At a corner the first is along the flatter edge (across), the second along the steeper one (up). */
export type ChamferSize = [number, number];
/** By length and angle: `d` along the first edge, the cut at `ang` degrees to that edge. */
export type ChamferAngle = { d: number; ang: number };
export type ChamferSpec = ChamferSize | ChamferAngle;
export const isAngled = (s: ChamferSpec): s is ChamferAngle => !Array.isArray(s);
export const sizeText = (s: ChamferSpec) => (isAngled(s) ? `${s.d} at ${s.ang}°` : s[0] === s[1] ? `${s[0]}` : `${s[0]} × ${s[1]}`);
/** The chamfer in words with its units: "2 mm", "2 × 3 mm", "2 mm at 30°". */
export const chamText = (s: ChamferSpec) => (isAngled(s) ? `${s.d} mm at ${s.ang}°` : `${sizeText(s)} mm`);
/**
 * The two distances at a corner whose edges are `th` radians apart: as given, or (by length and angle) the
 * length along the first edge and what the cut at that angle takes off the second. Null: the cut would never
 * meet the second edge (the angle is too wide for this corner).
 */
export function sizeAt(s: ChamferSpec, th: number): ChamferSize | null {
  if (!isAngled(s)) return s;
  const a = (s.ang * Math.PI) / 180, den = Math.sin(th + a);
  if (!(den > 1e-9) || th + a >= Math.PI - 1e-9) return null;
  return [s.d, r9((s.d * Math.sin(a)) / den)];
}
const tooWide = (s: ChamferAngle) => ({ error: `A cut at ${s.ang}° never meets the other edge of this corner: use a smaller angle.` });

/** A chamfered shape; `edges[i]` is the edge of the old shape that edge i came from (-1: a new, cut corner). */
export type Chamfered = { shape: SkShape; edges: number[] } | { error: string };

function cut(src: SkShape, pick: (i: number) => boolean, size: ChamferSpec, all: boolean): Chamfered {
  const s: SkShape = src.kind === "rect" ? { ...src, kind: "poly", pts: outlinePolys(src)[0].map((p): SkPt => [p[0], p[1]]) } : src;
  const P = s.pts, n = P.length, closed = !s.open, tooBig = { error: `A chamfer of ${chamText(size)} is too big here: the edges are too short. Use a smaller distance.` };
  const round = new Map((corners(P, s.radii, closed) ?? []).map((c) => [c.at, dist(P[c.at], c.t1)]));
  let wide = false;
  /** What each corner takes off the edge before it and the edge after it. */
  const off: ([number, number] | null)[] = P.map((p, i) => {
    if (!pick(i) || (!closed && (i === 0 || i === n - 1))) return null;
    const a = P[(i - 1 + n) % n], b = P[(i + 1) % n], la = dist(p, a), lb = dist(p, b);
    if (la < 1e-9 || lb < 1e-9 || isBent(s, i) || isBent(s, (i - 1 + n) % n)) return null;
    // Straight on (or right back): not a corner.
    if (Math.abs((a[0] - p[0]) * (b[1] - p[1]) - (a[1] - p[1]) * (b[0] - p[0])) < 1e-9 * la * lb) return null;
    const flat = (q: SkPt, l: number) => Math.abs(q[0] - p[0]) / l;
    const th = Math.acos(Math.max(-1, Math.min(1, ((a[0] - p[0]) * (b[0] - p[0]) + (a[1] - p[1]) * (b[1] - p[1])) / (la * lb))));
    const sz = sizeAt(size, th);
    if (!sz) { wide = true; return null; }
    // The first distance (and, by angle, the length) goes along the flatter edge.
    return flat(a, la) >= flat(b, lb) - 1e-9 ? [sz[0], sz[1]] : [sz[1], sz[0]];
  });
  if (wide && isAngled(size) && (!all || !off.some(Boolean))) return tooWide(size);
  if (!off.some(Boolean)) return { error: all ? "This shape has no corner between two straight edges to chamfer." : "That corner cannot be chamfered: it needs a straight edge on both sides, at an angle to each other." };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, take = (off[i]?.[1] ?? round.get(i) ?? 0) + (off[j]?.[0] ?? round.get(j) ?? 0);
    if (!isBent(s, i) && take > dist(P[i], P[j]) + 1e-9) return tooBig;
  }
  const toward = (i: number, j: number, d: number): SkPt => { const l = dist(P[i], P[j]); return rp([P[i][0] + ((P[j][0] - P[i][0]) / l) * d, P[i][1] + ((P[j][1] - P[i][1]) / l) * d]); };
  type V = { p: SkPt; r: number; bulge: number; edge: number };
  let at: V[] = P.flatMap((p, i): V[] => {
    const o = off[i];
    if (!o) return [{ p, r: s.radii?.[i] ?? 0, bulge: isBent(s, i) ? s.bulges![i] : 0, edge: i }];
    return [{ p: toward(i, (i - 1 + n) % n, o[0]), r: 0, bulge: 0, edge: -1 }, { p: toward(i, (i + 1) % n, o[1]), r: 0, bulge: 0, edge: i }];
  });
  // An edge used up entirely is gone: one point there, not two.
  at = at.filter((v, i) => (i === at.length - 1 && !closed) || v.bulge || dist(v.p, at[(i + 1) % at.length].p) > 1e-6);
  const { radii: _r, bulges: _b, name, ...rest } = s; void _r; void _b;
  const shape: SkShape = {
    ...rest, ...(name && !/-sided polygon$/.test(name) ? { name } : {}), pts: at.map((v) => v.p),
    ...(at.some((v) => v.r > 0) ? { radii: at.map((v) => v.r) } : {}), ...(at.some((v) => v.bulge) ? { bulges: at.map((v) => v.bulge) } : {}),
  };
  return shapeProblem(shape) ? tooBig : { shape, edges: at.map((v) => v.edge) };
}

/** Why a chamfer size cannot be used at all, or null. */
export function badSize(size: ChamferSpec): { error: string } | null {
  if (isAngled(size)) return !(size.d > 0) ? { error: "The chamfer length must be above 0." } : !(size.ang > 0 && size.ang < 180) ? { error: "The chamfer angle must be between 0 and 180 degrees." } : null;
  return !(size[0] > 0 && size[1] > 0) ? { error: "The chamfer distance must be above 0." } : null;
}
const refused = (s: SkShape, size: ChamferSpec): { error: string } | null =>
  !canRound(s) ? { error: "Only corners of rectangles and polylines can be chamfered (or two lines)." } : badSize(size);

/** Cuts corner `vertex` (an index into fillet.cornerPoints(s)) off. */
export function chamferCorner(s: SkShape, vertex: number, size: ChamferSpec): Chamfered {
  const at = s.open ? vertex + 1 : vertex;
  return refused(s, size) ?? cut(s, (i) => i === at, size, false);
}
/** Cuts every corner between straight edges off. */
export function chamferAll(s: SkShape, size: ChamferSpec): Chamfered {
  return refused(s, size) ?? cut(s, () => true, size, true);
}
/** The dimensions of a chamfered shape on the edges they were on (now shorter); one whose edge was used up goes. */
export function chamferDims(dims: SkDim[] | undefined, id: string, edges: number[]): SkDim[] | undefined {
  return dims?.flatMap((d) => {
    if (d.shape !== id || d.edge === undefined) return [d];
    const edge = edges.indexOf(d.edge);
    return edge < 0 ? [] : [{ ...d, edge }];
  });
}

/**
 * Two lines joined by a straight cut, `size[0]` from their corner along the first and `size[1]` along the
 * second (by length and angle: the length along the first, the cut at the angle to it). `at1` / `at2` are
 * where each was clicked: that part is kept. A line used up entirely goes.
 */
export function chamferLines(l1: SkShape, at1: SkPt, l2: SkShape, at2: SkPt, spec: ChamferSpec, newId: () => string): { lines: SkShape[]; cut: SkShape; removed: string[] } | { error: string } {
  const bad = badSize(spec);
  if (bad) return bad;
  const c = lineCorner(l1, at1, l2, at2);
  if ("error" in c) return c;
  const { P, k1, k2 } = c;
  const size = sizeAt(spec, Math.acos(Math.max(-1, Math.min(1, k1.w[0] * k2.w[0] + k1.w[1] * k2.w[1]))));
  if (!size) return tooWide(spec as ChamferAngle);
  if (size[0] > k1.reach + 1e-9 || size[1] > k2.reach + 1e-9) return { error: `A chamfer of ${chamText(spec)} is too big for these lines: they are too short for it. Use a smaller distance.` };
  const T1 = rp([P[0] + k1.w[0] * size[0], P[1] + k1.w[1] * size[0]]), T2 = rp([P[0] + k2.w[0] * size[1], P[1] + k2.w[1] * size[1]]);
  return { ...trimmedTo([[l1, k1, T1], [l2, k2, T2]]), cut: { id: newId(), kind: "line", pts: [T1, T2], h: l1.h, op: "add", v: 2, ...(l1.layer ? { layer: l1.layer } : {}) } };
}
