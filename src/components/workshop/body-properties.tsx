"use client";

import { useState } from "react";
import type { EvalResult } from "@/lib/workshop/cad";
import { STOCK_BY_ID } from "@/lib/workshop/catalog";
import { holeFit, type Hole, type Transform } from "@/lib/workshop/fit";
import type { Body, WorkshopProject } from "@/lib/workshop/project";

type Props = {
  project: WorkshopProject; body: Body; result?: EvalResult; meshes: Record<string, { result?: EvalResult }>; clash: boolean;
  onMove: (t: Transform) => void; onRename: (name: string) => void; onRemove: () => void;
  /** Where a body actually is (its placement moved by joints). */
  posed: (id: string) => Transform;
  children?: React.ReactNode;
};

/** Screw holes of a body, in its own coordinates. */
export function holesOf(b: Body, meshes: Record<string, { result?: EvalResult }>): Hole[] {
  if (b.kind === "stock") return STOCK_BY_ID[b.stockId].holes;
  return (meshes[b.partId]?.result?.mounts ?? []).filter((m) => m.kind === "screw").map((m) => ({ name: m.name, at: m.at, d: m.d ?? 0 }));
}

export function BodyProperties({ project, body, result, meshes, clash, onMove, onRename, onRemove, posed, children }: Props) {
  const [other, setOther] = useState("");
  const stock = body.kind === "stock" ? STOCK_BY_ID[body.stockId] : null;
  const size = stock ? stock.size : result ? result.bbox.max.map((v, i) => v - result.bbox.min[i]) : null;
  const holes = holesOf(body, meshes);
  const otherBody = project.bodies.find((b) => b.id === other) ?? null;
  const fit = otherBody ? holeFit({ name: body.name, t: posed(body.id), holes }, { name: otherBody.name, t: posed(otherBody.id), holes: holesOf(otherBody, meshes) }) : null;
  const setAxis = (key: "pos" | "rot", i: number, v: string) => { const n = Number(v); if (!Number.isFinite(n)) return; const t = { pos: [...body.t.pos], rot: [...body.t.rot] } as Transform; t[key][i] = n; onMove(t); };

  return <div className="pcb-props" data-testid="body-properties">
    <label className="pcb-field"><span>Name</span><input value={body.name} onChange={(e) => onRename(e.target.value.slice(0, 80))} /></label>
    <p className="pcb-muted">{stock ? <>{stock.category} · {stock.accuracy === "datasheet" ? "datasheet dimensions" : <b>nominal dimensions: measure yours</b>}. {stock.source}</> : "Custom part designed in the Workshop."}</p>
    {stock?.program ? <p className="pcb-muted" data-testid="board-program"><b>Programming:</b> {stock.program.text}{stock.program.href ? <> <a href={stock.program.href}>{stock.program.link ?? "Open"} →</a></> : null}</p> : null}
    {size ? <p>Size: <b>{size.map((v) => v.toFixed(1)).join(" × ")} mm</b></p> : null}
    {clash ? <p className="pcb-warn">⚠ Overlaps another part (bounding-box check). Move it, or check that the two are meant to touch.</p> : null}
    <fieldset><legend>Position (mm) and rotation (°)</legend>
      {(["pos", "rot"] as const).map((key) => <div key={key} className="ws-v3"><span>{key === "pos" ? "Position" : "Rotation"}</span>
        {[0, 1, 2].map((i) => <input key={i} type="number" step={key === "pos" ? 0.5 : 15} aria-label={`${key === "pos" ? "Position" : "Rotation"} ${"xyz"[i]}`} data-testid={`body-${key}-${"xyz"[i]}`} value={body.t[key][i]} onChange={(e) => setAxis(key, i, e.target.value)} />)}</div>)}
      <p className="pcb-muted">Or drag the arrows / rings in the 3D view (snaps to 1 mm and 15°).</p>
    </fieldset>
    <details open={holes.length > 0}><summary>Mounting holes ({holes.length})</summary>
      <ul className="pcb-list">{holes.map((h) => <li key={h.name}>{h.name}: Ø{h.d} mm at ({h.at.map((v) => v.toFixed(2)).join(", ")})</li>)}</ul>
    </details>
    <fieldset><legend>Fit check</legend>
      <label className="pcb-field"><span>Against</span><select value={other} onChange={(e) => setOther(e.target.value)} data-testid="fit-against"><option value="">Choose a part…</option>{project.bodies.filter((b) => b.id !== body.id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      {fit ? <div data-testid="fit-report">
        <p className={fit.ok ? "pcb-ok" : "pcb-bad"}>{fit.ok ? "✓ The mounting holes line up." : "✗ The mounting holes do not line up."}</p>
        <ul className="pcb-list">{fit.matches.map((m) => <li key={m.a + m.b} className={m.ok ? "" : "pcb-bad"}>{m.a} ↔ {m.b}: {m.offset.toFixed(2)} mm apart{m.dA && m.dB && Math.abs(m.dA - m.dB) > 0.3 ? ` (hole sizes ${m.dA} / ${m.dB} mm)` : ""}</li>)}</ul>
        {fit.messages.map((t) => <p key={t} className="pcb-warn">{t}</p>)}
      </div> : <p className="pcb-muted">Choose the part this one screws to: each hole is paired with the nearest hole of the other part, and any gap is measured.</p>}
    </fieldset>
    {children}
    <button type="button" onClick={onRemove}>Remove from assembly</button>
  </div>;
}
