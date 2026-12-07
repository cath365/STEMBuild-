// 2D sketches that become 3D: shapes drawn on a plan (in millimetres, Y up) and raised into solids.
// - Shape: a closed outline (any polygon), a rectangle or a circle, raised by its height; "cut"
//   shapes are taken away from what is drawn before them (holes, windows, doorways).
// - Wall: a line drawn through points that gets a thickness, like walls on a floor plan. Corners are
//   mitred (the two wall faces meet in a point) so walls join cleanly; a closed wall makes a ring.
// The sketch is kept on the part, so it can be opened and changed again; its features carry ids that
// start with "sk-", and applying the sketch replaces them.

import type { Feature, PartDef } from "./cad";

export type SkPt = [number, number];
export type SkKind = "poly" | "rect" | "circle" | "wall";
export type SkShape = {
  id: string; kind: SkKind;
  /** poly / wall: the points; rect: two opposite corners; circle: centre and a point on the rim. */
  pts: SkPt[];
  /** Walls only: a closed wall goes round back to its first point. Polys are always closed. */
  closed?: boolean;
  /** Raised this high (mm), starting at `z` (mm, default 0). */
  h: number; z?: number;
  op: "add" | "cut";
  /** Walls: thickness (mm). */
  thick?: number;
  name?: string;
};
export type Sketch = { shapes: SkShape[]; grid: number };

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

/** The plan outline(s) of a shape, as polygons (filled even-odd). */
export function shapePolys(s: SkShape): SkPt[][] {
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
    default: return s.pts.length >= 3 ? [s.pts] : [];
  }
}

/** Why a shape cannot be raised yet, or null when it can. */
export function shapeProblem(s: SkShape): string | null {
  if (!(s.h > 0)) return "Give it a height above 0 mm.";
  if (s.kind === "rect") { const [[x1, y1], [x2, y2]] = s.pts; if (Math.abs(x2 - x1) < 0.1 || Math.abs(y2 - y1) < 0.1) return "The rectangle has no area."; }
  if (s.kind === "circle" && dist(s.pts[0], s.pts[1]) < 0.05) return "The circle has no size.";
  if (s.kind === "poly" && (s.pts.length < 3 || Math.abs(polyArea(s.pts)) < 0.01)) return "An outline needs at least 3 points around an area.";
  if (s.kind === "wall") { if (s.pts.length < 2) return "A wall needs at least 2 points."; if (!((s.thick ?? 0) > 0)) return "Give the wall a thickness."; }
  return null;
}

/** The part features for a sketch (shapes in drawing order; a cut takes away from what is above it). */
export function sketchFeatures(sk: Sketch): Feature[] {
  const out: Feature[] = [];
  for (const s of sk.shapes) {
    if (shapeProblem(s)) continue;
    const id = `${SKETCH_PREFIX}${s.id}`, z = s.z ?? 0;
    if (s.kind === "circle") {
      out.push({ id, type: "cylinder", d: r3(dist(s.pts[0], s.pts[1]) * 2), h: s.h, at: [s.pts[0][0], s.pts[0][1], z], axis: "z", op: s.op });
      continue;
    }
    out.push({ id, type: "outline", name: s.name ?? (s.kind === "wall" ? "Wall" : "Sketch"), polys: shapePolys(s), h: s.h, at: [0, 0, z], op: s.op });
  }
  return out;
}

/** The part with its sketch applied: the previous sketch features are replaced, other features kept. */
export function applySketch(part: PartDef, sk: Sketch): PartDef {
  const keep = part.features.filter((f) => !f.id.startsWith(SKETCH_PREFIX));
  const made = sketchFeatures(sk);
  // Sketch solids go first, so features added by hand afterwards (holes, fillets) still act on them.
  return { ...part, sketch: sk, features: [...made, ...keep] };
}

/** Lengths of every edge of a shape, for the dimensions shown on the plan. */
export function edgeLengths(s: SkShape): { a: SkPt; b: SkPt; len: number }[] {
  if (s.kind === "circle") return [];
  const p = s.kind === "rect" ? shapePolys(s)[0] : s.pts;
  const closed = s.kind !== "wall" || !!s.closed;
  const out: { a: SkPt; b: SkPt; len: number }[] = [];
  for (let i = 0; i + (closed ? 0 : 1) < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; out.push({ a, b, len: dist(a, b) }); }
  return out;
}

/** A sketch read from a saved project or a share link: checked and limited, or undefined. */
export function cleanSketch(raw: unknown): Sketch | undefined {
  const d = raw as Record<string, unknown>;
  if (!d || !Array.isArray(d.shapes)) return undefined;
  const num = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
  const pt = (v: unknown): SkPt | null => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 100000) ? [v[0], v[1]] : null);
  const shapes = d.shapes.slice(0, 300).flatMap((x): SkShape[] => {
    const s = x as Record<string, unknown>;
    if (!s || typeof s.id !== "string" || !/^[\w-]{1,40}$/.test(s.id) || !["poly", "rect", "circle", "wall"].includes(s.kind as string)) return [];
    const pts = Array.isArray(s.pts) ? s.pts.slice(0, 1000).map(pt).filter((p): p is SkPt => !!p) : [];
    const kind = s.kind as SkKind;
    if ((kind === "rect" || kind === "circle") && pts.length !== 2) return [];
    return [{ id: s.id, kind, pts, h: num(s.h, 0, 100000, 10), op: s.op === "cut" ? "cut" : "add",
      ...(s.closed === true ? { closed: true } : {}), ...(s.z !== undefined ? { z: num(s.z, -100000, 100000, 0) } : {}),
      ...(kind === "wall" ? { thick: num(s.thick, 0.1, 10000, 4) } : {}), ...(typeof s.name === "string" ? { name: s.name.slice(0, 60) } : {}) }];
  });
  return { shapes, grid: num(d.grid, 0, 1000, 5) };
}
