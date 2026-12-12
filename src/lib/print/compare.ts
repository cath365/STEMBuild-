// One part, five ways to print it. Each column comes from really slicing the part with that process's own
// engine (the FDM slicer and its G-code, the resin planner, the powder planner), never from a formula
// about its volume. What cannot be calculated (work afterwards, strength, heat) is stated as typical.

import { MATERIALS as CATALOGUE } from "@/lib/design/printers";
import { readGcode } from "@/lib/workshop/gcode";
import { heatingSeconds, motionSeconds } from "@/lib/workshop/machine";
import { bestOrientation, compareOrientations } from "@/lib/workshop/mesh-import";
import { DEFAULT_SETTINGS, MATERIALS, slice, toGcode, type PrinterProfile, type SliceKernel, type SliceMesh } from "@/lib/workshop/slicer";
import { DEFAULT_POWDER, planPowder, POWDER_BY_ID, thinWallAt } from "./powder";
import { DEFAULT_RESIN, planResin, RESIN_BY_ID, type M, type ResinIssue, type ResinKernel } from "./resin";

export type Process = "fdm" | "resin" | "sls" | "lpbf" | "bj";
export const PROCESSES: Process[] = ["fdm", "resin", "sls", "lpbf", "bj"];
export const POWDER_FOR = { sls: "formlabs-fuse-1-30w", lpbf: "eos-m-290", bj: "hp-metal-jet-s100" } as const;
const item = (id: string) => CATALOGUE.find((m) => m.id === id)!;
const pla = item("pla"), resin = item("resin-standard"), nylon = item("pa12");

export type ProcessInfo = { title: string; material: string; unit: "kg" | "litre"; price: number; priceNote: string; strength: string; heat: string; after: string };
export const INFO: Record<Process, ProcessInfo> = {
  fdm: { title: "Filament (FDM)", material: "PLA", unit: "kg", price: pla.costPerKg, priceNote: "", strength: `${pla.strength}; weakest between its layers`, heat: `Softens above about ${pla.maxTempC} °C`, after: "Minutes: take it off the bed and break off any supports" },
  resin: { title: "Resin", material: "Standard resin", unit: "litre", price: resin.costPerKg, priceNote: "", strength: resin.strength, heat: `Softens above about ${resin.maxTempC} °C`, after: "About an hour: wash in alcohol, dry, cut off supports, cure in UV light. Gloves needed" },
  sls: { title: "Nylon powder (SLS)", material: "Nylon 12", unit: "kg", price: nylon.costPerKg, priceNote: "Counts the new powder each build needs, so a nearly empty machine is dear and a full one cheap.", strength: nylon.strength, heat: `Up to about ${nylon.maxTempC} °C`, after: "A day: cool slowly overnight, dig out, blast clean" },
  lpbf: { title: "Metal, laser fusion", material: "316L steel", unit: "kg", price: 80, priceNote: "Steel powder sells for roughly 30 to 150 per kg.", strength: "Dense steel: by far the strongest here", heat: "Hundreds of °C", after: "Days: heat treatment, cut off the plate, machine off supports" },
  bj: { title: "Metal, binder jetting", material: "316L steel", unit: "kg", price: 80, priceNote: "Steel powder sells for roughly 30 to 150 per kg.", strength: "Steel with a few small pores: strong, a little less than laser fused", heat: "Hundreds of °C", after: "Days: harden, dig out, then sinter in a furnace, where it shrinks to size" },
};

export type Estimate = {
  process: Process; machine: string;
  /** False when it cannot be printed this way as it is (see the errors in `issues`). */
  ok: boolean; issues: ResinIssue[];
  /** Machine time for all copies, seconds, and how many separate builds that takes (filament: one print per copy). */
  seconds: number; builds: number; perBuild: number;
  layerHeight: number;
  /** Weight of one finished part, g (without supports). */
  partG: number;
  /** Material paid for, for all copies, in kg or litres (with supports, and for nylon the new powder needed). */
  used: number;
  /** What the machine draws with (line width, pixel, laser spot or drop), and the least wall that holds, mm. */
  draws: number; minWall: number;
};
export type CompareOptions = { copies: number; printer: PrinterProfile; resinPrinterId: string };
export type Prices = Record<Process, number>;
export const DEFAULT_PRICES = Object.fromEntries(PROCESSES.map((p) => [p, INFO[p].price])) as Prices;
export const costOf = (e: Estimate, prices: Prices) => e.used * prices[e.process];

/** Formlabs' least wall for the Form 4 at 50 µm: https://formlabs.com/support/Design-specifications-for-3D-models-Form-4-generation/ */
const RESIN_WALL = 0.2;
/** STEMBuild's own rule for filament (docs/PRODUCT-VISION.md). */
const FDM_WALL = 1.2;
const dedupe = (issues: ResinIssue[]) => issues.filter((x, i) => issues.findIndex((y) => y.message === x.message) === i);
const finish = (e: Omit<Estimate, "ok" | "issues">, issues: ResinIssue[]): Estimate => ({ ...e, issues: dedupe(issues), ok: !issues.some((i) => i.severity === "error") });
const thinNote = (z: number | null, wall: number, what: string): ResinIssue[] => (z === null ? [] : [{ severity: "warning", message: `A wall ${z.toFixed(1)} mm up is thinner than ${wall} mm, the least for ${what}.` }]);

/** Slice the part for one process. `part` is the solid as designed; `mesh` its triangles (filament: to choose how it lies). */
export function estimate(k: ResinKernel, part: M, mesh: { positions: Float32Array; indices: Uint32Array }, process: Process, o: CompareOptions): Estimate {
  const copies = Math.max(1, Math.round(o.copies));
  if (process === "fdm") {
    const pr = o.printer, s = { ...DEFAULT_SETTINGS, firstLayer: pr.nozzle * 0.6, layerHeight: Math.min(0.2, pr.nozzle / 2), speed: Math.min(DEFAULT_SETTINGS.speed, pr.maxSpeed) };
    const turned = part.rotate(bestOrientation(compareOrientations(mesh.positions, mesh.indices, s.supportAngle)).rot);
    const solid = turned.translate([0, 0, -turned.boundingBox().min[2]]); turned.delete();
    const r = slice(k as unknown as SliceKernel, solid as unknown as SliceMesh, pr, s), issues: ResinIssue[] = [...r.issues];
    issues.push(...thinNote(thinWallAt(solid, FDM_WALL), FDM_WALL, "filament"));
    solid.delete();
    const base = { process, machine: pr.name, builds: copies, perBuild: 1, layerHeight: s.layerHeight, draws: pr.nozzle * 1.125, minWall: FDM_WALL };
    if (!r.layers.length) return finish({ ...base, seconds: 0, partG: 0, used: 0 }, issues.some((i) => i.severity === "error") ? issues : [...issues, { severity: "error", message: "Nothing to print." }]);
    const g = toGcode(r, pr, s, "PLA", "compare"), c = readGcode(g.gcode, { bed: pr.bed, height: pr.height, filament: pr.filament });
    issues.push(...c.errors.map((message): ResinIssue => ({ severity: "error", message: String(message) })));
    return finish({ ...base, seconds: (motionSeconds(c) + heatingSeconds(MATERIALS.PLA.nozzle, MATERIALS.PLA.bed)) * copies, partG: g.grams, used: (g.grams * copies) / 1000 }, issues);
  }
  if (process === "resin") {
    const pr = RESIN_BY_ID[o.resinPrinterId], layerHeight = pr.layerHeights.includes(0.05) ? 0.05 : pr.layerHeights[0];
    const r = planResin(k, part, pr, { ...DEFAULT_RESIN, layerHeight });
    // Copies side by side: the raft reaches about 2.5 mm past the part, and 2 mm between rafts. On a screen or
    // projector a full plate takes no longer than one part; a laser has to draw every part.
    const fit = (v: number, size: number) => Math.floor((v + 2) / (size + 5 + 2)), perBuild = Math.max(1, fit(pr.volume[0], r.footprint[0]) * fit(pr.volume[1], r.footprint[1]));
    const builds = Math.ceil(copies / perBuild), draw = pr.tech === "sla" ? r.layers.reduce((t, l) => t + (l.vectorMm ?? 0), 0) / (pr.scanSpeed ?? 3000) : 0;
    const issues = [...r.issues, ...thinNote(thinWallAt(part, RESIN_WALL), RESIN_WALL, "resin")];
    return finish({ process, machine: pr.name, seconds: (r.seconds - draw) * builds + draw * copies, builds, perBuild, layerHeight, partG: r.partMl * resin.density, used: ((r.partMl + r.supportMl) * copies) / 1000, draws: pr.pixel ? Math.max(...pr.pixel) : pr.spot ?? 0, minWall: RESIN_WALL }, issues);
  }
  const pr = POWDER_BY_ID[POWDER_FOR[process]], layerHeight = process === "lpbf" ? 0.04 : process === "bj" ? 0.05 : pr.layerHeights[0];
  const run = (n: number) => planPowder(k, part, pr, { ...DEFAULT_POWDER, layerHeight, copies: n });
  const draws = pr.laser?.spot ?? 25.4 / pr.dpi!;
  let plan = run(copies), full = 0, rest = plan;
  if (!plan.layers.length && plan.capacity > 0) {
    // More than one machine full: so many full builds, and one with what is left.
    full = Math.floor(copies / plan.capacity); const left = copies % plan.capacity;
    plan = run(plan.capacity); rest = left ? run(left) : plan; if (!left) full--;
  }
  const bill = (p: typeof plan) => (process === "sls" ? p.freshG : p.partG + p.supportG);
  return finish({
    process, machine: pr.name, seconds: plan.seconds * full + rest.seconds, builds: full + 1, perBuild: plan.capacity, layerHeight,
    partG: plan.places.length ? plan.partG / plan.places.length : 0, used: (bill(plan) * full + bill(rest)) / 1000, draws, minWall: pr.minWall,
  }, plan.issues);
}

export type Need = "cheap" | "detail" | "tough" | "metal";
export const NEEDS: { id: Need; label: string }[] = [
  { id: "cheap", label: "Low cost, everyday part" }, { id: "detail", label: "Fine detail, smooth surface" },
  { id: "tough", label: "Tough plastic: clips, hinges, working parts" }, { id: "metal", label: "Metal: real strength and heat" },
];
export type Suggestion = { process: Process | null; why: string; skipped: string[] };

/** Choose a process for what matters most, from the sliced results: fixed rules, each with its reason. */
export function suggest(list: Estimate[], need: Need, copies: number, prices: Prices): Suggestion {
  const by = (p: Process) => list.find((e) => e.process === p), skipped: string[] = [];
  const plastics = list.filter((e) => e.process !== "lpbf" && e.process !== "bj");
  const order: Process[] = need === "cheap" ? plastics.filter((e) => e.ok).sort((a, b) => costOf(a, prices) - costOf(b, prices)).map((e) => e.process)
    : need === "detail" ? ["resin", "sls", "fdm"] : need === "tough" ? ["sls", "fdm", "resin"]
    // Binder jetting pays for its furnace run only with many parts.
    : copies >= 10 ? ["bj", "lpbf"] : ["lpbf", "bj"];
  for (const p of order) {
    const e = by(p);
    if (!e) continue;
    if (!e.ok) { skipped.push(`${INFO[p].title}: ${e.issues.find((i) => i.severity === "error")?.message}`); continue; }
    const why = need === "cheap" ? `It uses the least money in material: about $${costOf(e, prices).toFixed(2)} for ${copies === 1 ? "one part" : `${copies} parts`}.`
      : need === "detail" ? (p === "resin" ? `It draws each layer with ${Math.round(e.draws * 1000)} µm dots in ${Math.round(e.layerHeight * 1000)} µm layers, so edges and small features come out sharpest.` : `It is the next finest that can print this part: ${e.draws.toFixed(2)} mm wide marks.`)
      : need === "tough" ? (p === "sls" ? "Nylon bends without breaking and is about as strong in every direction, and the powder leaves no support marks." : p === "fdm" ? "It holds better than standard resin, which is brittle. Use PETG rather than PLA for a part that must take knocks." : "It is the only plastic process that can print this part; standard resin is brittle, so use a tough resin.")
      : p === "lpbf" ? `It makes the densest steel${copies < 10 ? ", and for fewer than about 10 parts a furnace run for binder jetting is not worth it" : ""}. (The limit of 10 is a rule of thumb.)` : `${copies >= 10 ? `For ${copies} parts it saves the supports and the cutting that laser fusion needs on every part. (The limit of 10 is a rule of thumb.)` : "Laser fusion cannot print this part as it is."}`;
    return { process: p, why, skipped };
  }
  return { process: null, why: list.length ? "None of the suitable processes can print this part as it is. The reasons are in the table." : "", skipped };
}
