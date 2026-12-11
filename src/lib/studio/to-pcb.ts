// Maker Studio breadboard → PCB Studio schematic, with the same nets.
//
// Every part goes onto the schematic as a symbol, and every connected pin gets a net label carrying its
// net's name; labels with the same name join (as in KiCad), so the schematic's netlist is the breadboard's.
// Parts with a verified footprint in PCB Studio's library become that part. The Arduino and every part
// without a verified footprint (modules, sensors, servos...) become pin headers: they stay off the board
// and plug in with jumper wires, as on a real shield. No footprint is made up.

import { buildNets, type StudioDoc } from "@/lib/studio/circuit";
import { PART_BY_TYPE, isGround, type PartType } from "@/lib/studio/parts";
import { LIB_BY_ID } from "@/lib/pcb/library";
import { addPart, blankDoc, type PcbDoc, type SchLabel } from "@/lib/pcb/model";
import { schPins, syncToPcb } from "@/lib/pcb/schematic";

/** Maker Studio parts with a verified PCB footprint: library part, and Maker pin → symbol pin number. */
const ON_BOARD: Partial<Record<PartType, { libId: string; pins: Record<string, string> }>> = {
  resistor: { libId: "r-axial", pins: { a: "1", b: "2" } },
  // LED_D5.0mm: pad 1 = cathode (flat side), 2 = anode.
  led: { libId: "led-5mm", pins: { cathode: "1", anode: "2" } },
  button: { libId: "sw-tact6", pins: { a: "1", b: "2" } },
  // Screw terminal: 1 = +, 2 = −.
  battery: { libId: "terminal-2", pins: { plus: "1", minus: "2" } },
  // The Maker Studio MOSFET is an IRLZ44N: 1 = gate, 2 = drain, 3 = source.
  mosfet: { libId: "q-irlz44n", pins: { g: "1", d: "2", s: "3" } },
};
const HEADER_SIZES = [2, 3, 4, 6, 8];
const POWER = new Set(["GND", "+5V", "+3V3"]);

export type PcbHandoff = {
  doc: PcbDoc;
  /** Part on the board for each Maker Studio part (by Maker id): its reference, and whether it is an off-board connector. */
  parts: Record<string, { ref: string; offBoard: boolean }>;
  /** Arduino pins used, and the header references that carry them. */
  arduino: { pins: string[]; refs: string[] };
  /** One sentence for the user. */
  summary: string;
};

const ohmsValue = (ohms: number) => ohms >= 1e6 ? `${+(ohms / 1e6).toFixed(2)}M` : ohms >= 1000 ? `${+(ohms / 1000).toFixed(2)}k` : `${ohms}`;

export function breadboardToPcb(studio: Pick<StudioDoc, "parts" | "wires" | "name">): PcbHandoff {
  const nets = buildNets(studio);
  // Net names: power rails and Arduino pins by name, the rest N1, N2...
  const names = new Map<string, string>();
  for (const [net, info] of nets.info) {
    names.set(net, info.gnd ? "GND" : info.v5 ? "+5V" : info.v33 ? "+3V3" : [...info.pins].sort()[0]);
  }
  // How many pins each net reaches: a net with one pin is not a connection.
  const reach = new Map<string, number>();
  const endpoints = [
    ...studio.parts.filter((p) => p.type !== "breadboard").flatMap((p) => PART_BY_TYPE[p.type].pins.map((pin) => `${p.id}:${pin.id}`)),
    ...[...new Set(studio.wires.flatMap((w) => [w.a, w.b]).filter((e) => e.startsWith("uno:")).map((e) => `uno:${isGround(e.slice(4)) ? "GND" : e.slice(4)}`))],
  ];
  for (const e of endpoints) { const n = nets.of(e); reach.set(n, (reach.get(n) ?? 0) + 1); }
  let anon = 0;
  const netName = (endpoint: string): string | null => {
    const n = nets.of(endpoint);
    if ((reach.get(n) ?? 0) < 2 && !names.has(n)) return null;
    if (!names.has(n)) names.set(n, `N${++anon}`);
    return names.get(n)!;
  };

  const doc = blankDoc(`${studio.name?.trim() || "Maker Studio circuit"} (from breadboard)`);
  const labels: SchLabel[] = [];
  const parts: PcbHandoff["parts"] = {};
  let slot = 0;
  const place = () => { const i = slot++; return { x: 6 + (i % 5) * 14, y: 6 + Math.floor(i / 5) * 14 }; };
  /**
   * Put a library part on the schematic, with its symbol pins labelled. pinNets: symbol pin number → net;
   * null leaves a pin open (PCB Studio then reports it as not connected). spare: pins with no part pin
   * behind them, flagged as not connected on purpose.
   */
  const put = (libId: string, value: string, pinNets: Record<string, string | null>, spare: ReadonlySet<string> = new Set()) => {
    const lib = LIB_BY_ID[libId];
    const part = { ...addPart(doc, lib, place()), value: value.slice(0, 40) };
    doc.parts.push(part);
    for (const pin of schPins({ parts: [part] })) {
      const name = pinNets[pin.num];
      if (name) labels.push({ id: `l${labels.length + 1}`, x: pin.at.x, y: pin.at.y, name, ...(POWER.has(name) ? { power: true } : {}) });
      else if (spare.has(pin.num)) labels.push({ id: `l${labels.length + 1}`, x: pin.at.x, y: pin.at.y, name: "NC", nc: true });
    }
    return part.ref;
  };
  /** Off-board connector(s) for a list of nets, in order: headers of 2–8 pins; spare header pins marked not connected. */
  const headers = (value: string, list: (string | null)[]) => {
    const refs: string[] = [];
    for (let i = 0; i < list.length; i += 8) {
      const chunk = list.slice(i, i + 8);
      const size = HEADER_SIZES.find((s) => s >= chunk.length)!;
      refs.push(put(`header-1x${size}`, list.length > 8 ? `${value} ${i / 8 + 1}` : value, Object.fromEntries(Array.from({ length: size }, (_, k) => [String(k + 1), chunk[k] ?? null])),
        new Set(Array.from({ length: size - chunk.length }, (_, k) => String(chunk.length + k + 1)))));
    }
    return refs;
  };

  // The Arduino: one header with every pin the circuit uses (power first, then pins in order).
  const used = [...new Set(studio.wires.flatMap((w) => [w.a, w.b]).filter((e) => e.startsWith("uno:")).map((e) => (isGround(e.slice(4)) ? "GND" : e.slice(4))))];
  const order = (p: string) => (p === "5V" ? 0 : p === "3V3" ? 1 : p === "GND" ? 2 : p.startsWith("D") ? 3 + Number(p.slice(1)) : 40 + Number(p.slice(1)));
  used.sort((a, b) => order(a) - order(b));
  const arduinoRefs = used.length ? headers("Arduino", used.map((p) => netName(`uno:${p}`))) : [];

  let onBoard = 0, offBoard = 0;
  for (const p of studio.parts) {
    if (p.type === "breadboard") continue;
    const def = PART_BY_TYPE[p.type];
    const map = ON_BOARD[p.type];
    if (map) {
      const value = p.type === "resistor" ? ohmsValue(Number(p.props.ohms ?? 220))
        : p.type === "led" ? `LED ${String(p.props.colour ?? "red")}`
          : p.type === "battery" ? `Battery ${Number(p.props.volts ?? 6)} V` : LIB_BY_ID[map.libId].value;
      parts[p.id] = { ref: put(map.libId, value, Object.fromEntries(Object.entries(map.pins).map(([pin, num]) => [num, netName(`${p.id}:${pin}`)]))), offBoard: false };
      onBoard++;
    } else {
      const refs = headers(def.name, def.pins.map((pin) => netName(`${p.id}:${pin.id}`)));
      parts[p.id] = { ref: refs.join(", "), offBoard: true };
      offBoard++;
    }
  }
  doc.labels = labels;
  const synced = syncToPcb(doc).doc;
  const summary = `From the breadboard: ${onBoard} part${onBoard === 1 ? "" : "s"} on the board`
    + (offBoard ? `, ${offBoard} off-board part${offBoard === 1 ? "" : "s"} as pin headers (no verified footprint, so they plug in with wires)` : "")
    + (arduinoRefs.length ? `, and the Arduino's ${used.length} connection${used.length === 1 ? "" : "s"} on ${arduinoRefs.join(", ")}` : "")
    + ". Nets match the breadboard. Place the parts on the board, then route.";
  return { doc: synced, parts, arduino: { pins: used, refs: arduinoRefs }, summary };
}

/** Browser handoff from Maker Studio to PCB Studio (read once, then removed). */
export const PCB_HANDOFF_KEY = "stembuild-pcb-handoff-v1";
