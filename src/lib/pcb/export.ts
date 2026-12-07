// Manufacturing outputs from a PcbDoc: Gerber RS-274X with X2 attributes (copper with poured
// zones, solder mask, paste, silkscreen, board profile), Excellon drill files (plated and
// unplated), BOM, pick-and-place positions and the project file, bundled in a zip.
// Output coordinates: mm, origin at the bottom-left of the board's bounding box, +y up.

import { LIB_BY_ID } from "./library";
import { allPads, bbox, flatten, outlineSegments, pointInPolygon, polyEdgeDist, type CuLayer, type PcbDoc, type PlacedPad, type Pt, type Side } from "./model";
import { connectivity, type Prim } from "./copper";
import { silkArt } from "./silk";

const n6 = (mm: number) => String(Math.round(mm * 1e6));
const d6 = (mm: number) => (Math.round(mm * 1e6) / 1e6).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");

class Gerber {
  private ap = new Map<string, number>();
  private macros: string[] = [];
  private rr = new Map<string, string>();
  private body: string[] = [];
  private cur = "";
  constructor(private origin: { x: number; y: number }) {}
  X = (x: number) => n6(x - this.origin.x);
  Y = (y: number) => n6(this.origin.y - y);
  private use(def: string) {
    if (!this.ap.has(def)) this.ap.set(def, 10 + this.ap.size);
    const code = `D${this.ap.get(def)}*`;
    if (code !== this.cur) { this.body.push(code); this.cur = code; }
  }
  circle(d: number) { this.use(`C,${d6(Math.max(0.001, d))}`); }
  flash(p: { x: number; y: number }) { this.body.push(`X${this.X(p.x)}Y${this.Y(p.y)}D03*`); }
  pad(p: { x: number; y: number; w: number; h: number; shape: string }, grow = 0) {
    const w = p.w + 2 * grow, h = p.h + 2 * grow;
    if (p.shape === "circle" || (p.shape !== "rect" && p.shape !== "roundrect" && Math.abs(w - h) < 1e-9)) this.circle(Math.min(w, h));
    else if (p.shape === "rect") this.use(`R,${d6(w)}X${d6(h)}`);
    else if (p.shape === "oval") this.use(`O,${d6(w)}X${d6(h)}`);
    else {
      // Rounded rectangle: an aperture macro of two rectangles and four corner circles (25 % corner ratio).
      const r = Math.min(w, h) * 0.25, k = `${d6(w)}x${d6(h)}`;
      let name = this.rr.get(k);
      if (!name) {
        name = `RR${this.rr.size}`;
        this.rr.set(k, name);
        this.macros.push(`%AM${name}*21,1,${d6(w - 2 * r)},${d6(h)},0,0,0*21,1,${d6(w)},${d6(h - 2 * r)},0,0,0*1,1,${d6(2 * r)},${d6(-(w / 2 - r))},${d6(-(h / 2 - r))}*1,1,${d6(2 * r)},${d6(w / 2 - r)},${d6(-(h / 2 - r))}*1,1,${d6(2 * r)},${d6(w / 2 - r)},${d6(h / 2 - r)}*1,1,${d6(2 * r)},${d6(-(w / 2 - r))},${d6(h / 2 - r)}*%`);
      }
      this.use(`${name}|${k}`);
    }
    this.flash(p);
  }
  stroke(pts: Pt[], w: number, closed = false) {
    if (pts.length < 2) { if (pts.length === 1) { this.circle(w); this.flash(pts[0]); } return; }
    this.circle(w);
    const all = closed ? [...pts, pts[0]] : pts;
    all.forEach((p, i) => this.body.push(`X${this.X(p.x)}Y${this.Y(p.y)}${i === 0 ? "D02" : "D01"}*`));
  }
  region(contours: Pt[][]) {
    this.body.push("G36*");
    for (const c of contours) { c.forEach((p, i) => this.body.push(`X${this.X(p.x)}Y${this.Y(p.y)}${i === 0 ? "D02" : "D01"}*`)); this.body.push(`X${this.X(c[0].x)}Y${this.Y(c[0].y)}D01*`); }
    this.body.push("G37*");
  }
  polarity(dark: boolean) { this.body.push(dark ? "%LPD*%" : "%LPC*%"); }
  arc(a: Pt, b: Pt, c: Pt, screenCcw: boolean) {
    // Flipping Y for Gerber mirrors the picture: counter-clockwise on screen is clockwise (G02) in the file.
    this.body.push(`X${this.X(a.x)}Y${this.Y(a.y)}D02*`, screenCcw ? "G02*" : "G03*", `X${this.X(b.x)}Y${this.Y(b.y)}I${n6(c.x - a.x)}J${n6(-(c.y - a.y))}D01*`, "G01*");
  }
  prim(p: Prim) {
    if (p.t === "circle") { this.circle(p.d); this.flash(p.c); }
    else if (p.t === "rect") this.pad({ ...p.c, w: p.w, h: p.h, shape: "rect" });
    else if (p.t === "obround") this.pad({ ...p.c, w: p.w, h: p.h, shape: "oval" });
    else if (p.t === "stroke") this.stroke(p.pts, p.w, p.closed);
    else this.region([p.pts]);
  }
  file(project: string, fn: string, polarity: "Positive" | "Negative" = "Positive") {
    const apDefs = [...this.ap].map(([def, code]) => `%ADD${code}${def.includes("|") ? def.split("|")[0] : def}*%`);
    return [
      "%TF.GenerationSoftware,STEMBuild,PCB Studio,2.0*%",
      `%TF.ProjectId,${project.replace(/[^\w-]/g, "_")},00000000-0000-0000-0000-000000000000,2*%`,
      "%TF.SameCoordinates,Original*%",
      `%TF.FileFunction,${fn}*%`,
      `%TF.FilePolarity,${polarity}*%`,
      "%FSLAX46Y46*%", "%MOMM*%", "G75*", ...this.macros, ...apDefs, "%LPD*%", "G01*", ...this.body, "M02*", "",
    ].join("\n");
  }
}

export function origin(doc: PcbDoc) {
  const b = bbox(flatten(doc.board.outline));
  return { x: b.minX, y: b.maxY };
}
const fileBase = (doc: PcbDoc) => (doc.name.trim().replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "board").slice(0, 40);

function copper(doc: PcbDoc, layer: CuLayer, pads: PlacedPad[], conn = connectivity(doc)) {
  const g = new Gerber(origin(doc));
  const edge = flatten(doc.board.outline);
  for (const zf of conn.zones.filter((z) => z.zone.layer === layer)) {
    g.polarity(true);
    g.region([zf.art.region]);
    g.polarity(false);
    // Clip to the board when the zone leaves it: clear between a box around the zone and the outline (keyhole contour).
    const leaves = zf.art.region.some((p) => !pointInPolygon(p, edge) && polyEdgeDist(p, edge) > 0.01);
    const b = bbox([...zf.art.region, ...edge]);
    const box = [{ x: b.minX - 1, y: b.minY - 1 }, { x: b.maxX + 1, y: b.minY - 1 }, { x: b.maxX + 1, y: b.maxY + 1 }, { x: b.minX - 1, y: b.maxY + 1 }];
    if (leaves) g.region([[...box, box[0], ...[...edge].reverse(), edge[edge.length - 1]]]);
    for (const p of zf.art.clear) g.prim(p);
    if (zf.art.spokes.length) {
      g.polarity(true);
      for (const p of zf.art.spokes) g.prim(p);
      g.polarity(false);
      for (const p of zf.art.clear) if (!(p.t !== "stroke" && p.t !== "poly" && zf.art.spokes.some((s) => s.t === "stroke" && Math.abs((s.pts[0].x + s.pts[1].x) / 2 - p.c.x) < 1e-6 && Math.abs((s.pts[0].y + s.pts[1].y) / 2 - p.c.y) < 1e-6))) g.prim(p);
    }
  }
  g.polarity(true);
  for (const t of doc.tracks.filter((t) => t.layer === layer)) g.stroke(t.pts, t.width);
  for (const p of pads.filter((p) => p.layers.includes(layer))) g.pad(p);
  for (const v of doc.vias) { g.circle(v.d); g.flash(v); }
  for (const h of doc.holes) if (h.plated && h.pad) { g.circle(h.pad); g.flash(h); }
  return g.file(doc.name, layer === "F.Cu" ? "Copper,L1,Top" : "Copper,L2,Bot");
}
function mask(doc: PcbDoc, side: Side, pads: PlacedPad[]) {
  const g = new Gerber(origin(doc)), e = doc.rules.maskExpansion;
  for (const p of pads.filter((p) => p.drill || p.side === side)) g.pad(p, e);
  for (const h of doc.holes) { g.circle((h.plated && h.pad ? h.pad : h.drill) + 2 * e); g.flash(h); }
  // Vias are tented (covered by solder mask), the usual default.
  return g.file(doc.name, `Soldermask,${side === "top" ? "Top" : "Bot"}`, "Negative");
}
function paste(doc: PcbDoc, side: Side, pads: PlacedPad[]) {
  const g = new Gerber(origin(doc));
  for (const p of pads.filter((p) => !p.drill && p.side === side)) g.pad(p);
  return g.file(doc.name, `Paste,${side === "top" ? "Top" : "Bot"}`);
}
function silk(doc: PcbDoc, side: Side) {
  const g = new Gerber(origin(doc));
  for (const grp of silkArt(doc, side)) for (const l of grp.lines) g.stroke(l, grp.width);
  return g.file(doc.name, `Legend,${side === "top" ? "Top" : "Bot"}`);
}
function profile(doc: PcbDoc) {
  const g = new Gerber(origin(doc));
  g.circle(0.05);
  for (const contour of [doc.board.outline, ...doc.board.cutouts]) for (const s of outlineSegments(contour)) {
    if (s.kind === "line") g.stroke([s.a, s.b], 0.05);
    else g.arc(s.a, s.b, s.c, s.ccw);
  }
  return g.file(doc.name, "Profile,NP");
}

export type DrillHole = { x: number; y: number; d: number };
export function drillHoles(doc: PcbDoc, plated: boolean): DrillHole[] {
  const pads = allPads(doc);
  return plated
    ? [...pads.filter((p) => p.drill).map((p) => ({ x: p.x, y: p.y, d: p.drill! })), ...doc.vias.map((v) => ({ x: v.x, y: v.y, d: v.drill })), ...doc.holes.filter((h) => h.plated).map((h) => ({ x: h.x, y: h.y, d: h.drill }))]
    : doc.holes.filter((h) => !h.plated).map((h) => ({ x: h.x, y: h.y, d: h.drill }));
}
export function excellon(doc: PcbDoc, plated: boolean) {
  const o = origin(doc);
  const holes = drillHoles(doc, plated);
  const sizes = [...new Set(holes.map((h) => h.d.toFixed(3)))].sort((a, b) => Number(a) - Number(b));
  const lines = ["M48", `; DRILL file {STEMBuild PCB Studio} ${plated ? "plated" : "non-plated"} holes`, `; #@! TF.FileFunction,${plated ? "Plated" : "NonPlated"},1,2,${plated ? "PTH" : "NPTH"}`, "; FORMAT={-:-/ absolute / metric / decimal}", "FMAT,2", "METRIC", ...sizes.map((s, i) => `T${i + 1}C${s}`), "M95", "G90", "G05"]; // M95 = end of header
  sizes.forEach((s, i) => {
    lines.push(`T${i + 1}`);
    for (const h of holes.filter((x) => x.d.toFixed(3) === s)) lines.push(`X${(h.x - o.x).toFixed(3)}Y${(o.y - h.y).toFixed(3)}`);
  });
  lines.push("M30", "");
  return lines.join("\n");
}

const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => { const s = String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n") + "\n";
export function bomCsv(doc: PcbDoc) {
  const groups = new Map<string, { refs: string[]; value: string; fp: string; ds: string; name: string }>();
  for (const p of doc.parts) {
    const lib = LIB_BY_ID[p.libId];
    if (!lib) continue;
    const k = `${p.value}|${lib.footprint.name}`;
    const g = groups.get(k) ?? { refs: [], value: p.value, fp: lib.footprint.name, ds: lib.datasheet, name: lib.name };
    g.refs.push(p.ref);
    groups.set(k, g);
  }
  const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  const rows = [...groups.values()].sort((a, b) => natural(a.refs.sort(natural)[0], b.refs.sort(natural)[0]));
  return csv([["Qty", "References", "Value", "Footprint", "Description", "Datasheet"], ...rows.map((g) => [g.refs.length, g.refs.join(" "), g.value, g.fp, g.name, g.ds])]);
}
export function positionCsv(doc: PcbDoc) {
  const o = origin(doc);
  const placed = doc.parts.filter((p) => p.pcb).sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
  return csv([["Ref", "Val", "Package", "PosX", "PosY", "Rot", "Side"], ...placed.map((p) => [p.ref, p.value, LIB_BY_ID[p.libId]?.footprint.name ?? "", (p.pcb!.x - o.x).toFixed(4), (o.y - p.pcb!.y).toFixed(4), ((360 - p.pcb!.rot) % 360).toFixed(1), p.pcb!.side])]);
}

export type OutFile = { name: string; content: string; what: string };
export function manufacturingFiles(doc: PcbDoc): OutFile[] {
  const n = fileBase(doc);
  const pads = allPads(doc);
  const conn = connectivity(doc);
  const usesBottom = doc.parts.some((p) => p.pcb?.side === "bottom");
  const files: OutFile[] = [
    { name: `${n}-F_Cu.gbr`, content: copper(doc, "F.Cu", pads, conn), what: "Top copper" },
    { name: `${n}-B_Cu.gbr`, content: copper(doc, "B.Cu", pads, conn), what: "Bottom copper" },
    { name: `${n}-F_Mask.gbr`, content: mask(doc, "top", pads), what: "Top solder mask (openings)" },
    { name: `${n}-B_Mask.gbr`, content: mask(doc, "bottom", pads), what: "Bottom solder mask (openings)" },
    { name: `${n}-F_Silkscreen.gbr`, content: silk(doc, "top"), what: "Top silkscreen" },
    { name: `${n}-B_Silkscreen.gbr`, content: silk(doc, "bottom"), what: "Bottom silkscreen" },
    { name: `${n}-F_Paste.gbr`, content: paste(doc, "top", pads), what: "Top solder paste (SMD stencil)" },
    ...(usesBottom ? [{ name: `${n}-B_Paste.gbr`, content: paste(doc, "bottom", pads), what: "Bottom solder paste" }] : []),
    { name: `${n}-Edge_Cuts.gbr`, content: profile(doc), what: "Board outline and cutouts" },
    { name: `${n}-PTH.drl`, content: excellon(doc, true), what: "Plated holes (Excellon)" },
    { name: `${n}-NPTH.drl`, content: excellon(doc, false), what: "Unplated holes (Excellon)" },
    { name: `${n}-BOM.csv`, content: bomCsv(doc), what: "Bill of materials" },
    { name: `${n}-pos.csv`, content: positionCsv(doc), what: "Component positions (pick and place)" },
    { name: `${n}.stembuild-pcb.json`, content: JSON.stringify(doc, null, 1), what: "PCB Studio project (open it again later)" },
  ];
  const b = bbox(flatten(doc.board.outline));
  files.push({ name: "README-fabrication.txt", what: "Fabrication notes", content: [
    `Board: ${doc.name}`, `Size: ${b.w.toFixed(2)} x ${b.h.toFixed(2)} mm, 2 layers, ${doc.board.thickness} mm FR-4, 1 oz copper`,
    `Solder mask: ${doc.board.maskColour}; finish: ${doc.board.finish}`, `Design rules used: ${doc.rules.name}`,
    "Files: Gerber RS-274X (X2), units mm, format 4.6; origin = bottom-left of the board outline's bounding box.",
    "Drill: Excellon, metric, decimal coordinates; plated and non-plated holes in separate files.",
    "Generated by STEMBuild PCB Studio. Check every file in your fab's Gerber viewer before ordering.", "",
  ].join("\n") });
  return files;
}

export { crc32, zip } from "@/lib/zip";
