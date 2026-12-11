// PCB Studio document model. One file holds the schematic and the board, like a KiCad project.
// Units: millimetres on the board (origin top-left, +y down, as drawn on screen); schematic
// coordinates are in grid units of 2.54 mm. Everything here is plain data so it can be saved,
// undone, diffed and validated.

import { LIB_BY_ID, type LibPart, type Pad } from "./library";

export type Pt = { x: number; y: number };
export type CuLayer = "F.Cu" | "B.Cu";
export type Side = "top" | "bottom";
/** Outline vertex; r > 0 rounds that corner with a tangent arc of radius r. */
export type Vertex = { x: number; y: number; r?: number };

export type PartPlacement = { x: number; y: number; rot: number; side: Side; locked?: boolean };
export type Part = {
  id: string;
  ref: string;
  libId: string;
  value: string;
  /** Schematic symbol position (grid units) and rotation. */
  sch: { x: number; y: number; rot: number };
  /** Board placement; null until the schematic is synced to the PCB. */
  pcb: PartPlacement | null;
};
export type SchWire = { id: string; a: Pt; b: Pt };
/** Net label. power: a power port (+5V, GND...) that also counts as a supply. nc: a no-connect flag on a pin left open on purpose. */
export type SchLabel = { id: string; x: number; y: number; name: string; power?: boolean; nc?: boolean };
export type Track = { id: string; layer: CuLayer; width: number; pts: Pt[] };
export type Via = { id: string; x: number; y: number; d: number; drill: number };
export type Zone = { id: string; layer: CuLayer; net: string; pts: Pt[]; clearance: number; thermal: boolean };
export type Hole = { id: string; x: number; y: number; drill: number; plated: boolean; pad?: number };
export type SilkText = { id: string; text: string; x: number; y: number; size: number; rot: number; side: Side };
export type Rules = {
  name: string;
  clearance: number; track: number; viaDrill: number; viaDia: number; annular: number;
  hole: number; holeToHole: number; edge: number; silkWidth: number; maskExpansion: number;
};

export type PcbDoc = {
  version: 1;
  /** The board's own id: one board is one account project. Boards saved before ids existed get one when opened. */
  id?: string;
  name: string;
  board: { outline: Vertex[]; cutouts: Vertex[][]; thickness: number; maskColour: MaskColour; finish: "HASL" | "ENIG" };
  parts: Part[];
  wires: SchWire[];
  labels: SchLabel[];
  /** Netlist last pushed from the schematic: "REF.pad" → net name. The board uses only this. */
  netlist: Record<string, string>;
  tracks: Track[];
  vias: Via[];
  zones: Zone[];
  holes: Hole[];
  texts: SilkText[];
  rules: Rules;
};

export type MaskColour = "green" | "red" | "blue" | "black" | "white" | "purple" | "yellow";
export const MASK_COLOURS: Record<MaskColour, { mask: string; silk: string }> = {
  green: { mask: "#0f5a2e", silk: "#f4f4f0" }, red: { mask: "#9b1c1c", silk: "#f4f4f0" }, blue: { mask: "#173f8a", silk: "#f4f4f0" },
  black: { mask: "#15171a", silk: "#f4f4f0" }, white: { mask: "#ecebe6", silk: "#1b1b1b" }, purple: { mask: "#4b2a7a", silk: "#f4f4f0" }, yellow: { mask: "#d4b51e", silk: "#1b1b1b" },
};

/**
 * Design-rule presets. The fab values are deliberately conservative "typical low-cost 2-layer"
 * figures, not any one company's guarantee: always check your fab's current capability page.
 */
export const RULE_PRESETS: Rules[] = [
  { name: "Typical 2-layer fab (conservative)", clearance: 0.2, track: 0.2, viaDrill: 0.3, viaDia: 0.6, annular: 0.15, hole: 0.3, holeToHole: 0.5, edge: 0.3, silkWidth: 0.15, maskExpansion: 0.05 },
  { name: "Advanced fab (fine pitch)", clearance: 0.127, track: 0.127, viaDrill: 0.3, viaDia: 0.5, annular: 0.1, hole: 0.2, holeToHole: 0.45, edge: 0.25, silkWidth: 0.15, maskExpansion: 0.05 },
  { name: "School CNC isolation milling", clearance: 0.4, track: 0.5, viaDrill: 0.8, viaDia: 1.8, annular: 0.5, hole: 0.6, holeToHole: 1.0, edge: 0.8, silkWidth: 0.2, maskExpansion: 0.1 },
  { name: "Toner transfer + etching", clearance: 0.4, track: 0.5, viaDrill: 0.8, viaDia: 2.0, annular: 0.5, hole: 0.8, holeToHole: 1.0, edge: 1.0, silkWidth: 0.2, maskExpansion: 0.1 },
];

export const DOC_LIMITS = { parts: 300, wires: 2000, labels: 500, tracks: 4000, trackPts: 200, vias: 1000, zones: 40, zonePts: 200, holes: 100, texts: 200, outline: 200, cutouts: 20, bytes: 2_000_000 };

// ───────────────────────── geometry helpers ─────────────────────────
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export function rotPt(x: number, y: number, deg: number): Pt {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const rx = x * c - y * s, ry = x * s + y * c;
  return { x: Math.abs(rx) < 1e-9 ? 0 : rx, y: Math.abs(ry) < 1e-9 ? 0 : ry };
}

/** Outline flattened to a polyline (fillets as arcs of `seg` segments). Also returns the arcs for Gerber. */
export type OutlineSeg = { kind: "line"; a: Pt; b: Pt } | { kind: "arc"; a: Pt; b: Pt; c: Pt; r: number; ccw: boolean };
export function outlineSegments(vs: Vertex[]): OutlineSeg[] {
  const n = vs.length;
  if (n < 3) return [];
  type Corner = { t1: Pt; t2: Pt; arc?: { c: Pt; r: number; ccw: boolean } };
  const corners: Corner[] = vs.map((v, i) => {
    const p = vs[(i + n - 1) % n], q = vs[(i + 1) % n];
    const r = v.r ?? 0;
    if (r <= 0) return { t1: v, t2: v };
    const ux = p.x - v.x, uy = p.y - v.y, wx = q.x - v.x, wy = q.y - v.y;
    const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
    if (lu < 1e-9 || lw < 1e-9) return { t1: v, t2: v };
    const cosT = (ux * wx + uy * wy) / (lu * lw);
    const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));
    if (theta < 1e-3 || Math.PI - theta < 1e-3) return { t1: v, t2: v };
    let d = r / Math.tan(theta / 2);
    const maxD = Math.min(lu, lw) / 2;
    const rr = d > maxD ? maxD * Math.tan(theta / 2) : r;
    d = Math.min(d, maxD);
    const t1 = { x: v.x + (ux / lu) * d, y: v.y + (uy / lu) * d };
    const t2 = { x: v.x + (wx / lw) * d, y: v.y + (wy / lw) * d };
    const bx = ux / lu + wx / lw, by = uy / lu + wy / lw, bl = Math.hypot(bx, by);
    const h = rr / Math.sin(theta / 2);
    const c = { x: v.x + (bx / bl) * h, y: v.y + (by / bl) * h };
    // Direction of travel t1 → t2 around c, in screen coordinates (+y down): cross > 0 is clockwise on screen.
    const cross = (t1.x - c.x) * (t2.y - c.y) - (t1.y - c.y) * (t2.x - c.x);
    return { t1, t2, arc: { c, r: rr, ccw: cross < 0 } };
  });
  const segs: OutlineSeg[] = [];
  for (let i = 0; i < n; i++) {
    const cur = corners[i], next = corners[(i + 1) % n];
    if (cur.arc) segs.push({ kind: "arc", a: cur.t1, b: cur.t2, c: cur.arc.c, r: cur.arc.r, ccw: cur.arc.ccw });
    if (dist(cur.t2, next.t1) > 1e-9) segs.push({ kind: "line", a: cur.t2, b: next.t1 });
  }
  return segs;
}
export function flatten(vs: Vertex[], maxChord = 0.25): Pt[] {
  const out: Pt[] = [];
  for (const s of outlineSegments(vs)) {
    if (s.kind === "line") { out.push(s.a); continue; }
    let a0 = Math.atan2(s.a.y - s.c.y, s.a.x - s.c.x), a1 = Math.atan2(s.b.y - s.c.y, s.b.x - s.c.x);
    // screen "ccw" (cross < 0) means decreasing angle in +y-down coordinates
    if (s.ccw) { while (a1 > a0) a1 -= 2 * Math.PI; } else { while (a1 < a0) a1 += 2 * Math.PI; }
    const steps = Math.max(2, Math.ceil((Math.abs(a1 - a0) * s.r) / maxChord));
    for (let k = 0; k < steps; k++) { const t = a0 + ((a1 - a0) * k) / steps; out.push({ x: s.c.x + s.r * Math.cos(t), y: s.c.y + s.r * Math.sin(t) }); }
  }
  return out;
}
export function polygonArea(pts: Pt[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
  return a / 2;
}
export function pointInPolygon(p: Pt, poly: Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function segPointDist(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function segIntersect(a: Pt, b: Pt, c: Pt, d: Pt) {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
export function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt) {
  if (segIntersect(a, b, c, d)) return 0;
  return Math.min(segPointDist(a, c, d), segPointDist(b, c, d), segPointDist(c, a, b), segPointDist(d, a, b));
}
/** Distance from a point to a closed polyline (the board edge). */
export function polyEdgeDist(p: Pt, poly: Pt[]) {
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) m = Math.min(m, segPointDist(p, poly[i], poly[(i + 1) % poly.length]));
  return m;
}
export function bbox(pts: Pt[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

export function roundedRect(w: number, h: number, r = 0, x = 0, y = 0): Vertex[] {
  return [{ x, y, r }, { x: x + w, y, r }, { x: x + w, y: y + h, r }, { x, y: y + h, r }];
}

// ───────────────────────── pads ─────────────────────────
export type PlacedPad = Pad & { key: string; partId: string; ref: string; rot: number; layers: CuLayer[]; side: Side; net: string | null };
/** Footprint pad positions on the board: rotation, then mirroring for the bottom side (as viewed from the top). */
export function placePad(pad: Pad, at: PartPlacement): { x: number; y: number; w: number; h: number } {
  const lx = at.side === "bottom" ? -pad.x : pad.x;
  const p = rotPt(lx, pad.y, at.side === "bottom" ? -at.rot : at.rot);
  const quarter = Math.round(((at.rot % 180) + 180) % 180) === 90;
  return { x: at.x + p.x, y: at.y + p.y, w: quarter ? pad.h : pad.w, h: quarter ? pad.w : pad.h };
}
export function partPads(part: Part, doc: Pick<PcbDoc, "netlist">): PlacedPad[] {
  const lib = LIB_BY_ID[part.libId];
  if (!lib || !part.pcb) return [];
  const at = part.pcb;
  return lib.footprint.pads.map((pad) => {
    const g = placePad(pad, at);
    const layers: CuLayer[] = pad.drill ? ["F.Cu", "B.Cu"] : [at.side === "top" ? "F.Cu" : "B.Cu"];
    return { ...pad, ...g, key: `${part.ref}.${pad.num}`, partId: part.id, ref: part.ref, rot: at.rot, layers, side: at.side, net: doc.netlist[`${part.ref}.${pad.num}`] ?? null };
  });
}
export function allPads(doc: PcbDoc): PlacedPad[] {
  return doc.parts.flatMap((p) => partPads(p, doc));
}
/** Footprint courtyard / body rectangle on the board, as 4 corners. */
export function partRect(part: Part, which: "courtyard" | "body"): Pt[] {
  const lib = LIB_BY_ID[part.libId];
  if (!lib || !part.pcb) return [];
  const { w, h } = lib.footprint[which];
  const at = part.pcb, rot = at.side === "bottom" ? -at.rot : at.rot;
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => { const p = rotPt(at.side === "bottom" ? -x : x, y, rot); return { x: at.x + p.x, y: at.y + p.y }; });
}

// ───────────────────────── ids and creation ─────────────────────────
let counter = 0;
export function uid(prefix: string) {
  counter = (counter + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
export function nextRef(doc: Pick<PcbDoc, "parts">, prefix: string) {
  const used = new Set(doc.parts.map((p) => p.ref));
  for (let i = 1; ; i++) if (!used.has(`${prefix}${i}`)) return `${prefix}${i}`;
}
export function blankDoc(name = "Untitled board"): PcbDoc {
  return {
    version: 1, id: uid("board"), name,
    board: { outline: roundedRect(50, 40, 2), cutouts: [], thickness: 1.6, maskColour: "green", finish: "HASL" },
    parts: [], wires: [], labels: [], netlist: {}, tracks: [], vias: [], zones: [], holes: [], texts: [],
    rules: { ...RULE_PRESETS[0] },
  };
}
export function addPart(doc: PcbDoc, lib: LibPart, sch: Pt, pcb: PartPlacement | null = null): Part {
  return { id: uid("p"), ref: nextRef(doc, lib.refPrefix), libId: lib.id, value: lib.value, sch: { x: sch.x, y: sch.y, rot: 0 }, pcb };
}

// ───────────────────────── validation (files and saved data are untrusted) ─────────────────────────
const isNum = (v: unknown, lo = -1e4, hi = 1e4): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const pt = (v: unknown): Pt | null => { const o = v as Pt; return o && isNum(o.x) && isNum(o.y) ? { x: o.x, y: o.y } : null; };
const pts = (v: unknown, max: number): Pt[] => (Array.isArray(v) ? v.slice(0, max).map(pt).filter((p): p is Pt => !!p) : []);
const verts = (v: unknown, max: number): Vertex[] => (Array.isArray(v) ? v.slice(0, max).map((o) => { const p = pt(o); const r = (o as Vertex)?.r; return p ? { ...p, ...(isNum(r, 0, 500) && r > 0 ? { r } : {}) } : null; }).filter((p): p is Vertex => !!p) : []);
const layer = (v: unknown): CuLayer => (v === "B.Cu" ? "B.Cu" : "F.Cu");
const id = (v: unknown, p: string) => (typeof v === "string" && /^[\w-]{1,40}$/.test(v) ? v : uid(p));

export function parseDoc(data: unknown): PcbDoc | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.version !== 1) return null;
  const b = (d.board ?? {}) as Record<string, unknown>;
  const outline = verts(b.outline, DOC_LIMITS.outline);
  if (outline.length < 3) return null;
  const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []) as Record<string, unknown>[];
  const refs = new Set<string>();
  const parts: Part[] = arr(d.parts, DOC_LIMITS.parts).flatMap((p) => {
    const lib = LIB_BY_ID[str(p.libId, 40)];
    const ref = str(p.ref, 12).replace(/[^\w]/g, "");
    if (!lib || !ref || refs.has(ref)) return [];
    refs.add(ref);
    const s = (p.sch ?? {}) as Record<string, unknown>, c = p.pcb as Record<string, unknown> | null;
    const sch = { x: isNum(s.x) ? s.x : 0, y: isNum(s.y) ? s.y : 0, rot: isNum(s.rot, 0, 359) ? s.rot : 0 };
    const pcb = c && isNum(c.x) && isNum(c.y) ? { x: c.x, y: c.y, rot: isNum(c.rot, 0, 359) ? c.rot : 0, side: (c.side === "bottom" ? "bottom" : "top") as Side, ...(c.locked === true ? { locked: true } : {}) } : null;
    return [{ id: id(p.id, "p"), ref, libId: lib.id, value: str(p.value, 40) || lib.value, sch, pcb }];
  });
  const netlist: Record<string, string> = {};
  if (d.netlist && typeof d.netlist === "object") for (const [k, v] of Object.entries(d.netlist as object).slice(0, 5000)) if (/^\w{1,12}\.\w{1,6}$/.test(k) && typeof v === "string") netlist[k] = v.slice(0, 60);
  const mask = Object.hasOwn(MASK_COLOURS, String(b.maskColour)) ? (b.maskColour as MaskColour) : "green";
  const r = (d.rules ?? {}) as Record<string, unknown>;
  const base = RULE_PRESETS[0];
  const rules: Rules = { name: str(r.name, 60) || base.name } as Rules;
  for (const k of Object.keys(base) as (keyof Rules)[]) if (k !== "name") (rules[k] as number) = isNum(r[k], 0, 20) ? (r[k] as number) : (base[k] as number);
  return {
    version: 1,
    ...(typeof d.id === "string" && /^[\w-]{1,48}$/.test(d.id) ? { id: d.id } : {}),
    name: str(d.name, 80) || "Untitled board",
    board: { outline, cutouts: (Array.isArray(b.cutouts) ? b.cutouts.slice(0, DOC_LIMITS.cutouts) : []).map((c) => verts(c, DOC_LIMITS.outline)).filter((c) => c.length >= 3), thickness: isNum(b.thickness, 0.4, 3.2) ? b.thickness : 1.6, maskColour: mask, finish: b.finish === "ENIG" ? "ENIG" : "HASL" },
    parts,
    wires: arr(d.wires, DOC_LIMITS.wires).flatMap((w) => { const a = pt(w.a), bb = pt(w.b); return a && bb ? [{ id: id(w.id, "w"), a, b: bb }] : []; }),
    labels: arr(d.labels, DOC_LIMITS.labels).flatMap((l) => { const n = str(l.name, 40).trim(); return n && isNum(l.x) && isNum(l.y) ? [{ id: id(l.id, "l"), x: l.x, y: l.y, name: n, ...(l.power === true ? { power: true } : {}), ...(l.nc === true ? { nc: true } : {}) }] : []; }),
    netlist,
    tracks: arr(d.tracks, DOC_LIMITS.tracks).flatMap((t) => { const p = pts(t.pts, DOC_LIMITS.trackPts); return p.length >= 2 && isNum(t.width, 0.05, 10) ? [{ id: id(t.id, "t"), layer: layer(t.layer), width: t.width, pts: p }] : []; }),
    vias: arr(d.vias, DOC_LIMITS.vias).flatMap((v) => (isNum(v.x) && isNum(v.y) && isNum(v.d, 0.2, 5) && isNum(v.drill, 0.1, 4) && v.drill < v.d ? [{ id: id(v.id, "v"), x: v.x, y: v.y, d: v.d, drill: v.drill }] : [])),
    zones: arr(d.zones, DOC_LIMITS.zones).flatMap((z) => { const p = pts(z.pts, DOC_LIMITS.zonePts); const net = str(z.net, 60); return p.length >= 3 && net ? [{ id: id(z.id, "z"), layer: layer(z.layer), net, pts: p, clearance: isNum(z.clearance, 0.1, 5) ? z.clearance : 0.3, thermal: z.thermal !== false }] : []; }),
    holes: arr(d.holes, DOC_LIMITS.holes).flatMap((h) => (isNum(h.x) && isNum(h.y) && isNum(h.drill, 0.2, 12) ? [{ id: id(h.id, "h"), x: h.x, y: h.y, drill: h.drill, plated: h.plated === true, ...(h.plated === true && isNum(h.pad, 0.3, 20) && h.pad > h.drill ? { pad: h.pad } : {}) }] : [])),
    texts: arr(d.texts, DOC_LIMITS.texts).flatMap((t) => { const s = str(t.text, 60).trim(); return s && isNum(t.x) && isNum(t.y) ? [{ id: id(t.id, "s"), text: s, x: t.x, y: t.y, size: isNum(t.size, 0.6, 10) ? t.size : 1.2, rot: isNum(t.rot, 0, 359) ? t.rot : 0, side: (t.side === "bottom" ? "bottom" : "top") as Side }] : []; }),
    rules,
  };
}
