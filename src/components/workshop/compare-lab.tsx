"use client";

// The comparison of printing technologies: one part, sliced for five processes by their own engines, side by
// side in a table, with a suggestion and one click to open the process chosen.

import { useState, useSyncExternalStore } from "react";
import type { PartDef } from "@/lib/workshop/cad";
import { estimatePrint } from "@/lib/workshop/kernel-client";
import type { PrinterProfile } from "@/lib/workshop/slicer";
import { forPrinting } from "@/lib/workshop/sketch";
import { readHoleComp } from "./hole-comp";
import { costOf, DEFAULT_PRICES, INFO, NEEDS, PROCESSES, suggest, type Estimate, type Need, type Prices, type Process } from "@/lib/print/compare";
import { fmtSeconds, keyOf, Num } from "./layer-ui";

type Cell = Estimate | "waiting" | "slicing" | { failed: string };
const isEstimate = (c: Cell | undefined): c is Estimate => typeof c === "object" && "process" in c;

/** The comparison's choices and results, kept while the other printing tabs are open. */
export class CompareRig {
  partId = ""; copies = 1; need: Need = "cheap"; prices: Prices = { ...DEFAULT_PRICES };
  cells: Partial<Record<Process, Cell>> = {};
  partName = ""; partKey = ""; printers = ""; made = 0; busy = false;
  private listeners = new Set<() => void>();
  private version = 0;
  private run = 0;
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  getSnapshot = () => this.version;
  set(change: Partial<Pick<CompareRig, "partId" | "copies" | "need" | "prices">>) { Object.assign(this, change); this.emit(); }
  get done() { return PROCESSES.map((p) => this.cells[p]).filter(isEstimate); }
  private emit() { this.version++; for (const f of this.listeners) f(); }
  async compare(part: PartDef, printer: PrinterProfile, resinPrinterId: string) {
    const run = ++this.run, copies = this.copies;
    this.partName = part.name; this.partKey = keyOf(part); this.printers = `${printer.id}|${resinPrinterId}`; this.made = copies; this.busy = true;
    this.cells = Object.fromEntries(PROCESSES.map((p) => [p, "waiting"])); this.emit();
    for (const p of PROCESSES) {
      this.cells = { ...this.cells, [p]: "slicing" }; this.emit();
      let cell: Cell;
      // Only filament holes are widened for printing; the other processes print the drawn size.
      try { cell = await estimatePrint(forPrinting(part, p === "fdm" ? readHoleComp() : 0), p, { copies, printer, resinPrinterId }); }
      catch (e) { cell = { failed: e instanceof Error ? e.message : String(e) }; }
      if (run !== this.run) return;
      this.cells = { ...this.cells, [p]: cell }; this.emit();
    }
    this.busy = false; this.emit();
  }
  dispose() { this.run++; this.listeners.clear(); }
}

const weight = (g: number) => (g < 1000 ? `${g.toFixed(1)} g` : `${(g / 1000).toFixed(2)} kg`);
const used = (e: Estimate) => (INFO[e.process].unit === "litre" ? `${(e.used * 1000).toFixed(1)} ml` : weight(e.used * 1000));
const size = (mm: number) => (mm < 0.1 ? `${Math.round(mm * 1000)} µm` : `${mm.toFixed(2)} mm`);

export function ComparePanel({ rig, parts, printer, resinPrinterId, onOpen }: { rig: CompareRig; parts: PartDef[]; printer: PrinterProfile; resinPrinterId: string; onOpen: (e: Estimate, part: PartDef) => void }) {
  useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const part = parts.find((p) => p.id === rig.partId) ?? parts[0];
  const old = isStale(rig, parts, printer, resinPrinterId);
  if (!parts.length) return <div className="pcb-props" data-testid="compare-panel"><h3>Compare printers</h3><p>Nothing to print in this project yet. Design a part (Design part) or import an STL / 3MF file in the part editor, save it, then come back here.</p></div>;
  const ready = !rig.busy && rig.done.length > 0, s = ready ? suggest(rig.done, rig.need, rig.made, rig.prices) : null;
  const pick = s?.process ? rig.done.find((e) => e.process === s.process) : undefined;
  return <div className="pcb-props ws-printer-panel" data-testid="compare-panel">
    <h3>Compare printers</h3>
    <p className="pcb-muted">Slices your part for filament, resin, nylon and two metal processes, and puts the results side by side.</p>
    <label className="pcb-field"><span>Part</span><select value={part.id} onChange={(e) => rig.set({ partId: e.target.value })} data-testid="compare-part">{parts.map((p) => <option key={p.id} value={p.id}>{p.name} (rev {p.revision})</option>)}</select></label>
    <Num label="How many do you need?" value={rig.copies} min={1} max={100} step={1} onChange={(v) => rig.set({ copies: Math.round(v) })} testid="compare-copies" />
    <button type="button" onClick={() => void rig.compare(part, printer, resinPrinterId)} disabled={rig.busy} data-testid="compare-run">{rig.busy ? "Slicing five ways…" : "Compare"}</button>
    <label className="pcb-field"><span>What matters most?</span><select value={rig.need} onChange={(e) => rig.set({ need: e.target.value as Need })} data-testid="compare-need">{NEEDS.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>
    {old && ready ? <p className="pcb-warn" data-testid="compare-stale">The part, the number or a printer changed since this comparison. Press Compare again.</p> : null}
    {s && !old ? <div className="ws-printer-status" data-testid="compare-suggestion" data-process={s.process ?? ""}>
      <b>{s.process ? `Suggested: ${INFO[s.process].title}` : "No process fits"}</b><span>{s.why}</span>
      {s.skipped.map((t) => <span key={t}>Left out. {t}</span>)}
    </div> : null}
    {pick && !old ? <button type="button" onClick={() => onOpen(pick, part)} data-testid="compare-open-suggested">Open {INFO[pick.process].title}</button> : null}
    <details><summary>Material prices (change them to yours)</summary>
      {PROCESSES.map((p) => <Num key={p} label={`${INFO[p].title}: ${INFO[p].material}, $ per ${INFO[p].unit}`} value={rig.prices[p]} min={0} max={5000} step={1} onChange={(v) => rig.set({ prices: { ...rig.prices, [p]: v } })} testid={`compare-price-${p}`} />)}
      <p className="pcb-muted">Starting prices are typical, not quotes. {INFO.lpbf.priceNote}</p>
    </details>
    <p className="pcb-muted">Filament and resin use the printers chosen in their own tabs: {printer.name}, and the resin printer in the Resin tab.</p>
  </div>;
}

function isStale(rig: CompareRig, parts: PartDef[], printer: PrinterProfile, resinPrinterId: string) {
  const part = parts.find((p) => p.id === rig.partId) ?? parts[0];
  return !part || rig.partKey !== keyOf(part) || rig.made !== rig.copies || rig.printers !== `${printer.id}|${resinPrinterId}`;
}

export function CompareStage({ rig, parts, printer, resinPrinterId, onOpen }: { rig: CompareRig; parts: PartDef[]; printer: PrinterProfile; resinPrinterId: string; onOpen: (e: Estimate, part: PartDef) => void }) {
  useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const [all, setAll] = useState(false);
  if (!rig.partKey) return <div className="ws-viewport ws-compare" data-testid="compare-stage"><p>Choose a part on the right and press Compare. Each column fills in as soon as your part has been sliced for that process.</p></div>;
  const old = isStale(rig, parts, printer, resinPrinterId), part = parts.find((p) => p.id === rig.partId) ?? parts[0];
  const picked = !rig.busy && !old && rig.done.length ? suggest(rig.done, rig.need, rig.made, rig.prices).process : null;
  const n = rig.made, row = (title: string, cell: (e: Estimate) => React.ReactNode, key: string) => <tr key={key} data-row={key}>
    <th scope="row">{title}</th>
    {PROCESSES.map((p) => { const c = rig.cells[p]; return <td key={p} className={p === picked ? "picked" : ""} data-process={p}>{isEstimate(c) ? cell(c) : key === "fits" ? (typeof c === "object" ? <span className="pcb-bad">Could not be sliced: {c.failed}</span> : c === "slicing" ? "Slicing…" : "Waiting") : ""}</td>; })}
  </tr>;
  const printed = (e: Estimate, v: React.ReactNode) => (e.seconds > 0 ? v : "–");
  return <div className="ws-viewport ws-compare" data-testid="compare-stage" data-busy={rig.busy}>
    <h3>{n} × {rig.partName}</h3>
    <div className="ws-compare-scroll"><table>
      <thead><tr><td />{PROCESSES.map((p) => { const c = rig.cells[p]; return <th key={p} scope="col" className={p === picked ? "picked" : ""} data-process={p}>{INFO[p].title}{p === picked ? <small>Suggested</small> : null}<small>{isEstimate(c) ? c.machine : ""}</small></th>; })}</tr></thead>
      <tbody>
        {row("Can it print this part?", (e) => {
          const errors = e.issues.filter((i) => i.severity === "error"), warnings = e.issues.filter((i) => i.severity === "warning");
          return <span data-ok={e.ok}>{e.ok ? <b className="pcb-ok">{warnings.length ? "Yes, with care" : "Yes"}</b> : <b className="pcb-bad">No</b>}
            {[...errors, ...(all ? warnings : [])].map((i) => <small key={i.message}>{i.message}</small>)}
            {!all && warnings.length ? <small>{warnings.length} warning{warnings.length > 1 ? "s" : ""}</small> : null}</span>;
        }, "fits")}
        {row("Printing time", (e) => printed(e, <span data-seconds={e.seconds.toFixed(2)}>{fmtSeconds(e.seconds)}<small>{e.process === "fdm" ? (e.builds > 1 ? `${e.builds} prints, one after another` : "") : e.builds > 1 ? `${e.builds} builds of up to ${e.perBuild}` : e.ok ? `One build (room for ${e.perBuild})` : ""}</small></span>), "time")}
        {row("Work after printing", (e) => INFO[e.process].after, "after")}
        {row("Weight of one part", (e) => printed(e, `${weight(e.partG)}`), "weight")}
        {row("Material paid for", (e) => printed(e, <span data-used={e.used.toFixed(6)}>{used(e)} of {INFO[e.process].material}</span>), "used")}
        {row("Material cost", (e) => printed(e, <span data-cost={costOf(e, rig.prices).toFixed(4)}><b>${costOf(e, rig.prices).toFixed(2)}</b>{n > 1 ? <small>${(costOf(e, rig.prices) / n).toFixed(2)} each</small> : null}{e.process === "sls" ? <small>{INFO.sls.priceNote}</small> : null}</span>), "cost")}
        {row("Finest detail", (e) => <>{size(e.draws)} {e.process === "fdm" ? "lines" : e.process === "resin" ? "dots" : e.process === "bj" ? "drops" : "laser spot"}<small>{Math.round(e.layerHeight * 1000)} µm layers</small></>, "detail")}
        {row("Thinnest wall", (e) => `${e.minWall} mm`, "wall")}
        {row("Strength", (e) => INFO[e.process].strength, "strength")}
        {row("Heat", (e) => INFO[e.process].heat, "heat")}
        {row("", (e) => <button type="button" disabled={old || !part} onClick={() => part && onOpen(e, part)} data-testid={`compare-open-${e.process}`}>Open</button>, "open")}
      </tbody>
    </table></div>
    <label className="pcb-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} data-testid="compare-warnings" /> Show the warnings in full</label>
    <p className="pcb-muted">Times, weights and costs come from slicing this part with each process&apos;s usual settings. They are estimates and have not been checked on real machines. Cost is material only: not the machine, power, gas, or work. Work after printing, strength and heat are typical for the material.</p>
  </div>;
}
