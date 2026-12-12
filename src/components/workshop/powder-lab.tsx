"use client";

// The powder printing lab in the Workshop's 3D print mode: SLS nylon, metal laser fusion or binder
// jetting. Pack copies into the machine, slice, inspect each layer of the bed, run the virtual printer
// (drop, spread powder, laser or print head), then follow what that process needs afterwards.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PartDef } from "@/lib/workshop/cad";
import { planPowderPrint } from "@/lib/workshop/kernel-client";
import { forPrinting } from "@/lib/workshop/sketch";
import type { Pt } from "@/lib/workshop/slicer";
import { bedLayer, DEFAULT_POWDER, energyDensity, pathLength, POWDER_BY_ID, POWDER_PRINTERS, powderSteps, scanLines, type PowderPlan, type PowderSettings } from "@/lib/print/powder";
import { PowderMachine, powderPhaseText } from "@/lib/print/powder-machine";
import { LayerRig } from "./layer-rig";
import { fmtSeconds, keyOf, Num, outlineSpans, PLAYBACK } from "./layer-ui";

const ABOUT = {
  sls: "A laser sinters nylon powder. The loose powder holds the parts, so there are no supports, and parts can be stacked through the whole height",
  lpbf: "A laser melts metal powder onto a steel plate. Cooling metal pulls hard, so parts need supports and cannot be stacked. The chamber is filled with inert gas",
  bj: "A print head jets glue into cold metal powder. The weak part then goes into a furnace, where it shrinks by nearly a fifth, so it is printed larger",
};
const grams = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${g.toFixed(1)} g`);
const mm = (v: number[]) => v.map((x) => x.toFixed(1)).join(" × ");

export class PowderRig extends LayerRig<PowderPlan, PowderMachine> {
  /** Settings to start from when opened from the comparison. */
  opening: Partial<PowderSettings> = {};
  constructor() { super("formlabs-fuse-1-30w", (p) => new PowderMachine(p)); }
  openWith(id: string, key: string, opening: Partial<PowderSettings>) { if (!this.printing) this.opening = opening; return this.openFor(id, key); }
}

export function PowderPanel({ rig, parts, onLog }: { rig: PowderRig; parts: PartDef[]; onLog: (kind: "info" | "warn" | "error", text: string) => void }) {
  useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const printer = POWDER_BY_ID[rig.printerId], tech = printer.tech;
  const [partId, setPartId] = useState(parts.find((p) => rig.partKey === keyOf(p))?.id ?? parts[0]?.id ?? "");
  const part = parts.find((p) => p.id === partId) ?? parts[0];
  const [s, setS] = useState<PowderSettings>(() => rig.plan?.settings ?? { ...DEFAULT_POWDER, layerHeight: printer.layerHeights[0], ...(printer.layerHeights.includes(rig.opening.layerHeight ?? 0) ? rig.opening : {}) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plan = rig.plan, m = rig.machine, state = m?.state ?? "idle";
  const stale = !!plan && (!part || rig.partKey !== keyOf(part) || (Object.keys(s) as (keyof PowderSettings)[]).some((k) => plan.settings[k] !== s[k]));
  const bad = !!plan?.issues.some((i) => i.severity === "error");
  const shown = plan ? Math.max(0, Math.min(rig.shown, plan.layers.length - 1)) : 0, layer = plan?.layers[shown];

  const doSlice = async () => {
    if (!part) return;
    setBusy(true); setError("");
    try {
      // Powder parts come out at the drawn size: no FDM hole compensation.
      const { plan: p, watertight } = await planPowderPrint(forPrinting(part, 0), rig.printerId, s);
      rig.setPlan(p, part.name, keyOf(part));
      if (!watertight) onLog("warn", `${part.name} is not a closed solid: the layers may be wrong where the surface is open.`);
      if (p.layers.length) onLog("info", `Powder: ${p.places.length} × ${part.name} sliced for ${printer.name}: ${p.layers.length} layers, ${fmtSeconds(p.seconds)} (estimate).`);
      for (const i of p.issues) onLog(i.severity === "info" ? "info" : i.severity === "warning" ? "warn" : "error", `Powder: ${i.message}`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  if (!parts.length) return <div className="pcb-props" data-testid="powder-panel"><h3>Powder printer</h3><p>Nothing to print in this project yet. Design a part (Design part) or import an STL / 3MF file in the part editor, save it, then come back here.</p></div>;
  return <div className="pcb-props ws-printer-panel" data-testid="powder-panel">
    <div className="ws-printer-status" role="status" aria-live="polite" data-testid="powder-status" data-state={state} data-layer={m && state !== "idle" ? m.layer : -1}
      data-phase={m && state !== "idle" ? m.phase : ""} data-elapsed={m ? m.elapsed.toFixed(2) : "0"} data-depth={m ? m.bedDepth().toFixed(3) : "0"}>
      <b>{state === "printing" ? "Printing" : state === "paused" ? "Paused" : state === "done" ? "Finished" : state === "cancelled" ? "Cancelled" : plan && !bad ? "Ready" : "Not ready"}</b>
      {m && plan && state !== "idle" ? <span>Layer {m.layer + 1} of {plan.layers.length} · {powderPhaseText(tech, m.phase)} · bed {m.bedDepth().toFixed(2)} mm down · {fmtSeconds(m.elapsed)} of {fmtSeconds(plan.seconds)}</span> : null}
    </div>

    <label className="pcb-field"><span>Powder printer</span>
      <select value={rig.printerId} disabled={rig.printing} onChange={(e) => { const p = POWDER_BY_ID[e.target.value]; rig.setPrinter(p.id); setS({ ...s, layerHeight: p.layerHeights.includes(s.layerHeight) ? s.layerHeight : p.layerHeights[Math.min(1, p.layerHeights.length - 1)] }); }} data-testid="powder-printer">
        {POWDER_PRINTERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <p className="pcb-muted" data-testid="powder-printer-info">{ABOUT[tech]}. Build volume {printer.volume.join(" × ")} mm, {printer.material}.{printer.laser ? ` ${printer.laser.watts} W laser, ${Math.round(printer.laser.spot * 1000)} µm spot.` : ` ${printer.dpi} dpi print head.`} {printer.assumed}</p>

    <details open={!plan || bad}><summary>Part, packing and settings</summary>
      <label className="pcb-field"><span>Part</span><select value={part?.id ?? ""} disabled={rig.printing} onChange={(e) => setPartId(e.target.value)} data-testid="powder-part">{parts.map((p) => <option key={p.id} value={p.id}>{p.name} (rev {p.revision})</option>)}</select></label>
      <div className="ws-row">
        <Num label="Copies" value={s.copies} min={1} max={500} step={1} onChange={(v) => setS({ ...s, copies: Math.round(v) })} testid="powder-copies" />
        <Num label="Gap between parts (mm)" value={s.gap} min={1} max={30} step={1} onChange={(v) => setS({ ...s, gap: v })} />
      </div>
      <div className="ws-row">
        <label className="pcb-field"><span>Layer height</span><select value={s.layerHeight} onChange={(e) => setS({ ...s, layerHeight: Number(e.target.value) })} data-testid="powder-layer-height">{printer.layerHeights.map((h) => <option key={h} value={h}>{Math.round(h * 1000)} µm</option>)}</select></label>
        <Num label="Tilt (°)" value={s.tilt} min={0} max={90} step={5} onChange={(v) => setS({ ...s, tilt: v })} testid="powder-tilt" />
      </div>
      {tech === "lpbf" ? <>
        <label className="pcb-check"><input type="checkbox" checked={s.supports} onChange={(e) => setS({ ...s, supports: e.target.checked })} data-testid="powder-supports" /> Supports between the plate and the part, and under overhangs</label>
        {s.supports ? <div className="ws-row">
          <Num label="Height above plate (mm)" value={s.lift} min={2} max={10} step={0.5} onChange={(v) => setS({ ...s, lift: v })} />
          <Num label="Support spacing (mm)" value={s.spacing} min={1} max={5} step={0.5} onChange={(v) => setS({ ...s, spacing: v })} />
        </div> : null}
        <p className="pcb-muted">Laser energy at this layer height: {energyDensity(printer, s.layerHeight).toFixed(0)} J/mm³ (power ÷ speed × line spacing × layer). Around 40–110 is usual for 316L: less leaves gaps, more boils the metal.</p>
      </> : null}
      {tech === "bj" ? <>
        <div className="ws-row">
          {(["shrinkX", "shrinkY", "shrinkZ"] as const).map((k) => <Num key={k} label={`Shrinks in ${k.slice(-1)} (%)`} value={Math.round(s[k] * 1000) / 10} min={0} max={30} step={0.1} onChange={(v) => setS({ ...s, [k]: v / 100 })} testid={`powder-${k}`} />)}
        </div>
        <p className="pcb-muted">The furnace closes the gaps between the grains. The part is printed larger by exactly this much, so it ends at the drawn size.</p>
      </> : null}
      <button type="button" onClick={() => void doSlice()} disabled={busy || rig.printing || !part} data-testid="powder-slice">{busy ? "Slicing…" : "Pack and slice"}</button>
      {error ? <p className="pcb-bad">{error}</p> : null}
    </details>

    {plan ? <div data-testid="powder-result" data-layers={plan.layers.length} data-seconds={plan.seconds.toFixed(2)} data-supports={plan.supports.length} data-capacity={plan.capacity} data-part-g={plan.partG.toFixed(3)} data-printed={mm(plan.printed)}>
      {stale && !rig.printing ? <p className="pcb-warn" data-testid="powder-stale">The part or settings changed since this was sliced. Slice again before printing.</p> : null}
      {plan.layers.length ? <>
        <p><b>{plan.layers.length}</b> layers of {Math.round(plan.settings.layerHeight * 1000)} µm · {plan.height.toFixed(1)} mm of powder · <b>{fmtSeconds(plan.seconds)}</b> printing (estimate) · {plan.places.length} of at most {plan.capacity} parts · {(plan.packing * 100).toFixed(1)} % of the bed is part</p>
        <p>{grams(plan.partG)} of parts{plan.supportG ? ` + ${grams(plan.supportG)} supports` : ""} from {grams(plan.bedG)} of powder in the bed.{tech === "sls" ? ` The next build needs about ${grams(plan.freshG)} of new powder.` : ""}{tech === "bj" ? ` Printed ${mm(plan.printed)} mm, ${mm(plan.finished)} mm after the furnace.` : ""}</p>
      </> : null}
      {plan.issues.length ? <ul className="ws-issues" data-testid="powder-issues">{plan.issues.map((i, k) => <li key={k} className={i.severity === "error" ? "pcb-bad" : i.severity === "warning" ? "pcb-warn" : "pcb-muted"} data-severity={i.severity}>{i.message}</li>)}</ul> : <p className="pcb-ok">✓ No problems found.</p>}
      {layer ? <>
        <p className="pcb-muted">Time per layer = {printer.laser ? `the laser's path ÷ ${(printer.laser.speed / 1000).toFixed(1)} m/s + ${printer.recoatS} s to drop the bed and spread powder. Moves between lines are not counted` : "the head crossing the whole bed, so it does not depend on how many parts there are"}.{tech === "sls" ? " Warming up and the slow cooling come on top: usually many hours." : tech === "bj" ? " Hardening and the furnace come on top: usually days." : " Heat treatment and cutting off the plate come on top."}</p>
        <h4>Layers</h4>
        <input type="range" min={0} max={plan.layers.length - 1} value={shown} disabled={rig.printing} onChange={(e) => rig.setView(Number(e.target.value))} aria-label="Layer" data-testid="powder-layer-slider" />
        <p data-testid="powder-layer-info" data-area={layer.area.toFixed(3)} data-vector-mm={layer.vectorMm.toFixed(1)}>Layer {shown + 1} of {plan.layers.length} · {layer.area > 0 ? `${layer.area.toFixed(1)} mm² joined${printer.laser ? ` · laser path ${(layer.vectorMm / 1000).toFixed(1)} m` : ""}` : "only powder"} · {layer.seconds.toFixed(1)} s</p>

        <h4>Print</h4>
        <div className="pcb-row ws-machine-row">
          {state === "printing" ? <button type="button" onClick={() => rig.pause()} data-testid="powder-pause">Pause</button>
            : state === "paused" ? <button type="button" onClick={() => rig.resume()} data-testid="powder-resume">Resume</button>
            : <button type="button" onClick={() => rig.start()} disabled={stale || bad} data-testid="powder-start">▶ Start print</button>}
          {rig.printing ? <button type="button" onClick={() => rig.cancel()} data-testid="powder-cancel">Cancel</button> : null}
          <label className="pcb-field"><span>Playback</span><select value={rig.speed} onChange={(e) => rig.setSpeed(Number(e.target.value))} data-testid="powder-speed">{PLAYBACK.map((v) => <option key={v} value={v}>{v === 1 ? "Real time" : `${v}× faster`}</option>)}</select></label>
        </div>
        <details key={state === "done" ? "after" : "before"} open={state === "done"}><summary>After the print: {tech === "sls" ? "cool, dig out, blast" : tech === "lpbf" ? "stress relief, cut off, finish" : "harden, dig out, sinter"}</summary>
          <ol className="ws-guide" data-testid="powder-finish">{powderSteps(plan).map((f) => <li key={f.title}><b>{f.title}.</b> {f.detail}</li>)}</ol>
          <p className="pcb-muted">Times and temperatures are typical. Follow the powder maker&apos;s data sheet where it differs.</p>
        </details>
      </> : null}
    </div> : null}
  </div>;
}

/** The stage: the bed from above (left) and a cut through the machine from the side (right). */
export function PowderStage({ rig }: { rig: PowderRig }) {
  const ver = useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<[number, number]>([800, 500]);
  const plan = rig.plan, shown = plan ? Math.max(0, Math.min(rig.shown, plan.layers.length - 1)) : 0;
  const spans = useMemo(() => plan?.sections.map(outlineSpans) ?? [], [plan]);
  // Parts behind one another look the same from the side: draw each position once.
  const sideways = useMemo(() => [...new Map((plan?.places ?? []).map((p) => [`${p.x.toFixed(3)}:${p.first}`, p])).values()], [plan]);
  const polys = useMemo(() => (plan?.layers.length ? bedLayer(plan, shown) : []), [plan, shown]);
  const before = useMemo(() => (plan?.layers.length && shown > 0 ? bedLayer(plan, shown - 1) : []), [plan, shown]);
  const lines = useMemo(() => {
    if (!plan?.printer.laser) return null;
    const ls = plan.places.flatMap((c) => scanLines(plan.printer, plan.sections[shown - c.first] ?? [], shown).map((l) => l.map(([x, y]): Pt => [x + c.x, y + c.y])));
    return { ls, total: pathLength(ls) };
  }, [plan, shown]);

  useEffect(() => {
    const el = canvas.current?.parentElement; if (!el) return;
    const ro = new ResizeObserver(() => setSize([Math.max(300, el.clientWidth), Math.max(240, el.clientHeight)]));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current, g = c?.getContext("2d"); if (!c || !g) return;
    const dpr = window.devicePixelRatio || 1, [W, H] = size;
    c.width = W * dpr; c.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pr = POWDER_BY_ID[rig.printerId], [vx, vy] = pr.volume, m = rig.machine, active = rig.printing;
    const nylon = pr.tech === "sls", powder = nylon ? "#e6e3da" : "#8d9196", joined = nylon ? "#6d7480" : pr.tech === "lpbf" ? "#3f4650" : "#5a4a3a", hot = pr.tech === "bj" ? "#3b6fd4" : "#ff7a2a";
    g.fillStyle = "#14202c"; g.fillRect(0, 0, W, H);
    g.font = "12px system-ui, sans-serif"; g.fillStyle = "#cfd8e3"; g.lineWidth = 1;

    // Left: the powder bed from above.
    const lw = W * 0.5, sc = Math.min((lw - 30) / vx, (H - 60) / vy), ox = 15, oy = 30;
    g.fillText("Powder bed (from above)", ox, 18);
    g.fillStyle = powder; g.fillRect(ox, oy, vx * sc, vy * sc);
    const P = ([x, y]: Pt): [number, number] => [ox + x * sc, oy + (vy - y) * sc];
    const fill = (ps: Pt[][], colour: string) => { g.beginPath(); for (const p of ps) { p.forEach((q, i) => { const [x, y] = P(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); } g.fillStyle = colour; g.fill("evenodd"); };
    const phase = active ? m!.phase : "join", f = active ? m!.frac() : 1;
    if (phase === "join") {
      if (!active) fill(polys, joined);
      else if (lines) {
        let left = f * lines.total, dot: [number, number] | null = null;
        g.strokeStyle = hot; g.lineWidth = Math.max(0.6, pr.laser!.spot * sc); g.beginPath();
        for (const l of lines.ls) {
          if (left <= 0) break;
          const [sx, sy] = P(l[0]); g.moveTo(sx, sy);
          for (let i = 1; i < l.length && left > 0; i++) {
            const [a, b] = [l[i - 1], l[i]], d = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.min(1, left / (d || 1)); left -= d;
            dot = P([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); g.lineTo(dot[0], dot[1]);
          }
        }
        g.stroke();
        if (dot) { g.fillStyle = "#fff"; g.beginPath(); g.arc(dot[0], dot[1], 3, 0, Math.PI * 2); g.fill(); }
      } else {
        // Binder jetting: the print head crosses the bed and leaves the wetted section behind it.
        g.save(); g.beginPath(); g.rect(ox, oy, vx * sc * f, vy * sc); g.clip(); fill(polys, hot); g.restore();
        g.fillStyle = "#222b35"; g.fillRect(ox + vx * sc * f - 5, oy - 4, 10, vy * sc + 8);
      }
    } else {
      // The last layer disappears under fresh powder as the blade passes.
      fill(before, joined);
      if (phase === "spread") { g.fillStyle = powder; g.fillRect(ox, oy, vx * sc * f, vy * sc); g.fillStyle = "#222b35"; g.fillRect(ox + vx * sc * f - 3, oy - 4, 6, vy * sc + 8); }
    }
    g.lineWidth = 1; g.strokeStyle = "#3d4f63"; g.strokeRect(ox, oy, vx * sc, vy * sc);
    if (!plan?.layers.length) { g.fillStyle = "#39424c"; g.fillText("Pack and slice a part to see its layers.", ox + 10, oy + 20); }

    // Right: a cut through the machine. The powder's surface stays at the same height; the bed sinks.
    const rx = lw + 10, top = 70, h = plan?.settings.layerHeight ?? 0.1, deep = Math.max(20, plan?.height ?? 0);
    const zs = Math.min((W - rx - 15) / vx, (H - top - 50) / deep), rw = vx * zs;
    g.fillStyle = "#cfd8e3"; g.fillText("Cut through the machine", rx, 18);
    const printed = !!m && m.state !== "idle", depth = printed ? m.bedDepth() : plan?.height ?? 0;
    const count = !plan ? 0 : printed ? m.layer + (m.phase === "join" ? 1 : 0) : plan.layers.length;
    g.fillStyle = powder; g.globalAlpha = 0.35; g.fillRect(rx, top, rw, depth * zs); g.globalAlpha = 1;
    if (plan) {
      const every = Math.max(1, Math.floor(0.7 / (h * zs)));
      g.fillStyle = printed ? joined : "#9d8fd0";
      for (const p of sideways) for (let j = 0; j < plan.sections.length && p.first + j < count; j += every) {
        const y = top + (depth - (p.first + Math.min(j + every, plan.sections.length)) * h) * zs;
        for (const [a, b] of spans[j]) g.fillRect(rx + (p.x + a) * zs, y, Math.max(1, (b - a) * zs), Math.max(1, every * h * zs + 0.5));
      }
    }
    g.fillStyle = "#b8c4d2"; g.fillRect(rx, top + depth * zs, rw, 7);                 // the bed (metal: the steel plate on it)
    g.strokeStyle = "#3d4f63"; g.strokeRect(rx, top, rw, deep * zs + 7);
    if (active && m!.phase === "spread") { g.fillStyle = "#e0b04a"; g.fillRect(rx + rw * f - 4, top - 14, 8, 14); }
    if (active && m!.phase === "join" && plan!.layers[m!.layer].area > 0) {
      g.strokeStyle = hot; g.fillStyle = hot;
      if (pr.laser) { const x = rx + rw * (0.5 + 0.2 * Math.sin(f * 40)); g.beginPath(); g.moveTo(rx + rw / 2, 40); g.lineTo(x, top); g.stroke(); } else g.fillRect(rx + rw * f - 8, top - 16, 16, 12);
    }
    g.fillStyle = "#cfd8e3";
    if (printed && plan) g.fillText(`Layer ${m.layer + 1} of ${plan.layers.length}: ${powderPhaseText(pr.tech, m.phase).toLowerCase()}`, rx, 34);
    else if (plan?.layers.length) g.fillText("The finished build, buried in powder", rx, 34);
  }, [ver, size, plan, polys, before, lines, spans, sideways, rig]);

  return <div className="ws-viewport ws-printer-stage" data-testid="powder-stage">
    <canvas ref={canvas} style={{ position: "absolute", left: 0, top: 0, width: size[0], height: size[1] }} data-testid="powder-canvas" aria-label="Powder printer: the bed from above and the machine from the side" />
  </div>;
}
