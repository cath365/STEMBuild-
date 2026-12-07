// PCB design lab: footprints, netlists, layout, routing and design-rule checking.
//
// Units are millimetres; the origin is the board's top-left corner, Y grows downwards (the Gerber
// export flips Y). Everything here is plain geometry so it can be unit tested and runs anywhere.

export type Layer = "F.Cu" | "B.Cu";
export type PadShape = "circle" | "rect" | "oval";
export type PadDef = { num: string; x: number; y: number; shape: PadShape; w: number; h: number; drill?: number };
export type FootprintDef = { id: string; name: string; pads: PadDef[]; body: { w: number; h: number }; smd?: boolean };

const thtRow = (n: number, pitch: number, pad: number, drill: number, firstSquare = true): PadDef[] =>
  Array.from({ length: n }, (_, i) => ({ num: String(i + 1), x: i * pitch - ((n - 1) * pitch) / 2, y: 0, shape: (i === 0 && firstSquare ? "rect" : "circle") as PadShape, w: pad, h: pad, drill }));

export const FOOTPRINTS: Record<string, FootprintDef> = {
  "R_Axial_P10.16": { id: "R_Axial_P10.16", name: "Axial resistor/diode, 10.16 mm pitch", pads: thtRow(2, 10.16, 1.6, 0.8, false), body: { w: 12.5, h: 2.6 } },
  "D_DO-41_P10.16": { id: "D_DO-41_P10.16", name: "DO-41 diode (pad 1 = cathode, band)", pads: thtRow(2, 10.16, 2.0, 1.0), body: { w: 12.5, h: 3.0 } },
  "LED_D5.0": { id: "LED_D5.0", name: "5 mm LED (pad 1 = cathode, flat side)", pads: thtRow(2, 2.54, 1.8, 0.9), body: { w: 6.0, h: 6.0 } },
  "CP_Radial_D5_P2.5": { id: "CP_Radial_D5_P2.5", name: "Electrolytic capacitor 5 mm (pad 1 = +)", pads: thtRow(2, 2.5, 1.6, 0.8), body: { w: 5.6, h: 5.6 } },
  "PinHeader_1x02_P2.54": { id: "PinHeader_1x02_P2.54", name: "Pin header 1×2", pads: thtRow(2, 2.54, 1.7, 1.0), body: { w: 5.1, h: 2.6 } },
  "PinHeader_1x03_P2.54": { id: "PinHeader_1x03_P2.54", name: "Pin header 1×3", pads: thtRow(3, 2.54, 1.7, 1.0), body: { w: 7.7, h: 2.6 } },
  "TerminalBlock_1x02_P5.08": { id: "TerminalBlock_1x02_P5.08", name: "Screw terminal 2-way, 5.08 mm", pads: thtRow(2, 5.08, 2.6, 1.3), body: { w: 10.2, h: 8.0 } },
  "TO-220-3_Vertical": { id: "TO-220-3_Vertical", name: "TO-220 (MOSFET: 1 G, 2 D, 3 S)", pads: thtRow(3, 2.54, 1.9, 1.1).map((p, i) => ({ ...p, shape: i === 0 ? "rect" : "oval", w: 1.9, h: 2.6 })), body: { w: 10.4, h: 4.8 } },
  "DIP-8_W7.62mm": {
    id: "DIP-8_W7.62mm", name: "DIP-8 (pin 1 square, counter-clockwise)", body: { w: 6.6, h: 10.4 },
    pads: [0, 1, 2, 3].map((i) => ({ num: String(i + 1), x: -3.81, y: -3.81 + i * 2.54, shape: (i === 0 ? "rect" : "oval") as PadShape, w: 2.4, h: 1.6, drill: 0.8 }))
      .concat([0, 1, 2, 3].map((i) => ({ num: String(8 - i), x: 3.81, y: -3.81 + i * 2.54, shape: "oval" as PadShape, w: 2.4, h: 1.6, drill: 0.8 }))),
  },
  "R_0805": { id: "R_0805", name: "0805 SMD resistor/capacitor", smd: true, pads: [{ num: "1", x: -0.95, y: 0, shape: "rect", w: 1.0, h: 1.3 }, { num: "2", x: 0.95, y: 0, shape: "rect", w: 1.0, h: 1.3 }], body: { w: 3.0, h: 1.8 } },
};

export type Part = { ref: string; value: string; footprint: string; x: number; y: number; rot: 0 | 90 | 180 | 270 };
export type Net = { name: string; pads: string[]; current: number };
export type Track = { id: string; layer: Layer; width: number; points: { x: number; y: number }[] };
export type Via = { id: string; x: number; y: number; diameter: number; drill: number };
export type Layout = { board: { w: number; h: number }; parts: Part[]; tracks: Track[]; vias: Via[] };
export type PcbProject = { id: string; name: string; summary: string; schematic: string[]; nets: Net[]; layout: Layout };

// ────────────────────────── Fabrication methods ──────────────────────────

export type FabMethod = "fab" | "cnc" | "etch";
export type FabRules = { label: string; minTrack: number; minClearance: number; minDrill: number; minAnnular: number; edgeClearance: number; layers: Layer[]; vias: boolean; steps: string[]; cost: string; time: string };

export const FAB_RULES: Record<FabMethod, FabRules> = {
  fab: {
    label: "Order from a PCB fab (2-layer)", minTrack: 0.15, minClearance: 0.15, minDrill: 0.3, minAnnular: 0.13, edgeClearance: 0.3, layers: ["F.Cu", "B.Cu"], vias: true,
    steps: ["Run DRC with the fab's rules", "Export Gerbers (copper, mask, silkscreen, edge) and the Excellon drill file", "Zip them and upload to the fab's website; check its Gerber preview", "Choose thickness 1.6 mm, 1 oz copper, HASL finish", "Boards arrive in ~1–2 weeks; inspect, then solder and test"],
    cost: "Low per board, but you wait for shipping", time: "1–2 weeks",
  },
  cnc: {
    label: "CNC isolation milling (single-sided)", minTrack: 0.3, minClearance: 0.3, minDrill: 0.6, minAnnular: 0.4, edgeClearance: 0.5, layers: ["B.Cu"], vias: false,
    steps: ["Route everything on B.Cu (the copper side; parts go on the other side)", "Export B.Cu Gerber, drill and edge files", "CAM: generate isolation paths with a 0.2 mm V-bit, drill paths and an outline cut", "Clamp FR1/FR4 blank flat, zero Z carefully (depth errors change track width)", "Mill, drill, cut out, deburr; check for copper slivers with a multimeter's continuity mode"],
    cost: "Cheap per board after buying the machine", time: "1–2 hours",
  },
  etch: {
    label: "Toner transfer + chemical etching (single-sided)", minTrack: 0.4, minClearance: 0.4, minDrill: 0.8, minAnnular: 0.5, edgeClearance: 1.0, layers: ["B.Cu"], vias: false,
    steps: ["Route on B.Cu only; keep tracks ≥ 0.4 mm and gaps ≥ 0.4 mm", "Print the B.Cu layer MIRRORED with a laser printer onto glossy paper", "Clean the copper with fine abrasive and alcohol; iron the toner on, soak the paper off", "Etch in ferric chloride or sodium persulfate (gloves, goggles, ventilation; dispose of waste properly)", "Remove toner with acetone, drill holes, test continuity between neighbouring tracks"],
    cost: "Very low", time: "2–3 hours (plus safety setup)",
  },
};

// ─────────────────────────────── Geometry ───────────────────────────────

type Pt = { x: number; y: number };
export type Shape = { kind: "capsule"; a: Pt; b: Pt; r: number } | { kind: "rect"; minX: number; minY: number; maxX: number; maxY: number };

const rotate = (x: number, y: number, rot: number): Pt => {
  if (rot === 90) return { x: -y, y: x };
  if (rot === 180) return { x: -x, y: -y };
  if (rot === 270) return { x: y, y: -x };
  return { x, y };
};

export type PlacedPad = { id: string; ref: string; num: string; x: number; y: number; w: number; h: number; shape: PadShape; drill?: number; layers: Layer[] };

export function placedPads(layout: Layout): PlacedPad[] {
  return layout.parts.flatMap((part) => {
    const fp = FOOTPRINTS[part.footprint];
    if (!fp) return [];
    return fp.pads.map((pad) => {
      const p = rotate(pad.x, pad.y, part.rot);
      const swap = part.rot === 90 || part.rot === 270;
      return {
        id: `${part.ref}.${pad.num}`, ref: part.ref, num: pad.num,
        x: part.x + p.x, y: part.y + p.y, w: swap ? pad.h : pad.w, h: swap ? pad.w : pad.h,
        shape: pad.shape, drill: pad.drill, layers: fp.smd ? ["F.Cu"] : ["F.Cu", "B.Cu"],
      } satisfies PlacedPad;
    });
  });
}

export function padShape(p: PlacedPad): Shape {
  if (p.shape === "rect") return { kind: "rect", minX: p.x - p.w / 2, minY: p.y - p.h / 2, maxX: p.x + p.w / 2, maxY: p.y + p.h / 2 };
  if (p.shape === "circle" || p.w === p.h) return { kind: "capsule", a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y }, r: Math.min(p.w, p.h) / 2 };
  const r = Math.min(p.w, p.h) / 2;
  return p.w > p.h
    ? { kind: "capsule", a: { x: p.x - p.w / 2 + r, y: p.y }, b: { x: p.x + p.w / 2 - r, y: p.y }, r }
    : { kind: "capsule", a: { x: p.x, y: p.y - p.h / 2 + r }, b: { x: p.x, y: p.y + p.h / 2 - r }, r };
}

function pointSegDist(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function segsIntersect(a: Pt, b: Pt, c: Pt, d: Pt) {
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt) {
  if (segsIntersect(a, b, c, d)) return 0;
  return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}

function segRectDist(a: Pt, b: Pt, r: { minX: number; minY: number; maxX: number; maxY: number }) {
  const inside = (p: Pt) => p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;
  if (inside(a) || inside(b)) return 0;
  const corners = [{ x: r.minX, y: r.minY }, { x: r.maxX, y: r.minY }, { x: r.maxX, y: r.maxY }, { x: r.minX, y: r.maxY }];
  let best = Infinity;
  for (let i = 0; i < 4; i++) best = Math.min(best, segSegDist(a, b, corners[i], corners[(i + 1) % 4]));
  return best;
}

/** Copper-to-copper gap between two shapes (≤ 0 means touching or overlapping). */
export function shapeGap(s: Shape, t: Shape): number {
  if (s.kind === "capsule" && t.kind === "capsule") return segSegDist(s.a, s.b, t.a, t.b) - s.r - t.r;
  if (s.kind === "capsule" && t.kind === "rect") return segRectDist(s.a, s.b, t) - s.r;
  if (s.kind === "rect" && t.kind === "capsule") return shapeGap(t, s);
  const a = s as Extract<Shape, { kind: "rect" }>, b = t as Extract<Shape, { kind: "rect" }>;
  const dx = Math.max(0, Math.max(a.minX, b.minX) - Math.min(a.maxX, b.maxX));
  const dy = Math.max(0, Math.max(a.minY, b.minY) - Math.min(a.maxY, b.maxY));
  if (dx === 0 && dy === 0) return 0;
  return Math.hypot(dx, dy);
}

function shapeBounds(s: Shape) {
  if (s.kind === "rect") return s;
  return { minX: Math.min(s.a.x, s.b.x) - s.r, minY: Math.min(s.a.y, s.b.y) - s.r, maxX: Math.max(s.a.x, s.b.x) + s.r, maxY: Math.max(s.a.y, s.b.y) + s.r };
}

// ───────────────────────────── Connectivity ─────────────────────────────

type Item = { key: string; layers: Layer[]; shape: Shape; label: string; at: Pt; padNet?: string };

function copperItems(layout: Layout, nets: Net[]): Item[] {
  const netOfPad = new Map(nets.flatMap((n) => n.pads.map((p) => [p, n.name] as const)));
  const items: Item[] = [];
  for (const pad of placedPads(layout)) items.push({ key: `pad:${pad.id}`, layers: pad.layers, shape: padShape(pad), label: `pad ${pad.id}`, at: pad, padNet: netOfPad.get(pad.id) });
  for (const track of layout.tracks) {
    for (let i = 1; i < track.points.length; i++) {
      items.push({ key: `trk:${track.id}:${i}`, layers: [track.layer], shape: { kind: "capsule", a: track.points[i - 1], b: track.points[i], r: track.width / 2 }, label: `track on ${track.layer}`, at: track.points[i - 1] });
    }
  }
  for (const via of layout.vias) items.push({ key: `via:${via.id}`, layers: ["F.Cu", "B.Cu"], shape: { kind: "capsule", a: via, b: via, r: via.diameter / 2 }, label: "via", at: via });
  return items;
}

class UnionFind {
  parent = new Map<string, string>();
  find(k: string): string { const p = this.parent.get(k) ?? k; if (p === k) return k; const root = this.find(p); this.parent.set(k, root); return root; }
  union(a: string, b: string) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.parent.set(ra, rb); }
}

const sharesLayer = (a: Item, b: Item) => a.layers.some((l) => b.layers.includes(l));

export type Connectivity = { groupOf: (key: string) => string; netOfGroup: Map<string, string[]>; items: Item[] };

export function connectivity(layout: Layout, nets: Net[]): Connectivity {
  const items = copperItems(layout, nets);
  const uf = new UnionFind();
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    if (sharesLayer(items[i], items[j]) && shapeGap(items[i].shape, items[j].shape) <= 1e-6) uf.union(items[i].key, items[j].key);
  }
  const netOfGroup = new Map<string, string[]>();
  for (const it of items) {
    if (!it.padNet) continue;
    const g = uf.find(it.key);
    const list = netOfGroup.get(g) ?? [];
    if (!list.includes(it.padNet)) list.push(it.padNet);
    netOfGroup.set(g, list);
  }
  return { groupOf: (k) => uf.find(k), netOfGroup, items };
}

/** Pairs of pads still to connect (the "ratsnest"), as a minimum spanning tree per net. */
export function ratsnest(layout: Layout, nets: Net[], conn = connectivity(layout, nets)) {
  const pads = new Map(placedPads(layout).map((p) => [p.id, p]));
  const lines: { net: string; a: PlacedPad; b: PlacedPad }[] = [];
  for (const net of nets) {
    const groups = new Map<string, PlacedPad[]>();
    for (const id of net.pads) { const p = pads.get(id); if (!p) continue; const g = conn.groupOf(`pad:${id}`); groups.set(g, [...(groups.get(g) ?? []), p]); }
    const clusters = [...groups.values()];
    const joined = [clusters[0] ?? []];
    const rest = clusters.slice(1);
    while (rest.length) {
      let best = { d: Infinity, ri: 0, a: null as PlacedPad | null, b: null as PlacedPad | null };
      rest.forEach((cluster, ri) => {
        for (const a of joined.flat()) for (const b of cluster) {
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < best.d) best = { d, ri, a, b };
        }
      });
      lines.push({ net: net.name, a: best.a!, b: best.b! });
      joined.push(rest.splice(best.ri, 1)[0]);
    }
  }
  return lines;
}

// ───────────────────────────── Design rules ─────────────────────────────

/** IPC-2221 minimum width (mm) for an outer-layer track carrying `amps` with a `riseC` temperature rise. */
export function ipc2221Width(amps: number, riseC = 10, copperOz = 1) {
  const areaMils2 = Math.pow(amps / (0.048 * Math.pow(riseC, 0.44)), 1 / 0.725);
  const thicknessMils = 1.378 * copperOz;
  return (areaMils2 / thicknessMils) * 0.0254;
}

export type DrcIssue = { severity: "error" | "warning"; code: string; message: string; at: Pt };

export function runDrc(project: Pick<PcbProject, "nets">, layout: Layout, method: FabMethod): DrcIssue[] {
  const rules = FAB_RULES[method];
  const issues: DrcIssue[] = [];
  const conn = connectivity(layout, project.nets);
  const pads = placedPads(layout);

  // Unrouted connections.
  for (const line of ratsnest(layout, project.nets, conn)) {
    issues.push({ severity: "error", code: "unrouted", message: `${line.net}: ${line.a.id} is not connected to ${line.b.id}.`, at: line.a });
  }
  // Shorts: one copper island containing two nets.
  for (const [group, nets] of conn.netOfGroup) {
    if (nets.length > 1) {
      const where = conn.items.find((i) => conn.groupOf(i.key) === group && i.padNet)!;
      issues.push({ severity: "error", code: "short", message: `Short circuit between nets ${nets.join(" and ")}.`, at: where.at });
    }
  }
  // Clearance between different copper islands on a shared layer.
  const items = conn.items;
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (!sharesLayer(a, b) || conn.groupOf(a.key) === conn.groupOf(b.key)) continue;
    const gap = shapeGap(a.shape, b.shape);
    if (gap > 0 && gap < rules.minClearance - 1e-6) issues.push({ severity: "error", code: "clearance", message: `Clearance ${gap.toFixed(2)} mm between ${a.label} and ${b.label} (minimum ${rules.minClearance} mm).`, at: a.at });
  }
  // Layers, widths and current capacity.
  const netCurrent = (track: Track) => {
    const g = conn.groupOf(`trk:${track.id}:1`);
    const names = conn.netOfGroup.get(g) ?? [];
    return Math.max(0, ...names.map((n) => project.nets.find((x) => x.name === n)?.current ?? 0));
  };
  for (const track of layout.tracks) {
    if (track.points.length < 2) continue;
    const at = track.points[0];
    if (!rules.layers.includes(track.layer)) issues.push({ severity: "error", code: "layer", message: `${rules.label} cannot make ${track.layer} tracks. Use ${rules.layers.join(" or ")}.`, at });
    if (track.width < rules.minTrack - 1e-6) issues.push({ severity: "error", code: "width", message: `Track ${track.width} mm is thinner than the ${rules.minTrack} mm this method can make.`, at });
    const amps = netCurrent(track);
    const need = amps > 0 ? ipc2221Width(amps) : 0;
    if (track.width < need - 1e-6) issues.push({ severity: "error", code: "current", message: `Track carries ${amps} A: IPC-2221 needs at least ${need.toFixed(2)} mm (1 oz copper, 10 °C rise). It is ${track.width} mm.`, at });
  }
  // Drills, annular rings, vias.
  for (const pad of pads) {
    if (pad.drill === undefined) continue;
    if (pad.drill < rules.minDrill - 1e-6) issues.push({ severity: "error", code: "drill", message: `${pad.id} drill ${pad.drill} mm is below the ${rules.minDrill} mm minimum.`, at: pad });
    const ring = (Math.min(pad.w, pad.h) - pad.drill) / 2;
    if (ring < rules.minAnnular - 1e-6) issues.push({ severity: "warning", code: "annular", message: `${pad.id} annular ring ${ring.toFixed(2)} mm is below ${rules.minAnnular} mm; the drill may break out of the pad.`, at: pad });
  }
  for (const via of layout.vias) {
    if (!rules.vias) issues.push({ severity: "error", code: "via", message: `${rules.label} has no plated vias. Reroute on one layer or use a wire jumper.`, at: via });
    if (via.drill < rules.minDrill - 1e-6) issues.push({ severity: "error", code: "drill", message: `Via drill ${via.drill} mm is below the ${rules.minDrill} mm minimum.`, at: via });
  }
  // Board edge.
  for (const item of items) {
    const b = shapeBounds(item.shape);
    const edge = Math.min(b.minX, b.minY, layout.board.w - b.maxX, layout.board.h - b.maxY);
    if (edge < rules.edgeClearance - 1e-6) issues.push({ severity: "error", code: "edge", message: `${item.label} is ${edge < 0 ? "outside the board" : `${edge.toFixed(2)} mm from the edge`} (minimum ${rules.edgeClearance} mm).`, at: item.at });
  }
  // Courtyards: part bodies must not overlap.
  const bodies = layout.parts.map((p) => {
    const fp = FOOTPRINTS[p.footprint];
    const swap = p.rot === 90 || p.rot === 270;
    const w = (swap ? fp.body.h : fp.body.w) / 2, h = (swap ? fp.body.w : fp.body.h) / 2;
    return { ref: p.ref, minX: p.x - w, maxX: p.x + w, minY: p.y - h, maxY: p.y + h };
  });
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    const a = bodies[i], b = bodies[j];
    if (a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY) issues.push({ severity: "warning", code: "courtyard", message: `${a.ref} and ${b.ref} overlap: the parts will not both fit.`, at: { x: (a.minX + a.maxX) / 2, y: (a.minY + a.maxY) / 2 } });
  }
  return dedupe(issues);
}

function dedupe(issues: DrcIssue[]) {
  const seen = new Set<string>();
  return issues.filter((i) => { const k = `${i.code}|${i.message}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// ─────────────────────────────── Projects ───────────────────────────────

const part = (ref: string, value: string, footprint: string, x: number, y: number, rot: Part["rot"] = 0): Part => ({ ref, value, footprint, x, y, rot });

export const PCB_PROJECTS: PcbProject[] = [
  {
    id: "led", name: "LED indicator", summary: "Your first board: power in, a current-limiting resistor and an LED. Two nets plus ground.",
    schematic: ["J1 pin 1 (+5 V) → R1 330 Ω → D1 anode", "D1 cathode → J1 pin 2 (GND)"],
    nets: [
      { name: "+5V", pads: ["J1.1", "R1.1"], current: 0.02 },
      { name: "LED_A", pads: ["R1.2", "D1.2"], current: 0.02 },
      { name: "GND", pads: ["D1.1", "J1.2"], current: 0.02 },
    ],
    layout: { board: { w: 30, h: 20 }, parts: [part("J1", "Power", "PinHeader_1x02_P2.54", 5, 10, 90), part("R1", "330 Ω", "R_Axial_P10.16", 15, 6), part("D1", "Red LED", "LED_D5.0", 23, 13)], tracks: [], vias: [] },
  },
  {
    id: "blinker", name: "555 LED blinker", summary: "A classic astable timer: an 8-pin IC, timing parts and an LED. Plan your routing so tracks don't have to cross.",
    schematic: ["U1 NE555: pin 8 VCC and pin 4 RESET to +V; pin 1 GND", "R1 10 kΩ from +V to pin 7 (DIS); R2 47 kΩ from pin 7 to pins 6+2 (THR/TRIG)", "C1 10 µF from pins 6+2 to GND", "Pin 3 (OUT) → R3 330 Ω → D1 → GND", "J1: +V and GND in"],
    nets: [
      { name: "+V", pads: ["J1.1", "U1.8", "U1.4", "R1.1"], current: 0.05 },
      { name: "DIS", pads: ["U1.7", "R1.2", "R2.1"], current: 0.001 },
      { name: "THR", pads: ["U1.6", "U1.2", "R2.2", "C1.1"], current: 0.001 },
      { name: "OUT", pads: ["U1.3", "R3.1"], current: 0.02 },
      { name: "LED", pads: ["R3.2", "D1.2"], current: 0.02 },
      { name: "GND", pads: ["J1.2", "U1.1", "C1.2", "D1.1"], current: 0.05 },
    ],
    layout: {
      board: { w: 50, h: 35 }, vias: [], tracks: [],
      parts: [part("J1", "Power", "PinHeader_1x02_P2.54", 5, 17, 90), part("U1", "NE555", "DIP-8_W7.62mm", 22, 17), part("R1", "10 kΩ", "R_Axial_P10.16", 22, 5), part("R2", "47 kΩ", "R_Axial_P10.16", 38, 9, 90), part("C1", "10 µF", "CP_Radial_D5_P2.5", 22, 29), part("R3", "330 Ω", "R_Axial_P10.16", 38, 27), part("D1", "LED", "LED_D5.0", 44, 17, 90)],
    },
  },
  {
    id: "motor", name: "MOSFET motor driver (2 A)", summary: "A logic signal switches a 12 V motor through a MOSFET with a flyback diode. The motor tracks carry 2 A: thin tracks will fail the current check.",
    schematic: ["J1 screw terminal: +12 V (1), GND (2)", "J2 screw terminal: motor + (1) to +12 V, motor − (2) to Q1 drain", "D1 flyback diode: cathode (1) to +12 V, anode (2) to Q1 drain", "Q1 IRLZ44N: gate (1) via R1 100 Ω from J3 pin 1 (signal); source (3) to GND", "J3 header: signal (1), GND (2)"],
    nets: [
      { name: "+12V", pads: ["J1.1", "J2.1", "D1.1"], current: 2 },
      { name: "DRAIN", pads: ["J2.2", "D1.2", "Q1.2"], current: 2 },
      { name: "GND", pads: ["J1.2", "Q1.3", "J3.2"], current: 2 },
      { name: "GATE", pads: ["Q1.1", "R1.2"], current: 0.01 },
      { name: "SIG", pads: ["J3.1", "R1.1"], current: 0.01 },
    ],
    layout: {
      board: { w: 55, h: 40 }, vias: [], tracks: [],
      parts: [part("J1", "12 V in", "TerminalBlock_1x02_P5.08", 8, 10, 90), part("J2", "Motor", "TerminalBlock_1x02_P5.08", 47, 10, 90), part("D1", "1N4007", "D_DO-41_P10.16", 28, 8), part("Q1", "IRLZ44N", "TO-220-3_Vertical", 30, 24), part("R1", "100 Ω", "R_Axial_P10.16", 18, 33), part("J3", "Signal", "PinHeader_1x02_P2.54", 6, 30, 90)],
    },
  },
];

/** A pad's centre, for snapping track ends onto pads. */
export function padAt(layout: Layout, x: number, y: number, layer: Layer) {
  return placedPads(layout).find((p) => p.layers.includes(layer) && Math.abs(p.x - x) <= p.w / 2 && Math.abs(p.y - y) <= p.h / 2) ?? null;
}

export function bom(layout: Layout) {
  const groups = new Map<string, { value: string; footprint: string; refs: string[] }>();
  for (const p of layout.parts) {
    const key = `${p.value}|${p.footprint}`;
    const g = groups.get(key) ?? { value: p.value, footprint: p.footprint, refs: [] };
    g.refs.push(p.ref);
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.refs[0].localeCompare(b.refs[0]));
  return ["Reference,Value,Footprint,Quantity", ...rows.map((g) => `"${g.refs.join(" ")}","${g.value}","${g.footprint}",${g.refs.length}`)].join("\r\n");
}
