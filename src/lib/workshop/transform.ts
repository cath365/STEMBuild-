// Editing shapes already on the plan: move, copy, rotate, scale, mirror and erase (AutoCAD's M, CO, RO,
// SC, MI and E), and regular polygons (POL). Pure functions on the sketch's shapes.
// A placed component's pieces (outline, holes, port and keep-out zones) always act together, as on the
// board: picking one piece picks the whole part. A part is a real board, so it is never scaled or
// mirrored, and it turns only in 90° steps (its footprint is drawn square to the plan).

import { mirrorText } from "./font";
import { dist, type SkDim, type SkPt, type SkShape, type Sketch } from "./sketch";

const r3 = (n: number) => { const v = Math.round(n * 1000) / 1000; return Object.is(v, -0) ? 0 : v; };
const rp = (p: SkPt): SkPt => [r3(p[0]), r3(p[1])];
/** A dimension's stand-off when it has none of its own (dims.DIM_OFF). */
const DIM_SIDE = 8;

/** The ids picked, with every other piece of each placed part picked. */
export function withGroups(shapes: SkShape[], ids: string[]): Set<string> {
  const groups = new Set(shapes.filter((s) => ids.includes(s.id) && s.comp).map((s) => s.comp!.group));
  return new Set(shapes.filter((s) => ids.includes(s.id) || (s.comp && groups.has(s.comp.group))).map((s) => s.id));
}

const mapPts = (s: SkShape, f: (p: SkPt) => SkPt): SkShape => ({ ...s, pts: s.pts.map((p) => rp(f(p))) });

export function moveShapes(shapes: SkShape[], ids: string[], d: SkPt): SkShape[] {
  const set = withGroups(shapes, ids);
  return shapes.map((s) => (set.has(s.id) ? mapPts(s, (p) => [p[0] + d[0], p[1] + d[1]]) : s));
}

/** Copies of the picked shapes moved by d, added after the others. Each copied part gets its own group. */
export function copyShapes(shapes: SkShape[], ids: string[], d: SkPt, newId: () => string): { shapes: SkShape[]; made: string[] } {
  const set = withGroups(shapes, ids), groups = new Map<string, string>(), made: SkShape[] = [];
  for (const s of shapes) {
    if (!set.has(s.id)) continue;
    const c = mapPts({ ...s, id: newId() }, (p) => [p[0] + d[0], p[1] + d[1]]);
    if (s.comp) { if (!groups.has(s.comp.group)) groups.set(s.comp.group, newId()); c.comp = { ...s.comp, group: groups.get(s.comp.group)! }; }
    made.push(c);
  }
  return { shapes: [...shapes, ...made], made: made.map((s) => s.id) };
}

/** cos and sin of an angle in degrees, exact at multiples of 90°. */
function turn(deg: number): [number, number] {
  const q = ((Math.round(deg) % 360) + 360) % 360;
  if (Math.abs(deg - Math.round(deg)) < 1e-9 && q % 90 === 0) return [[1, 0, -1, 0][q / 90], [0, 1, 0, -1][q / 90]];
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a)];
}
const square = (deg: number) => Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-9;

/**
 * One shape turned about c. A circle keeps its exact size; a rectangle turned off the square becomes a
 * closed polyline with the same corners (a rectangle is kept square to the plan).
 */
export function turnedShape(s: SkShape, c: SkPt, deg: number, round: (n: number) => number = r3): SkShape {
  const [co, si] = turn(deg);
  const f = (p: SkPt): SkPt => { const x = p[0] - c[0], y = p[1] - c[1]; return [round(c[0] + x * co - y * si), round(c[1] + x * si + y * co)]; };
  if (s.kind === "circle") { const m = f(s.pts[0]); return { ...s, pts: [m, [m[0] + s.pts[1][0] - s.pts[0][0], m[1] + s.pts[1][1] - s.pts[0][1]]] }; }
  if (s.kind === "rect" && !square(deg)) { const [[x1, y1], [x2, y2]] = s.pts; return { ...s, kind: "poly", pts: ([[x1, y1], [x2, y1], [x2, y2], [x1, y2]] as SkPt[]).map(f) }; }
  return { ...s, pts: s.pts.map(f) };
}

/**
 * The picked shapes turned about c by `deg` (anticlockwise). A rectangle turned off the square becomes
 * a closed polyline with the same corners (a rectangle is kept square to the plan).
 */
export function rotateShapes(shapes: SkShape[], ids: string[], c: SkPt, deg: number): { shapes: SkShape[] } | { error: string } {
  const set = withGroups(shapes, ids);
  if (!square(deg) && shapes.some((s) => set.has(s.id) && s.comp)) return { error: "A placed part turns in 90° steps (its holes and ports are square to the board): type 90, 180 or 270, or leave the part out." };
  return { shapes: shapes.map((s) => (set.has(s.id) ? turnedShape(s, c, deg) : s)) };
}

/** The picked shapes scaled about c by k: sizes, wall thicknesses and corner radii; heights stay. */
export function scaleShapes(shapes: SkShape[], ids: string[], c: SkPt, k: number): { shapes: SkShape[] } | { error: string } {
  if (!(k > 0) || !Number.isFinite(k)) return { error: "The scale factor must be above 0 (0.5 halves, 2 doubles)." };
  const set = withGroups(shapes, ids);
  if (shapes.some((s) => set.has(s.id) && s.comp)) return { error: "A placed part is a real component and keeps its size: leave it out, and scale the plate round it instead." };
  return {
    shapes: shapes.map((s) => {
      if (!set.has(s.id)) return s;
      const out = mapPts(s, (p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]);
      if (s.thick !== undefined) out.thick = r3(s.thick * k);
      if (s.radii) out.radii = s.radii.map((r) => r3(r * k));
      return out;
    }),
  };
}

/**
 * The picked shapes mirrored in the line through a and b: as new shapes (`keep`), or in place of the
 * originals, whose dimensions then go with them. A circle keeps its exact size; a rectangle stays one
 * when the line is level, upright or at 45°, and becomes a closed polyline otherwise.
 */
export function mirrorShapes(sk: Sketch, ids: string[], a: SkPt, b: SkPt, keep: boolean, newId: () => string): { sketch: Sketch; made: string[] } | { error: string } {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return { error: "The mirror line needs two different points." };
  const set = withGroups(sk.shapes, ids);
  if (sk.shapes.some((s) => set.has(s.id) && s.comp)) return { error: "A placed part is a real board, and a real board has no mirror image: leave it out, then place another with I (R turns it)." };
  // The line's direction doubled: cos 2θ and sin 2θ, exact for level, upright and 45° lines.
  const co = (dx * dx - dy * dy) / l2, si = (2 * dx * dy) / l2;
  const level = Math.abs(si) < 1e-9, diagonal = Math.abs(co) < 1e-9;
  const f = (p: SkPt): SkPt => { const x = p[0] - a[0], y = p[1] - a[1]; return rp([a[0] + x * co + y * si, a[1] + x * si - y * co]); };
  const flip = (s: SkShape): SkShape => {
    if (s.kind === "circle") { const c = f(s.pts[0]); return { ...s, pts: [c, [c[0] + s.pts[1][0] - s.pts[0][0], c[1] + s.pts[1][1] - s.pts[0][1]]] }; }
    // Text lands where its mirror image would be, but still reads the right way round.
    if (s.kind === "text") return mirrorText(s, f);
    if (s.kind === "rect" && !level && !diagonal) { const [[x1, y1], [x2, y2]] = s.pts; return { ...s, kind: "poly", pts: ([[x1, y1], [x2, y1], [x2, y2], [x1, y2]] as SkPt[]).map(f) }; }
    // Curved edges bend the other way in a mirror image.
    return { ...s, pts: s.pts.map(f), ...(s.bulges ? { bulges: s.bulges.map((b) => (b ? -b : 0)) } : {}) };
  };
  if (keep) {
    const made = sk.shapes.filter((s) => set.has(s.id)).map((s) => ({ ...flip(s), id: newId() }));
    return { sketch: { ...sk, shapes: [...sk.shapes, ...made] }, made: made.map((s) => s.id) };
  }
  const kinds = new Map(sk.shapes.map((s) => [s.id, s.kind]));
  const dims = sk.dims?.map((d): SkDim => {
    if (!set.has(d.shape)) return d;
    if (d.kind === "radius" || d.kind === "diameter") return { ...d, ang: r3((Math.atan2(si, co) * 180) / Math.PI - (d.ang ?? 45)) };
    const kind = diagonal && d.kind !== "aligned" ? (d.kind === "h" ? "v" : "h") : d.kind;
    // In a 45° line a rectangle's level and upright edges change places (and run the other way).
    if (diagonal && kinds.get(d.shape) === "rect") return { ...d, kind, edge: 3 - (d.edge ?? 0) };
    return { ...d, kind, ...(d.off !== undefined ? { off: -d.off } : { off: -DIM_SIDE }) };
  });
  return { sketch: { ...sk, shapes: sk.shapes.map((s) => (set.has(s.id) ? flip(s) : s)), ...(dims ? { dims } : {}) }, made: [...set] };
}

export function eraseShapes(shapes: SkShape[], ids: string[]): SkShape[] {
  const set = withGroups(shapes, ids);
  return shapes.filter((s) => !set.has(s.id));
}

/**
 * The corners of a regular polygon round centre c. `r`: the radius to the corners, or with `flats` to
 * the middle of the sides (across flats / 2, as a nut is measured). Without `toward`, a side lies flat
 * along the bottom (ready to print); with it, a corner (or with `flats` a side's middle) points there.
 */
export function regularPolygon(c: SkPt, sides: number, r: number, flats = false, toward?: SkPt): SkPt[] {
  const R = flats ? r / Math.cos(Math.PI / sides) : r;
  const step = (2 * Math.PI) / sides;
  let a0 = -Math.PI / 2 + step / 2;
  if (toward && dist(toward, c) > 1e-9) a0 = Math.atan2(toward[1] - c[1], toward[0] - c[0]) - (flats ? step / 2 : 0);
  return Array.from({ length: sides }, (_, i) => rp([c[0] + R * Math.cos(a0 + i * step), c[1] + R * Math.sin(a0 + i * step)]));
}
