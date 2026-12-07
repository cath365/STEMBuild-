"use client";

// The blueprint viewer: shows the A3 blueprint sheet (front, back, side and top views with dimension
// chains) inside the Workshop, for the whole model or one part, with zoom, hidden-line style and length
// direction, and saves it as SVG (for other CAD programs) or prints it / saves it as PDF.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { blueprint, type Blueprint, type BlueprintBody, type BlueprintOptions } from "@/lib/workshop/blueprint";

export type BlueprintSubject = { id: string; label: string; title: string; bodies: () => BlueprintBody[]; note?: string };

type Props = {
  subjects: BlueprintSubject[];
  projectName: string;
  onClose: () => void;
  /** A blueprint was saved or printed (for the project's history and the drawing task). */
  onMade: (msg: string, title: string) => void;
};

const safe = (s: string) => s.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "model";

export function BlueprintViewer({ subjects, projectName, onClose, onMade }: Props) {
  const [subject, setSubject] = useState(subjects[0]?.id ?? "");
  const [opts, setOpts] = useState<BlueprintOptions>({ hidden: "removed" });
  const [zoom, setZoom] = useState(1);
  const [state, setState] = useState<{ key: string; bp?: Blueprint; error?: string } | null>(null);
  const cur = subjects.find((s) => s.id === subject) ?? subjects[0];
  const key = `${cur?.id}|${opts.hidden}|${opts.length ?? "auto"}`;
  useEffect(() => {
    if (!cur) return;
    // Drawn after the dialog has painted: a big model takes a moment.
    const t = window.setTimeout(() => {
      try { setState({ key, bp: blueprint(cur.bodies(), { title: cur.title, project: projectName, note: cur.note }, opts) }); }
      catch (e) { setState({ key, error: (e as Error).message }); }
    }, 30);
    return () => window.clearTimeout(t);
  }, [key, cur, projectName, opts]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const bp = state?.key === key ? state.bp : undefined;
  const error = state?.key === key ? state.error : undefined;
  const file = `${safe(cur?.title ?? "model")}_blueprint`;
  const saveSvg = () => {
    if (!bp) return;
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bp.svg], { type: "image/svg+xml" })); a.download = `${file}.svg`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    onMade(`Blueprint of ${cur.title} saved (${file}.svg, scale ${bp.scale}, ${bp.sheet}).`, cur.title);
  };
  const print = () => {
    if (!bp) return;
    const [w, h] = bp.sheet.includes("portrait") ? ["297mm", "420mm"] : ["420mm", "297mm"];
    const win = window.open("", "_blank", "width=1200,height=900");
    if (!win) return;
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${file}</title><style>@page{size:A3 ${bp.sheet.includes("portrait") ? "portrait" : "landscape"};margin:0}body{margin:0}svg{display:block;width:${w};height:${h}}</style></head><body>${bp.svg}<script>onload=()=>{print()}</script></body></html>`);
    win.document.close();
    onMade(`Blueprint of ${cur.title} sent to print (choose "Save as PDF" to keep a PDF).`, cur.title);
  };
  // On the page body, so no transformed panel around it can shift or clip the full-screen dialog.
  return createPortal(<div className="ws-bp-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="ws-bp" role="dialog" aria-modal="true" aria-label="Blueprint" data-testid="blueprint-viewer">
      <div className="ws-bp-bar">
        <b>Blueprint</b>
        {subjects.length > 1 ? <select value={cur?.id} onChange={(e) => setSubject(e.target.value)} aria-label="What to draw" data-testid="blueprint-subject">{subjects.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select> : <span>{cur?.label}</span>}
        <select value={opts.hidden} onChange={(e) => setOpts({ ...opts, hidden: e.target.value as BlueprintOptions["hidden"] })} aria-label="Hidden lines" data-testid="blueprint-hidden">
          <option value="removed">Hidden lines removed</option><option value="dashed">Hidden lines dashed</option></select>
        <select value={opts.length ?? ""} onChange={(e) => setOpts({ ...opts, length: (e.target.value || undefined) as BlueprintOptions["length"] })} aria-label="Length direction">
          <option value="">Length: longest side</option><option value="x">Length along X</option><option value="y">Length along Y</option></select>
        <span className="ws-bp-zoom"><button type="button" onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))} aria-label="Zoom out">−</button>{zoom === 1 ? "Whole sheet" : `${Math.round(zoom * 100)} %`}<button type="button" onClick={() => setZoom((z) => Math.min(4, z * 1.25))} aria-label="Zoom in">+</button></span>
        <button type="button" onClick={saveSvg} disabled={!bp} data-testid="blueprint-svg">Save SVG</button>
        <button type="button" onClick={print} disabled={!bp} data-testid="blueprint-print">Print / PDF</button>
        <button type="button" onClick={onClose} aria-label="Close" className="ws-bp-close">✕</button>
      </div>
      {bp ? <p className="ws-bp-facts" data-testid="blueprint-facts">Overall {bp.size.length} × {bp.size.width} × {bp.size.height} mm · scale {bp.scale} on {bp.sheet}
        {bp.chain.length > 1 ? ` · along the length: ${bp.chain.join(" + ")} mm` : ""}{bp.track !== null ? ` · track ${bp.track} mm` : ""}</p> : null}
      <div className="ws-bp-sheet">
        {error ? <p className="pcb-bad">{error}</p> : bp
          // The SVG is generated here from numbers; the only text in it (names) is escaped.
          ? <div style={{ width: `calc(${zoom} * min(100cqw - 24px, (100cqh - 24px) * ${bp.sheet.includes("portrait") ? 297 / 420 : 420 / 297}))` }} dangerouslySetInnerHTML={{ __html: bp.svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, 'width="100%" height="auto"') }} />
          : <p className="pcb-muted">Drawing the views…</p>}
      </div>
      <p className="pcb-muted ws-bp-help">Front and back look along the length; the side view shows the length, with the distances between the parts that stand on the ground (for a car: overhang, wheelbase, overhang). Sizes are in millimetres of the model as designed.</p>
    </div>
  </div>, document.body);
}
