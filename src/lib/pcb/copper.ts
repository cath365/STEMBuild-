// Copper on the board: shapes, connectivity (which pads are really joined by copper), the
// ratsnest of still-unrouted connections, and copper-pour zones. A zone's fill is described once
// as artwork primitives (region, clearances, thermal spokes) and the same artwork drives the canvas,
// the Gerber writer and a 0.1 mm raster used to find connections and isolated islands.

import { allPads, dist, flatten, pointInPolygon, segSegDist, type CuLayer, type PcbDoc, type PlacedPad, type Pt, type Zone } from "./model";

// ───────────────────────── primitive shapes ─────────────────────────
export type Shape = { kind: "cap"; a: Pt; b: Pt; r: number } | { kind: "rect"; x0: number; y0: number; x1: number; y1: number };

export function padShape(p: { x: number; y: number; w: number; h: number; shape: string }, grow = 0): Shape {
  const w = p.w + 2 * grow, h = p.h + 2 * grow;
  if (p.shape === "rect" || p.shape === "roundrect") return { kind: "rect", x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 };
  if (p.shape === "circle" || Math.abs(w - h) < 1e-9) return { kind: "cap", a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y }, r: Math.min(w, h) / 2 };
  const r = Math.min(w, h) / 2, d = (Math.max(w, h) - Math.min(w, h)) / 2;
  return w > h ? { kind: "cap", a: { x: p.x - d, y: p.y }, b: { x: p.x + d, y: p.y }, r } : { kind: "cap", a: { x: p.x, y: p.y - d }, b: { x: p.x, y: p.y + d }, r };
}
function segRectDist(a: Pt, b: Pt, r: Extract<Shape, { kind: "rect" }>) {
  const inside = (p: Pt) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
  if (inside(a) || inside(b)) return 0;
  const c = [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }];
  let m = Infinity;
  for (let i = 0; i < 4; i++) m = Math.min(m, segSegDist(a, b, c[i], c[(i + 1) % 4]));
  return m;
}
/** Edge-to-edge gap between two shapes (≤ 0 means they touch or overlap). */
export function gap(s: Shape, t: Shape): number {
  if (s.kind === "cap" && t.kind === "cap") return segSegDist(s.a, s.b, t.a, t.b) - s.r - t.r;
  if (s.kind === "cap" && t.kind === "rect") return segRectDist(s.a, s.b, t) - s.r;
  if (s.kind === "rect" && t.kind === "cap") return segRectDist(t.a, t.b, s) - t.r;
  const r1 = s as Extract<Shape, { kind: "rect" }>, r2 = t as Extract<Shape, { kind: "rect" }>;
  const dx = Math.max(0, r1.x0 - r2.x1, r2.x0 - r1.x1), dy = Math.max(0, r1.y0 - r2.y1, r2.y0 - r1.y1);
  return dx || dy ? Math.hypot(dx, dy) : -Math.min(r1.x1 - r2.x0, r2.x1 - r1.x0, r1.y1 - r2.y0, r2.y1 - r1.y0);
}
export function shapeBox(s: Shape) {
  return s.kind === "rect" ? { x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1 } : { x0: Math.min(s.a.x, s.b.x) - s.r, y0: Math.min(s.a.y, s.b.y) - s.r, x1: Math.max(s.a.x, s.b.x) + s.r, y1: Math.max(s.a.y, s.b.y) + s.r };
}

// ───────────────────────── copper items ─────────────────────────
export type CuItem = { id: string; kind: "pad" | "track" | "via" | "hole"; layers: CuLayer[]; shape: Shape; net: string | null; label: string; pad?: PlacedPad; drill?: number };

export function copperItems(doc: PcbDoc): CuItem[] {
  const items: CuItem[] = [];
  for (const p of allPads(doc)) items.push({ id: `pad:${p.key}:${p.x.toFixed(3)},${p.y.toFixed(3)}`, kind: "pad", layers: p.layers, shape: padShape(p), net: p.net, label: `${p.ref} pad ${p.num}`, pad: p, drill: p.drill });
  for (const t of doc.tracks) for (let i = 0; i < t.pts.length - 1; i++) items.push({ id: `trk:${t.id}:${i}`, kind: "track", layers: [t.layer], shape: { kind: "cap", a: t.pts[i], b: t.pts[i + 1], r: t.width / 2 }, net: null, label: `track on ${t.layer}` });
  for (const v of doc.vias) items.push({ id: `via:${v.id}`, kind: "via", layers: ["F.Cu", "B.Cu"], shape: { kind: "cap", a: v, b: v, r: v.d / 2 }, net: null, label: "via", drill: v.drill });
  for (const h of doc.holes) if (h.plated && h.pad) items.push({ id: `hole:${h.id}`, kind: "hole", layers: ["F.Cu", "B.Cu"], shape: { kind: "cap", a: h, b: h, r: h.pad / 2 }, net: null, label: "plated mounting hole", drill: h.drill });
  return items;
}

class UF {
  p: number[];
  constructor(n: number) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(a: number): number { while (this.p[a] !== a) { this.p[a] = this.p[this.p[a]]; a = this.p[a]; } return a; }
  union(a: number, b: number) { this.p[this.find(a)] = this.find(b); }
}

/** Spatial bucket grid so touching tests stay fast on large boards. */
function neighbours(items: CuItem[], grow: number, fn: (i: number, j: number) => void) {
  const cell = 5;
  const grid = new Map<string, number[]>();
  items.forEach((it, i) => {
    const b = shapeBox(it.shape);
    for (let gx = Math.floor((b.x0 - grow) / cell); gx <= Math.floor((b.x1 + grow) / cell); gx++)
      for (let gy = Math.floor((b.y0 - grow) / cell); gy <= Math.floor((b.y1 + grow) / cell); gy++) {
        const k = `${gx},${gy}`;
        const list = grid.get(k) ?? [];
        for (const j of list) fn(j, i);
        list.push(i);
        grid.set(k, list);
      }
  });
}

export type Connectivity = {
  items: CuItem[];
  /** Copper-connected cluster id for each item. */
  cluster: number[];
  /** Net each item carries (pads give their net to the copper they touch). */
  itemNet: (string | null)[];
  /** Pairs of different nets joined by copper. */
  shorts: { a: string; b: string; at: Pt; i: number; j: number }[];
  zones: ZoneFill[];
};

export function connectivity(doc: PcbDoc, withZones = true): Connectivity {
  const items = copperItems(doc);
  const uf = new UF(items.length);
  const pairsSeen = new Set<string>();
  neighbours(items, 0, (i, j) => {
    const k = i < j ? `${i}|${j}` : `${j}|${i}`;
    if (pairsSeen.has(k)) return;
    pairsSeen.add(k);
    const a = items[i], b = items[j];
    if (!a.layers.some((l) => b.layers.includes(l))) return;
    if (gap(a.shape, b.shape) <= 1e-6) uf.union(i, j);
  });
  const zones = withZones ? doc.zones.map((z) => fillZone(doc, z, items)) : [];
  // Zone copper joins every same-net item it reaches.
  for (const zf of zones) for (const comp of zf.components) for (let k = 1; k < comp.items.length; k++) uf.union(comp.items[0], comp.items[k]);

  const cluster = items.map((_, i) => uf.find(i));
  const clusterNets = new Map<number, Set<string>>();
  items.forEach((it, i) => { if (it.net) { const s = clusterNets.get(cluster[i]) ?? new Set(); s.add(it.net); clusterNets.set(cluster[i], s); } });
  const itemNet = items.map((it, i) => it.net ?? ([...(clusterNets.get(cluster[i]) ?? [])][0] ?? null));
  const shorts: Connectivity["shorts"] = [];
  const reported = new Set<string>();
  for (const s of pairsSeen) {
    const [i, j] = s.split("|").map(Number);
    const a = items[i], b = items[j];
    if (!a.layers.some((l) => b.layers.includes(l)) || gap(a.shape, b.shape) > 1e-6) continue;
    const na = a.net ?? itemNet[i], nb = b.net ?? itemNet[j];
    if (na && nb && na !== nb) {
      const key = [na, nb].sort().join("|");
      if (reported.has(key)) continue;
      reported.add(key);
      const at = centre(a.shape);
      shorts.push({ a: na, b: nb, at, i, j });
    }
  }
  return { items, cluster, itemNet, shorts, zones };
}
const centre = (s: Shape): Pt => (s.kind === "rect" ? { x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2 } : { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 });

/** Unrouted connections: for each net, the shortest links that would join its copper clusters (Prim's MST). */
export function ratsnest(doc: PcbDoc, conn = connectivity(doc)): { net: string; a: Pt; b: Pt }[] {
  const byNet = new Map<string, { p: Pt; c: number }[]>();
  conn.items.forEach((it, i) => { if (it.kind === "pad" && it.pad?.net) { const l = byNet.get(it.pad.net) ?? []; l.push({ p: { x: it.pad.x, y: it.pad.y }, c: conn.cluster[i] }); byNet.set(it.pad.net, l); } });
  const out: { net: string; a: Pt; b: Pt }[] = [];
  for (const [net, pads] of byNet) {
    const clusters = [...new Set(pads.map((p) => p.c))];
    if (clusters.length < 2) continue;
    const joined = new Set([clusters[0]]);
    while (joined.size < clusters.length) {
      let best: { a: Pt; b: Pt; d: number; c: number } | null = null;
      for (const p of pads) if (joined.has(p.c)) for (const q of pads) if (!joined.has(q.c)) { const d = dist(p.p, q.p); if (!best || d < best.d) best = { a: p.p, b: q.p, d, c: q.c }; }
      if (!best) break;
      joined.add(best.c);
      out.push({ net, a: best.a, b: best.b });
    }
  }
  return out;
}

// ───────────────────────── zones ─────────────────────────
export type Prim =
  | { t: "circle"; c: Pt; d: number }
  | { t: "rect"; c: Pt; w: number; h: number }
  | { t: "obround"; c: Pt; w: number; h: number }
  | { t: "stroke"; pts: Pt[]; w: number; closed?: boolean }
  | { t: "poly"; pts: Pt[] };
export type ZoneArt = { region: Pt[]; clear: Prim[]; spokes: Prim[] };

function padPrim(p: { x: number; y: number; w: number; h: number; shape: string }, grow: number): Prim {
  const w = p.w + 2 * grow, h = p.h + 2 * grow, c = { x: p.x, y: p.y };
  if (p.shape === "rect" || p.shape === "roundrect") return { t: "rect", c, w, h };
  if (p.shape === "circle" || Math.abs(w - h) < 1e-9) return { t: "circle", c, d: Math.min(w, h) };
  return { t: "obround", c, w, h };
}

/** The zone's artwork: its outline, everything cut out of it, and the thermal spokes that bridge back to same-net pads. */
export function zoneArt(doc: PcbDoc, zone: Zone, items = copperItems(doc), conn?: { itemNet: (string | null)[] }): ZoneArt {
  const c = Math.max(zone.clearance, doc.rules.clearance);
  const clear: Prim[] = [], spokes: Prim[] = [];
  const spokeW = Math.max(doc.rules.track, 0.3);
  items.forEach((it, i) => {
    if (!it.layers.includes(zone.layer)) return;
    const net = it.net ?? conn?.itemNet[i] ?? null;
    const same = net === zone.net;
    if (it.kind === "track") {
      if (same) return;
      const s = it.shape as Extract<Shape, { kind: "cap" }>;
      clear.push({ t: "stroke", pts: [s.a, s.b], w: 2 * (s.r + c) });
      return;
    }
    if (it.kind === "pad" && it.pad) {
      if (same && !(zone.thermal && it.pad.drill)) return;
      clear.push(padPrim(it.pad, c));
      if (same) {
        const p = it.pad, ext = Math.max(p.w, p.h) / 2 + c + spokeW;
        spokes.push({ t: "stroke", pts: [{ x: p.x - ext, y: p.y }, { x: p.x + ext, y: p.y }], w: spokeW }, { t: "stroke", pts: [{ x: p.x, y: p.y - ext }, { x: p.x, y: p.y + ext }], w: spokeW });
      }
      return;
    }
    if (same) return;
    const s = it.shape as Extract<Shape, { kind: "cap" }>;
    clear.push({ t: "circle", c: s.a, d: 2 * (s.r + c) });
  });
  for (const h of doc.holes) if (!(h.plated && h.pad)) clear.push({ t: "circle", c: h, d: h.drill + 2 * c });
  const edge = Math.max(doc.rules.edge, c);
  clear.push({ t: "stroke", pts: flatten(doc.board.outline), w: 2 * edge, closed: true });
  for (const cut of doc.board.cutouts) { const p = flatten(cut); clear.push({ t: "poly", pts: p }, { t: "stroke", pts: p, w: 2 * edge, closed: true }); }
  return { region: zone.pts, clear, spokes };
}

export type ZoneFill = {
  zone: Zone;
  art: ZoneArt;
  /** Connected islands of fill; `items` are indices into the copper item list they reach. */
  components: { cells: number; items: number[]; at: Pt }[];
  islands: { at: Pt; areaMm2: number }[];
  filledMm2: number;
};

const RES = 0.1; // mm per raster cell

/** Fill a zone on a 0.1 mm raster to find which copper it really reaches and which islands float. */
export function fillZone(doc: PcbDoc, zone: Zone, items = copperItems(doc)): ZoneFill {
  // Item nets from copper-only connectivity, so tracks leaving a GND pad count as GND.
  const pre = connectivityNoZones(doc, items);
  const art = zoneArt(doc, zone, items, pre);
  const board = flatten(doc.board.outline);
  const xs = zone.pts.map((p) => p.x), ys = zone.pts.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const W = Math.max(1, Math.ceil((Math.max(...xs) - x0) / RES)), H = Math.max(1, Math.ceil((Math.max(...ys) - y0) / RES));
  if (W * H > 6_000_000) return { zone, art, components: [], islands: [], filledMm2: 0 };
  const g = new Uint8Array(W * H);
  // Region ∩ board (even-odd scanline).
  for (let j = 0; j < H; j++) {
    const y = y0 + (j + 0.5) * RES;
    const xsAt = (poly: Pt[]) => { const out: number[] = []; for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) { const a = poly[i], b = poly[k]; if ((a.y > y) !== (b.y > y)) out.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)); } return out.sort((p, q) => p - q); };
    const zx = xsAt(zone.pts);
    for (let s = 0; s + 1 < zx.length; s += 2) for (let i = Math.max(0, Math.ceil((zx[s] - x0) / RES - 0.5)); i < Math.min(W, Math.ceil((zx[s + 1] - x0) / RES - 0.5)); i++) g[j * W + i] = 1;
    const bx = xsAt(board);
    for (let i = 0; i < W; i++) {
      if (!g[j * W + i]) continue;
      const x = x0 + (i + 0.5) * RES;
      let inside = false;
      for (let s = 0; s + 1 < bx.length; s += 2) if (x >= bx[s] && x <= bx[s + 1]) inside = true;
      if (!inside) g[j * W + i] = 0;
    }
  }
  const inZone = new Uint8Array(W * H); inZone.set(g);
  const paintBox = (bx: { x0: number; y0: number; x1: number; y1: number }, test: (q: Pt) => boolean, v: 0 | 1) => {
    for (let j = Math.max(0, Math.floor((bx.y0 - y0) / RES)); j < Math.min(H, Math.ceil((bx.y1 - y0) / RES)); j++)
      for (let i = Math.max(0, Math.floor((bx.x0 - x0) / RES)); i < Math.min(W, Math.ceil((bx.x1 - x0) / RES)); i++) {
        const c = j * W + i;
        if (g[c] === v || (v === 1 && !inZone[c])) continue;
        if (test({ x: x0 + (i + 0.5) * RES, y: y0 + (j + 0.5) * RES })) g[c] = v;
      }
  };
  const paint = (p: Prim, v: 0 | 1) => {
    if (p.t === "stroke") {
      // One small box per segment: a long closed outline stroke would otherwise test every cell.
      const n = p.closed ? p.pts.length : p.pts.length - 1, r = p.w / 2;
      for (let k = 0; k < n; k++) {
        const a = p.pts[k], b = p.pts[(k + 1) % p.pts.length];
        paintBox({ x0: Math.min(a.x, b.x) - r, y0: Math.min(a.y, b.y) - r, x1: Math.max(a.x, b.x) + r, y1: Math.max(a.y, b.y) + r }, (q) => segPointDistSq(q, a, b) <= r * r, v);
      }
      return;
    }
    paintBox(primBox(p), primTest(p), v);
  };
  for (const p of art.clear) paint(p, 0);
  for (const p of art.spokes) paint(p, 1);
  for (const p of art.clear.filter((q) => !isSameNetClear(q, art))) paint(p, 0);

  // Label connected components (4-neighbour flood fill).
  const lab = new Int32Array(W * H);
  const comps: { cells: number; sx: number; sy: number }[] = [];
  const stack: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (!g[s] || lab[s]) continue;
    const id = comps.length + 1;
    let n = 0;
    stack.push(s); lab[s] = id;
    while (stack.length) {
      const c = stack.pop()!; n++;
      const i = c % W, j = (c - i) / W;
      if (i > 0 && g[c - 1] && !lab[c - 1]) { lab[c - 1] = id; stack.push(c - 1); }
      if (i < W - 1 && g[c + 1] && !lab[c + 1]) { lab[c + 1] = id; stack.push(c + 1); }
      if (j > 0 && g[c - W] && !lab[c - W]) { lab[c - W] = id; stack.push(c - W); }
      if (j < H - 1 && g[c + W] && !lab[c + W]) { lab[c + W] = id; stack.push(c + W); }
    }
    comps.push({ cells: n, sx: i0(s, W), sy: Math.floor(s / W) });
  }
  // Which same-net items each component reaches.
  const reach = comps.map(() => new Set<number>());
  items.forEach((it, idx) => {
    if (!it.layers.includes(zone.layer)) return;
    const net = it.net ?? pre.itemNet[idx];
    if (net !== zone.net) return;
    const b = shapeBox(it.shape);
    const test = (q: Pt) => gap(it.shape, { kind: "cap", a: q, b: q, r: 0 }) <= RES;
    for (let j = Math.max(0, Math.floor((b.y0 - RES - y0) / RES)); j < Math.min(H, Math.ceil((b.y1 + RES - y0) / RES)); j++)
      for (let i = Math.max(0, Math.floor((b.x0 - RES - x0) / RES)); i < Math.min(W, Math.ceil((b.x1 + RES - x0) / RES)); i++) {
        const l = lab[j * W + i];
        if (l && !reach[l - 1].has(idx) && test({ x: x0 + (i + 0.5) * RES, y: y0 + (j + 0.5) * RES })) reach[l - 1].add(idx);
      }
  });
  const components = comps.map((c, k) => ({ cells: c.cells, items: [...reach[k]], at: { x: x0 + (c.sx + 0.5) * RES, y: y0 + (c.sy + 0.5) * RES } }));
  const islands = components.filter((c) => !c.items.length && c.cells * RES * RES > 0.25).map((c) => ({ at: c.at, areaMm2: c.cells * RES * RES }));
  return { zone, art, components: components.filter((c) => c.items.length), islands, filledMm2: comps.reduce((s, c) => s + c.cells, 0) * RES * RES };
}
const i0 = (s: number, W: number) => s % W;
function segPointDistSq(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  const ex = p.x - (a.x + t * dx), ey = p.y - (a.y + t * dy);
  return ex * ex + ey * ey;
}
function isSameNetClear(p: Prim, art: ZoneArt) {
  // Clearance rings around thermal pads are the ones spokes cross; they are not re-applied.
  if (p.t === "stroke" || p.t === "poly") return false;
  return art.spokes.some((s) => s.t === "stroke" && Math.abs((s.pts[0].y + s.pts[1].y) / 2 - p.c.y) < 1e-6 && Math.abs((s.pts[0].x + s.pts[1].x) / 2 - p.c.x) < 1e-6);
}
function connectivityNoZones(doc: PcbDoc, items: CuItem[]) {
  const uf = new UF(items.length);
  neighbours(items, 0, (i, j) => { const a = items[i], b = items[j]; if (a.layers.some((l) => b.layers.includes(l)) && gap(a.shape, b.shape) <= 1e-6) uf.union(i, j); });
  const nets = new Map<number, string>();
  items.forEach((it, i) => { if (it.net && !nets.has(uf.find(i))) nets.set(uf.find(i), it.net); });
  return { itemNet: items.map((it, i) => it.net ?? nets.get(uf.find(i)) ?? null) };
}
export function primBox(p: Prim) {
  if (p.t === "circle") return { x0: p.c.x - p.d / 2, y0: p.c.y - p.d / 2, x1: p.c.x + p.d / 2, y1: p.c.y + p.d / 2 };
  if (p.t === "rect" || p.t === "obround") return { x0: p.c.x - p.w / 2, y0: p.c.y - p.h / 2, x1: p.c.x + p.w / 2, y1: p.c.y + p.h / 2 };
  const xs = p.pts.map((q) => q.x), ys = p.pts.map((q) => q.y), g = p.t === "stroke" ? p.w / 2 : 0;
  return { x0: Math.min(...xs) - g, y0: Math.min(...ys) - g, x1: Math.max(...xs) + g, y1: Math.max(...ys) + g };
}
function primTest(p: Prim): (q: Pt) => boolean {
  if (p.t === "circle") return (q) => dist(q, p.c) <= p.d / 2;
  if (p.t === "rect") return (q) => Math.abs(q.x - p.c.x) <= p.w / 2 && Math.abs(q.y - p.c.y) <= p.h / 2;
  if (p.t === "obround") { const s = padShape({ ...p.c, w: p.w, h: p.h, shape: "oval" }); return (q) => gap(s, { kind: "cap", a: q, b: q, r: 0 }) <= 0; }
  if (p.t === "poly") return (q) => pointInPolygon(q, p.pts);
  const segs = p.pts.map((a, i) => [a, p.pts[(i + 1) % p.pts.length]] as const).slice(0, p.closed ? p.pts.length : p.pts.length - 1);
  return (q) => segs.some(([a, b]) => segSegDist(q, q, a, b) <= p.w / 2);
}
