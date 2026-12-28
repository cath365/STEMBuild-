// ARRAY (AR) on the drawing board: copies of the picked shapes in rows and columns, or round a centre (a
// bolt circle). Exact: every copy is worked out from the originals, not from the copy before it, so nothing
// drifts, and a hole keeps its exact size. A placed component's pieces go together and each copy is a
// component of its own. Copies carry no dimensions, like COPY.

import { MAX_SHAPES, type SkPt, type SkShape } from "./sketch";
import { turnedShape, withGroups } from "./transform";
import { pathOf } from "./trim";
import { pathLength, pathStations } from "./path-array";

const r9 = (n: number) => Math.round(n * 1e9) / 1e9 + 0;
export type ArrayResult = { shapes: SkShape[]; made: string[] } | { error: string };
type Place = (s: SkShape) => SkShape;

/** Adds one copy of the picked shapes per entry of `places`. */
function repeat(shapes: SkShape[], ids: string[], places: Place[], newId: () => string): ArrayResult {
  const set = withGroups(shapes, ids), src = shapes.filter((s) => set.has(s.id)), total = shapes.length + src.length * places.length;
  if (total > MAX_SHAPES) return { error: `That would make ${total} shapes; a drawing holds ${MAX_SHAPES}. Use fewer copies.` };
  const made = places.flatMap((place) => {
    const groups = new Map<string, string>();
    return src.map((s): SkShape => {
      const c: SkShape = { ...place(s), id: newId() };
      if (s.comp) { if (!groups.has(s.comp.group)) groups.set(s.comp.group, newId()); c.comp = { ...s.comp, group: groups.get(s.comp.group)! }; }
      return c;
    });
  });
  return { shapes: [...shapes, ...made], made: made.map((s) => s.id) };
}
const moved = (d: SkPt): Place => (s) => {
  const f = (p: SkPt): SkPt => [r9(p[0] + d[0]), r9(p[1] + d[1])];
  if (s.kind !== "circle") return { ...s, pts: s.pts.map(f) };
  const c = f(s.pts[0]);
  return { ...s, pts: [c, [c[0] + s.pts[1][0] - s.pts[0][0], c[1] + s.pts[1][1] - s.pts[0][1]]] };
};

const TOO_FEW = { error: "An array needs at least 2 in all, the original included." };
const TOO_MANY = { error: `A drawing holds ${MAX_SHAPES} shapes: use fewer copies.` };

/** `cols` across and `rows` up, the originals included, `dx` and `dy` apart (from one to the next; negative: left, down). */
export function arrayGrid(shapes: SkShape[], ids: string[], cols: number, rows: number, dx: number, dy: number, newId: () => string): ArrayResult {
  if (cols * rows < 2) return TOO_FEW;
  if (cols * rows > MAX_SHAPES) return TOO_MANY;
  if ((cols > 1 && Math.abs(dx) < 1e-6) || (rows > 1 && Math.abs(dy) < 1e-6)) return { error: "The spacing cannot be 0: the copies would sit on top of each other." };
  const places: Place[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (r || c) places.push(moved([c * dx, r * dy]));
  return repeat(shapes, ids, places, newId);
}

/** The middle of the box round the picked shapes' points (a circle counts by its centre). */
function middle(src: SkShape[]): SkPt {
  const pts = src.flatMap((s) => (s.kind === "circle" ? [s.pts[0]] : s.pts)), x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2];
}
/**
 * `count` in all round centre c, the originals included, over `angle` degrees (anticlockwise; negative:
 * clockwise). All the way round (360) they are spread evenly; over less, the last one is at the angle.
 * `upright`: the copies go round but are not turned.
 */
export function arrayRound(shapes: SkShape[], ids: string[], c: SkPt, count: number, angle: number, upright: boolean, newId: () => string): ArrayResult {
  if (count < 2) return TOO_FEW;
  if (count > MAX_SHAPES) return TOO_MANY;
  if (!(Math.abs(angle) > 1e-6 && Math.abs(angle) <= 360)) return { error: "The angle must be more than 0 and at most 360 degrees." };
  const set = withGroups(shapes, ids), src = shapes.filter((s) => set.has(s.id)), full = Math.abs(angle) === 360, m = middle(src);
  const at = (i: number) => (angle * i) / (full ? count : count - 1);
  if (Math.hypot(m[0] - c[0], m[1] - c[1]) < 1e-6 && (upright || src.every((s) => s.kind === "circle"))) return { error: "The shapes are centred on that point, so the copies would sit on top of them. Choose the centre they should go round." };
  if (!upright && src.some((s) => s.comp)) for (let i = 1; i < count; i++) {
    if (Math.abs(at(i) / 90 - Math.round(at(i) / 90)) > 1e-9) return { error: "A placed part turns in 90° steps only. Type K first to keep the parts upright, or leave them out." };
  }
  const places = Array.from({ length: count - 1 }, (_, k): Place => {
    const deg = at(k + 1);
    if (!upright) return (s) => turnedShape(s, c, deg, r9);
    const q = turnedShape({ id: "", kind: "line", pts: [m, m], h: 1, op: "add" }, c, deg, r9).pts[0];
    return moved([q[0] - m[0], q[1] - m[1]]);
  });
  return repeat(shapes, ids, places, newId);
}

/**
 * `count` in all along the path shape `pathId` (AutoCAD's ARRAYPATH), the originals included, spread
 * evenly by length: the originals stay where they are and copy i moves by the step from the path's start
 * to place i. `align`: each copy also turns with the path (it keeps the angle it had to the path's start).
 */
export function arrayPath(shapes: SkShape[], ids: string[], pathId: string, count: number, align: boolean, newId: () => string): ArrayResult {
  if (count < 2) return TOO_FEW;
  if (count > MAX_SHAPES) return TOO_MANY;
  const ps = shapes.find((s) => s.id === pathId), path = ps && pathOf(ps);
  if (!ps || !path) return { error: "Pick a line, polyline, arc, rectangle or circle as the path." };
  const set = withGroups(shapes, ids), src = shapes.filter((s) => set.has(s.id));
  if (set.has(pathId)) return { error: "The path cannot be one of the shapes being copied. Pick another shape as the path." };
  if (pathLength(path) < 1e-6) return { error: "That path has no length." };
  const st = pathStations(path, count), p0 = st[0];
  if (align && src.some((s) => s.comp)) for (let i = 1; i < count; i++) {
    const t = st[i].deg - p0.deg;
    if (Math.abs(t / 90 - Math.round(t / 90)) > 1e-6) return { error: "A placed part turns in 90° steps only. Leave out A (align) to keep the parts upright, or leave them out." };
  }
  const places = st.slice(1).map((q): Place => {
    const step = moved([q.p[0] - p0.p[0], q.p[1] - p0.p[1]]);
    if (!align) return step;
    const t = q.deg - p0.deg;
    return (s) => step(turnedShape(s, p0.p, Math.abs(t) < 1e-9 ? 0 : t, r9));
  });
  return repeat(shapes, ids, places, newId);
}
