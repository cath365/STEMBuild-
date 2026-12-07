// PLC training rig: a ladder-logic controller, a simulated plant, and an HMI.
//
// Scan cycle, as on every real PLC:
//   1. Read all physical inputs into the input image (they do not change mid-scan).
//   2. Solve the rungs top to bottom. A rung's result is written to memory immediately, so later
//      rungs see it in the same scan.
//   3. Copy the output image to the physical outputs.
// Addresses follow the IEC style used by many PLCs: I0.0 inputs, Q0.0 outputs, M0.0 memory bits,
// T1..T4 timers (T1.DN = done), C1..C4 counters (C1.DN = done).

export type ContactKind = "NO" | "NC" | "RISE";
export type OutputKind = "COIL" | "SET" | "RESET" | "TON" | "TOF" | "CTU" | "RES";
export type Contact = { kind: ContactKind; tag: string };
export type RungOutput = { kind: OutputKind; tag: string; preset?: number };
export type Rung = { id: string; branches: Contact[][]; output: RungOutput; comment?: string };
export type Program = Rung[];

export type TimerState = { acc: number; pre: number; dn: boolean; en: boolean };
export type CounterState = { acc: number; pre: number; dn: boolean; last: boolean };
export type PlcState = {
  bits: Record<string, boolean>;
  timers: Record<string, TimerState>;
  counters: Record<string, CounterState>;
  /** Previous value per rising-edge contact (keyed by rung and position). */
  edges: Record<string, boolean>;
  scans: number;
};

export const INPUTS = Array.from({ length: 8 }, (_, i) => `I0.${i}`);
export const OUTPUTS = Array.from({ length: 8 }, (_, i) => `Q0.${i}`);
export const MEMORY = Array.from({ length: 8 }, (_, i) => `M0.${i}`);
export const TIMERS = ["T1", "T2", "T3", "T4"];
export const COUNTERS = ["C1", "C2", "C3", "C4"];
/** Every tag a contact may read. */
export const READABLE = [...INPUTS, ...OUTPUTS, ...MEMORY, ...TIMERS.map((t) => `${t}.DN`), ...COUNTERS.map((c) => `${c}.DN`)];

export function createPlc(): PlcState {
  return { bits: {}, timers: {}, counters: {}, edges: {}, scans: 0 };
}

export function readTag(state: PlcState, tag: string): boolean {
  const [base, field] = tag.split(".");
  if (field === "DN" && base.startsWith("T")) return state.timers[base]?.dn ?? false;
  if (field === "DN" && base.startsWith("C")) return state.counters[base]?.dn ?? false;
  return state.bits[tag] ?? false;
}

function contactPasses(state: PlcState, c: Contact, edgeKey: string, nextEdges: Record<string, boolean>) {
  const value = readTag(state, c.tag);
  if (c.kind === "NO") return value;
  if (c.kind === "NC") return !value;
  nextEdges[edgeKey] = value;
  return value && !(state.edges[edgeKey] ?? false);
}

/** Which contacts conduct and whether the rung has power, for drawing live power flow. */
export function rungPower(state: PlcState, rung: Rung) {
  const closed = rung.branches.map((b) => b.map((c) => (c.kind === "NC" ? !readTag(state, c.tag) : readTag(state, c.tag))));
  const power = rung.branches.length === 0 || closed.some((b) => b.every(Boolean));
  return { closed, power };
}

/** One full scan. `inputs` is the physical input snapshot; `dtMs` the time since the last scan. */
export function scan(program: Program, prev: PlcState, inputs: Record<string, boolean>, dtMs: number): PlcState {
  const state: PlcState = {
    bits: { ...prev.bits },
    timers: Object.fromEntries(Object.entries(prev.timers).map(([k, v]) => [k, { ...v }])),
    counters: Object.fromEntries(Object.entries(prev.counters).map(([k, v]) => [k, { ...v }])),
    edges: { ...prev.edges },
    scans: prev.scans + 1,
  };
  for (const tag of INPUTS) state.bits[tag] = inputs[tag] ?? false;
  const nextEdges: Record<string, boolean> = {};

  for (const rung of program) {
    const power = rung.branches.length === 0 || rung.branches.some((branch, b) => {
      // Evaluate every contact (no short-circuit) so edge memories update consistently.
      const results = branch.map((c, i) => contactPasses(state, c, `${rung.id}:${b}:${i}`, nextEdges));
      return results.every(Boolean);
    });
    const { kind, tag, preset = 0 } = rung.output;
    if (kind === "COIL") state.bits[tag] = power;
    else if (kind === "SET") { if (power) state.bits[tag] = true; }
    else if (kind === "RESET") { if (power) state.bits[tag] = false; }
    else if (kind === "TON") {
      const t = state.timers[tag] ?? { acc: 0, pre: preset, dn: false, en: false };
      t.pre = preset; t.en = power;
      t.acc = power ? Math.min(preset, t.acc + dtMs) : 0;
      t.dn = power && t.acc >= preset;
      state.timers[tag] = t;
    } else if (kind === "TOF") {
      const t = state.timers[tag] ?? { acc: 0, pre: preset, dn: false, en: false };
      t.pre = preset; t.en = power;
      if (power) { t.acc = 0; t.dn = true; } else if (t.dn) { t.acc = Math.min(preset, t.acc + dtMs); if (t.acc >= preset) t.dn = false; }
      state.timers[tag] = t;
    } else if (kind === "CTU") {
      const c = state.counters[tag] ?? { acc: 0, pre: preset, dn: false, last: false };
      c.pre = preset;
      if (power && !c.last) c.acc++;
      c.last = power;
      c.dn = c.acc >= c.pre;
      state.counters[tag] = c;
    } else if (kind === "RES" && power) {
      if (state.counters[tag]) state.counters[tag] = { ...state.counters[tag], acc: 0, dn: false };
      if (state.timers[tag]) state.timers[tag] = { ...state.timers[tag], acc: 0, dn: false };
    }
  }
  state.edges = { ...state.edges, ...nextEdges };
  return state;
}

export type ProgramIssue = { rungId: string | null; severity: "error" | "warning"; message: string };

/** Static checks a real PLC editor would flag. */
export function checkProgram(program: Program): ProgramIssue[] {
  const issues: ProgramIssue[] = [];
  const coils = new Map<string, string[]>();
  for (const rung of program) {
    for (const branch of rung.branches) for (const c of branch) {
      if (!READABLE.includes(c.tag)) issues.push({ rungId: rung.id, severity: "error", message: `Unknown address ${c.tag}.` });
    }
    const { kind, tag, preset } = rung.output;
    const valid = kind === "TON" || kind === "TOF" ? TIMERS.includes(tag)
      : kind === "CTU" ? COUNTERS.includes(tag)
        : kind === "RES" ? TIMERS.includes(tag) || COUNTERS.includes(tag)
          : [...OUTPUTS, ...MEMORY].includes(tag);
    if (!valid) issues.push({ rungId: rung.id, severity: "error", message: `${kind} cannot write to ${tag}.` });
    if ((kind === "TON" || kind === "TOF" || kind === "CTU") && !(preset && preset > 0)) issues.push({ rungId: rung.id, severity: "error", message: `${tag} needs a preset above 0.` });
    if (kind === "COIL") coils.set(tag, [...(coils.get(tag) ?? []), rung.id]);
  }
  for (const [tag, rungs] of coils) {
    if (rungs.length > 1) issues.push({ rungId: rungs[1], severity: "warning", message: `${tag} is driven by ${rungs.length} coils. Only the last rung wins each scan (the "double coil" bug). Combine the conditions in one rung, or use SET/RESET.` });
  }
  return issues;
}

// ─────────────────────────────── Plants ───────────────────────────────

export type PanelControl = { id: string; label: string; kind: "momentary" | "toggle"; help: string };
export type PlantView = { kind: string; [key: string]: unknown };

export type Scenario<P> = {
  id: string;
  name: string;
  goal: string;
  wiring: { tag: string; device: string; note: string }[];
  controls: PanelControl[];
  initial: () => P;
  /** Physical input levels the PLC sees, from the plant and the operator panel. */
  inputs: (plant: P, panel: Record<string, boolean>) => Record<string, boolean>;
  /** Advance the plant by dtMs given the PLC's outputs. */
  step: (plant: P, outputs: Record<string, boolean>, dtMs: number, panel: Record<string, boolean>) => P;
  view: (plant: P, outputs: Record<string, boolean>) => PlantView;
  example: Program;
  hmi: HmiWidget[];
};

export type HmiWidget = { id: string; kind: "button" | "switch" | "lamp" | "value" | "alarm"; label: string; tag: string; colour?: "green" | "red" | "amber" };

const r = (id: string, branches: Contact[][], output: RungOutput, comment?: string): Rung => ({ id, branches, output, comment });
const no = (tag: string): Contact => ({ kind: "NO", tag });
const nc = (tag: string): Contact => ({ kind: "NC", tag });

type MotorPlant = { speed: number; jam: boolean; heat: number; olTripped: boolean; stopWireBroken: boolean };
const motor: Scenario<MotorPlant> = {
  id: "motor", name: "Motor start/stop station",
  goal: "Start the motor with START, keep it running after START is released (seal-in), stop it with STOP, and stop it and light the FAULT lamp if the overload relay trips.",
  wiring: [
    { tag: "I0.0", device: "START push-button", note: "Normally open (NO): input is ON while pressed." },
    { tag: "I0.1", device: "STOP push-button", note: "Normally CLOSED (NC): input is ON while NOT pressed. A broken wire then stops the machine (fail-safe)." },
    { tag: "I0.2", device: "Overload relay auxiliary contact", note: "NC: ON while healthy, OFF when tripped." },
    { tag: "Q0.0", device: "Motor contactor K1", note: "Energises the 3-phase motor." },
    { tag: "Q0.1", device: "RUN lamp (green)", note: "" },
    { tag: "Q0.2", device: "FAULT lamp (red)", note: "" },
  ],
  controls: [
    { id: "start", label: "START", kind: "momentary", help: "Green push-button." },
    { id: "stop", label: "STOP", kind: "momentary", help: "Red push-button, wired NC." },
    { id: "jam", label: "Jam the load", kind: "toggle", help: "The motor draws too much current; the overload relay trips after a few seconds." },
    { id: "olreset", label: "Reset overload", kind: "momentary", help: "The blue reset button on the overload relay." },
    { id: "cut", label: "Cut the STOP wire", kind: "toggle", help: "Simulates a broken cable to the STOP button." },
  ],
  initial: () => ({ speed: 0, jam: false, heat: 0, olTripped: false, stopWireBroken: false }),
  inputs: (p, panel) => ({ "I0.0": !!panel.start, "I0.1": !panel.stop && !p.stopWireBroken, "I0.2": !p.olTripped }),
  step: (p, out, dt, panel) => {
    const on = !!out["Q0.0"];
    const speed = on ? Math.min(1, p.speed + dt / 1500) : Math.max(0, p.speed - dt / 2500);
    const heat = on && panel.jam ? p.heat + dt / 3000 : Math.max(0, p.heat - dt / 8000);
    let olTripped = p.olTripped || heat >= 1;
    if (panel.olreset && heat < 0.5) olTripped = false;
    return { speed, jam: !!panel.jam, heat: Math.min(heat, 1.2), olTripped, stopWireBroken: !!panel.cut };
  },
  view: (p, out) => ({ kind: "motor", speed: p.speed, running: !!out["Q0.0"], heat: p.heat, olTripped: p.olTripped, stopWireBroken: p.stopWireBroken }),
  example: [
    r("m1", [[no("I0.0"), no("I0.1"), no("I0.2")], [no("Q0.0"), no("I0.1"), no("I0.2")]], { kind: "COIL", tag: "Q0.0" }, "Seal-in: START or (already running), AND STOP healthy AND overload healthy"),
    r("m2", [[no("Q0.0")]], { kind: "COIL", tag: "Q0.1" }, "RUN lamp"),
    r("m3", [[nc("I0.2")]], { kind: "COIL", tag: "Q0.2" }, "FAULT lamp when the overload contact opens"),
  ],
  hmi: [
    { id: "h1", kind: "lamp", label: "Motor running", tag: "Q0.0", colour: "green" },
    { id: "h2", kind: "alarm", label: "OVERLOAD TRIPPED: clear the jam, reset the relay", tag: "Q0.2" },
  ],
};

type TrafficPlant = { history: { at: number; lamp: string }[]; t: number };
const traffic: Scenario<TrafficPlant> = {
  id: "traffic", name: "Traffic light sequencer",
  goal: "With the ON switch on, cycle GREEN 5 s → AMBER 2 s → RED 5 s → GREEN… Exactly one lamp is lit at a time.",
  wiring: [
    { tag: "I0.0", device: "System ON switch", note: "Maintained selector switch." },
    { tag: "Q0.0", device: "RED lamp", note: "" },
    { tag: "Q0.1", device: "AMBER lamp", note: "" },
    { tag: "Q0.2", device: "GREEN lamp", note: "" },
  ],
  controls: [{ id: "on", label: "System ON", kind: "toggle", help: "Selector switch." }],
  initial: () => ({ history: [], t: 0 }),
  inputs: (_p, panel) => ({ "I0.0": !!panel.on }),
  step: (p, out, dt) => {
    const lamp = ["Q0.0", "Q0.1", "Q0.2"].filter((q) => out[q]).join("+") || "none";
    const last = p.history[p.history.length - 1];
    const history = !last || last.lamp !== lamp ? [...p.history, { at: p.t + dt, lamp }].slice(-40) : p.history;
    return { history, t: p.t + dt };
  },
  view: (_p, out) => ({ kind: "traffic", red: !!out["Q0.0"], amber: !!out["Q0.1"], green: !!out["Q0.2"] }),
  example: [
    r("t1", [[no("I0.0"), nc("T3.DN")]], { kind: "TON", tag: "T1", preset: 5000 }, "Green phase 5 s (restarts when T3 finishes)"),
    r("t2", [[no("T1.DN")]], { kind: "TON", tag: "T2", preset: 2000 }, "Amber phase 2 s"),
    r("t3", [[no("T2.DN")]], { kind: "TON", tag: "T3", preset: 5000 }, "Red phase 5 s"),
    r("t4", [[no("I0.0"), nc("T1.DN")]], { kind: "COIL", tag: "Q0.2" }, "GREEN"),
    r("t5", [[no("T1.DN"), nc("T2.DN")]], { kind: "COIL", tag: "Q0.1" }, "AMBER"),
    r("t6", [[no("T2.DN")], [nc("I0.0")]], { kind: "COIL", tag: "Q0.0" }, "RED (also when the system is off: fail-safe)"),
  ],
  hmi: [
    { id: "h1", kind: "lamp", label: "Green", tag: "Q0.2", colour: "green" },
    { id: "h2", kind: "value", label: "Green timer (ms)", tag: "T1" },
  ],
};

type Box = { pos: number; counted: boolean };
type ConveyorPlant = { boxes: Box[]; spawnIn: number; delivered: number };
const BELT = { length: 2, sensorAt: 1.5, boxLen: 0.2, speed: 0.25, spawnMs: 2600 };
const conveyor: Scenario<ConveyorPlant> = {
  id: "conveyor", name: "Conveyor batch counter",
  goal: "START runs the conveyor. Count boxes with the photo-eye. After 5 boxes, stop the belt and light BATCH DONE. RESET clears the count and the lamp. STOP (NC) stops at any time.",
  wiring: [
    { tag: "I0.0", device: "START push-button", note: "NO" },
    { tag: "I0.1", device: "STOP push-button", note: "NC: ON while not pressed" },
    { tag: "I0.2", device: "Photo-eye at 1.5 m", note: "ON while a box blocks the beam" },
    { tag: "I0.3", device: "RESET push-button", note: "NO" },
    { tag: "Q0.0", device: "Conveyor motor", note: "" },
    { tag: "Q0.1", device: "BATCH DONE lamp", note: "" },
  ],
  controls: [
    { id: "start", label: "START", kind: "momentary", help: "" },
    { id: "stop", label: "STOP", kind: "momentary", help: "Wired NC" },
    { id: "reset", label: "RESET count", kind: "momentary", help: "" },
  ],
  initial: () => ({ boxes: [], spawnIn: 0, delivered: 0 }),
  inputs: (p, panel) => ({
    "I0.0": !!panel.start, "I0.1": !panel.stop, "I0.3": !!panel.reset,
    "I0.2": p.boxes.some((b) => b.pos >= BELT.sensorAt && b.pos - BELT.boxLen < BELT.sensorAt),
  }),
  step: (p, out, dt) => {
    if (!out["Q0.0"]) return p;
    const move = BELT.speed * dt / 1000;
    let boxes = p.boxes.map((b) => ({ ...b, pos: b.pos + move }));
    const delivered = p.delivered + boxes.filter((b) => b.pos - BELT.boxLen > BELT.length).length;
    boxes = boxes.filter((b) => b.pos - BELT.boxLen <= BELT.length);
    let spawnIn = p.spawnIn - dt;
    if (spawnIn <= 0) { boxes.push({ pos: 0, counted: false }); spawnIn = BELT.spawnMs; }
    return { boxes, spawnIn, delivered };
  },
  view: (p, out) => ({ kind: "conveyor", boxes: p.boxes.map((b) => b.pos / BELT.length), sensorAt: BELT.sensorAt / BELT.length, running: !!out["Q0.0"], done: !!out["Q0.1"], delivered: p.delivered }),
  example: [
    r("c1", [[no("I0.0"), no("I0.1"), nc("C1.DN")], [no("Q0.0"), no("I0.1"), nc("C1.DN")]], { kind: "COIL", tag: "Q0.0" }, "Run with seal-in until the batch is done"),
    r("c2", [[no("I0.2")]], { kind: "CTU", tag: "C1", preset: 5 }, "Count each box (counters count rising edges)"),
    r("c3", [[no("C1.DN")]], { kind: "COIL", tag: "Q0.1" }, "BATCH DONE lamp"),
    r("c4", [[no("I0.3")]], { kind: "RES", tag: "C1" }, "RESET clears the count"),
  ],
  hmi: [
    { id: "h1", kind: "value", label: "Boxes counted", tag: "C1" },
    { id: "h2", kind: "lamp", label: "Batch done", tag: "Q0.1", colour: "amber" },
  ],
};

type TankPlant = { level: number; pumpStarts: number; overflowed: boolean; ranDry: boolean; lastPump: boolean };
const TANK = { low: 0.25, high: 0.8, fill: 0.09, draw: 0.035 };
const tank: Scenario<TankPlant> = {
  id: "tank", name: "Tank level control",
  goal: "In AUTO, keep the tank between the LOW and HIGH level switches: start the pump when the level drops below LOW, stop it at HIGH. Never overflow, and don't let the pump chatter on and off.",
  wiring: [
    { tag: "I0.0", device: "LOW level switch", note: "ON while liquid is above the LOW float" },
    { tag: "I0.1", device: "HIGH level switch", note: "ON while liquid is above the HIGH float" },
    { tag: "I0.2", device: "AUTO selector", note: "Maintained switch" },
    { tag: "Q0.0", device: "Fill pump", note: "" },
    { tag: "Q0.1", device: "Low-level alarm lamp", note: "" },
  ],
  controls: [{ id: "auto", label: "AUTO mode", kind: "toggle", help: "Selector switch." }],
  initial: () => ({ level: 0.1, pumpStarts: 0, overflowed: false, ranDry: false, lastPump: false }),
  inputs: (p, panel) => ({ "I0.0": p.level > TANK.low, "I0.1": p.level > TANK.high, "I0.2": !!panel.auto }),
  step: (p, out, dt) => {
    const pump = !!out["Q0.0"];
    const level = Math.max(0, Math.min(1.05, p.level + ((pump ? TANK.fill : 0) - TANK.draw) * dt / 1000));
    return { level, pumpStarts: p.pumpStarts + (pump && !p.lastPump ? 1 : 0), overflowed: p.overflowed || level >= 1, ranDry: p.ranDry || level <= 0, lastPump: pump };
  },
  view: (p, out) => ({ kind: "tank", level: p.level, low: TANK.low, high: TANK.high, pump: !!out["Q0.0"], overflowed: p.overflowed }),
  example: [
    r("k1", [[no("I0.2"), nc("I0.0")]], { kind: "SET", tag: "M0.0" }, "Below LOW in AUTO: call for fill"),
    r("k2", [[no("I0.1")], [nc("I0.2")]], { kind: "RESET", tag: "M0.0" }, "At HIGH (or not in AUTO): stop calling"),
    r("k3", [[no("M0.0")]], { kind: "COIL", tag: "Q0.0" }, "Pump follows the fill demand"),
    r("k4", [[nc("I0.0")]], { kind: "COIL", tag: "Q0.1" }, "Low-level alarm"),
  ],
  hmi: [
    { id: "h1", kind: "switch", label: "Remote AUTO (HMI)", tag: "M0.7" },
    { id: "h2", kind: "lamp", label: "Pump", tag: "Q0.0", colour: "green" },
    { id: "h3", kind: "alarm", label: "LOW LEVEL", tag: "Q0.1" },
  ],
};

// Each scenario has its own plant type; the rig only passes plant state back to the scenario that made it.
export const SCENARIOS: Scenario<any>[] = [motor, traffic, conveyor, tank];

// ─────────────────────────── Running the rig ───────────────────────────

export const SCAN_MS = 50;

export type RigState<P = unknown> = { plc: PlcState; plant: P; outputs: Record<string, boolean>; time: number };

/** HMI widgets write memory bits; the PLC reads them like any other bit. */
export function applyHmi(plc: PlcState, hmiBits: Record<string, boolean>): PlcState {
  return Object.keys(hmiBits).length ? { ...plc, bits: { ...plc.bits, ...hmiBits } } : plc;
}

export function stepRig<P>(scenario: Scenario<P>, program: Program, rig: RigState<P>, panel: Record<string, boolean>, hmiBits: Record<string, boolean>, running: boolean): RigState<P> {
  const inputs = scenario.inputs(rig.plant, panel);
  const plc = running ? scan(program, applyHmi(rig.plc, hmiBits), inputs, SCAN_MS) : { ...rig.plc, bits: { ...rig.plc.bits, ...inputs } };
  const outputs = running ? Object.fromEntries(OUTPUTS.map((q) => [q, plc.bits[q] ?? false])) : {};
  return { plc, outputs, plant: scenario.step(rig.plant, outputs, SCAN_MS, panel), time: rig.time + SCAN_MS };
}

export function createRig<P>(scenario: Scenario<P>): RigState<P> {
  return { plc: createPlc(), plant: scenario.initial(), outputs: {}, time: 0 };
}

// ─────────────────────── Commissioning tests (FAT) ───────────────────────

export type TestResult = { label: string; pass: boolean; detail: string };

type Action = { ms: number; panel?: Record<string, boolean>; check?: (rig: RigState<never>) => TestResult | null };

function runScript<P>(scenario: Scenario<P>, program: Program, script: Action[]): TestResult[] {
  let rig = createRig(scenario);
  let panel: Record<string, boolean> = {};
  const results: TestResult[] = [];
  for (const action of script) {
    if (action.panel) panel = { ...panel, ...action.panel };
    for (let t = 0; t < action.ms; t += SCAN_MS) rig = stepRig(scenario, program, rig, panel, {}, true);
    const result = action.check?.(rig as RigState<never>);
    if (result) results.push(result);
  }
  return results;
}

const expectBit = (label: string, tag: string, want: boolean) => (rig: RigState<never>): TestResult => {
  const got = !!rig.outputs[tag];
  return { label, pass: got === want, detail: `${tag} is ${got ? "ON" : "OFF"}, expected ${want ? "ON" : "OFF"}.` };
};

/** Run the scenario's acceptance test against a program, like a factory acceptance test. */
export function commissioningTest(scenarioId: string, program: Program): TestResult[] {
  const scenario = SCENARIOS.find((s) => s.id === scenarioId);
  if (!scenario) return [];
  const errors = checkProgram(program).filter((i) => i.severity === "error");
  if (errors.length) return [{ label: "Program checks", pass: false, detail: errors.map((e) => e.message).join(" ") }];

  if (scenarioId === "motor") {
    return runScript(scenario, program, [
      { ms: 300, check: expectBit("Motor is off at power-up", "Q0.0", false) },
      { ms: 300, panel: { start: true }, check: expectBit("START starts the motor", "Q0.0", true) },
      { ms: 300, panel: { start: false }, check: expectBit("Motor keeps running after START is released (seal-in)", "Q0.0", true) },
      { ms: 300, panel: { stop: true }, check: expectBit("STOP stops the motor", "Q0.0", false) },
      { ms: 300, panel: { stop: false }, check: expectBit("Motor stays off after STOP is released", "Q0.0", false) },
      { ms: 300, panel: { cut: true, start: true }, check: expectBit("A broken STOP wire prevents starting (fail-safe)", "Q0.0", false) },
      { ms: 300, panel: { cut: false, start: false } },
      { ms: 300, panel: { start: true } },
      { ms: 4500, panel: { start: false, jam: true }, check: expectBit("Overload trip stops the motor", "Q0.0", false) },
      { ms: 100, check: expectBit("FAULT lamp lights on overload", "Q0.2", true) },
      { ms: 300, panel: { start: true }, check: expectBit("Motor cannot restart while the overload is tripped", "Q0.0", false) },
    ]);
  }
  if (scenarioId === "traffic") {
    const results = runScript(scenario, program, [
      { ms: 300, check: (rig) => ({ label: "With the system OFF, no green or amber", pass: !rig.outputs["Q0.2"] && !rig.outputs["Q0.1"], detail: "Off should be safe (red or dark)." }) },
      { ms: 40000, panel: { on: true } },
    ]);
    let rig = createRig(scenario);
    for (let t = 0; t < 40300; t += SCAN_MS) rig = stepRig(scenario, program, rig, { on: t >= 300 }, {}, true);
    const phases = (rig.plant as TrafficPlant).history.filter((h) => h.at > 300);
    const names: Record<string, string> = { "Q0.0": "RED", "Q0.1": "AMBER", "Q0.2": "GREEN" };
    const seq = phases.map((h) => names[h.lamp] ?? h.lamp);
    results.push({ label: "Only one lamp lit at a time", pass: seq.every((s) => ["RED", "AMBER", "GREEN"].includes(s)), detail: `Seen: ${[...new Set(seq)].join(", ")}` });
    const order = seq.join(">");
    results.push({ label: "Sequence is GREEN → AMBER → RED → GREEN", pass: /GREEN>AMBER>RED>GREEN/.test(order), detail: `Seen: ${seq.slice(0, 6).join(" → ")}` });
    const dur = (name: string) => {
      for (let i = 1; i < phases.length - 1; i++) if (names[phases[i].lamp] === name) return phases[i + 1].at - phases[i].at;
      return null;
    };
    for (const [name, want] of [["GREEN", 5000], ["AMBER", 2000], ["RED", 5000]] as const) {
      const d = dur(name);
      results.push({ label: `${name} lasts ${want / 1000} s`, pass: d !== null && Math.abs(d - want) <= 2 * SCAN_MS, detail: d === null ? "Phase not seen." : `Measured ${(d / 1000).toFixed(2)} s.` });
    }
    return results;
  }
  if (scenarioId === "conveyor") {
    return runScript(scenario, program, [
      { ms: 300, panel: { start: true }, check: expectBit("START runs the conveyor", "Q0.0", true) },
      { ms: 300, panel: { start: false }, check: expectBit("Conveyor keeps running (seal-in)", "Q0.0", true) },
      { ms: 25000, check: (rig) => ({ label: "Stops after a batch of 5 boxes", pass: !rig.outputs["Q0.0"] && ((rig.plc as PlcState).counters.C1?.acc ?? -1) === 5, detail: `Counter = ${(rig.plc as PlcState).counters.C1?.acc ?? "unused"}, conveyor ${rig.outputs["Q0.0"] ? "running" : "stopped"}.` }) },
      { ms: 100, check: expectBit("BATCH DONE lamp is on", "Q0.1", true) },
      { ms: 300, panel: { reset: true } },
      { ms: 300, panel: { reset: false }, check: expectBit("RESET clears BATCH DONE", "Q0.1", false) },
      { ms: 300, panel: { start: true } },
      { ms: 300, panel: { start: false, stop: true }, check: expectBit("STOP stops the conveyor mid-batch", "Q0.0", false) },
    ]);
  }
  if (scenarioId === "tank") {
    let rig = createRig(scenario);
    let maxLevel = 0, minLevelAfterFill = 1, reachedHigh = false;
    for (let t = 0; t < 120000; t += SCAN_MS) {
      rig = stepRig(scenario, program, rig, { auto: true }, {}, true);
      const p = rig.plant as TankPlant;
      maxLevel = Math.max(maxLevel, p.level);
      if (p.level > TANK.high) reachedHigh = true;
      if (reachedHigh) minLevelAfterFill = Math.min(minLevelAfterFill, p.level);
    }
    const p = rig.plant as TankPlant;
    let off = createRig(scenario);
    for (let t = 0; t < 5000; t += SCAN_MS) off = stepRig(scenario, program, off, { auto: false }, {}, true);
    return [
      { label: "Fills to the HIGH switch", pass: reachedHigh, detail: `Highest level ${(maxLevel * 100).toFixed(0)} %.` },
      { label: "Never overflows", pass: !p.overflowed, detail: `Highest level ${(maxLevel * 100).toFixed(0)} %.` },
      { label: "Refills before running dry", pass: !p.ranDry && minLevelAfterFill > 0.1, detail: `Lowest level after first fill ${(minLevelAfterFill * 100).toFixed(0)} %.` },
      { label: "Pump does not chatter (hysteresis between LOW and HIGH)", pass: p.pumpStarts <= 6, detail: `${p.pumpStarts} pump starts in 2 minutes.` },
      { label: "Pump stays off when AUTO is off", pass: !off.outputs["Q0.0"], detail: off.outputs["Q0.0"] ? "Pump ran in manual." : "OK" },
    ];
  }
  return [];
}

/** Ladder as structured text, the way a PLC listing reads (useful for printing and assessment). */
export function programListing(program: Program) {
  const contact = (c: Contact) => (c.kind === "NO" ? `XIC ${c.tag}` : c.kind === "NC" ? `XIO ${c.tag}` : `ONS ${c.tag}`);
  return program.map((rung, i) => {
    const logic = rung.branches.length ? rung.branches.map((b) => b.map(contact).join(" ")).join(" | ") : "(always)";
    const out = `${rung.output.kind} ${rung.output.tag}${rung.output.preset ? ` PRE=${rung.output.preset}` : ""}`;
    return `${String(i).padStart(3, "0")}: ${logic} → ${out}${rung.comment ? `   // ${rung.comment}` : ""}`;
  }).join("\n");
}
