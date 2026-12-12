// The virtual resin printer: runs a ResinPlan layer by layer, the way the machine does it.
// Each layer: cure (the whole mask lit for its exposure, or the laser tracing its vectors), lift the
// plate to peel the layer off the vat's film, lower it to the next layer's height, rest while the
// resin settles. The plate height is measured from the film; the part hangs upside down from the plate.
// Phase times come from the same printer timing as the plan, so a full run takes exactly plan.seconds.

import type { ResinPlan } from "./resin";

export type ResinPhase = "expose" | "lift" | "retract" | "rest";
export type ResinMachineState = "idle" | "printing" | "paused" | "done" | "cancelled";
export const PHASES: ResinPhase[] = ["expose", "lift", "retract", "rest"];
export const PHASE_TEXT: Record<ResinPhase, string> = {
  expose: "Curing the layer",
  lift: "Lifting: peeling the layer off the film",
  retract: "Lowering to the next layer",
  rest: "Resting: the resin settles",
};

export type ResinSnapshot = {
  state: ResinMachineState;
  /** The layer being made (0-based); during lift / retract / rest, the layer just cured. */
  layer: number;
  phase: ResinPhase;
  /** 0..1 through the current phase. */
  phaseFrac: number;
  /** Machine seconds since the start. */
  elapsed: number;
  /** Height of the plate's underside above the film, mm. */
  plateZ: number;
};

export class ResinMachine {
  state: ResinMachineState = "idle";
  layer = 0;
  phase: ResinPhase = "expose";
  phaseT = 0;
  elapsed = 0;

  constructor(readonly plan: ResinPlan) {}

  /** How long a phase of a layer lasts, seconds. */
  duration(layer: number, phase: ResinPhase) {
    const p = this.plan.printer, t = p.timing, l = this.plan.layers[layer];
    if (phase === "expose") return p.tech === "sla" ? (l.vectorMm ?? 0) / (p.scanSpeed ?? 3000) : l.exposure;
    if (phase === "lift") return (t.liftMm / t.liftMmPerMin) * 60;
    if (phase === "retract") return (t.liftMm / t.retractMmPerMin) * 60;
    return t.restS;
  }

  /** Where the plate is: at the layer's top while curing, then up by the lift height and back down to the next layer. */
  plateZ(): number {
    const layers = this.plan.layers;
    if (!layers.length) return 0;
    const i = Math.min(this.layer, layers.length - 1);
    const z = layers[i].z, next = layers[i + 1]?.z ?? z, lift = this.plan.printer.timing.liftMm;
    if (this.state === "idle") return layers[0].z;
    const f = this.frac();
    if (this.phase === "expose") return z;
    if (this.phase === "lift") return z + lift * f;
    if (this.phase === "retract") return z + lift + (next - z - lift) * f;
    return next;
  }

  frac() { const d = this.duration(this.layer, this.phase); return d > 0 ? Math.min(1, this.phaseT / d) : 1; }

  snapshot(): ResinSnapshot {
    return { state: this.state, layer: this.layer, phase: this.phase, phaseFrac: this.frac(), elapsed: this.elapsed, plateZ: this.plateZ() };
  }

  start() { if (!this.plan.layers.length || this.plan.issues.some((i) => i.severity === "error")) return false; this.state = "printing"; this.layer = 0; this.phase = "expose"; this.phaseT = 0; this.elapsed = 0; return true; }
  pause() { if (this.state === "printing") this.state = "paused"; }
  resume() { if (this.state === "paused") this.state = "printing"; }
  cancel() { if (this.state === "printing" || this.state === "paused") this.state = "cancelled"; }

  /** Advance the machine by dt seconds (possibly through several phases and layers). */
  tick(dt: number) {
    while (this.state === "printing" && dt > 0) {
      const left = this.duration(this.layer, this.phase) - this.phaseT;
      if (dt < left) { this.phaseT += dt; this.elapsed += dt; return; }
      dt -= Math.max(0, left); this.elapsed += Math.max(0, left);
      const k = PHASES.indexOf(this.phase);
      if (k < PHASES.length - 1) { this.phase = PHASES[k + 1]; this.phaseT = 0; continue; }
      if (this.layer + 1 >= this.plan.layers.length) { this.state = "done"; this.phaseT = this.duration(this.layer, this.phase); return; }
      this.layer++; this.phase = "expose"; this.phaseT = 0;
    }
  }
}
