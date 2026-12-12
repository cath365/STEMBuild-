// Powder-bed printing: a thin layer of powder is spread over the bed, the part's section is joined in it,
// the bed drops one layer, and so on. Three processes, each with its own rules:
// - SLS: a laser sinters nylon in a hot chamber. The loose powder holds the parts, so no supports, and
//   parts can be stacked through the whole height. The block must cool slowly before it is dug out.
// - LPBF (metal laser powder-bed fusion): a laser melts metal. Cooling metal shrinks and pulls, so parts
//   are welded to a steel plate and overhangs need supports, to hold them down and carry heat away. No stacking.
// - Binder jetting: a print head jets glue into metal powder, cold. No laser, no supports, stackable. The
//   "green" part is weak and about 45 % air; a furnace sinters it and it shrinks by nearly a fifth, so it is
//   printed larger.
// Sections come from the manifold-3d kernel, laser lines from the same hatch the machine would scan.

import { hatch, type Pt } from "@/lib/workshop/slicer";
import { findSupports, supportedSections, type FinishStep, type M, type ResinIssue, type ResinKernel, type SupportPoint } from "./resin";
import { sealedVoids } from "./resin-hollow";

export type PowderTech = "sls" | "lpbf" | "bj";
export type PowderPrinter = {
  id: string; name: string; tech: PowderTech;
  volume: [number, number, number];
  layerHeights: number[];
  /** Laser: power W, spot mm, scan speed mm/s, distance between hatch lines mm, hatch turn per layer, degrees. */
  laser?: { watts: number; spot: number; speed: number; hatch: number; turn: number };
  /** Binder jetting: print head resolution, and how much bed volume it prints per hour, cm³. */
  dpi?: number; bedCm3PerHour?: number;
  /** Seconds to drop the bed and spread the next layer (laser machines). */
  recoatS: number;
  material: string;
  /** Solid material, g/cm³, and how much of the spread powder is material rather than air (0..1). */
  density: number; powderFill: number;
  /** Space kept free at the walls and under the first part, and the least wall, mm. */
  margin: number; bottom: number; minWall: number;
  /** Share of the powder that must be new for the next build (the rest is reused). */
  refresh: number;
  sources: string[]; assumed: string;
};

export const POWDER_PRINTERS: PowderPrinter[] = [
  {
    id: "formlabs-fuse-1-30w", name: "Formlabs Fuse 1+ 30W (SLS nylon)", tech: "sls", volume: [165, 165, 300], layerHeights: [0.11],
    // The recoat time makes a 20 % full bed print at Formlabs' stated 0.5 litres per hour.
    laser: { watts: 30, spot: 0.247, speed: 12500, hatch: 0.2, turn: 90 }, recoatS: 19,
    material: "Nylon 12 powder", density: 1.01, powderFill: 0.45, margin: 5, bottom: 5, minWall: 0.6, refresh: 0.3,
    sources: ["https://formlabs.com/3d-printers/fuse-1/tech-specs/", "https://formlabs.com/support/Design-specifications-for-3D-models-Fuse-1/"],
    assumed: "Build volume, layer, laser spot, 0.6 mm least wall and 30 % new powder are Formlabs' figures. Scan speed, line spacing and powder density are typical; the spreading time is set so a 20 % full build runs at Formlabs' 0.5 litres per hour.",
  },
  {
    id: "eos-m-290", name: "EOS M 290 (metal laser fusion)", tech: "lpbf", volume: [250, 250, 325], layerHeights: [0.02, 0.04],
    laser: { watts: 195, spot: 0.1, speed: 1083, hatch: 0.09, turn: 67 }, recoatS: 10,
    material: "316L stainless steel", density: 7.9, powderFill: 0.55, margin: 5, bottom: 0, minWall: 0.4, refresh: 0,
    sources: ["https://www.eos.info/metal-solutions/metal-printers/data-sheets/sds-eos-m-290"],
    assumed: "Build volume (height includes the plate) and the 100 µm laser focus are EOS's figures; the machine's laser goes up to 400 W. The 316L settings (195 W, 1083 mm/s, 0.09 mm lines), least wall and 10 s spreading time are typical values for 20 µm layers, not EOS's specification.",
  },
  {
    id: "hp-metal-jet-s100", name: "HP Metal Jet S100 (binder jetting)", tech: "bj", volume: [430, 309, 170], layerHeights: [0.035, 0.05, 0.07, 0.1, 0.14],
    dpi: 1200, bedCm3PerHour: 1990, recoatS: 0,
    material: "316L stainless steel", density: 7.9, powderFill: 0.55, margin: 5, bottom: 5, minWall: 1, refresh: 0,
    sources: ["https://www.hp.com/us-en/printers/3d-printers/products/metal-jet.html", "https://3dprintingindustry.com/news/hp-launches-new-metal-jet-s100-3d-printer-at-imts-technical-specifications-and-pricing-214678/"],
    assumed: "Build volume, layer range and 1200 dpi are HP's figures; the 1990 cm³ per hour speed is as reported by the trade press. Powder density, least wall and sintering shrinkage are typical values from published 316L studies: a real job is measured on test pieces first.",
  },
];
export const POWDER_BY_ID: Record<string, PowderPrinter> = Object.fromEntries(POWDER_PRINTERS.map((p) => [p.id, p]));

export type PowderSettings = {
  layerHeight: number; copies: number; tilt: number;
  /** Gap between parts, mm. */
  gap: number;
  /** Metal laser fusion: supports, height of the part above the plate, steepest self-supporting overhang from vertical. */
  supports: boolean; lift: number; selfSupportDeg: number; spacing: number;
  /** Binder jetting: linear shrinkage in the furnace along X, Y, Z (0..1). */
  shrinkX: number; shrinkY: number; shrinkZ: number;
};
export const DEFAULT_POWDER: PowderSettings = { layerHeight: 0.11, copies: 1, tilt: 0, gap: 5, supports: true, lift: 3, selfSupportDeg: 45, spacing: 2, shrinkX: 0.187, shrinkY: 0.174, shrinkZ: 0.198 };

export type PowderLayer = { area: number; vectorMm: number; seconds: number };
export type PowderPlan = {
  printer: PowderPrinter; settings: PowderSettings;
  /** The layers of one part (with its supports), at plate position 0,0; a build layer is made of these. */
  sections: Pt[][][];
  /** Where each copy sits: plate X, Y and its first build layer. */
  places: { x: number; y: number; first: number }[];
  layers: PowderLayer[];
  height: number; seconds: number;
  /** Size of one part as printed, and (binder jetting) after the furnace, mm. */
  printed: number[]; finished: number[];
  /** How many fit in the machine, and how much of the used bed volume is part (0..1). */
  capacity: number; packing: number;
  supports: SupportPoint[];
  /** Solid material in all parts and their supports, cm³ and g (binder jetting: after sintering). */
  partCm3: number; supportCm3: number; partG: number; supportG: number;
  /** Powder spread in the bed, and how much new powder the next build needs, g. */
  bedG: number; freshG: number;
  /** Powder shut inside closed cavities, g per part. */
  trappedG: number;
  issues: ResinIssue[];
};

/** Laser lines for a section at build layer i: the outline, then the fill, turned each layer. */
export function scanLines(p: PowderPrinter, polys: Pt[][], i: number): Pt[][] {
  if (!p.laser) return [];
  return [...polys.map((l) => [...l, l[0]]), ...hatch(polys, p.laser.hatch, (i * p.laser.turn) % 180)];
}
export const pathLength = (ls: Pt[][]) => ls.reduce((t, l) => t + l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0), 0);
const polyArea = (p: Pt[]) => p.reduce((a, [x1, y1], i) => { const [x2, y2] = p[(i + 1) % p.length]; return a + (x1 * y2 - x2 * y1) / 2; }, 0);

/** The whole bed's section at a build layer, in plate millimetres. */
export function bedLayer(plan: PowderPlan, i: number): Pt[][] {
  return plan.places.flatMap((c) => (plan.sections[i - c.first] ?? []).map((p) => p.map(([x, y]): Pt => [x + c.x, y + c.y])));
}

/** Time for one layer. Laser: path ÷ speed + drop and spread. Binder jetting: the head crosses the whole bed, so every layer takes the same. */
export function powderLayerSeconds(p: PowderPrinter, h: number, vectorMm: number) {
  return p.laser ? vectorMm / p.laser.speed + p.recoatS : ((p.volume[0] * p.volume[1] * h) / 1000 / p.bedCm3PerHour!) * 3600;
}
/** Laser energy put into the melted or sintered volume, J/mm³: too little leaves gaps, too much boils the metal. */
export const energyDensity = (p: PowderPrinter, h: number) => (p.laser ? p.laser.watts / (p.laser.speed * p.laser.hatch * h) : 0);

/**
 * The height (above the part's own base) where a wall thinner than `wall` starts, or null: what is lost when
 * the section is shrunk and grown back by half the least wall, if that goes on for 1 mm of height (a sharp
 * edge lying flat is not a wall). Upright walls only; a thin flat plate is not found.
 */
export function thinWallAt(part: M, wall: number): number | null {
  const { min, max } = part.boundingBox(), w = wall / 2 - Math.min(0.005, wall / 50);
  for (let z = min[2] + 0.05, from = -1; z < max[2]; z += 0.25) {
    const own = part.slice(z), small = own.offset(-w, "Miter", 2), back = small.offset(w + 0.01, "Miter", 2), lost = own.subtract(back);
    const thin = lost.toPolygons().some((p) => polyArea(p) > wall * wall);
    for (const c of [own, small, back, lost]) c.delete();
    if (!thin) from = -1; else if (from < 0) from = z; else if (z - from >= 1) return Math.max(0, from - min[2] - 0.05);
  }
  return null;
}

export function planPowder(k: ResinKernel, part: M, printer: PowderPrinter, s: PowderSettings): PowderPlan {
  const issues: ResinIssue[] = [], h = s.layerHeight, metal = printer.tech === "lpbf", bj = printer.tech === "bj";
  const shrink = [s.shrinkX, s.shrinkY, s.shrinkZ];
  if (!printer.layerHeights.some((x) => Math.abs(x - h) < 1e-9)) issues.push({ severity: "warning", message: `${printer.name} prints ${printer.layerHeights.map((x) => `${Math.round(x * 1000)} µm`).join(", ")} layers; ${Math.round(h * 1000)} µm is not one of them.` });
  const turned = part.rotate([s.tilt, 0, 0]);
  const tb = turned.boundingBox(), finished = tb.max.map((v, i) => v - tb.min[i]);
  // Binder jetting: print it larger by what the furnace takes away.
  const sized = bj ? turned.scale(shrink.map((x) => 1 / (1 - x))) : turned;
  if (sized !== turned) turned.delete();
  const sb = sized.boundingBox(), lift = metal && s.supports ? s.lift : 0;
  const one = sized.translate([-sb.min[0], -sb.min[1], lift - sb.min[2]]); sized.delete();
  const printed = sb.max.map((v, i) => v - sb.min[i]);
  const partMm3 = one.volume();

  // Nesting: rows, columns and (not for metal, which is welded to the plate) levels.
  const [vx, vy, vz] = printer.volume, room = [vx - 2 * printer.margin, vy - 2 * printer.margin], gap = s.gap;
  const fit = (space: number, size: number) => Math.max(0, Math.floor((space + gap) / (size + gap) + 1e-9));
  const perX = fit(room[0], printed[0]), perY = fit(room[1], printed[1]);
  const tall = lift + printed[2], pitch = Math.ceil((tall + gap) / h - 1e-6), bottom = Math.ceil(printer.bottom / h - 1e-6);
  const levels = bottom * h + tall > vz ? 0 : metal ? 1 : 1 + Math.floor((vz - bottom * h - tall) / (pitch * h) + 1e-9);
  const capacity = perX * perY * levels;
  if (capacity < s.copies) {
    one.delete();
    const mm = printed.map((x) => x.toFixed(1)).join(" × ");
    issues.push({ severity: "error", message: capacity
      ? `Only ${capacity} of these fit in ${printer.name} at once${metal ? " (metal parts stand on the plate, so they cannot be stacked)" : ""}; you asked for ${s.copies}. Print fewer, or make the gap smaller.`
      : `One part is ${mm} mm${bj ? " when printed larger for the furnace" : ""}; ${printer.name} has ${room.join(" × ")} × ${(vz - printer.bottom - lift).toFixed(0)} mm of room. Turn it, scale it, or cut it into pieces.` });
    return { printer, settings: s, sections: [], places: [], layers: [], height: 0, seconds: 0, printed, finished, capacity, packing: 0, supports: [], partCm3: 0, supportCm3: 0, partG: 0, supportG: 0, bedG: 0, freshG: 0, trappedG: 0, issues };
  }
  // Each level is filled before the next (time goes mostly into height), in a block near to square.
  const level = Math.min(s.copies, perX * perY);
  const cols = Math.max(Math.ceil(level / perY), Math.min(perX, Math.ceil(Math.sqrt((level * (printed[1] + gap)) / (printed[0] + gap)))));
  const rows = Math.ceil(level / cols);
  const x0 = (vx - cols * (printed[0] + gap) + gap) / 2, y0 = (vy - rows * (printed[1] + gap) + gap) / 2;
  const places = Array.from({ length: s.copies }, (_, n) => {
    const m = n % level;
    return { x: x0 + (m % cols) * (printed[0] + gap), y: y0 + Math.floor(m / cols) * (printed[1] + gap), first: bottom + Math.floor(n / level) * pitch };
  });

  // Metal: supports between the plate and the part, and under every overhang.
  let supports: SupportPoint[] = [];
  if (metal) {
    supports = findSupports(one, { h, lag: Math.max(1, Math.round(0.1 / h)), selfSupportDeg: s.selfSupportDeg, spacing: s.spacing, base: 0, onPlate: lift === 0 });
    if (!s.supports) {
      if (supports.length) issues.push({ severity: "error", message: `${supports.length} places overhang more than ${s.selfSupportDeg}° from vertical with nothing under them. Melted metal there curls up as it cools and the powder blade hits it: turn supports on, or turn the part.` });
      supports = [];
    }
  }

  const n = Math.ceil(tall / h - 1e-6), thin = thinWallAt(one, printer.minWall);
  const sections: Pt[][][] = [], areas: number[] = [];
  const sectionAt = supports.length ? supportedSections(k, one, supports, h, 1, 0.8, 0.5) : null;
  let widest = 0, supportMm3 = 0;
  for (let i = 0; i < n; i++) {
    const z = Math.min((i + 0.5) * h, tall - 1e-4), cs = sectionAt ? null : one.slice(z);
    const at = cs ? { polys: cs.toPolygons(), area: cs.area() } : sectionAt!(z);
    if ("extra" in at) supportMm3 += at.extra * h;
    sections.push(at.polys); areas.push(at.area); widest = Math.max(widest, at.area);
    cs?.delete();
  }
  const voids = sealedVoids(one), trappedG = (voids.volume / 1000) * printer.powderFill * printer.density;
  one.delete();

  // Build layers: every copy's section at that height, the laser's path through them, and the time.
  const firsts = new Map<number, number>();
  for (const p of places) firsts.set(p.first, (firsts.get(p.first) ?? 0) + 1);
  const total = Math.max(...firsts.keys()) + n, layers: PowderLayer[] = [], paths = new Map<string, number>();
  for (let i = 0; i < total; i++) {
    let area = 0, vectorMm = 0;
    for (const [first, count] of firsts) {
      const j = i - first;
      if (j < 0 || j >= n) continue;
      area += areas[j] * count;
      if (printer.laser) {
        const key = `${j}:${(i * printer.laser.turn) % 180}`;
        if (!paths.has(key)) paths.set(key, pathLength(scanLines(printer, sections[j], i)));
        vectorMm += paths.get(key)! * count;
      }
    }
    layers.push({ area, vectorMm, seconds: powderLayerSeconds(printer, h, vectorMm) });
  }
  const height = total * h, bedCm3 = (vx * vy * height) / 1000, bedG = bedCm3 * printer.powderFill * printer.density;
  const toSolid = bj ? shrink.reduce((v, x) => v * (1 - x), 1) : 1;
  const partCm3 = (partMm3 * toSolid * s.copies) / 1000, supportCm3 = (supportMm3 * s.copies) / 1000;

  if (thin !== null) issues.push({ severity: "warning", message: `A wall ${thin.toFixed(1)} mm up is thinner than ${printer.minWall} mm, the least for ${printer.name}. ${bj ? "It can break while the part is still only glued powder" : "It may warp or not form"}: make it thicker.` });
  if (voids.count) issues.push({ severity: "warning", message: `${voids.count === 1 ? "A closed cavity keeps" : `${voids.count} closed cavities keep`} ${trappedG.toFixed(1)} g of loose powder inside each part, for good. Add at least two holes of 3.5 mm or more to it in the part editor, so the powder can be blown out.` });
  if (metal && lift === 0 && areas[0] < 0.1 * widest) issues.push({ severity: "warning", message: `Only ${areas[0].toFixed(1)} mm² is welded to the plate, against ${widest.toFixed(0)} mm² in the widest layer: the part can pull itself loose. Turn supports on or give it a wider base.` });
  if (metal && widest > 2500) issues.push({ severity: "warning", message: `The widest layer is ${widest.toFixed(0)} mm² of solid metal. Large solid layers build up stress that bends the part or cracks it: hollow it out, tilt it, and stress-relieve it before it comes off the plate. (Rule of thumb: over 2500 mm².)` });
  if (bj && Math.max(...finished) > 100) issues.push({ severity: "warning", message: `At ${Math.max(...finished).toFixed(0)} mm this is long for binder jetting: it drags on the furnace plate as it shrinks and can bend or crack. (Rule of thumb: over 100 mm.)` });
  return {
    printer, settings: s, sections, places, layers, height, seconds: layers.reduce((t, l) => t + l.seconds, 0), printed, finished, capacity,
    packing: ((partMm3 + supportMm3) * s.copies) / 1000 / bedCm3, supports, partCm3, supportCm3, partG: partCm3 * printer.density, supportG: supportCm3 * printer.density,
    bedG, freshG: Math.max(partCm3 * printer.density, bedG * printer.refresh), trappedG, issues,
  };
}

/** What has to happen after the machine stops. Times are typical, not a maker's. */
export function powderSteps(plan: PowderPlan): FinishStep[] {
  const metalPowder = plan.printer.tech !== "sls";
  const safe = { title: "Protect yourself", detail: `Fine powder must not be breathed in or blown around: dust mask or respirator, gloves, and an enclosed station with extraction.${metalPowder ? " Metal powder can also burn or explode, so this is work for trained staff only." : ""}` };
  const trapped = plan.trappedG > 0 ? [{ title: "Deal with the trapped powder", detail: `About ${plan.trappedG.toFixed(1)} g is shut inside each part and cannot be taken out without drilling a hole.` }] : [];
  const mm = (v: number[]) => v.map((x) => x.toFixed(1)).join(" × ");
  if (plan.printer.tech === "sls") return [
    { title: "Let it cool", detail: "Leave the whole block of powder to cool slowly, usually overnight. Opening it hot warps the parts and spoils the powder." }, safe,
    { title: "Dig the parts out", detail: `Brush the loose powder off ${plan.places.length === 1 ? "the part" : `all ${plan.places.length} parts`} in the sifting station. There are no supports to remove.` }, ...trapped,
    { title: "Blast them clean", detail: "Glass-bead blasting takes off the powder that stuck to the surface." },
    { title: "Reuse the powder", detail: `Sieve what is left and mix it with new powder: about ${Math.round(plan.printer.refresh * 100)} % new, here ${(plan.freshG / 1000).toFixed(2)} kg of the ${(plan.bedG / 1000).toFixed(2)} kg in the bed.` },
  ];
  if (plan.printer.tech === "lpbf") return [
    safe, { title: "Take out the powder", detail: "Vacuum and brush the loose powder from the chamber and out of every hole while the part is still on its plate, then sieve it for reuse." }, ...trapped,
    { title: "Relieve the stress", detail: "Heat the plate with the parts still on it in a furnace. Cut off before this, the parts spring out of shape." },
    { title: "Cut it off the plate", detail: "With a wire-cutting machine (EDM) or a band saw." },
    { title: "Remove the supports", detail: plan.supports.length ? `Cut or machine off the ${plan.supports.length} support columns per part (${plan.supportG.toFixed(1)} g in all). They are solid metal: they do not snap off like plastic.` : "None on this part." },
    { title: "Finish the surfaces", detail: "Machine the faces and holes that must be exact. The printed surface is rough, like a casting." },
  ];
  return [
    { title: "Harden the binder", detail: "Warm the whole powder block, about 200 °C for some hours, so the glue sets." }, safe,
    { title: "Dig the parts out with care", detail: "A green part is only glued powder: it can break like chalk. Brush and blow the loose powder off." }, ...trapped,
    { title: "Sinter in the furnace", detail: `The glue burns out, then at about 1380 °C the steel grains grow together. The part shrinks from ${mm(plan.printed)} mm to ${mm(plan.finished)} mm. Usually a day or more, with the cooling.` },
    { title: "Measure it", detail: "Shrinkage differs between powders, furnaces and shapes. Measure the first parts and correct the shrinkage numbers before making more." },
  ];
}
