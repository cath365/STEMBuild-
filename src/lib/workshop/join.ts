// JOIN (J) on the drawing board: lines, arcs and open polylines whose ends meet become one shape. When the
// ends go all the way round it is a closed outline again: an area, so solid (or a hole when it is inside
// another shape), which is how a trimmed circle or rectangle gets its flat drawing lines back into 3D.
// Exact: arcs stay true arcs (see SkShape.bulges), lines in a row become one edge, and arcs of one circle
// become one arc, or the whole circle. Pure functions on the sketch.

import { DIM_OFF } from "./dims";
import { editable } from "./layers";
import { arcGeom, bulgeArc, dist, shapeProblem, type SkDim, type Sketch, type SkPt, type SkShape } from "./sketch";
import { r9, rp } from "./trim";

/** Ends this close (mm) are joined; anything wider is a gap to close first. */
export const JOIN_TOL = 0.01;
/** Saved sketches keep at most this many points per shape (sketch.cleanSketch). */
const MAX_POINTS = 1000;

/** Can this shape be joined to others by its ends? */
export const canJoin = (s: SkShape) => !s.comp && !s.guide && (s.kind === "line" || s.kind === "arc" || (s.kind === "poly" && !!s.open));

/** Where an edge came from, for its dimensions; `rev`: it runs the other way now. */
type Src = { id: string; edge?: number; rev: boolean };
type Edge = { bulge: number; src: Src[] };
/** An open run of edges: edge i goes from pts[i] to pts[i + 1]. */
type Run = { pts: SkPt[]; radii: number[]; edges: Edge[] };

function runOf(s: SkShape): Run | null {
  if (shapeProblem(s)) return null;
  if (s.kind === "arc") {
    const g = arcGeom(s.pts[0], s.pts[1], s.pts[2]);
    if (!g) return null;
    const src = (): Src[] => [{ id: s.id, rev: false }];
    // More than half a circle: two edges, so that the points always go round the area they enclose.
    if (Math.abs(g.sweep) <= Math.PI + 1e-9) return { pts: [s.pts[0], s.pts[2]], radii: [0, 0], edges: [{ bulge: Math.tan(g.sweep / 4), src: src() }] };
    const m = g.a0 + g.sweep / 2, b = Math.tan(g.sweep / 8);
    return { pts: [s.pts[0], rp([g.c[0] + g.r * Math.cos(m), g.c[1] + g.r * Math.sin(m)]), s.pts[2]], radii: [0, 0, 0], edges: [{ bulge: b, src: src() }, { bulge: b, src: [] }] };
  }
  const n = s.pts.length;
  return { pts: s.pts.slice(), radii: s.pts.map((_, i) => (i === 0 || i === n - 1 ? 0 : s.radii?.[i] ?? 0)), edges: s.pts.slice(1).map((_, i) => ({ bulge: s.bulges?.[i] ?? 0, src: [{ id: s.id, edge: i, rev: false }] })) };
}
const reversed = (r: Run): Run => ({ pts: r.pts.slice().reverse(), radii: r.radii.slice().reverse(), edges: r.edges.slice().reverse().map((e) => ({ bulge: e.bulge ? -e.bulge : 0, src: e.src.map((q) => ({ ...q, rev: !q.rev })) })) });

/** Two neighbouring edges as one, when the second just carries on from the first; else null. */
function merged(a: SkPt, e1: Edge, m: SkPt, e2: Edge, b: SkPt, measured: (e: Edge) => boolean): Edge | null {
  if (!e1.bulge !== !e2.bulge) return null;
  const src = [...e1.src, ...e2.src];
  if (!e1.bulge) {
    // In one line. A measured edge stays its own edge, so its dimension still says what it said.
    const l1 = dist(a, m), l2 = dist(m, b), l = dist(a, b);
    if (l < 1e-9 || measured(e1) || measured(e2)) return null;
    const off = Math.abs((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0])) / l;
    return off < 1e-6 && Math.abs(l1 + l2 - l) < 1e-6 ? { bulge: 0, src } : null;
  }
  const g = bulgeArc(a, m, e1.bulge), h = bulgeArc(m, b, e2.bulge);
  if (!g || !h || g.sweep * h.sweep < 0 || dist(g.c, h.c) > 1e-4 || Math.abs(g.r - h.r) > 1e-4) return null;
  const sweep = g.sweep + h.sweep;
  return Math.abs(sweep) <= Math.PI + 1e-9 ? { bulge: Math.tan(sweep / 4), src } : null;
}

type End = { run: number; at: 0 | 1; p: SkPt };
export type JoinResult = { sketch: Sketch; /** The shapes made, by id. */ made: string[]; /** How many shapes went into them. */ used: number; /** Those that are closed outlines (or circles) now. */ closed: string[]; /** Shapes picked whose ends touch nothing else picked. */ left: number } | { error: string };

const f3 = (n: number) => (Math.round(n * 1000) / 1000).toString();

/**
 * The picked shapes joined wherever their ends meet. One shape on its own: everything that can be changed
 * and touches it end to end goes with it, and so on along the line.
 */
export function joinShapes(sk: Sketch, ids: string[]): JoinResult {
  let pick = sk.shapes.filter((s) => ids.includes(s.id));
  if (!pick.length) return { error: "Nothing picked." };
  if (pick.some((s) => !canJoin(s))) return { error: "Only lines, arcs and open polylines can be joined (a closed shape has no ends)." };
  const endsOf = (s: SkShape): SkPt[] => [s.pts[0], s.pts[s.pts.length - 1]];
  const alone = pick.length === 1;
  if (alone) {
    const rest = sk.shapes.filter((s) => s.id !== pick[0].id && canJoin(s) && editable(sk, s) && !shapeProblem(s));
    for (let i = 0; i < pick.length; i++) for (const s of rest) {
      if (!pick.includes(s) && endsOf(s).some((p) => endsOf(pick[i]).some((q) => dist(p, q) <= JOIN_TOL))) pick.push(s);
    }
  } else pick = ids.map((id) => pick.find((s) => s.id === id)).filter((s): s is SkShape => !!s);   // in the order picked
  const runs = pick.map(runOf);
  if (runs.some((r) => !r)) return { error: "One of these has no shape to join: erase it first." };
  const R = runs as Run[];

  // Ends that meet, in groups. Two ends join; three or more are a branch, and only the user knows which two.
  const ends: End[] = R.flatMap((r, i): End[] => [{ run: i, at: 0, p: r.pts[0] }, { run: i, at: 1, p: r.pts[r.pts.length - 1] }]);
  const mate = new Map<End, End>();
  for (const e of ends) {
    const near = ends.filter((x) => x !== e && dist(x.p, e.p) <= JOIN_TOL);
    if (near.length > 1) return { error: `${near.length + 1} ends meet at ${f3(e.p[0])}, ${f3(e.p[1])}, so it is not clear which two to join. Pick only the shapes to join.` };
    if (near.length) mate.set(e, near[0]);
  }
  if (!mate.size) {
    if (alone) return { error: "No other line or arc touches its ends. Extend them until they meet (EX), or move one (M)." };
    let gap = Infinity;
    for (const e of ends) for (const x of ends) if (x.run > e.run) gap = Math.min(gap, dist(e.p, x.p));
    return { error: `Their ends do not meet: the nearest two are ${f3(gap)} mm apart (up to ${JOIN_TOL} mm is joined). Extend one (EX) or move it (M) first.` };
  }
  const endAt = (run: number, at: 0 | 1) => ends[run * 2 + at];
  const dimmed = new Set((sk.dims ?? []).filter((d) => d.kind !== "radius" && d.kind !== "diameter").map((d) => `${d.shape}:${d.edge}`));
  const measured = (e: Edge) => e.src.some((q) => dimmed.has(`${q.id}:${q.edge}`));

  const done = new Set<number>(), gone = new Map<string, SkShape | null>(), made: string[] = [], closedIds: string[] = [];
  let dims = sk.dims, left = 0;
  for (let i = 0; i < R.length; i++) {
    if (done.has(i)) continue;
    // Back to the free end of the line of shapes (or right round to this one again).
    let run = i, at: 0 | 1 = 0, closed = false;
    for (;;) {
      const m = mate.get(endAt(run, at));
      if (!m) break;
      if (m.run === i && m.at === 1) { run = i; at = 0; closed = true; break; }
      run = m.run; at = m.at === 1 ? 0 : 1;
    }
    // Then along it, each piece turned to run the same way as the first one picked.
    const first = run;
    let all: Run | null = null, members = 0;
    const joints: number[] = [], owners: SkShape[] = [];
    for (;;) {
      done.add(run); members++; owners.push(pick[run]);
      const piece: Run = at === 0 ? R[run] : reversed(R[run]);
      if (!all) all = { pts: piece.pts.slice(), radii: piece.radii.slice(), edges: piece.edges.slice() };
      else {
        joints.push(all.pts.length - 1);
        // Ends a hair apart: an arc's end is kept, so its circle is.
        if (piece.edges[0].bulge && !all.edges[all.edges.length - 1].bulge) all.pts[all.pts.length - 1] = piece.pts[0];
        all.pts.push(...piece.pts.slice(1)); all.radii.push(...piece.radii.slice(1)); all.edges.push(...piece.edges);
      }
      const m = mate.get(endAt(run, at === 0 ? 1 : 0));
      if (!m || m.run === first) break;
      run = m.run; at = m.at;
    }
    if (members === 1 && !closed) { left++; continue; }
    const made1 = assemble(pick[i], all, joints, closed, measured);
    if ("error" in made1) return made1;
    const { shape, edges } = made1;
    for (const o of owners) gone.set(o.id, null);
    gone.set(pick[i].id, shape);
    made.push(shape.id);
    if (closed) closedIds.push(shape.id);
    dims = dims?.flatMap((d) => (owners.some((o) => o.id === d.shape) ? moveDim(d, shape, edges) : [d]));
  }
  const shapes = sk.shapes.flatMap((s) => { const g = gone.get(s.id); return g === undefined ? [s] : g ? [g] : []; });
  return { sketch: { ...sk, shapes, ...(dims ? { dims } : {}) }, made, used: gone.size, closed: closedIds, left };
}

/** One shape from a run of joined edges. It keeps the first picked shape's id, height and layer. */
function assemble(base: SkShape, all: Run, joints: number[], closed: boolean, measured: (e: Edge) => boolean): { shape: SkShape; edges: Edge[] } | { error: string } {
  let { pts, radii, edges } = all;
  let seams = joints.slice();
  if (closed) {
    // The last point is the first one again.
    if (edges[edges.length - 1].bulge && !edges[0].bulge) pts = [pts[pts.length - 1], ...pts.slice(1)];
    pts = pts.slice(0, -1); radii = radii.slice(0, -1); seams = [0, ...seams];
  }
  // Where two pieces met and the second carries on from the first, they become one edge.
  for (const at of seams.sort((a, b) => b - a)) {
    const n = pts.length, prev = (at - 1 + n) % n;
    if (n < 3) break;
    const one = merged(pts[prev], edges[prev], pts[at], edges[at], pts[(at + 1) % n], measured);
    if (!one) continue;
    edges = edges.map((e, k) => (k === prev ? one : e)).filter((_, k) => k !== at);
    pts = pts.filter((_, k) => k !== at); radii = radii.filter((_, k) => k !== at);
  }
  const { radii: _r, bulges: _b, open: _o, name: _n, ...rest } = base; void _r; void _b; void _o; void _n;
  const n = pts.length, arcs = edges.map((e, i) => (e.bulge ? bulgeArc(pts[i], pts[(i + 1) % n], e.bulge) : null)), g = arcs[0];
  const total = arcs.reduce((t, a) => t + (a?.sweep ?? 0), 0);
  // Every edge on one circle, the same way round: an arc, or the whole circle.
  const round = !!g && arcs.every((a) => a && a.sweep * g.sweep > 0 && dist(a.c, g.c) < 1e-4 && Math.abs(a.r - g.r) < 1e-4);
  let shape: SkShape;
  if (round && closed) { const c = rp(g.c); shape = { ...rest, kind: "circle", pts: [c, [r9(c[0] + g.r), c[1]]], op: "auto", v: 2 }; edges = []; }
  else if (round && Math.abs(total) < 2 * Math.PI - 1e-6) { const a = g.a0 + total / 2; shape = { ...rest, kind: "arc", pts: [pts[0], rp([g.c[0] + g.r * Math.cos(a), g.c[1] + g.r * Math.sin(a)]), pts[n - 1]], op: "add" }; }
  else if (edges.length === 1 && !closed) shape = { ...rest, kind: "line", pts, op: "add" };
  else {
    if (closed && n === 2) {
      // Two edges round an area (a half circle and its straight side): one more point, in the middle of the wider arc.
      const k = Math.abs(edges[1].bulge) > Math.abs(edges[0].bulge) ? 1 : 0, a = arcs[k];
      if (!a) return { error: "These lie on top of each other, so there is nothing between them: erase one." };
      const m = a.a0 + a.sweep / 2, b = Math.tan(a.sweep / 8);
      pts = [...pts.slice(0, k + 1), rp([a.c[0] + a.r * Math.cos(m), a.c[1] + a.r * Math.sin(m)]), ...pts.slice(k + 1)];
      radii = [0, 0, 0];
      edges = edges.flatMap((e, j) => (j === k ? [{ bulge: b, src: e.src }, { bulge: b, src: [] }] : [e]));
    }
    const bulges = pts.map((_, i) => edges[i]?.bulge ?? 0);
    shape = { ...rest, kind: "poly", pts, op: closed ? "auto" : "add", v: 2, ...(closed ? {} : { open: true as const }), ...(radii.some((r) => r > 0) ? { radii } : {}), ...(bulges.some((b) => b) ? { bulges } : {}) };
  }
  if (shape.pts.length > MAX_POINTS) return { error: `That would be one shape of ${shape.pts.length} points; ${MAX_POINTS} is the most. Join fewer at a time.` };
  const why = shapeProblem(shape);
  return why ? { error: `These cannot be joined: ${why}` } : { shape, edges };
}

/** A dimension of a joined shape goes with its edge (or arc). */
function moveDim(d: SkDim, to: SkShape, edges: Edge[]): SkDim[] {
  const radial = d.kind === "radius" || d.kind === "diameter", { edge: _e, ...rest } = d; void _e;
  if (to.kind === "circle") return radial ? [{ ...rest, shape: to.id }] : [];
  for (let i = 0; i < edges.length; i++) {
    const q = edges[i].src.find((x) => x.id === d.shape && x.edge === d.edge);
    if (!q) continue;
    if (radial) return [{ ...rest, shape: to.id, kind: "radius", ...(to.kind === "arc" ? {} : { edge: i }) }];
    // An edge that runs the other way now has its dimension on its other hand: it stays where it was.
    return [{ ...rest, shape: to.id, edge: i, ...(q.rev ? { off: -(d.off ?? DIM_OFF) } : {}) }];
  }
  return [];
}
