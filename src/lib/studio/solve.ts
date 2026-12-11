// Maker Studio's breadboard as a solved circuit: the nets (circuit.ts buildNets) and the board's pin
// states become a DC network for the solver (circuit-sim/dc.ts), which gives every net's voltage and
// every part's current. This is what the Inspector and the multimeter show; the parts' own behaviour
// (circuit.ts simulate) is unchanged.
//
// Models, and where their numbers come from:
// - An Arduino output pin: 5 V or 0 V behind 25 Ω, the ATmega328P's output resistance (its datasheet's
//   pin driver curves: about 4.5 V at 20 mA from a 5 V supply). A PWM pin is solved while HIGH.
// - INPUT_PULLUP: 35 kΩ to 5 V (the datasheet gives 20 to 50 kΩ). INPUT: nothing (high impedance).
// - 5V rail 0.05 Ω, 3V3 rail 0.5 Ω; a battery pack 0.5 Ω inside.
// - Resistor and photoresistor: their value. Potentiometer: 10 kΩ split at the wiper.
// - LED: its colour's forward voltage, then 15 Ω (the same model the parts' behaviour uses).
// Parts with their own electronics (modules, sensors, motors, displays) are not in the solve: they are
// listed as such, never given made-up numbers.

import { solveDc, type DcElement } from "@/lib/circuit-sim/dc";
import { LED_COLOURS, PART_BY_TYPE, RESISTOR_VALUES, type PartType } from "@/lib/studio/parts";
import type { BoardSnapshot, Nets, StudioDoc, Warning } from "@/lib/studio/circuit";
import { endpointLabel } from "@/lib/studio/validate";

export const PIN_OHMS = 25, PULLUP_OHMS = 35_000, RAIL5_OHMS = 0.05, RAIL33_OHMS = 0.5, BATTERY_OHMS = 0.5, LED_OHMS = 15, POT_OHMS = 10_000;

/** Parts joined into the nets themselves (contacts), or with no electrical role of their own. */
const CONTACTS = new Set<PartType>(["breadboard", "button", "switch", "tilt-switch"]);
/** Parts the solver models. */
export const SOLVED = new Set<PartType>(["resistor", "ldr", "potentiometer", "led", "rgb-led", "battery"]);

export type PartReading = {
  /** Volts across the part (first pin minus second: a − b, anode − cathode, + − −; a potentiometer's wiper to GND). */
  volts: number;
  /** Amps through it (a→b, anode→cathode, delivered by a battery). */
  amps: number;
  watts: number;
  /** RGB LED: each colour's current. */
  channels?: Record<string, number>;
};
export type PinReading = { pin: string; volts: number; /** Out of the pin (negative: into it). */ amps: number; mode: "output" | "pullup"; pwm?: number };
export type BreadboardSolve = {
  converged: boolean;
  /** Voltage of the net an endpoint (`part:pin` or `uno:PIN`) is on, to GND; undefined if it is on no solved net. */
  voltsAt: (endpoint: string) => number | undefined;
  /** The net an endpoint is on (endpoints on the same net are joined by wires, strips or contacts). */
  netOf: (endpoint: string) => string;
  parts: Record<string, PartReading>;
  /** Arduino pins that drive something (OUTPUT or INPUT_PULLUP). */
  pins: PinReading[];
  /** Current drawn from the 5V and 3V3 pins. */
  rails: { v5: number; v33: number };
  /** Parts on the bench that are modelled by their behaviour only, not in this solve. */
  unsolved: string[];
};

const pinIndex = (pin: string) => Number(pin.slice(1));

/**
 * The breadboard as DC elements: exactly what the solver solves (and what the SPICE export writes).
 * Element ids: part ids, `part:1`/`part:2` for a potentiometer's halves, `part:r|g|b` for an RGB LED's
 * colours, `pin:D13` for a driven pin, `rail:5V` and `rail:3V3` for the supply pins.
 */
export function breadboardElements(doc: Pick<StudioDoc, "parts" | "wires">, nets: Nets, board: BoardSnapshot, burnt: ReadonlySet<string> = new Set()) {
  const gnd = nets.of("uno:GND");
  const els: DcElement[] = [];
  const pinIds: { id: string; pin: string; mode: "output" | "pullup"; pwm?: number }[] = [];
  let rail5: string | null = null, rail33: string | null = null;
  for (const [net, info] of nets.info) {
    if (info.v5 && !rail5) { rail5 = `rail:5V`; els.push({ kind: "v", id: rail5, plus: net, minus: gnd, volts: 5, rOut: RAIL5_OHMS }); }
    if (info.v33 && !rail33) { rail33 = `rail:3V3`; els.push({ kind: "v", id: rail33, plus: net, minus: gnd, volts: 3.3, rOut: RAIL33_OHMS }); }
    for (const pin of info.pins) {
      if (!/^D\d+$/.test(pin)) continue;
      const i = pinIndex(pin), mode = board.mode[i];
      if (mode === "output") {
        const duty = board.duty[i] ?? 0, id = `pin:${pin}`;
        els.push({ kind: "v", id, plus: net, minus: gnd, volts: duty > 0.001 ? 5 : 0, rOut: PIN_OHMS });
        pinIds.push({ id, pin, mode: "output", ...(duty > 0.001 && duty < 0.999 ? { pwm: duty } : {}) });
      } else if (mode === "pullup") {
        const id = `pin:${pin}`;
        els.push({ kind: "v", id, plus: net, minus: gnd, volts: 5, rOut: PULLUP_OHMS });
        pinIds.push({ id, pin, mode: "pullup" });
      }
    }
  }
  const unsolved: string[] = [];
  for (const p of doc.parts) {
    const of = (pin: string) => nets.of(`${p.id}:${pin}`);
    switch (p.type) {
      case "resistor": case "ldr": {
        const r = nets.resistors.find((x) => x.id === p.id);
        if (r) els.push({ kind: "r", id: p.id, a: of("a"), b: of("b"), ohms: r.ohms });
        break;
      }
      case "potentiometer": {
        const pos = Math.min(1, Math.max(0, Number(p.props.position ?? 0.5)));
        els.push({ kind: "r", id: `${p.id}:1`, a: of("end1"), b: of("wiper"), ohms: Math.max(1, pos * POT_OHMS) }, { kind: "r", id: `${p.id}:2`, a: of("wiper"), b: of("end2"), ohms: Math.max(1, (1 - pos) * POT_OHMS) });
        break;
      }
      case "led":
        if (!burnt.has(p.id)) els.push({ kind: "d", id: p.id, anode: of("anode"), cathode: of("cathode"), vf: LED_COLOURS[(p.props.colour as keyof typeof LED_COLOURS) ?? "red"]?.vf ?? 2, rs: LED_OHMS });
        break;
      case "rgb-led":
        if (!burnt.has(p.id)) for (const [ch, colour] of [["r", "red"], ["g", "green"], ["b", "blue"]] as const) els.push({ kind: "d", id: `${p.id}:${ch}`, anode: of(ch), cathode: of("common"), vf: LED_COLOURS[colour].vf, rs: LED_OHMS });
        break;
      case "battery":
        els.push({ kind: "v", id: p.id, plus: of("plus"), minus: of("minus"), volts: Number(p.props.volts ?? 6), rOut: BATTERY_OHMS });
        break;
      default:
        if (!CONTACTS.has(p.type)) unsolved.push(p.id);
    }
  }
  return { els, gnd, pinIds, rail5, rail33, unsolved };
}

export function solveBreadboard(doc: Pick<StudioDoc, "parts" | "wires">, nets: Nets, board: BoardSnapshot, burnt: ReadonlySet<string> = new Set()): BreadboardSolve {
  const { els, gnd, pinIds, rail5, rail33, unsolved } = breadboardElements(doc, nets, board, burnt);
  const res = solveDc(els, gnd);
  const v = (net: string) => res.volts.get(net) ?? (net === gnd ? 0 : undefined);
  const parts: Record<string, PartReading> = {};
  for (const p of doc.parts) {
    if (!SOLVED.has(p.type)) continue;
    const of = (pin: string) => nets.of(`${p.id}:${pin}`);
    const across = (a: string, b: string) => (v(of(a)) ?? 0) - (v(of(b)) ?? 0);
    if (p.type === "resistor" || p.type === "ldr") {
      const amps = res.current.get(p.id) ?? 0, volts = across("a", "b");
      parts[p.id] = { volts, amps, watts: Math.abs(volts * amps) };
    } else if (p.type === "potentiometer") {
      const i1 = res.current.get(`${p.id}:1`) ?? 0, i2 = res.current.get(`${p.id}:2`) ?? 0;
      const amps = Math.max(Math.abs(i1), Math.abs(i2));
      parts[p.id] = { volts: v(of("wiper")) ?? 0, amps, watts: Math.abs(i1 * across("end1", "wiper")) + Math.abs(i2 * across("wiper", "end2")) };
    } else if (p.type === "led") {
      const amps = burnt.has(p.id) ? 0 : res.current.get(p.id) ?? 0, volts = across("anode", "cathode");
      parts[p.id] = { volts, amps, watts: Math.max(0, volts * amps) };
    } else if (p.type === "rgb-led") {
      const channels = Object.fromEntries(["r", "g", "b"].map((ch) => [ch, burnt.has(p.id) ? 0 : res.current.get(`${p.id}:${ch}`) ?? 0]));
      const amps = channels.r + channels.g + channels.b;
      parts[p.id] = { volts: Math.max(...["r", "g", "b"].map((ch) => across(ch, "common"))), amps, watts: ["r", "g", "b"].reduce((t, ch) => t + Math.max(0, across(ch, "common") * channels[ch]), 0), channels };
    } else if (p.type === "battery") {
      const amps = res.current.get(p.id) ?? 0, volts = across("plus", "minus");
      parts[p.id] = { volts, amps, watts: volts * amps };
    }
  }
  return {
    converged: res.converged,
    netOf: nets.of,
    voltsAt: (endpoint) => v(nets.of(endpoint)),
    parts,
    pins: pinIds.map((p) => ({ pin: p.pin, volts: v(nets.of(`uno:${p.pin}`)) ?? 0, amps: res.current.get(p.id) ?? 0, mode: p.mode, ...(p.pwm !== undefined ? { pwm: p.pwm } : {}) })),
    rails: { v5: rail5 ? res.current.get(rail5) ?? 0 : 0, v33: rail33 ? res.current.get(rail33) ?? 0 : 0 },
    unsolved,
  };
}

/** A value with its unit, for people: 0.0123 A → "12.3 mA". */
export function reading(value: number, unit: "V" | "A" | "W"): string {
  const a = Math.abs(value);
  if (a < 1e-9) return `0 ${unit}`;
  if (unit !== "V" && a < 1e-3) return `${(value * 1e6).toFixed(a < 1e-5 ? 2 : 0)} µ${unit}`;
  if (unit !== "V" && a < 1) return `${(value * 1000).toFixed(a < 0.01 ? 2 : 1)} m${unit}`;
  return `${value.toFixed(a < 10 ? 2 : 1)} ${unit}`;
}

/** Why a part has no readings (for the Inspector). */
export const unsolvedNote = (type: PartType) => `${PART_BY_TYPE[type].name}: shown by what it does (its own electronics are not in the circuit solve), so no measured voltage or current is given.`;

/** The two terminals of each part the meter can read a current through, and the current from the first to the second inside it. */
const TERMINALS: Partial<Record<PartType, { pins: [string, string]; through: (r: PartReading) => number }>> = {
  resistor: { pins: ["a", "b"], through: (r) => r.amps },
  ldr: { pins: ["a", "b"], through: (r) => r.amps },
  led: { pins: ["anode", "cathode"], through: (r) => r.amps },
  // A battery delivers current out of +, so inside it flows from − to +.
  battery: { pins: ["plus", "minus"], through: (r) => -r.amps },
};

export type MeterReading = {
  /** V(red) − V(black); undefined when a probe is on a point the solve does not cover. */
  volts?: number;
  /** Solved parts connected directly between the two probes, with the current through each from the red side to the black side. */
  parts: { id: string; amps: number; watts: number }[];
  /** Why there is no reading, or what to keep in mind about it. */
  note?: string;
};

/**
 * What a multimeter with its red probe on `red` and its black probe on `black` shows, from the circuit solve.
 * The current is the current through the part between the probes (the solve knows it without breaking
 * the circuit, which a real meter would need to do).
 */
export function meter(doc: Pick<StudioDoc, "parts">, solved: BreadboardSolve, red: string | null, black: string | null): MeterReading {
  if (!red || !black) return { parts: [], note: "Place both probes: click a pin or a breadboard hole." };
  const nr = solved.netOf(red), nb = solved.netOf(black);
  if (nr === nb) return { volts: 0, parts: [], note: "Both probes are on the same connection, so there is no voltage between them." };
  const vr = solved.voltsAt(red), vb = solved.voltsAt(black);
  const parts: MeterReading["parts"] = [];
  for (const p of doc.parts) {
    const t = TERMINALS[p.type], r = solved.parts[p.id];
    if (!t || !r) continue;
    const n1 = solved.netOf(`${p.id}:${t.pins[0]}`), n2 = solved.netOf(`${p.id}:${t.pins[1]}`);
    if (n1 === nr && n2 === nb) parts.push({ id: p.id, amps: t.through(r), watts: r.watts });
    else if (n1 === nb && n2 === nr) parts.push({ id: p.id, amps: -t.through(r), watts: r.watts });
  }
  if (vr === undefined || vb === undefined) {
    return { parts, note: `The ${vr === undefined ? "red" : "black"} probe is on a point that is not connected into the solved circuit (nothing there, or only parts with their own electronics), so there is no steady reading.` };
  }
  return { volts: vr - vb, parts };
}

/**
 * Limits the solved currents are checked against, with their sources:
 * - ATmega328P datasheet, "Absolute Maximum Ratings" and DC characteristics: 40 mA per I/O pin (absolute
 *   maximum), 20 mA recommended for normal use, 200 mA through the VCC and GND pins together.
 * - Arduino Uno Rev3 specification: 50 mA from the 3.3 V pin; the 5 V pin on USB is limited by the
 *   board's 500 mA resettable fuse (and the USB port's 500 mA).
 * - A typical 5 mm indicator LED: 20 mA continuous, 30 mA absolute maximum.
 * - A standard through-hole resistor: ¼ W.
 */
export const LIMITS = { pinRecommended: 0.02, pinMax: 0.04, chipTotal: 0.2, rail5: 0.5, rail33: 0.05, ledContinuous: 0.02, ledMax: 0.03, resistorWatts: 0.25 };

/** The smallest standard resistor that brings an LED to about 15 mA, given its series resistor. */
function ledResistor(doc: Pick<StudioDoc, "parts">, solved: BreadboardSolve, ledId: string, anode: string, cathode: string, vf: number): number | null {
  const na = solved.netOf(`${ledId}:${anode}`), nc = solved.netOf(`${ledId}:${cathode}`);
  for (const r of doc.parts) {
    if (r.type !== "resistor") continue;
    const ends = [solved.netOf(`${r.id}:a`), solved.netOf(`${r.id}:b`)];
    for (const [near, far] of [[ends[0], ends[1]], [ends[1], ends[0]]]) {
      // In series on the anode side (far end towards the supply) or on the cathode side (far end towards GND).
      const drive = near === na ? (solved.voltsAt(`${r.id}:${far === ends[0] ? "a" : "b"}`) ?? 0) - (solved.voltsAt(`${ledId}:${cathode}`) ?? 0)
        : near === nc ? (solved.voltsAt(`${ledId}:${anode}`) ?? 0) - (solved.voltsAt(`${r.id}:${far === ends[0] ? "a" : "b"}`) ?? 0) : null;
      if (drive === null || drive <= vf) continue;
      const need = (drive - vf) / 0.015 - LED_OHMS;
      return RESISTOR_VALUES.find((v) => v >= need) ?? RESISTOR_VALUES[RESISTOR_VALUES.length - 1];
    }
  }
  return null;
}

/**
 * Problems the solved circuit shows, with the computed numbers, what they mean and the fix. Each names
 * the part to highlight when there is one.
 */
export function solveWarnings(doc: Pick<StudioDoc, "parts">, solved: BreadboardSolve): Warning[] {
  const out: Warning[] = [];
  const name = (id: string) => endpointLabel({ parts: doc.parts, wires: [] }, `${id}:`).trim();
  const mA = (a: number) => reading(Math.abs(a), "A");
  // The solved part on a net that carries the most current: the one to highlight for a pin or rail.
  const loadOn = (net: string) => {
    let best: { id: string; amps: number } | null = null;
    for (const p of doc.parts) {
      const t = TERMINALS[p.type], r = solved.parts[p.id];
      if (!t || !r || p.type === "battery") continue;
      if (t.pins.some((pin) => solved.netOf(`${p.id}:${pin}`) === net) && (!best || Math.abs(r.amps) > best.amps)) best = { id: p.id, amps: Math.abs(r.amps) };
    }
    return best?.id;
  };

  let total = 0;
  for (const pin of solved.pins) {
    const a = Math.abs(pin.amps);
    total += a;
    const dir = pin.amps >= 0 ? "supplies" : "takes in";
    const partId = loadOn(solved.netOf(`uno:${pin.pin}`));
    if (a > LIMITS.pinMax) out.push({ level: "error", ...(partId ? { partId } : {}), message: `${pin.pin} ${dir} ${mA(a)}: over the ATmega328P's 40 mA absolute maximum for one pin, which can permanently damage the pin. Add more resistance in series, or let the pin switch a transistor that carries the load.` });
    else if (a > LIMITS.pinRecommended) out.push({ level: "warning", ...(partId ? { partId } : {}), message: `${pin.pin} ${dir} ${mA(a)}: above the 20 mA recommended for one pin (40 mA is the absolute maximum). The pin's voltage sags and the chip warms; use a larger resistor to stay under 20 mA.` });
  }
  if (total > LIMITS.chipTotal) out.push({ level: "error", message: `The pins together carry ${mA(total)}: over the 200 mA the ATmega328P can pass through its VCC and GND pins. Move loads to transistors or a driver board.` });
  if (solved.rails.v5 > LIMITS.rail5) out.push({ level: "error", message: `The 5V pin is supplying ${mA(solved.rails.v5)}: over the 500 mA a USB port and the Uno's fuse allow, so the board resets or the fuse cuts out. Look for a short from 5V to GND, and power motors from a separate supply with a shared GND.` });
  if (solved.rails.v33 > LIMITS.rail33) out.push({ level: "error", message: `The 3V3 pin is supplying ${mA(solved.rails.v33)}: over the 50 mA it is rated for. Power this from 5V through a regulator, or a separate supply.` });

  for (const p of doc.parts) {
    const r = solved.parts[p.id];
    if (!r) continue;
    if (p.type === "led" || p.type === "rgb-led") {
      const channels: [string, number, string, number][] = p.type === "led"
        ? [["", r.amps, "anode", LED_COLOURS[(p.props.colour as keyof typeof LED_COLOURS) ?? "red"]?.vf ?? 2]]
        : (["r", "g", "b"] as const).map((ch) => [` ${({ r: "red", g: "green", b: "blue" })[ch]}`, r.channels?.[ch] ?? 0, ch, LED_COLOURS[({ r: "red", g: "green", b: "blue" } as const)[ch]].vf]);
      for (const [ch, a, anode, vf] of channels) {
        if (a <= LIMITS.ledContinuous) continue;
        const fit = ledResistor(doc, solved, p.id, anode, p.type === "led" ? "cathode" : "common", vf);
        const fix = fit ? `Use a ${fit >= 1000 ? `${fit / 1000} kΩ` : `${fit} Ω`} resistor or larger (about 15 mA).` : "Add a 220 Ω resistor in series (about 15 mA from 5 V).";
        out.push(a > LIMITS.ledMax
          ? { level: "error", partId: p.id, message: `${name(p.id)}${ch}: ${mA(a)} flows through it, over the 30 mA a typical 5 mm LED can take, so it will burn out. ${fix}` }
          : { level: "warning", partId: p.id, message: `${name(p.id)}${ch}: ${mA(a)} flows through it, above the 20 mA a typical 5 mm LED is rated for continuously: very bright, and it wears out early. ${fix}` });
      }
    }
    if ((p.type === "resistor" || p.type === "ldr") && r.watts > LIMITS.resistorWatts) {
      out.push({ level: "error", partId: p.id, message: `${name(p.id)} turns ${reading(r.watts, "W")} into heat, more than the ¼ W a standard resistor can take, so it gets hot and may burn. Use a larger value, or a ½ W resistor.` });
    }
  }
  return out;
}
