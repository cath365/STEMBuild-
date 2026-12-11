// Circuit lab → SPICE netlist, with the circuit lab engine's own part values (engine.ts).
// Wires, closed switches and held buttons join their two nodes; open ones are left out.

import { isDynamic, LED_VF, ldrOhms, potSplit, terminals, thermistorOhms, type SimElement } from "./engine";
import { writeSpice, type SpiceCard } from "./spice";

// The engine's constants (engine.ts): kept equal by tests/unit/spice.test.ts.
export const LAB = { sourceOhms: 0.05, ledRs: 12, diodeVf: 0.7, diodeRs: 0.5, lampOhms: 20, motorOhms: 10, buzzerOhms: 400, fuseOhms: 0.05, voltmeterOhms: 1e7 };

const NOT_SPICE: Partial<Record<SimElement["kind"], string>> = { opamp: "op-amp", timer555: "555 timer", relay: "relay" };

export function circuitLabSpice(elements: SimElement[], opts: { title?: string; pressed?: ReadonlySet<string> } = {}): string {
  const pressed = opts.pressed ?? new Set<string>();
  // Join nodes connected by wires, closed switches and held buttons; all ground symbols are one node.
  const parent = new Map<string, string>();
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const joins = (e: SimElement) => e.kind === "wire" || (e.kind === "switch" && e.closed) || (e.kind === "button" && pressed.has(e.id));
  for (const e of elements) if (joins(e)) { const [a, b] = terminals(e); union(a, b); }
  const grounds = elements.filter((e) => e.kind === "ground").map((e) => terminals(e)[0]);
  for (const g of grounds.slice(1)) union(g, grounds[0]);
  // Ground as the engine picks it: a ground symbol, else the first source's −, else the first node.
  const source = elements.find((e) => e.kind === "battery" || e.kind === "ac");
  const ground = find(grounds[0] ?? (source ? terminals(source)[0] : elements.length ? terminals(elements[0])[0] : "0,0"));
  const n = (t: string) => { const r = find(t); return r === ground ? "GROUND" : `N_${r.replace(",", "_").replace(/-/g, "m")}`; };

  const cards: SpiceCard[] = [];
  const left: string[] = [];
  for (const e of elements) {
    const [a, b, c] = terminals(e).map(n);
    switch (e.kind) {
      case "battery": cards.push({ kind: "V", name: e.id, plus: b, minus: a, volts: e.value ?? 9, rOut: LAB.sourceOhms, note: "battery" }); break;
      case "ac": cards.push({ kind: "V", name: e.id, plus: b, minus: a, volts: e.value ?? 6, rOut: LAB.sourceOhms, freq: e.freq ?? 50, note: `AC ${e.value ?? 6} V peak, ${e.freq ?? 50} Hz` }); break;
      case "resistor": cards.push({ kind: "R", name: e.id, a, b, ohms: Math.max(0.01, e.value ?? 1000) }); break;
      case "potentiometer": { const [r1, r2] = potSplit(e); cards.push({ kind: "R", name: `${e.id}_1`, a, b: c, ohms: r1, note: "potentiometer, end to wiper" }, { kind: "R", name: `${e.id}_2`, a: c, b, ohms: r2, note: "potentiometer, wiper to end" }); break; }
      case "ldr": cards.push({ kind: "R", name: e.id, a, b, ohms: ldrOhms(e), note: `LDR at light ${e.light ?? 0.5}` }); break;
      case "thermistor": cards.push({ kind: "R", name: e.id, a, b, ohms: thermistorOhms(e), note: `NTC thermistor at ${e.celsius ?? 25} °C` }); break;
      case "fuse": cards.push({ kind: "R", name: e.id, a, b, ohms: LAB.fuseOhms, note: `fuse, ${e.value ?? 1} A (blowing is not modelled)` }); break;
      case "lamp": cards.push({ kind: "R", name: e.id, a, b, ohms: LAB.lampOhms, note: "lamp, 6 V 0.3 A" }); break;
      case "motor": cards.push({ kind: "R", name: e.id, a, b, ohms: LAB.motorOhms, note: "motor (as its winding resistance)" }); break;
      case "buzzer": cards.push({ kind: "R", name: e.id, a, b, ohms: LAB.buzzerOhms, note: "buzzer" }); break;
      case "voltmeter": cards.push({ kind: "R", name: e.id, a, b, ohms: LAB.voltmeterOhms, note: "voltmeter input (10 MΩ): read V(+) − V(−) across it" }); break;
      case "ammeter": cards.push({ kind: "A", name: e.id, a, b }); break;
      case "led": cards.push({ kind: "D", name: e.id, anode: a, cathode: b, vf: LED_VF[e.colour ?? "red"], rs: LAB.ledRs, note: `${e.colour ?? "red"} LED` }); break;
      case "diode": cards.push({ kind: "D", name: e.id, anode: a, cathode: b, vf: LAB.diodeVf, rs: LAB.diodeRs, note: "diode" }); break;
      case "zener": cards.push({ kind: "D", name: e.id, anode: a, cathode: b, vf: LAB.diodeVf, rs: LAB.diodeRs, bv: e.value ?? 5.1, note: `Zener ${e.value ?? 5.1} V` }); break;
      case "capacitor": cards.push({ kind: "C", name: e.id, a, b, farads: Math.max(1e-12, e.value ?? 100e-6) }); break;
      case "inductor": cards.push({ kind: "L", name: e.id, a, b, henries: Math.max(1e-6, e.value ?? 0.01) }); break;
      case "npn": cards.push({ kind: "Q", name: e.id, c: a, e: b, b: c, beta: e.value ?? 100, note: "NPN (SPICE's standard transistor model with this β)" }); break;
      case "switch": case "button": if (!joins(e)) left.push(`${e.kind} ${e.id}: open`); break;
      case "wire": case "ground": break;
      default: left.push(`${NOT_SPICE[e.kind] ?? e.kind} ${e.id}`);
    }
  }
  const ac = elements.filter((e) => e.kind === "ac").map((e) => e.freq ?? 50);
  const stop = ac.length ? 5 / Math.min(...ac) : 0.1;
  return writeSpice({
    title: opts.title?.trim() || "STEMBuild circuit lab",
    ground: "GROUND",
    cards,
    header: [
      grounds.length ? "Node 0 is the circuit's ground symbol." : source ? "No ground symbol: node 0 is the first source's − terminal (as in the circuit lab)." : "No ground symbol or source: node 0 is the first part's first terminal.",
      "LEDs and diodes: exponential diodes matched to the circuit lab's straight-line model at 10 mA (see the .model lines).",
      ...(left.some((l) => l.endsWith(": open")) ? [`Left out because they are open: ${left.filter((l) => l.endsWith(": open")).map((l) => l.split(":")[0]).join(", ")}.`] : []),
    ],
    notExported: left.filter((l) => !l.endsWith(": open")),
    ...(isDynamic(elements) ? { tran: { step: stop / 2000, stop } } : {}),
  });
}
