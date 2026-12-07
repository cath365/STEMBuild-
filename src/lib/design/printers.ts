import type { Vec3 } from "@/lib/design/mesh";

/**
 * Real 3D printers and how they physically work.
 *
 * Figures come from the manufacturers' published specifications (checked December 2026, see
 * `sources`). Where sources disagreed we used the more conservative figure. Fields marked
 * "estimate" (practical flow, colour-change time) are typical values for that class of machine,
 * not manufacturer specs, and are labelled as estimates in the interface.
 */

export type Technology = "FDM" | "RESIN" | "SLS";

/**
 * How the machine moves, which changes what it is good at:
 * - bedslinger: the bed slides back and forth (Y); tall thin parts wobble, speed is limited by the moving bed.
 * - corexy: the bed only moves down; the head flies in X/Y. Faster and steadier for tall parts.
 * - gantry: a large frame where the whole gantry rises; for very big parts.
 * - msla: a screen cures a whole resin layer at once; the plate lifts the part out of the vat.
 * - sls: a laser fuses nylon powder; the powder supports the part, so no supports are needed.
 */
export type Kinematics = "bedslinger" | "corexy" | "gantry" | "msla" | "sls";

export type Enclosure = "open" | "enclosed" | "heated";

export type PrinterProfile = {
  id: string;
  brand: string;
  model: string;
  technology: Technology;
  kinematics: Kinematics;
  /** Build volume, mm (x, y, z). */
  volume: Vec3;
  enclosure: Enclosure;
  /** °C; null when not confirmed by the manufacturer. */
  maxNozzleC: number | null;
  maxBedC: number | null;
  maxChamberC?: number;
  hardenedNozzle: boolean;
  /** Feeding path: direct drive handles flexible filament best. */
  directDrive?: boolean;
  /** Manufacturer max speed, mm/s (FDM). */
  maxSpeed?: number;
  /** Practical volumetric flow for normal-quality prints, mm³/s (estimate). */
  flowEstimate?: number;
  /** Most filaments the machine can switch between automatically, with its add-on unit. */
  maxColours: number;
  colourSystem?: string;
  nozzleMm?: number;
  layerHeights: number[];
  /** Smallest feature it reliably prints, mm. */
  minFeature: number;
  /** Resin: seconds per layer under normal settings. SLS: build height per hour (estimate). */
  secondsPerLayer?: number;
  mmPerHour?: number;
  description: string;
  goodFor: string;
  limits: string;
  sources: string[];
};

export const PRINTERS: PrinterProfile[] = [
  {
    id: "bambu-a1-mini", brand: "Bambu Lab", model: "A1 mini", technology: "FDM", kinematics: "bedslinger", volume: [180, 180, 180], enclosure: "open",
    maxNozzleC: 300, maxBedC: 80, hardenedNozzle: false, directDrive: true, maxSpeed: 500, flowEstimate: 18, maxColours: 4, colourSystem: "AMS lite", nozzleMm: 0.4,
    layerHeights: [0.08, 0.12, 0.2, 0.28], minFeature: 0.4,
    description: "Small, quiet bed-slinger. The bed slides back and forth under the nozzle. Popular first printer in schools.",
    goodFor: "Small models, keychains, gears, multi-colour prints up to 18 cm",
    limits: "Open frame and 80 °C bed: not for ABS, ASA or PC. Stainless nozzle: no carbon-fibre filaments.",
    sources: ["https://bambulab.com/en/a1-mini/tech-specs"],
  },
  {
    id: "bambu-a1", brand: "Bambu Lab", model: "A1", technology: "FDM", kinematics: "bedslinger", volume: [256, 256, 256], enclosure: "open",
    maxNozzleC: 300, maxBedC: 100, hardenedNozzle: false, directDrive: true, maxSpeed: 500, flowEstimate: 20, maxColours: 4, colourSystem: "AMS lite", nozzleMm: 0.4,
    layerHeights: [0.08, 0.12, 0.2, 0.28], minFeature: 0.4,
    description: "Full-size version of the A1 mini: a fast bed-slinger with a 25 cm build cube.",
    goodFor: "Drone frames, robot chassis, multi-colour models",
    limits: "Open frame: ABS/ASA warp on large parts. Stainless nozzle: no carbon-fibre filaments.",
    sources: ["https://cdn.shopify.com/s/files/1/0635/8247/0318/files/A1_Spec_EN_1.pdf"],
  },
  {
    id: "ender-3-v3-se", brand: "Creality", model: "Ender-3 V3 SE", technology: "FDM", kinematics: "bedslinger", volume: [220, 220, 250], enclosure: "open",
    maxNozzleC: 260, maxBedC: 100, hardenedNozzle: false, directDrive: true, maxSpeed: 250, flowEstimate: 12, maxColours: 1, nozzleMm: 0.4,
    layerHeights: [0.12, 0.2, 0.28], minFeature: 0.4,
    description: "Low-cost bed-slinger. Typical print speed 180 mm/s, up to 250 mm/s.",
    goodFor: "Learning to print, PLA and PETG parts on a budget",
    limits: "260 °C nozzle: no PC or nylon. One colour only. Open frame.",
    sources: ["https://www.creality.com/support/creality-ender-3-v3-se"],
  },
  {
    id: "prusa-mk4s", brand: "Prusa Research", model: "Original Prusa MK4S", technology: "FDM", kinematics: "bedslinger", volume: [250, 210, 220], enclosure: "open",
    maxNozzleC: 290, maxBedC: 120, hardenedNozzle: false, directDrive: true, flowEstimate: 20, maxColours: 1, nozzleMm: 0.4,
    layerHeights: [0.1, 0.15, 0.2, 0.3], minFeature: 0.4,
    description: "Reliable bed-slinger known for consistent quality. Hot 120 °C bed.",
    goodFor: "Precise functional parts in PLA, PETG, ASA (small), flexible TPU",
    limits: "Open frame: large ABS/ASA/PC parts warp. Standard nozzle: no carbon fibre unless swapped for a hardened one.",
    sources: ["https://www.ifixit.com/Device/Prusa_MK4S"],
  },
  {
    id: "flashforge-ad5x", brand: "Flashforge", model: "AD5X", technology: "FDM", kinematics: "corexy", volume: [220, 220, 220], enclosure: "open",
    maxNozzleC: 300, maxBedC: 110, hardenedNozzle: false, directDrive: true, maxSpeed: 600, flowEstimate: 22, maxColours: 4, colourSystem: "IFS (4 spools)", nozzleMm: 0.4,
    layerHeights: [0.1, 0.2, 0.3, 0.4], minFeature: 0.4,
    description: "Open-frame core-XY: the bed only moves down while the head moves fast in X and Y. Four-spool colour system at the side.",
    goodFor: "Fast multi-colour models (like the house in the photo), PLA/PETG/TPU parts",
    limits: "Open frame: not ideal for large ABS/ASA. 600 mm/s is travel speed; normal printing is around 300 mm/s.",
    sources: ["https://wiki.flashforge.com/en/ad5x/manual/intro", "https://www.matterhackers.com/store/l/flashforge-ad5x-multicolor-highspeed-3d-printer/sk/MQKCYG28"],
  },
  {
    id: "bambu-p1s", brand: "Bambu Lab", model: "P1S", technology: "FDM", kinematics: "corexy", volume: [256, 256, 256], enclosure: "enclosed",
    maxNozzleC: 300, maxBedC: 100, hardenedNozzle: false, directDrive: true, maxSpeed: 500, flowEstimate: 25, maxColours: 16, colourSystem: "AMS (4 spools each, up to 4 units)", nozzleMm: 0.4,
    layerHeights: [0.08, 0.12, 0.2, 0.28], minFeature: 0.4,
    description: "Enclosed core-XY. The closed box keeps the heat in, so ABS and ASA print without warping.",
    goodFor: "Strong ABS/ASA parts, drone frames, enclosures, multi-colour",
    limits: "Stainless steel nozzle: swap to hardened steel before carbon-fibre filament. Chamber is not actively heated.",
    sources: ["https://bambulab.com/en-gb/p1", "https://wiki.bambulab.com/en/p1/manual/faq"],
  },
  {
    id: "bambu-x1c", brand: "Bambu Lab", model: "X1 Carbon", technology: "FDM", kinematics: "corexy", volume: [256, 256, 256], enclosure: "enclosed",
    maxNozzleC: 300, maxBedC: 110, hardenedNozzle: true, directDrive: true, flowEstimate: 25, maxColours: 16, colourSystem: "AMS (up to 4 units)", nozzleMm: 0.4,
    layerHeights: [0.08, 0.12, 0.2, 0.28], minFeature: 0.4,
    description: "Enclosed core-XY with a hardened steel nozzle and gears, made for engineering filaments.",
    goodFor: "Carbon-fibre nylon drone arms, PC, ABS/ASA, multi-colour",
    limits: "Bed is 110 °C on 220 V mains (120 °C on 110 V).",
    sources: ["https://bambulab.com/en-ca/x1"],
  },
  {
    id: "creality-k2-plus", brand: "Creality", model: "K2 Plus", technology: "FDM", kinematics: "corexy", volume: [350, 350, 350], enclosure: "heated",
    maxNozzleC: 350, maxBedC: 120, maxChamberC: 60, hardenedNozzle: false, directDrive: true, maxSpeed: 600, flowEstimate: 30, maxColours: 16, colourSystem: "CFS (4 spools each, up to 4 units)", nozzleMm: 0.4,
    layerHeights: [0.1, 0.2, 0.3], minFeature: 0.4,
    description: "Large enclosed core-XY with an actively heated chamber (up to 60 °C) and a 350 °C nozzle.",
    goodFor: "Big strong parts in ABS, ASA, PC and nylon; large multi-colour prints",
    limits: "Fit a hardened nozzle before abrasive (carbon or glass fibre) filament.",
    sources: ["https://www.creality.com/products/k2-series-3d-printer", "https://www.creality.com/support/creality-k2-plus-cfs-combo"],
  },
  {
    id: "elegoo-giga", brand: "Elegoo", model: "OrangeStorm Giga", technology: "FDM", kinematics: "gantry", volume: [800, 800, 1000], enclosure: "open",
    maxNozzleC: 300, maxBedC: null, hardenedNozzle: false, directDrive: true, flowEstimate: 30, maxColours: 1, nozzleMm: 0.4,
    layerHeights: [0.2, 0.3], minFeature: 0.4,
    description: "Workshop-sized flying-gantry printer: the bed stays still and the whole gantry rises. Build volume 80 × 80 × 100 cm.",
    goodFor: "Life-size sculptures, furniture parts, full-size prototypes in one piece",
    limits: "Open frame: PLA/PETG only for big parts. Very long print times; check the room has space and power.",
    sources: ["https://www.tomshardware.com/3d-printing/elegoo-orange-storm-giga-review", "https://us.elegoo.com/products/orangestorm-giga"],
  },
  {
    id: "elegoo-saturn-4-ultra-16k", brand: "Elegoo", model: "Saturn 4 Ultra 16K", technology: "RESIN", kinematics: "msla", volume: [211.68, 118.37, 220], enclosure: "enclosed",
    maxNozzleC: null, maxBedC: null, hardenedNozzle: false, maxColours: 1,
    layerHeights: [0.03, 0.05, 0.1], minFeature: 0.15, secondsPerLayer: 5.5,
    description: "Resin printer: a 16K screen cures a whole layer of liquid resin at once, so one part or a full plate takes the same time.",
    goodFor: "Tiny detailed parts: miniatures, gears, jewellery, dental-style models",
    limits: "Brittle compared with FDM. Needs gloves, ventilation, washing and UV curing.",
    sources: ["https://www.elegoo.com/pages/elegoo-saturn-4-ultra", "https://www.fabbaloo.com/news/elegoo-launches-saturn-4-ultra-16k-high-resolution-resin-printing-at-150mm-hour"],
  },
  {
    id: "formlabs-form-4", brand: "Formlabs", model: "Form 4", technology: "RESIN", kinematics: "msla", volume: [200, 125, 210], enclosure: "enclosed",
    maxNozzleC: null, maxBedC: null, hardenedNozzle: false, maxColours: 1,
    layerHeights: [0.025, 0.05, 0.1, 0.2], minFeature: 0.15, secondsPerLayer: 4,
    description: "Professional resin printer with a wide range of engineering resins.",
    goodFor: "Accurate professional prototypes, dental and medical models, fine detail",
    limits: "Uses Formlabs resin cartridges. Resin safety handling applies.",
    sources: ["https://formlabs.com/uk/compare/3d-printers/", "https://formlabs.com/uk/blog/technology-behind-form-4/"],
  },
  {
    id: "formlabs-fuse-1-30w", brand: "Formlabs", model: "Fuse 1+ 30W", technology: "SLS", kinematics: "sls", volume: [165, 165, 300], enclosure: "heated",
    maxNozzleC: null, maxBedC: null, hardenedNozzle: false, maxColours: 1,
    layerHeights: [0.11], minFeature: 0.7, mmPerHour: 21,
    description: "Powder-bed printer: a laser fuses nylon powder layer by layer. Loose powder holds the part, so no supports are needed.",
    goodFor: "Strong nylon parts, snap fits, moving assemblies printed in one piece",
    limits: "Industrial machine for labs and print services. Powder handling needs a sieving station and dust control.",
    sources: ["https://formlabs.com/3d-printers/fuse-1/tech-specs/"],
  },
];

export type Material = {
  id: string;
  name: string;
  technology: Technology;
  /** g/cm³ */
  density: number;
  /** Price per kg (or per litre of resin) in the user's currency; editable. */
  costPerKg: number;
  /** Softening temperature of the finished part, °C. */
  maxTempC: number;
  strength: string;
  /** Rough strength of a printed part, MPa (well below the plastic's datasheet value). */
  printedStrengthMPa: number;
  /** FDM printing requirements. */
  nozzleC?: number;
  bedC?: number;
  enclosure?: "no" | "recommended" | "needed";
  abrasive?: boolean;
  flexible?: boolean;
  notes: string;
};

export const MATERIALS: Material[] = [
  { id: "pla", name: "PLA", technology: "FDM", density: 1.24, costPerKg: 20, maxTempC: 55, strength: "Stiff, brittle on impact", printedStrengthMPa: 35, nozzleC: 210, bedC: 60, enclosure: "no", notes: "Easiest to print. Softens in a hot car or near motors. On enclosed printers, open the door or lid for PLA." },
  { id: "petg", name: "PETG", technology: "FDM", density: 1.27, costPerKg: 22, maxTempC: 75, strength: "Tough, slightly flexible", printedStrengthMPa: 30, nozzleC: 240, bedC: 80, enclosure: "no", notes: "Good all-round functional plastic; survives impacts better than PLA." },
  { id: "tpu", name: "TPU 95A (flexible)", technology: "FDM", density: 1.21, costPerKg: 30, maxTempC: 60, strength: "Rubbery, very impact resistant", printedStrengthMPa: 8, nozzleC: 225, bedC: 45, enclosure: "no", flexible: true, notes: "For tyres, bumpers and prop guards. Print slowly and feed it directly, not through a multi-colour unit." },
  { id: "abs", name: "ABS", technology: "FDM", density: 1.04, costPerKg: 22, maxTempC: 95, strength: "Tough, heat resistant", printedStrengthMPa: 28, nozzleC: 255, bedC: 100, enclosure: "needed", notes: "Shrinks as it cools: warps and cracks without an enclosure. Gives off fumes; ventilate the room." },
  { id: "asa", name: "ASA", technology: "FDM", density: 1.07, costPerKg: 28, maxTempC: 95, strength: "Tough, UV resistant", printedStrengthMPa: 28, nozzleC: 260, bedC: 100, enclosure: "needed", notes: "Like ABS but survives sunlight; good for outdoor parts. Needs an enclosure." },
  { id: "pc", name: "Polycarbonate (PC)", technology: "FDM", density: 1.2, costPerKg: 35, maxTempC: 115, strength: "Very tough, heat resistant", printedStrengthMPa: 45, nozzleC: 280, bedC: 110, enclosure: "needed", notes: "Strong and heat resistant but warps badly; a heated chamber helps a lot." },
  { id: "pa-cf", name: "Carbon-fibre nylon (PA-CF)", technology: "FDM", density: 1.15, costPerKg: 60, maxTempC: 150, strength: "Very stiff and strong", printedStrengthMPa: 60, nozzleC: 290, bedC: 100, enclosure: "needed", abrasive: true, notes: "Top choice for drone arms. Carbon fibres wear out brass and stainless nozzles in hours: use hardened steel. Keep the spool dry." },
  { id: "resin-standard", name: "Standard resin", technology: "RESIN", density: 1.12, costPerKg: 35, maxTempC: 50, strength: "Hard, brittle", printedStrengthMPa: 35, notes: "Fine detail. Wear gloves; uncured resin irritates skin. Wash in IPA and cure under UV." },
  { id: "resin-tough", name: "Tough (ABS-like) resin", technology: "RESIN", density: 1.13, costPerKg: 50, maxTempC: 60, strength: "Less brittle than standard", printedStrengthMPa: 32, notes: "Better for clips and functional parts. Same safety handling as standard resin." },
  { id: "pa12", name: "Nylon PA12 powder", technology: "SLS", density: 1.01, costPerKg: 90, maxTempC: 150, strength: "Strong, slightly flexible", printedStrengthMPa: 40, notes: "Unfused powder is sieved and reused. Wear a mask when handling powder." },
];

export const printerName = (p: PrinterProfile) => `${p.brand} ${p.model}`;
export const printerById = (id: string) => PRINTERS.find((p) => p.id === id);
export const materialById = (id: string) => MATERIALS.find((m) => m.id === id);

export type Fit = { severity: "ok" | "warn" | "fail"; reasons: string[] };

/** Can this machine print this material, as the real hardware is built? */
export function materialFit(printer: PrinterProfile, material: Material): Fit {
  const reasons: string[] = [];
  let severity: Fit["severity"] = "ok";
  const raise = (s: Fit["severity"]) => { if (s === "fail" || (s === "warn" && severity === "ok")) severity = s; };
  if (material.technology !== printer.technology) {
    const kind = { FDM: "filament", RESIN: "liquid resin", SLS: "nylon powder" } as const;
    return { severity: "fail", reasons: [`${printerName(printer)} prints ${kind[printer.technology]}, not ${kind[material.technology]}.`] };
  }
  if (printer.technology !== "FDM") return { severity, reasons };
  if (material.nozzleC && printer.maxNozzleC !== null && material.nozzleC > printer.maxNozzleC) { raise("fail"); reasons.push(`${material.name} needs about ${material.nozzleC} °C at the nozzle; this printer reaches ${printer.maxNozzleC} °C.`); }
  if (material.bedC) {
    if (printer.maxBedC === null) { raise("warn"); reasons.push(`Check the bed reaches ${material.bedC} °C; STEMBuild could not confirm this printer's bed temperature.`); }
    else if (material.bedC > printer.maxBedC) { raise("fail"); reasons.push(`${material.name} needs a ${material.bedC} °C bed to stick; this bed reaches ${printer.maxBedC} °C.`); }
  }
  if (material.enclosure === "needed" && printer.enclosure === "open") {
    raise(material.id === "pc" || material.id === "pa-cf" ? "fail" : "warn");
    reasons.push(`${material.name} warps and cracks in open air. This printer has no enclosure${material.id === "pc" || material.id === "pa-cf" ? "" : "; only small parts are likely to work"}.`);
  }
  if (material.abrasive && !printer.hardenedNozzle) { raise("fail"); reasons.push("Abrasive fibres wear out the standard nozzle in a few hours. Fit a hardened steel nozzle first."); }
  if (material.flexible && printer.maxColours > 1) reasons.push(`Feed flexible filament straight into the print head, not through the ${printer.colourSystem}.`);
  if (material.id === "pla" && printer.enclosure !== "open") reasons.push("Open the door or lid for PLA so the heat inside does not clog the nozzle.");
  return { severity, reasons };
}

export type Job = "everyday" | "strong" | "outdoor" | "flexible" | "detail" | "colour" | "large" | "nylon";

export const JOBS: { id: Job; label: string; hint: string; materials: string[] }[] = [
  { id: "everyday", label: "Everyday part or model", hint: "Prototypes, toys, holders, classroom models", materials: ["pla", "petg"] },
  { id: "strong", label: "Strong working part", hint: "Drone frames and arms, brackets, robot chassis", materials: ["petg", "pa-cf", "abs", "pc"] },
  { id: "outdoor", label: "Heat- or sun-resistant part", hint: "Outdoor mounts, parts near motors or in cars", materials: ["asa", "abs", "pc"] },
  { id: "flexible", label: "Flexible part", hint: "Tyres, bumpers, phone cases, prop guards", materials: ["tpu"] },
  { id: "detail", label: "Tiny detailed part", hint: "Miniatures, small gears, jewellery, moulds", materials: ["resin-standard", "resin-tough"] },
  { id: "colour", label: "Multi-colour model", hint: "Logos, signs, coloured models like the house", materials: ["pla", "petg"] },
  { id: "large", label: "Very large part", hint: "Helmets, furniture parts, sculptures", materials: ["pla", "petg"] },
  { id: "nylon", label: "Professional nylon part", hint: "Snap fits, hinges, end-use parts, no supports", materials: ["pa12"] },
];

export type Recommendation = { printer: PrinterProfile; material: Material; score: number; reasons: string[]; problems: string[] };

/**
 * Rank the printers for a job. A machine is only recommended if the part fits (in some
 * orientation), it can print a suitable material and, for colour jobs, has enough spools.
 */
export function recommendPrinters(job: Job, partSize: Vec3 | null, colours = 1): Recommendation[] {
  const spec = JOBS.find((j) => j.id === job)!;
  const out: Recommendation[] = [];
  for (const printer of PRINTERS) {
    const reasons: string[] = [], problems: string[] = [];
    let score = 0;
    const options = spec.materials.map((id) => materialById(id)!).map((m) => ({ m, fit: materialFit(printer, m) }));
    const usable = options.find((o) => o.fit.severity === "ok") ?? options.find((o) => o.fit.severity === "warn");
    if (!usable) continue;
    if (usable.fit.severity === "warn") { score -= 25; problems.push(...usable.fit.reasons); }
    reasons.push(`Prints ${usable.m.name}`);
    if (partSize) {
      const sorted = [...partSize].sort((a, b) => b - a), vol = [...printer.volume].sort((a, b) => b - a);
      const fits = sorted.every((d, i) => d <= vol[i] - 2);
      if (!fits) { score -= 60; problems.push(`The part (${partSize.map((n) => Math.round(n)).join(" × ")} mm) is bigger than its ${printer.volume.map((n) => Math.round(n)).join(" × ")} mm build volume: it would need splitting.`); }
      else {
        score += 20;
        const spare = Math.max(...printer.volume) / Math.max(1, sorted[0]); if (spare > 4) score -= 8;
        // Fits as it lies now (turning it on the bed is fine)? If only on its side, say so.
        const [w, d, h] = partSize, [bx, by, bz] = printer.volume;
        const flat = h <= bz - 2 && ((w <= bx - 2 && d <= by - 2) || (d <= bx - 2 && w <= by - 2));
        if (!flat) { score -= 20; problems.push("Only fits if you stand the part on its side, which can make it weaker and need supports. Use “Find the best orientation” to check."); }
      }
    }
    if (job === "colour") {
      if (printer.maxColours >= colours && colours > 1) { score += 30; reasons.push(`Switches between up to ${printer.maxColours} colours with its ${printer.colourSystem}`); }
      else { score -= 40; problems.push(printer.maxColours > 1 ? `Holds ${printer.maxColours} colours; your model has ${colours}.` : "Prints one colour at a time (you would swap spools by hand)."); }
    }
    if (job === "detail") { score += printer.technology === "RESIN" ? 40 : -20; if (printer.technology === "RESIN") reasons.push(`Cures fine detail down to about ${printer.minFeature} mm`); }
    if (job === "large") { const v = printer.volume[0] * printer.volume[1] * printer.volume[2]; score += Math.min(40, v / 1e6 * 1.5); if (v > 1e8) reasons.push("Huge build volume for one-piece prints"); }
    if (job === "strong" || job === "outdoor") {
      if (printer.enclosure !== "open") { score += 15; reasons.push(printer.enclosure === "heated" ? "Heated chamber stops warping" : "Enclosure keeps heat in, so tough plastics don't warp"); }
      if (printer.hardenedNozzle) { score += 10; reasons.push("Hardened nozzle: can print carbon-fibre nylon"); }
    }
    if (job === "flexible" && printer.directDrive) { score += 10; reasons.push("Direct-drive extruder pushes flexible filament reliably"); }
    if (job === "nylon") score += printer.technology === "SLS" ? 40 : 0;
    if (printer.kinematics === "corexy") { score += 6; reasons.push("Core-XY: fast, and steady for tall parts"); }
    if (printer.kinematics === "bedslinger" && partSize && partSize[2] > 150) { score -= 6; problems.push("Bed-slinger: a tall part sways as the bed moves; print slower or use a brim."); }
    if (printer.kinematics === "gantry" && job !== "large") score -= 30; // overkill for small jobs
    if ((printer.technology === "SLS") && job !== "nylon") score -= 25;
    out.push({ printer, material: usable.m, score, reasons, problems });
  }
  return out.sort((a, b) => b.score - a.score);
}
