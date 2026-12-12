// EXTEND (EX) on the drawing board, as AutoCAD's quick extend: click near the end of a line, an arc or an
// open polyline and that end grows to the nearest shape ahead of it. Every shape shown can stop it (the
// same ones that cut for TRIM). Exact: a line keeps its direction, and an arc (or a polyline's curved last
// edge) goes on round the same circle. Pure functions: the board passes the sketch and the point clicked.

import { bulgeArc, dist, shapeProblem, type PathPiece, type Sketch, type SkPt, type SkShape } from "./sketch";
import { along, crossings, cuttersFor, nearestT, pathOf, pieceAt, rp, SAME, TAU, type Cutters, type Path } from "./trim";

/** Has this shape ends that can grow? */
export const canExtend = (s: SkShape) => !s.comp && !s.guide && (s.kind === "line" || s.kind === "arc" || (s.kind === "poly" && !!s.open));

const pieceLength = (pc: PathPiece) => (pc.kind === "seg" ? dist(pc.a, pc.b) : Math.abs(pc.sweep) * pc.r);
/** Is the place on the path nearest to p closer, along the path, to its start than to its end? */
function nearStart(path: Path, p: SkPt): boolean {
  let best = Infinity, at = 0, sum = 0;
  for (const pc of path.pieces) {
    const t = nearestT(pc, p), d = dist(pieceAt(pc, t), p), l = pieceLength(pc);
    if (d < best) { best = d; at = sum + t * l; }
    sum += l;
  }
  return at < sum / 2;
}
/** The end piece, running outwards from the end: how it goes on past it. */
function ahead(pc: PathPiece, start: boolean, by: Cutters): PathPiece | null {
  if (pc.kind === "arc") {
    const left = TAU - Math.abs(pc.sweep), way = (pc.sweep > 0) === start ? -1 : 1;
    return left * pc.r < SAME ? null : { kind: "arc", c: pc.c, r: pc.r, a0: start ? pc.a0 : pc.a0 + pc.sweep, sweep: way * left };
  }
  const [from, to] = start ? [pc.b, pc.a] : [pc.a, pc.b], l = dist(from, to);
  if (l < 1e-9) return null;
  // Just long enough to pass everything drawn.
  let far = 1;
  for (const g of by.segs) far = Math.max(far, dist(to, g.a) + 1, dist(to, g.b) + 1);
  for (const c of by.curves) far = Math.max(far, dist(to, c.c) + c.r + 1);
  return { kind: "seg", a: to, b: [to[0] + ((to[0] - from[0]) / l) * far, to[1] + ((to[1] - from[1]) / l) * far], edge: 0 };
}

export type ExtendResult = { sketch: Sketch; /** The piece added, as points. */ added: SkPt[]; /** How much longer it is (mm). */ by: number } | { error: string };

/** The sketch with the end of shape `id` nearest to `p` extended to the nearest shape ahead of it. */
export function extendAt(sk: Sketch, id: string, p: SkPt): ExtendResult {
  const s = sk.shapes.find((x) => x.id === id);
  if (!s) return { error: "Nothing there: click a line, an arc or an open polyline near the end to extend." };
  if (s.comp || s.guide) return { error: "A placed part is a real component: it cannot be extended." };
  if (s.kind === "wall") return { error: "Walls cannot be extended: drag the wall's end instead." };
  if (!canExtend(s)) return { error: "A closed shape has no ends to extend. Click a line, an arc or an open polyline." };
  const path = pathOf(s);
  if (!path) return { error: shapeProblem(s) ?? "That shape cannot be extended." };
  const start = nearStart(path, p), by = cuttersFor(sk, id), end = path.pieces[start ? 0 : path.pieces.length - 1], on = ahead(end, start, by);
  const NOTHING = end.kind === "arc" ? "Nothing in the way: going on round its circle, this end meets no other shape." : "Nothing ahead of that end: no shape shown lies in its direction. Draw what it should reach first, or click nearer its other end.";
  if (!on) return { error: NOTHING };
  const long = pieceLength(on);
  let t = Infinity;
  for (const q of crossings(on, by)) {
    const u = nearestT(on, q);
    // Where the end is now does not count (it may touch something already), nor all the way round to the other end.
    if (u * long > SAME * 2 && (on.kind === "seg" || (1 - u) * long > SAME * 2) && u < t) t = u;
  }
  if (t === Infinity) return { error: NOTHING };
  const hit = rp(pieceAt(on, t));
  let next: SkShape;
  if (s.kind === "arc" && end.kind === "arc" && on.kind === "arc") {
    // The same circle and the same way round, with a new middle point.
    const a0 = start ? on.a0 + on.sweep * t : end.a0, sweep = end.sweep + (start ? -1 : 1) * on.sweep * t;
    next = { ...s, pts: [start ? hit : s.pts[0], rp(pieceAt({ kind: "arc", c: end.c, r: end.r, a0, sweep }, 0.5)), start ? s.pts[2] : hit] };
  } else {
    const i = start ? 0 : s.pts.length - 1, e = start ? 0 : s.pts.length - 2;
    next = { ...s, pts: s.pts.map((q, j) => (j === i ? hit : q)) };
    const g = s.bulges?.[e] ? bulgeArc(s.pts[e], s.pts[e + 1], s.bulges[e]) : null;
    if (g && on.kind === "arc") next.bulges = s.bulges!.map((b, j) => (j === e ? Math.tan((g.sweep + (start ? -1 : 1) * on.sweep * t) / 4) : b));
  }
  const why = shapeProblem(next);
  if (why) return { error: `It cannot be extended there: ${why}` };
  return { sketch: { ...sk, shapes: sk.shapes.map((x) => (x.id === id ? next : x)) }, added: along({ pieces: [on], closed: false }, 0, t), by: t * long };
}
