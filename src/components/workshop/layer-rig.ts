// A virtual layer-by-layer printer and its plan, shared by a panel (right) and a stage (centre):
// playback, the layer being looked at, and change notices for React. Used by the resin and powder labs.

type Machine = { state: string; layer: number; start(): boolean; pause(): void; resume(): void; cancel(): void; tick(dt: number): void };

export class LayerRig<P, M extends Machine> {
  plan: P | null = null;
  machine: M | null = null;
  partName = "";
  /** Which part (and revision) the plan was made from, so a changed part is noticed. */
  partKey = "";
  view = 0;
  speed = 60;
  private listeners = new Set<() => void>();
  private version = 0;
  private raf = 0;
  private last = 0;

  constructor(public printerId: string, private readonly makeMachine: (plan: P) => M) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  getSnapshot = () => this.version;
  emit() { this.version++; for (const f of this.listeners) f(); }
  setPrinter(id: string) { if (this.printing) return; this.stop(); this.printerId = id; this.plan = null; this.machine = null; this.emit(); }
  /** Set up a printer for a part chosen elsewhere (the comparison). Refused while it is printing. */
  openFor(id: string, key: string) { if (this.printing) return false; this.setPrinter(id); this.partKey = key; this.emit(); return true; }
  setPlan(plan: P, name: string, key: string) { this.stop(); this.plan = plan; this.partName = name; this.partKey = key; this.machine = this.makeMachine(plan); this.view = 0; this.emit(); }
  setView(i: number) { this.view = i; this.emit(); }
  setSpeed(s: number) { this.speed = s; this.emit(); }
  get printing() { const s = this.machine?.state; return s === "printing" || s === "paused"; }
  /** The layer to show: the one being printed while printing, else the one chosen with the slider. */
  get shown() { return this.machine && this.printing ? this.machine.layer : this.view; }
  start() { if (this.machine?.start()) this.run(); this.emit(); }
  pause() { this.machine?.pause(); this.stop(); this.emit(); }
  resume() { this.machine?.resume(); this.run(); this.emit(); }
  cancel() { if (this.machine) this.view = this.machine.layer; this.machine?.cancel(); this.stop(); this.emit(); }
  private run() {
    this.stop(); this.last = performance.now();
    const step = (t: number) => {
      const m = this.machine; if (!m) return;
      m.tick(Math.max(0, Math.min(0.25, (t - this.last) / 1000)) * this.speed); this.last = t;
      if (m.state === "done") this.view = m.layer;   // the slider takes over from the finished print
      this.emit();
      if (m.state === "printing") this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  private stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  dispose() { this.stop(); this.listeners.clear(); }
}
