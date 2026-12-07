// Gerber RS-274X (with X2 file attributes) and Excellon drill export: the files PCB fabs and CAM
// software actually consume. Coordinates are written in mm, format 4.6, with Y flipped so the
// board's bottom-left corner is the origin as Gerber expects.

import { FOOTPRINTS, placedPads, type Layer, type Layout, type PcbProject } from "./pcb";

export const MASK_EXPANSION = 0.05;

const fmt = (mm: number) => String(Math.round(mm * 1e6));
const num = (mm: number) => mm.toFixed(6);

class Apertures {
  private codes = new Map<string, number>();
  private next = 10;
  code(def: string) {
    if (!this.codes.has(def)) this.codes.set(def, this.next++);
    return this.codes.get(def)!;
  }
  header() {
    return [...this.codes].map(([def, code]) => `%ADD${code}${def}*%`);
  }
}

type FileFunction = { fn: string; polarity?: "Positive" | "Negative" };

function gerberFile(project: PcbProject, func: FileFunction, draw: (ap: Apertures, flipY: (y: number) => number) => string[]) {
  const ap = new Apertures();
  const flipY = (y: number) => project.layout.board.h - y;
  const body = draw(ap, flipY);
  return [
    "%TF.GenerationSoftware,STEMBuild,PCB Lab,1.0*%",
    `%TF.ProjectId,${project.id},00000000-0000-0000-0000-000000000000,1*%`,
    `%TF.FileFunction,${func.fn}*%`,
    `%TF.FilePolarity,${func.polarity ?? "Positive"}*%`,
    "%FSLAX46Y46*%",
    "%MOMM*%",
    "%LPD*%",
    "G01*",
    ...ap.header(),
    ...body,
    "M02*",
    "",
  ].join("\n");
}

function padFlashes(layout: Layout, layer: Layer, expand: number, ap: Apertures, flipY: (y: number) => number) {
  const out: string[] = [];
  for (const pad of placedPads(layout)) {
    if (!pad.layers.includes(layer)) continue;
    const w = pad.w + 2 * expand, h = pad.h + 2 * expand;
    const def = pad.shape === "rect" ? `R,${num(w)}X${num(h)}` : pad.shape === "oval" && w !== h ? `O,${num(w)}X${num(h)}` : `C,${num(Math.min(w, h))}`;
    out.push(`D${ap.code(def)}*`, `X${fmt(pad.x)}Y${fmt(flipY(pad.y))}D03*`);
  }
  return out;
}

function copper(project: PcbProject, layer: Layer) {
  const index = layer === "F.Cu" ? "L1,Top" : "L2,Bot";
  return gerberFile(project, { fn: `Copper,${index}` }, (ap, flipY) => {
    const out = padFlashes(project.layout, layer, 0, ap, flipY);
    for (const via of project.layout.vias) out.push(`D${ap.code(`C,${num(via.diameter)}`)}*`, `X${fmt(via.x)}Y${fmt(flipY(via.y))}D03*`);
    for (const track of project.layout.tracks.filter((t) => t.layer === layer && t.points.length > 1)) {
      out.push(`D${ap.code(`C,${num(track.width)}`)}*`);
      track.points.forEach((p, i) => out.push(`X${fmt(p.x)}Y${fmt(flipY(p.y))}${i === 0 ? "D02" : "D01"}*`));
    }
    return out;
  });
}

function mask(project: PcbProject, layer: Layer) {
  // Vias are tented (covered by mask), the usual default.
  return gerberFile(project, { fn: `Soldermask,${layer === "F.Cu" ? "Top" : "Bot"}`, polarity: "Negative" }, (ap, flipY) => padFlashes(project.layout, layer, MASK_EXPANSION, ap, flipY));
}

function silkscreen(project: PcbProject) {
  return gerberFile(project, { fn: "Legend,Top" }, (ap, flipY) => {
    const out = [`D${ap.code(`C,${num(0.15)}`)}*`];
    for (const p of project.layout.parts) {
      const fp = FOOTPRINTS[p.footprint];
      const swap = p.rot === 90 || p.rot === 270;
      const w = (swap ? fp.body.h : fp.body.w) / 2, h = (swap ? fp.body.w : fp.body.h) / 2;
      const corners = [[p.x - w, p.y - h], [p.x + w, p.y - h], [p.x + w, p.y + h], [p.x - w, p.y + h], [p.x - w, p.y - h]];
      corners.forEach(([x, y], i) => out.push(`X${fmt(x)}Y${fmt(flipY(y))}${i === 0 ? "D02" : "D01"}*`));
    }
    return out;
  });
}

function edgeCuts(project: PcbProject) {
  const { w, h } = project.layout.board;
  return gerberFile(project, { fn: "Profile,NP" }, (ap) => {
    const out = [`D${ap.code(`C,${num(0.1)}`)}*`];
    [[0, 0], [w, 0], [w, h], [0, h], [0, 0]].forEach(([x, y], i) => out.push(`X${fmt(x)}Y${fmt(y)}${i === 0 ? "D02" : "D01"}*`));
    return out;
  });
}

/** Excellon drill file: plated holes for through-hole pads and vias. */
export function excellon(project: PcbProject) {
  const flipY = (y: number) => project.layout.board.h - y;
  const holes = [
    ...placedPads(project.layout).filter((p) => p.drill).map((p) => ({ d: p.drill!, x: p.x, y: p.y })),
    ...project.layout.vias.map((v) => ({ d: v.drill, x: v.x, y: v.y })),
  ];
  const sizes = [...new Set(holes.map((h) => h.d.toFixed(3)))].sort((a, b) => Number(a) - Number(b));
  const lines = ["M48", "; DRILL file {STEMBuild PCB Lab} plated through holes", "; FORMAT={-:-/ absolute / metric / decimal}", "FMAT,2", "METRIC", ...sizes.map((s, i) => `T${i + 1}C${s}`), "%", "G90", "G05"];
  sizes.forEach((s, i) => {
    lines.push(`T${i + 1}`);
    for (const h of holes.filter((x) => x.d.toFixed(3) === s)) lines.push(`X${h.x.toFixed(3)}Y${flipY(h.y).toFixed(3)}`);
  });
  lines.push("T0", "M30", "");
  return lines.join("\n");
}

export type FabFile = { name: string; content: string; what: string };

/** Every file a fab needs, named in the common <project>-<layer> convention. */
export function fabricationFiles(project: PcbProject): FabFile[] {
  const n = project.id;
  return [
    { name: `${n}-F_Cu.gbr`, content: copper(project, "F.Cu"), what: "Top copper" },
    { name: `${n}-B_Cu.gbr`, content: copper(project, "B.Cu"), what: "Bottom copper" },
    { name: `${n}-F_Mask.gbr`, content: mask(project, "F.Cu"), what: "Top solder mask (openings)" },
    { name: `${n}-B_Mask.gbr`, content: mask(project, "B.Cu"), what: "Bottom solder mask (openings)" },
    { name: `${n}-F_Silkscreen.gbr`, content: silkscreen(project), what: "Top silkscreen (part outlines)" },
    { name: `${n}-Edge_Cuts.gbr`, content: edgeCuts(project), what: "Board outline" },
    { name: `${n}.drl`, content: excellon(project), what: "Drill holes (Excellon)" },
  ];
}
