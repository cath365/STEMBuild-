// STRETCH (S) and EXPLODE (X) on the drawing board, as in AutoCAD. Pure functions: the board passes the
// sketch, and the window or the shapes picked.
//
// Stretch: the points inside a crossing window move by the displacement, the others stay, so the edges
// between them stretch. A shape wholly inside moves. A circle moves when its centre is inside; an arc
// with one end inside keeps its sweep (the angle it turns through). A placed part is a real board: it is
// never stretched, it moves whole when its lower-left corner is inside.
//
// Explode: a rectangle or polyline becomes its pieces, each its own line or arc (exact, rounded corners
// and curved edges included). Join (J) puts them back together.

import { arcGeom, bulgeArc, isFlat, shapeLines, shapeProblem, type SkPt, type SkShape, type Sketch } from "./sketch";
import { editable } from "./layers";
import { withGroups } from "./transform";
import { pathOf, pieceAt, rp } from "./trim";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const add = (p: SkPt, d: SkPt): SkPt => [r3(p[0] + d[0]), r3(p[1] + d[1])];

export type StretchResult = { sketch: Sketch; moved: number; stretched: number } | { error: string };

/** The sketch with every point inside the window (corners a, b) moved by `delta`. */
export function stretchShapes(sk: Sketch, a: SkPt, b: SkPt, delta: SkPt): StretchResult {
  const x0 = Math.min(a[0], b[0]) - 1e-9, x1 = Math.max(a[0], b[0]) + 1e-9, y0 = Math.min(a[1], b[1]) - 1e-9, y1 = Math.max(a[1], b[1]) + 1e-9;
  const inside = (p: SkPt) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
  // Placed parts: whole, by the lower-left corner of their outline.
  const groups = new Set<string>();
  for (const s of sk.shapes) {
    if (s.comp?.role !== "outline" || !editable(sk, s)) continue;
    if (inside([Math.min(s.pts[0][0], s.pts[1][0]), Math.min(s.pts[0][1], s.pts[1][1])])) groups.add(s.comp.group);
  }
  let moved = 0, stretched = 0;
  const shapes: SkShape[] = [];
  for (const s of sk.shapes) {
    if (s.comp) { shapes.push(groups.has(s.comp.group) ? { ...s, pts: s.pts.map((p) => add(p, delta)) } : s); continue; }
    if (!editable(sk, s)) { shapes.push(s); continue; }
    const out = stretchOne(s, inside, delta);
    if (!("shape" in out) && !("error" in out)) { shapes.push(s); continue; }
    if ("error" in out) return out;
    if (out.whole) moved++; else stretched++;
    shapes.push(out.shape);
  }
  moved += groups.size;
  if (!moved && !stretched) return { error: "No points are inside the window: nothing to stretch. Put the window round the corners or ends that should move." };
  return { sketch: { ...sk, shapes }, moved, stretched };
}

type One = SkShape | { shape: SkShape; whole: boolean } | { error: string };
function stretchOne(s: SkShape, inside: (p: SkPt) => boolean, delta: SkPt): One {
  const all = (): One => ({ shape: { ...s, pts: s.pts.map((p) => add(p, delta)) }, whole: true });
  const check = (shape: SkShape, whole = false): One => { const why = shapeProblem(shape); return why ? { error: `It cannot be stretched that far: ${why}` } : { shape, whole }; };
  // A circle by its centre, a text by its start point: never stretched out of shape.
  if (s.kind === "circle" || s.kind === "text") return inside(s.pts[0]) ? all() : s;
  if (s.kind === "arc") {
    const inA = inside(s.pts[0]), inC = inside(s.pts[2]);
    if (inA && inC) return all();
    if (!inA && !inC) return s;
    const g = arcGeom(s.pts[0], s.pts[1], s.pts[2]);
    if (!g) return s;
    const A = inA ? add(s.pts[0], delta) : s.pts[0], C = inC ? add(s.pts[2], delta) : s.pts[2];
    const ng = bulgeArc(A, C, Math.tan(g.sweep / 4));
    if (!ng) return { error: "That would bring the two ends of the arc together." };
    return check({ ...s, pts: [A, rp(pieceAt({ kind: "arc", ...ng }, 0.5)), C].map((p) => [r3(p[0]), r3(p[1])] as SkPt) });
  }
  if (s.kind === "rect") {
    const [[ax, ay], [bx, by]] = s.pts, cs: SkPt[] = [[ax, ay], [bx, ay], [bx, by], [ax, by]];
    const hit = cs.map(inside);
    if (hit.every(Boolean)) return all();
    if (!hit.some(Boolean)) return s;
    const n = cs.map((p, i) => (hit[i] ? add(p, delta) : p));
    // Still square to the axes: still a rectangle. Otherwise a closed outline with the same corners.
    const square = n[0][1] === n[1][1] && n[1][0] === n[2][0] && n[2][1] === n[3][1] && n[3][0] === n[0][0];
    return check(square ? { ...s, pts: [n[0], n[2]] } : { ...s, kind: "poly", pts: n });
  }
  const hit = s.pts.map(inside);
  if (hit.every(Boolean)) return all();
  if (!hit.some(Boolean)) return s;
  return check({ ...s, pts: s.pts.map((p, i) => (hit[i] ? add(p, delta) : p)) });
}

export type ExplodeResult = { sketch: Sketch; made: string[]; exploded: number; /** Solids and holes that are flat lines now. */ wasSolid: number } | { error: string };

/** Each picked rectangle and polyline as its own lines and arcs. */
export function explodeShapes(sk: Sketch, ids: string[], newId: () => string): ExplodeResult {
  const pick = withGroups(sk.shapes, ids), made: string[] = [];
  let exploded = 0, wasSolid = 0;
  const why: string[] = [];
  const shapes = sk.shapes.flatMap((s) => {
    if (!pick.has(s.id)) return [s];
    if (s.comp) { why.push("a placed part is a real component"); return [s]; }
    if (s.kind === "line" || s.kind === "arc") { why.push("lines and arcs are single pieces already"); return [s]; }
    if (s.kind === "circle") { why.push("a circle is one piece (break it with BR to open it)"); return [s]; }
    if (s.kind === "wall") { why.push("walls cannot be exploded"); return [s]; }
    if (s.kind === "text") {
      // Text into its strokes, as lines and polylines (for engraving them one by one).
      exploded++;
      const { name: _n, text: _t, ...base } = s; void _n; void _t;
      return shapeLines(s).map((l) => { const id = newId(); made.push(id); return l.pts.length === 2 ? { ...base, id, kind: "line" as const, pts: l.pts.map(rp) } : { ...base, id, kind: "poly" as const, pts: l.pts.map(rp), open: true as const }; });
    }
    const path = pathOf(s);
    if (!path) { why.push(shapeProblem(s) ?? "a shape cannot be drawn"); return [s]; }
    exploded++;
    if (!isFlat(s)) wasSolid++;
    const { name: _n, radii: _r, bulges: _b, open: _o, closed: _c, ...base } = s; void _n; void _r; void _b; void _o; void _c;
    return path.pieces.flatMap((pc) => {
      const a = rp(pieceAt(pc, 0)), b = rp(pieceAt(pc, 1));
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6 && pc.kind === "seg") return [];
      const id = newId();
      made.push(id);
      return [pc.kind === "seg" ? { ...base, id, kind: "line" as const, pts: [a, b], op: "add" as const } : { ...base, id, kind: "arc" as const, pts: [a, rp(pieceAt(pc, 0.5)), b], op: "add" as const }];
    });
  });
  if (!exploded) return { error: `Nothing to explode: ${[...new Set(why)].join("; ")}. Explode works on rectangles and polylines.` };
  return { sketch: { ...sk, shapes }, made, exploded, wasSolid };
}
