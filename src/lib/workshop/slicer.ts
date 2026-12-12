// STEMBuild slicer: turns a watertight mesh into layers of toolpaths and Marlin-style G-code.
// Built on manifold-3d cross-sections. Walls are inward offsets of each layer's outline; areas with
// no part above or below become solid skin; the rest gets sparse ±45° infill; overhangs steeper than
// the support angle get vertical support columns. This is STEMBuild's own slicer: it covers the
// essentials of FFF printing for learning, not every option of an industrial slicer (no adaptive
// layers, ironing, seam control, bridging detection or tree supports).

import { PRINTERS as REAL_PRINTERS } from "@/lib/design/printers";

export type Pt = [number, number];
export type Loop = Pt[];
export type PathKind = "wall-outer" | "wall-inner" | "skin" | "infill" | "support" | "skirt" | "brim" | "tower";
/** `tool`: which extruder / spool prints it (multi-colour prints); 0 when absent. */
export type ToolPath = { kind: PathKind; points: Pt[]; closed: boolean; tool?: number };
export type Layer = { index: number; z: number; height: number; paths: ToolPath[] };

export type PrinterProfile = {
  id: string; name: string; bed: [number, number]; height: number; nozzle: number; filament: number; maxSpeed: number;
  /** How the axes are arranged.
   * "bed-slinger": the head moves in X on a gantry, the bed moves in Y, the gantry moves in Z.
   * "corexy": the head moves in X and Y at the top; the bed moves down one layer at a time.
   * "gantry": the bed stays still; the head moves in X, the gantry in Y, and the whole frame rises in Z. */
  kinematics?: "bed-slinger" | "corexy" | "gantry";
  /** Shown to the learner when the numbers are a generic assumption rather than a manufacturer's specification. */
  assumed?: string;
  /** A real machine (from the manufacturer's specification): how to draw it and its limits. */
  real?: {
    brand: string; model: string;
    body: "bambu-a1" | "prusa" | "ender" | "ad5x" | "enclosed" | "gantry";
    enclosure: "open" | "enclosed" | "heated";
    maxNozzleC: number | null; maxBedC: number | null;
    colours: number; colourSystem?: string;
    description: string; goodFor: string; limits: string; sources: string[];
  };
};
export const PRINTERS: PrinterProfile[] = [
  { id: "generic-220", name: "Generic 220 × 220 × 250 mm (Ender-3 class)", bed: [220, 220], height: 250, nozzle: 0.4, filament: 1.75, maxSpeed: 150 },
  { id: "generic-180", name: "Generic 180 × 180 × 180 mm (small printer)", bed: [180, 180], height: 180, nozzle: 0.4, filament: 1.75, maxSpeed: 120 },
  {
    id: "generic-500", name: "Large format 500 × 500 × 600 mm (generic)", bed: [500, 500], height: 600, nozzle: 0.6, filament: 1.75, maxSpeed: 150, kinematics: "bed-slinger",
    assumed: "A generic large-format printer for big parts (costumes, furniture parts, prototypes). Size and speeds are typical for this class, not a manufacturer's specification.",
  },
  {
    id: "generic-1000", name: "Industrial 1000 × 1000 × 1000 mm (generic)", bed: [1000, 1000], height: 1000, nozzle: 0.8, filament: 2.85, maxSpeed: 120,
    assumed: "A generic industrial-size printer, the kind makerspaces and factories use for very large parts. Values are typical, not a manufacturer's specification. Prints this size take days.",
  },
  {
    id: "generic-large-300", name: "STEMBuild large bed-slinger 300 × 300 × 400 mm (generic)", bed: [300, 300], height: 400, nozzle: 0.4, filament: 1.75, maxSpeed: 200, kinematics: "bed-slinger",
    assumed: "A generic large-format bed-slinger like the one in the reference picture: twin Z columns, X gantry, Y-moving bed, direct-drive head. The build volume, speeds and motors are typical values for this class of machine, not a manufacturer's specification.",
  },
];
// The real filament (FDM) machines of the Design Studio, so the Workshop slices and prints for the same
// printers. Resin and powder machines do not run G-code, so they are not here.
for (const r of REAL_PRINTERS) {
  if (r.technology !== "FDM") continue;
  const body = r.kinematics === "gantry" ? "gantry" : r.kinematics === "corexy" ? (r.enclosure === "open" ? "ad5x" : "enclosed") : r.brand === "Bambu Lab" ? "bambu-a1" : r.brand.startsWith("Prusa") ? "prusa" : "ender";
  PRINTERS.push({
    id: r.id, name: `${r.brand} ${r.model} (${r.volume.join(" × ")} mm)`, bed: [r.volume[0], r.volume[1]], height: r.volume[2],
    nozzle: r.nozzleMm ?? 0.4, filament: 1.75,
    // Normal printing speed: the slicer's limit. Where the maker gives none, 200 mm/s (stated as assumed).
    maxSpeed: r.maxSpeed ?? 200,
    kinematics: r.kinematics === "bedslinger" ? "bed-slinger" : r.kinematics === "corexy" ? "corexy" : "gantry",
    assumed: r.maxSpeed ? undefined : "The maker does not publish a top speed for this machine: STEMBuild assumes 200 mm/s.",
    real: { brand: r.brand, model: r.model, body, enclosure: r.enclosure, maxNozzleC: r.maxNozzleC, maxBedC: r.maxBedC, colours: r.maxColours, colourSystem: r.colourSystem, description: r.description, goodFor: r.goodFor, limits: r.limits, sources: r.sources },
  });
}
export const PRINTER_BY_ID: Record<string, PrinterProfile> = Object.fromEntries(PRINTERS.map((p) => [p.id, p]));
export const MATERIALS = {
  PLA: { nozzle: 205, bed: 60, nozzleRange: [190, 220], bedRange: [45, 70], density: 1.24, fan: 100, note: "Easiest to print. Softens above ~55 °C." },
  PETG: { nozzle: 235, bed: 80, nozzleRange: [225, 250], bedRange: [70, 90], density: 1.27, fan: 50, note: "Tougher and more heat-resistant than PLA; strings more." },
  ABS: { nozzle: 245, bed: 100, nozzleRange: [230, 260], bedRange: [90, 110], density: 1.04, fan: 0, note: "Needs an enclosure; warps without one; fumes: ventilate." },
  TPU: { nozzle: 225, bed: 50, nozzleRange: [210, 235], bedRange: [30, 60], density: 1.21, fan: 50, note: "Flexible; print slowly (20–30 mm/s)." },
} as const;
export type Material = keyof typeof MATERIALS;

export type Adhesion = "none" | "skirt" | "brim";
export type SliceSettings = {
  layerHeight: number; firstLayer: number; walls: number; topBottom: number; infill: number; speed: number; supports: boolean; supportAngle: number;
  /** Skirt: loops around the part that prime the nozzle. Brim: loops joined to the part's first layer that hold it down. */
  adhesion?: Adhesion; brimLines?: number;
  /** Override the material's usual temperatures (°C). */
  nozzleTemp?: number; bedTemp?: number;
  /** The filament colour loaded (#rrggbb). */
  colour?: string;
  /** Colour changes by height: at the first layer at or above `z` mm the printer pauses (M600) for the next colour. */
  colourChanges?: { z: number; colour: string }[];
};
export const DEFAULT_SETTINGS: SliceSettings = { layerHeight: 0.2, firstLayer: 0.24, walls: 2, topBottom: 4, infill: 20, speed: 50, supports: true, supportAngle: 50, adhesion: "skirt", brimLines: 8 };

/** Checks that a printer, its settings and a material can work together, before slicing. */
export function checkSettings(printer: PrinterProfile, s: SliceSettings, material: Material): SliceIssue[] {
  const out: SliceIssue[] = [];
  const m = MATERIALS[material];
  const nt = s.nozzleTemp ?? m.nozzle, bt = s.bedTemp ?? m.bed;
  if (printer.nozzle < 0.15 || printer.nozzle > 1.2) out.push({ severity: "error", message: `A ${printer.nozzle} mm nozzle is outside what this slicer supports (0.15–1.2 mm).` });
  if (printer.filament !== 1.75 && printer.filament !== 2.85) out.push({ severity: "error", message: `Filament is sold as 1.75 mm or 2.85 mm; ${printer.filament} mm is not a standard size.` });
  if (nt < m.nozzleRange[0] || nt > m.nozzleRange[1]) out.push({ severity: nt < 170 ? "error" : "warning", message: `${material} prints at ${m.nozzleRange[0]}–${m.nozzleRange[1]} °C; ${nt} °C will ${nt < m.nozzleRange[0] ? "under-melt it (weak layers, clogging)" : "overheat it (stringing, burning)"}.` });
  if (bt < m.bedRange[0] || bt > m.bedRange[1]) out.push({ severity: "warning", message: `${material} usually needs a ${m.bedRange[0]}–${m.bedRange[1]} °C bed; at ${bt} °C the first layer may ${bt < m.bedRange[0] ? "not stick" : "go soft (elephant's foot)"}.` });
  const real = printer.real;
  if (real?.maxNozzleC && nt > real.maxNozzleC) out.push({ severity: "error", message: `The ${real.model} nozzle heats to ${real.maxNozzleC} °C at most; it cannot reach ${nt} °C.` });
  if (real?.maxBedC && bt > real.maxBedC) out.push({ severity: "error", message: `The ${real.model} bed heats to ${real.maxBedC} °C at most; it cannot reach ${bt} °C.` });
  if (real && material === "ABS" && real.enclosure === "open") out.push({ severity: "warning", message: `ABS shrinks as it cools and warps or cracks on an open printer like the ${real.model}. Use PLA or PETG here, or an enclosed printer.` });
  if (s.speed > printer.maxSpeed) out.push({ severity: "error", message: `${s.speed} mm/s is faster than this printer's ${printer.maxSpeed} mm/s.` });
  if (material === "TPU" && s.speed > 30) out.push({ severity: "warning", message: "TPU is flexible and buckles in the extruder when pushed fast: print it at 20–30 mm/s." });
  if (s.firstLayer < s.layerHeight * 0.8 || s.firstLayer > printer.nozzle * 0.9) out.push({ severity: "warning", message: `A ${s.firstLayer} mm first layer is unusual for a ${printer.nozzle} mm nozzle; around ${(printer.nozzle * 0.6).toFixed(2)} mm sticks best.` });
  return out;
}

export type SliceIssue = { severity: "error" | "warning" | "info"; message: string };
export type SliceResult = {
  layers: Layer[]; issues: SliceIssue[]; size: [number, number, number]; offset: [number, number];
  /** Multi-colour prints: the colour loaded in each tool (T0, T1, …). */
  tools?: string[];
};
/** For slicing one colour region with the layers and bed position of the whole part. */
export type RegionSlice = { zs: { z: number; h: number }[]; offset: [number, number] };

// Kernel subset used (manifold-3d CrossSection / Manifold).
type CS = { area(): number; isEmpty(): boolean; offset(d: number, join: string, miter?: number, seg?: number): CS; subtract(o: CS): CS; intersect(o: CS): CS; add(o: CS): CS; toPolygons(): Pt[][]; delete(): void };
export type SliceKernel = { CrossSection: { new (p: Pt[][], fill?: string): CS } };
export type SliceMesh = { slice(z: number): CS; boundingBox(): { min: number[]; max: number[] } };

/** Twice the signed area: > 0 for an outer (counter-clockwise) outline, < 0 for a hole. */
const signedArea2 = (p: Pt[]) => p.reduce((sum, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return sum + x * y2 - x2 * y; }, 0);

/** Clip parallel lines at `angle` degrees and `spacing` mm against polygons (even-odd), alternating direction. */
export function hatch(polys: Pt[][], spacing: number, angle: number): Pt[][] {
  if (!polys.length || spacing <= 0) return [];
  const a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const rot = ([x, y]: Pt): Pt => [x * c + y * s, -x * s + y * c];      // into the hatch frame
  const back = ([u, v]: Pt): Pt => [u * c - v * s, u * s + v * c];
  const rp = polys.map((p) => p.map(rot));
  let v0 = Infinity, v1 = -Infinity;
  for (const p of rp) for (const [, y] of p) { v0 = Math.min(v0, y); v1 = Math.max(v1, y); }
  const out: Pt[][] = [], lines: number[] = [];
  for (let v = Math.ceil(v0 / spacing) * spacing + spacing / 2; v < v1; v += spacing) lines.push(v);
  // Each edge visits only the lines it crosses (one spare on each side for rounding).
  const crossings: number[][] = lines.map(() => []);
  for (const p of rp) for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    const from = Math.max(0, Math.floor((Math.min(y1, y2) - lines[0]) / spacing) - 1), to = Math.min(lines.length - 1, Math.ceil((Math.max(y1, y2) - lines[0]) / spacing) + 1);
    for (let j = from; j <= to; j++) { const v = lines[j]; if ((y1 > v) !== (y2 > v)) crossings[j].push(x1 + ((v - y1) * (x2 - x1)) / (y2 - y1)); }
  }
  let flip = false;
  for (let j = 0; j < lines.length; j++) {
    const v = lines[j], xs = crossings[j];
    xs.sort((m, n) => m - n);
    const segs: Pt[][] = [];
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > spacing * 0.2) segs.push([back([xs[i], v]), back([xs[i + 1], v])]);
    if (flip) { segs.reverse(); for (const sg of segs) sg.reverse(); }
    out.push(...segs);
    flip = !flip;
  }
  return out;
}

/** Slice a mesh lying on the bed (its lowest point at z = 0) into toolpaths. */
export function slice(k: SliceKernel, mesh: SliceMesh, printer: PrinterProfile, s: SliceSettings, region?: RegionSlice): SliceResult {
  const issues: SliceIssue[] = [];
  const bb = mesh.boundingBox();
  const size: [number, number, number] = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  // Centre the part on the bed.
  const offset: [number, number] = region ? region.offset : [printer.bed[0] / 2 - (bb.min[0] + bb.max[0]) / 2, printer.bed[1] / 2 - (bb.min[1] + bb.max[1]) / 2];
  if (!region && Math.abs(bb.min[2]) > 0.01) issues.push({ severity: "error", message: `The part's lowest point is at z = ${bb.min[2].toFixed(2)} mm: it must sit on the bed (z = 0).` });
  if (!region && (size[0] > printer.bed[0] || size[1] > printer.bed[1] || size[2] > printer.height)) issues.push({ severity: "error", message: `The part is ${size.map((v) => v.toFixed(1)).join(" × ")} mm; this printer builds up to ${printer.bed[0]} × ${printer.bed[1]} × ${printer.height} mm. In the part designer, use "Size and fit" to scale it to fit or cut it into pieces, choose a bigger printer, or turn it.` });
  if (s.layerHeight > printer.nozzle * 0.8 || s.layerHeight < 0.05) issues.push({ severity: "error", message: `A ${s.layerHeight} mm layer does not suit a ${printer.nozzle} mm nozzle: use 0.05–${(printer.nozzle * 0.8).toFixed(2)} mm.` });
  if (issues.some((i) => i.severity === "error")) return { layers: [], issues, size, offset };

  const w = printer.nozzle * 1.125;                       // extrusion line width
  const zs: { z: number; h: number }[] = region ? region.zs : [];
  // A layer is printed when its middle lies inside the part, so the printed height is within half a layer of the design.
  if (!region) for (let z = s.firstLayer; z - (zs.length ? s.layerHeight : s.firstLayer) / 2 < bb.max[2] - 1e-6; z += s.layerHeight) zs.push({ z: Math.round(z * 1000) / 1000, h: zs.length ? s.layerHeight : s.firstLayer });
  const sections = zs.map(({ z, h }) => mesh.slice(Math.min(z - h / 2, bb.max[2] - 1e-4)));
  const shift = (p: Pt[]): Pt[] => p.map(([x, y]) => [x + offset[0], y + offset[1]]);

  const first = sections[0];
  if (!region && first.area() < 20) issues.push({ severity: "warning", message: `Only ${first.area().toFixed(0)} mm² of the part touches the bed: it may come loose. Lay a flat face on the bed or add a brim.` });

  // Support: overhang regions (not over the previous layer, beyond what the angle allows), projected down.
  const allowance = s.layerHeight * Math.tan((s.supportAngle * Math.PI) / 180);
  const overhangs: (CS | null)[] = sections.map((cs, i) => {
    if (i === 0) return null;
    const below = sections[i - 1].offset(allowance, "Round", 2, 16);
    const o = cs.subtract(below); below.delete();
    if (o.area() < 1) { o.delete(); return null; }
    return o;
  });
  const overhangArea = overhangs.reduce((sum, o) => sum + (o?.area() ?? 0), 0);
  if (!region && overhangArea > 5) issues.push({ severity: s.supports ? "info" : "warning", message: s.supports
    ? `Overhangs steeper than ${s.supportAngle}° (${overhangArea.toFixed(0)} mm² over all layers): support columns added; remove them after printing.`
    : `Overhangs steeper than ${s.supportAngle}° (${overhangArea.toFixed(0)} mm²) will sag without supports. Turn supports on, or reorient the part.` });

  const layers: Layer[] = [];
  // Supports: from the top down, carry every overhang region downwards until it lands on the bed or
  // on the part; at each layer print it where it keeps one line width away from the part.
  const supportBy: (CS | null)[] = new Array(sections.length).fill(null);
  let carried: CS | null = null;
  if (s.supports) for (let i = sections.length - 1; i >= 0; i--) {
    if (carried) {
      const clearance = sections[i].offset(w, "Round", 2, 16);
      const sup: CS = carried.subtract(clearance); clearance.delete();
      if (sup.area() > 0.5) supportBy[i] = sup; else sup.delete();
      const landed: CS = carried.subtract(sections[i]); carried.delete(); carried = landed;
    }
    const o = overhangs[i];
    if (o) { const next: CS = carried ? carried.add(o) : o.offset(0, "Miter"); if (carried) carried.delete(); carried = next; }
  }
  if (carried) (carried as CS).delete();

  let thinWarned = false;
  for (let i = 0; i < sections.length; i++) {
    const cs = sections[i];
    const paths: ToolPath[] = [];
    if (!cs.isEmpty()) {
      for (let wi = 0; wi < s.walls; wi++) {
        const ring = cs.offset(-(w / 2 + wi * w), "Miter", 2);
        for (const poly of ring.toPolygons()) if (poly.length >= 3) paths.push({ kind: wi === 0 ? "wall-outer" : "wall-inner", points: shift(poly), closed: true });
        if (wi === 0 && ring.isEmpty() && !thinWarned) { issues.push({ severity: "warning", message: `Layer ${i + 1} (z = ${zs[i].z} mm) has features thinner than the ${printer.nozzle} mm nozzle: they will not print.` }); thinWarned = true; }
        ring.delete();
      }
      const inner = cs.offset(-(s.walls * w), "Miter", 2);
      if (!inner.isEmpty()) {
        // Solid skin where the part is open within `topBottom` layers above or below.
        let covered: CS = inner.offset(0, "Miter");
        for (let k2 = 1; k2 <= s.topBottom; k2++) for (const j of [i - k2, i + k2]) {
          const other = j >= 0 && j < sections.length ? sections[j] : null;
          const next: CS = other ? covered.intersect(other) : covered.subtract(covered);
          covered.delete(); covered = next;
        }
        const skin = inner.subtract(covered);
        const angle = i % 2 ? 45 : -45;
        for (const seg of hatch(skin.toPolygons(), w, angle)) paths.push({ kind: "skin", points: shift(seg), closed: false });
        if (s.infill > 0) for (const seg of hatch(covered.toPolygons(), (w * 100) / Math.max(1, s.infill), angle)) paths.push({ kind: "infill", points: shift(seg), closed: false });
        skin.delete(); covered.delete();
      }
      inner.delete();
    }
    if (i === 0 && !cs.isEmpty() && s.adhesion && s.adhesion !== "none") {
      const loops: ToolPath[] = [];
      const [count, gap] = s.adhesion === "brim" ? [Math.max(1, Math.min(30, s.brimLines ?? 8)), w / 2] : [2, 3 + w / 2];
      for (let k2 = count - 1; k2 >= 0; k2--) {   // outside in: a brim ends joined to the part
        const ring = cs.offset(gap + k2 * w, "Round", 2, 24);
        for (const poly of ring.toPolygons()) if (poly.length >= 3 && signedArea2(poly) > 0) loops.push({ kind: s.adhesion, points: shift(poly), closed: true });
        ring.delete();
      }
      paths.unshift(...loops);
    }
    const sup = supportBy[i];
    if (sup) { for (const seg of hatch(sup.toPolygons(), w * 4, 0)) paths.push({ kind: "support", points: shift(seg), closed: false }); sup.delete(); }
    layers.push({ index: i, z: zs[i].z, height: zs[i].h, paths });
  }
  for (const o of overhangs) o?.delete();
  for (const cs of sections) cs.delete();
  return { layers, issues, size, offset };
}

/**
 * Multi-colour slicing (one spool per tool, like AMS / MMU printers): supports and adhesion come from
 * the whole part; each colour region gets its own walls, skin and infill; after every tool change
 * the new colour purges into a tower beside the part, so the old colour is flushed out of the nozzle.
 */
export function sliceColours(k: SliceKernel, whole: SliceMesh, regions: { colour: string; mesh: SliceMesh }[], printer: PrinterProfile, s: SliceSettings, maxTools = 4): SliceResult {
  const base = slice(k, whole, printer, s);
  if (!base.layers.length) return base;
  const issues = [...base.issues];
  if (regions.length > maxTools) { issues.push({ severity: "error", message: `${regions.length} colours, but a multi-material printer holds ${maxTools} spools: use fewer colours.` }); return { ...base, layers: [], issues }; }
  if (s.colourChanges?.length) issues.push({ severity: "info", message: "Colour changes by height are ignored for a multi-colour part: each region already has its own colour." });
  const zs = base.layers.map((l) => ({ z: l.z, h: l.height }));
  const perTool = regions.map((r) => slice(k, r.mesh, printer, { ...s, supports: false, adhesion: "none" }, { zs, offset: base.offset }));
  for (const r of perTool) for (const i of r.issues) if (i.severity !== "info" && !issues.some((x) => x.message === i.message)) issues.push(i);
  const w = printer.nozzle * 1.125;
  // Purge tower: 15 mm square beside the part (right, else left), as tall as the last layer with a tool change.
  const xs = base.layers.flatMap((l) => l.paths.flatMap((p) => p.points.map((q) => q[0]))), ys = base.layers.flatMap((l) => l.paths.flatMap((p) => p.points.map((q) => q[1])));
  const minX = Math.min(...xs), maxX = Math.max(...xs), midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const T = 15;
  let tx = maxX + 6;
  if (tx + T > printer.bed[0] - 2) tx = minX - 6 - T;
  const ty = Math.max(2, Math.min(printer.bed[1] - T - 2, midY - T / 2));
  if (tx < 2) { issues.push({ severity: "error", message: "There is no room on the bed for the purge tower beside this part: scale it down or use a bigger printer." }); return { ...base, layers: [], issues }; }
  const tower: Pt[] = [[tx, ty], [tx + T, ty], [tx + T, ty + T], [tx, ty + T]];
  const used = base.layers.map((_, i) => perTool.map((r, t) => (r.layers[i]?.paths.length ? t : -1)).filter((t) => t >= 0));
  let current = used.find((u) => u.length)?.[0] ?? 0;
  // The tower is needed up to the last layer where the nozzle changes colour.
  let lastChange = -1;
  { let cur = current; used.forEach((u, i) => { const order = [...u.filter((t) => t === cur), ...u.filter((t) => t !== cur)]; for (const t of order) { if (t !== cur) lastChange = i; cur = t; } }); }
  let changes = 0;
  const layers: Layer[] = base.layers.map((l, i) => {
    const paths: ToolPath[] = [];
    for (const p of l.paths) if (p.kind === "skirt" || p.kind === "brim" || p.kind === "support") paths.push({ ...p, tool: current });
    const order = [...used[i].filter((t) => t === current), ...used[i].filter((t) => t !== current)];
    const changesHere = order.filter((t, j) => (j === 0 ? t !== current : true)).length;
    const lines = (spacing: number) => hatch([tower], spacing, i % 2 ? 45 : -45);
    let c = 0;
    const towerRing: ToolPath = { kind: "tower", points: tower, closed: true };
    if (i <= lastChange && changesHere === 0) paths.push({ ...towerRing, tool: current }, ...lines(w * 4).map((seg) => ({ kind: "tower" as const, points: seg, closed: false, tool: current })));
    for (const t of order) {
      if (t !== current) {
        // Purge: this tool prints its share of a dense tower layer, flushing the previous colour.
        const dense = lines(w);
        paths.push({ ...towerRing, tool: t }, ...dense.filter((_, j) => j % changesHere === c).map((seg) => ({ kind: "tower" as const, points: seg, closed: false, tool: t })));
        c++; changes++; current = t;
      }
      for (const p of perTool[t].layers[i].paths) paths.push({ ...p, tool: t });
    }
    return { ...l, paths };
  });
  if (changes) issues.push({ severity: "info", message: `${regions.length} colours, ${changes} tool changes. Each change purges into a ${T} mm tower beside the part.` });
  return { layers, issues, size: base.size, offset: base.offset, tools: regions.map((r) => r.colour) };
}

export type GcodeResult = { gcode: string; seconds: number; filamentMm: number; grams: number; toolChanges?: number; colourChanges?: number; gramsByColour?: Record<string, number> };
const SPEED: Record<PathKind, number> = { "wall-outer": 0.6, "wall-inner": 0.9, skin: 0.9, infill: 1.2, support: 1.2, skirt: 0.9, brim: 0.9, tower: 1 };
/** Seconds a multi-material unit takes to unload one filament and load the next. */
export const TOOL_CHANGE_SECONDS = 25;

/** Marlin-flavour G-code (absolute XYZ, relative E) with ;LAYER and ;TYPE markers. */
export function toGcode(r: SliceResult, printer: PrinterProfile, s: SliceSettings, material: Material, name: string): GcodeResult {
  const m = MATERIALS[material];
  const nt = Math.round(s.nozzleTemp ?? m.nozzle), bt = Math.round(s.bedTemp ?? m.bed);
  const w = printer.nozzle * 1.125;
  const filArea = Math.PI * (printer.filament / 2) ** 2;
  const lines = [
    `; Generated by STEMBuild slicer for "${name.replace(/[\r\n;]/g, " ")}"`, `; Printer: ${printer.name}`, `; Material: ${material} ${nt}/${bt} °C`,
    `; Layer height ${s.layerHeight} mm, walls ${s.walls}, infill ${s.infill} %, supports ${s.supports ? "on" : "off"}, adhesion ${s.adhesion ?? "none"}, nozzle ${printer.nozzle} mm, filament ${printer.filament} mm`,
    "G21 ; millimetres", "G90 ; absolute positions", "M83 ; relative extrusion",
    `M140 S${bt}`, `M104 S${nt}`, `M190 S${bt} ; wait for bed`, `M109 S${nt} ; wait for nozzle`,
    "G28 ; home all axes", "G1 Z5 F3000", "G92 E0",
  ];
  const multi = !!r.tools && r.tools.length > 1;
  let colour = (multi ? r.tools![0] : s.colour) ?? "#ff7a1a";
  let tool = 0, toolChanges = 0, colourChanges = 0;
  const gramsByColour: Record<string, number> = {};
  lines.push(`;COLOUR:${colour}`);
  if (multi) lines.push("T0 ; first spool");
  const pending = multi ? [] : [...(s.colourChanges ?? [])].filter((c) => /^#[0-9a-fA-F]{6}$/.test(c.colour)).sort((a, b) => a.z - b.z);
  let x = 0, y = 0, z = 5, seconds = 0, filament = 0;
  const travelF = Math.min(printer.maxSpeed, 150) * 60;
  const move = (nx: number, ny: number, f: number, e?: number) => {
    const d = Math.hypot(nx - x, ny - y);
    seconds += d / (f / 60);
    lines.push(`G1 X${nx.toFixed(3)} Y${ny.toFixed(3)}${e !== undefined ? ` E${e.toFixed(5)}` : ""} F${Math.round(f)}`);
    x = nx; y = ny;
  };
  for (const layer of r.layers) {
    lines.push(`;LAYER:${layer.index}`, `G1 Z${layer.z.toFixed(3)} F600`);
    // Colour change by height: pause for the learner to swap spools (Marlin M600).
    while (pending.length && layer.z >= pending[0].z - 1e-6) {
      const next = pending.shift()!;
      if (next.colour.toLowerCase() === colour.toLowerCase()) continue;
      colour = next.colour.toLowerCase(); colourChanges++;
      lines.push(`;COLOUR:${colour}`, `M600 ; filament change: load ${colour}`);
    }
    seconds += Math.abs(layer.z - z) / 10; z = layer.z;
    if (layer.index === 1) lines.push(`M106 S${Math.round((m.fan / 100) * 255)} ; part fan`);
    let type = "";
    for (const p of layer.paths) {
      if (multi && (p.tool ?? 0) !== tool) {
        tool = p.tool ?? 0; colour = r.tools![tool]; toolChanges++; seconds += TOOL_CHANGE_SECONDS;
        lines.push("G1 E-2 F2400 ; retract before the change", `;COLOUR:${colour}`, `T${tool} ; tool change`);
        type = "";
      }
      if (p.kind !== type) { lines.push(`;TYPE:${p.kind}`); type = p.kind; }
      const pts = p.closed ? [...p.points, p.points[0]] : p.points;
      // Long travel: pull the filament back so it does not ooze, and push it back before printing.
      const retract = Math.hypot(pts[0][0] - x, pts[0][1] - y) > 2;
      if (retract) lines.push("G1 E-0.8 F2400 ; retract");
      move(pts[0][0], pts[0][1], travelF);
      if (retract) lines.push("G1 E0.8 F2400 ; unretract");
      const f = Math.min(printer.maxSpeed, s.speed * SPEED[p.kind] * (layer.index === 0 ? 0.5 : 1)) * 60;
      for (let i = 1; i < pts.length; i++) {
        // A segment that rounds to no movement would push plastic while standing still (a blob): skip it.
        if (pts[i][0].toFixed(3) === x.toFixed(3) && pts[i][1].toFixed(3) === y.toFixed(3)) continue;
        const d = Math.hypot(pts[i][0] - x, pts[i][1] - y);
        const e = (d * w * layer.height) / filArea;
        filament += e;
        gramsByColour[colour] = (gramsByColour[colour] ?? 0) + e * filArea / 1000 * m.density;
        move(pts[i][0], pts[i][1], f, e);
      }
    }
  }
  lines.push("M107 ; fan off", "G1 E-2 F2400", `G1 Z${Math.min(printer.height, z + 10).toFixed(2)} F600`, "M104 S0", "M140 S0", "G28 X Y", "M84 ; motors off", "; end", "");
  const grams = filament * filArea / 1000 * m.density;
  return { gcode: lines.join("\n"), seconds, filamentMm: filament, grams, toolChanges, colourChanges, gramsByColour };
}
