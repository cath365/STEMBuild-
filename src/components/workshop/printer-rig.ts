"use client";

// The virtual printer as one running machine: the controller (machine.ts) advanced in simulated time
// every animation frame, the 3D printer (printer-scene.ts) following it, and the sounds following the
// actual axis speeds and machine events. React panels read a snapshot and send commands; the rig keeps
// running when a panel is closed.

import { MachineAudio } from "@/lib/workshop/audio";
import type { PartDef } from "@/lib/workshop/cad";
import { readGcode, type GcodeCheck } from "@/lib/workshop/gcode";
import { slicePart, type SliceOutput } from "@/lib/workshop/kernel-client";
import { heatingSeconds, motionSeconds } from "@/lib/workshop/machine";
import { checkSettings, DEFAULT_SETTINGS, MATERIALS, type Material, type PrinterProfile, type SliceIssue, type SliceSettings } from "@/lib/workshop/slicer";
import { PrinterMachine, type MachineEvent, type Scenario } from "@/lib/workshop/machine";
import { PrinterScene, type ComponentId, type Quality } from "./printer-scene";
import { forPrinting } from "@/lib/workshop/sketch";
import { readHoleComp } from "./hole-comp";

/** A part sliced and loaded into the printer, with what the slicer reported. */
export type RigJob = { partId: string; partName: string; out: SliceOutput; check: GcodeCheck; issues: SliceIssue[]; heat: number; motion: number; lineWidth: number };
export type SliceSetup = { printer: PrinterProfile; settings: SliceSettings; material: Material };
export type RigLog = { at: number; level: "info" | "warn" | "error"; text: string };
export type RigSnapshot = {
  version: number;
  state: PrinterMachine["state"];
  pos: { x: number; y: number; z: number };
  homed: { x: boolean; y: boolean; z: boolean };
  temps: { nozzle: number; bed: number };
  targets: { nozzle: number; bed: number };
  fan: number;
  layer: number;
  progress: number;
  printSeconds: number;
  loaded: boolean;
  label: string;
  speed: number;
  filamentLoaded: boolean;
  scenario: Scenario;
  detached: boolean;
  beads: number;
  /** The filament in the nozzle, the active tool, and the colour to load when paused for a colour change. */
  colour: string;
  tool: number;
  awaitingColour: string | null;
  /** Every colour in the loaded G-code, in order of first use. */
  colours: string[];
  picked: ComponentId | null;
  /** Preparing a part (slicing) right now, and the last problem preparing one. */
  preparing: string;
  prepError: string;
  job: RigJob | null;
  /** Sound sources playing now, and buzzer signals played so far. */
  sounds: string[];
  signals: string[];
};

/** Typical stepper speeds at which the sound is at full pitch, mm/s. */
const FULL = { x: 150, y: 150, z: 8, e: 25 };

export class PrinterRig {
  machine: PrinterMachine;
  scene: PrinterScene | null = null;
  readonly audio = new MachineAudio();
  check: GcodeCheck | null = null;
  label = "";
  job: RigJob | null = null;
  private preparing = "";
  private prepError = "";
  /** The settings the printer slices with (the panel keeps them up to date). */
  setup: SliceSetup;
  speed = 1;
  log: RigLog[] = [];
  picked: ComponentId | null = null;
  /** Receives each message once, as it happens (the Workshop console). */
  private onLog: ((l: RigLog) => void) | null = null;
  setLogger(fn: ((l: RigLog) => void) | null) { this.onLog = fn; }
  private raf = 0;
  private last = 0;
  private version = 0;
  private snap: RigSnapshot;
  private listeners = new Set<() => void>();
  private lastEmit = 0;
  private lineWidth = 0.45;
  private filament = "#ff7a1a";
  private lastSlowSync = 0;

  constructor(public printer: PrinterProfile) {
    this.machine = new PrinterMachine(printer);
    this.setup = { printer, settings: DEFAULT_SETTINGS, material: "PLA" };
    this.snap = this.makeSnapshot();
  }

  /** Show the printer in `host` (call again after a quality change). */
  attach(host: HTMLElement, quality: Quality) {
    this.scene?.dispose();
    this.scene = new PrinterScene(host, this.printer, quality);
    // Touching the printer's own screen while it is off switches it on, as on a real machine.
    this.scene.onPick = (id) => { this.picked = id; if (id === "screen" && this.machine.state === "off") this.run("Power", (m) => m.powerOn()); this.emit(true); };
    this.scene.setFilamentColour(this.filament);
    if (this.check) { this.scene.load(this.check, this.lineWidth); }
    this.scene.sync(this.machine, this.label);
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.loop); }
  }
  detach() { this.scene?.dispose(); this.scene = null; }
  dispose() { cancelAnimationFrame(this.raf); this.raf = 0; this.detach(); this.audio.dispose(); this.listeners.clear(); }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snap;
  private emit(now = false) {
    const t = performance.now();
    if (!now && t - this.lastEmit < 100) return;
    this.lastEmit = t;
    this.version++;
    this.snap = this.makeSnapshot();
    for (const fn of this.listeners) fn();
  }
  private makeSnapshot(): RigSnapshot {
    const m = this.machine;
    return {
      version: this.version, state: m.state, pos: { ...m.pos }, homed: { ...m.homed }, temps: { ...m.temps }, targets: { ...m.targets }, fan: m.fan,
      layer: m.layer, progress: m.progress, printSeconds: m.printSeconds, loaded: !!m.loaded, label: this.label, speed: this.speed,
      filamentLoaded: m.filamentLoaded, scenario: { ...m.scenario }, detached: !!m.detached, beads: this.scene?.beadsShown() ?? 0, colour: m.colour, tool: m.tool, awaitingColour: m.awaitingColour, colours: this.check?.colours ?? [], picked: this.picked,
      sounds: this.audio.active(), signals: [...this.audio.signals], preparing: this.preparing, prepError: this.prepError, job: this.job,
    };
  }
  private note(level: RigLog["level"], text: string) { const l = { at: Date.now(), level, text }; this.log = [...this.log.slice(-199), l]; this.onLog?.(l); }

  /** Run a machine command; errors become messages instead of exceptions. */
  run(what: string, fn: (m: PrinterMachine) => void) {
    try { fn(this.machine); } catch (e) { this.note("error", `${what}: ${(e as Error).message}`); }
    this.scene?.sync(this.machine, this.label);
    this.emit(true);
  }

  /** Put sliced, checked G-code into the printer (like copying the file to its SD card and selecting it). */
  loadGcode(check: GcodeCheck, label: string, lineWidth: number) {
    this.run("Load", (m) => m.load(check));
    if (this.machine.loaded !== check) return;
    this.check = check; this.label = label; this.lineWidth = lineWidth;
    this.scene?.endInspection();
    this.scene?.load(check, lineWidth);
    this.setFilamentColour(check.moves.find((mv) => mv.extrude)?.colour ?? this.filament);
    this.note("info", `${label} loaded: ${check.layers} layers, ${check.moves.length.toLocaleString()} moves.`);
    this.emit(true);
  }
  setSpeed(s: number) { this.speed = s; this.emit(true); }
  setSetup(s: SliceSetup) { this.setup = s; }
  /** Get a part ready to print, as the machine's Print… button does: switch on, slice, check, load. */
  async prepare(def: PartDef) {
    if (this.preparing) return;
    const m = this.machine;
    if (m.printing) { this.prepError = "Stop the current print first."; this.emit(true); return; }
    if (m.state === "off") this.run("Power", (mm) => mm.powerOn());
    if (m.state === "estop") { this.prepError = "Reset the printer after the emergency stop first."; this.emit(true); return; }
    if (m.state === "done" || m.state === "cancelled") { this.run("Clear", (mm) => mm.clearBed()); this.scene?.endInspection(); this.scene?.showPaths(null); }
    this.preparing = def.name; this.prepError = ""; this.emit(true);
    try {
      const { printer, settings, material } = this.setup;
      const errs = checkSettings(printer, settings, material).filter((i) => i.severity === "error");
      if (errs.length) throw new Error(errs.map((i) => i.message).join(" "));
      const out = await slicePart(forPrinting(def, readHoleComp()), printer, settings, material);
      if (!out.gcode) throw new Error(out.sliced.issues.map((i) => i.message).join(" ") || "Nothing to print.");
      const check = readGcode(out.gcode.gcode, { bed: printer.bed, height: printer.height, filament: printer.filament });
      if (check.errors.length) throw new Error(`The G-code check found ${check.errors.length} problems: ${check.errors[0]}`);
      const lineWidth = printer.nozzle * 1.125;
      const nt = settings.nozzleTemp ?? MATERIALS[material].nozzle, bt = settings.bedTemp ?? MATERIALS[material].bed;
      this.job = { partId: def.id, partName: def.name, out, check, issues: [...checkSettings(printer, settings, material), ...out.sliced.issues], heat: heatingSeconds(nt, bt), motion: motionSeconds(check), lineWidth };
      this.loadGcode(check, `${def.name} (rev ${def.revision})`, lineWidth);
      this.scene?.showPaths(0);
      this.note("info", `${def.name} is ready: ${check.layers} layers, ${out.gcode.grams.toFixed(1)} g. Press Start.`);
    } catch (e) {
      this.prepError = (e as Error).message;
      this.note("error", `Could not prepare ${def.name}: ${this.prepError}`);
    } finally {
      this.preparing = "";
      this.emit(true);
    }
  }
  setFilamentColour(c: string) { this.filament = c; this.scene?.setFilamentColour(c); }
  start() { this.scene?.endInspection(); this.run("Start", (m) => m.start()); if (this.machine.printing) this.audio.beep("start"); }
  emergencyStop() { this.run("Emergency stop", (m) => m.emergencyStop()); this.silence(); this.audio.beep("alarm"); }
  silence() { for (const id of ["x", "y", "z", "e"]) this.audio.stop(id); }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const interval = now - this.last;
    const dt = Math.min(0.5, interval / 1000);   // the time budget below keeps long frames from freezing the page
    this.last = now;
    const m = this.machine;
    const before = m.state;
    // Simulate in small chunks within a time budget, so a slow computer plays a fast print a little
    // slower instead of freezing the page.
    const events = [] as MachineEvent[];
    let left = dt * this.speed;
    // Up to 40 % of the time between frames (8–250 ms): smooth on fast computers, still progressing on slow ones.
    const budgetEnd = performance.now() + Math.min(250, Math.max(8, interval * 0.4));
    while (left > 1e-9) {
      const chunk = Math.min(left, 5);
      events.push(...m.tick(chunk));
      left -= chunk;
      if (performance.now() > budgetEnd) break;
    }
    for (const e of events) this.onEvent(e);
    // Sounds follow the axes' actual speeds (as heard at this playback speed); silent when still.
    for (const a of ["x", "y", "z", "e"] as const) this.audio.set(a, "stepper", m.speeds[a] > 0 ? Math.min(1, (m.speeds[a] * Math.min(this.speed, 4)) / FULL[a]) : 0);
    const hotendFan = m.state !== "off" && m.temps.nozzle > 50 ? 1 : 0;
    this.audio.set("fan-hotend", "fan", hotendFan * 0.6);
    this.audio.set("fan-part", "fan", m.state === "off" ? 0 : m.fan);
    this.scene?.setFans(hotendFan * 20, m.fan * 25);
    // Redraw every frame while something moves; while only temperatures change, four times a second.
    const moving = events.length > 0 || m.busy || before !== m.state;
    if (moving || ((m.temps.nozzle > 30 || m.temps.bed > 30) && now - this.lastSlowSync > 250)) { this.scene?.sync(m, this.label); if (!moving) this.lastSlowSync = now; }
    this.emit(events.some((e) => e.type !== "message") || before !== m.state);
  };

  private onEvent(e: MachineEvent) {
    switch (e.type) {
      case "message": this.note(e.level, e.text); break;
      case "endstop": this.audio.beep("click"); break;
      case "done": this.audio.beep("done"); this.silence(); break;
      case "runout": this.audio.beep("runout"); break;
      case "colour-change": this.setFilamentColour(e.colour); this.audio.beep("runout"); break;
      case "tool": this.setFilamentColour(e.colour); break;
      case "paused": this.silence(); break;
      case "heated": this.note("info", `${e.heater === "nozzle" ? "Nozzle" : "Bed"} reached ${this.machine.targets[e.heater].toFixed(0)} °C.`); break;
      case "detached": this.audio.beep("alarm"); break;
      default: break;
    }
  }
}
