"use client";

// Wiring the assembled machine: pick two pins (here, or by clicking them in the 3D view), choose a
// colour, connect. Every wire is a Maker Studio wire, so the nets, the electrical checks and later the
// firmware simulation all use the same circuit. Pins are labelled; a net can be traced end to end.

import { useMemo, useState } from "react";
import type { WorkshopProject } from "@/lib/workshop/project";
import { connect, disconnect, electricalIssues, netOf, pinLabel, pinsOf } from "@/lib/workshop/wiring";

const COLOURS: [string, string][] = [["#e5484d", "Red"], ["#1f1f1f", "Black"], ["#f5a524", "Orange"], ["#f2d53c", "Yellow"], ["#3fb950", "Green"], ["#2f6fdb", "Blue"], ["#bc8cff", "Purple"], ["#f2f2ee", "White"]];

type Props = {
  project: WorkshopProject;
  selectedBodyId: string | null;
  /** The pin picked in the 3D view (first click), if any. */
  picked: string | null;
  onPick: (endpoint: string | null) => void;
  onProject: (next: WorkshopProject, note: string) => void;
  /** Endpoints to highlight in the 3D view (a traced net). */
  onHighlight: (endpoints: string[]) => void;
};

export function WirePanel({ project, selectedBodyId, picked, onPick, onProject, onHighlight }: Props) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [colour, setColour] = useState(COLOURS[0][0]);
  const [error, setError] = useState("");
  const electronic = project.bodies.filter((b) => pinsOf(b).length);
  const allPins = electronic.flatMap((b) => pinsOf(b).map((p) => ({ ...p, body: b })));
  const issues = useMemo(() => electricalIssues(project), [project]);
  const selected = project.bodies.find((b) => b.id === selectedBodyId) ?? null;
  const wiresAt = (e: string) => project.circuit.wires.filter((w) => w.a === e || w.b === e);
  const start = from || picked || "";

  const doConnect = (a: string, b: string) => {
    const r = connect(project, a, b, colour);
    if (r.error) { setError(r.error); return; }
    setError(""); setFrom(""); setTo(""); onPick(null);
    onProject(r.project, `Wired ${pinLabel(project, a)} → ${pinLabel(project, b)}.`);
  };

  if (!electronic.length) return <div className="pcb-props" data-testid="wire-panel"><h3>Wiring</h3><p>Add electronics first (Arduino Uno, HC-SR04, SG90 servo, battery pack) in Assemble mode. Their pins appear here and in the 3D view.</p></div>;

  return <div className="pcb-props ws-wiring" data-testid="wire-panel">
    <h3>Wiring</h3>
    <p className="pcb-muted">Click a pin in the 3D view, then another, to run a wire, or choose them here. The wires are the same circuit Maker Studio simulates.</p>
    {picked ? <p className="pcb-warn" data-testid="picked-pin">From {pinLabel(project, picked)}: now click the other end. <button type="button" className="kit-clear" onClick={() => onPick(null)}>Cancel</button></p> : null}
    <fieldset><legend>New wire</legend>
      <label className="pcb-field"><span>From</span><select value={start} onChange={(e) => { setFrom(e.target.value); onPick(null); }} data-testid="wire-from"><option value="">Choose a pin…</option>
        {electronic.map((b) => <optgroup key={b.id} label={b.name}>{pinsOf(b).map((p) => <option key={p.endpoint} value={p.endpoint}>{b.name} · {p.label}</option>)}</optgroup>)}</select></label>
      <label className="pcb-field"><span>To</span><select value={to} onChange={(e) => setTo(e.target.value)} data-testid="wire-to"><option value="">Choose a pin…</option>
        {electronic.map((b) => <optgroup key={b.id} label={b.name}>{pinsOf(b).filter((p) => p.endpoint !== start).map((p) => <option key={p.endpoint} value={p.endpoint}>{b.name} · {p.label}</option>)}</optgroup>)}</select></label>
      <label className="pcb-field"><span>Colour</span><select value={colour} onChange={(e) => setColour(e.target.value)} data-testid="wire-colour">{COLOURS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
      <button type="button" className="pcb-primary" disabled={!start || !to} onClick={() => doConnect(start, to)} data-testid="wire-connect">Connect</button>
      {error ? <p className="pcb-bad" role="alert">{error}</p> : null}
    </fieldset>

    {selected && pinsOf(selected).length ? <details open data-testid="pin-list"><summary>{selected.name}: pins</summary>
      <ul className="ws-pins">{pinsOf(selected).map((p) => { const ws = wiresAt(p.endpoint); return <li key={p.endpoint}>
        <b>{p.label}</b> {ws.length ? <span>→ {ws.map((w) => pinLabel(project, w.a === p.endpoint ? w.b : w.a)).join(", ")}</span> : <span className="pcb-muted">not connected</span>}
        <button type="button" className="kit-clear" onClick={() => onHighlight(netOf(project, p.endpoint))}>Trace</button></li>; })}</ul>
    </details> : null}

    <details open><summary>Wires ({project.circuit.wires.length})</summary>
      <ul className="ws-wires" data-testid="wire-list">{project.circuit.wires.map((w) => <li key={w.id}>
        <i style={{ background: w.colour }} /> {pinLabel(project, w.a)} → {pinLabel(project, w.b)}
        <button type="button" className="kit-clear" onClick={() => onHighlight(netOf(project, w.a))} aria-label="Trace this net">Trace</button>
        <button type="button" className="kit-clear" onClick={() => onProject(disconnect(project, w.id), `Removed the wire ${pinLabel(project, w.a)} → ${pinLabel(project, w.b)}.`)} aria-label={`Remove wire ${pinLabel(project, w.a)} to ${pinLabel(project, w.b)}`}>✕</button>
      </li>)}</ul>
    </details>

    <section data-testid="electrical-check"><h4>Electrical check</h4>
      {issues.length ? <ul>{issues.map((i) => <li key={i.message} className={i.level === "error" ? "pcb-bad" : i.level === "warning" ? "pcb-warn" : "pcb-muted"}>{i.message}</li>)}</ul>
        : <p className="pcb-ok">✓ No wiring problems found.</p>}
      <p className="pcb-muted">Checks the connections themselves (power, ground, shorts, what each module needs). Current draw of motors and servos from the Uno&apos;s 5 V pin cannot be verified here: use a separate supply for anything bigger than one micro servo.</p>
    </section>
    {allPins.length ? null : null}
  </div>;
}
