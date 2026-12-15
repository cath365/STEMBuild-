"use client";

// Runs the learner's firmware on the virtual Arduino Uno inside the 3D machine. Each emulator frame:
// the HC-SR04s measure the 3D scene, the circuit is simulated from the pin states (Maker Studio's
// engine), the inputs go back to the processor, and servo-driven joints move by the emulated time
// that passed. Nothing is scripted: if the wiring or the code is wrong, the machine does what that
// wiring and code do. This is a virtual controller, not a real board.

import { compileUnoFirmware, startUnoStudio, type StudioSnapshot, type UnoStudioSimulation } from "@/lib/avr-browser-engine";
import { buildNets, IDLE_BOARD, simulate, type PartView, type SimResult, type StudioDoc } from "@/lib/studio/circuit";
import { parseCompilerErrors, type Diagnostic } from "@/lib/studio/compile-errors";
import { packOhms, rpm, stepMotors, TT_MOTOR, type DriveResult, type MotorDrive } from "@/lib/robotics/drivetrain";
import { ARENA, Arena, arenaWalls, loadRapier, type ArenaReading } from "@/lib/robotics/arena";
import { Recorder } from "@/lib/robotics/recorder";
import { Referee } from "@/lib/robotics/referee";
import { fromLine, lineReadings, type LineReading } from "@/lib/robotics/track";
import type { PinState } from "@/lib/workshop/pin-watch";
import { drivenPoses, findRobot, type Meshes, type Motion, type Robot } from "@/lib/robotics/robot";
import { MachineAudio } from "@/lib/workshop/audio";
import { posedBodies, type Pose } from "@/lib/workshop/kinematics";
import type { WorkshopProject } from "@/lib/workshop/project";
import { driveJoints, heldMotors, sceneOf, sonarReadings, turnJoints } from "@/lib/workshop/run";

export type RunState = "idle" | "compiling" | "running" | "paused" | "error";
export type RunnerSnapshot = {
  version: number;
  state: RunState;
  message: string;
  diagnostics: Diagnostic[];
  serial: string;
  /** Live joint positions while running (the saved project keeps its own). */
  joints: Record<string, number>;
  sonar: Record<string, { cm: number; hit: string | null }>;
  views: Record<string, PartView>;
  levels: boolean[];
  warnings: SimResult["warnings"];
  seconds: number;
  sounds: string[];
  /** DC motors: speed at the shaft, current and torque now; and what each battery is giving. */
  motors: DriveResult["motors"];
  batteries: DriveResult["batteries"];
  /** The robot in its arena (null: no arena, the wheels turn off the ground). */
  drive: (ArenaReading & { x: number; y: number; heading: number }) | null;
  /** What each line sensor reads from the arena's floor (empty: no arena, the circuit's own setting counts). */
  lines: Record<string, LineReading>;
  /** What every pin is doing (null until the program has run). */
  pins: PinState | null;
  /** Servos that have received a valid control pulse since the run started. */
  commanded: string[];
  /** Every sound source heard since the run started (sounds follow motion, so this records motion). */
  heard: string[];
};
/** Where everything is right now while a robot drives, for the 3D view. */
export type LiveScene = { poses: Map<string, Pose>; robot: Motion };

export class MachineRunner {
  readonly audio = new MachineAudio();
  private sim: UnoStudioSimulation | null = null;
  private snap: RunnerSnapshot = { version: 0, state: "idle", message: "", diagnostics: [], serial: "", joints: {}, sonar: {}, views: {}, levels: [], warnings: [], seconds: 0, sounds: [], commanded: [], heard: [], motors: {}, batteries: {}, drive: null, lines: {}, pins: null };
  private listeners = new Set<() => void>();
  private lastCycles = 0;
  private lastEmit = 0;
  private angles: Record<string, number> = {};
  private burnt = new Set<string>();
  private arena: Arena | null = null;
  private robot: Robot | null = null;
  private readings: ArenaReading | null = null;
  /** What the sensors and motors did since the run started; kept after Stop, until the next run. */
  readonly recorder = new Recorder();
  /** Where the robot went and what it touched since the run started, for the driving tests. */
  readonly referee = new Referee();
  /** The robot that is driving in the arena now, if any. */
  drivingRobot() { return this.robot; }
  private onLive: ((s: LiveScene | null) => void) | null = null;
  /** `fn` is called every emulator frame while a robot drives, and with null when it stops. */
  watchLive(fn: ((s: LiveScene | null) => void) | null) { this.onLive = fn; }
  /** Can the assembly drive in the arena as it is now? Pass the parts as just built when you have them. */
  checkRobot(project: WorkshopProject, meshes: Meshes = this.getMeshes()) { return findRobot(project, meshes); }
  private commanded = new Set<string>();
  private serialLog = "";
  private serialChars = 0;
  /** A position in the serial output, for reading what was printed after it. */
  serialMark() { return this.serialChars; }
  serialSince(mark: number) { const n = this.serialChars - mark; return n <= 0 ? "" : this.serialLog.slice(-Math.min(n, this.serialLog.length)); }

  constructor(private getProject: () => WorkshopProject | null, private getMeshes: () => Meshes) {}

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snap;
  private set(patch: Partial<RunnerSnapshot>, force = true) {
    const now = performance.now();
    if (!force && now - this.lastEmit < 100) { Object.assign(this.snap, patch); return; }   // 10 updates a second is plenty for the screen
    this.lastEmit = now;
    this.snap = { ...this.snap, ...patch, version: this.snap.version + 1 };
    for (const fn of this.listeners) fn();
  }

  /** The circuit as the sensors see the world right now. */
  private docWith(project: WorkshopProject, { sonar, lines }: Pick<RunnerSnapshot, "sonar" | "lines">): StudioDoc {
    return { ...project.circuit, parts: project.circuit.parts.map((p) => (p.type === "ultrasonic" && sonar[p.id] ? { ...p, props: { ...p.props, distance: Math.round(sonar[p.id].cm * 10) / 10 } } : lines[p.id] ? { ...p, props: { ...p.props, black: lines[p.id].black } } : p)) };
  }
  private sense(project: WorkshopProject, joints: Record<string, number>): Pick<RunnerSnapshot, "sonar" | "lines"> {
    let poses = posedBodies(project, joints);
    if (this.arena && this.robot) {
      const motion = this.arena.motion();
      poses = drivenPoses(poses, this.robot, motion, this.arena.moved());
      this.onLive?.({ poses, robot: motion });
      const size = project.arena?.size ?? ARENA.normal;
      return { sonar: sonarReadings(project, [...sceneOf(project, poses, this.getMeshes()), ...arenaWalls(size)], poses), lines: lineReadings(project, poses, size, !!project.arena?.line) };
    }
    return { sonar: sonarReadings(project, sceneOf(project, poses, this.getMeshes()), poses), lines: {} };
  }

  /** Compile the sketch and run it on the virtual controller. */
  async run() {
    const project = this.getProject();
    if (!project) return;
    this.stop(false);
    this.set({ state: "compiling", message: "Compiling your sketch for the ATmega328P…", diagnostics: [], serial: "", seconds: 0, heard: [], commanded: [], motors: {}, batteries: {}, drive: null, lines: {}, pins: null, joints: Object.fromEntries(project.joints.map((j) => [j.id, j.value])) });
    this.recorder.clear();
    let robot: Robot | null = null;
    if (project.arena) {
      const found = findRobot(project, this.getMeshes());
      if (!found.robot) { this.set({ state: "error", message: `The robot cannot drive yet. ${found.problems.join(" ")}` }); return; }
      robot = found.robot;
    }
    const slow = setTimeout(() => { if (this.snap.state === "compiling") this.set({ message: "Still compiling… The first run downloads the Arduino compiler (several MB). On a slow connection that takes some minutes; after that it is kept in the browser." }); }, 15_000);
    try {
      const R = robot ? await loadRapier().catch(() => { throw new Error("The physics engine could not be downloaded. Check the internet connection and run again."); }) : null;
      const fw = await compileUnoFirmware(project.circuit.code);
      if (!fw.fitsTarget) { this.set({ state: "error", message: `The program is ${fw.flashBytes} bytes: too big for the Uno’s 32 KB flash.` }); return; }
      this.lastCycles = 0; this.angles = {}; this.burnt = new Set(); this.commanded = new Set();
      this.sim = await startUnoStudio(fw.hex, { keepUp: true, onFrame: this.onFrame, onSerial: (text) => { this.serialLog = (this.serialLog + text).slice(-50_000); this.serialChars += text.length; this.set({ serial: (this.snap.serial + text).slice(-6000) }, false); } });
      if (R && robot) { this.robot = robot; this.arena = new Arena(R, project, robot, this.getMeshes(), project.arena!.size); }
      this.referee.start(project.arena?.goal ?? null);
      if (this.arena) this.watch(project, 0);
      // Before the first instruction, so setup() already finds its sensors.
      const seen = this.sense(project, this.snap.joints);
      const doc = this.docWith(project, seen);
      this.apply(simulate(doc, buildNets(doc), IDLE_BOARD));
      this.set({ state: "running", message: `Running on the virtual Uno · ${fw.flashBytes} bytes · compiled in ${(fw.compileMs / 1000).toFixed(1)} s`, ...seen });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const text = /failed to fetch|network|import/i.test(msg) ? "The compiler could not be downloaded. The first compile needs an internet connection." : msg.replace(/^Browser AVR compilation failed\.\s*/, "");
      this.set({ state: "error", message: text, diagnostics: parseCompilerErrors(text, project.circuit.code) });
    } finally { clearTimeout(slow); }
  }
  private watch(project: WorkshopProject, t: number) {
    const m = this.arena!.motion(), x = m.cx + m.dx, y = m.cy + m.dy, a = project.arena;
    this.referee.see({ t, x, y, touched: this.arena!.takeTouched(), line: a?.line ? fromLine(x, y, a.size) : null });
  }
  pause() { if (this.snap.state !== "running") return; this.sim?.pause(); this.silence(); this.set({ state: "paused", message: "Paused: the processor and the machine are frozen." }); }
  resume() { if (this.snap.state !== "paused") return; this.sim?.resume(); this.set({ state: "running", message: "Running on the virtual Uno." }); }
  /** While paused: let the program and the machine run on for `ms` of the Uno's own time, then freeze again. */
  step(ms: number) {
    if (this.snap.state !== "paused") return;
    const from = this.lastCycles;
    this.sim?.stepMs(ms, () => { this.silence(); this.sample(true); this.set({ message: `Paused at ${this.snap.seconds.toFixed(2)} s, after a step of ${((this.lastCycles - from) / 16_000).toFixed(0)} ms.` }); });
  }
  private sample(force = false) {
    const s = this.snap;
    this.recorder.add({ t: s.seconds, cm: Object.fromEntries(Object.entries(s.sonar).map(([id, r]) => [id, r.cm])), black: Object.fromEntries(Object.entries(s.lines).map(([id, r]) => [id, r.black ? 1 : 0])), rpm: Object.fromEntries(Object.entries(s.motors).map(([id, m]) => [id, rpm(m.w)])), amps: Object.fromEntries(Object.entries(s.motors).map(([id, m]) => [id, Math.abs(m.amps)])), speed: s.drive ? s.drive.speed * 100 : null, touching: !!s.drive?.touching.length }, force);
  }
  stop(announce = true) {
    this.sim?.stop(); this.sim = null; this.silence();
    if (this.arena) { this.arena.dispose(); this.arena = null; this.robot = null; this.readings = null; this.onLive?.(null); }
    if (announce) this.set({ state: "idle", message: "Stopped." });
  }
  dispose() { this.stop(false); this.audio.dispose(); this.listeners.clear(); }
  serialWrite(text: string) { this.sim?.serialWrite(text); }
  private silence() { for (const id of this.audio.active()) this.audio.stop(id); }

  private apply(r: SimResult) {
    const sim = this.sim;
    if (!sim) return;
    for (const [pin, level] of Object.entries(r.digitalInputs)) sim.setDigital(Number(pin), level);
    r.analogVolts.forEach((v, ch) => sim.setAnalog(ch, v));
    sim.setUltrasonic(r.ultrasonic);
    sim.setLinks(r.keypad.managed, r.keypad.links);
    sim.setDht(r.dht);
    sim.setI2cDevices(r.i2c);
  }

  private onFrame = (s: StudioSnapshot) => {
    const project = this.getProject();
    if (!project || !this.sim) return;
    const dt = this.lastCycles ? Math.max(0, (s.cycles - this.lastCycles) / 16_000_000) : 0;
    this.lastCycles = s.cycles;
    const seen = this.sense(project, this.snap.joints);
    const doc = this.docWith(project, seen);
    const nets = buildNets(doc);
    const r = simulate(doc, nets, s, { angles: this.angles, burnt: this.burnt });
    // A servo holds still until it gets a valid pulse (0.4–2.7 ms) on the pin its signal wire goes to.
    for (const part of doc.parts) {
      if (part.type !== "servo") continue;
      const pin = nets.info.get(nets.of(`${part.id}:signal`))?.pins.find((x) => /^D\d+$/.test(x));
      const us = pin ? s.pulseUs[Number(pin.slice(1))] : 0;
      if (us > 400 && us < 2700) this.commanded.add(part.id);
    }
    this.apply(r);
    for (const [id, v] of Object.entries(r.views)) if (v.angle !== undefined) this.angles[id] = v.angle;
    this.burnt = new Set(r.burnt);
    const commandedViews = Object.fromEntries(Object.entries(r.views).filter(([id]) => this.commanded.has(id) || doc.parts.find((p) => p.id === id)?.type !== "servo"));
    const drive = driveJoints(project, commandedViews, this.snap.joints, dt);
    // DC motors: battery, driver and code decide how hard each one is driven; the motor model does the rest.
    const drives: Record<string, MotorDrive> = Object.fromEntries(doc.parts.flatMap((p) => (p.type === "dc-motor" ? [[p.id, r.views[p.id]?.drive ?? { duty: 0, brake: 0, volts: 0, battery: null, via: "switch" as const }]] : [])));
    // In the arena the floor loads the wheels; otherwise they turn freely, off the ground.
    let power: DriveResult;
    let where: RunnerSnapshot["drive"] = null;
    if (this.arena) {
      this.arena.step(drives, Math.min(dt, 0.1));
      this.readings = this.arena.reading();
      const m = this.arena.motion();
      where = { ...this.readings, x: m.cx + m.dx, y: m.cy + m.dy, heading: this.robot!.heading + m.turn };
      this.watch(project, s.cycles / 16_000_000);
      power = { motors: this.arena.motors(), batteries: Object.fromEntries(Object.entries(this.readings.batteries).map(([id, amps]) => { const volts = Number(doc.parts.find((p) => p.id === id)?.props.volts ?? 6); return [id, { amps, volts: volts - packOhms(volts) * amps }]; })) };
    } else power = stepMotors(drives, this.snap.motors, dt, {}, heldMotors(project, drives, drive.values));
    for (const [id, m] of Object.entries(power.motors)) this.audio.set(`motor-${id}`, "dc-motor", Math.min(1, rpm(Math.abs(m.w)) / rpm((6 - TT_MOTOR.freeAmps * TT_MOTOR.ohms) / TT_MOTOR.ke)));
    // Servo whine only while a driven joint is actually turning.
    for (const j of project.joints) if (j.drive) this.audio.set(`servo-${j.id}`, "servo", drive.moving[j.id] ? Math.min(1, drive.moving[j.id] / 600) : 0);
    this.set({ joints: turnJoints(project, power.motors, drive.values, dt), motors: power.motors, batteries: power.batteries, drive: where, ...seen, views: r.views, warnings: r.warnings, levels: this.sim.levels(), pins: { mode: s.mode, duty: s.duty, levels: this.sim.levels(), inputs: r.digitalInputs }, seconds: s.cycles / 16_000_000, sounds: this.audio.active(), commanded: [...this.commanded], heard: [...new Set([...this.snap.heard, ...this.audio.active()])] }, false);
    this.sample();
  };
}
