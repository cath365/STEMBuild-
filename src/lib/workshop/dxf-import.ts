// Opening DXF drawings on the drawing board: files from AutoCAD, LibreCAD, Fusion 360, laser-cutting sites
// and this board's own DXF export. Text DXF of any version (R12 to today).
// - Read exactly: lines, circles, arcs and polylines (their arcs stay true arcs), and blocks, placed as the
//   drawing places them (moved, turned, scaled, mirrored, in rows).
// - Read closely: ellipses, splines, and arcs in a block that is stretched more one way: short straight
//   edges within DXF_TOL of the true curve.
// - Left out and counted, never silently: text, dimensions, hatches, pictures, 3D solids, what is on layers
//   that are switched off, and paper layouts.
// Lines and arcs that meet end to end are joined into outlines (as J does), so a drawing made of loose lines
// rises in 3D. The file's units come from the file; when it does not say, millimetres are assumed and the
// board says so. Pure functions: the board passes the file's text.

import { joinShapes } from "./join";
import { addLayer } from "./layers";
import { bulgeArc, DEFAULT_LAYER, dist, MAX_BULGE, MAX_SHAPES, shapeProblem, type Sketch, type SkPt, type SkShape } from "./sketch";

/** Ellipses and splines are drawn within this of the true curve (mm). */
export const DXF_TOL = 0.005;
/** The biggest file read (characters). */
export const DXF_LIMIT = 25_000_000;
/** The most pieces looked at, blocks opened up (a guard against files that would freeze the browser). */
const MAX_PIECES = 20_000;
/** A saved shape keeps at most this many points (sketch.cleanSketch). */
const MAX_POINTS = 1000;
const FAR = 100_000;

export type DxfUnit = "mm" | "cm" | "m" | "in" | "ft";
export const UNIT_MM: Record<DxfUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };
export const UNIT_NAME: Record<DxfUnit, string> = { mm: "millimetres", cm: "centimetres", m: "metres", in: "inches", ft: "feet" };
const INSUNITS: Record<number, DxfUnit> = { 1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m" };

type Pair = [number, string];
type Entity = { type: string; g: Pair[]; /** POLYLINE: its vertices. */ v?: Pair[][] };
type Block = { base: SkPt; es: Entity[] };
export type DxfDoc = { entities: Entity[]; blocks: Map<string, Block>; /** Layers switched off or frozen (upper case). */ off: Set<string>; /** The file's units; null when it does not say. */ unit: DxfUnit | null };

const r9 = (n: number) => Math.round(n * 1e9) / 1e9 + 0;
const num = (g: Pair[], code: number, dflt = 0) => { const p = g.find((x) => x[0] === code), v = p ? Number.parseFloat(p[1]) : NaN; return Number.isFinite(v) ? v : dflt; };
const str = (g: Pair[], code: number, dflt = "") => g.find((x) => x[0] === code)?.[1].trim() ?? dflt;

/** Reads the file's structure, or says in plain words why it cannot. */
export function parseDxf(text: string): DxfDoc | { error: string } {
  if (/^AC10\d\d/.test(text)) return { error: "This is a DWG file, AutoCAD's own format. Open it in your CAD program and save it as DXF, then open that." };
  if (text.startsWith("AutoCAD Binary DXF")) return { error: "This is a binary DXF. Save it again as a text (ASCII) DXF: in AutoCAD, Save As, DXF, Tools, Options." };
  if (text.length > DXF_LIMIT) return { error: "This file is too big to open here (over 25 MB). Save only the part you need as its own DXF." };
  const lines = text.split(/\r\n|\r|\n/), pairs: Pair[] = [];
  for (let i = lines[0]?.charCodeAt(0) === 0xfeff && lines[0].length === 1 ? 1 : 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].replace(/^﻿/, "").trim());
    if (!Number.isInteger(code) || lines[i].trim() === "") {
      if (!pairs.some((p) => p[0] === 2 && p[1].trim() === "ENTITIES")) return { error: "This does not look like a DXF drawing." };
      return { error: `The file is damaged near line ${i + 1}: save it again from the program that made it.` };
    }
    pairs.push([code, lines[i + 1]]);
  }
  const doc: DxfDoc = { entities: [], blocks: new Map(), off: new Set(), unit: null };
  let section = "", seen = false, block: Block | null = null, table = "";
  for (let i = 0; i < pairs.length;) {
    const [code, raw] = pairs[i], value = raw.trim();
    if (code !== 0) {
      // Header variables: the name (9), then its value.
      if (section === "HEADER" && code === 9 && value === "$INSUNITS" && pairs[i + 1]) doc.unit = INSUNITS[Number(pairs[i + 1][1])] ?? null;
      i++; continue;
    }
    const type = value.toUpperCase(), g: Pair[] = [];
    let j = i + 1;
    // (The header keeps its variables for the branch above.)
    for (; j < pairs.length && pairs[j][0] !== 0; j++) g.push(pairs[j]);
    if (type === "SECTION") { section = str(g, 2).toUpperCase(); seen ||= section === "ENTITIES"; i += section === "HEADER" ? 1 : j - i; continue; }
    i = j;
    if (type === "ENDSEC") { section = ""; continue; }
    if (type === "EOF") break;
    if (section === "TABLES") {
      if (type === "TABLE") table = str(g, 2).toUpperCase();
      if (type === "LAYER" && table === "LAYER" && (num(g, 62, 7) < 0 || (num(g, 70) & 1) === 1)) doc.off.add(str(g, 2).toUpperCase());
      continue;
    }
    if (section !== "BLOCKS" && section !== "ENTITIES") continue;
    if (type === "BLOCK") { block = { base: [num(g, 10), num(g, 20)], es: [] }; doc.blocks.set(str(g, 2).toUpperCase(), block); continue; }
    if (type === "ENDBLK") { block = null; continue; }
    const into = section === "BLOCKS" ? block?.es : doc.entities;
    if (!into) continue;
    if (type === "VERTEX") { const last = into[into.length - 1]; if (last?.type === "POLYLINE") last.v!.push(g); continue; }
    if (type === "SEQEND" || type === "ATTRIB") continue;
    into.push({ type, g, ...(type === "POLYLINE" ? { v: [] } : {}) });
  }
  if (!seen) return { error: "This DXF has no drawing in it (no ENTITIES section)." };
  return doc;
}

// ---- pieces: every entity as a path with arcs (bulges), or a circle, in millimetres

type Piece = { layer: string } & ({ kind: "path"; pts: SkPt[]; bulges: number[]; closed: boolean } | { kind: "circle"; c: SkPt; r: number });
/** x' = a x + c y + e, y' = b x + d y + f. */
type Mat = [number, number, number, number, number, number];
const on = ([a, b, c, d, e, f]: Mat, [x, y]: SkPt): SkPt => [a * x + c * y + e, b * x + d * y + f];
/** First n, then m. */
const mul = (m: Mat, n: Mat): Mat => { const o = on(m, [n[4], n[5]]); return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], o[0], o[1]]; };
const det = (m: Mat) => m[0] * m[3] - m[1] * m[2];
/** The scale of a matrix that keeps circles round, or null when it stretches them. */
function evenScale(m: Mat): number | null {
  const p = Math.hypot(m[0], m[1]), q = Math.hypot(m[2], m[3]);
  return Math.abs(p - q) <= 1e-9 * Math.max(p, q) && Math.abs(m[0] * m[2] + m[1] * m[3]) <= 1e-9 * p * q ? p : null;
}
/** How many straight edges keep a curve of radius r within the tolerance over `sweep`. */
const steps = (r: number, sweep: number) => Math.min(720, Math.max(2, Math.ceil(Math.abs(sweep) / (2 * Math.acos(Math.max(0, 1 - DXF_TOL / Math.max(r, DXF_TOL)))))));

/** A path through a matrix: its arcs stay arcs unless the matrix stretches them. */
function through(m: Mat, layer: string, pts: SkPt[], bulges: number[], closed: boolean, count: Counts): Piece {
  const even = evenScale(m);
  if (even !== null || !bulges.some((b) => b)) { const s = det(m) < 0 ? -1 : 1; return { layer, kind: "path", pts: pts.map((p) => on(m, p)), bulges: bulges.map((b) => (b ? b * s : 0)), closed }; }
  count.close++;
  const out: SkPt[] = [], big = Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));
  pts.forEach((p, i) => {
    out.push(on(m, p));
    const g = closed || i < pts.length - 1 ? bulgeArc(p, pts[(i + 1) % pts.length], bulges[i]) : null;
    if (g) { const n = steps(g.r * big, g.sweep); for (let k = 1; k < n; k++) { const a = g.a0 + (g.sweep * k) / n; out.push(on(m, [g.c[0] + g.r * Math.cos(a), g.c[1] + g.r * Math.sin(a)])); } }
  });
  return { layer, kind: "path", pts: out, bulges: out.map(() => 0), closed };
}

type Counts = { pieces: number; close: number; off: number; paper: number; tilted: number; skipped: Map<string, number>; tooMany?: true };
/** What is left out, as people call it. */
const WHAT: Record<string, string> = {
  TEXT: "text", MTEXT: "text", ATTDEF: "text", DIMENSION: "dimension", LEADER: "leader", MULTILEADER: "leader", TOLERANCE: "leader", HATCH: "hatch", MPOLYGON: "hatch", IMAGE: "picture", WIPEOUT: "picture",
  OLE2FRAME: "picture", "3DSOLID": "3D solid", BODY: "3D solid", REGION: "3D solid", SURFACE: "3D solid", MESH: "3D solid", "3DFACE": "3D solid", SOLID: "filled shape", TRACE: "filled shape", POINT: "point", XLINE: "construction line", RAY: "construction line", VIEWPORT: "",
};

/** The points of a spline from its control points, within the tolerance (`scale`: the matrix's size). */
function splinePoints(g: Pair[], scale: number): SkPt[] | null {
  const deg = Math.round(num(g, 71, 3)), knots = g.filter((p) => p[0] === 40).map((p) => Number(p[1])), w = g.filter((p) => p[0] === 41).map((p) => Number(p[1]));
  const xs = g.filter((p) => p[0] === 10).map((p) => Number(p[1])), ys = g.filter((p) => p[0] === 20).map((p) => Number(p[1])), n = xs.length;
  if (deg < 1 || deg > 10 || n < deg + 1 || ys.length !== n || knots.length !== n + deg + 1 || [...knots, ...xs, ...ys, ...w].some((v) => !Number.isFinite(v)) || (w.length && w.length !== n)) return null;
  // De Boor, on points with their weights.
  const at = (u: number, k: number): SkPt => {
    const d = Array.from({ length: deg + 1 }, (_, j) => { const i = j + k - deg, q = w[i] ?? 1; return [xs[i] * q, ys[i] * q, q]; });
    for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
      const lo = knots[j + k - deg], hi = knots[j + 1 + k - r], a = hi === lo ? 0 : (u - lo) / (hi - lo);
      d[j] = d[j].map((v, c) => (1 - a) * d[j - 1][c] + a * v);
    }
    return [d[deg][0] / d[deg][2], d[deg][1] / d[deg][2]];
  };
  const tol = DXF_TOL / Math.max(scale, 1e-12), out: SkPt[] = [];
  const off = (p: SkPt, a: SkPt, b: SkPt) => { const l = dist(a, b); return l < 1e-12 ? dist(p, a) : Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l; };
  const split = (k: number, u0: number, p0: SkPt, u1: number, p1: SkPt, depth: number) => {
    const q = [0.25, 0.5, 0.75].map((t) => at(u0 + (u1 - u0) * t, k));
    if (depth < 10 && (depth < 1 || q.some((p) => off(p, p0, p1) > tol))) { const um = (u0 + u1) / 2; split(k, u0, p0, um, q[1], depth + 1); split(k, um, q[1], u1, p1, depth + 1); } else out.push(p1);
  };
  for (let k = deg; k < n; k++) {
    if (!(knots[k + 1] > knots[k])) continue;
    const a = at(knots[k], k), b = at(knots[k + 1], k);
    if (!out.length) out.push(a);
    split(k, knots[k], a, knots[k + 1], b, 0);
  }
  return out.length > 1 && out.every((p) => p.every(Number.isFinite)) ? out : null;
}

function collect(doc: DxfDoc, es: Entity[], m: Mat, under: string | null, depth: number, out: Piece[], n: Counts) {
  for (const e of es) {
    if (n.tooMany) return;
    const g = e.g, own = str(g, 8, "0") || "0", layer = own === "0" && under ? under : own;
    if (num(g, 67) === 1) { n.paper++; continue; }
    if (doc.off.has(own.toUpperCase()) || num(g, 60) === 1) { n.off++; continue; }
    if (++n.pieces > MAX_PIECES) { n.tooMany = true; return; }
    // Arcs, circles, flat polylines and blocks are drawn on their own plane: facing up, facing down (a
    // mirrored shape: x runs the other way), or tilted, which has no place on a flat plan.
    const nx = num(g, 210), ny = num(g, 220), nz = num(g, 230, 1), tilted = Math.hypot(nx, ny) > 1e-6, down = nz < 0;
    const own2: Mat = down ? mul(m, [-1, 0, 0, 1, 0, 0]) : m;
    const skip = (what: string) => { if (what) n.skipped.set(what, (n.skipped.get(what) ?? 0) + 1); };
    switch (e.type) {
      case "LINE": out.push({ layer, kind: "path", pts: [on(m, [num(g, 10), num(g, 20)]), on(m, [num(g, 11), num(g, 21)])], bulges: [0, 0], closed: false }); break;
      case "CIRCLE": case "ARC": {
        if (tilted) { n.tilted++; break; }
        const c: SkPt = [num(g, 10), num(g, 20)], r = num(g, 40), even = evenScale(own2);
        if (!(r > 0)) break;
        if (e.type === "CIRCLE") {
          if (even !== null) out.push({ layer, kind: "circle", c: on(own2, c), r: r * even });
          else out.push(through(own2, layer, [[c[0] - r, c[1]], [c[0] + r, c[1]]], [1, 1], true, n));
          break;
        }
        const a0 = (num(g, 50) * Math.PI) / 180, sweep = (((((num(g, 51) - num(g, 50)) % 360) + 360) % 360 || 360) * Math.PI) / 180;
        // In two halves, so that an arc of nearly a full turn stays exact.
        const p = [0, 0.5, 1].map((t): SkPt => [c[0] + r * Math.cos(a0 + sweep * t), c[1] + r * Math.sin(a0 + sweep * t)]), b = Math.tan(sweep / 8);
        out.push(through(own2, layer, p, [b, b, 0], false, n));
        break;
      }
      case "LWPOLYLINE": case "POLYLINE": {
        const flags = num(g, 70), closed = (flags & 1) === 1, pts: SkPt[] = [], bulges: number[] = [];
        if (e.type === "POLYLINE" && flags & (16 | 64)) { skip("3D solid"); break; }
        if (tilted && !(flags & 8 && e.type === "POLYLINE")) { n.tilted++; break; }
        if (e.type === "LWPOLYLINE") for (const [code, raw] of g) {
          const v = Number.parseFloat(raw);
          if (code === 10) { pts.push([v, 0]); bulges.push(0); } else if (code === 20 && pts.length) pts[pts.length - 1][1] = v; else if (code === 42 && pts.length) bulges[pts.length - 1] = v;
        } else for (const v of e.v ?? []) {
          // (16: a control point of a smoothed polyline, not a point of the curve.)
          if (num(v, 70) & 16) continue;
          pts.push([num(v, 10), num(v, 20)]); bulges.push(num(v, 42));
        }
        if (pts.length > 1 && pts.every((p) => p.every(Number.isFinite))) out.push(through(flags & 8 && e.type === "POLYLINE" ? m : own2, layer, pts, bulges.map((b) => (Number.isFinite(b) && Math.abs(b) <= MAX_BULGE ? b : 0)), closed, n));
        break;
      }
      case "ELLIPSE": {
        if (tilted) { n.tilted++; break; }
        // The centre and the long axis are in the drawing's own x and y, whichever way the ellipse faces.
        const c: SkPt = [num(g, 10), num(g, 20)], a: SkPt = [num(g, 11), num(g, 21)], k = num(g, 40, 1) * (down ? -1 : 1), b: SkPt = [-a[1] * k, a[0] * k];
        const t0 = num(g, 41), span = num(g, 42, 2 * Math.PI) - t0, sweep = Math.abs(span) < 1e-9 ? 2 * Math.PI : span < 0 ? span + 2 * Math.PI : span, full = sweep > 2 * Math.PI - 1e-6;
        const long = Math.hypot(a[0], a[1]);
        if (!(long > 0) || !k) break;
        const e1 = evenScale(m);
        if (full && Math.abs(Math.abs(k) - 1) < 1e-9 && e1 !== null) { out.push({ layer, kind: "circle", c: on(m, c), r: long * e1 }); break; }
        n.close++;
        // The curve bends most at the ends of its long axis, but its edges are longest along the flat side.
        const cnt = steps(long * Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])), sweep);
        const pts = Array.from({ length: full ? cnt : cnt + 1 }, (_, i): SkPt => { const t = t0 + (sweep * i) / cnt; return on(m, [c[0] + a[0] * Math.cos(t) + b[0] * Math.sin(t), c[1] + a[1] * Math.cos(t) + b[1] * Math.sin(t)]); });
        out.push({ layer, kind: "path", pts, bulges: pts.map(() => 0), closed: full });
        break;
      }
      case "SPLINE": {
        const pts = splinePoints(g, Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])));
        if (!pts) { skip("spline without control points"); break; }
        n.close++;
        const closed = pts.length > 3 && dist(pts[0], pts[pts.length - 1]) < 1e-9 * Math.max(1, Math.abs(pts[0][0]), Math.abs(pts[0][1]));
        const p = (closed ? pts.slice(0, -1) : pts).map((q) => on(m, q));
        out.push({ layer, kind: "path", pts: p, bulges: p.map(() => 0), closed });
        break;
      }
      case "INSERT": {
        if (tilted) { n.tilted++; break; }
        const b = doc.blocks.get(str(g, 2).toUpperCase());
        if (!b || depth > 12) { skip("missing block"); break; }
        const t = (num(g, 50) * Math.PI) / 180, co = Math.cos(t), si = Math.sin(t), sx = num(g, 41, 1), sy = num(g, 42, 1);
        const cols = Math.max(1, Math.round(num(g, 70, 1))), rows = Math.max(1, Math.round(num(g, 71, 1))), dx = num(g, 44), dy = num(g, 45);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          if (n.tooMany) return;
          const x = c * dx, y = r * dy;
          const place: Mat = [co * sx, si * sx, -si * sy, co * sy, num(g, 10) + co * x - si * y, num(g, 20) + si * x + co * y];
          if (++n.pieces > MAX_PIECES) { n.tooMany = true; return; }
          collect(doc, b.es, mul(own2, mul(place, [1, 0, 0, 1, -b.base[0], -b.base[1]])), layer, depth + 1, out, n);
        }
        break;
      }
      default: skip(WHAT[e.type] ?? "other item");
    }
  }
}

// ---- shapes for the board

/** A layer name the board can use: the file's, with other characters as _. */
export function layerNameFor(name: string): string {
  if (name === "0") return DEFAULT_LAYER;
  return name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "_").replace(/^[_-]+/, "").slice(0, 30) || "Layer";
}

/** A piece as a board shape (two for a closed path of two edges, which joins up again). */
function shapesOf(p: Piece, layer: string, newId: () => string, d: SkPt): SkShape[] {
  const at = (q: SkPt): SkPt => [r9(q[0] - d[0]), r9(q[1] - d[1])];
  // (Height 1 only stands in: addDxf gives them theirs. Joining needs one above 0.)
  const base = { h: 1, v: 2 as const, ...(layer === DEFAULT_LAYER ? {} : { layer }) };
  if (p.kind === "circle") { const c = at(p.c); return [{ id: newId(), kind: "circle", pts: [c, [r9(c[0] + p.r), c[1]]], op: "auto", ...base }]; }
  // Points on top of each other go.
  let pts: SkPt[] = [], bulges: number[] = [];
  p.pts.forEach((q, i) => {
    const a = at(q);
    if (pts.length && dist(pts[pts.length - 1], a) < 1e-6) { bulges[bulges.length - 1] = p.bulges[i]; return; }
    pts.push(a); bulges.push(p.bulges[i]);
  });
  let closed = p.closed;
  if (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 1e-6) { pts = pts.slice(0, -1); bulges = bulges.slice(0, -1); closed = true; }
  const edge = (a: SkPt, b: SkPt, bulge: number): SkShape => {
    const g = bulgeArc(a, b, bulge), t = g ? g.a0 + g.sweep / 2 : 0;
    return g ? { id: newId(), kind: "arc", pts: [a, [r9(g.c[0] + g.r * Math.cos(t)), r9(g.c[1] + g.r * Math.sin(t))], b], op: "add", ...base } : { id: newId(), kind: "line", pts: [a, b], op: "add", ...base };
  };
  if (pts.length < 2) return [];
  if (pts.length === 2) return closed && (bulges[0] || bulges[1]) ? [edge(pts[0], pts[1], bulges[0]), edge(pts[1], pts[0], bulges[1])] : [edge(pts[0], pts[1], bulges[0])];
  // An arc read in two halves is one arc again.
  if (!closed && pts.length === 3 && bulges[0] && Math.abs(bulges[0] - bulges[1]) < 1e-12) {
    const g = bulgeArc(pts[0], pts[1], bulges[0]), h = bulgeArc(pts[1], pts[2], bulges[1]);
    if (g && h && dist(g.c, h.c) < 1e-6) return [{ id: newId(), kind: "arc", pts, op: "add", ...base }];
  }
  const bent = bulges.some((b, i) => b && (closed || i < pts.length - 1));
  // A level rectangle is a rectangle.
  if (closed && pts.length === 4 && !bent) {
    const [a, b, c, e] = pts, eq = (u: number, v: number) => Math.abs(u - v) < 1e-9;
    if ((eq(a[1], b[1]) && eq(b[0], c[0]) && eq(c[1], e[1]) && eq(e[0], a[0])) || (eq(a[0], b[0]) && eq(b[1], c[1]) && eq(c[0], e[0]) && eq(e[1], a[1]))) return [{ id: newId(), kind: "rect", pts: [a, c], op: "auto", ...base }];
  }
  return [{ id: newId(), kind: "poly", pts, op: closed ? "auto" : "add", ...(closed ? {} : { open: true as const }), ...(bent ? { bulges: closed ? bulges : [...bulges.slice(0, -1), 0] } : {}), ...base }];
}

/** Joins lines, arcs and open polylines of one layer that meet end to end. A line with a branch on it is left as it is. */
function joinUp(shapes: SkShape[]): { shapes: SkShape[]; branches: number } {
  const open = shapes.filter((s) => s.kind === "line" || s.kind === "arc" || s.open);
  // Ends by place: cells of 0.02 mm, each end looked for in the cells round it (ends join within 0.01 mm).
  const CELL = 0.02, cell = (v: number) => Math.floor(v / CELL), by = new Map<string, number[]>(), parent = open.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const ends = open.flatMap((s, i) => [{ i, p: s.pts[0] }, { i, p: s.pts[s.pts.length - 1] }]), branch = new Set<number>(), meets = new Set<number>();
  ends.forEach((e, k) => { const key = `${cell(e.p[0])},${cell(e.p[1])}`; const l = by.get(key); if (l) l.push(k); else by.set(key, [k]); });
  ends.forEach((e, k) => {
    let near = 0;
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (const o of by.get(`${cell(e.p[0]) + x},${cell(e.p[1]) + y}`) ?? []) {
      if (o === k || dist(ends[o].p, e.p) > 0.01) continue;
      near++; meets.add(e.i); parent[root(e.i)] = root(ends[o].i);
    }
    if (near > 1) branch.add(e.i);
  });
  const groups = new Map<number, number[]>();
  open.forEach((_, i) => { if (meets.has(i)) { const r = root(i), l = groups.get(r); if (l) l.push(i); else groups.set(r, [i]); } });
  const gone = new Map<string, SkShape | null>();
  let branches = 0;
  for (const list of groups.values()) {
    if (list.some((i) => branch.has(i))) { branches++; continue; }
    if (list.length > MAX_POINTS) continue;
    const part = list.map((i) => open[i]), r = joinShapes({ shapes: part, grid: 0 }, part.map((s) => s.id));
    if ("error" in r) continue;
    for (const s of part) gone.set(s.id, null);
    for (const s of r.sketch.shapes) gone.set(s.id, s);
  }
  return { shapes: shapes.flatMap((s) => { const g = gone.get(s.id); return g === undefined ? [s] : g ? [g] : []; }), branches };
}

export type DxfOptions = { unit?: DxfUnit; /** File layers left out. */ without?: string[]; /** Keep lines and arcs apart. */ loose?: boolean; /** Put the lower left corner at 0,0 (default: only when it is far away). */ toOrigin?: boolean };
export type DxfPlan = {
  shapes: SkShape[];
  unit: DxfUnit; /** The file does not say its units. */ assumed: boolean;
  /** Width and height (mm) of what is brought in, and where its lower left corner is in the file. */
  size: SkPt; corner: SkPt; moved: boolean;
  /** Every layer with something to bring in, by its name in the file. */
  layers: { name: string; count: number }[];
  closed: number; open: number;
  /** Plain sentences: what was left out, and what to know. */
  notes: string[];
};
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w.startsWith("spline") ? w.replace("spline", "splines") : w.endsWith("h") ? `${w}es` : `${w}s`}`;

/** The drawing as board shapes, with a report; or why there is nothing to bring in. */
export function dxfPlan(doc: DxfDoc, opts: DxfOptions = {}): DxfPlan | { error: string; layers?: DxfPlan["layers"] } {
  let ids = 0;
  const newId = () => `dxf${++ids}`;
  const unit = opts.unit ?? doc.unit ?? "mm", k = UNIT_MM[unit], n: Counts = { pieces: 0, close: 0, off: 0, paper: 0, tilted: 0, skipped: new Map() }, all: Piece[] = [];
  collect(doc, doc.entities, [k, 0, 0, k, 0, 0], null, 0, all, n);
  if (n.tooMany) return { error: `This drawing has more than ${MAX_PIECES} pieces: too much for the drawing board. Save only the part you need as its own DXF.` };
  const good = all.filter((p) => (p.kind === "circle" ? [...p.c, p.r] : p.pts.flat()).every(Number.isFinite));
  const names = new Map<string, { name: string; count: number }>();
  for (const p of good) { const l = names.get(p.layer.toUpperCase()); if (l) l.count++; else names.set(p.layer.toUpperCase(), { name: p.layer, count: 1 }); }
  const layers = [...names.values()].sort((a, b) => a.name.localeCompare(b.name)), without = new Set((opts.without ?? []).map((x) => x.toUpperCase()));
  const left = [...n.skipped].map(([what, c]) => plural(c, what));
  if (!good.length) return { error: left.length ? `Nothing in this file can be drawn here: it holds only ${left.join(", ")}.` : n.off ? "Everything in this file is on layers that are switched off. Turn them on in your CAD program and save it again." : n.paper ? "This file only has things on a paper layout, not in the drawing itself (model space)." : "This DXF is empty: there is nothing in it to draw." };
  const pieces = good.filter((p) => !without.has(p.layer.toUpperCase()));
  if (!pieces.length) return { error: "Every layer is left out: tick at least one.", layers };

  // Its box (an arc counts by its ends and its furthest points).
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of pieces) {
    if (p.kind === "circle") { add(p.c[0] - p.r, p.c[1] - p.r); add(p.c[0] + p.r, p.c[1] + p.r); continue; }
    p.pts.forEach((q, i) => {
      add(q[0], q[1]);
      const g = p.bulges[i] && (p.closed || i < p.pts.length - 1) ? bulgeArc(q, p.pts[(i + 1) % p.pts.length], p.bulges[i]) : null;
      if (!g) return;
      const lo = Math.min(g.a0, g.a0 + g.sweep), hi = Math.max(g.a0, g.a0 + g.sweep);
      for (let a = Math.ceil(lo / (Math.PI / 2)) * (Math.PI / 2); a <= hi; a += Math.PI / 2) add(g.c[0] + g.r * Math.cos(a), g.c[1] + g.r * Math.sin(a));
    });
  }
  const size: SkPt = [x1 - x0, y1 - y0];
  if (Math.max(...size) > FAR) return { error: `At ${UNIT_NAME[unit]} this drawing is ${Math.round(Math.max(...size) / 1000)} m across, too big for the board (100 m). Choose a smaller unit.`, layers };
  const beyond = Math.max(Math.abs(x0), Math.abs(y0), Math.abs(x1), Math.abs(y1)) > FAR;
  const moved = beyond || (opts.toOrigin ?? Math.max(Math.abs(x0), Math.abs(y0)) > 1000 + Math.max(...size)), d: SkPt = moved ? [x0, y0] : [0, 0];

  // Shapes, without the same piece drawn twice (common in files for cutting, and it would stop outlines closing).
  const made = new Map<string, SkShape[]>(), seen = new Set<string>();
  let twice = 0, broken = 0, long = 0;
  for (const p of pieces) {
    const layer = layerNameFor(p.layer), list = made.get(layer) ?? [];
    made.set(layer, list);
    for (const s of shapesOf(p, layer, newId, d)) {
      const ks = s.pts.map((q) => `${q[0].toFixed(4)},${q[1].toFixed(4)}`), back = s.kind === "line" || s.kind === "arc" ? ks.slice().reverse().join(" ") : "", there = ks.join(" ");
      const key = `${layer}|${s.kind}|${back && back < there ? back : there}|${s.bulges?.map((b) => b.toFixed(6)).join(" ") ?? ""}`;
      if (seen.has(key)) { twice++; continue; }
      seen.add(key);
      if (s.pts.length > MAX_POINTS) { long++; continue; }
      if (shapeProblem(s)) { broken++; continue; }
      list.push(s);
    }
  }
  let branches = 0;
  const shapes = [...made.values()].flatMap((l) => {
    if (opts.loose) return l;
    const r = joinUp(l); branches += r.branches; return r.shapes;
  });
  if (!shapes.length) return { error: "Nothing in this file is big enough to draw. Are its units right?", layers };
  const notes: string[] = [];
  if (left.length) notes.push(`Left out: ${left.join(", ")}.`);
  if (n.off) notes.push(`${plural(n.off, "piece")} switched off in the file left out.`);
  if (n.paper) notes.push(`${plural(n.paper, "piece")} on a paper layout left out.`);
  if (n.tilted) notes.push(`${plural(n.tilted, "piece")} not flat on the plan left out.`);
  if (long) notes.push(`${plural(long, "curve")} of more than ${MAX_POINTS} points left out.`);
  if (broken) notes.push(`${plural(broken, "piece")} with no size left out.`);
  if (twice) notes.push(`${plural(twice, "piece")} drawn twice: one kept.`);
  if (n.close) notes.push(`${plural(n.close, "curve")} (ellipses, splines) drawn within ${DXF_TOL} mm of the true shape.`);
  if (branches) notes.push(`In ${plural(branches, "place")} three or more lines meet, so those lines were not joined. Pick the ones that belong together and join them with J.`);
  const closed = shapes.filter((s) => s.kind === "circle" || s.kind === "rect" || (s.kind === "poly" && !s.open)).length;
  return { shapes, unit, assumed: doc.unit === null, size, corner: [x0, y0], moved, layers, closed, open: shapes.length - closed, notes };
}

/** The drawing with the file's shapes added, `h` mm high, on layers named as in the file. */
export function addDxf(sk: Sketch, plan: DxfPlan, h: number, newId: () => string): { sketch: Sketch; made: string[] } | { error: string } {
  const total = sk.shapes.length + plan.shapes.length;
  if (total > MAX_SHAPES) return { error: `That would make ${total} shapes; a drawing holds ${MAX_SHAPES}. Leave out some layers, or save only the part you need as its own DXF.` };
  let next: Sketch = sk;
  const names = new Map<string, string>();
  for (const l of new Set(plan.shapes.map((s) => s.layer).filter((l): l is string => !!l))) {
    const r = addLayer(next, l);
    if ("error" in r) return r;
    next = r.sketch; names.set(l, r.name);
  }
  const made = plan.shapes.map((s): SkShape => { const { layer, ...rest } = s, on = layer ? names.get(layer)! : DEFAULT_LAYER; return { ...rest, id: newId(), h, ...(on === DEFAULT_LAYER ? {} : { layer: on }) }; });
  return { sketch: { ...next, shapes: [...next.shapes, ...made] }, made: made.map((s) => s.id) };
}
