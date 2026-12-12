"use client";

// The resin printing lab in the Workshop's 3D print mode: choose a resin printer (MSLA, DLP or laser
// SLA), orient the part and add supports, slice the whole build, inspect each layer as the machine
// sees it (the lit pixel mask, or the laser's path), and run the virtual resin printer: it cures each
// layer, peels it off the film, lowers and rests, exactly as long as the plan says.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PartDef } from "@/lib/workshop/cad";
import { planResinPrint } from "@/lib/workshop/kernel-client";
import { forPrinting } from "@/lib/workshop/sketch";
import { hatch, type Pt } from "@/lib/workshop/slicer";
import { DEFAULT_RESIN, finishSteps, layerMask, RESIN_BY_ID, RESIN_PRINTERS, type ResinPlan, type ResinSettings } from "@/lib/print/resin";
import { PHASE_TEXT, ResinMachine } from "@/lib/print/resin-machine";

const fmt = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
const TECH: Record<string, string> = { msla: "MSLA: an LCD screen masks UV light, the whole layer at once", dlp: "DLP: a projector shows the whole layer at once", sla: "Laser SLA: a laser spot traces each layer" };
const SPEEDS = [1, 10, 60, 600];

/** The resin printer and its plan, shared by the panel (right) and the stage (centre). */
export class ResinRig {
  printerId = "formlabs-form-4";
  plan: ResinPlan | null = null;
  partName = "";
  /** Which part (and revision) the plan was made from, so a changed part is noticed. */
  partKey = "";
  machine: ResinMachine | null = null;
  view = 0;
  speed = 60;
  private listeners = new Set<() => void>();
  private version = 0;
  private raf = 0;
  private last = 0;
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  getSnapshot = () => this.version;
  emit() { this.version++; for (const f of this.listeners) f(); }
  setPrinter(id: string) { if (this.printing) return; this.stop(); this.printerId = id; this.plan = null; this.machine = null; this.emit(); }
  setPlan(plan: ResinPlan, name: string, key: string) { this.stop(); this.plan = plan; this.partName = name; this.partKey = key; this.machine = new ResinMachine(plan); this.view = 0; this.emit(); }
  setView(i: number) { this.view = i; this.emit(); }
  setSpeed(s: number) { this.speed = s; this.emit(); }
  get printing() { const s = this.machine?.state; return s === "printing" || s === "paused"; }
  start() { if (this.machine?.start()) { this.run(); } this.emit(); }
  pause() { this.machine?.pause(); this.stop(); this.emit(); }
  resume() { this.machine?.resume(); this.run(); this.emit(); }
  cancel() { if (this.machine) this.view = this.machine.layer; this.machine?.cancel(); this.stop(); this.emit(); }
  private run() {
    this.stop(); this.last = performance.now();
    const step = (t: number) => {
      const m = this.machine; if (!m) return;
      m.tick(Math.min(0.25, (t - this.last) / 1000) * this.speed); this.last = t;
      if (m.state === "done") this.view = m.layer;   // the slider takes over from the finished print
      this.emit();
      if (m.state === "printing") this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  private stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  dispose() { this.stop(); this.listeners.clear(); }
}

/** The layer to show: the one being printed while printing, else the one chosen with the slider. */
const shownLayer = (rig: ResinRig) => (rig.machine && rig.printing ? rig.machine.layer : rig.view);

function Num({ label, value, min, max, step, onChange, testid }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; testid?: string }) {
  return <label className="pcb-field"><span>{label}</span><input type="number" min={min} max={max} step={step} value={value} data-testid={testid} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= min && v <= max) onChange(v); }} /></label>;
}

const keyOf = (p: PartDef) => `${p.id}@${p.revision}`;

export function ResinPanel({ rig, parts, onLog }: { rig: ResinRig; parts: PartDef[]; onLog: (kind: "info" | "warn" | "error", text: string) => void }) {
  useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const printer = RESIN_BY_ID[rig.printerId];
  const [partId, setPartId] = useState(parts.find((p) => rig.partKey === keyOf(p))?.id ?? parts[0]?.id ?? "");
  const part = parts.find((p) => p.id === partId) ?? parts[0];
  const [s, setS] = useState<ResinSettings>(() => rig.plan?.settings ?? { ...DEFAULT_RESIN, layerHeight: printer.layerHeights.includes(0.05) ? 0.05 : printer.layerHeights[0] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plan = rig.plan, m = rig.machine;
  // The result belongs to the part and settings it was sliced from; after a change it must be sliced again.
  const stale = !!plan && (!part || rig.partKey !== keyOf(part) || (Object.keys(s) as (keyof ResinSettings)[]).some((k) => plan.settings[k] !== s[k]));
  const shown = plan ? Math.min(shownLayer(rig), plan.layers.length - 1) : 0;
  const layer = plan?.layers[shown];
  // What the machine shows for this layer: lit pixels (MSLA / DLP), or the laser's path (SLA).
  const mask = useMemo(() => (layer && printer.tech !== "sla" ? layerMask(layer.polys, printer) : null), [layer, printer]);
  const change = (next: ResinSettings) => { setS(next); };

  const doSlice = async () => {
    if (!part) return;
    setBusy(true); setError("");
    try {
      // Resin parts come out at the drawn size: no FDM hole compensation.
      const { plan: p, watertight } = await planResinPrint(forPrinting(part, 0), rig.printerId, s);
      rig.setPlan(p, part.name, keyOf(part));
      if (!watertight) onLog("warn", `${part.name} is not a closed solid: the layers may be wrong where the surface is open.`);
      onLog("info", `Resin: ${part.name} sliced for ${printer.name}: ${p.layers.length} layers, ${fmt(p.seconds)} (estimate).`);
      for (const i of p.issues) onLog(i.severity === "info" ? "info" : i.severity === "warning" ? "warn" : "error", `Resin: ${i.message}`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  if (!parts.length) return <div className="pcb-props" data-testid="resin-panel"><h3>Resin printer</h3><p>Nothing to print in this project yet. Design a part (Design part) or import an STL / 3MF file in the part editor, save it, then come back here.</p></div>;
  const state = m?.state ?? "idle";
  return <div className="pcb-props ws-printer-panel" data-testid="resin-panel">
    <div className="ws-printer-status" role="status" aria-live="polite" data-testid="resin-status" data-state={state} data-layer={m && state !== "idle" ? m.layer : -1}
      data-phase={m && state !== "idle" ? m.phase : ""} data-plate-z={m ? m.plateZ().toFixed(3) : ""} data-elapsed={m ? m.elapsed.toFixed(2) : "0"}>
      <b>{state === "printing" ? "Printing" : state === "paused" ? "Paused" : state === "done" ? "Finished" : state === "cancelled" ? "Cancelled" : plan ? "Ready" : "Not sliced"}</b>
      {m && plan && state !== "idle" ? <span data-testid="resin-progress">Layer {m.layer + 1} of {plan.layers.length} · {PHASE_TEXT[m.phase]} · plate {m.plateZ().toFixed(2)} mm above the film · {fmt(m.elapsed)} of {fmt(plan.seconds)}</span> : null}
    </div>

    <label className="pcb-field"><span>Resin printer</span>
      <select value={rig.printerId} disabled={rig.printing} onChange={(e) => { const p = RESIN_BY_ID[e.target.value]; rig.setPrinter(p.id); setS({ ...s, layerHeight: p.layerHeights.includes(s.layerHeight) ? s.layerHeight : p.layerHeights.includes(0.05) ? 0.05 : p.layerHeights[0] }); }} data-testid="resin-printer">
        {RESIN_PRINTERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <p className="pcb-muted" data-testid="resin-printer-info">{TECH[printer.tech]}. Build volume {printer.volume.join(" × ")} mm.
      {printer.pixel ? ` Pixel ${printer.pixel.map((v) => Math.round(v * 1000)).join(" × ")} µm (${printer.resolution?.join(" × ")}).` : ""}
      {printer.spot ? ` Laser spot ${Math.round(printer.spot * 1000)} µm.` : ""}{printer.assumed ? ` ${printer.assumed}` : ""}</p>

    <details open={!plan}><summary>Part, orientation and supports</summary>
      <label className="pcb-field"><span>Part</span><select value={part?.id ?? ""} disabled={rig.printing} onChange={(e) => setPartId(e.target.value)} data-testid="resin-part">{parts.map((p) => <option key={p.id} value={p.id}>{p.name} (rev {p.revision})</option>)}</select></label>
      <div className="ws-row">
        <label className="pcb-field"><span>Layer height</span><select value={s.layerHeight} onChange={(e) => change({ ...s, layerHeight: Number(e.target.value) })} data-testid="resin-layer-height">{printer.layerHeights.map((h) => <option key={h} value={h}>{Math.round(h * 1000)} µm</option>)}</select></label>
        <Num label="Tilt (°)" value={s.tilt} min={0} max={60} step={5} onChange={(v) => change({ ...s, tilt: v })} testid="resin-tilt" />
      </div>
      <label className="pcb-check"><input type="checkbox" checked={s.supports} onChange={(e) => change({ ...s, supports: e.target.checked })} data-testid="resin-supports" /> Supports and raft</label>
      {s.supports ? <>
        <div className="ws-row">
          <Num label="Lift above raft (mm)" value={s.liftHeight} min={1} max={20} step={0.5} onChange={(v) => change({ ...s, liftHeight: v })} />
          <Num label="Support spacing (mm)" value={s.spacing} min={1} max={10} step={0.5} onChange={(v) => change({ ...s, spacing: v })} testid="resin-spacing" />
        </div>
        <div className="ws-row">
          <Num label="Tip Ø (mm)" value={s.tipDiameter} min={0.2} max={1.5} step={0.1} onChange={(v) => change({ ...s, tipDiameter: v })} />
          <Num label="Self-supporting to (° from vertical)" value={s.selfSupportDeg} min={20} max={70} step={5} onChange={(v) => change({ ...s, selfSupportDeg: v })} />
        </div>
      </> : null}
      <label className="pcb-check"><input type="checkbox" checked={s.wall > 0} onChange={(e) => change({ ...s, wall: e.target.checked ? 2 : 0 })} data-testid="resin-hollow" /> Hollow inside (saves resin, pulls less at each peel)</label>
      {s.wall > 0 ? <>
        <div className="ws-row">
          <Num label="Wall (mm)" value={s.wall} min={0.8} max={10} step={0.2} onChange={(v) => change({ ...s, wall: v })} testid="resin-wall" />
          <Num label="Drain hole Ø (mm)" value={s.drainDiameter} min={1.5} max={10} step={0.5} onChange={(v) => change({ ...s, drainDiameter: v })} testid="resin-drain-d" />
        </div>
        <label className="pcb-field"><span>Drain holes</span><select value={s.drains} onChange={(e) => change({ ...s, drains: Number(e.target.value) })} data-testid="resin-drains">
          <option value={2}>Two: a vent and a drain (best)</option><option value={1}>One: the vent only</option><option value={0}>None: sealed</option></select></label>
        <p className="pcb-muted">The holes go sideways through the nearest wall: a vent near the plate, so the hollow does not stick to the film like a suction cup, and a drain at the other end, its lowest point while it hangs, so the liquid resin runs out.</p>
      </> : null}
      <p className="pcb-muted">Resin parts hang upside down from the plate and are peeled off the vat&apos;s film after every layer. Tilting (15–45°) makes each layer smaller, so the peel pulls less; supports hold every overhang and every piece that would otherwise start in mid-air. Holes come out at the drawn size (no FDM hole compensation).</p>
      <button type="button" onClick={() => void doSlice()} disabled={busy || rig.printing || !part} data-testid="resin-slice">{busy ? "Slicing…" : "Slice for resin"}</button>
      {error ? <p className="pcb-bad">{error}</p> : null}
    </details>

    {plan ? <div data-testid="resin-result" data-layers={plan.layers.length} data-seconds={plan.seconds.toFixed(2)} data-supports={plan.supports.length} data-part-ml={plan.partMl.toFixed(4)} data-trapped-ml={plan.trappedMl.toFixed(4)} data-drains={plan.drains.length}>
      {stale && !rig.printing ? <p className="pcb-warn" data-testid="resin-stale">The part or settings changed since this was sliced. Slice again before printing.</p> : null}
      <p><b>{plan.layers.length}</b> layers of {Math.round(plan.settings.layerHeight * 1000)} µm · {plan.height.toFixed(2)} mm tall · <b>{fmt(plan.seconds)}</b> (estimate) · {plan.partMl.toFixed(2)} ml part + {plan.supportMl.toFixed(2)} ml supports and raft{plan.supports.length ? ` · ${plan.supports.length} supports` : ""}</p>
      {plan.cavities ? <p data-testid="resin-hollow-result">Hollowed: {plan.partMl.toFixed(2)} ml instead of {plan.solidMl.toFixed(2)} ml ({Math.round((1 - plan.partMl / plan.solidMl) * 100)} % less resin in the part){plan.drains.length ? `, with ${plan.drains.map((d) => `a ${2 * d.r} mm ${d.kind} at ${d.z.toFixed(1)} mm from the plate`).join(" and ")}` : ", no drain holes"}.</p> : null}
      {plan.issues.length ? <ul className="ws-issues" data-testid="resin-issues">{plan.issues.map((i, k) => <li key={k} className={i.severity === "error" ? "pcb-bad" : i.severity === "warning" ? "pcb-warn" : "pcb-muted"} data-severity={i.severity}>{i.message}</li>)}</ul> : <p className="pcb-ok">✓ No problems found.</p>}
      <p className="pcb-muted">Time = for every layer: exposure{printer.tech === "sla" ? " (the laser's path length ÷ its scan speed)" : ` (${printer.timing.bottomExposure} s for the first ${printer.timing.bottomLayers}, then ${printer.timing.exposure} s; the whole layer at once, so it does not depend on how much is on the plate)`} + lift {printer.timing.liftMm} mm + lower + rest {printer.timing.restS} s. Resin printers take their own file (.ctb, .form, …) made by the maker&apos;s slicer; this lab shows what that file asks the machine to do.</p>

      <h4>Layers</h4>
      <input type="range" min={0} max={plan.layers.length - 1} value={shown} disabled={rig.printing} onChange={(e) => rig.setView(Number(e.target.value))} aria-label="Layer" data-testid="resin-layer-slider" />
      {layer ? <p data-testid="resin-layer-info" data-area={layer.area.toFixed(3)} data-lit={mask?.lit ?? ""} data-vector-mm={layer.vectorMm?.toFixed(1) ?? ""}>
        Layer {shown + 1} of {plan.layers.length} · plate at {layer.z.toFixed(3)} mm · {layer.area.toFixed(1)} mm² cured ·{" "}
        {mask ? `${mask.lit.toLocaleString("en-GB")} pixels lit for ${layer.exposure} s` : `laser path ${layer.vectorMm?.toFixed(0)} mm, ${(layer.seconds - (printer.timing.liftMm / printer.timing.liftMmPerMin) * 60 - (printer.timing.liftMm / printer.timing.retractMmPerMin) * 60 - printer.timing.restS).toFixed(1)} s`}
      </p> : null}

      <h4>Print</h4>
      <div className="pcb-row ws-machine-row">
        {state === "printing" ? <button type="button" onClick={() => rig.pause()} data-testid="resin-pause">Pause</button>
          : state === "paused" ? <button type="button" onClick={() => rig.resume()} data-testid="resin-resume">Resume</button>
          : <button type="button" onClick={() => rig.start()} disabled={stale || plan.issues.some((i) => i.severity === "error") || !plan.layers.length} data-testid="resin-start">▶ Start print</button>}
        {rig.printing ? <button type="button" onClick={() => rig.cancel()} data-testid="resin-cancel">Cancel</button> : null}
        <label className="pcb-field"><span>Playback</span><select value={rig.speed} onChange={(e) => rig.setSpeed(Number(e.target.value))} data-testid="resin-speed">{SPEEDS.map((v) => <option key={v} value={v}>{v === 1 ? "Real time" : `${v}× faster`}</option>)}</select></label>
      </div>
      {plan.issues.some((i) => i.severity === "error") ? <p className="pcb-bad">Fix the errors above before printing.</p> : null}

      <details key={state === "done" ? "after" : "before"} open={state === "done"}><summary>After the print: wash and cure</summary>
        <ol className="ws-guide" data-testid="resin-finish">{finishSteps(plan).map((f) => <li key={f.title}><b>{f.title}.</b> {f.detail}</li>)}</ol>
        <p className="pcb-muted">Times are typical for standard resin. Follow your resin&apos;s own data sheet where it differs.</p>
      </details>
    </div> : null}
  </div>;
}

/** Outer outlines' x-extents per layer, for the side view of the hanging build. */
function spans(plan: ResinPlan) {
  return plan.layers.map((l) => l.polys.map((p) => { let a = 0, lo = Infinity, hi = -Infinity; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; lo = Math.min(lo, x1); hi = Math.max(hi, x1); } return a > 0 ? [lo, hi] as [number, number] : null; }).filter((v): v is [number, number] => !!v));
}
const lineLen = (l: Pt[]) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);

/** The stage: the layer as the screen or laser cures it (left) and the machine from the side (right). */
export function ResinStage({ rig }: { rig: ResinRig }) {
  const ver = useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<[number, number]>([800, 500]);
  const plan = rig.plan;
  const sideSpans = useMemo(() => (plan ? spans(plan) : []), [plan]);
  // SLA: the laser's own path for the shown layer (outlines, then hatch turned 90° each layer).
  const shown = plan ? Math.min(shownLayer(rig), plan.layers.length - 1) : 0;
  const vectors = useMemo(() => {
    if (!plan || plan.printer.tech !== "sla" || !plan.layers[shown]) return null;
    const polys = plan.layers[shown].polys;
    const lines = [...polys.map((p) => [...p, p[0]]), ...hatch(polys, plan.printer.spot ?? 0.085, shown % 2 ? 90 : 0)];
    return { lines, total: lines.reduce((s, l) => s + lineLen(l), 0) };
  }, [plan, shown]);

  useEffect(() => {
    const el = canvas.current?.parentElement; if (!el) return;
    const ro = new ResizeObserver(() => setSize([Math.max(300, el.clientWidth), Math.max(240, el.clientHeight)]));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size[0] * dpr; c.height = size[1] * dpr;
    const g = c.getContext("2d"); if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [W, H] = size;
    g.fillStyle = "#14202c"; g.fillRect(0, 0, W, H);
    const pr = RESIN_BY_ID[rig.printerId];
    g.fillStyle = "#cfd8e3"; g.font = "12px system-ui, sans-serif";
    const m = rig.machine, state = m?.state ?? "idle";
    const exposing = state === "printing" && m?.phase === "expose";

    // Left: the plate seen from below, with the layer's mask or laser path.
    const lw = W * 0.5, [vx, vy] = pr.volume;
    const sc = Math.min((lw - 30) / vx, (H - 60) / vy), ox = 15, oy = 30;
    g.fillText(pr.tech === "sla" ? "Laser view (from below)" : `${pr.tech === "dlp" ? "Projector" : "LCD screen"} mask (from below)`, ox, 18);
    g.fillStyle = "#0b1118"; g.fillRect(ox, oy, vx * sc, vy * sc);
    g.strokeStyle = "#3d4f63"; g.strokeRect(ox, oy, vx * sc, vy * sc);
    const P = (p: Pt): [number, number] => [ox + p[0] * sc, oy + (vy - p[1]) * sc];
    if (plan && plan.layers[shown]) {
      const l = plan.layers[shown];
      if (pr.tech !== "sla") {
        g.beginPath();
        for (const poly of l.polys) poly.forEach((p, i) => { const [x, y] = P(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        g.fillStyle = exposing || !rig.printing ? "#a98bff" : "#463a6e"; g.fill("evenodd");
      } else if (vectors) {
        // Trace as far as the laser has got (all of it when not printing this layer).
        let budget = state === "printing" || state === "paused" ? (m!.phase === "expose" ? m!.frac() : 1) * vectors.total : vectors.total;
        let dot: [number, number] | null = null;
        g.strokeStyle = "#57d3ff"; g.lineWidth = Math.max(0.5, (pr.spot ?? 0.085) * sc);
        g.beginPath();
        for (const line of vectors.lines) {
          if (budget <= 0) break;
          line.forEach((p, i) => {
            if (budget <= 0) return;
            if (!i) { const [x, y] = P(p); g.moveTo(x, y); dot = [x, y]; return; }
            const q = line[i - 1], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
            const f = Math.min(1, budget / (d || 1)); budget -= d;
            const [x, y] = P([q[0] + (p[0] - q[0]) * f, q[1] + (p[1] - q[1]) * f]); g.lineTo(x, y); dot = [x, y];
          });
        }
        g.stroke();
        if (exposing && dot) { g.fillStyle = "#ffffff"; g.beginPath(); g.arc(dot[0], dot[1], 3, 0, Math.PI * 2); g.fill(); }
      }
    } else { g.fillStyle = "#8a9bb0"; g.fillText("Slice a part to see its layers.", ox + 10, oy + 20); }

    // Right: the machine from the side. Film at the bottom, resin above it, the plate and the hanging build.
    const rx = lw + 10;
    g.fillStyle = "#cfd8e3"; g.fillText("Side view", rx, 18);
    const film = H - 40, top = (plan?.height ?? 30) + pr.timing.liftMm + 10;
    // One scale for both directions, so the build keeps its true shape.
    const zs = Math.min((H - 100) / top, (W - rx - 15) / vx), xs = zs, rw = vx * xs;
    g.fillStyle = "rgba(230,170,60,0.28)"; g.fillRect(rx, film - Math.min(12, top) * zs, rw, Math.min(12, top) * zs);  // resin in the vat
    g.fillStyle = exposing ? "#a98bff" : "#2a3a4c"; g.fillRect(rx, film, rw, 4);  // the film (glows while curing)
    g.fillStyle = "#8a9bb0"; g.fillText(pr.tech === "sla" ? "laser below the film" : `${pr.tech === "dlp" ? "projector" : "UV screen"} below the film`, rx, film + 18);
    if (plan) {
      const plateZ = m && state !== "idle" ? m.plateZ() : plan.layers.at(-1)?.z ?? 0;   // before printing: the finished build, as it will hang
      const yOf = (z: number) => film - z * zs;
      const h = plan.settings.layerHeight;
      // Cured so far (all of it, faintly, before the print starts).
      const cured = state === "idle" ? plan.layers.length : m!.phase === "expose" && state !== "done" ? m!.layer : m!.layer + 1;
      g.fillStyle = state === "idle" ? "rgba(169,139,255,0.25)" : "#9d8fd0";
      for (let i = 0; i < cured; i++) {
        const y0 = yOf(plateZ - plan.layers[i].z + h);
        for (const [a, b] of sideSpans[i]) g.fillRect(rx + a * xs, y0, Math.max(1, (b - a) * xs), Math.max(1, h * zs));
      }
      if (exposing && m) { g.fillStyle = "#c9b6ff"; for (const [a, b] of sideSpans[m.layer]) g.fillRect(rx + a * xs, yOf(h), Math.max(1, (b - a) * xs), Math.max(2, h * zs)); }
      g.fillStyle = "#b8c4d2"; g.fillRect(rx, yOf(plateZ) - 8, rw, 8);  // the build plate
      g.fillStyle = "#cfd8e3";
      if (m && state !== "idle") g.fillText(`Layer ${m.layer + 1} of ${plan.layers.length}: ${PHASE_TEXT[m.phase].toLowerCase()}`, rx, 34);
    }
  }, [ver, size, plan, shown, vectors, sideSpans, rig]);

  return <div className="ws-viewport ws-printer-stage" data-testid="resin-stage">
    <canvas ref={canvas} style={{ position: "absolute", left: 0, top: 0, width: size[0], height: size[1] }} data-testid="resin-canvas" aria-label="Resin printer: the layer being cured and the machine from the side" />
  </div>;
}
