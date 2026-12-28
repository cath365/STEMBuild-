// The drawing board's plan as a 2D manufacturing file: DXF (laser cutters, CNC routers, other CAD) and
// SVG, at 1:1 in millimetres. The geometry is exact, not faceted:
// - circles stay circles and arcs stay arcs, and rounded corners (FILLET) become true arcs (DXF
//   polyline bulges);
// - holes are exactly as drawn: FDM hole compensation is a print setting and is not applied here;
// - each piece goes on a layer by what it is: OUTLINE (solid shapes), HOLES (holes, and a placed
//   part's mounting holes), LINES (flat drawing lines) and, only when asked, GUIDES (a placed part's
//   outline, port and keep-out zones: reference only, so a laser cutter does not cut them) and DIMS
//   (dimensions: in the SVG drawing always, in the DXF only when asked, so a cutter never cuts them).
// Drawing layers (lib/workshop/layers): a hidden layer is not exported (the file is what the plan shows);
// shapes on a layer other than Default go on DXF layers named after it, e.g. LID_OUTLINE and LID_HOLES,
// so both the layer and what each piece is survive in the file.
// DXF is written as R12 (AC1009), the version every DXF reader opens, with $INSUNITS = 4 (mm).

import { dimGeom, liveDims } from "./dims";
import { visibleSketch } from "./layers";
import { hatchLines, shownHatches } from "./hatch";
import { arcGeom, bulgeArc, corners, DEFAULT_LAYER, dist, isFlat, layerOf, resolveSketch, shapeLines, shapeProblem, wallPolys, type Sketch, type SkPt, type SkShape } from "./sketch";

/** What a piece is (its colour, and its DXF layer on the Default drawing layer). */
export type PlanLayer = "OUTLINE" | "HOLES" | "LINES" | "GUIDES" | "DIMS" | "HATCH";
/** The DXF layer for a piece: its role, after its drawing layer's name unless that is Default. */
export const dxfLayer = (drawing: string, role: PlanLayer) => (drawing === DEFAULT_LAYER ? role : `${drawing.toUpperCase()}_${role}`);
/** The role a DXF layer name ends with. */
export const roleOf = (layer: string): PlanLayer => (layer.match(/(OUTLINE|HOLES|LINES|GUIDES|DIMS|HATCH)$/)?.[1] ?? "LINES") as PlanLayer;
/** One polyline vertex; `bulge` is the arc to the next vertex: tan(sweep / 4), positive = anticlockwise, 0 = straight. */
export type PlanVertex = { p: SkPt; bulge: number };
/** `layer`: the DXF layer name (see dxfLayer). */
export type PlanEntity =
  | { type: "line"; layer: string; a: SkPt; b: SkPt }
  | { type: "circle"; layer: string; c: SkPt; r: number }
  /** Anticlockwise from `start` to `end` (degrees), as DXF arcs are. */
  | { type: "arc"; layer: string; c: SkPt; r: number; start: number; end: number }
  | { type: "poly"; layer: string; v: PlanVertex[]; closed: boolean }
  /** Centred on `at` (its baseline's middle), `h` mm high, turned `angle` degrees. */
  | { type: "text"; layer: string; at: SkPt; h: number; text: string; angle: number };

/** Colours (AutoCAD colour index): white, red, green, grey. */
export const LAYER_COLOUR: Record<PlanLayer, number> = { OUTLINE: 7, HOLES: 1, LINES: 3, GUIDES: 8, DIMS: 5, HATCH: 9 };
const SVG_COLOUR: Record<PlanLayer, string> = { OUTLINE: "#000000", HOLES: "#ff0000", LINES: "#008000", GUIDES: "#999999", DIMS: "#0050c8", HATCH: "#8a8a8a" };
/** Dimension text height and arrow length (mm). */
const DIM_TEXT = 2.5, ARROW = 2;

const deg = (rad: number) => ((((rad * 180) / Math.PI) % 360) + 360) % 360;
const same = (a: SkPt, b: SkPt) => dist(a, b) < 1e-9;

export { bulgeArc };

/** A path with rounded corners and curved edges as polyline vertices with bulges (the arcs exact). */
export function bulgePath(pts: SkPt[], radii: number[] | undefined, closed: boolean, bulges?: number[]): PlanVertex[] {
  const by = new Map((corners(pts, radii, closed) ?? []).map((c) => [c.at, c]));
  const out: PlanVertex[] = [];
  const push = (v: PlanVertex) => {
    // Two arcs that use a whole edge meet in one point: the zero-length edge between them goes.
    if (out.length && same(out[out.length - 1].p, v.p)) out[out.length - 1] = v;
    else out.push(v);
  };
  pts.forEach((p, i) => {
    const c = by.get(i);
    if (!c) push({ p, bulge: (closed || i < pts.length - 1 ? bulges?.[i] : 0) ?? 0 });
    else { push({ p: c.t1, bulge: Math.tan(c.sweep / 4) }); push({ p: c.t2, bulge: 0 }); }
  });
  if (closed && out.length > 1 && same(out[0].p, out[out.length - 1].p)) out.pop();
  return out;
}

const straight = (pts: SkPt[]): PlanVertex[] => pts.map((p) => ({ p, bulge: 0 }));

/** The exact pieces of one shape (none when it cannot be drawn yet). */
export function shapeEntities(s: SkShape, layer: string): PlanEntity[] {
  if (shapeProblem(s)) return [];
  switch (s.kind) {
    case "line": return [{ type: "line", layer, a: s.pts[0], b: s.pts[1] }];
    // Text: its strokes, as lines a laser or CNC can engrave in one pass.
    case "text": return shapeLines(s).map((l) => ({ type: "poly", layer, v: straight(l.pts), closed: false }));
    case "circle": return [{ type: "circle", layer, c: s.pts[0], r: dist(s.pts[0], s.pts[1]) }];
    case "arc": {
      const g = arcGeom(s.pts[0], s.pts[1], s.pts[2]);
      if (!g) return [];
      const a1 = g.a0 + g.sweep;
      return [{ type: "arc", layer, c: g.c, r: g.r, start: deg(g.sweep > 0 ? g.a0 : a1), end: deg(g.sweep > 0 ? a1 : g.a0) }];
    }
    case "rect": {
      const [[x1, y1], [x2, y2]] = s.pts;
      return [{ type: "poly", layer, v: straight([[x1, y1], [x2, y1], [x2, y2], [x1, y2]]), closed: true }];
    }
    case "wall": return wallPolys(s.pts, s.thick ?? 4, !!s.closed).map((p) => ({ type: "poly", layer, v: straight(p), closed: true }));
    case "poly": return [{ type: "poly", layer, v: bulgePath(s.pts, s.radii, !s.open, s.bulges), closed: !s.open }];
  }
}

/** An arrowhead at `tip`, pointing along `dir` (two short lines). */
function arrow(tip: SkPt, dir: SkPt, layer: string): PlanEntity[] {
  const L = Math.hypot(dir[0], dir[1]) || 1, u: SkPt = [dir[0] / L, dir[1] / L];
  const side = (s: number): SkPt => [tip[0] - ARROW * u[0] + s * 0.35 * ARROW * -u[1], tip[1] - ARROW * u[1] + s * 0.35 * ARROW * u[0]];
  return [{ type: "line", layer, a: tip, b: side(1) }, { type: "line", layer, a: tip, b: side(-1) }];
}
/** The dimensions as plain lines, arrows and text (every reader draws them the same). */
export function dimEntities(sk: Sketch): PlanEntity[] {
  const out: PlanEntity[] = [];
  for (const d of liveDims(sk)) {
    const g = dimGeom(sk, d)!, layer = dxfLayer(layerOf(sk.shapes.find((s) => s.id === d.shape)!), "DIMS");
    if (g.kind === "length") {
      // Extension lines from just off the edge to just past the dimension line.
      const ext = (from: SkPt, to: SkPt) => {
        const L = dist(from, to);
        if (L < 1e-6) return;
        const u: SkPt = [(to[0] - from[0]) / L, (to[1] - from[1]) / L], gap = Math.min(1, L / 4);
        out.push({ type: "line", layer, a: [from[0] + u[0] * gap, from[1] + u[1] * gap], b: [to[0] + u[0] * 1.5, to[1] + u[1] * 1.5] });
      };
      ext(g.a, g.p1); ext(g.b, g.p2);
      out.push({ type: "line", layer, a: g.p1, b: g.p2 });
      if (g.value > 2 * ARROW) out.push(...arrow(g.p1, [g.p1[0] - g.p2[0], g.p1[1] - g.p2[1]], layer), ...arrow(g.p2, [g.p2[0] - g.p1[0], g.p2[1] - g.p1[1]], layer));
    } else {
      out.push({ type: "line", layer, a: g.from, b: g.to }, ...arrow(g.to, [g.to[0] - g.c[0], g.to[1] - g.c[1]], layer));
      if (d.kind === "diameter") out.push(...arrow(g.from, [g.from[0] - g.c[0], g.from[1] - g.c[1]], layer));
    }
    out.push({ type: "text", layer, at: g.textAt, h: DIM_TEXT, text: g.text, angle: g.angle });
  }
  return out;
}

/** Everything on the plan, layered. Guides and dimensions are left out unless asked for. */
export function planEntities(sk0: Sketch, opts: { guides?: boolean; dims?: boolean; hatch?: boolean } = {}): PlanEntity[] {
  // Holes are worked out with every shape (a hidden plate still makes its holes holes); only what is shown is written.
  const res = resolveSketch(sk0), sk = visibleSketch(sk0), out: PlanEntity[] = [];
  for (const s of sk.shapes) {
    let layer: PlanLayer;
    if (s.comp?.role === "hole") layer = "HOLES";
    else if (s.guide) { if (!opts.guides) continue; layer = "GUIDES"; }
    else if (isFlat(s)) layer = "LINES";
    else layer = (res.get(s.id)?.op ?? (s.op === "cut" ? "cut" : "add")) === "cut" ? "HOLES" : "OUTLINE";
    out.push(...shapeEntities(s, dxfLayer(layerOf(s), layer)));
  }
  if (opts.dims) out.push(...dimEntities(sk));
  // Hatch lines, on each shape's own HATCH layer (a solid fill has no lines to write).
  if (opts.hatch) for (const h of shownHatches(sk0)) {
    const layer = dxfLayer(layerOf(sk.shapes.find((s) => s.id === h.shape)!), "HATCH");
    for (const [a, b] of hatchLines(sk0, h) ?? []) out.push({ type: "line", layer, a, b });
  }
  return out;
}

/** The smallest box round the pieces (arcs and bulges included), or null when there are none. */
export function planBounds(es: PlanEntity[]): { min: SkPt; max: SkPt } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: SkPt) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
  /** An arc: its ends, and each of 0°, 90°, 180°, 270° it passes. */
  const arc = (c: SkPt, r: number, a0: number, sweep: number) => {
    add([c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)]);
    add([c[0] + r * Math.cos(a0 + sweep), c[1] + r * Math.sin(a0 + sweep)]);
    const lo = Math.min(a0, a0 + sweep), hi = Math.max(a0, a0 + sweep);
    for (let k = Math.ceil(lo / (Math.PI / 2)); k * (Math.PI / 2) <= hi; k++) add([c[0] + r * Math.cos(k * (Math.PI / 2)), c[1] + r * Math.sin(k * (Math.PI / 2))]);
  };
  for (const e of es) {
    if (e.type === "line") { add(e.a); add(e.b); }
    else if (e.type === "text") { const w = e.text.length * e.h * 0.35; add([e.at[0] - w, e.at[1] - w]); add([e.at[0] + w, e.at[1] + w]); }
    else if (e.type === "circle") { add([e.c[0] - e.r, e.c[1] - e.r]); add([e.c[0] + e.r, e.c[1] + e.r]); }
    else if (e.type === "arc") { const a0 = (e.start * Math.PI) / 180; arc(e.c, e.r, a0, ((((e.end - e.start) % 360) + 360) % 360 || 360) * (Math.PI / 180)); }
    else e.v.forEach((v, i) => {
      add(v.p);
      const n = e.v[(i + 1) % e.v.length];
      if (!v.bulge || (!e.closed && i === e.v.length - 1)) return;
      const g = bulgeArc(v.p, n.p, v.bulge);
      if (g) arc(g.c, g.r, g.a0, g.sweep);
    });
  }
  return x0 <= x1 ? { min: [x0, y0], max: [x1, y1] } : null;
}

const num = (n: number) => { const s = (Math.round(n * 1e6) / 1e6).toString(); return s === "-0" ? "0" : s; };

/** The plan as an R12 DXF document, in millimetres. */
export function planDxf(sk: Sketch, opts: { guides?: boolean; dims?: boolean; hatch?: boolean } = {}): string {
  const es = planEntities(sk, opts), b = planBounds(es) ?? { min: [0, 0] as SkPt, max: [0, 0] as SkPt };
  // The three main layers always; any other layer an entity is on.
  const layers = [...new Set<string>(["OUTLINE", "HOLES", "LINES", ...es.map((e) => e.layer)])];
  const out: (string | number)[] = [];
  const g = (code: number, value: string | number) => out.push(code, typeof value === "number" ? num(value) : value);
  const pt = (p: SkPt, base = 10) => { g(base, p[0]); g(base + 10, p[1]); g(base + 20, 0); };
  g(0, "SECTION"); g(2, "HEADER");
  g(9, "$ACADVER"); g(1, "AC1009");
  g(9, "$INSUNITS"); g(70, 4);
  g(9, "$MEASUREMENT"); g(70, 1);
  g(9, "$EXTMIN"); pt(b.min);
  g(9, "$EXTMAX"); pt(b.max);
  g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "TABLES");
  g(0, "TABLE"); g(2, "LTYPE"); g(70, 1);
  g(0, "LTYPE"); g(2, "CONTINUOUS"); g(70, 0); g(3, "Solid line"); g(72, 65); g(73, 0); g(40, 0);
  g(0, "ENDTAB");
  g(0, "TABLE"); g(2, "LAYER"); g(70, layers.length);
  for (const l of layers) { g(0, "LAYER"); g(2, l); g(70, 0); g(62, LAYER_COLOUR[roleOf(l)]); g(6, "CONTINUOUS"); }
  g(0, "ENDTAB");
  g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "ENTITIES");
  for (const e of es) {
    if (e.type === "line") { g(0, "LINE"); g(8, e.layer); pt(e.a); pt(e.b, 11); }
    else if (e.type === "circle") { g(0, "CIRCLE"); g(8, e.layer); pt(e.c); g(40, e.r); }
    else if (e.type === "arc") { g(0, "ARC"); g(8, e.layer); pt(e.c); g(40, e.r); g(50, e.start); g(51, e.end); }
    // %%c is the DXF code for the diameter sign.
    else if (e.type === "text") { g(0, "TEXT"); g(8, e.layer); pt(e.at); g(40, e.h); g(1, e.text.replace(/Ø/g, "%%c")); if (e.angle) g(50, e.angle); g(72, 1); pt(e.at, 11); }
    else {
      g(0, "POLYLINE"); g(8, e.layer); g(66, 1); pt([0, 0]); g(70, e.closed ? 1 : 0);
      for (const v of e.v) { g(0, "VERTEX"); g(8, e.layer); pt(v.p); if (v.bulge) g(42, v.bulge); }
      g(0, "SEQEND"); g(8, e.layer);
    }
  }
  g(0, "ENDSEC");
  g(0, "EOF");
  let text = "";
  for (let i = 0; i < out.length; i += 2) text += `${String(out[i]).padStart(3)}\r\n${out[i + 1]}\r\n`;
  return text;
}

/** The plan as an SVG at 1:1 (its width and height in mm), Y up as on the board, with its dimensions unless `dims: false`. */
export function planSvg(sk: Sketch, opts: { guides?: boolean; dims?: boolean; hatch?: boolean; title?: string } = {}): string {
  const es = planEntities(sk, { ...opts, dims: opts.dims !== false }), b = planBounds(es) ?? { min: [0, 0] as SkPt, max: [10, 10] as SkPt };
  const m = 2, x0 = b.min[0] - m, y1 = b.max[1] + m, w = b.max[0] - b.min[0] + 2 * m, h = b.max[1] - b.min[1] + 2 * m;
  const X = (x: number) => num(x - x0), Y = (y: number) => num(y1 - y);   // flip: SVG's Y runs down
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const body = [...new Set(es.map((e) => e.layer))].map((l) => {
    const mine = es.filter((e) => e.layer === l);
    if (!mine.length) return "";
    const parts = mine.map((e) => {
      if (e.type === "line") return `<line x1="${X(e.a[0])}" y1="${Y(e.a[1])}" x2="${X(e.b[0])}" y2="${Y(e.b[1])}"/>`;
      if (e.type === "text") return `<text x="${X(e.at[0])}" y="${Y(e.at[1])}" font-size="${num(e.h)}" text-anchor="middle" fill="${SVG_COLOUR[roleOf(l)]}" stroke="none" font-family="Arial, sans-serif"${e.angle ? ` transform="rotate(${num(-e.angle)} ${X(e.at[0])} ${Y(e.at[1])})"` : ""}>${esc(e.text)}</text>`;
      if (e.type === "circle") return `<circle cx="${X(e.c[0])}" cy="${Y(e.c[1])}" r="${num(e.r)}"/>`;
      if (e.type === "arc") {
        const a = (e.start * Math.PI) / 180, z = (e.end * Math.PI) / 180, sweep = ((e.end - e.start) % 360 + 360) % 360;
        // The Y flip keeps an anticlockwise arc anticlockwise on screen, which is SVG's sweep-flag 0.
        return `<path d="M${X(e.c[0] + e.r * Math.cos(a))} ${Y(e.c[1] + e.r * Math.sin(a))}A${num(e.r)} ${num(e.r)} 0 ${sweep > 180 ? 1 : 0} 0 ${X(e.c[0] + e.r * Math.cos(z))} ${Y(e.c[1] + e.r * Math.sin(z))}"/>`;
      }
      let d = `M${X(e.v[0].p[0])} ${Y(e.v[0].p[1])}`;
      const n = e.closed ? e.v.length : e.v.length - 1;
      for (let i = 0; i < n; i++) {
        const v = e.v[i], to = e.v[(i + 1) % e.v.length].p, arc = bulgeArc(v.p, to, v.bulge);
        d += arc ? `A${num(arc.r)} ${num(arc.r)} 0 ${Math.abs(arc.sweep) > Math.PI ? 1 : 0} ${arc.sweep > 0 ? 0 : 1} ${X(to[0])} ${Y(to[1])}` : `L${X(to[0])} ${Y(to[1])}`;
      }
      return `<path d="${d}${e.closed ? "Z" : ""}"/>`;
    });
    return `<g id="${l}" stroke="${SVG_COLOUR[roleOf(l)]}">${parts.join("")}</g>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${num(w)}mm" height="${num(h)}mm" viewBox="0 0 ${num(w)} ${num(h)}">${opts.title ? `<title>${esc(opts.title)}</title>` : ""}<g fill="none" stroke-width="0.1">${body}</g></svg>\n`;
}
