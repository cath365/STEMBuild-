// Live circuit simulator engine (in the spirit of Falstad's applet): components sit between grid
// points; every step solves the node voltages with modified nodal analysis, then advances time.
//
// Every two-terminal branch is a conductance G in series with an EMF E, so the current a→b is
// I = G·(Va − Vb − E). Batteries, AC sources, capacitors and inductors (backward-Euler companion
// models), LEDs, diodes and Zeners (piecewise-linear) all fit that form. The NPN transistor adds a
// base-emitter diode plus a voltage-controlled collector current (β·Ib) that saturates at about
// 0.2 V; the op-amp is a high-gain voltage-controlled source that saturates at ±12 V.

export type SimKind =
  | "wire" | "battery" | "ac" | "resistor" | "led" | "diode" | "lamp" | "motor" | "buzzer"
  | "switch" | "button" | "capacitor" | "npn" | "ground" | "voltmeter" | "ammeter"
  | "potentiometer" | "ldr" | "thermistor" | "fuse" | "inductor" | "zener" | "relay" | "timer555" | "opamp";
export type LedColour = "red" | "yellow" | "green" | "blue" | "white";

/** Grid coordinates. For a battery (x1,y1) is −, (x2,y2) is +. For an LED/diode/Zener (x1,y1) is the anode.
 *  Three-terminal parts have their third terminal two grid units beside the middle (sidePoint):
 *  NPN collector→emitter + base; potentiometer end→end + wiper; op-amp −in→out + +in;
 *  555 +V→0 V + output. A relay's coil runs (x1,y1)→(x2,y2) and its contacts are two units beside it. */
export type SimElement = {
  id: string;
  kind: SimKind;
  x1: number; y1: number; x2: number; y2: number;
  /** Volts (battery, AC peak, Zener), ohms (resistor, potentiometer), farads (capacitor, 555 timing
   *  capacitor), henries (inductor), amps (fuse rating), β (npn). */
  value?: number;
  /** AC frequency in Hz. */
  freq?: number;
  colour?: LedColour;
  closed?: boolean;
  /** Potentiometer wiper position 0..1. */
  position?: number;
  /** LDR light level 0 (dark) .. 1 (bright). */
  light?: number;
  /** Thermistor temperature in °C. */
  celsius?: number;
  /** 555 timing resistors in ohms. */
  r1?: number;
  r2?: number;
};

export const LED_VF: Record<LedColour, number> = { red: 1.9, yellow: 2.0, green: 2.1, blue: 2.9, white: 2.9 };
export const LED_HEX: Record<LedColour, string> = { red: "#ff3b30", yellow: "#ffd60a", green: "#30d158", blue: "#3b8bff", white: "#f5f7fa" };
const LED_RS = 12, DIODE_VF = 0.7, DIODE_RS = 0.5, ZENER_RS = 2;
// An open switch must leak far less than the tiny conductance that anchors floating nodes to ground.
const WIRE_G = 1000, SOURCE_R = 0.05, OPEN_G = 1e-12, LEAK_G = 1e-9;
// Lamp: a 6 V, 0.3 A bulb (20 Ω, full brightness at 1.8 W).
const LAMP_OHMS = 20, LAMP_WATTS = 1.8, MOTOR_OHMS = 10, BUZZER_OHMS = 400;
const VBE = 0.7, RBE = 100, VCE_SAT = 0.2, RCE_SAT = 1;
const FUSE_OHMS = 0.05, RELAY_COIL_OHMS = 100, RELAY_PULL_IN = 0.03, RELAY_DROP_OUT = 0.015;
const OPAMP_GAIN = 1e5, OPAMP_ROUT = 50, OPAMP_RAIL = 12;
const TIMER_SUPPLY_OHMS = 10_000, TIMER_OUT_OHMS = 10;
export const LED_BURN_AMPS = 0.06;
export const SHORT_AMPS = 5;

export const node = (x: number, y: number) => `${x},${y}`;

/** A point two grid units beside the middle of the element (to the left when it runs downwards). */
export function sidePoint(e: SimElement, k = 2) {
  const dx = e.x2 - e.x1, dy = e.y2 - e.y1, len = Math.hypot(dx, dy) || 1;
  return { x: Math.round((e.x1 + e.x2) / 2 - (dy / len) * k), y: Math.round((e.y1 + e.y2) / 2 + (dx / len) * k) };
}
/** Where the base of an NPN transistor sits. */
export const basePoint = (e: SimElement) => sidePoint(e);

function offset(e: SimElement, x: number, y: number) {
  const dx = e.x2 - e.x1, dy = e.y2 - e.y1, len = Math.hypot(dx, dy) || 1;
  return node(Math.round(x - (dy / len) * 2), Math.round(y + (dx / len) * 2));
}

const THREE_TERMINAL = new Set<SimKind>(["npn", "potentiometer", "opamp", "timer555"]);

export function terminals(e: SimElement): string[] {
  if (e.kind === "ground") return [node(e.x1, e.y1)];
  if (THREE_TERMINAL.has(e.kind)) { const s = sidePoint(e); return [node(e.x1, e.y1), node(e.x2, e.y2), node(s.x, s.y)]; }
  if (e.kind === "relay") return [node(e.x1, e.y1), node(e.x2, e.y2), offset(e, e.x1, e.y1), offset(e, e.x2, e.y2)];
  return [node(e.x1, e.y1), node(e.x2, e.y2)];
}

export type ElementReading = {
  /** Current from the first terminal to the second (collector→emitter for an NPN, out of the output pin for a 555 or op-amp). */
  current: number;
  voltage: number;
  power: number;
  /** 0..1 for LEDs, lamps, motors and buzzers. */
  level?: number;
  burnt?: boolean;
  /** NPN only. */
  base?: number;
  state?: "off" | "on" | "active" | "saturated" | "forward" | "breakdown" | "high" | "low" | "linear";
  /** A second value worth showing: wiper or output volts, resistance, frequency, contact current. */
  aux?: number;
};

export type SimState = {
  time: number;
  capVolts: Map<string, number>;
  indAmps: Map<string, number>;
  /** Burnt-out LEDs and blown fuses, with the current that destroyed them; open circuits until reset. */
  burnt: Map<string, number>;
  /** Last state of each nonlinear element, as a starting guess for the next step. */
  conducting: Map<string, string>;
  /** Brief events (an inductor spike) kept on screen until a given simulation time. */
  notices: Map<string, { text: string; until: number }>;
};

export type StepResult = {
  ok: boolean;
  voltages: Map<string, number>;
  readings: Map<string, ElementReading>;
  warnings: string[];
};

export function createState(): SimState {
  return { time: 0, capVolts: new Map(), indAmps: new Map(), burnt: new Map(), conducting: new Map(), notices: new Map() };
}

function solve(a: Float64Array[], b: Float64Array) {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    if (Math.abs(a[pivot][col]) < 1e-20) return null;
    if (pivot !== col) { [a[col], a[pivot]] = [a[pivot], a[col]]; const t = b[col]; b[col] = b[pivot]; b[pivot] = t; }
    const rowC = a[col];
    for (let row = col + 1; row < n; row++) {
      const factor = a[row][col] / rowC[col];
      if (factor === 0) continue;
      const r = a[row];
      for (let k = col; k < n; k++) r[k] -= factor * rowC[k];
      b[row] -= factor * b[col];
    }
  }
  const x = new Float64Array(n);
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row];
    for (let k = row + 1; k < n; k++) sum -= a[row][k] * x[k];
    x[row] = sum / a[row][row];
  }
  return x;
}

type Branch = { a: string; b: string; g: number; e: number };

// ---------- Part models ----------

export const potSplit = (e: SimElement) => {
  const r = Math.max(10, e.value ?? 10_000), p = Math.min(1, Math.max(0, e.position ?? 0.5));
  return [Math.max(1, r * p), Math.max(1, r * (1 - p))] as const;
};
/** LDR: about 200 kΩ in the dark, 1 kΩ in bright light. */
export const ldrOhms = (e: SimElement) => 10 ** (5.3 - 2.3 * Math.min(1, Math.max(0, e.light ?? 0.5)));
/** NTC thermistor: 10 kΩ at 25 °C, B = 3950. */
export const thermistorOhms = (e: SimElement) => 10_000 * Math.exp(3950 * (1 / ((e.celsius ?? 25) + 273.15) - 1 / 298.15));
/** 555 astable: period and high time from R1, R2 and C. */
export function timer555(e: SimElement) {
  const r1 = Math.max(100, e.r1 ?? 10_000), r2 = Math.max(100, e.r2 ?? 47_000), c = Math.max(1e-9, e.value ?? 10e-6);
  const high = 0.693 * (r1 + r2) * c, low = 0.693 * r2 * c;
  return { period: high + low, high, frequency: 1 / (high + low), duty: high / (high + low) };
}

/**
 * Advances the circuit by `dt` seconds. `pressed` holds the ids of push buttons being held.
 * Pass dt = 0 for a DC operating point (capacitors open, inductors short).
 */
export function step(elements: SimElement[], state: SimState, dt: number, pressed: ReadonlySet<string> = new Set()): StepResult {
  const warnings: string[] = [];
  const readings = new Map<string, ElementReading>();
  if (!elements.length) return { ok: true, voltages: new Map(), readings, warnings };

  // Ground: every ground symbol's node, else the first battery's − terminal, else the first node.
  const grounds = new Set(elements.filter((e) => e.kind === "ground").map((e) => node(e.x1, e.y1)));
  const source = elements.find((e) => e.kind === "battery" || e.kind === "ac");
  if (!grounds.size) grounds.add(source ? node(source.x1, source.y1) : terminals(elements[0])[0]);
  const groundNode = [...grounds][0];
  const all = [...new Set(elements.flatMap(terminals))];
  const unknowns = all.filter((n) => !grounds.has(n));
  const index = new Map(unknowns.map((n, i) => [n, i]));
  const t = state.time + dt;

  const fixed: Branch[] = [];
  const NONLINEAR = new Set<SimKind>(["led", "diode", "zener", "npn", "relay", "opamp", "timer555"]);
  const nonlinear = elements.filter((e) => NONLINEAR.has(e.kind) && !state.burnt.has(e.id));
  for (const e of elements) {
    const [a, b, c] = terminals(e);
    switch (e.kind) {
      case "wire": case "ammeter": fixed.push({ a, b, g: WIRE_G, e: 0 }); break;
      case "battery": fixed.push({ a, b, g: 1 / SOURCE_R, e: -(e.value ?? 9) }); break;
      case "ac": fixed.push({ a, b, g: 1 / SOURCE_R, e: -(e.value ?? 6) * Math.sin(2 * Math.PI * (e.freq ?? 50) * t) }); break;
      case "resistor": fixed.push({ a, b, g: 1 / Math.max(0.01, e.value ?? 1000), e: 0 }); break;
      case "potentiometer": { const [r1, r2] = potSplit(e); fixed.push({ a, b: c, g: 1 / r1, e: 0 }, { a: c, b, g: 1 / r2, e: 0 }); break; }
      case "ldr": fixed.push({ a, b, g: 1 / ldrOhms(e), e: 0 }); break;
      case "thermistor": fixed.push({ a, b, g: 1 / thermistorOhms(e), e: 0 }); break;
      case "fuse": fixed.push({ a, b, g: state.burnt.has(e.id) ? OPEN_G : 1 / FUSE_OHMS, e: 0 }); break;
      case "lamp": fixed.push({ a, b, g: 1 / LAMP_OHMS, e: 0 }); break;
      case "motor": fixed.push({ a, b, g: 1 / MOTOR_OHMS, e: 0 }); break;
      case "buzzer": fixed.push({ a, b, g: 1 / BUZZER_OHMS, e: 0 }); break;
      case "voltmeter": fixed.push({ a, b, g: 1e-7, e: 0 }); break;
      case "switch": fixed.push({ a, b, g: e.closed ? WIRE_G : OPEN_G, e: 0 }); break;
      case "button": fixed.push({ a, b, g: pressed.has(e.id) ? WIRE_G : OPEN_G, e: 0 }); break;
      case "capacitor": {
        const cap = Math.max(1e-12, e.value ?? 100e-6);
        fixed.push(dt > 0 ? { a, b, g: cap / dt, e: state.capVolts.get(e.id) ?? 0 } : { a, b, g: OPEN_G, e: 0 });
        break;
      }
      case "inductor": {
        // I = I_prev + (dt/L)·V  →  conductance dt/L with EMF −I_prev·L/dt. In DC an inductor is a wire.
        const g = dt > 0 ? dt / Math.max(1e-6, e.value ?? 0.01) : WIRE_G;
        fixed.push({ a, b, g, e: dt > 0 ? -(state.indAmps.get(e.id) ?? 0) / g : 0 });
        break;
      }
      case "relay": fixed.push({ a, b, g: 1 / RELAY_COIL_OHMS, e: 0 }); break;
      case "timer555": fixed.push({ a, b, g: 1 / TIMER_SUPPLY_OHMS, e: 0 }); break;
      case "led": case "diode": case "zener": if (state.burnt.has(e.id)) fixed.push({ a, b, g: OPEN_G, e: 0 }); break;
      case "npn": case "opamp": case "ground": break;
    }
  }

  // Piecewise-linear devices: guess each one's state, solve, correct, repeat until consistent.
  const mode = new Map(nonlinear.map((e) => [e.id, state.conducting.get(e.id) ?? (e.kind === "opamp" ? "linear" : "off")]));
  let x: Float64Array | null = null;
  const v = (n: string) => (grounds.has(n) ? 0 : x ? x[index.get(n)!] : 0);
  for (let iteration = 0; iteration < 60; iteration++) {
    const n = unknowns.length;
    const A = Array.from({ length: n }, () => new Float64Array(n));
    const B = new Float64Array(n);
    for (let i = 0; i < n; i++) A[i][i] += LEAK_G;
    const stamp = ({ a, b, g, e }: Branch) => {
      const ia = index.get(a), ib = index.get(b);
      if (ia !== undefined) { A[ia][ia] += g; B[ia] += g * e; }
      if (ib !== undefined) { A[ib][ib] += g; B[ib] -= g * e; }
      if (ia !== undefined && ib !== undefined) { A[ia][ib] -= g; A[ib][ia] -= g; }
    };
    const put = (row: number | undefined, col: number | undefined, value: number) => { if (row !== undefined && col !== undefined) A[row][col] += value; };
    fixed.forEach(stamp);
    for (const e of nonlinear) {
      const m = mode.get(e.id)!;
      const [p, q, s, s2] = terminals(e);
      switch (e.kind) {
        case "led": case "diode":
          stamp(m === "on" ? { a: p, b: q, g: 1 / (e.kind === "led" ? LED_RS : DIODE_RS), e: e.kind === "led" ? LED_VF[e.colour ?? "red"] : DIODE_VF } : { a: p, b: q, g: OPEN_G, e: 0 });
          break;
        case "zener":
          stamp(m === "forward" ? { a: p, b: q, g: 1 / DIODE_RS, e: DIODE_VF } : m === "breakdown" ? { a: p, b: q, g: 1 / ZENER_RS, e: -(e.value ?? 5.1) } : { a: p, b: q, g: OPEN_G, e: 0 });
          break;
        case "relay":
          stamp({ a: s, b: s2, g: m === "on" ? WIRE_G : OPEN_G, e: 0 });
          break;
        case "timer555":
          // Output referenced to the 555's 0 V pin: about Vcc − 1.7 V when high, near 0 V when low.
          stamp({ a: s, b: q, g: 1 / TIMER_OUT_OHMS, e: m === "high" ? Math.max(0, v(p) - v(q)) - 1.7 : 0.05 });
          break;
        case "opamp": {
          const g = 1 / OPAMP_ROUT, out = index.get(q), plus = index.get(s), minus = index.get(p);
          if (m === "high" || m === "low") { stamp({ a: q, b: groundNode, g, e: m === "high" ? OPAMP_RAIL : -OPAMP_RAIL }); break; }
          // Linear: the output pulls towards gain × (V+ − V−) through its output resistance.
          put(out, out, g); put(out, plus, -g * OPAMP_GAIN); put(out, minus, g * OPAMP_GAIN);
          break;
        }
        case "npn": {
          const gbe = 1 / RBE, beta = e.value ?? 100;
          if (m === "off") { stamp({ a: s, b: q, g: OPEN_G, e: 0 }); stamp({ a: p, b: q, g: OPEN_G, e: 0 }); break; }
          stamp({ a: s, b: q, g: gbe, e: VBE });
          if (m === "saturated") { stamp({ a: p, b: q, g: 1 / RCE_SAT, e: VCE_SAT }); break; }
          // Active: Ic = β·gbe·(Vb − Ve − VBE), flowing from collector to emitter.
          const gm = beta * gbe, ic = index.get(p), ie = index.get(q), ibx = index.get(s);
          put(ic, ibx, gm); put(ic, ie, -gm); if (ic !== undefined) B[ic] += gm * VBE;
          put(ie, ibx, -gm); put(ie, ie, gm); if (ie !== undefined) B[ie] -= gm * VBE;
          stamp({ a: p, b: q, g: OPEN_G, e: 0 });
          break;
        }
      }
    }
    x = solve(A, B);
    if (!x) break;
    let changed = false;
    for (const e of nonlinear) {
      const m = mode.get(e.id)!;
      const [p, q, s] = terminals(e);
      let next = m;
      switch (e.kind) {
        case "led": case "diode": {
          const vf = e.kind === "led" ? LED_VF[e.colour ?? "red"] : DIODE_VF;
          const drop = v(p) - v(q);
          if (m === "off" && drop > vf + 1e-6) next = "on";
          else if (m === "on" && drop < vf - 1e-6) next = "off";
          break;
        }
        case "zener": {
          const drop = v(p) - v(q), vz = e.value ?? 5.1;
          if (m === "off") next = drop > DIODE_VF + 1e-6 ? "forward" : -drop > vz + 1e-6 ? "breakdown" : "off";
          else if (m === "forward" && drop < DIODE_VF - 1e-6) next = "off";
          else if (m === "breakdown" && -drop < vz - 1e-6) next = "off";
          break;
        }
        case "timer555": {
          // High for 0.693·(R1+R2)·C, low for 0.693·R2·C; needs at least 4.5 V to run.
          const info = timer555(e);
          next = (t % info.period) < info.high && v(p) - v(q) >= 4.5 ? "high" : "low";
          break;
        }
        case "relay": {
          // Pull-in above 30 mA, drop-out below 15 mA, so the contacts do not chatter.
          const coil = Math.abs(v(p) - v(q)) / RELAY_COIL_OHMS;
          if (m === "off" && coil > RELAY_PULL_IN) next = "on";
          else if (m === "on" && coil < RELAY_DROP_OUT) next = "off";
          break;
        }
        case "opamp": {
          const target = OPAMP_GAIN * (v(s) - v(p));
          if (m === "linear") next = target > OPAMP_RAIL ? "high" : target < -OPAMP_RAIL ? "low" : "linear";
          else if (m === "high" && target < OPAMP_RAIL) next = "linear";
          else if (m === "low" && target > -OPAMP_RAIL) next = "linear";
          break;
        }
        case "npn": {
          const vbe = v(s) - v(q), vce = v(p) - v(q), ib = (vbe - VBE) / RBE;
          if (m === "off") { if (vbe > VBE + 1e-6) next = "active"; }
          else if (ib < -1e-9) next = "off";
          else if (m === "active" && vce < VCE_SAT - 1e-6) next = "saturated";
          else if (m === "saturated" && (vce - VCE_SAT) / RCE_SAT > (e.value ?? 100) * ib) next = "active";
          break;
        }
      }
      if (next !== m) { mode.set(e.id, next); changed = true; }
    }
    if (!changed) break;
  }
  if (!x) return { ok: false, voltages: new Map(), readings, warnings: ["This circuit cannot be solved. A loop made only of batteries and wires is the usual cause."] };

  const voltages = new Map(all.map((n) => [n, Math.abs(v(n)) < 1e-9 ? 0 : v(n)]));
  const branchCurrent = (a: string, b: string, g: number, emf: number) => g * (v(a) - v(b) - emf);
  for (const e of elements) {
    const [a, b, c, d] = terminals(e);
    const voltage = e.kind === "ground" ? 0 : v(a) - v(b);
    let current = 0;
    const reading: ElementReading = { current: 0, voltage, power: 0 };
    const m = mode.get(e.id);
    switch (e.kind) {
      case "wire": case "ammeter": current = branchCurrent(a, b, WIRE_G, 0); break;
      case "battery": current = branchCurrent(a, b, 1 / SOURCE_R, -(e.value ?? 9)); break;
      case "ac": current = branchCurrent(a, b, 1 / SOURCE_R, -(e.value ?? 6) * Math.sin(2 * Math.PI * (e.freq ?? 50) * t)); break;
      case "resistor": current = voltage / Math.max(0.01, e.value ?? 1000); break;
      case "potentiometer": { const [r1] = potSplit(e); current = (v(a) - v(c)) / r1; reading.aux = v(c) - v(b); break; }
      case "ldr": { const r = ldrOhms(e); current = voltage / r; reading.aux = r; break; }
      case "thermistor": { const r = thermistorOhms(e); current = voltage / r; reading.aux = r; break; }
      case "fuse": {
        if (state.burnt.has(e.id)) { reading.burnt = true; warnings.push(`A fuse blew at ${state.burnt.get(e.id)!.toFixed(1)} A and protected the circuit. Find the fault, then press Reset to fit a new fuse.`); break; }
        current = voltage / FUSE_OHMS;
        if (Math.abs(current) > (e.value ?? 1)) { state.burnt.set(e.id, Math.abs(current)); reading.burnt = true; warnings.push(`A fuse blew at ${Math.abs(current).toFixed(1)} A and protected the circuit. Find the fault, then press Reset to fit a new fuse.`); }
        break;
      }
      case "lamp": current = voltage / LAMP_OHMS; reading.level = Math.min(1, (voltage * current) / LAMP_WATTS); break;
      case "motor": current = voltage / MOTOR_OHMS; reading.level = Math.min(1, Math.abs(current) / 0.5) * Math.sign(current); break;
      case "buzzer": current = voltage / BUZZER_OHMS; reading.level = current > 0.004 ? Math.min(1, current / 0.02) : 0; break;
      case "voltmeter": current = voltage * 1e-7; break;
      case "switch": current = branchCurrent(a, b, e.closed ? WIRE_G : OPEN_G, 0); break;
      case "button": current = branchCurrent(a, b, pressed.has(e.id) ? WIRE_G : OPEN_G, 0); break;
      case "capacitor": {
        const cap = Math.max(1e-12, e.value ?? 100e-6);
        current = dt > 0 ? (cap / dt) * (voltage - (state.capVolts.get(e.id) ?? 0)) : 0;
        if (dt > 0) state.capVolts.set(e.id, voltage);
        break;
      }
      case "inductor": {
        current = dt > 0 ? (state.indAmps.get(e.id) ?? 0) + (dt / Math.max(1e-6, e.value ?? 0.01)) * voltage : branchCurrent(a, b, WIRE_G, 0);
        state.indAmps.set(e.id, current);
        break;
      }
      case "relay": {
        current = voltage / RELAY_COIL_OHMS;
        reading.state = m === "on" ? "on" : "off";
        reading.aux = branchCurrent(c, d, m === "on" ? WIRE_G : OPEN_G, 0);
        break;
      }
      case "timer555": {
        // Current delivered by the output pin into the circuit.
        current = -branchCurrent(c, b, 1 / TIMER_OUT_OHMS, m === "high" ? Math.max(0, voltage) - 1.7 : 0.05);
        reading.state = m === "high" ? "high" : "low";
        reading.aux = timer555(e).frequency;
        if (voltage < 4.5 && voltage > 0.5) warnings.push("The 555 timer needs at least 4.5 V between its + and 0 V pins.");
        break;
      }
      case "opamp": {
        const out = v(b);
        current = m === "linear" ? (OPAMP_GAIN * (v(c) - v(a)) - out) / OPAMP_ROUT : ((m === "high" ? OPAMP_RAIL : -OPAMP_RAIL) - out) / OPAMP_ROUT;
        reading.state = m === "linear" ? "linear" : m === "high" ? "high" : "low";
        reading.aux = out;
        break;
      }
      case "led": case "diode": {
        if (state.burnt.has(e.id)) {
          reading.burnt = true;
          warnings.push(`An LED burnt out at ${(state.burnt.get(e.id)! * 1000).toFixed(0)} mA. LEDs need a series resistor to keep the current near 10–20 mA. Fix the circuit, then press Reset to fit a new LED.`);
          break;
        }
        const on = m === "on";
        const vf = e.kind === "led" ? LED_VF[e.colour ?? "red"] : DIODE_VF;
        current = on ? (voltage - vf) / (e.kind === "led" ? LED_RS : DIODE_RS) : 0;
        if (e.kind === "led") {
          reading.level = Math.min(1, Math.max(0, current) / 0.015);
          if (current > LED_BURN_AMPS) {
            state.burnt.set(e.id, current);
            reading.burnt = true;
            warnings.push(`An LED burnt out at ${(current * 1000).toFixed(0)} mA. LEDs need a series resistor to keep the current near 10–20 mA. Fix the circuit, then press Reset to fit a new LED.`);
          }
        }
        break;
      }
      case "zener": {
        current = m === "forward" ? (voltage - DIODE_VF) / DIODE_RS : m === "breakdown" ? (voltage + (e.value ?? 5.1)) / ZENER_RS : 0;
        reading.state = m === "forward" ? "forward" : m === "breakdown" ? "breakdown" : "off";
        break;
      }
      case "npn": {
        const ib = m === "off" || !m ? 0 : Math.max(0, (v(c) - v(b) - VBE) / RBE);
        current = m === "off" || !m ? 0 : m === "saturated" ? (voltage - VCE_SAT) / RCE_SAT : (e.value ?? 100) * ib;
        reading.base = ib;
        reading.state = !m || m === "off" ? "off" : (m as "active" | "saturated");
        break;
      }
      case "ground": break;
    }
    if (e.kind === "led" || e.kind === "diode") reading.state = m === "on" && !reading.burnt ? "on" : "off";
    reading.current = Math.abs(current) < 1e-12 ? 0 : current;
    reading.power = Math.abs(voltage * current);
    readings.set(e.id, reading);
    if ((e.kind === "battery" || e.kind === "ac") && Math.abs(current) > SHORT_AMPS) warnings.push(`Short circuit: the source is delivering ${Math.abs(current).toFixed(0)} A. Real wires and batteries would overheat.`);
    if ((e.kind === "resistor" || e.kind === "potentiometer") && reading.power > 0.5) warnings.push(`A ${e.kind} is dissipating ${reading.power.toFixed(2)} W: an ordinary ¼ W part would overheat.`);
    // A spike lasts microseconds, so keep its warning on screen for two seconds of simulated time.
    if (e.kind === "inductor" && dt > 0 && Math.abs(voltage) > 50) state.notices.set(`spike:${e.id}`, { text: `The inductor produced a ${Math.abs(voltage) > 1000 ? "spike of over 1000 V" : `${Math.abs(voltage).toFixed(0)} V spike`} when its current was interrupted. A flyback diode across it prevents this.`, until: t + 2 });
  }
  for (const e of nonlinear) state.conducting.set(e.id, mode.get(e.id)!);
  for (const [key, notice] of state.notices) { if (notice.until < t) state.notices.delete(key); else warnings.push(notice.text); }
  state.time = t;
  return { ok: true, voltages, readings, warnings: [...new Set(warnings)] };
}

/** True if the circuit changes over time, so it must be stepped continuously. */
export function isDynamic(elements: SimElement[]) {
  return elements.some((e) => e.kind === "capacitor" || e.kind === "ac" || e.kind === "inductor" || e.kind === "timer555");
}

/** Engineering formatting: 0.0123 A → "12.3 mA". */
export function si(value: number, unit: string) {
  const abs = Math.abs(value);
  if (abs === 0) return `0 ${unit}`;
  const [scale, prefix] = abs >= 1e6 ? [1e6, "M"] : abs >= 1e3 ? [1e3, "k"] : abs >= 1 ? [1, ""] : abs >= 1e-3 ? [1e-3, "m"] : abs >= 1e-6 ? [1e-6, "µ"] : [1e-9, "n"];
  const scaled = value / scale;
  return `${Math.abs(scaled) >= 100 ? scaled.toFixed(0) : Math.abs(scaled) >= 10 ? scaled.toFixed(1) : scaled.toFixed(2)} ${prefix}${unit}`;
}
