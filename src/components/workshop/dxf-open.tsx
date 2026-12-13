"use client";

// Opening a DXF on the drawing board: what is in the file (its size, layers, a small picture and what had
// to be left out), and the few choices that matter (units, layers, height). Nothing is added to the
// drawing until "Add". The reading itself is in lib/workshop/dxf-import (tested there).

import { useMemo, useState } from "react";
import { dxfPlan, UNIT_NAME, type DxfDoc, type DxfPlan, type DxfUnit } from "@/lib/workshop/dxf-import";
import { MAX_SHAPES, shapeLines } from "@/lib/workshop/sketch";

const UNITS: DxfUnit[] = ["mm", "cm", "m", "in", "ft"];
const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

type Props = {
  name: string;
  doc: DxfDoc;
  /** Shapes already on the board. */
  has: number;
  height: number;
  /** Adds it; a reason when it cannot. */
  onAdd: (plan: DxfPlan, height: number) => string | null;
  onClose: () => void;
};

function Picture({ plan }: { plan: DxfPlan }) {
  const { area, lines, box } = useMemo(() => {
    const all = plan.shapes.map((s) => ({ flat: s.kind === "line" || s.kind === "arc" || !!s.open, lines: shapeLines(s) }));
    const pts = all.flatMap((a) => a.lines.flatMap((l) => l.pts));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const pad = Math.max(x1 - x0, y1 - y0, 1e-6) * 0.04;
    const d = (flat: boolean) => all.filter((a) => a.flat === flat).flatMap((a) => a.lines.map((l) => `M${l.pts.map(([x, y]) => `${x} ${-y}`).join("L")}${l.closed ? "Z" : ""}`)).join("");
    return { area: d(false), lines: d(true), box: `${x0 - pad} ${-y1 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}` };
  }, [plan]);
  return <svg className="ws-dxf-pic" viewBox={box} role="img" aria-label="Preview of the drawing" data-testid="dxf-picture">
    <path d={area} className="area" fillRule="evenodd" vectorEffect="non-scaling-stroke" />
    <path d={lines} className="line" vectorEffect="non-scaling-stroke" />
  </svg>;
}

export function DxfOpen({ name, doc, has, height, onAdd, onClose }: Props) {
  const [unit, setUnit] = useState<DxfUnit>(doc.unit ?? "mm");
  const [without, setWithout] = useState<string[]>([]);
  const [loose, setLoose] = useState(false);
  const [origin, setOrigin] = useState<boolean | undefined>(undefined);
  const [h, setH] = useState(String(height));
  const [error, setError] = useState<string | null>(null);
  const plan = useMemo(() => dxfPlan(doc, { unit, without, loose, toOrigin: origin }), [doc, unit, without, loose, origin]);
  const bad = "error" in plan, layers = plan.layers ?? [], hh = Number(h), total = bad ? 0 : has + plan.shapes.length;
  const why = bad ? plan.error : total > MAX_SHAPES ? `That would make ${total} shapes; a drawing holds ${MAX_SHAPES}. Leave out some layers, or save only the part you need as its own DXF.` : !(hh > 0) ? "Give the height in millimetres, above 0." : error;
  return <div className="ws-dxf-back">
    <div className="ws-dxf" role="dialog" aria-modal="true" aria-label={`Open ${name}`} data-testid="dxf-dialog">
      <b className="ws-dxf-title">Open {name}</b>
      <div className="ws-dxf-body">
        {bad ? <div className="ws-dxf-pic" /> : <Picture plan={plan} />}
        <div className="ws-dxf-set">
          {bad ? null : <p data-testid="dxf-facts"><b>{f2(plan.size[0])} × {f2(plan.size[1])} mm</b><br />{plan.closed} closed {plan.closed === 1 ? "shape" : "shapes"} <span className="ws-dxf-key area">(rise in 3D; inside another = hole)</span><br />{plan.open} flat {plan.open === 1 ? "line" : "lines"} <span className="ws-dxf-key line">(stay flat)</span></p>}
          <label>Units of the file <select autoFocus value={unit} onChange={(e) => { setUnit(e.target.value as DxfUnit); setError(null); }} data-testid="dxf-unit">{UNITS.map((u) => <option key={u} value={u}>{UNIT_NAME[u]}{doc.unit === u ? " (as the file says)" : ""}</option>)}</select></label>
          {doc.unit === null ? <p className="pcb-warn" data-testid="dxf-units-warn">The file does not say its units. Check the size above against the real thing, and change the units if it is wrong.</p> : null}
          <label>Height <input type="number" min={0.2} step={1} value={h} onChange={(e) => { setH(e.target.value); setError(null); }} data-testid="dxf-h" /> mm</label>
          {layers.length > 1 ? <fieldset><legend>Layers</legend>{layers.map((l) => <label key={l.name}><input type="checkbox" checked={!without.includes(l.name)} onChange={(e) => { setWithout(e.target.checked ? without.filter((x) => x !== l.name) : [...without, l.name]); setError(null); }} data-testid={`dxf-layer-${l.name}`} /> {l.name} ({l.count})</label>)}</fieldset> : null}
          <label title="Lines and arcs whose ends meet become one outline, which can rise in 3D"><input type="checkbox" checked={!loose} onChange={(e) => setLoose(!e.target.checked)} data-testid="dxf-join" /> Join lines that meet into outlines</label>
          <label title="Off: the drawing stays where the file puts it"><input type="checkbox" checked={origin ?? (!bad && plan.moved)} onChange={(e) => setOrigin(e.target.checked)} data-testid="dxf-origin" /> Put its lower left corner at 0,0</label>
          {!bad && plan.notes.length ? <ul className="ws-dxf-notes" data-testid="dxf-notes">{plan.notes.map((t) => <li key={t}>{t}</li>)}</ul> : null}
        </div>
      </div>
      {why ? <p className="pcb-bad" role="alert" data-testid="dxf-error">{why}</p> : null}
      <div className="ws-dxf-end">
        <button type="button" onClick={onClose} data-testid="dxf-cancel">Cancel</button>
        <button type="button" className="go" disabled={bad || !!why} onClick={() => { if (!bad) setError(onAdd(plan, hh)); }} data-testid="dxf-add">Add to the drawing</button>
      </div>
    </div>
  </div>;
}
