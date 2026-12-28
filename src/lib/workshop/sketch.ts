// 2D sketches that become 3D: shapes drawn on a plan (in millimetres, Y up) and raised into solids.
// - Shape: a closed outline (any polygon), a rectangle or a circle, raised by its height; "cut"
//   shapes are taken away from what is drawn before them (holes, windows, doorways).
// - Wall: a line drawn through points that gets a thickness, like walls on a floor plan. Corners are
//   mitred (the two wall faces meet in a point) so walls join cleanly; a closed wall makes a ring.
// The sketch is kept on the part, so it can be opened and changed again; its features carry ids that
// start with "sk-", and applying the sketch replaces them.
// Shapes drawn since the precise-drawing update carry v: 2:
// - circles are exact to 0.005 mm: a hole's flat sides lie on the circle (never smaller than typed),
//   a solid circle's corners lie on it (never bigger);
// - op "auto": a closed shape inside another is a hole through it; a shape inside a hole is solid
//   again (an island). Any shape can be switched to "add" (solid) or "cut" (hole) by hand.
// Shapes without v: 2 (drawn before) build exactly as they always did.

import { autoStroke, textReliefPolys, textStrokes, type TextRelief } from "./font";
import type { Feature, PartDef } from "./cad";
import { ensureCCW, offsetPolygon } from "@/lib/design/geometry";
import { offsetPath } from "./path-offset";

export type SkPt = [number, number];
export type SkKind = "poly" | "rect" | "circle" | "wall" | "line" | "arc" | "text";
export type SkShape = {
  id: string; kind: SkKind;
  /**
   * poly / wall: the points; rect: two opposite corners; circle: centre and a point on the rim;
   * line: its two ends; arc: start, a point on the arc, end; text: the start of the baseline and the top of
   * the letters above it (lib/workshop/font).
   */
  pts: SkPt[];
  /** Polylines only: an open polyline (no area: it stays a flat drawing line). Closed when absent. */
  open?: true;
  /**
   * Polylines only: rounded corners (FILLET), the radius at each point (0 or missing: sharp). The
   * points stay where the sharp corners would be; the arcs are exact (see `corners`).
   */
  radii?: number[];
  /**
   * Polylines only: curved edges (JOIN), one number per point for the edge to the next point, as in DXF:
   * tan(sweep / 4), positive = anticlockwise, 0 = straight. The arcs are exact (see `bulgeArc`). A
   * rounded corner (`radii`) needs a straight edge on both sides.
   */
  bulges?: number[];
  /** Walls only: a closed wall goes round back to its first point. Polys are always closed. */
  closed?: boolean;
  /** Raised this high (mm), starting at `z` (mm, default 0). An automatic hole goes through the shape around it instead. */
  h: number; z?: number;
  /** "auto" (v: 2 shapes): a hole when inside a solid shape, solid otherwise. */
  op: "add" | "cut" | "auto";
  /** Walls: thickness (mm). */
  thick?: number;
  name?: string;
  /** 2 = drawn with exact circles and automatic holes. */
  v?: 2;
  /** A guide: reference geometry shown on the drawing (a component's outline, a port zone), never solid. */
  guide?: true;
  /** Placed from a real component's data (lib/workshop/footprints): which part, which placement, what this piece is. */
  comp?: CompRef;
  /** The drawing layer it is on (lib/workshop/layers); none: the Default layer. */
  layer?: string;
  /** Text only: what it says. */
  text?: string;
  /** Text only: raised from, or engraved into, the top of the solid under it (none: a flat label). */
  relief?: TextRelief;
};
/** Hatching (HATCH) inside a closed shape, which it follows; shapes inside that shape (islands) stay clear. */
export type SkHatch = { id: string; shape: string; pattern: HatchPattern; /** Line spacing (mm). */ gap: number; /** Line angle (degrees). */ ang: number };
export type HatchPattern = "lines" | "cross" | "solid";
export type CompRef = {
  /** The component's data id (data/components/*.json). */
  id: string;
  /** All pieces of one placed component share this. */
  group: string;
  role: "outline" | "hole" | "keepout" | "port";
  /** Holes: the hole in the real board (mm), from the data; the plate hole is sized from it. */
  boardD?: number;
  /** Holes: how the part is fixed (see footprints.ts MOUNTS). */
  mount?: "clear" | "tap" | "insert";
};
/** Dimensions (lib/workshop/dims): measurements attached to shapes, drawn and exported with the plan. */
export type DimKind = "aligned" | "h" | "v" | "radius" | "diameter";
export type SkDim = {
  id: string;
  /** The shape measured. */
  shape: string;
  kind: DimKind;
  /** Lengths: which edge (from point `edge` to the next one, as in dimEdges). */
  edge?: number;
  /** Lengths: how far the dimension line stands off the edge (mm, signed: + to the left of the edge as measured). */
  off?: number;
  /** Radius / diameter: the direction the leader points (degrees). */
  ang?: number;
};

/**
 * A drawing layer. Hidden: not on the plan, not picked or snapped to, not exported (it still builds in
 * 3D: hiding never changes the part). Locked: shown and snapped to, but its shapes cannot be picked or changed.
 */
export type SkLayer = { name: string; hidden?: true; locked?: true };
export const DEFAULT_LAYER = "Default";
/** Layer names: a letter or digit, then letters, digits, _ and - (they become DXF layer names). */
export const LAYER_NAME = /^[A-Za-z0-9][\w-]{0,29}$/;
export const layerOf = (s: SkShape) => s.layer ?? DEFAULT_LAYER;
const layerFlag = (sk: Sketch, s: SkShape, f: "hidden" | "locked") => !!sk.layers?.some((l) => l.name === layerOf(s) && l[f]);
export const isHiddenShape = (sk: Sketch, s: SkShape) => layerFlag(sk, s, "hidden");
export const isLockedShape = (sk: Sketch, s: SkShape) => layerFlag(sk, s, "locked");
export type Sketch = { shapes: SkShape[]; grid: number; dims?: SkDim[]; layers?: SkLayer[]; hatches?: SkHatch[] };

export const SKETCH_PREFIX = "sk-";
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export const dist = (a: SkPt, b: SkPt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Direction of a segment in degrees, 0° = +X, counter-clockwise. */
export const angleOf = (a: SkPt, b: SkPt) => ((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 360) % 360;
export function polyArea(p: SkPt[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; }
  return s / 2;
}

/**
 * Where the pointer snaps: with `ortho` (like AutoCAD's F8 / holding Shift) the new segment from
 * `from` is horizontal or vertical; with angle snapping it turns in 15° steps; its length (and a
 * free point) snaps to the grid.
 */
export function snap(p: SkPt, grid: number, from?: SkPt | null, mode: "free" | "ortho" | "angle" = "free"): SkPt {
  const g = (v: number) => (grid > 0 ? Math.round(v / grid) * grid : v);
  if (!from || mode === "free") return [r3(g(p[0])), r3(g(p[1]))];
  const len = g(dist(from, p));
  let a = Math.atan2(p[1] - from[1], p[0] - from[0]);
  const step = mode === "ortho" ? Math.PI / 2 : Math.PI / 12;
  a = Math.round(a / step) * step;
  return [r3(from[0] + len * Math.cos(a)), r3(from[1] + len * Math.sin(a))];
}
/** The point `len` mm from `from` in the direction of `toward` (typing an exact length while drawing). */
export function pointAt(from: SkPt, toward: SkPt, len: number): SkPt {
  const d = dist(from, toward) || 1;
  const ux = d > 1e-9 ? (toward[0] - from[0]) / d : 1, uy = d > 1e-9 ? (toward[1] - from[1]) / d : 0;
  return [r3(from[0] + ux * len), r3(from[1] + uy * len)];
}

/** The outline of a wall of thickness `t` along `pts` (mitred corners, mitre limited to 4 × t). */
export function wallPolys(pts: SkPt[], t: number, closed: boolean): SkPt[][] {
  const p = pts.filter((q, i) => i === 0 || dist(q, pts[i - 1]) > 1e-6);
  if (closed && p.length > 2 && dist(p[0], p[p.length - 1]) < 1e-6) p.pop();
  if (p.length < 2) return [];
  const n = p.length, h = t / 2;
  const dir = (i: number): SkPt => { const a = p[i], b = p[(i + 1) % n]; const d = dist(a, b) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
  /** Offset of point i to the left (side = 1) or right (side = −1) of the line. */
  const off = (i: number, side: 1 | -1): SkPt => {
    const hasPrev = closed || i > 0, hasNext = closed || i < n - 1;
    const d1 = hasPrev ? dir((i - 1 + n) % n) : dir(i), d2 = hasNext ? dir(i) : dir((i - 1 + n) % n);
    const n1: SkPt = [-d1[1], d1[0]], n2: SkPt = [-d2[1], d2[0]];
    let mx = n1[0] + n2[0], my = n1[1] + n2[1];
    const ml = Math.hypot(mx, my);
    if (ml < 1e-9) { mx = n2[0]; my = n2[1]; } else { mx /= ml; my /= ml; }
    const cos = mx * n2[0] + my * n2[1];
    const k = Math.min(4, 1 / Math.max(cos, 1e-6));
    return [r3(p[i][0] + side * mx * h * k), r3(p[i][1] + side * my * h * k)];
  };
  const left = p.map((_, i) => off(i, 1)), right = p.map((_, i) => off(i, -1));
  return closed && n > 2 ? [left, right] : [[...left, ...right.reverse()]];
}

/**
 * Lines, arcs and open polylines have no area: they stay flat on the drawing (construction and
 * outline geometry, like AutoCAD's), are never raised into the solid and never make holes.
 */
export const isFlat = (s: SkShape) => !!s.guide || s.kind === "line" || s.kind === "arc" || s.kind === "text" || (s.kind === "poly" && !!s.open);

/** The circle through three points (centre, radius), or null when they are in a line. */
export function circleThrough(a: SkPt, b: SkPt, c: SkPt): { c: SkPt; r: number } | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const span = Math.max(dist(a, b), dist(b, c), dist(a, c));
  if (!(span > 1e-9) || Math.abs(d) < 1e-9 * span * span) return null;
  const a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
  const ux = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const uy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { c: [ux, uy], r: Math.hypot(a[0] - ux, a[1] - uy) };
}
/**
 * An arc through start a, a point b on it, and end c: its centre, radius, start angle and signed sweep
 * (radians; positive = anticlockwise). Null when the points are in a line (no arc passes through them).
 */
export function arcGeom(a: SkPt, b: SkPt, c: SkPt): { c: SkPt; r: number; a0: number; sweep: number } | null {
  const circ = circleThrough(a, b, c);
  if (!circ || dist(a, c) < 1e-9) return null;
  const ang = (p: SkPt) => Math.atan2(p[1] - circ.c[1], p[0] - circ.c[0]);
  const TAU = 2 * Math.PI, ccw = (from: number, to: number) => (((to - from) % TAU) + TAU) % TAU;
  const a0 = ang(a), toB = ccw(a0, ang(b)), toC = ccw(a0, ang(c));
  // Anticlockwise from a reaches b before c: the arc runs anticlockwise; otherwise clockwise.
  return { c: circ.c, r: circ.r, a0, sweep: toB < toC ? toC : toC - TAU };
}
/**
 * The 3-point form of an arc given by centre, start and the direction of its end (AutoCAD's
 * centre-start-end: anticlockwise from the start). Null when the end lies in the start direction.
 */
export function arcFromCentre(c: SkPt, start: SkPt, endDir: SkPt): [SkPt, SkPt, SkPt] | null {
  const r = dist(c, start);
  if (!(r > 1e-9) || dist(c, endDir) < 1e-9) return null;
  const a0 = Math.atan2(start[1] - c[1], start[0] - c[0]), a1 = Math.atan2(endDir[1] - c[1], endDir[0] - c[0]);
  const TAU = 2 * Math.PI, sweep = (((a1 - a0) % TAU) + TAU) % TAU;
  if (sweep < 1e-9) return null;
  const at = (a: number): SkPt => [r3(c[0] + r * Math.cos(a)), r3(c[1] + r * Math.sin(a))];
  return [start, at(a0 + sweep / 2), at(a1)];
}
/** Points along an arc, never more than `tol` mm from the true curve. */
export function arcPoints(a: SkPt, b: SkPt, c: SkPt, tol = 0.01): SkPt[] {
  const g = arcGeom(a, b, c);
  if (!g) return [a, c];
  const n = Math.max(2, Math.ceil((Math.abs(g.sweep) / (2 * Math.PI)) * circleSegments(g.r, tol)));
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? a : i === n ? c : [g.c[0] + g.r * Math.cos(g.a0 + (g.sweep * i) / n), g.c[1] + g.r * Math.sin(g.a0 + (g.sweep * i) / n)] as SkPt));
}

/** A rounded corner: at point `at`, the arc of radius r round centre c from t1 (on the edge before) to t2 (on the edge after). */
export type Corner = { at: number; c: SkPt; r: number; t1: SkPt; t2: SkPt; a0: number; sweep: number };
const hasRadii = (s: SkShape) => s.kind === "poly" && !!s.radii?.some((r) => r > 0);
/** Is edge i (from point i to the next one) of this polyline an arc? */
export const isBent = (s: SkShape, i: number) => s.kind === "poly" && !!s.bulges?.[i] && (!s.open || i < s.pts.length - 1);
/** Has this polyline any curved edges? */
export const hasBends = (s: SkShape) => s.kind === "poly" && s.pts.some((_, i) => isBent(s, i));
/** The largest bulge kept: just under a full turn. */
export const MAX_BULGE = 10000;
/** The arc a bulge draws from a to b: centre, radius, start angle and signed sweep (radians). */
export function bulgeArc(a: SkPt, b: SkPt, bulge: number): { c: SkPt; r: number; a0: number; sweep: number } | null {
  const d = dist(a, b);
  if (!bulge || d < 1e-12) return null;
  const sweep = 4 * Math.atan(bulge), r = d / (2 * Math.abs(Math.sin(sweep / 2)));
  // The centre is on the chord's perpendicular, to the left of a→b for an anticlockwise arc under 180°.
  const m: SkPt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], h = (d / 2) / Math.tan(sweep / 2);
  const nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d;
  const c: SkPt = [m[0] + nx * h, m[1] + ny * h];
  return { c, r, a0: Math.atan2(a[1] - c[1], a[0] - c[0]), sweep };
}
/** The signed area inside a closed path whose edges may be arcs (positive: anticlockwise). */
export function pathArea(pts: SkPt[], bulges?: number[]): number {
  let area = polyArea(pts);
  if (bulges) pts.forEach((p, i) => {
    const g = bulgeArc(p, pts[(i + 1) % pts.length], bulges[i] ?? 0);
    if (g) area += (g.r * g.r * (g.sweep - Math.sin(g.sweep))) / 2;
  });
  return area;
}
/**
 * A piece of a path, exact: a straight part or an arc. `edge`: the edge it is on (from that point to the
 * next); `corner`: the rounded corner it is.
 */
export type PathPiece = { kind: "seg"; a: SkPt; b: SkPt; edge: number } | { kind: "arc"; c: SkPt; r: number; a0: number; sweep: number; edge?: number; corner?: number };
/** A polyline's pieces in order, its rounded corners and curved edges as true arcs; null when a radius does not fit. */
export function pathPieces(pts: SkPt[], closed: boolean, radii?: number[], bulges?: number[]): PathPiece[] | null {
  const n = pts.length, cs = corners(pts, radii, closed);
  if (!cs) return null;
  const by = new Map(cs.map((c) => [c.at, c])), out: PathPiece[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, end = by.get(j), g = bulges?.[i] ? bulgeArc(pts[i], pts[j], bulges[i]) : null;
    if (g) out.push({ kind: "arc", ...g, edge: i });
    else out.push({ kind: "seg", a: by.get(i)?.t2 ?? pts[i], b: end?.t1 ?? pts[j], edge: i });
    if (end) out.push({ kind: "arc", c: end.c, r: end.r, a0: end.a0, sweep: end.sweep, corner: j });
  }
  return out;
}
/**
 * The rounded corners of a path with a radius per point, exact. Null when a radius does not fit:
 * the arcs at the two ends of an edge must not need more than the edge's length. A radius on a
 * straight-through point, or on the ends of an open path, is ignored.
 */
export function corners(pts: SkPt[], radii: number[] | undefined, closed: boolean): Corner[] | null {
  const n = pts.length, out: Corner[] = [], tan = new Array<number>(n).fill(0);
  if (!radii) return out;
  for (let i = 0; i < n; i++) {
    const r = radii[i] ?? 0;
    if (!(r > 0) || (!closed && (i === 0 || i === n - 1))) continue;
    const P = pts[i], A = pts[(i - 1 + n) % n], B = pts[(i + 1) % n], la = dist(P, A), lb = dist(P, B);
    if (la < 1e-9 || lb < 1e-9) return null;
    const u1: SkPt = [(A[0] - P[0]) / la, (A[1] - P[1]) / la], u2: SkPt = [(B[0] - P[0]) / lb, (B[1] - P[1]) / lb];
    const th = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));   // the angle between the two edges
    if (th > Math.PI - 1e-9) continue;   // straight on: no corner to round
    if (th < 1e-9) return null;          // the path turns right back: no arc fits
    const t = r / Math.tan(th / 2), cd = r / Math.sin(th / 2);
    const bl = Math.hypot(u1[0] + u2[0], u1[1] + u2[1]), bis: SkPt = [(u1[0] + u2[0]) / bl, (u1[1] + u2[1]) / bl];
    const c: SkPt = [P[0] + bis[0] * cd, P[1] + bis[1] * cd];
    const t1: SkPt = [P[0] + u1[0] * t, P[1] + u1[1] * t], t2: SkPt = [P[0] + u2[0] * t, P[1] + u2[1] * t];
    const a0 = Math.atan2(t1[1] - c[1], t1[0] - c[0]);
    let sweep = Math.atan2(t2[1] - c[1], t2[0] - c[0]) - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep <= -Math.PI) sweep += 2 * Math.PI;
    tan[i] = t;
    out.push({ at: i, c, r, t1, t2, a0, sweep });
  }
  for (let i = 0; i < (closed ? n : n - 1); i++) if (tan[i] + tan[(i + 1) % n] > dist(pts[i], pts[(i + 1) % n]) + 1e-9) return null;
  return out;
}
/**
 * A path with its corners rounded and its curved edges (`bulges`) drawn, as points. `bigger`: each arc is drawn so the enclosed area is
 * never smaller than the true one (holes); otherwise never bigger (solids); within `tol` mm.
 */
export function roundedPath(pts: SkPt[], radii: number[] | undefined, closed: boolean, bigger = false, tol = CIRCLE_TOL, bulges?: number[]): SkPt[] {
  const cs = corners(pts, radii, closed), bent = !!bulges?.some((b) => b);
  if (!cs || (!cs.length && !bent)) return pts;
  const by = new Map(cs.map((c) => [c.at, c])), ccw = pathArea(pts, bulges) > 0, out: SkPt[] = [];
  /** An arc as points, from t1 to (but without) its end. */
  const bend = (c: { c: SkPt; r: number; a0: number; sweep: number }, t1: SkPt) => {
    const m = Math.max(1, Math.ceil((Math.abs(c.sweep) / (2 * Math.PI)) * circleSegments(c.r, tol))), step = c.sweep / m;
    // The enclosed area is on the centre's side of a convex corner, away from it at an inside corner.
    const convex = closed && (c.sweep > 0) === ccw;
    const outer = closed ? convex === bigger : false;
    out.push(t1);
    if (outer) {
      // Corners outside the arc: every side touches it (tangent at both ends).
      const R = c.r / Math.cos(step / 2);
      for (let k = 0; k < m; k++) { const a = c.a0 + step * (k + 0.5); out.push([c.c[0] + R * Math.cos(a), c.c[1] + R * Math.sin(a)]); }
    } else for (let k = 1; k < m; k++) { const a = c.a0 + step * k; out.push([c.c[0] + c.r * Math.cos(a), c.c[1] + c.r * Math.sin(a)]); }
  };
  pts.forEach((p, i) => {
    const c = by.get(i);
    if (c) { bend(c, c.t1); out.push(c.t2); return; }
    const g = bent && (closed || i < pts.length - 1) ? bulgeArc(p, pts[(i + 1) % pts.length], bulges![i] ?? 0) : null;
    if (g) bend(g, p); else out.push(p);
  });
  // Arcs that use a whole edge meet: one point there, not two.
  const clean = out.filter((q, i) => i === 0 || dist(q, out[i - 1]) > 1e-9);
  if (closed && clean.length > 1 && dist(clean[0], clean[clean.length - 1]) < 1e-9) clean.pop();
  return clean;
}

/** How a shape is drawn on the plan: its lines, each closed or open. */
export function shapeLines(s: SkShape): { pts: SkPt[]; closed: boolean }[] {
  if (s.kind === "line") return [{ pts: s.pts.slice(0, 2), closed: false }];
  if (s.kind === "text") return textStrokes(s).map((pts) => ({ pts, closed: false }));
  if (s.kind === "arc") return s.pts.length === 3 ? [{ pts: arcPoints(s.pts[0], s.pts[1], s.pts[2]), closed: false }] : [];
  if (s.kind === "poly" && s.open) return [{ pts: hasRadii(s) || hasBends(s) ? roundedPath(s.pts, s.radii, false, false, 0.01, s.bulges) : s.pts, closed: false }];
  return outlinePolys(s).map((pts) => ({ pts, closed: true }));
}

/** The plan outline(s) of a shape, as polygons (filled even-odd). Flat shapes (lines, arcs, open polylines, guides) have none. */
export function shapePolys(s: SkShape): SkPt[][] {
  return isFlat(s) ? [] : outlinePolys(s);
}
/** The closed outline(s) a shape is drawn with, even when it is a guide (a component outline). */
export function outlinePolys(s: SkShape): SkPt[][] {
  if (s.kind === "line" || s.kind === "arc" || s.kind === "text" || (s.kind === "poly" && s.open)) return [];
  switch (s.kind) {
    case "rect": {
      const [[x1, y1], [x2, y2]] = s.pts;
      return [[[x1, y1], [x2, y1], [x2, y2], [x1, y2]]];
    }
    case "circle": {
      const r = dist(s.pts[0], s.pts[1]), [cx, cy] = s.pts[0];
      return [Array.from({ length: 48 }, (_, i) => [r3(cx + r * Math.cos((i / 48) * Math.PI * 2)), r3(cy + r * Math.sin((i / 48) * Math.PI * 2))] as SkPt)];
    }
    case "wall": return wallPolys(s.pts, s.thick ?? 4, !!s.closed);
    default: return s.pts.length >= 3 ? [hasRadii(s) || hasBends(s) ? roundedPath(s.pts, s.radii, true, false, 0.01, s.bulges) : s.pts] : [];
  }
}

/** Why a shape cannot be raised yet, or null when it can. */
export function shapeProblem(s: SkShape): string | null {
  if (!isFlat(s) && !(s.h > 0)) return "Give it a height above 0 mm.";
  if (s.kind === "rect") { const [[x1, y1], [x2, y2]] = s.pts; if (Math.abs(x2 - x1) < 0.1 || Math.abs(y2 - y1) < 0.1) return "The rectangle has no area."; }
  if (s.kind === "circle" && dist(s.pts[0], s.pts[1]) < 0.05) return "The circle has no size.";
  if (s.kind === "text" && (s.pts.length !== 2 || dist(s.pts[0], s.pts[1]) < 0.5)) return "Text needs a height of at least 0.5 mm.";
  if (s.kind === "text" && !s.text?.trim()) return "The text is empty.";
  if (s.kind === "line" && (s.pts.length !== 2 || dist(s.pts[0], s.pts[1]) < 0.001)) return "The line has no length.";
  if (s.kind === "arc" && (s.pts.length !== 3 || !arcGeom(s.pts[0], s.pts[1], s.pts[2]))) return "No arc passes through these points (they are in a line, or the start is the end).";
  if (s.kind === "poly" && s.open && (s.pts.length < 2 || s.pts.slice(1).every((p) => dist(p, s.pts[0]) < 0.001))) return "A polyline needs at least 2 different points.";
  if (s.kind === "poly" && !s.open && (s.pts.length < 3 || Math.abs(pathArea(s.pts, s.bulges)) < 0.01)) return "An outline needs at least 3 points around an area.";
  if (hasRadii(s) && s.radii!.some((r, i) => r > 0 && (isBent(s, i) || isBent(s, (i - 1 + s.pts.length) % s.pts.length)))) return "A rounded corner needs a straight edge on both sides.";
  if (hasRadii(s) && !corners(s.pts, s.radii, !s.open)) return "A rounded corner is too big for its edges: use a smaller radius.";
  if (s.kind === "wall") { if (s.pts.length < 2) return "A wall needs at least 2 points."; if (!((s.thick ?? 0) > 0)) return "Give the wall a thickness."; }
  return null;
}

/** Largest distance an exact circle's facets may be from the true circle (mm). */
export const CIRCLE_TOL = 0.005;
/** How many flat sides a circle of radius r needs to stay within `tol` of the true circle. */
export function circleSegments(r: number, tol = CIRCLE_TOL) {
  const c = 1 - tol / Math.max(r, 1e-9);
  return Math.min(720, Math.max(16, c <= -1 ? 16 : Math.ceil(Math.PI / Math.acos(c))));
}
/**
 * An exact circle as a polygon (counter-clockwise). `outside`: the flat sides touch the circle and the
 * corners stand out (a hole is never smaller than drawn); otherwise the corners lie on the circle (a
 * solid is never bigger).
 */
export function circlePoly(c: SkPt, r: number, outside: boolean): SkPt[] {
  const n = circleSegments(r), R = outside ? r / Math.cos(Math.PI / n) : r;
  // Outside: a corner half a step round, so the sides' middles fall on 0°, 90°, … (the circle's extremes).
  const a0 = outside ? Math.PI / n : 0;
  return Array.from({ length: n }, (_, i) => { const a = a0 + (2 * Math.PI * i) / n; return [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)] as SkPt; });
}

const isArea = (s: SkShape) => s.kind !== "wall" && !isFlat(s);
function inPolys(p: SkPt, polys: SkPt[][]) {
  let inside = false;
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segmentsCross(a: SkPt, b: SkPt, c: SkPt, d: SkPt) {
  const o = (p: SkPt, q: SkPt, r: SkPt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}
/** Is shape b wholly inside shape a (every corner inside, no edges crossing)? */
function insideOf(b: SkPt[][], a: SkPt[][]) {
  if (!b[0]?.every((p) => inPolys(p, a))) return false;
  for (const pb of b) for (let i = 0; i < pb.length; i++) for (const pa of a) for (let j = 0; j < pa.length; j++)
    if (segmentsCross(pb[i], pb[(i + 1) % pb.length], pa[j], pa[(j + 1) % pa.length])) return false;
  return true;
}

export type Resolved = { op: "add" | "cut"; auto: boolean; parent?: string; depth: number };
/**
 * What every shape becomes: for "auto" shapes, a hole when the smallest shape around it is solid, and
 * solid when it has nothing around it or sits inside a hole. Shapes with "add" / "cut" are as set.
 */
export function resolveSketch(sk: Sketch): Map<string, Resolved> {
  const areas = sk.shapes.filter((s) => isArea(s) && !shapeProblem(s)).map((s) => ({ s, polys: shapePolys(s), area: Math.abs(polyArea(shapePolys(s)[0] ?? [])) }));
  const parent = new Map<string, string>();
  for (const b of areas) {
    let best: (typeof areas)[number] | null = null;
    // Only a shape it shares height with: a block standing on top of a plate is not inside it.
    const bz = b.s.z ?? 0, over = (a: (typeof areas)[number]) => { const az = a.s.z ?? 0; return bz < az + a.s.h - 1e-9 && bz + b.s.h > az + 1e-9; };
    // A component's mounting hole goes through whatever plate it is on, at any height.
    const anyZ = b.s.comp?.role === "hole";
    for (const a of areas) if (a !== b && a.area > b.area + 1e-9 && (anyZ || over(a)) && insideOf(b.polys, a.polys) && (!best || a.area < best.area)) best = a;
    if (best) parent.set(b.s.id, best.s.id);
  }
  const byId = new Map(sk.shapes.map((s) => [s.id, s]));
  const out = new Map<string, Resolved>();
  const resolve = (id: string, guard = 0): Resolved => {
    const done = out.get(id); if (done) return done;
    const s = byId.get(id)!, p = parent.get(id);
    const up = p && guard < 400 ? resolve(p, guard + 1) : null;
    // A component's mounting hole is always a hole, never a post (with nothing round it, it makes nothing).
    const op = s.op !== "auto" ? s.op : s.comp?.role === "hole" ? "cut" : !up ? "add" : up.op === "add" ? "cut" : "add";
    const r: Resolved = { op, auto: s.op === "auto", ...(p ? { parent: p } : {}), depth: up ? up.depth + 1 : 0 };
    out.set(id, r);
    return r;
  };
  for (const s of sk.shapes) resolve(s.id);
  return out;
}

/** A v: 2 shape's outline, holes grown by `grow` mm on every side (FDM hole compensation). */
function exactPolys(s: SkShape, hole: boolean, grow: number): SkPt[][] {
  if (s.kind === "circle") return [circlePoly(s.pts[0], dist(s.pts[0], s.pts[1]) + grow, hole)];
  if ((hasRadii(s) || hasBends(s)) && !s.open) {
    // Rounded corners and curved edges, exact: a hole never smaller than drawn, a solid never bigger; widened for printing.
    const p = roundedPath(s.pts, s.radii, true, hole, CIRCLE_TOL, s.bulges);
    if (!grow) return [p];
    const wide = offsetPath(p, polyArea(p) > 0 ? -grow : grow, true);
    return [wide ?? p];
  }
  if (!grow) return shapePolys(s);
  if (s.kind === "rect") {
    const [[x1, y1], [x2, y2]] = s.pts, lx = Math.min(x1, x2) - grow, hx = Math.max(x1, x2) + grow, ly = Math.min(y1, y2) - grow, hy = Math.max(y1, y2) + grow;
    return [[[lx, ly], [hx, ly], [hx, hy], [lx, hy]]];
  }
  if (s.kind === "poly") return [offsetPolygon(ensureCCW(s.pts.map(([x, y]) => ({ x, y }))), grow).map((q): SkPt => [q.x, q.y])];
  return shapePolys(s);
}

export type SketchBuild = {
  /** FDM hole compensation (mm added to each hole's width): holes of shapes drawn with v: 2 print this much wider. */
  holeComp?: number;
};

/** Is a component's mounting hole on a plate (inside a solid shape), so that it goes through it? */
export const holeHasPlate = (res: Map<string, Resolved>, id: string) => { const p = res.get(id)?.parent; return !!p && res.get(p)?.op === "add"; };

/**
 * The part features for a sketch. Shapes are built in drawing order (a cut takes away from what is
 * above it), except holes and islands found automatically, which follow, inner ones last.
 */
export function sketchFeatures(sk: Sketch, opts: SketchBuild = {}): Feature[] {
  const res = resolveSketch(sk);
  const byId = new Map(sk.shapes.map((s) => [s.id, s]));
  const first: SkShape[] = [], later: SkShape[] = [];
  for (const s of sk.shapes) {
    if (shapeProblem(s) || isFlat(s)) continue;
    (s.op === "auto" && (res.get(s.id)?.depth ?? 0) > 0 ? later : first).push(s);
  }
  later.sort((a, b) => res.get(a.id)!.depth - res.get(b.id)!.depth);
  const out: Feature[] = [];
  for (const s of [...first, ...later]) {
    const id = `${SKETCH_PREFIX}${s.id}`, r = res.get(s.id)!, op = r.op;
    if (s.v !== 2) {
      // Drawn before precise drawing: built exactly as it always was.
      const z = s.z ?? 0;
      if (s.kind === "circle") { out.push({ id, type: "cylinder", d: r3(dist(s.pts[0], s.pts[1]) * 2), h: s.h, at: [s.pts[0][0], s.pts[0][1], z], axis: "z", op }); continue; }
      out.push({ id, type: "outline", name: s.name ?? (s.kind === "wall" ? "Wall" : "Sketch"), polys: shapePolys(s), h: s.h, at: [0, 0, z], op });
      continue;
    }
    const hole = op === "cut";
    // A component's mounting hole with no plate round it (or in a hole already) makes nothing.
    if (s.comp?.role === "hole" && !holeHasPlate(res, s.id)) continue;
    // An automatic hole goes right through the shape it is in.
    const host = s.op === "auto" && hole && r.parent ? byId.get(r.parent) : undefined;
    const z = host ? (host.z ?? 0) : (s.z ?? 0), h = host ? host.h : s.h;
    // Component holes are drawn at their preset sizes, which already allow for printing.
    const grow = hole && s.kind !== "wall" && !s.comp ? Math.max(0, opts.holeComp ?? 0) / 2 : 0;
    out.push({ id, type: "outline", name: s.name ?? (s.kind === "wall" ? "Wall" : hole ? "Hole" : "Sketch"), polys: exactPolys(s, hole, grow), h, at: [0, 0, z], op });
  }
  out.push(...textFeatures(sk, res));
  return out;
}

/** The solid a text stands on or is engraved into: the smallest solid shape under the middle of its letters. */
export function textHost(sk: Sketch, s: SkShape, res: Map<string, Resolved> = resolveSketch(sk)): SkShape | undefined {
  const pts = textStrokes(s).flat();
  if (!pts.length) return undefined;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), c: SkPt = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  let best: SkShape | undefined, bestA = Infinity;
  for (const a of sk.shapes) {
    if (isFlat(a) || shapeProblem(a) || res.get(a.id)?.op !== "add" || a.comp) continue;
    const polys = shapePolys(a);
    let inside = false;
    for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > c[1]) !== (yj > c[1]) && c[0] < ((xj - xi) * (c[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    const area = Math.abs(polyArea(polys[0] ?? []));
    if (inside && area < bestA) { best = a; bestA = area; }
  }
  return best;
}
/** Raised and engraved text: letters on the top of the solid under them, or cut down into it. After every other feature. */
function textFeatures(sk: Sketch, res: Map<string, Resolved>): Feature[] {
  const out: Feature[] = [];
  for (const s of sk.shapes) {
    if (s.kind !== "text" || !s.relief || shapeProblem(s)) continue;
    const host = textHost(sk, s, res), top = host ? (host.z ?? 0) + host.h : (s.z ?? 0);
    // Engraved text needs something to be cut into.
    if (s.relief.mode === "engrave" && !host) continue;
    const d = s.relief.depth, polys = textReliefPolys(s, s.relief.stroke ?? autoStroke(dist(s.pts[0], s.pts[1])));
    if (!polys.length) continue;
    // Raised letters sink 0.01 mm into the top so they fuse with it; an engraving starts 0.5 mm above the top so it cuts cleanly.
    const raise = s.relief.mode === "raise", sunk = host && raise ? 0.01 : 0;
    out.push({ id: `${SKETCH_PREFIX}${s.id}`, type: "outline", name: `Text "${s.text}"`, polys, union: true,
      h: raise ? d + sunk : d + 0.5, at: [0, 0, raise ? top - sunk : top - d], op: raise ? "add" : "cut" });
  }
  return out;
}

/** The part with its sketch applied: the previous sketch features are replaced, other features kept. */
export function applySketch(part: PartDef, sk: Sketch, opts: SketchBuild = {}): PartDef {
  const keep = part.features.filter((f) => !f.id.startsWith(SKETCH_PREFIX));
  const made = sketchFeatures(sk, opts);
  // Sketch solids go first, so features added by hand afterwards (holes, fillets) still act on them.
  return { ...part, sketch: sk, features: [...made, ...keep] };
}

/** Does FDM hole compensation change this part (has it holes drawn with exact sizes)? */
export const hasCompensatedHoles = (part: PartDef) => {
  if (!part.sketch) return false;
  const res = resolveSketch(part.sketch);
  return part.sketch.shapes.some((s) => s.v === 2 && isArea(s) && !s.comp && res.get(s.id)?.op === "cut");
};
/**
 * The part as it should be printed: holes drawn on the board widened by `comp` mm (the part's own
 * scale is allowed for, so the printed hole is `comp` wider). Unchanged when there is nothing to widen.
 */
export function forPrinting(part: PartDef, comp: number): PartDef {
  if (!(comp > 0) || !part.sketch || !hasCompensatedHoles(part)) return part;
  return applySketch(part, part.sketch, { holeComp: comp / (part.scale && part.scale > 0 ? part.scale : 1) });
}

/** Lengths of every straight edge of a shape, for the dimensions shown on the plan. */
export function edgeLengths(s: SkShape): { a: SkPt; b: SkPt; len: number }[] {
  if (s.kind === "circle") return [];
  if (s.kind === "arc" || s.kind === "text") return [];
  const p = s.kind === "rect" ? outlinePolys(s)[0] : s.pts;
  const closed = s.kind === "wall" ? !!s.closed : s.kind !== "line" && !s.open;
  const out: { a: SkPt; b: SkPt; len: number }[] = [];
  for (let i = 0; i + (closed ? 0 : 1) < p.length; i++) { if (isBent(s, i)) continue; const a = p[i], b = p[(i + 1) % p.length]; out.push({ a, b, len: dist(a, b) }); }
  return out;
}

/** A shape's component reference read from a file, checked; undefined when there is none or it is broken. */
function cleanComp(raw: unknown): { comp: CompRef } | undefined {
  const c = raw as Record<string, unknown> | undefined;
  if (!c || typeof c.id !== "string" || !/^[\w-]{1,60}$/.test(c.id) || typeof c.group !== "string" || !/^[\w-]{1,40}$/.test(c.group)) return undefined;
  if (!["outline", "hole", "keepout", "port"].includes(c.role as string)) return undefined;
  const boardD = typeof c.boardD === "number" && c.boardD > 0 && c.boardD < 100 ? c.boardD : undefined;
  const mount = ["clear", "tap", "insert"].includes(c.mount as string) ? (c.mount as CompRef["mount"]) : undefined;
  return { comp: { id: c.id, group: c.group, role: c.role as CompRef["role"], ...(boardD ? { boardD } : {}), ...(mount ? { mount } : {}) } };
}

/** The most shapes a saved drawing keeps. */
export const MAX_SHAPES = 300;
/** A sketch read from a saved project or a share link: checked and limited, or undefined. */
export function cleanSketch(raw: unknown): Sketch | undefined {
  const d = raw as Record<string, unknown>;
  if (!d || !Array.isArray(d.shapes)) return undefined;
  const num = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
  const pt = (v: unknown): SkPt | null => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 100000) ? [v[0], v[1]] : null);
  // Layers: named, at most 50, no two the same; a shape on a layer that is not listed goes to Default.
  const layers: SkLayer[] = [];
  if (Array.isArray(d.layers)) for (const x of d.layers.slice(0, 50)) {
    const l = x as Record<string, unknown>;
    if (!l || typeof l.name !== "string" || !LAYER_NAME.test(l.name) || layers.some((y) => y.name.toLowerCase() === (l.name as string).toLowerCase())) continue;
    layers.push({ name: l.name, ...(l.hidden === true ? { hidden: true as const } : {}), ...(l.locked === true ? { locked: true as const } : {}) });
  }
  const shapes = d.shapes.slice(0, MAX_SHAPES).flatMap((x): SkShape[] => {
    const s = x as Record<string, unknown>;
    if (!s || typeof s.id !== "string" || !/^[\w-]{1,40}$/.test(s.id) || !["poly", "rect", "circle", "wall", "line", "arc", "text"].includes(s.kind as string)) return [];
    const pts = Array.isArray(s.pts) ? s.pts.slice(0, 1000).map(pt).filter((p): p is SkPt => !!p) : [];
    const kind = s.kind as SkKind;
    if ((kind === "rect" || kind === "circle" || kind === "line") && pts.length !== 2) return [];
    if (kind === "arc" && pts.length !== 3) return [];
    if (kind === "text" && (pts.length !== 2 || typeof s.text !== "string" || !s.text.trim())) return [];
    const v2 = s.v === 2;
    return [{ id: s.id, kind, pts, h: num(s.h, 0, 100000, 10), op: s.op === "cut" ? "cut" : s.op === "auto" && v2 ? "auto" : "add", ...(v2 ? { v: 2 as const } : {}),
      ...(s.closed === true ? { closed: true } : {}), ...(kind === "poly" && s.open === true ? { open: true as const } : {}), ...(s.z !== undefined ? { z: num(s.z, -100000, 100000, 0) } : {}),
      ...(kind === "wall" ? { thick: num(s.thick, 0.1, 10000, 4) } : {}), ...(typeof s.name === "string" ? { name: s.name.slice(0, 60) } : {}),
      ...(s.guide === true ? { guide: true as const } : {}), ...(cleanComp(s.comp) ?? {}),
      ...(kind === "text" ? { text: (s.text as string).slice(0, MAX_TEXT), ...cleanRelief(s.relief) } : {}),
      ...(typeof s.layer === "string" && s.layer !== DEFAULT_LAYER && LAYER_NAME.test(s.layer) && layers.some((l) => l.name === s.layer) ? { layer: s.layer } : {}),
      // Rounded corners: one radius per point, each a number from 0 up; anything else is dropped.
      ...(kind === "poly" && Array.isArray(s.radii) && s.radii.length === pts.length && s.radii.every((r) => typeof r === "number" && Number.isFinite(r) && r >= 0 && r <= 100000) && (s.radii as number[]).some((r) => r > 0)
        ? { radii: (s.radii as number[]).slice() } : {}),
      // Curved edges: one bulge per point, each a number within a full turn; anything else is dropped.
      ...(kind === "poly" && Array.isArray(s.bulges) && s.bulges.length === pts.length && s.bulges.every((b) => typeof b === "number" && Number.isFinite(b) && Math.abs(b) <= MAX_BULGE) && (s.bulges as number[]).some((b) => b !== 0)
        ? { bulges: (s.bulges as number[]).slice() } : {}) }];
  });
  const dims = cleanDims(d.dims, shapes), hatches = cleanHatches(d.hatches, shapes);
  return { shapes, grid: num(d.grid, 0, 1000, 5), ...(dims ? { dims } : {}), ...(layers.length ? { layers } : {}), ...(hatches ? { hatches } : {}) };
}
/** A text's relief read from a file, checked. */
function cleanRelief(raw: unknown): { relief: TextRelief } | Record<string, never> {
  const r = raw as Record<string, unknown> | undefined;
  if (!r || (r.mode !== "raise" && r.mode !== "engrave") || typeof r.depth !== "number" || !(r.depth > 0) || r.depth > 1000) return {};
  const stroke = typeof r.stroke === "number" && r.stroke >= 0.1 && r.stroke <= 100 ? r.stroke : undefined;
  return { relief: { mode: r.mode, depth: r.depth, ...(stroke ? { stroke } : {}) } };
}
/** The longest text a text shape keeps. */
export const MAX_TEXT = 200;
/** Hatches read from a saved file, checked: one per shape at most, on a shape that is there. */
export function cleanHatches(raw: unknown, shapes: SkShape[]): SkHatch[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = new Set(shapes.map((s) => s.id)), seen = new Set<string>();
  const out = raw.slice(0, MAX_SHAPES).flatMap((x): SkHatch[] => {
    const h = x as Record<string, unknown>;
    if (!h || typeof h.id !== "string" || !/^[\w-]{1,40}$/.test(h.id) || typeof h.shape !== "string" || !ids.has(h.shape) || seen.has(h.shape)) return [];
    if (!["lines", "cross", "solid"].includes(h.pattern as string)) return [];
    const gap = typeof h.gap === "number" && Number.isFinite(h.gap) ? Math.min(100, Math.max(0.2, h.gap)) : 2;
    const ang = typeof h.ang === "number" && Number.isFinite(h.ang) ? ((h.ang % 180) + 180) % 180 : 45;
    seen.add(h.shape);
    return [{ id: h.id, shape: h.shape, pattern: h.pattern as HatchPattern, gap, ang }];
  });
  return out.length ? out : undefined;
}

/** Dimensions read from a saved file, checked. */
export function cleanDims(raw: unknown, shapes: SkShape[]): SkDim[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = new Set(shapes.map((s) => s.id));
  const out = raw.slice(0, 300).flatMap((x): SkDim[] => {
    const d = x as Record<string, unknown>;
    if (!d || typeof d.id !== "string" || !/^[\w-]{1,40}$/.test(d.id) || typeof d.shape !== "string" || !ids.has(d.shape)) return [];
    if (!["aligned", "h", "v", "radius", "diameter"].includes(d.kind as string)) return [];
    const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
    const edge = n(d.edge, 0, 1000), off = n(d.off, -100000, 100000), ang = n(d.ang, -360, 360);
    return [{ id: d.id, shape: d.shape, kind: d.kind as DimKind, ...(edge !== undefined ? { edge: Math.round(edge) } : {}), ...(off !== undefined ? { off } : {}), ...(ang !== undefined ? { ang } : {}) }];
  });
  return out.length ? out : undefined;
}

