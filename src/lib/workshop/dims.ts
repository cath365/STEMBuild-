// Dimensions on the drawing board (DIM): measurements attached to a shape that move with it and can
// drive it. A dimension is one of:
// - aligned: an edge's true length; "h" / "v": its horizontal / vertical extent (linear);
// - radius / diameter: of a circle (radius also of an arc, or of a polyline's curved edge, where it is
//   measured only: a curved edge is not changed by typing).
// Driving: typing a new value changes the shape. A length is changed by stretching the shape along the
// measured direction: the edge's left (or, straight up and down, bottom) end stays put, and every point
// at or beyond its other end moves, so an L-bracket's leg gets longer and the rest keeps its shape. A
// circle or arc keeps its centre.
// The measured value is always computed from the geometry, never stored, so a dimension can never
// show a number the shape does not have.

import { pruneHatches } from "./hatch";
import { arcGeom, bulgeArc, dist, isBent, shapeProblem, type DimKind, type SkDim, type Sketch, type SkPt, type SkShape } from "./sketch";

export type { DimKind, SkDim };

const r3 = (n: number) => { const v = Math.round(n * 1000) / 1000; return Object.is(v, -0) ? 0 : v; };
const dot = (a: SkPt, b: SkPt) => a[0] * b[0] + a[1] * b[1];
/** The default stand-off of a new dimension line (mm). */
export const DIM_OFF = 8;

/** The edges of a shape in order: rectangle sides, polyline and wall segments, a line. (Curved ones too, as their chords: see isBent.) */
export function dimEdges(s: SkShape): [SkPt, SkPt][] {
  let p: SkPt[], closed: boolean;
  if (s.kind === "rect") { const [[x1, y1], [x2, y2]] = s.pts; p = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]; closed = true; }
  else if (s.kind === "line") { p = s.pts.slice(0, 2); closed = false; }
  else if (s.kind === "poly") { p = s.pts; closed = !s.open; }
  else if (s.kind === "wall") { p = s.pts; closed = !!s.closed; }
  else return [];
  const out: [SkPt, SkPt][] = [];
  for (let i = 0; i + (closed ? 0 : 1) < p.length; i++) out.push([p[i], p[(i + 1) % p.length]]);
  return out;
}

/** A dimension's direction of measure: unit vector u pointing from the edge's start to its end. */
function axisOf(d: SkDim, a: SkPt, b: SkPt): SkPt | null {
  if (d.kind === "h") return [b[0] >= a[0] ? 1 : -1, 0];
  if (d.kind === "v") return [0, b[1] >= a[1] ? 1 : -1];
  const L = dist(a, b);
  return L > 1e-9 ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L] : null;
}

/** What a dimension measures now and where it is drawn, or null when its shape or edge is gone. */
export type DimGeom =
  | { kind: "length"; value: number; a: SkPt; b: SkPt; p1: SkPt; p2: SkPt; text: string; textAt: SkPt; angle: number }
  | { kind: "radial"; value: number; c: SkPt; r: number; from: SkPt; to: SkPt; text: string; textAt: SkPt; angle: number };

const fmt = (v: number) => (Math.round(v * 100) / 100).toString();

export function dimGeom(sk: Sketch, d: SkDim): DimGeom | null {
  const s = sk.shapes.find((x) => x.id === d.shape);
  if (!s) return null;
  if (d.kind === "radius" || d.kind === "diameter") {
    let c: SkPt, r: number;
    if (s.kind === "circle") { c = s.pts[0]; r = dist(s.pts[0], s.pts[1]); }
    else if (d.kind === "radius" && isBent(s, d.edge ?? -1)) { const i = d.edge!, g = bulgeArc(s.pts[i], s.pts[(i + 1) % s.pts.length], s.bulges![i]); if (!g) return null; c = g.c; r = g.r; }
    else if (s.kind === "arc" && d.kind === "radius") { const g = arcGeom(s.pts[0], s.pts[1], s.pts[2]); if (!g) return null; c = g.c; r = g.r; }
    else return null;
    const t = ((d.ang ?? 45) * Math.PI) / 180, u: SkPt = [Math.cos(t), Math.sin(t)];
    const rim: SkPt = [c[0] + r * u[0], c[1] + r * u[1]];
    const from: SkPt = d.kind === "diameter" ? [c[0] - r * u[0], c[1] - r * u[1]] : c;
    const value = d.kind === "diameter" ? 2 * r : r;
    let angle = d.ang ?? 45; if (angle > 90 && angle <= 270) angle -= 180; if (angle > 270) angle -= 360;
    return { kind: "radial", value, c, r, from, to: rim, text: `${d.kind === "diameter" ? "Ø" : "R"}${fmt(value)}`, textAt: [rim[0] + u[0] * 3, rim[1] + u[1] * 3], angle };
  }
  const e = dimEdges(s)[d.edge ?? -1];
  if (!e || isBent(s, d.edge!)) return null;
  const [a, b] = e, u = axisOf(d, a, b);
  if (!u) return null;
  const n: SkPt = [-u[1], u[0]];
  const value = Math.abs(dot([b[0] - a[0], b[1] - a[1]], u));
  // The dimension line runs along u, `off` to the left of the edge's middle.
  const L = (dot(a, n) + dot(b, n)) / 2 + (d.off ?? DIM_OFF);
  const p1: SkPt = [u[0] * dot(a, u) + n[0] * L, u[1] * dot(a, u) + n[1] * L];
  const p2: SkPt = [u[0] * dot(b, u) + n[0] * L, u[1] * dot(b, u) + n[1] * L];
  let angle = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
  if (angle > 90) angle -= 180; if (angle <= -90) angle += 180;
  const side = Math.sign(d.off ?? DIM_OFF) || 1;
  return { kind: "length", value, a, b, p1, p2, text: fmt(value), textAt: [(p1[0] + p2[0]) / 2 + n[0] * 1.5 * side, (p1[1] + p2[1]) / 2 + n[1] * 1.5 * side], angle };
}

/** The dimensions whose shape and edge still exist (others are dropped: erased shapes take theirs). */
export function liveDims(sk: Sketch): SkDim[] {
  return (sk.dims ?? []).filter((d) => dimGeom(sk, d));
}
export function pruneDims(sk: Sketch): Sketch {
  // Hatches of shapes that are gone go the same way.
  if (!sk.dims?.length) return pruneHatches(sk);
  const dims = liveDims(sk);
  return pruneHatches(dims.length === sk.dims.length ? sk : { ...sk, dims });
}

/** Which kinds of dimension fit a shape's edge or rim. */
export function dimKindsFor(s: SkShape, edge?: number): DimKind[] {
  if (s.kind === "circle") return ["diameter", "radius"];
  if (s.kind === "arc" || (edge !== undefined && isBent(s, edge))) return ["radius"];
  return dimEdges(s).length ? ["aligned", "h", "v"] : [];
}

/**
 * The shape with the dimension set to `value` (mm), or why it cannot be. Placed parts are never driven:
 * their size is the real component's.
 */
export function driveDim(sk: Sketch, d: SkDim, value: number): { sketch: Sketch } | { error: string } {
  const s = sk.shapes.find((x) => x.id === d.shape), g = dimGeom(sk, d);
  if (!s || !g) return { error: "That dimension's shape is gone." };
  if (s.comp) return { error: "A placed part is a real component: its size comes from its data and cannot be changed." };
  if (sk.layers?.some((l) => l.locked && l.name === (s.layer ?? "Default"))) return { error: `That shape is on the locked layer ${s.layer ?? "Default"}: unlock it in Layers first.` };
  if (!(value > 0) || !Number.isFinite(value)) return { error: "A dimension must be above 0 mm." };
  if (value > 100000) return { error: "That is too big: under 100000 mm." };
  let next: SkShape;
  if (g.kind === "radial" && s.kind === "poly") return { error: "The radius of a curved edge is measured only. To change it, draw the arc again at the right size and join it (J)." };
  if (g.kind === "radial") {
    const r = d.kind === "diameter" ? value / 2 : value, k = r / g.r;
    // Every point keeps its direction from the centre (the circle's rim point, the arc's three points).
    next = { ...s, pts: s.pts.map((p, i) => (s.kind === "circle" && i === 0 ? p : [r3(g.c[0] + (p[0] - g.c[0]) * k), r3(g.c[1] + (p[1] - g.c[1]) * k)] as SkPt)) };
  } else {
    if (g.value < 1e-9) return { error: d.kind === "h" ? "This edge has no width to change: use a vertical or aligned dimension." : "This edge has no height to change: use a horizontal or aligned dimension." };
    // Toward the right (or up, for a vertical edge), whichever way the edge was drawn.
    let u = axisOf(d, g.a, g.b)!;
    if (u[0] < -1e-9 || (Math.abs(u[0]) <= 1e-9 && u[1] < 0)) u = [-u[0], -u[1]];
    const delta = value - g.value, end = Math.max(dot(g.a, u), dot(g.b, u));
    // Stretch: points at or beyond the edge's end move along u.
    const move = (p: SkPt): SkPt => (dot(p, u) >= end - 1e-6 ? [r3(p[0] + u[0] * delta), r3(p[1] + u[1] * delta)] : p);
    next = { ...s, pts: s.pts.map(move) };
    // A curved edge with one end moved would become a different arc.
    if (s.pts.some((p, i) => { const j = (i + 1) % s.pts.length; return isBent(s, i) && (next.pts[i] === p) !== (next.pts[j] === s.pts[j]); })) return { error: "That would bend a curved edge out of shape. Change it with the lines and arcs apart, then join them again (J)." };
  }
  const problem = shapeProblem(next);
  if (problem) return { error: problem };
  const out: Sketch = { ...sk, shapes: sk.shapes.map((x) => (x.id === s.id ? next : x)) };
  // The edge still has the value asked for (a stretch can fold a shape over itself: then it is refused).
  const check = dimGeom(out, d);
  if (!check || Math.abs(check.value - value) > 0.002) return { error: "That value would fold the shape over itself: change it in smaller steps, or redraw it." };
  return { sketch: out };
}

/** The nearest dimensionable edge or rim to p, within `tol` mm: what DIM picks with a click. */
export function pickDimTarget(sk: Sketch, p: SkPt, tol: number): { shape: string; edge?: number; kind: DimKind; ang?: number } | null {
  let best: { shape: string; edge?: number; kind: DimKind; ang?: number } | null = null, bd = tol;
  for (const s of sk.shapes) {
    if (s.guide) continue;
    if (s.kind === "circle" || s.kind === "arc") {
      const g = s.kind === "circle" ? { c: s.pts[0], r: dist(s.pts[0], s.pts[1]) } : arcGeom(s.pts[0], s.pts[1], s.pts[2]);
      if (!g) continue;
      const e = Math.abs(dist(p, g.c) - g.r);
      if (e < bd) { bd = e; best = { shape: s.id, kind: s.kind === "circle" ? "diameter" : "radius", ang: r3((Math.atan2(p[1] - g.c[1], p[0] - g.c[0]) * 180) / Math.PI) }; }
      continue;
    }
    dimEdges(s).forEach(([a, b], i) => {
      if (isBent(s, i)) {
        const g = bulgeArc(a, b, s.bulges![i]);
        if (!g) return;
        const t = Math.atan2(p[1] - g.c[1], p[0] - g.c[0]), TAU = 2 * Math.PI, rel = (((g.sweep > 0 ? t - g.a0 : g.a0 - t) % TAU) + TAU) % TAU;
        const e = rel <= Math.abs(g.sweep) ? Math.abs(dist(p, g.c) - g.r) : Math.min(dist(p, a), dist(p, b));
        if (e < bd) { bd = e; best = { shape: s.id, edge: i, kind: "radius", ang: r3((t * 180) / Math.PI) }; }
        return;
      }
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      const e = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
      if (e < bd) { bd = e; best = { shape: s.id, edge: i, kind: "aligned" }; }
    });
  }
  return best;
}

/** The stand-off that puts a length dimension's line through point p. */
export function offsetThrough(sk: Sketch, d: SkDim, p: SkPt): number {
  const s = sk.shapes.find((x) => x.id === d.shape), e = s ? dimEdges(s)[d.edge ?? -1] : undefined;
  if (!e) return DIM_OFF;
  const u = axisOf(d, e[0], e[1]);
  if (!u) return DIM_OFF;
  const n: SkPt = [-u[1], u[0]];
  return r3(dot(p, n) - (dot(e[0], n) + dot(e[1], n)) / 2);
}
