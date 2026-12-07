// The virtual FFF printer's controller: executes the steps of a G-code file (heat, wait, home, move,
// fan, motors off) in simulated time, the way printer firmware does, and keeps the machine state the
// 3D view, the display and the sounds follow. No drawing here: it is a plain state machine and is
// unit-tested on its own.
//
// What is calculated: every axis position from the G-code moves at their programmed feed rates;
// extrusion along each move; homing to the endstops; soft limits; pause / resume / cancel / emergency
// stop. What is approximate: heating (a first-order model with typical heater power, not measured for
// a particular machine) and motion (constant speed per move: acceleration is not modelled, so a real
// printer takes somewhat longer). Training scenarios (filament runout, clogged nozzle, part coming
// off the bed) are clearly marked as scenarios: they are not computed from physics.

import type { GcodeCheck, Move } from "./gcode";
import type { PrinterProfile } from "./slicer";

export type MachineState =
  | "off" | "idle" | "jogging" | "heating" | "homing" | "printing" | "pausing" | "paused"
  | "runout" | "done" | "cancelled" | "estop";
export type Vec3 = { x: number; y: number; z: number };
export type Scenario = {
  /** Filament runs out when this layer starts. */
  runoutAtLayer?: number;
  /** With a runout sensor the printer pauses itself; without one it carries on "printing air". */
  runoutSensor?: boolean;
  /** The nozzle partly blocks from this layer: flow falls layer by layer until nothing comes out. */
  clogAtLayer?: number;
  /** The print comes loose from the bed at this layer and is dragged by the nozzle. */
  detachAtLayer?: number;
};
export type MachineEvent =
  | { type: "endstop"; axis: "x" | "y" | "z" }
  | { type: "heated"; heater: "nozzle" | "bed" }
  | { type: "layer"; layer: number }
  | { type: "done" } | { type: "paused" } | { type: "runout" } | { type: "detached" }
  | { type: "colour-change"; colour: string } | { type: "tool"; tool: number; colour: string }
  | { type: "message"; level: "info" | "warn" | "error"; text: string };

/** A straight motion the controller is executing. `move` is the index of the G-code move, if any. */
type Segment = { from: Vec3; to: Vec3; speed: number; e: number; move?: number; kind: "print" | "jog" | "home" };

/** Approximate heater model: dT/dt = power · rate − (T − ambient) / tau. Typical values, not a measured machine. */
export const THERMAL = {
  ambient: 25,
  nozzle: { rate: 4.0, tau: 110, window: 1.5 },
  bed: { rate: 0.9, tau: 420, window: 1.5 },
};
const HOMING = { xy: 50, z: 8, bump: 5 };   // mm/s, mm/s, mm back-off before the slow second touch

export class PrinterMachine {
  readonly printer: PrinterProfile;
  state: MachineState = "off";
  pos: Vec3;
  homed = { x: false, y: false, z: false };
  temps = { nozzle: THERMAL.ambient, bed: THERMAL.ambient };
  targets = { nozzle: 0, bed: 0 };
  fan = 0;
  motorsEnabled = false;
  /** Simulated seconds since the print started (excluding pauses). */
  printSeconds = 0;
  layer = -1;
  /** Live axis speeds (mm/s) for the sounds and the display. */
  speeds = { x: 0, y: 0, z: 0, e: 0 };
  /** Index of the G-code move being executed and how far along it is (0–1). */
  moveIndex = -1;
  moveFrac = 0;
  /** How much plastic each executed move actually laid down (1 = as programmed, 0 = none). */
  flow: Float32Array = new Float32Array(0);
  /** Training scenario state. */
  scenario: Scenario = {};
  filamentLoaded = true;
  /** The filament colour in the nozzle and the active tool (multi-colour prints). */
  colour = "#ff7a1a";
  tool = 0;
  /** Paused by M600: the colour to load before resuming. */
  awaitingColour: string | null = null;
  /** Set when the part came loose: the move index at which it happened and how far it was dragged. */
  detached: { atMove: number; shift: Vec3 } | null = null;

  private program: GcodeCheck | null = null;
  /** True from Start until the program finishes, is cancelled, or the printer is stopped or reset. */
  private running = false;
  private pc = 0;                      // next step of the program
  private queue: Segment[] = [];       // motion being executed now (homing bumps, jogs, the current move)
  private segDone = 0;                 // mm travelled along queue[0]
  private waitFor: "nozzle" | "bed" | null = null;
  private stopAfterMove = false;
  private events: MachineEvent[] = [];

  constructor(printer: PrinterProfile) {
    this.printer = printer;
    // Where the axes happen to be at power-on: not known to the firmware until it homes.
    this.pos = { x: printer.bed[0] / 2, y: printer.bed[1] / 2, z: 30 };
  }

  get loaded() { return this.program; }
  get busy() { return ["heating", "homing", "printing", "pausing", "jogging"].includes(this.state); }
  get printing() { return this.running; }
  /** Fraction of the program's moves executed. */
  get progress() { const n = this.program?.moves.length ?? 0; return n ? (this.moveIndex + 1 + this.moveFrac) / n : 0; }

  powerOn() { if (this.state !== "off") return; this.state = "idle"; this.note("info", "Printer on. The firmware does not know where the axes are until it homes them."); }
  powerOff() {
    if (this.busy) this.note("warn", "Switched off while busy: the motion stopped where it was.");
    this.state = "off"; this.running = false; this.queue = []; this.targets = { nozzle: 0, bed: 0 }; this.fan = 0; this.motorsEnabled = false;
    this.homed = { x: false, y: false, z: false }; this.zeroSpeeds();
  }

  /** Load sliced G-code (already read by readGcode). Clears any finished print from the bed. */
  load(check: GcodeCheck) {
    if (this.printing) throw new Error("Cancel the current print before loading another.");
    this.program = check; this.pc = 0; this.layer = -1; this.moveIndex = -1; this.moveFrac = 0; this.printSeconds = 0; this.tool = 0; this.colour = check.moves.find((m) => m.extrude)?.colour ?? this.colour;
    this.flow = new Float32Array(check.moves.length); this.detached = null;
    if (this.state === "done" || this.state === "cancelled") this.state = "idle";
  }
  /** Remove the finished part from the bed. */
  clearBed() { if (this.running) return; this.moveIndex = -1; this.moveFrac = 0; this.flow.fill(0); this.detached = null; this.pc = 0; this.layer = -1; if (this.state === "done" || this.state === "cancelled") this.state = "idle"; }

  start() {
    if (this.state === "off") throw new Error("Switch the printer on first.");
    if (!this.program) throw new Error("Slice a part and load it first.");
    if (this.program.errors.length) throw new Error("The G-code check found errors: fix them before printing.");
    if (this.busy || this.state === "paused" || this.state === "runout") throw new Error("The printer is busy.");
    this.load(this.program);
    this.state = "printing"; this.running = true; this.motorsEnabled = true;
    this.note("info", "Print started: the printer follows the G-code from the first line.");
  }
  pause() { if (this.state === "printing" || this.state === "heating" || this.state === "homing") { this.stopAfterMove = true; this.state = "pausing"; } }
  resume() {
    if (this.state === "runout") { if (!this.filamentLoaded) throw new Error("Load filament first."); }
    else if (this.state !== "paused") return;
    this.state = this.waitFor ? "heating" : "printing"; this.awaitingColour = null; this.note("info", "Resumed.");
  }
  cancel() {
    if (!this.printing && this.state !== "pausing") return;
    this.queue = []; this.running = false;
    this.targets = { nozzle: 0, bed: 0 }; this.fan = 0; this.waitFor = null; this.stopAfterMove = false;
    this.state = "cancelled"; this.zeroSpeeds();
    // Lift the nozzle clear of the part, as a cancel routine does.
    const up = Math.min(this.printer.height, this.pos.z + 10);
    if (up > this.pos.z) { this.queue.push({ from: { ...this.pos }, to: { ...this.pos, z: up }, speed: HOMING.z, e: 0, kind: "jog" }); this.segDone = 0; }
    this.note("warn", "Print cancelled. Heaters off; the part stays on the bed for inspection.");
  }
  /** Emergency stop: every motor and heater off at once. The firmware must be reset afterwards. */
  emergencyStop() {
    if (this.state === "off") return;
    this.queue = []; this.targets = { nozzle: 0, bed: 0 }; this.fan = 0; this.motorsEnabled = false; this.waitFor = null;
    this.homed = { x: false, y: false, z: false }; this.state = "estop"; this.running = false; this.zeroSpeeds();
    this.note("error", "EMERGENCY STOP: motors and heaters off. Reset the printer to use it again.");
  }
  reset() {
    if (this.state === "off") return;
    this.queue = []; this.waitFor = null; this.stopAfterMove = false; this.targets = { nozzle: 0, bed: 0 }; this.fan = 0;
    this.homed = { x: false, y: false, z: false }; this.motorsEnabled = false; this.state = "idle"; this.running = false; this.zeroSpeeds();
    this.note("info", "Printer reset. Home the axes before moving them.");
  }
  loadFilament() { this.filamentLoaded = true; this.scenario = { ...this.scenario, runoutAtLayer: undefined }; this.note("info", "Filament loaded."); }
  clearNozzle() { this.scenario = { ...this.scenario, clogAtLayer: undefined }; this.note("info", "Nozzle cleared (a cold pull or a new nozzle on a real printer)."); }

  /** Home the given axes (all when empty), outside a print. */
  home(axes: ("x" | "y" | "z")[] = []) {
    if (this.state === "off" || this.state === "estop") throw new Error(this.state === "off" ? "Switch the printer on first." : "Reset after the emergency stop.");
    if (this.busy || this.printing) throw new Error("The printer is busy.");
    this.motorsEnabled = true; this.queueHoming(axes.length ? axes : ["x", "y", "z"]); this.state = "homing";
  }
  /** Move one axis by `by` mm, as the jog buttons on a printer's display do. */
  jog(axis: "x" | "y" | "z", by: number) {
    if (this.state === "off" || this.state === "estop") throw new Error(this.state === "off" ? "Switch the printer on first." : "Reset after the emergency stop.");
    if (this.busy || this.printing) throw new Error("The printer is busy.");
    const lim = { x: this.printer.bed[0], y: this.printer.bed[1], z: this.printer.height }[axis];
    const from = this.queue.length ? this.queue[this.queue.length - 1].to : this.pos;
    let target = from[axis] + by;
    if (this.homed[axis]) {
      if (target < 0 || target > lim) this.note("warn", `${axis.toUpperCase()} stops at the edge of the build volume (soft limit).`);
      target = Math.max(0, Math.min(lim, target));
    } else {
      this.note("warn", `${axis.toUpperCase()} is not homed: the printer does not know where it is, so it cannot protect the limits.`);
      target = Math.max(-2, Math.min(lim + 2, target));   // the frame itself stops the carriage
    }
    this.motorsEnabled = true;
    this.queue.push({ from: { ...from }, to: { ...from, [axis]: target }, speed: axis === "z" ? 5 : 40, e: 0, kind: "jog" });
    this.state = "jogging";
  }
  setScenario(s: Scenario) { this.scenario = s; if (s.runoutAtLayer !== undefined) this.filamentLoaded = true; }

  /** Advance the simulation by `dt` seconds; returns what happened (for sounds and messages). */
  tick(dt: number): MachineEvent[] {
    this.events = [];
    let left = Math.max(0, dt);
    // Small steps keep the heater model stable and events in order.
    while (left > 1e-9) {
      const step = Math.min(left, 0.25);
      this.heat(step);
      let budget = step;
      let guard = 0;
      while (budget > 1e-9 && guard++ < 100000) {
        const used = this.advance(budget);
        if (used <= 0) break;
        budget -= used;
      }
      if (this.state === "printing" || this.state === "pausing" || this.state === "heating" || this.state === "homing") this.printSeconds += step - Math.max(0, budget);
      left -= step;
    }
    if (!this.queue.length) this.zeroSpeeds();
    return this.events;
  }

  // ---------- internals ----------

  private note(level: "info" | "warn" | "error", text: string) { this.events.push({ type: "message", level, text }); }
  private zeroSpeeds() { this.speeds = { x: 0, y: 0, z: 0, e: 0 }; }

  private heat(dt: number) {
    for (const h of ["nozzle", "bed"] as const) {
      const m = THERMAL[h], t = this.temps[h], target = this.state === "off" ? 0 : this.targets[h];
      // Full power far from the target; near it, the power that holds the target (what a PID's integral
      // term settles to) plus a proportional correction, so it settles on the target without overshoot.
      const hold = (target - THERMAL.ambient) / (m.tau * m.rate);
      const power = target > 0 ? Math.max(0, Math.min(1, hold + (target - t) / 4)) : 0;
      this.temps[h] = t + (power * m.rate - (t - THERMAL.ambient) / m.tau) * dt;
    }
  }

  private queueHoming(axes: ("x" | "y" | "z")[]) {
    // X and Y first, then Z (the nozzle must be over the bed before Z touches its endstop).
    const order = (["x", "y", "z"] as const).filter((a) => axes.includes(a));
    let at = this.queue.length ? { ...this.queue[this.queue.length - 1].to } : { ...this.pos };
    for (const a of order) {
      const v = a === "z" ? HOMING.z : HOMING.xy;
      const seq: [number, number][] = [[0, v], [HOMING.bump, v], [0, v / 2]];   // fast touch, back off, slow touch
      for (const [target, speed] of seq) { const to = { ...at, [a]: target }; this.queue.push({ from: at, to, speed, e: 0, kind: "home" }); at = to; }
    }
  }

  /** Execute up to `budget` seconds of the current motion or program step; returns seconds used. */
  private advance(budget: number): number {
    if (this.state === "off" || this.state === "estop") return 0;
    // 1. Motion in progress.
    if (this.queue.length) {
      const s = this.queue[0];
      const len = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y, s.to.z - s.from.z);
      const remaining = len - this.segDone;
      const t = len > 1e-9 ? remaining / s.speed : 0;
      const k = len > 1e-9 ? s.speed / len : 0;
      this.speeds = { x: Math.abs(s.to.x - s.from.x) * k, y: Math.abs(s.to.y - s.from.y) * k, z: Math.abs(s.to.z - s.from.z) * k, e: Math.abs(s.e) * k };
      if (s.e > 0 && len <= 1e-9) { /* extrude-only (retract / prime): instant at this scale */ }
      const used = Math.min(budget, t);
      this.segDone += used * s.speed;
      const f = len > 1e-9 ? Math.min(1, this.segDone / len) : 1;
      this.pos = { x: s.from.x + (s.to.x - s.from.x) * f, y: s.from.y + (s.to.y - s.from.y) * f, z: s.from.z + (s.to.z - s.from.z) * f };
      if (s.move !== undefined) this.moveFrac = f;
      if (f >= 1 - 1e-9) {
        this.queue.shift(); this.segDone = 0;
        if (s.kind === "home") {
          const axis = (["x", "y", "z"] as const).find((a) => Math.abs(s.to[a] - s.from[a]) > 1e-9 && s.to[a] === 0);
          if (axis) { this.events.push({ type: "endstop", axis }); this.homed[axis] = true; }
        }
        if (s.move !== undefined) { this.moveIndex = s.move; this.moveFrac = 0; }
        if (!this.queue.length) {
          if (this.state === "jogging" || (this.state === "homing" && !this.running)) this.state = "idle";
          if (this.state === "cancelled") this.zeroSpeeds();
          if (this.stopAfterMove) { this.stopAfterMove = false; this.state = "paused"; this.zeroSpeeds(); this.events.push({ type: "paused" }); this.note("info", "Paused after the current move. Heaters stay on."); return Math.max(used, 1e-6); }
        }
      }
      return Math.max(used, 1e-6);
    }
    // 2. Waiting for a heater.
    if (this.waitFor) {
      if (this.state === "pausing") { this.stopAfterMove = false; this.state = "paused"; this.events.push({ type: "paused" }); return 0; }
      const h = this.waitFor;
      if (Math.abs(this.temps[h] - this.targets[h]) <= THERMAL[h].window || this.temps[h] > this.targets[h]) {
        this.waitFor = null; this.events.push({ type: "heated", heater: h });
        if (this.state === "heating") this.state = "printing";
        return 1e-6;
      }
      return budget;   // the whole budget passes while heating
    }
    // 3. Next program step.
    if (!this.running || (this.state !== "printing" && this.state !== "pausing" && this.state !== "heating" && this.state !== "homing")) return 0;
    if (this.state === "pausing") { this.stopAfterMove = false; this.state = "paused"; this.zeroSpeeds(); this.events.push({ type: "paused" }); this.note("info", "Paused. Heaters stay on."); return 0; }
    const p = this.program!;
    if (this.pc >= p.steps.length) {
      this.state = "done"; this.running = false; this.motorsEnabled = false; this.events.push({ type: "done" }); this.note("info", "Print finished.");
      return 0;
    }
    const step = p.steps[this.pc++];
    switch (step.k) {
      case "heat": this.targets[step.heater] = step.target; if (step.wait && step.target > 0) { this.waitFor = step.heater; this.state = "heating"; } return 1e-6;
      case "fan": this.fan = step.value; return 1e-6;
      case "motors-off": this.motorsEnabled = false; return 1e-6;
      case "filament-change":
        // M600: the printer stops and waits for the operator to load the next colour, then Resume.
        this.state = "paused"; this.zeroSpeeds(); this.colour = step.colour; this.awaitingColour = step.colour;
        this.events.push({ type: "colour-change", colour: step.colour }, { type: "paused" });
        this.note("warn", `Colour change: unload the filament, load the ${step.colour} spool, then press Resume.`);
        return 0;
      case "tool":
        this.colour = step.colour; this.tool = step.tool;
        this.events.push({ type: "tool", tool: step.tool, colour: step.colour });
        return 1e-6;
      case "home": this.state = "homing"; this.queueHoming(step.axes); return 1e-6;
      case "move": {
        if (this.state === "homing") this.state = "printing";
        const m = p.moves[step.i];
        if (m.layer !== this.layer && m.extrude) { this.layer = m.layer; this.events.push({ type: "layer", layer: m.layer }); }
        const flow = this.flowFor(m, step.i);
        if ((this.state as MachineState) === "runout") return 0;   // flowFor may have paused for a runout
        this.flow[step.i] = m.extrude ? flow : 0;
        const to = { x: m.x, y: m.y, z: m.z };
        this.queue.push({ from: { ...this.pos }, to, speed: m.f / 60, e: m.e, move: step.i, kind: "print" });
        this.moveFrac = 0;
        return 1e-6;
      }
    }
  }

  /** Training scenarios change how much plastic a move lays down. */
  private flowFor(m: Move, i: number): number {
    const sc = this.scenario;
    if (sc.detachAtLayer !== undefined && m.layer >= sc.detachAtLayer && !this.detached && m.extrude) {
      this.detached = { atMove: i, shift: { x: 6, y: -4, z: 0 } };
      this.events.push({ type: "detached" });
      this.note("warn", `Training scenario: the part came loose from the bed at layer ${m.layer + 1} and is being dragged by the nozzle.`);
    }
    if (sc.runoutAtLayer !== undefined && m.layer >= sc.runoutAtLayer && m.extrude) {
      if (this.filamentLoaded) {
        this.filamentLoaded = false; this.events.push({ type: "runout" });
        if (sc.runoutSensor) {
          this.pc--; this.state = "runout"; this.zeroSpeeds();
          this.note("warn", `Training scenario: filament ran out at layer ${m.layer + 1}. The runout sensor paused the print: load filament, then resume.`);
          return 0;
        }
        this.note("warn", `Training scenario: filament ran out at layer ${m.layer + 1}. There is no runout sensor, so the printer keeps moving without extruding.`);
      }
      if (!this.filamentLoaded) return 0;
    }
    if (sc.clogAtLayer !== undefined && m.layer >= sc.clogAtLayer) return Math.max(0, 1 - (m.layer - sc.clogAtLayer + 1) * 0.3);
    return 1;
  }
}

/** Seconds both heaters take to reach their targets from room temperature (approximate heater model). */
export function heatingSeconds(nozzle: number, bed: number): number {
  const t = { nozzle: THERMAL.ambient, bed: THERMAL.ambient }, target = { nozzle, bed };
  let s = 0;
  const done = (h: "nozzle" | "bed") => target[h] <= 0 || Math.abs(t[h] - target[h]) <= THERMAL[h].window || t[h] > target[h];
  while (!(done("nozzle") && done("bed")) && s < 3600) {
    for (const h of ["nozzle", "bed"] as const) {
      const m = THERMAL[h], hold = (target[h] - THERMAL.ambient) / (m.tau * m.rate);
      const power = target[h] > 0 ? Math.max(0, Math.min(1, hold + (target[h] - t[h]) / 4)) : 0;
      t[h] += (power * m.rate - (t[h] - THERMAL.ambient) / m.tau) * 0.25;
    }
    s += 0.25;
  }
  return s;
}

/** Time the printer spends on the moves alone, at their programmed feed rates (as the slicer estimates). */
export function motionSeconds(check: GcodeCheck, start: Vec3 = { x: 0, y: 0, z: 0 }): number {
  let p = start, t = 0;
  for (const st of check.steps) {
    if (st.k === "home") { p = { x: st.axes.includes("x") ? 0 : p.x, y: st.axes.includes("y") ? 0 : p.y, z: st.axes.includes("z") ? 0 : p.z }; continue; }
    if (st.k !== "move") continue;
    const m = check.moves[st.i];
    t += Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z) / (m.f / 60);
    p = { x: m.x, y: m.y, z: m.z };
  }
  return t;
}
