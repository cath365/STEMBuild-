"use client";

// Measure, as in AutoCAD's DIST: click two points on parts and read the straight distance and how far
// apart they are along X, Y and Z. A dimension line with the length is drawn between them in 3D.

import { useEffect, useState } from "react";
import type { WorkshopViewport } from "./viewport";

type Pt = [number, number, number];
export type Measurement = { a: Pt; b: Pt; dist: number; dx: number; dy: number; dz: number };

const r1 = (n: number) => Math.round(n * 10) / 10;
export function measure(a: Pt, b: Pt): Measurement {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return { a, b, dist: r1(Math.hypot(dx, dy, dz)), dx: r1(Math.abs(dx)), dy: r1(Math.abs(dy)), dz: r1(Math.abs(dz)) };
}

export function MeasureTool({ getView, scaleNote }: { getView: () => WorkshopViewport | null; scaleNote?: string }) {
  const [active, setActive] = useState(false);
  const [first, setFirst] = useState<Pt | null>(null);
  const [result, setResult] = useState<Measurement | null>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const view = getView();
    if (!view) return;
    if (!active) { if (view.faceOwner === "measure") { view.faceMode = false; view.faceOwner = null; view.clearFaceMarks(); } return; }
    view.faceMode = true; view.faceOwner = "measure";
    view.onFace = (f) => {
      if (!first) { setFirst(f.world); return; }
      const m = measure(first, f.world);
      setResult(m); setFirst(null); setActive(false);
      view.showDimension(m.a, m.b, `${m.dist} mm`);
    };
  }, [getView, active, first]);

  const real = (mm: number) => { const v = (mm * scale) / 1000; return v >= 1 ? `${Math.round(v * 100) / 100} m` : `${Math.round(v * 1000)} mm`; };
  return <details className="ws-fit" data-testid="measure-tool">
    <summary>Measure</summary>
    <p className="pcb-muted small">Like AutoCAD&apos;s DIST: click a point on a part, then a second point.</p>
    {active
      ? <p className="ws-fit-step" role="status" data-testid="measure-step">{first ? "2. Click the second point." : "1. Click the first point."} <button type="button" onClick={() => { setActive(false); setFirst(null); }}>Cancel</button></p>
      : <div className="ws-row"><button type="button" className="btn" onClick={() => { setFirst(null); setResult(null); getView()?.clearDimension(); setActive(true); }} data-testid="measure-start">Measure between two points</button>
        {result ? <button type="button" className="btn" onClick={() => { setResult(null); getView()?.clearDimension(); getView()?.clearFaceMarks(); }}>Clear</button> : null}</div>}
    {result ? <div data-testid="measure-result">
      <p><strong>{result.dist} mm</strong> straight · along X {result.dx} · Y {result.dy} · Z {result.dz} mm</p>
      <label className="pcb-field"><span>Model scale 1 :</span><input type="number" min={1} max={1000} value={scale} onChange={(e) => setScale(Math.max(1, Number(e.target.value) || 1))} data-testid="measure-scale" /></label>
      {scale > 1 ? <p className="small" data-testid="measure-real">In real life (1:{scale}): <strong>{real(result.dist)}</strong></p> : <p className="pcb-muted small">{scaleNote ?? "For a scale model (a house at 1:50), set the scale to see the real size."}</p>}
    </div> : null}
  </details>;
}
