// SPICE netlist export (ngspice / LTspice / any SPICE3 simulator), so a circuit from either lab can be
// checked in another simulator.
//
// Numbers are written in exponent form (2.2e3, not 2.2k): in SPICE "M" means milli, so suffixes are a
// classic source of mistakes. Node 0 is ground.
//
// Our solvers model an LED or diode as a straight line (off below its forward voltage Vf, then a
// series resistance). SPICE has no such element, so each is written as a standard exponential diode
// (emission coefficient N = 2, typical of LEDs) whose saturation current is chosen so the junction
// drops exactly Vf at 10 mA, with the same series resistance. At 10 mA both models agree; between 1 and
// 20 mA they differ by at most N·Vt·ln 10 ≈ 0.12 V in the LED's voltage, so currents agree to a few
// per cent in a circuit with a current-limiting resistor.

export const SPICE_VT = 0.025865;   // thermal voltage at 27 °C (SPICE's default temperature), volts
export const SPICE_LED_N = 2;
export const SPICE_ANCHOR_AMPS = 0.01;

export type SpiceCard =
  | { kind: "R"; name: string; a: string; b: string; ohms: number; note?: string }
  /** A source of `volts` (DC, or SIN amplitude when freq is set) behind its internal resistance rOut. */
  | { kind: "V"; name: string; plus: string; minus: string; volts: number; rOut: number; freq?: number; note?: string }
  | { kind: "D"; name: string; anode: string; cathode: string; vf: number; rs: number; bv?: number; note?: string }
  | { kind: "C"; name: string; a: string; b: string; farads: number; note?: string }
  | { kind: "L"; name: string; a: string; b: string; henries: number; note?: string }
  | { kind: "Q"; name: string; c: string; b: string; e: string; beta: number; note?: string }
  /** An ammeter: a 0 V source, whose current SPICE reports as I(name). */
  | { kind: "A"; name: string; a: string; b: string; note?: string };

export type SpiceDeck = { title: string; cards: SpiceCard[]; ground: string; header?: string[]; notExported?: string[]; tran?: { step: number; stop: number } };

/** A number SPICE reads the same everywhere. */
export const spiceNum = (n: number) => (Number.isInteger(n) && Math.abs(n) < 1e6 ? String(n) : Number(n.toPrecision(6)).toExponential().replace("e+", "e"));
/** Saturation current that makes the junction drop `vf` at 10 mA (see the top of this file). */
export const ledIs = (vf: number) => SPICE_ANCHOR_AMPS * Math.exp(-vf / (SPICE_LED_N * SPICE_VT));

const clean = (s: string) => s.replace(/[^A-Za-z0-9_]/g, "_");

export function writeSpice(deck: SpiceDeck): string {
  // Node names: ground is 0; the rest made SPICE-safe and unique.
  const nodeNames = new Map<string, string>([[deck.ground, "0"]]);
  const used = new Set(["0"]);
  const nodeOf = (n: string) => {
    let name = nodeNames.get(n);
    if (name) return name;
    const base = clean(n) || "N";
    name = /^[0-9]/.test(base) || base === "0" ? `N${base}` : base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}_${i}`;
    used.add(name.toLowerCase());
    nodeNames.set(n, name);
    return name;
  };
  const elNames = new Set<string>();
  const elName = (prefix: string, n: string) => {
    let name = `${prefix}${clean(n)}`;
    for (let i = 2; elNames.has(name.toLowerCase()); i++) name = `${prefix}${clean(n)}_${i}`;
    elNames.add(name.toLowerCase());
    return name;
  };
  const models = new Map<string, string>();
  const lines: string[] = [];
  const out = [`* ${deck.title.replace(/[\r\n]+/g, " ")}`, ...(deck.header ?? []).map((h) => `* ${h}`)];
  for (const c of deck.cards) {
    // Notes go on their own comment line: inline comment markers differ between simulators.
    if (c.note) lines.push(`* ${c.note.replace(/[\r\n]+/g, " ")}`);
    switch (c.kind) {
      case "R": lines.push(`${elName("R", c.name)} ${nodeOf(c.a)} ${nodeOf(c.b)} ${spiceNum(c.ohms)}`); break;
      case "V": {
        // Ideal source to an inner node, then its internal resistance to the + terminal.
        const v = elName("V", c.name), inner = nodeOf(`${c.name}_int`);
        const value = c.freq ? `DC 0 SIN(0 ${spiceNum(c.volts)} ${spiceNum(c.freq)})` : `DC ${spiceNum(c.volts)}`;
        lines.push(`${v} ${inner} ${nodeOf(c.minus)} ${value}`, `${elName("R", `${c.name}_out`)} ${inner} ${nodeOf(c.plus)} ${spiceNum(c.rOut)}`);
        break;
      }
      case "D": {
        const model = `D_VF${clean(c.vf.toFixed(2))}_RS${clean(spiceNum(c.rs))}${c.bv ? `_BV${clean(c.bv.toFixed(2))}` : ""}`;
        models.set(model, `.model ${model} D(IS=${spiceNum(ledIs(c.vf))} N=${SPICE_LED_N} RS=${spiceNum(c.rs)}${c.bv ? ` BV=${spiceNum(c.bv)} IBV=1e-3` : ""})`);
        lines.push(`${elName("D", c.name)} ${nodeOf(c.anode)} ${nodeOf(c.cathode)} ${model}`);
        break;
      }
      case "C": lines.push(`${elName("C", c.name)} ${nodeOf(c.a)} ${nodeOf(c.b)} ${spiceNum(c.farads)}`); break;
      case "L": lines.push(`${elName("L", c.name)} ${nodeOf(c.a)} ${nodeOf(c.b)} ${spiceNum(c.henries)}`); break;
      case "Q": {
        const model = `QNPN_BF${clean(spiceNum(c.beta))}`;
        models.set(model, `.model ${model} NPN(BF=${spiceNum(c.beta)})`);
        lines.push(`${elName("Q", c.name)} ${nodeOf(c.c)} ${nodeOf(c.b)} ${nodeOf(c.e)} ${model}`);
        break;
      }
      case "A": {
        const v = elName("V", `AM_${c.name}`);
        lines.push(`* ammeter: its current is I(${v})`, `${v} ${nodeOf(c.a)} ${nodeOf(c.b)} DC 0`);
        break;
      }
    }
  }
  if (deck.notExported?.length) out.push("*", "* Not in this netlist (no standard SPICE element; modelled by behaviour in STEMBuild):", ...deck.notExported.map((n) => `*   ${n}`));
  out.push("*", ...lines);
  if (models.size) out.push("*", ...models.values());
  out.push("*", deck.tran ? `.tran ${spiceNum(deck.tran.step)} ${spiceNum(deck.tran.stop)}` : ".op", ".end", "");
  return out.join("\n");
}
