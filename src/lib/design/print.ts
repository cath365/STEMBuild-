import { checkWatertight, mapVertices, meshBounds, placeOnBed, surfaceArea, triangleNormal, volume, type Mesh, type Vec3 } from "@/lib/design/mesh";

import { MATERIALS, PRINTERS, materialFit, printerName, type Kinematics } from "@/lib/design/printers";

export { MATERIALS, PRINTERS } from "@/lib/design/printers";
export type { Material, PrinterProfile, Technology } from "@/lib/design/printers";

/** Seconds a machine spends between layers (moving up, wiping, bed reversing): estimate. */
const LAYER_OVERHEAD_S: Record<Kinematics, number> = { bedslinger: 6, corexy: 4, gantry: 10, msla: 0, sls: 0 };
/** Multi-colour swaps: time and purged plastic per change (typical for AMS/IFS/CFS units): estimate. */
const COLOUR_CHANGE_S = 40;
const COLOUR_PURGE_G = 0.12;

export type PrintSettings = { printerId: string; materialId: string; layerHeight: number; infillPercent: number; wallMm: number; costPerKg?: number; colours?: number };

export type Orientation = { id: string; label: string; rotate: (p: Vec3) => Vec3 };

export const ORIENTATIONS: Orientation[] = [
  { id: "as-is", label: "As designed", rotate: (p) => p },
  { id: "x90", label: "On its side (front)", rotate: ([x, y, z]) => [x, -z, y] },
  { id: "x-90", label: "On its side (back)", rotate: ([x, y, z]) => [x, z, -y] },
  { id: "y90", label: "On its side (left)", rotate: ([x, y, z]) => [z, y, -x] },
  { id: "y-90", label: "On its side (right)", rotate: ([x, y, z]) => [-z, y, x] },
  { id: "x180", label: "Upside down", rotate: ([x, y, z]) => [x, -y, -z] },
];

export function orientMesh(mesh: Mesh, orientationId: string, spinDeg = 0): Mesh {
  const o = ORIENTATIONS.find((item) => item.id === orientationId) ?? ORIENTATIONS[0];
  const s = (spinDeg * Math.PI) / 180, c = Math.cos(s), n = Math.sin(s);
  return placeOnBed(mapVertices(mesh, (p) => { const [x, y, z] = o.rotate(p); return [x * c - y * n, x * n + y * c, z]; }));
}

export type Severity = "ok" | "warn" | "fail";
export type Finding = { severity: Severity; title: string; detail: string };

export type PrintReport = {
  colourChanges: number;
  size: Vec3;
  fits: boolean;
  /** Turning the part 90° on the bed makes it fit. */
  fitsRotated: boolean;
  volumeCm3: number;
  surfaceCm2: number;
  overhangCm2: number;
  overhangShare: number;
  bedContactCm2: number;
  watertight: boolean;
  layers: number;
  grams: number;
  hours: number;
  cost: number;
  findings: Finding[];
};

const OVERHANG_COS = Math.cos((45 * Math.PI) / 180);

export function analyseOverhangs(mesh: Mesh) {
  const { min } = meshBounds(mesh);
  let overhang = 0, bed = 0;
  const t = mesh.triangles;
  for (let i = 0; i < t.length; i += 9) {
    const { n, area } = triangleNormal(t, i);
    const lowest = Math.min(t[i + 2], t[i + 5], t[i + 8]);
    const highest = Math.max(t[i + 2], t[i + 5], t[i + 8]);
    if (n[2] < -0.99 && highest - min[2] < 0.05) bed += area;
    else if (n[2] < -OVERHANG_COS && lowest - min[2] > 0.2) overhang += area;
  }
  return { overhangMm2: overhang, bedMm2: bed };
}

/**
 * Print feasibility and estimates for a mesh already oriented and placed on the bed.
 * Estimates are deliberately simple (volume and layer based) and labelled as estimates;
 * the printer's own slicer gives the final figures.
 */
export function analysePrint(mesh: Mesh, settings: PrintSettings, minWallMm?: number): PrintReport {
  const printer = PRINTERS.find((p) => p.id === settings.printerId) ?? PRINTERS[1];
  const material = MATERIALS.find((m) => m.id === settings.materialId && m.technology === printer.technology) ?? MATERIALS.find((m) => m.technology === printer.technology)!;
  const colours = printer.technology === "FDM" ? Math.max(1, Math.round(settings.colours ?? 1)) : 1;
  const { size } = meshBounds(mesh);
  const vol = volume(mesh), surf = surfaceArea(mesh);
  const { overhangMm2, bedMm2 } = analyseOverhangs(mesh);
  const tight = checkWatertight(mesh);
  const margin = 2; // mm clearance from the bed edges
  const fits = size[0] <= printer.volume[0] - margin && size[1] <= printer.volume[1] - margin && size[2] <= printer.volume[2];
  const fitsRotated = !fits && size[1] <= printer.volume[0] - margin && size[0] <= printer.volume[1] - margin && size[2] <= printer.volume[2];
  const layerHeight = printer.layerHeights.includes(settings.layerHeight) ? settings.layerHeight : printer.layerHeights[Math.min(1, printer.layerHeights.length - 1)];
  const layers = Math.max(1, Math.ceil(size[2] / layerHeight));

  // Material actually used. FDM prints solid walls plus partial infill inside.
  let usedMm3 = vol;
  if (printer.technology === "FDM") {
    const shell = Math.min(vol, surf * Math.max(0.4, settings.wallMm));
    usedMm3 = shell + Math.max(0, vol - shell) * Math.min(1, Math.max(0, settings.infillPercent / 100));
  }
  const supportMm3 = printer.technology === "SLS" ? 0 : overhangMm2 * Math.min(size[2], 30) * 0.15;
  const colourChanges = colours > 1 ? layers * (colours - 1) : 0;
  const purgeG = colourChanges * COLOUR_PURGE_G;
  const grams = ((usedMm3 + supportMm3) / 1000) * material.density * (printer.technology === "RESIN" ? 1.1 : 1) + purgeG;

  let hours: number;
  if (printer.technology === "FDM") hours = ((usedMm3 + supportMm3) / (printer.flowEstimate ?? 12) + layers * LAYER_OVERHEAD_S[printer.kinematics] + colourChanges * COLOUR_CHANGE_S) / 3600 + 0.1;
  else if (printer.technology === "RESIN") hours = (layers * (printer.secondsPerLayer ?? 6)) / 3600 + 0.1;
  else hours = size[2] / (printer.mmPerHour ?? 20) + 2; // SLS: plus warm-up; cooling takes about as long again
  const cost = (grams / 1000) * (settings.costPerKg ?? material.costPerKg);

  const findings: Finding[] = [];
  if (!tight.watertight) findings.push({ severity: "fail", title: "The model has gaps in its surface", detail: `${tight.openEdges + tight.badEdges} edges are not closed. A slicer cannot tell inside from outside. Repair it in your CAD program or a mesh-repair tool, then import it again.` });
  const fit = materialFit(printer, material);
  if (fit.severity !== "ok") findings.push({ severity: fit.severity, title: `${material.name} on the ${printerName(printer)}`, detail: fit.reasons.join(" ") });
  else if (fit.reasons.length) findings.push({ severity: "ok", title: `${material.name} suits this printer`, detail: fit.reasons.join(" ") });
  if (colours > printer.maxColours) findings.push({ severity: "fail", title: `${colours} colours, but this printer holds ${printer.maxColours}`, detail: printer.maxColours > 1 ? `Its ${printer.colourSystem} switches between up to ${printer.maxColours} spools.` : "It prints one colour; you would have to pause and swap the spool by hand at each colour change." });
  else if (colours > 1) findings.push({ severity: "ok", title: `${colours}-colour print with the ${printer.colourSystem}`, detail: `About ${colourChanges.toLocaleString()} colour changes (if every layer uses every colour), adding roughly ${(colourChanges * COLOUR_CHANGE_S / 3600).toFixed(1)} h and ${purgeG.toFixed(0)} g of purged plastic. Estimates; the slicer optimises this.` });
  if (printer.kinematics === "bedslinger" && size[2] > 100 && size[2] / Math.max(1, Math.min(size[0], size[1])) > 3) findings.push({ severity: "warn", title: "Tall, thin part on a moving bed", detail: "On a bed-slinger the bed slides back and forth, so a tall narrow part sways and can snap off. Print slower, add a brim, or use a core-XY printer." });
  if (printer.kinematics === "gantry" && size[0] < 200 && size[1] < 200 && size[2] < 200) findings.push({ severity: "warn", title: "A small part on a giant machine", detail: "It will work, but a desktop printer heats up faster and wastes less energy for parts this size." });
  if (fits) findings.push({ severity: "ok", title: `Fits on the ${printerName(printer)}`, detail: `Part ${fmt(size[0])} × ${fmt(size[1])} × ${fmt(size[2])} mm; build area ${printer.volume.join(" × ")} mm.` });
  else if (fitsRotated) findings.push({ severity: "warn", title: "Fits only if turned 90° on the bed", detail: "Use the spin control to rotate it a quarter turn." });
  else findings.push({ severity: "fail", title: "Too big for this printer", detail: `Part ${fmt(size[0])} × ${fmt(size[1])} × ${fmt(size[2])} mm but the build area is ${printer.volume.join(" × ")} mm. Try another orientation, a larger printer, or split the part into pieces.` });

  const share = surf > 0 ? overhangMm2 / surf : 0;
  if (printer.technology === "SLS") findings.push({ severity: "ok", title: "No supports needed", detail: "Loose powder holds the part while it prints." });
  else if (overhangMm2 < 50) findings.push({ severity: "ok", title: "Little or no support needed", detail: "No large surfaces face downward more than 45°." });
  else findings.push({ severity: share > 0.15 ? "warn" : "ok", title: `Needs supports under ${fmt(overhangMm2 / 100)} cm² of overhang`, detail: share > 0.15 ? "A lot of the surface hangs in the air. Try another orientation so a flat face sits on the bed." : "Turn on supports in the slicer for the downward-facing areas." });

  if (printer.technology === "FDM" && bedMm2 < 100 && size[2] > 20) findings.push({ severity: "warn", title: "Small contact with the bed", detail: `Only ${fmt(bedMm2 / 100)} cm² touches the bed for a ${fmt(size[2])} mm tall part. It may break loose; add a brim or lay it on a flatter side.` });
  if (printer.technology === "RESIN") findings.push({ severity: "warn", title: "Resin safety and timing", detail: "A resin printer cures a whole layer at once, so time depends only on height: fill the plate with copies for free. "+ "Wear nitrile gloves and eye protection, work with ventilation, wash in IPA and cure under UV. An adult should supervise." });
  if (["abs", "asa", "pc"].includes(material.id)) findings.push({ severity: "warn", title: `${material.name} releases fumes`, detail: "Ventilate the room; enclosed printers with a carbon filter reduce the smell." });
  if (printer.technology === "SLS") findings.push({ severity: "ok", title: "Plan for cooling", detail: "SLS parts cool inside the powder for about as long as they printed before they can be taken out." });

  if (minWallMm !== undefined && Number.isFinite(minWallMm)) {
    const minimum = printer.minFeature * 2;
    if (minWallMm < printer.minFeature) findings.push({ severity: "fail", title: `A section is only ${fmt(minWallMm)} mm wide`, detail: `This printer cannot make features under about ${printer.minFeature} mm. Widen it to at least ${fmt(minimum)} mm.` });
    else if (minWallMm < minimum) findings.push({ severity: "warn", title: `Thin section of ${fmt(minWallMm)} mm`, detail: `It will print but be weak. Aim for ${fmt(minimum)} mm or more.` });
    else findings.push({ severity: "ok", title: "Walls are thick enough", detail: `Narrowest section ${fmt(minWallMm)} mm.` });
  }

  return { colourChanges, size, fits, fitsRotated, volumeCm3: vol / 1000, surfaceCm2: surf / 100, overhangCm2: overhangMm2 / 100, overhangShare: share, bedContactCm2: bedMm2 / 100, watertight: tight.watertight, layers, grams, hours, cost, findings };
}

/** Pick the orientation that fits with the least support material, then the lowest height. */
export function bestOrientation(mesh: Mesh, settings: PrintSettings): { orientationId: string; spin: number } {
  let best = { orientationId: "as-is", spin: 0, score: Infinity };
  for (const o of ORIENTATIONS) for (const spin of [0, 90]) {
    const placed = orientMesh(mesh, o.id, spin);
    const report = analysePrint(placed, settings);
    const score = (report.fits ? 0 : 1e9) + report.overhangCm2 * 10 + report.size[2] - report.bedContactCm2;
    if (score < best.score) best = { orientationId: o.id, spin, score };
  }
  return { orientationId: best.orientationId, spin: best.spin };
}

function fmt(n: number) { return n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2); }
