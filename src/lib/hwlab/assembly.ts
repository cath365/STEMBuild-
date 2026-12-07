// 3D Hardware Lab assembly rules. A part "fits" a slot when the footprints match; it is
// electrically right when every pin lands on a net its role allows. All pure functions.
import { HW_PART_BY_TYPE, REVERSE_EFFECT } from "@/lib/hwlab/parts";
import type { Assembly, BoardDef, NetDef, PartDef, Placement, SlotDef } from "@/lib/hwlab/types";

/** damage: the part (or board) would be harmed · dead: it simply will not work · warn: works, but badly or riskily. */
export type Effect = "damage" | "dead" | "warn";
export type Issue = { level: "error" | "warning" | "info"; code: string; message: string; slot?: string; placement?: string; effect?: Effect };

let counter = 0;
export const newId = () => `p${Date.now().toString(36)}${(counter++).toString(36)}`;

export const slotOf = (board: BoardDef, id: string) => board.slots.find((s) => s.id === id);
export const netOf = (board: BoardDef, id: string): NetDef | undefined => board.nets.find((n) => n.id === id);
export const placementIn = (a: Assembly, slot: string) => a.placements.find((p) => p.slot === slot);
export const partAt = (a: Assembly, slot: string): PartDef | undefined => {
  const p = placementIn(a, slot);
  return p ? HW_PART_BY_TYPE[p.part] : undefined;
};

export function fits(part: PartDef, slot: SlotDef) {
  return part.footprint === slot.footprint;
}

/** The slot hole (index into slot.nets) each pin of the part lands on. Turning a polarised part swaps the order. */
export function holeOfPin(part: PartDef, slot: SlotDef, placement: Placement, pinIndex: number) {
  const n = slot.nets.length;
  return part.polarized && placement.rot === 180 ? n - 1 - pinIndex : pinIndex;
}

/** Slots this one physically overlaps (adjacent header positions sharing pins). */
function overlaps(board: BoardDef, slot: SlotDef) {
  return board.slots.filter((s) => s.id !== slot.id && (slot.conflicts?.includes(s.id) || s.conflicts?.includes(slot.id)));
}

export type PlaceCheck = { ok: true } | { ok: false; reason: string };

/** Can this part physically go here? Electrical correctness is checked separately, as on a real bench. */
export function canPlace(board: BoardDef, a: Assembly, partType: string, slotId: string, rot: 0 | 180 = 0, ignoreId?: string): PlaceCheck {
  const part = HW_PART_BY_TYPE[partType];
  const slot = slotOf(board, slotId);
  if (!part || !slot) return { ok: false, reason: "Unknown part or position." };
  if (!fits(part, slot)) return { ok: false, reason: `${part.name} does not fit ${slot.ref} (${slot.label}).` };
  if (part.keyed && rot !== 0) return { ok: false, reason: `${part.name} is keyed: it only goes in one way.` };
  const blocked = overlaps(board, slot).find((s) => a.placements.some((p) => p.slot === s.id && p.id !== ignoreId));
  if (blocked) return { ok: false, reason: `${slot.ref} shares header pins with ${blocked.ref}, which is already in use.` };
  return { ok: true };
}

/** Place a part (replacing whatever was in the slot). Returns the same assembly if the part cannot go there. */
export function placePart(board: BoardDef, a: Assembly, partType: string, slotId: string, rot: 0 | 180 = 0): { assembly: Assembly; check: PlaceCheck; id?: string } {
  const check = canPlace(board, a, partType, slotId, rot);
  if (!check.ok) return { assembly: a, check };
  const id = newId();
  return { assembly: { ...a, placements: [...a.placements.filter((p) => p.slot !== slotId), { id, part: partType, slot: slotId, rot }] }, check, id };
}

export function movePart(board: BoardDef, a: Assembly, id: string, slotId: string): { assembly: Assembly; check: PlaceCheck } {
  const p = a.placements.find((q) => q.id === id);
  if (!p) return { assembly: a, check: { ok: false, reason: "Part not found." } };
  if (p.slot === slotId) return { assembly: a, check: { ok: true } };
  const check = canPlace(board, a, p.part, slotId, p.rot, id);
  if (!check.ok) return { assembly: a, check };
  return { assembly: { ...a, placements: a.placements.filter((q) => q.slot !== slotId).map((q) => (q.id === id ? { ...q, slot: slotId } : q)) }, check };
}

/** Turn a part 180°. Keyed parts refuse: they only go in one way. Unpolarised parts turn, but nothing changes electrically. */
export function rotatePart(a: Assembly, id: string): { assembly: Assembly; check: PlaceCheck } {
  const p = a.placements.find((q) => q.id === id);
  if (!p) return { assembly: a, check: { ok: false, reason: "Part not found." } };
  const part = HW_PART_BY_TYPE[p.part];
  if (part?.keyed) return { assembly: a, check: { ok: false, reason: `${part.name} is keyed: it only fits one way round.` } };
  return { assembly: { ...a, placements: a.placements.map((q) => (q.id === id ? { ...q, rot: q.rot === 0 ? 180 : 0 } : q)) }, check: { ok: true } };
}

export function removePart(a: Assembly, id: string): Assembly {
  return { ...a, placements: a.placements.filter((p) => p.id !== id) };
}

const REVERSED_POLARITY: Record<string, { effect: Effect; message: (name: string) => string }> = {
  LEDs: { effect: "dead", message: (n) => `${n} is in backwards: the anode (long leg) must go to the + pad. Reversed, it blocks current and stays dark.` },
  Capacitors: { effect: "damage", message: (n) => `${n} is in backwards: the stripe (−) must go to the − pad. A reversed electrolytic leaks, heats up and can burst.` },
  Buzzers: { effect: "dead", message: (n) => `${n} is in backwards: + must go to the + pad. Reversed, an active buzzer stays silent.` },
  Power: { effect: "damage", message: (n) => `${n} is turned round: IN and OUT are swapped, so the raw supply is forced into the output. The regulator overheats and nothing gets 5 V.` },
};

/** Electrical check of one placed part: every pin against the net under it. */
export function checkPlacement(board: BoardDef, p: Placement): Issue[] {
  const part = HW_PART_BY_TYPE[p.part];
  const slot = slotOf(board, p.slot);
  const at = { slot: p.slot, placement: p.id };
  if (!part || !slot) return [{ level: "error", code: "unknown", message: "This part or position is not recognised.", ...at, effect: "dead" }];
  if (!fits(part, slot)) return [{ level: "error", code: "no-fit", message: `${part.name} does not fit ${slot.ref}.`, ...at, effect: "dead" }];
  if (part.keyed && p.rot !== 0) return [{ level: "error", code: "keyed", message: `${part.name} cannot go in that way round.`, ...at, effect: "dead" }];
  const name = `${part.name} in ${slot.ref}`;
  const out: Issue[] = [];
  const reverse = REVERSE_EFFECT[part.type];
  if (reverse && p.rot === 180) out.push({ level: "error", code: "reversed", message: reverse.message, ...at, effect: reverse.level });

  const reversedRule = REVERSED_POLARITY[part.category];
  part.pins.forEach((pin, i) => {
    const hole = holeOfPin(part, slot, p, i);
    const net = netOf(board, slot.nets[hole] ?? "");
    const label = `${part.name}'s ${pin.label} pin`;
    switch (pin.role) {
      case "anode": case "positive": case "reg-in":
        if (part.polarized && hole !== 0 && reversedRule) out.push({ level: reversedRule.effect === "damage" ? "error" : "warning", code: "polarity", message: reversedRule.message(name), ...at, effect: reversedRule.effect });
        break;
      case "supply":
        if (!net) { out.push({ level: "error", code: "no-supply", message: `${label} is not connected to anything.`, ...at, effect: "dead" }); break; }
        if (net.ground) { out.push({ level: "error", code: "reverse-supply", message: `${name}: VCC lands on GND and GND on a supply pin. Reverse polarity will destroy most modules. Turn it round.`, ...at, effect: "damage" }); break; }
        if (net.volts === undefined) { out.push({ level: "error", code: "supply-on-signal", message: `${label} lands on ${net.label}, a signal line, not a supply. The module gets no power.`, ...at, effect: "dead" }); break; }
        if (part.supply && net.volts > part.supply.max + 0.3) out.push({ level: "error", code: "over-voltage", message: `${name}: ${net.volts} V is above its ${part.supply.max} V maximum.`, ...at, effect: "damage" });
        else if (part.supply && net.volts < part.supply.min - 0.05) out.push({ level: "warning", code: "under-voltage", message: `${name}: ${net.volts} V is below its ${part.supply.min} V minimum, so it may not work reliably.`, ...at, effect: "warn" });
        break;
      case "ground":
        if (!net) { out.push({ level: "error", code: "no-ground", message: `${label} is not connected.`, ...at, effect: "dead" }); break; }
        if (net.volts !== undefined && !net.ground) {
          // Already reported as reversed supply when the part's VCC landed on GND.
          if (!out.some((x) => x.code === "reverse-supply")) out.push({ level: "error", code: "short", message: `${name}: its GND pin lands on ${net.label}. That shorts the supply through the module.`, ...at, effect: "damage" });
          break;
        }
        if (!net.ground) out.push({ level: "error", code: "no-ground", message: `${name}: its GND pin lands on ${net.label}, not ground, so no current can flow.`, ...at, effect: "dead" });
        break;
      case "digital-out": case "analog-out":
        if (!net) break;
        if (net.ground || net.volts !== undefined) { out.push({ level: "error", code: "output-short", message: `${name}: its ${pin.label} output is wired straight to ${net.label}. The output is shorted and the reading is meaningless.`, ...at, effect: "dead" }); break; }
        if (part.outputVolts && net.logicVolts && part.outputVolts > net.logicVolts + 0.3) out.push({ level: "error", code: "level", message: `${name}: its ${part.outputVolts} V ${pin.label} signal goes straight into a ${net.logicVolts} V pin (${net.label}). That stresses the microcontroller: use a voltage divider or level shifter.`, ...at, effect: "damage" });
        break;
      case "digital-in": case "pwm-in":
        if (!net) break;
        if (net.ground || net.volts !== undefined) out.push({ level: "error", code: "input-tied", message: `${name}: its ${pin.label} input is tied to ${net.label}, so the microcontroller cannot control it.`, ...at, effect: "dead" });
        break;
      case "sda": case "scl":
        if (net?.bus !== pin.role) out.push({ level: "error", code: "bus", message: `${name}: ${pin.label} must go to the ${pin.role.toUpperCase()} line, but it lands on ${net?.label ?? "nothing"}. The display will not answer on the I²C bus.`, ...at, effect: "dead" });
        break;
      case "uart-rx": case "uart-tx": {
        const want = pin.role === "uart-rx" ? "uart-tx" : "uart-rx";
        if (net?.bus !== want) out.push({ level: "error", code: "uart", message: `${name}: ${pin.label} must go to the microcontroller's ${want === "uart-tx" ? "TX" : "RX"} (the lines cross), but it lands on ${net?.label ?? "nothing"}. No data gets through.`, ...at, effect: "dead" });
        break;
      }
      default: break;
    }
  });
  // One message per fault kind is enough.
  return out.filter((x, i) => out.findIndex((y) => y.code === x.code) === i);
}

/** Every problem with the assembly: electrical faults per part, duplicates, overlaps and (in free build) what is still missing. */
export function checkAssembly(board: BoardDef, a: Assembly, opts: { missing?: boolean } = {}): Issue[] {
  const issues: Issue[] = [];
  const seen = new Map<string, Placement>();
  for (const p of a.placements) {
    const slot = slotOf(board, p.slot);
    if (seen.has(p.slot)) issues.push({ level: "error", code: "duplicate", message: `Two parts are in ${slot?.ref ?? p.slot}. Only one fits.`, slot: p.slot, placement: p.id, effect: "dead" });
    seen.set(p.slot, p);
    issues.push(...checkPlacement(board, p));
    const part = HW_PART_BY_TYPE[p.part];
    if (slot?.intended && part && !slot.intended.includes(part.type) && !issues.some((x) => x.placement === p.id && x.level === "error")) {
      issues.push({ level: "info", code: "not-reference", message: `${part.name} is in ${slot.ref}; the reference design uses ${slot.intended.map((t) => HW_PART_BY_TYPE[t]?.name ?? t).join(" or ")}.`, slot: p.slot, placement: p.id });
    }
  }
  for (const slot of board.slots) {
    const blocked = overlaps(board, slot).filter((s) => seen.has(s.id));
    if (seen.has(slot.id) && blocked.length) issues.push({ level: "error", code: "overlap", message: `${slot.ref} and ${blocked[0].ref} share header pins; only one connector can sit there.`, slot: slot.id, effect: "dead" });
  }
  if (opts.missing) {
    const missing = board.required.filter((slotId) => !seen.has(slotId)).map((slotId) => slotOf(board, slotId)).filter((s): s is SlotDef => Boolean(s));
    if (missing.length) issues.push({ level: "info", code: "incomplete", message: `Still to fit for the full reference build: ${missing.map((s) => `${s.ref} (${s.label})`).join(", ")}.` });
  }
  return issues;
}

export type Fitted = { placement?: Placement; part?: PartDef; status: "ok" | "missing" | "wrong-part" | Effect; reason: string };

/** What is in a slot and whether it can do its job. Boards use this to decide which functions work. */
export function fitted(board: BoardDef, a: Assembly, slotId: string, types?: string[]): Fitted {
  const slot = slotOf(board, slotId);
  const placement = placementIn(a, slotId);
  const part = placement ? HW_PART_BY_TYPE[placement.part] : undefined;
  if (!placement || !part) return { status: "missing", reason: `${slot?.ref ?? slotId} (${slot?.label ?? ""}) is empty.` };
  if (types && !types.includes(part.type)) return { placement, part, status: "wrong-part", reason: `${slot?.ref} holds a ${part.name}, which cannot do this job.` };
  const issues = checkPlacement(board, placement);
  for (const effect of ["damage", "dead", "warn"] as Effect[]) {
    const hit = issues.find((x) => x.effect === effect);
    if (hit) return { placement, part, status: effect, reason: hit.message };
  }
  return { placement, part, status: "ok", reason: "" };
}

/** True when the slot holds one of the types, the right way round, with no electrical fault. */
export const correct = (board: BoardDef, a: Assembly, slotId: string, types: string[]) => {
  const f = fitted(board, a, slotId, types);
  return f.status === "ok" || f.status === "warn";
};

/** LED current through a series resistor, mA. Pin and LED internal resistance keep a 0 Ω link finite (~25 Ω). */
export function ledCurrentMa(supply: number, vf: number, ohms: number) {
  return Math.max(0, ((supply - vf) / Math.max(25, ohms)) * 1000);
}
