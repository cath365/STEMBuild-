// The virtual powder-bed printer: runs a PowderPlan layer by layer. Each layer: the bed drops, a blade or
// roller spreads powder, then the laser scans the section (SLS, metal) or the print head jets binder across
// the bed. A full run takes exactly plan.seconds.

import type { PowderPlan, PowderTech } from "./powder";

export type PowderPhase = "drop" | "spread" | "join";
export type PowderState = "idle" | "printing" | "paused" | "done" | "cancelled";
const PHASES: PowderPhase[] = ["drop", "spread", "join"];
export const powderPhaseText = (tech: PowderTech, p: PowderPhase) => p === "drop" ? "Dropping the bed one layer" : p === "spread" ? "Spreading fresh powder"
  : tech === "sls" ? "Laser sintering the nylon" : tech === "lpbf" ? "Laser melting the metal" : "Jetting binder into the powder";

export class PowderMachine {
  state: PowderState = "idle";
  layer = 0;
  phase: PowderPhase = "drop";
  phaseT = 0;
  elapsed = 0;
  constructor(readonly plan: PowderPlan) {}

  /** How long a phase of a layer lasts, seconds; the three add up to the layer's planned time. */
  duration(i: number, phase: PowderPhase) {
    const { printer, layers } = this.plan, l = layers[i];
    const join = printer.laser ? l.vectorMm / printer.laser.speed : l.seconds / 2, rest = l.seconds - join, drop = Math.min(1, rest / 4);
    return phase === "join" ? join : phase === "drop" ? drop : rest - drop;
  }
  frac() { const d = this.duration(this.layer, this.phase); return d > 0 ? Math.min(1, this.phaseT / d) : 1; }
  /** How far the bed has dropped below the powder's surface, mm: one layer more each time. */
  bedDepth() { return this.state === "idle" ? 0 : this.plan.settings.layerHeight * (this.layer + (this.phase === "drop" ? this.frac() : 1)); }

  start() {
    if (!this.plan.layers.length || this.plan.issues.some((i) => i.severity === "error")) return false;
    this.state = "printing"; this.layer = 0; this.phase = "drop"; this.phaseT = 0; this.elapsed = 0;
    return true;
  }
  pause() { if (this.state === "printing") this.state = "paused"; }
  resume() { if (this.state === "paused") this.state = "printing"; }
  cancel() { if (this.state === "printing" || this.state === "paused") this.state = "cancelled"; }

  /** Advance the machine by dt seconds (possibly through several phases and layers). */
  tick(dt: number) {
    while (this.state === "printing" && dt > 0) {
      const left = Math.max(0, this.duration(this.layer, this.phase) - this.phaseT);
      if (dt < left) { this.phaseT += dt; this.elapsed += dt; return; }
      dt -= left; this.elapsed += left;
      const k = PHASES.indexOf(this.phase);
      if (k < PHASES.length - 1) { this.phase = PHASES[k + 1]; this.phaseT = 0; continue; }
      if (this.layer + 1 >= this.plan.layers.length) { this.state = "done"; this.phaseT = this.duration(this.layer, this.phase); return; }
      this.layer++; this.phase = "drop"; this.phaseT = 0;
    }
  }
}
