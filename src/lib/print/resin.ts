// Resin printing (vat photopolymerisation): SLA, MSLA and DLP. Not FDM: there is no nozzle and no
// toolpath. The part hangs upside down from the build plate; each layer is cured from below through
// the vat's clear film, then the plate lifts to peel the layer off the film. So:
// - MSLA (an LCD screen) and DLP (a projector) cure a whole layer at once, as a mask of pixels: a layer
//   takes the same time whether it holds one small part or a full plate.
// - SLA traces each layer with a laser spot (outlines, then hatch lines), so time grows with area.
// - Parts are usually tilted and raised on supports with a raft; every island (a region with nothing
//   under it in the layer below) must have a support, or it is cured onto the film and lost.
// Geometry comes from the manifold-3d kernel: the part, its supports and the raft are one solid, sliced.

import { hatch, type Pt } from "@/lib/workshop/slicer";
import { blocksDrain, hollow, sealedVoids, suction, type Drain, type Suction } from "./resin-hollow";

export type ResinTech = "msla" | "dlp" | "sla";
export type ResinPrinter = {
  id: string; name: string; tech: ResinTech;
  /** Build volume, mm. */
  volume: [number, number, number];
  /** MSLA/DLP: pixel pitch in X and Y, mm, and the screen or projector resolution. */
  pixel?: [number, number]; resolution?: [number, number];
  /** SLA: laser spot diameter, mm, and scan speed, mm/s (typical, see `assumed`). */
  spot?: number; scanSpeed?: number;
  layerHeights: number[];
  /** Typical starting values for one layer (they depend on the resin: check its settings sheet). */
  timing: { exposure: number; bottomExposure: number; bottomLayers: number; liftMm: number; liftMmPerMin: number; retractMmPerMin: number; restS: number };
  sources: string[];
  /** Why some values are typical rather than the manufacturer's. */
  assumed?: string;
};

const TYPICAL = "Exposure and lift values are typical starting points for standard resin, not the manufacturer's; every resin has its own settings.";
export const RESIN_PRINTERS: ResinPrinter[] = [
  {
    id: "elegoo-saturn-4-ultra-16k", name: "Elegoo Saturn 4 Ultra 16K (MSLA)", tech: "msla", volume: [211.68, 118.37, 220],
    // 15120 × 6230 pixels on the 211.68 × 118.37 mm plate: 14 × 19 µm.
    pixel: [0.014, 0.019], resolution: [15120, 6230], layerHeights: [0.03, 0.05, 0.1],
    timing: { exposure: 2, bottomExposure: 25, bottomLayers: 4, liftMm: 4, liftMmPerMin: 240, retractMmPerMin: 240, restS: 1.5 },
    sources: ["https://www.elegoo.com/pages/elegoo-saturn-4-ultra"], assumed: TYPICAL,
  },
  {
    id: "formlabs-form-4", name: "Formlabs Form 4 (MSLA, Low Force Display)", tech: "msla", volume: [200, 125, 210],
    pixel: [0.05, 0.05], resolution: [4000, 2500], layerHeights: [0.025, 0.05, 0.1, 0.2],
    timing: { exposure: 1, bottomExposure: 10, bottomLayers: 3, liftMm: 3, liftMmPerMin: 300, retractMmPerMin: 300, restS: 1.8 },
    sources: ["https://formlabs.com/3d-printers/form-4/tech-specs/", "https://formlabs.com/uk/blog/technology-behind-form-4/"], assumed: TYPICAL,
  },
  {
    id: "formlabs-form-3plus", name: "Formlabs Form 3+ (laser SLA)", tech: "sla", volume: [145, 145, 185],
    spot: 0.085, scanSpeed: 3000, layerHeights: [0.025, 0.05, 0.1, 0.2, 0.3],
    timing: { exposure: 0, bottomExposure: 0, bottomLayers: 0, liftMm: 2, liftMmPerMin: 300, retractMmPerMin: 300, restS: 2 },
    sources: ["https://formlabs.com/3d-printers/form-3/tech-specs/"],
    assumed: "The 85 µm laser spot and build volume are Formlabs' figures; the scan speed (3 m/s) and peel timing are typical values for a desktop galvanometer SLA, not Formlabs' specification.",
  },
  {
    id: "generic-dlp-1080p", name: "Generic 1080p DLP projector printer (50 µm)", tech: "dlp", volume: [96, 54, 100],
    pixel: [0.05, 0.05], resolution: [1920, 1080], layerHeights: [0.025, 0.05, 0.1],
    timing: { exposure: 2, bottomExposure: 20, bottomLayers: 4, liftMm: 5, liftMmPerMin: 180, retractMmPerMin: 180, restS: 0.5 },
    sources: [], assumed: "A generic desktop DLP printer: a 1920 × 1080 projector at 50 µm per pixel gives a 96 × 54 mm plate. All values are typical for this class, not a manufacturer's specification.",
  },
];
export const RESIN_BY_ID: Record<string, ResinPrinter> = Object.fromEntries(RESIN_PRINTERS.map((p) => [p.id, p]));

export type ResinSettings = {
  layerHeight: number;
  /** Tilt about the X axis, degrees (resin parts are usually printed at 15–45°). */
  tilt: number;
  supports: boolean;
  /** Height of the part above the raft, mm. */
  liftHeight: number;
  /** Grid spacing of support contacts under overhangs, mm. */
  spacing: number;
  /** A surface within this angle of vertical holds itself up. */
  selfSupportDeg: number;
  tipDiameter: number; shaftDiameter: number;
  raftThickness: number;
  /** Hollow the part, leaving walls this thick, mm (0: solid). */
  wall: number;
  /** Holes per cavity: 2 = a vent at the plate end and a drain at the vat end, 1 = the vent only, 0 = none. */
  drains: number; drainDiameter: number;
};
export const DEFAULT_RESIN: ResinSettings = { layerHeight: 0.05, tilt: 30, supports: true, liftHeight: 5, spacing: 3, selfSupportDeg: 45, tipDiameter: 0.4, shaftDiameter: 1, raftThickness: 1, wall: 0, drains: 2, drainDiameter: 3 };

// ---------- kernel subset (manifold-3d) ----------
export type CS = { area(): number; isEmpty(): boolean; offset(d: number, join: string, miter?: number, seg?: number): CS; subtract(o: CS): CS; intersect(o: CS): CS; simplify(eps: number): CS; toPolygons(): Pt[][]; extrude(h: number): M; translate(v: number[]): CS; delete(): void };
export type M = { getMesh(): { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array; mergeFromVert?: Uint32Array; mergeToVert?: Uint32Array }; subtract(o: M): M; decompose(): M[]; slice(z: number): CS; boundingBox(): { min: number[]; max: number[] }; rotate(v: number[]): M; scale(v: number[]): M; translate(v: number[]): M; volume(): number; delete(): void };
export type ResinKernel = {
  Manifold: { cylinder(h: number, r1: number, r2?: number, seg?: number): M; union(ms: M[]): M; compose(ms: M[]): M };
  CrossSection: { new (p: Pt[][], fill?: string): CS; hull(cs: (CS | Pt[][])[]): CS; circle(r: number, seg?: number): CS };
};

export type ResinIssue = { severity: "error" | "warning" | "info"; message: string };
export type SupportPoint = { x: number; y: number; z: number; base: number; onPart: boolean };
export type ResinLayer = {
  index: number; z: number;
  /** The cured cross-section, in plate millimetres (origin at the plate corner). */
  polys: Pt[][];
  area: number;
  exposure: number;
  /** SLA: laser vectors (outlines and hatch) and their length, mm. */
  vectors?: Pt[][]; vectorMm?: number;
  seconds: number;
};
export type ResinPlan = {
  printer: ResinPrinter; settings: ResinSettings;
  layers: ResinLayer[]; supports: SupportPoint[]; issues: ResinIssue[];
  /** Height of the whole build (raft + supports + part), mm. */
  height: number;
  partMl: number; supportMl: number; seconds: number;
  /** The part's volume before hollowing, ml. */
  solidMl: number;
  /** Cavities made by hollowing, their drain holes, and supports standing inside them (these cannot be taken out). */
  cavities: number; drains: Drain[]; insideSupports: number;
  /** Liquid resin shut inside closed cavities, ml, and the worst suction cup. */
  trappedMl: number; suction: Suction | null;
  /** Where the part sits on the plate: its footprint size, mm. */
  footprint: [number, number];
};

const inside = (polys: Pt[][], x: number, y: number) => {
  let c = false;
  for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const polyLength = (lines: Pt[][], closed: boolean) => lines.reduce((sum, l) => sum + l.reduce((s, p, i) => (i || closed ? s + Math.hypot(p[0] - l[(i || l.length) - 1][0], p[1] - l[(i || l.length) - 1][1]) : s), 0), 0);

/** Time for one layer: cure (exposure, or laser scanning), then lift to peel, retract, and rest. */
export function layerSeconds(p: ResinPrinter, index: number, vectorMm = 0) {
  const t = p.timing;
  const cure = p.tech === "sla" ? vectorMm / (p.scanSpeed ?? 3000) : index < t.bottomLayers ? t.bottomExposure : t.exposure;
  return cure + (t.liftMm / t.liftMmPerMin) * 60 + (t.liftMm / t.retractMmPerMin) * 60 + t.restS;
}

/**
 * Plan a resin print: orient the part, add supports and a raft, slice the whole build into the layers
 * the machine cures, and estimate time and resin. `part` lies as designed; it is not changed.
 */
export function planResin(k: ResinKernel, part: M, printer: ResinPrinter, s: ResinSettings): ResinPlan {
  const issues: ResinIssue[] = [];
  const h = s.layerHeight;
  if (!printer.layerHeights.some((x) => Math.abs(x - h) < 1e-9)) issues.push({ severity: "warning", message: `${printer.name} normally prints ${printer.layerHeights.map((x) => `${x * 1000} µm`).join(", ")} layers; ${h * 1000} µm is not one of them.` });
  // Orient: tilt about X, then raise the part on its supports (or put it on the plate) and centre it.
  const tilted = part.rotate([s.tilt, 0, 0]);
  const bb = tilted.boundingBox();
  const base = s.supports ? s.raftThickness + s.liftHeight : 0;
  const cx = printer.volume[0] / 2 - (bb.min[0] + bb.max[0]) / 2, cy = printer.volume[1] / 2 - (bb.min[1] + bb.max[1]) / 2;
  let placed = tilted.translate([cx, cy, base - bb.min[2]]); tilted.delete();
  const pb = placed.boundingBox();
  const footprint: [number, number] = [pb.max[0] - pb.min[0], pb.max[1] - pb.min[1]];
  if (pb.max[0] - pb.min[0] > printer.volume[0] || pb.max[1] - pb.min[1] > printer.volume[1] || pb.max[2] > printer.volume[2]) {
    issues.push({ severity: "error", message: `Tilted ${s.tilt}° and raised, the build is ${footprint.map((v) => v.toFixed(1)).join(" × ")} × ${pb.max[2].toFixed(1)} mm; ${printer.name} builds up to ${printer.volume.join(" × ")} mm. Tilt it less, scale it, or cut it into pieces.` });
    placed.delete();
    return { printer, settings: s, layers: [], supports: [], issues, height: pb.max[2], partMl: 0, supportMl: 0, seconds: 0, footprint, solidMl: 0, cavities: 0, drains: [], insideSupports: 0, trappedMl: 0, suction: null };
  }
  const solidMl = placed.volume() / 1000;
  // Hollow it in the position it prints in, in slabs of 0.2 mm (more for a tall part), each a whole number of layers.
  let drains: Drain[] = [], cavity: M | null = null, cavities = 0;
  const lag = s.wall > 0 ? Math.max(1, Math.ceil(0.2 / h - 1e-6), Math.ceil((pb.max[2] - pb.min[2]) / h / 600)) : 1;
  if (s.wall > 0) {
    const r = hollow(k, placed, lag * h, s.wall, s.drains, s.drainDiameter, interiorPoint);
    if (r) { placed.delete(); placed = r.solid; cavity = r.cavity; drains = r.drains; cavities = r.cavities; }
    else issues.push({ severity: "warning", message: `Nothing to hollow: with ${s.wall} mm walls there is no room inside this part, so it prints solid. Use thinner walls, or leave it solid.` });
    if (s.wall < 1.2) issues.push({ severity: "warning", message: `${s.wall} mm walls are thin for a hollow resin part: they can tear during the peel. 2 mm is a good start, 1.2 mm the least.` });
  }
  const partMl = placed.volume() / 1000;

  // Supports: from the part's own layers, every island and every overhang beyond the self-supporting angle.
  const supports: SupportPoint[] = [], tip = Math.min(1.5, s.liftHeight / 2);
  let sectionAt: ReturnType<typeof supportedSections> | null = null, raft: { polys: Pt[][]; area: number } | null = null, top = pb.max[2];
  if (s.supports) {
    supports.push(...findSupports(placed, { h, lag, selfSupportDeg: s.selfSupportDeg, spacing: s.spacing, base: s.raftThickness,
      keep: (p) => !blocksDrain(drains, p.x, p.y, p.base, p.z, s.shaftDiameter) }));   // the roof of a small hole holds itself
    if (supports.length) sectionAt = supportedSections(k, placed, supports, h, tip, s.shaftDiameter, s.tipDiameter);
    for (const p of supports) top = Math.max(top, p.z + h);
    // Raft: the outline around every support that stands on it, 2 mm wider.
    const feet = supports.filter((p) => !p.onPart).map((p) => k.CrossSection.circle(s.shaftDiameter / 2, 12).translate([p.x, p.y]));
    if (feet.length) {
      const hull = k.CrossSection.hull(feet), wide = hull.offset(2, "Round", 2, 16); hull.delete();
      raft = { polys: wide.toPolygons(), area: wide.area() }; wide.delete();
    }
    for (const f of feet) f.delete();
    const unheld = supports.length === 0;
    if (unheld) issues.push({ severity: "warning", message: "No supports were needed, so nothing holds the part above the plate: lower it onto the plate (supports off) or tilt it." });
  } else if (s.tilt !== 0) {
    issues.push({ severity: "warning", message: `A part tilted ${s.tilt}° without supports touches the plate only along an edge, and its lower side hangs unsupported. Turn supports on, or print it flat (tilt 0°).` });
  }
  let insideSupports = 0;
  if (cavity) {
    const at = new Map<number, Pt[][]>();
    for (const p of supports) {
      if (!p.onPart) continue;
      if (!at.has(p.z)) { const c = cavity.slice(p.z - h); at.set(p.z, c.toPolygons()); c.delete(); }
      if (inside(at.get(p.z)!, p.x, p.y)) insideSupports++;
    }
    cavity.delete();
    if (!s.supports) issues.push({ severity: "warning", message: "The inside ceiling of the cavity hangs unsupported and may sag or tear: turn supports on, or tilt the part." });
    else if (insideSupports) issues.push({ severity: "info", message: `${insideSupports} supports stand inside the cavity. They hold its ceiling and stay in the finished part.` });
  }
  // Resin shut in, also in cavities designed into the part. Columns that stand on the part are fused with it for
  // this, as they could plug a hole; those from the raft only touch it from below.
  const onPart = supports.filter((p) => p.onPart);
  let checked = placed;
  if (onPart.length) { const solids = supportSolids(k, onPart, h, tip, s.shaftDiameter, s.tipDiameter); checked = k.Manifold.union([placed, ...solids]); for (const m of solids) m.delete(); }
  const voids = sealedVoids(checked), trappedMl = voids.volume / 1000;
  if (checked !== placed) checked.delete();
  if (voids.count) issues.push({ severity: "warning", message: `${voids.count === 1 ? "A closed cavity has" : `${voids.count} closed cavities have`} no way out: ${trappedMl.toFixed(2)} ml of liquid resin stays inside. It can leak or crack the part later, and washing cannot reach it. ${cavities ? "Add drain holes." : "Add a hole to it in the part editor."}` });

  // Slice the whole build at the middle of each layer.
  let supportMl = 0;
  const layers: ResinLayer[] = [];
  for (let i = 0, z = h / 2; z < top; i++, z += h) {
    const under = s.supports && z < s.raftThickness, at = sectionAt && !under ? sectionAt(z) : null;
    const { polys, area } = at ?? (under ? raft ?? { polys: [], area: 0 } : whole(placed, z));
    supportMl += ((at ? at.extra : under ? area : 0) * Math.min(h, top - z + h / 2)) / 1000;
    const layer: ResinLayer = { index: i, z: Math.round((z + h / 2) * 1e6) / 1e6, polys, area, exposure: printer.tech === "sla" ? 0 : i < printer.timing.bottomLayers ? printer.timing.bottomExposure : printer.timing.exposure, seconds: 0 };
    if (printer.tech === "sla") {
      // The laser traces the outlines, then fills with hatch lines one spot apart, turned 90° each layer.
      const fill = hatch(polys, printer.spot ?? 0.085, i % 2 ? 90 : 0);
      layer.vectors = [...polys, ...fill];
      layer.vectorMm = polyLength(polys, true) + polyLength(fill, false);
    }
    layer.seconds = layerSeconds(printer, i, layer.vectorMm);
    layers.push(layer);
  }
  placed.delete();
  // Peel force scales with the largest layer; a first layer much smaller than that tears off the plate.
  // Anything cured with nothing under it (supports off, or a piece the supports missed) is lost.
  const loose = layers.findIndex((l, i) => i > 0 && l.polys.some((o) => signedArea(o) > 0 && isIsland(o, layers[i - 1].polys)));
  if (loose > 0) issues.push({ severity: "error", message: `At layer ${loose + 1} (${layers[loose].z.toFixed(2)} mm) a piece starts with nothing under it: it would cure onto the vat's film and be lost. ${s.supports ? "Add supports there or tilt the part." : "Turn supports on."}` });
  const widest = layers.reduce((a, l) => Math.max(a, l.area), 0);
  if (layers.length && layers[0].area < Math.max(1, 0.1 * widest)) issues.push({ severity: "error", message: `Only ${layers[0]?.area.toFixed(1)} mm² touches the build plate, against ${widest.toFixed(0)} mm² in the widest layer: peeling would pull the print off the plate (it would fall off). Turn supports on (with the raft) or put a flat face on the plate.` });
  const cup = suction(k, layers);
  if (cup) issues.push({ severity: "warning", message: `Suction cup from ${cup.fromZ.toFixed(1)} to ${cup.toZ.toFixed(1)} mm: a ${cup.area.toFixed(0)} mm² hollow opens only towards the film, so each peel can pull on it with up to ${cup.force.toFixed(0)} N. ${cavities && !s.drains ? "Add drain holes" : "Add a vent hole near the plate end"}, or turn the part over.` });
  const seconds = layers.reduce((t, l) => t + l.seconds, 0);
  return { printer, settings: s, layers, supports, issues, height: top, partMl, supportMl, seconds, footprint, solidMl, cavities, drains, insideSupports, trappedMl, suction: cup };
}

/**
 * Where a placed part needs holding up, from its own layers: every overhang beyond the self-supporting
 * angle, every piece that starts with nothing under it, and its lowest layer (unless it lies on the plate).
 * Shared by resin and metal printing. `lag`: compare with this many layers below.
 */
export function findSupports(part: M, o: { h: number; lag: number; selfSupportDeg: number; spacing: number; base: number; onPlate?: boolean; keep?: (p: SupportPoint) => boolean }): SupportPoint[] {
  const supports: SupportPoint[] = [], { h, lag } = o, { min, max } = part.boundingBox();
  const zs: number[] = [];
  for (let z = min[2] + h / 2; z < max[2]; z += h) zs.push(z);
  const sections = zs.map((z) => part.slice(z));
  const polysOf = sections.map((c) => c.toPolygons());
  const reach = lag * h * Math.tan((o.selfSupportDeg * Math.PI) / 180);
  // Stands on the part where the part is below this point, else on the raft or plate.
  // (On the part it starts half a layer inside it, so the two fuse.)
  const support = (x: number, y: number, i: number): SupportPoint => {
    for (let j = i - 1; j >= 0; j--) if (inside(polysOf[j], x, y)) return { x, y, z: zs[i], base: zs[j], onPart: true };
    return { x, y, z: zs[i], base: o.base, onPart: false };
  };
  for (let i = o.onPlate ? 1 : 0; i < sections.length; i++) {
    const fresh = i === 0 ? sections[0] : (() => { const below = sections[Math.max(0, i - lag)].offset(reach, "Round", 2, 16); const c = sections[i].subtract(below); below.delete(); return c; })();
    if (fresh.area() > 0.01) {
      // Overhangs: support contacts on a fixed XY grid. A grid point gets one at the layer that first
      // covers it, if that spot is part of an overhang (within reach of the region beyond the
      // self-supporting allowance). On a slope the overhang band is thinner than a layer's step, so
      // testing only points inside it would miss most of them; a flat ceiling gets a full grid.
      const near = i === 0 ? fresh : fresh.offset(reach + 1e-3, "Round", 2, 16);
      const polys = near.toPolygons(); if (i > 0) near.delete();
      const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
      for (let gx = Math.ceil(Math.min(...xs) / o.spacing) * o.spacing; gx <= Math.max(...xs); gx += o.spacing)
        for (let gy = Math.ceil(Math.min(...ys) / o.spacing) * o.spacing; gy <= Math.max(...ys); gy += o.spacing) {
          if (inside(polys, gx, gy) && inside(polysOf[i], gx, gy) && (i === 0 || !inside(polysOf[i - 1], gx, gy))) {
            const p = support(gx, gy, i);
            if (!o.keep || o.keep(p)) supports.push(p);
          }
        }
    }
    if (i > 0) fresh.delete();
    // Islands (a piece of this layer with nothing under it) and the lowest layer: at least one support
    // each, even when smaller than the grid, else the island has nothing to hold on to.
    for (const outline of polysOf[i].filter((p) => signedArea(p) > 0)) {
      if (i > 0 && !isIsland(outline, polysOf[i - 1])) continue;
      if (supports.some((q) => Math.abs(q.z - zs[i]) < 0.5 && inside([outline], q.x, q.y))) continue;
      const [mx, my] = interiorPoint(outline);
      supports.push(support(mx, my, i));
    }
  }
  for (const c of sections) c.delete();
  return supports;
}

/** Marks every column closer to another than their width, so that they touch. `all` must be sorted by x. */
function crowd(all: { x: number; y: number; crowded: boolean }[], width: number) {
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length && all[j].x - all[i].x <= width; j++)
    if (Math.hypot(all[j].x - all[i].x, all[j].y - all[i].y) <= width) all[i].crowded = all[j].crowded = true;
}
/** The support columns: a straight shaft and a cone to the contact, reaching one layer into the part. */
export function supportSolids(k: ResinKernel, supports: SupportPoint[], h: number, tip: number, shaftDiameter: number, tipDiameter: number): M[] {
  const solids: M[] = [], shafts: M[] = [], cones: M[] = [];
  const all = supports.map((p) => ({ ...p, crowded: false })).sort((a, b) => a.x - b.x);
  crowd(all, shaftDiameter + 0.01);
  for (const p of all) {
    const put = (m: M, z: number, list: M[]) => { (p.crowded ? solids : list).push(m.translate([p.x, p.y, z])); m.delete(); };
    const shaftTop = p.z - tip, tipStart = Math.max(p.base, shaftTop);
    if (shaftTop > p.base + 0.05) put(k.Manifold.cylinder(shaftTop - p.base, shaftDiameter / 2, shaftDiameter / 2, 12), p.base, shafts);
    put(k.Manifold.cylinder(p.z + h - tipStart, shaftDiameter / 2, tipDiameter / 2, 12), tipStart, cones);
  }
  // Columns that stand apart go in as one body each for shafts and cones: fusing a thousand one by one takes a minute.
  for (const list of [shafts, cones]) if (list.length) { solids.push(k.Manifold.compose(list)); for (const m of list) m.delete(); }
  return solids;
}

/**
 * Sections through a part and its supports, the same as slicing them fused into one solid. With hundreds of
 * supports nearly every outline is a plain column, so only the part is sliced, each column's outline is made
 * once and shared by all its layers, and only columns that touch the part (or each other) are merged with it.
 */
export function supportedSections(k: ResinKernel, part: M, supports: SupportPoint[], h: number, tip: number, shaftDiameter: number, tipDiameter: number) {
  const R = shaftDiameter / 2, r = tipDiameter / 2, unit = k.CrossSection.circle(1, 12), ring = unit.toPolygons()[0], unitArea = unit.area(); unit.delete();
  const all = supports.map((p) => {
    const tipStart = Math.max(p.base, p.z - tip), top = p.z + h, shaft = p.z - tip > p.base + 0.05;
    return { ...p, tipStart, top, from: shaft ? p.base : tipStart, loop: ring.map(([x, y]): Pt => [p.x + x * R, p.y + y * R]), crowded: false, hit: -1 };
  }).sort((a, b) => a.x - b.x);
  crowd(all, 2 * R + 0.01);
  const firstFrom = (x: number) => { let a = 0, b = all.length; while (a < b) { const m = (a + b) >> 1; if (all[m].x < x) a = m + 1; else b = m; } return a; };
  let mark = 0;
  return (z: number): { polys: Pt[][]; area: number; extra: number } => {
    const cs = part.slice(z), own = cs.toPolygons(); mark++;
    for (const loop of own) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [x1, y1] = loop[j], [x2, y2] = loop[i], hi = Math.max(x1, x2) + R, dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
      for (let n = firstFrom(Math.min(x1, x2) - R); n < all.length && all[n].x <= hi; n++) {
        const p = all[n], t = len ? Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / len)) : 0;
        if (Math.hypot(p.x - x1 - t * dx, p.y - y1 - t * dy) <= R + 1e-6) p.hit = mark;
      }
    }
    const alone: Pt[][] = [], merge: Pt[][] = [];
    const bare = cs.area(); let area = bare;
    cs.delete();
    for (const p of all) {
      if (z < p.from || z >= p.top) continue;
      const q = z < p.tipStart ? R : R + ((r - R) * (z - p.tipStart)) / (p.top - p.tipStart);
      const loop = q === R ? p.loop : ring.map(([x, y]): Pt => [p.x + x * q, p.y + y * q]);
      // Between its ends a column's middle is outside the part by construction (see findSupports).
      if (p.crowded || p.hit === mark || ((z < p.base + 2 * h || z > p.z - 2 * h) && inside(own, p.x, p.y))) merge.push(loop);
      else { alone.push(loop); area += unitArea * q * q; }
    }
    if (!merge.length) return { polys: alone.length ? [...own, ...alone] : own, area, extra: area - bare };
    const one = new k.CrossSection([...own, ...merge], "Positive"), polys = one.toPolygons(), before = own.reduce((t, l) => t + signedArea(l), 0);
    area += one.area() - before; one.delete();
    return { polys: [...polys, ...alone], area, extra: area - bare };
  };
}

type Box = [number, number, number, number];
const boxes = new WeakMap<Pt[][], { box: Box[]; same: Set<Pt[]> }>();
function boxOf(o: Pt[]): Box {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return [x0, x1, y0, y1];
}
/** Nothing of `below` touches this outline: no vertex of either lies inside the other. */
function isIsland(outline: Pt[], below: Pt[][]) {
  let all = boxes.get(below);
  if (!all) boxes.set(below, all = { box: below.map(boxOf), same: new Set(below) });
  if (all.same.has(outline)) return false;   // the same support column, one layer up
  // A loop whose box is clear of the outline's cannot matter. With hundreds of supports that is nearly all of them.
  const [x0, x1, y0, y1] = boxOf(outline), close = below.filter((_, i) => { const b = all.box[i]; return b[1] >= x0 && b[0] <= x1 && b[3] >= y0 && b[2] <= y1; });
  return !outline.some(([x, y]) => inside(close, x, y)) && !close.some((p) => p.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && inside([outline], x, y)));
}
/** A point inside the outline: its centroid if that is inside, else the middle of a horizontal chord. */
function interiorPoint(o: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < o.length; i++) { const [x1, y1] = o[i], [x2, y2] = o[(i + 1) % o.length]; const c = x1 * y2 - x2 * y1; a += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c; }
  if (a && inside([o], cx / (3 * a), cy / (3 * a))) return [cx / (3 * a), cy / (3 * a)];
  const ys = o.map((p) => p[1]), y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const xs: number[] = [];
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [x1, y1] = o[j], [x2, y2] = o[i]; if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)); }
  xs.sort((p, q) => p - q);
  return [(xs[0] + xs[1]) / 2, y];
}
/** One plain slice of a solid. */
function whole(m: M, z: number) { const cs = m.slice(z), polys = cs.toPolygons(), area = cs.area(); cs.delete(); return { polys, area }; }
function signedArea(p: Pt[]) { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return a / 2; }

/**
 * The pixel mask an MSLA screen or DLP projector shows for a layer: lit pixels as runs per row,
 * sampled at pixel centres (even-odd), so it is exactly what the machine cures.
 */
export function layerMask(polys: Pt[][], printer: ResinPrinter): { rows: Map<number, [number, number][]>; lit: number } {
  const [px, py] = printer.pixel ?? [0.05, 0.05];
  const [nx, ny] = printer.resolution ?? [Math.round(printer.volume[0] / px), Math.round(printer.volume[1] / py)];
  const rows = new Map<number, [number, number][]>();
  let lit = 0;
  const ys = polys.flat().map((p) => p[1]);
  if (!ys.length) return { rows, lit };
  const r0 = Math.max(0, Math.floor(Math.min(...ys) / py)), r1 = Math.min(ny - 1, Math.ceil(Math.max(...ys) / py));
  for (let r = r0; r <= r1; r++) {
    const y = (r + 0.5) * py;
    const xs: number[] = [];
    for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [x1, y1] = p[j], [x2, y2] = p[i];
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    const runs: [number, number][] = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      // Pixels whose centre lies inside [xs[i], xs[i+1]).
      const c0 = Math.max(0, Math.ceil(xs[i] / px - 0.5)), c1 = Math.min(nx - 1, Math.ceil(xs[i + 1] / px - 0.5) - 1);
      if (c1 >= c0) { runs.push([c0, c1]); lit += c1 - c0 + 1; }
    }
    if (runs.length) rows.set(r, runs);
  }
  return { rows, lit };
}

export type FinishStep = { title: string; detail: string };
/** What to do after the print: drain, wash, dry, supports, cure. Times are typical for standard resin, not a maker's. */
export function finishSteps(plan: ResinPlan): FinishStep[] {
  const holes = plan.drains.length, steps: FinishStep[] = [
    { title: "Protect yourself", detail: "Nitrile gloves, eye protection and fresh air. Liquid resin irritates skin and eyes." },
    { title: "Let it drip", detail: `Leave the plate hanging over the vat for about 10 minutes${holes ? " so the cavity empties through its drain holes" : ""}.` },
    { title: "Take it off the plate", detail: `Slide a scraper under the ${plan.supports.some((p) => !p.onPart) ? "raft" : "part"}, away from your hand.` },
    { title: "Wash twice", detail: `About 3 minutes in used isopropyl alcohol (IPA), then 3 minutes in clean IPA. Water only for water-washable resin.${holes ? ` Squirt IPA through the ${holes === 1 ? "drain hole" : "drain holes"} until it runs clear.` : ""}` },
    { title: "Dry it", detail: `At least 30 minutes, until no shiny wet resin or IPA is left${holes ? ", inside as well" : ""}.` },
  ];
  if (plan.supports.length) steps.push({ title: "Remove the supports", detail: `Snap or cut off the supports and raft before curing, while they are still soft (${plan.supports.length - plan.insideSupports} to remove).` });
  steps.push(
    { title: "Cure it", detail: `In a 405 nm curing box or sunlight, turning it: typically 5–15 minutes. Your resin's data sheet gives its own time and temperature.${plan.cavities ? " Light reaches the inside only through the walls and holes, so cure longer." : ""}` },
    { title: "Clean up", detail: "Cure paper towels and leftover resin in the sun before binning them. Never pour resin or used IPA down the drain." },
  );
  if (plan.trappedMl > 0) steps.splice(5, 0, { title: "Let the trapped resin out", detail: `${plan.trappedMl.toFixed(2)} ml is shut inside. Drill a hole, drain it and wash the inside, or print again with drain holes.` });
  return steps;
}
