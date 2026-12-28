// HATCH (H) and ELLIPSE (EL) on the drawing board.
//
// A hatch belongs to a closed shape and follows it (AutoCAD's associative hatch): moving, stretching or
// scaling the shape moves its hatch, and erasing it takes the hatch away. Closed shapes drawn inside it
// (islands: holes, pockets) stay clear. Hatching is drawing only: it never changes the 3D part. Lines are
// spaced from the drawing's origin, so neighbouring hatches with the same pattern line up.

import { circlePoly, dist, isFlat, outlinePolys, resolveSketch, type HatchPattern, type SkHatch, type SkPt, type SkShape, type Sketch } from "./sketch";
import { visibleSketch } from "./layers";

/** The most hatch lines one hatch may have (a tiny spacing on a big area would freeze the board). */
export const MAX_HATCH_LINES = 4000;
export const HATCH_NAME: Record<HatchPattern, string> = { lines: "lines", cross: "cross-hatch", solid: "solid fill" };

/** Can this shape be hatched? A closed shape with an area (not a line, text or placed part's guide). */
export const canHatch = (s: SkShape | undefined) => !!s && !isFlat(s) && !s.comp;

const shapeOutline = (s: SkShape): SkPt[][] => (s.kind === "circle" ? [circlePoly(s.pts[0], dist(s.pts[0], s.pts[1]), false)] : outlinePolys(s));
/** The area a hatch fills, as polygons filled even-odd: the shape, with the closed shapes directly inside it left out. */
export function hatchRegion(sk: Sketch, shapeId: string): SkPt[][] {
  const s = sk.shapes.find((x) => x.id === shapeId);
  if (!canHatch(s)) return [];
  const res = resolveSketch(sk);
  const islands = sk.shapes.filter((x) => x.id !== shapeId && res.get(x.id)?.parent === shapeId && !isFlat(x));
  return [...shapeOutline(s!), ...islands.flatMap(shapeOutline)];
}

/** The pieces of hatch line inside the region, for one family of parallel lines at `ang` degrees. */
function family(polys: SkPt[][], gap: number, ang: number): [SkPt, SkPt][] | null {
  const a = (ang * Math.PI) / 180, u: SkPt = [Math.cos(a), Math.sin(a)], n: SkPt = [-u[1], u[0]];
  const dot = (p: SkPt, v: SkPt) => p[0] * v[0] + p[1] * v[1];
  const all = polys.flat();
  if (!all.length) return [];
  const ns = all.map((p) => dot(p, n)), lo = Math.ceil(Math.min(...ns) / gap), hi = Math.floor(Math.max(...ns) / gap);
  if (hi - lo > MAX_HATCH_LINES) return null;
  const out: [SkPt, SkPt][] = [];
  for (let k = lo; k <= hi; k++) {
    const t = k * gap, hits: number[] = [];
    for (const poly of polys) for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], np = dot(p, n), nq = dot(q, n);
      // Half-open, so a line through a corner is counted once.
      if ((np <= t) === (nq <= t)) continue;
      const f = (t - np) / (nq - np);
      hits.push(dot(p, u) + f * (dot(q, u) - dot(p, u)));
    }
    hits.sort((x, y) => x - y);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (hits[i + 1] - hits[i] < 1e-9) continue;
      const at = (s: number): SkPt => [n[0] * t + u[0] * s, n[1] * t + u[1] * s];
      out.push([at(hits[i]), at(hits[i + 1])]);
      if (out.length > MAX_HATCH_LINES) return null;
    }
  }
  return out;
}

/** The hatch lines of a hatch (none for a solid fill), or null when the spacing is too small for the area. */
export function hatchLines(sk: Sketch, h: SkHatch): [SkPt, SkPt][] | null {
  if (h.pattern === "solid") return [];
  const polys = hatchRegion(sk, h.shape);
  const one = family(polys, h.gap, h.ang);
  if (!one || h.pattern === "lines") return one;
  const two = family(polys, h.gap, h.ang + 90);
  return two && one.length + two.length <= MAX_HATCH_LINES ? [...one, ...two] : null;
}

/** Hatches whose shape is shown (hidden layers hide their hatches too). */
export const shownHatches = (sk: Sketch) => { const v = new Set(visibleSketch(sk).shapes.map((s) => s.id)); return (sk.hatches ?? []).filter((h) => v.has(h.shape)); };
/** Hatches of shapes that are gone go with them; a shape that can no longer be hatched (opened by trim or break) loses its hatch. */
export function pruneHatches(sk: Sketch): Sketch {
  if (!sk.hatches?.length) return sk;
  const ok = new Map(sk.shapes.map((s) => [s.id, canHatch(s)]));
  const hatches = sk.hatches.filter((h) => ok.get(h.shape));
  if (hatches.length === sk.hatches.length) return sk;
  const { hatches: _h, ...rest } = sk; void _h;
  return hatches.length ? { ...sk, hatches } : rest;
}

/**
 * The corners of an ellipse round centre `c`, one half-axis to `axisEnd`, the other `minor` mm long: a closed
 * outline whose corners lie on the true ellipse and whose edges are never more than `tol` mm inside it.
 */
export function ellipsePoints(c: SkPt, axisEnd: SkPt, minor: number, tol = 0.01): SkPt[] {
  const a = dist(c, axisEnd), rot = Math.atan2(axisEnd[1] - c[1], axisEnd[0] - c[0]), b = Math.abs(minor);
  // A chord over a step Δ of the angle is at most Δ²·max|p''|/8 = Δ²·max(a, b)/8 from the curve.
  const big = Math.max(a, b), n = Math.min(1000, Math.max(24, Math.ceil((2 * Math.PI) / Math.sqrt((8 * tol) / big))));
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6, co = Math.cos(rot), si = Math.sin(rot);
  return Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n, x = a * Math.cos(t), y = b * Math.sin(t);
    return [r6(c[0] + x * co - y * si), r6(c[1] + x * si + y * co)] as SkPt;
  });
}
