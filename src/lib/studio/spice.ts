// Maker Studio breadboard → SPICE netlist: exactly the elements the DC solve uses (solve.ts), so another
// simulator can check the numbers STEMBuild shows.

import { writeSpice, type SpiceCard } from "@/lib/circuit-sim/spice";
import type { BoardSnapshot, Nets, StudioDoc } from "@/lib/studio/circuit";
import { breadboardElements, BATTERY_OHMS, LED_OHMS, PIN_OHMS, PULLUP_OHMS, RAIL33_OHMS, RAIL5_OHMS } from "@/lib/studio/solve";
import { endpointLabel } from "@/lib/studio/validate";

export function breadboardSpice(doc: Pick<StudioDoc, "parts" | "wires" | "name">, nets: Nets, board: BoardSnapshot, opts: { running?: boolean; burnt?: ReadonlySet<string> } = {}): string {
  const { els, gnd, unsolved } = breadboardElements(doc, nets, board, opts.burnt);
  // Readable node names: supply pins and Arduino pins by name, the rest N1, N2...
  const names = new Map<string, string>([[gnd, "GND"]]);
  for (const [net, info] of nets.info) {
    if (names.has(net)) continue;
    if (info.v5) names.set(net, "VCC_5V");
    else if (info.v33) names.set(net, "VCC_3V3");
    else if (info.pins.length) names.set(net, [...info.pins].sort().join("_"));
  }
  let n = 0;
  const node = (net: string) => { if (!names.has(net)) names.set(net, `N${++n}`); return names.get(net)!; };
  const label = (id: string) => endpointLabel({ parts: doc.parts, wires: [] }, `${id.split(":")[0]}:`).trim();

  const cards: SpiceCard[] = els.map((e): SpiceCard => {
    if (e.kind === "r") return { kind: "R", name: e.id, a: node(e.a), b: node(e.b), ohms: e.ohms, note: `${label(e.id)}${e.id.includes(":") ? ` (${e.id.endsWith(":1") ? "end 1 to wiper" : "wiper to end 2"})` : ""}` };
    if (e.kind === "d") return { kind: "D", name: e.id, anode: node(e.anode), cathode: node(e.cathode), vf: e.vf, rs: e.rs, note: `${label(e.id)}${e.id.includes(":") ? ` ${({ r: "red", g: "green", b: "blue" } as Record<string, string>)[e.id.split(":")[1]] ?? ""}` : ""}: Vf ${e.vf} V, ${e.rs} Ω` };
    const note = e.id === "rail:5V" ? `Arduino 5V pin (${RAIL5_OHMS} Ω)` : e.id === "rail:3V3" ? `Arduino 3V3 pin (${RAIL33_OHMS} Ω)`
      : e.id.startsWith("pin:") ? (e.rOut === PULLUP_OHMS ? `${e.id.slice(4)} INPUT_PULLUP (${PULLUP_OHMS} Ω pull-up)` : `${e.id.slice(4)} OUTPUT ${e.volts > 0 ? "HIGH" : "LOW"} (${PIN_OHMS} Ω output resistance)`)
        : `${label(e.id)} (${BATTERY_OHMS} Ω inside)`;
    return { kind: "V", name: e.id, plus: node(e.plus), minus: node(e.minus), volts: e.volts, rOut: e.rOut, note };
  });
  return writeSpice({
    title: `${doc.name?.trim() || "Maker Studio circuit"} (STEMBuild Maker Studio breadboard)`,
    ground: "GND",
    cards,
    header: [
      opts.running ? "Board state: the running sketch at the moment of export (PWM pins at their HIGH level)." : "Board state: not running, so the Arduino's pins are inputs (only 5V, 3V3 and batteries drive current).",
      `Models as in STEMBuild's solve: pin ${PIN_OHMS} Ω, pull-up ${PULLUP_OHMS} Ω, 5V pin ${RAIL5_OHMS} Ω, 3V3 pin ${RAIL33_OHMS} Ω, battery ${BATTERY_OHMS} Ω, LED Vf by colour + ${LED_OHMS} Ω.`,
      "LEDs: exponential diodes matched to STEMBuild's straight-line model at 10 mA (see the .model lines).",
    ],
    notExported: unsolved.map((id) => `${label(id)} (${id})`),
  });
}
