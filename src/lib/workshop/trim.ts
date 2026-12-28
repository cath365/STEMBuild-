// TRIM (TR) on the drawing board, as AutoCAD's quick trim: every shape shown is a cutting edge, and a
// click removes the piece clicked, up to the nearest crossings on each side. Lines, arcs, circles,
// rectangles and polylines can be trimmed; the geometry is exact (a trimmed circle is a true arc with
// the same centre and radius). Pure functions: the board passes the sketch and the point clicked.
//
// A closed shape that is trimmed is open afterwards, so it no longer encloses an area and becomes a flat
// drawing line: `opened` says so, for the board to warn about it.

import { arcGeom, bulgeArc, dist, isHiddenShape, pathPieces, shapeProblem, type PathPiece, type SkDim, type SkPt, type SkShape, type Sketch } from "./sketch";
import { editable, visibleSketch } from "./layers";
import { curveCurve, drawnPieces, segCurve, segSeg, type Curve } from "./snaps";

export const TAU = 2 * Math.PI;
/** Clears floating-point noise without moving a point off its curve. */
export const r9 = (n: number) => { const v = Math.round(n * 1e9) / 1e9; return Object.is(v, -0) ? 0 : v; };
export const rp = (p: SkPt): SkPt => [r9(p[0]), r9(p[1])];
/** Two points closer than this (mm) are the same point. */
export const SAME = 1e-6;

type Piece = PathPiece;
export type Path = { pieces: Piece[]; closed: boolean; /** Rectangles, lines and polylines: the corner points. */ pts?: SkPt[]; radii?: number[]; bulges?: number[] };

/** The exact path of a shape (null for a wall, or a shape that cannot be drawn). */
export function pathOf(s: SkShape): Path | null {
  if (s.kind === "circle") {
    const r = dist(s.pts[0], s.pts[1]);
    return r > 1e-9 ? { pieces: [{ kind: "arc", c: s.pts[0], r, a0: 0, sweep: TAU }], closed: true } : null;
  }
  if (s.kind === "arc") {
    const g = s.pts.length === 3 ? arcGeom(s.pts[0], s.pts[1], s.pts[2]) : null;
    return g ? { pieces: [{ kind: "arc", ...g }], closed: false } : null;
  }
  if (s.kind === "wall" || s.kind === "text") return null;
  const closed = s.kind === "rect" || (s.kind === "poly" && !s.open);
  let pts = s.pts;
  if (s.kind === "rect") { const [[x1, y1], [x2, y2]] = s.pts; pts = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]; }
  if (pts.length < 2) return null;
  const radii = s.kind === "poly" ? s.radii : undefined, bulges = s.kind === "poly" ? s.bulges : undefined;
  const pieces = pathPieces(pts, closed, radii, bulges);
  return pieces && { pieces, closed, pts, radii, bulges };
}

export const pieceAt = (p: Piece, t: number): SkPt => (p.kind === "seg"
  ? [p.a[0] + (p.b[0] - p.a[0]) * t, p.a[1] + (p.b[1] - p.a[1]) * t]
  : [p.c[0] + p.r * Math.cos(p.a0 + p.sweep * t), p.c[1] + p.r * Math.sin(p.a0 + p.sweep * t)]);

/** How far along a piece (0 to 1) the point nearest to p is. */
export function nearestT(pc: Piece, p: SkPt): number {
  if (pc.kind === "seg") {
    const dx = pc.b[0] - pc.a[0], dy = pc.b[1] - pc.a[1], l2 = dx * dx + dy * dy;
    return l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p[0] - pc.a[0]) * dx + (p[1] - pc.a[1]) * dy) / l2));
  }
  const a = Math.atan2(p[1] - pc.c[1], p[0] - pc.c[0]), span = Math.abs(pc.sweep);
  const rel = ((((pc.sweep >= 0 ? a - pc.a0 : pc.a0 - a) % TAU) + TAU) % TAU);
  if (rel <= span) return rel / span;
  // Off the arc: whichever end is nearer (just before the start comes out as nearly a full turn).
  return TAU - rel < rel - span ? 0 : 1;
}
/** The place on a path nearest to p: `u` is the piece's number plus how far along it. */
export function nearestOn(path: Path, p: SkPt): { u: number; d: number } {
  let best = { u: 0, d: Infinity };
  path.pieces.forEach((pc, i) => {
    const t = nearestT(pc, p), d = dist(pieceAt(pc, t), p);
    if (d < best.d) best = { u: i + t, d };
  });
  return best;
}

/** What trims and stops other shapes: exact segments and curves. */
export type Cutters = Pick<ReturnType<typeof drawnPieces>, "segs" | "curves">;
/** Every edge shown that shape `id` can be trimmed or extended to. */
export function cuttersFor(sk: Sketch, id: string): Cutters {
  // Everything shown cuts, except a part's port and keep-out zones (they are not edges of anything real)
  // and the middle line of a wall (its two faces cut).
  const walls = new Set(sk.shapes.filter((x) => x.kind === "wall").map((x) => x.id));
  const others = visibleSketch(sk).shapes.filter((x) => x.id !== id && x.comp?.role !== "port" && x.comp?.role !== "keepout");
  const d = drawnPieces({ ...sk, shapes: others });
  return { segs: d.segs.filter((x) => !walls.has(x.owner)), curves: d.curves };
}
/** Every place the cutters cross a piece. */
export function crossings(pc: Piece, by: Cutters): SkPt[] {
  const pts: SkPt[] = [];
  if (pc.kind === "seg") {
    if (dist(pc.a, pc.b) < 1e-9) return pts;
    for (const g of by.segs) { const q = segSeg(pc.a, pc.b, g.a, g.b); if (q) pts.push(q); }
    for (const c of by.curves) pts.push(...segCurve(pc.a, pc.b, c));
  } else {
    const full = Math.abs(pc.sweep) >= TAU - 1e-12;
    const cv: Curve = { c: pc.c, r: pc.r, owner: "", ...(full ? {} : { a0: pc.a0, sweep: pc.sweep }) };
    for (const g of by.segs) pts.push(...segCurve(g.a, g.b, cv));
    for (const c of by.curves) pts.push(...curveCurve(cv, c));
  }
  return pts;
}

type Cut = { u: number; pt: SkPt; /** The edge it is on; null inside a rounded corner or on a circle or arc. */ edge: number | null };

/** Where the other shapes shown cross the path, in order along it. */
function cutsOn(sk: Sketch, s: SkShape, path: Path): Cut[] {
  const by = cuttersFor(sk, s.id), n = path.pts?.length ?? 0, found: Cut[] = [];
  path.pieces.forEach((pc, i) => {
    for (const q of crossings(pc, by)) {
      const t = nearestT(pc, q);
      const edge = pc.edge !== undefined ? pc.edge : pc.kind === "seg" || pc.corner === undefined ? null
        // The very ends of a rounded corner are on the straight edges it joins.
        : dist(q, pieceAt(pc, 0)) < SAME ? (pc.corner - 1 + n) % n : dist(q, pieceAt(pc, 1)) < SAME ? pc.corner : null;
      found.push({ u: i + t, pt: q, edge });
    }
  });
  found.sort((a, b) => a.u - b.u);
  const out = found.filter((c, i) => i === 0 || dist(c.pt, found[i - 1].pt) > SAME);
  if (path.closed) { if (out.length > 1 && dist(out[0].pt, out[out.length - 1].pt) < SAME) out.pop(); return out; }
  // A crossing at the very end of an open path cuts nothing off.
  const first = pieceAt(path.pieces[0], 0), last = pieceAt(path.pieces[path.pieces.length - 1], 1);
  return out.filter((c) => dist(c.pt, first) > SAME && dist(c.pt, last) > SAME);
}

/** Points along the path from u0 to u1 (going on past the end of a closed one), for drawing. */
export function along(path: Path, u0: number, u1: number): SkPt[] {
  const n = path.pieces.length, out: SkPt[] = [];
  for (let i = Math.floor(u0); i < u1 - 1e-12; i++) {
    const pc = path.pieces[i % n], t0 = Math.max(0, u0 - i), t1 = Math.min(1, u1 - i);
    const m = pc.kind === "seg" ? 1 : Math.max(2, Math.ceil((Math.abs(pc.sweep) * (t1 - t0)) / (Math.PI / 36)));
    for (let j = out.length ? 1 : 0; j <= m; j++) out.push(pieceAt(pc, t0 + ((t1 - t0) * j) / m));
  }
  return out;
}

/** A kept part of the shape, with the original edge each of its edges came from. */
type Kept = { shape: SkShape; edges: number[] };

/** The part of a rectangle, line or polyline from one place to another, through `steps` corners. */
function keepEdges(s: SkShape, path: Path, from: { pt: SkPt; edge: number }, to: { pt: SkPt; edge: number }, steps: number): Kept | null {
  const P = path.pts!, n = P.length;
  let at = [{ p: rp(from.pt), r: 0, edge: from.edge }];
  for (let k = 1; k <= steps; k++) { const v = (from.edge + k) % n; at.push({ p: P[v], r: path.radii?.[v] ?? 0, edge: v }); }
  at.push({ p: rp(to.pt), r: 0, edge: -1 });
  // Cut exactly at a corner: one point there, not two.
  if (at.length > 2 && dist(at[0].p, at[1].p) < SAME) at = at.slice(1);
  if (at.length > 2 && dist(at[at.length - 1].p, at[at.length - 2].p) < SAME) at = at.slice(0, -1);
  if (at.length < 2 || at.every((q) => dist(q.p, at[0].p) < 0.001)) return null;
  const { radii: _r, open: _o, closed: _c, ...rest } = s; void _r; void _o; void _c;
  const pts = at.map((q) => q.p), radii = at.map((q, i) => (i === 0 || i === at.length - 1 ? 0 : q.r)), edges = at.slice(0, -1).map((q) => q.edge);
  // A curved edge that was cut keeps its circle: its bulge is for the part that is left.
  const bend = edges.map((e, i) => {
    const b = path.bulges?.[e], g = b ? bulgeArc(P[e], P[(e + 1) % n], b) : null;
    if (!g) return null;
    const pc: Piece = { kind: "arc", ...g };
    return { pc, t0: i === 0 ? nearestT(pc, pts[0]) : 0, t1: i === edges.length - 1 ? nearestT(pc, pts[i + 1]) : 1 };
  });
  const bulges = [...bend.map((b) => (b ? Math.tan((b.pc.sweep * (b.t1 - b.t0)) / 4) : 0)), 0], { bulges: _b, ...plain } = rest; void _b;
  // One curved piece is an arc; one straight piece is a line (so F can join it to another line).
  if (pts.length === 2 && bend[0]) return { shape: { ...plain, kind: "arc", pts: [pts[0], rp(pieceAt(bend[0].pc, (bend[0].t0 + bend[0].t1) / 2)), pts[1]], op: "add" }, edges };
  if (pts.length === 2) return { shape: { ...plain, kind: "line", pts, op: "add" }, edges };
  return { shape: { ...plain, kind: "poly", pts, open: true, op: "add", ...(radii.some((r) => r > 0) ? { radii } : {}), ...(bulges.some((b) => b) ? { bulges } : {}) }, edges };
}
/** The part of a circle or arc from u0 to u1 (parts of its sweep), as an arc. */
function keepArc(s: SkShape, pc: Piece, u0: number, u1: number): Kept | null {
  if (pc.kind !== "arc" || Math.abs(pc.sweep) * (u1 - u0) * pc.r < 0.001) return null;
  return { shape: { ...s, kind: "arc", op: "add", pts: [pieceAt(pc, u0), pieceAt(pc, (u0 + u1) / 2), pieceAt(pc, u1)].map(rp) }, edges: [] };
}

export type TrimResult = { sketch: Sketch; /** The piece taken away, as points. */ removed: SkPt[]; /** A closed shape is open now: flat, no longer solid or a hole. */ opened: boolean } | { error: string };

/** The sketch with the piece of shape `id` nearest to `p` removed, up to the nearest crossings. */
export function trimAt(sk: Sketch, id: string, p: SkPt, newId: () => string): TrimResult {
  const s = sk.shapes.find((x) => x.id === id);
  if (!s) return { error: "Nothing there: click right on the piece to remove." };
  if (s.comp) return { error: "A placed part is a real component: it cannot be trimmed. Trim the shape that crosses it instead." };
  if (s.kind === "wall") return { error: "Walls cannot be trimmed: drag the wall's end, or draw it again to the right length." };
  const path = pathOf(s);
  if (!path) return { error: shapeProblem(s) ?? "That shape cannot be trimmed." };
  const cuts = cutsOn(sk, s, path), u = nearestOn(path, p).u;
  if (!cuts.length) return { error: "Nothing crosses it, so there is nothing to trim to. To remove all of it, use E (erase)." };
  if (path.closed && cuts.length < 2) return { error: "Only one thing touches this closed shape: trimming needs two crossings, one on each side of the piece." };
  let lo: Cut | undefined = cuts.filter((c) => c.u <= u).at(-1), hi: Cut | undefined = cuts.find((c) => c.u > u);
  // Round a closed path, the piece can run past the point where the path starts.
  const wraps = path.closed && (!lo || !hi);
  if (path.closed) { lo ??= cuts[cuts.length - 1]; hi ??= cuts[0]; }
  return cutOut(sk, s, path, lo, hi, wraps, newId);
}

/**
 * The sketch with the piece of `s` from cut `lo` forward to cut `hi` taken out (TRIM and BREAK). On an open
 * path a missing cut is that end; on a closed one both are given, and `wraps` says the piece runs on past
 * the point where the path starts.
 */
function cutOut(sk: Sketch, s: SkShape, path: Path, lo: Cut | undefined, hi: Cut | undefined, wraps: boolean, newId: () => string): TrimResult {
  const N = path.pieces.length;
  const kept: (Kept | null)[] = [];
  const curved = !path.pts;
  if (!curved && [lo, hi].some((c) => c && c.edge === null)) return { error: "The crossing is on a rounded corner. Make the corner sharp first (F, then 0), trim, and round it again." };
  if (curved) {
    const pc = path.pieces[0];
    if (path.closed) kept.push(keepArc(s, pc, hi!.u, lo!.u + (wraps ? 0 : 1)));
    else { if (lo) kept.push(keepArc(s, pc, 0, lo.u)); if (hi) kept.push(keepArc(s, pc, hi.u, 1)); }
  } else {
    const P = path.pts!, n = P.length, on = (c: Cut) => ({ pt: c.pt, edge: c.edge! });
    if (path.closed) {
      let steps = (lo!.edge! - hi!.edge! + n) % n;
      // Both crossings on one edge: what is kept goes all the way round, unless the piece clicked did.
      if (steps === 0 && !wraps) steps = n;
      kept.push(keepEdges(s, path, on(hi!), on(lo!), steps));
    } else {
      if (lo) kept.push(keepEdges(s, path, { pt: P[0], edge: 0 }, on(lo), lo.edge!));
      if (hi) kept.push(keepEdges(s, path, on(hi), { pt: P[n - 1], edge: n - 2 }, n - 2 - hi.edge!));
    }
  }
  const parts = kept.filter((k): k is Kept => !!k);
  if (!parts.length) return { error: "That would remove the whole shape: use E (erase) for that." };
  // A name like "6-sided polygon" or "Plate" is no longer true of an opened shape.
  if (path.closed) for (const k of parts) delete k.shape.name;
  parts.slice(1).forEach((k) => { k.shape.id = newId(); });
  for (const k of parts) { const why = shapeProblem(k.shape); if (why) return { error: `It cannot be trimmed there: ${why}` }; }

  const shapes = sk.shapes.flatMap((x) => (x.id === s.id ? parts.map((k) => k.shape) : [x]));
  const dims = sk.dims?.flatMap((d) => (d.shape === s.id ? moveDim(d, parts) : [d]));
  const from = lo?.u ?? 0, to = hi?.u ?? N;
  return { sketch: { ...sk, shapes, ...(dims ? { dims } : {}) }, removed: along(path, from, to > from || !path.closed ? to : to + N), opened: path.closed };
}

/** Where on the path u is, as a cut (its edge as cutsOn finds it). */
function cutAt(path: Path, u: number): Cut {
  const n = path.pts?.length ?? 0, i = Math.min(Math.floor(u), path.pieces.length - 1), pc = path.pieces[i], pt = rp(pieceAt(pc, u - i));
  const edge = pc.edge !== undefined ? pc.edge : pc.kind === "seg" || pc.corner === undefined ? null
    : dist(pt, pieceAt(pc, 0)) < SAME ? (pc.corner - 1 + n) % n : dist(pt, pieceAt(pc, 1)) < SAME ? pc.corner : null;
  return { u, pt, edge };
}

/**
 * BREAK (BR), as AutoCAD's: the piece of shape `id` between the points nearest to `p1` and `p2` is taken out.
 * On a line, arc or open polyline it is the piece between them, and the same point twice splits the shape in
 * two there with no gap. On a closed shape (rectangle, circle, closed outline) it is the piece from p1 onward
 * along the outline to p2, and the shape is open afterwards (a flat drawing line).
 */
export function breakAt(sk: Sketch, id: string, p1: SkPt, p2: SkPt, newId: () => string): TrimResult {
  const s = sk.shapes.find((x) => x.id === id);
  if (!s) return { error: "Nothing there: click right on the shape to break." };
  if (s.comp) return { error: "A placed part is a real component: it cannot be broken." };
  if (s.kind === "wall") return { error: "Walls cannot be broken: draw two walls instead." };
  const path = pathOf(s);
  if (!path) return { error: shapeProblem(s) ?? "That shape cannot be broken." };
  let u1 = nearestOn(path, p1).u, u2 = nearestOn(path, p2).u;
  if (path.closed) {
    if (Math.abs(u1 - u2) < 1e-9) return { error: "A closed shape needs two different points to break: the piece between them is taken out." };
    const lo = cutAt(path, u1), hi = cutAt(path, u2);
    if (path.pts && [lo, hi].some((c) => c.edge === null)) return { error: "A break point is on a rounded corner. Make the corner sharp first (F, then 0), break, and round it again." };
    return cutOut(sk, s, path, lo, hi, u2 < u1, newId);
  }
  if (u2 < u1) [u1, u2] = [u2, u1];
  const N = path.pieces.length, lo = cutAt(path, u1), hi = cutAt(path, u2);
  if (path.pts && [lo, hi].some((c) => c.edge === null)) return { error: "A break point is on a rounded corner. Make the corner sharp first (F, then 0), break, and round it again." };
  // At the very end of the path a cut takes nothing off that end.
  const atStart = u1 < 1e-9, atEnd = u2 > N - 1e-9;
  if (atStart && atEnd) return { error: "That would remove the whole shape: use E (erase) for that." };
  return cutOut(sk, s, path, atStart ? undefined : lo, atEnd ? undefined : hi, false, newId);
}

/** A dimension of a trimmed shape follows its edge (or rim) to the part that kept it, or goes with the piece removed. */
function moveDim(d: SkDim, parts: Kept[]): SkDim[] {
  if ((d.kind === "radius" || d.kind === "diameter") && d.edge === undefined) return [{ ...d, kind: "radius" }];
  for (const k of parts) {
    const edge = k.edges.indexOf(d.edge ?? -1), { edge: _e, ...rest } = d; void _e;
    if (edge >= 0) return [{ ...rest, shape: k.shape.id, ...(k.shape.kind === "arc" ? {} : { edge }) }];
  }
  return [];
}

/**
 * The shape whose edge is nearest to p, within `reach` mm: what TRIM and EXTEND pick. One that can be
 * changed (and that `fits`) is preferred; another (a wall, a placed part, a locked shape) only when nothing else is there, so the
 * board can say why not.
 */
export function trimPick(sk: Sketch, p: SkPt, reach: number, fits: (s: SkShape) => boolean = () => true): string | undefined {
  let best: { id: string; d: number } | undefined, other: { id: string; d: number } | undefined;
  for (const s of sk.shapes) {
    if (isHiddenShape(sk, s)) continue;
    const path = pathOf(s.kind === "wall" ? { ...s, kind: "poly", open: s.closed ? undefined : true, radii: undefined } : s);
    if (!path) continue;
    const d = nearestOn(path, p).d - (s.kind === "wall" ? (s.thick ?? 4) / 2 : 0);
    if (d > reach) continue;
    if (s.kind !== "wall" && !s.comp && editable(sk, s) && fits(s)) { if (!best || d < best.d) best = { id: s.id, d }; }
    else if (!other || d < other.d) other = { id: s.id, d };
  }
  return (best ?? other)?.id;
}
