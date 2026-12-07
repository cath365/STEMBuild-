"use client";

// Exploded view and assembly guide (Assemble mode). The exploded view lifts the model apart layer by
// layer (or pushes every part away from the middle); the guide walks through the build one step at a
// time, showing only what is built so far with the step's parts gliding in from their exploded place,
// and prints as a picture book (one picture and the words for every step) or a PDF.

import { useEffect, useMemo, useState } from "react";
import { assemblySteps, explodeOffsets, layersOf, type GuideItem, type GuideJoint } from "@/lib/workshop/assembly-guide";
import type { WorkshopViewport } from "./viewport";

type Props = {
  items: GuideItem[];
  joints: GuideJoint[];
  getView: () => WorkshopViewport | null;
  explode: number;
  style: "layers" | "apart";
  onExplode: (f: number) => void;
  onStyle: (s: "layers" | "apart") => void;
  projectName: string;
  /** Parts list for the printed guide. */
  bom: { name: string; count: number; kind: string }[];
  onPrinted: (msg: string) => void;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function AssemblyGuidePanel({ items, joints, getView, explode, style, onExplode, onStyle, projectName, bom, onPrinted }: Props) {
  const lay = useMemo(() => layersOf(items), [items]);
  const steps = useMemo(() => assemblySteps(items, joints, lay), [items, joints, lay]);
  const [step, setStep] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const cur = step === null ? null : steps[Math.min(step, steps.length - 1)];
  const curIdx = cur ? steps.indexOf(cur) : -1;

  // Exploded view (when no guide step is shown).
  useEffect(() => {
    const v = getView(); if (!v || cur) return;
    v.setGuide(null);
    v.setOffsets(explodeOffsets(items, lay, explode, style));
  }, [getView, cur, items, lay, explode, style]);

  // A guide step: what is built so far, and the step's parts gliding in from their exploded place.
  useEffect(() => {
    const v = getView(); if (!v || !cur) return;
    const show = new Set(steps.slice(0, curIdx + 1).flatMap((s) => s.ids)), current = new Set(cur.ids);
    v.setGuide({ show, current });
    const far = explodeOffsets(items, lay, 1, "layers");
    const zs = items.map((it) => it.box.max[2]).filter(Number.isFinite);
    const drop = Math.max(25, 0.6 * (zs.length ? Math.max(...zs) : 50));
    const from = new Map(cur.ids.map((id) => { const o = far.get(id) ?? [0, 0, 0]; return [id, (o[0] || o[1] || o[2] ? o : [0, 0, drop]) as [number, number, number]]; }));
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      const t = Math.min(1, (performance.now() - t0) / 900), k = (1 - t) ** 3;
      v.setOffsets(new Map([...from].map(([id, o]) => [id, [o[0] * k, o[1] * k, o[2] * k]])));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [getView, cur, curIdx, steps, items, lay]);

  // Play: the next step every 2.2 s.
  useEffect(() => {
    if (!playing || step === null) return;
    const t = window.setTimeout(() => { if (step + 1 < steps.length) setStep(step + 1); else setPlaying(false); }, 2200);
    return () => window.clearTimeout(t);
  }, [playing, step, steps.length]);

  // Leaving Assemble: put every part back where it is.
  useEffect(() => () => { const v = getView(); v?.setGuide(null); v?.setOffsets(new Map()); }, [getView]);

  const printGuide = () => {
    const v = getView(); if (!v || !steps.length) return;
    setBusy(true);
    const win = window.open("", "_blank", "width=1000,height=900");
    try {
      // The cover: the whole model exploded, all of it in the picture.
      v.setGuide(null);
      v.setOffsets(explodeOffsets(items, lay, 1, "layers"));
      v.frame();
      const cover = v.picture();
      // The steps: framed on the assembled model, the same view in every picture.
      v.setOffsets(new Map());
      v.frame();
      const pics = steps.map((s, i) => {
        v.setGuide({ show: new Set(steps.slice(0, i + 1).flatMap((x) => x.ids)), current: new Set(s.ids) });
        v.setOffsets(new Map());
        return v.picture();
      });
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(projectName)} – assembly guide</title><style>
        body{font:14px/1.45 system-ui,sans-serif;margin:16mm;color:#111}h1{margin:0 0 4px}h2{margin:0 0 4px;font-size:17px}
        .cover img,.step img{width:100%;border:1px solid #ccc;border-radius:4px;background:#1b2230}
        .step{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:start;break-inside:avoid;margin:0 0 10mm}
        .n{display:inline-block;background:#1d4ed8;color:#fff;border-radius:50%;width:26px;height:26px;text-align:center;line-height:26px;margin-right:6px}
        ul{margin:6px 0;padding-left:18px}small{color:#555}table{border-collapse:collapse;margin:8px 0 12mm}td,th{border:1px solid #bbb;padding:3px 8px;text-align:left}
        @page{size:A4;margin:0}</style></head><body>
        <h1>${esc(projectName)}</h1><p><small>Assembly guide · ${steps.length} steps · ${lay.count} layer${lay.count === 1 ? "" : "s"} · made in the STEMBuild 3D Workshop</small></p>
        <div class="cover"><img src="${cover}" alt="Exploded view"></div>
        <h2 style="margin-top:8mm">What you need</h2><table><tr><th>Part</th><th>How many</th><th>Type</th></tr>
        ${bom.map((b) => `<tr><td>${esc(b.name)}</td><td>${b.count}</td><td>${esc(b.kind)}</td></tr>`).join("")}</table>
        ${steps.map((s, i) => `<div class="step"><img src="${pics[i]}" alt="Step ${s.n}"><div><h2><span class="n">${s.n}</span>${esc(s.title)}</h2><p>${esc(s.text)}</p>${s.notes.length ? `<ul>${s.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</div></div>`).join("")}
        <script>onload=()=>setTimeout(()=>print(),300)</script></body></html>`;
      if (win) { win.document.write(html); win.document.close(); onPrinted(`Assembly guide for ${projectName}: ${steps.length} steps sent to print (choose "Save as PDF" to keep a PDF).`); }
      else onPrinted("The browser blocked the print window: allow pop-ups for this site and try again.");
    } finally {
      // Back to what was on screen.
      if (cur) { v.setGuide({ show: new Set(steps.slice(0, curIdx + 1).flatMap((x) => x.ids)), current: new Set(cur.ids) }); v.setOffsets(new Map()); }
      else { v.setGuide(null); v.setOffsets(explodeOffsets(items, lay, explode, style)); }
      setBusy(false);
    }
  };

  if (!items.length) return null;
  return <details className="pcb-props ws-guide" open data-testid="assembly-guide">
    <summary>Exploded view &amp; assembly guide</summary>
    <div className="ws-guide-row">
      <select value={style} onChange={(e) => onStyle(e.target.value as "layers" | "apart")} aria-label="Exploded style" data-testid="explode-style">
        <option value="layers">Lift layers apart</option><option value="apart">Push parts outward</option></select>
      <input type="range" min={0} max={1} step={0.05} value={explode} onChange={(e) => { setStep(null); setPlaying(false); onExplode(Number(e.target.value)); }} aria-label="How far apart" data-testid="explode-amount" />
    </div>
    <p className="pcb-muted" data-testid="guide-layers">{lay.count} layer{lay.count === 1 ? "" : "s"}, {steps.length} step{steps.length === 1 ? "" : "s"}{lay.host.size ? `; ${lay.host.size} part${lay.host.size === 1 ? "" : "s"} fit into others` : ""}.</p>
    {cur ? <div className="ws-guide-step" data-testid="guide-step" aria-live="polite">
      <b><span className="ws-guide-n">{cur.n}</span>{cur.title}</b> <small>of {steps.length}</small>
      <p>{cur.text}</p>
      {cur.notes.length ? <ul>{cur.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
    </div> : null}
    <div className="ws-guide-row">
      {cur ? <>
        <button type="button" onClick={() => { setPlaying(false); setStep(Math.max(0, curIdx - 1)); }} disabled={curIdx === 0} data-testid="guide-prev">◀ Back</button>
        <button type="button" onClick={() => { setPlaying(false); setStep(Math.min(steps.length - 1, curIdx + 1)); }} disabled={curIdx === steps.length - 1} data-testid="guide-next">Next ▶</button>
        <button type="button" onClick={() => setPlaying(!playing)} data-testid="guide-play">{playing ? "Pause" : "Play"}</button>
        <button type="button" onClick={() => { setPlaying(false); setStep(null); }} data-testid="guide-exit">Whole model</button>
      </> : <button type="button" onClick={() => { onExplode(0); setStep(0); }} disabled={!steps.length} data-testid="guide-start">▶ Step-by-step guide</button>}
      <button type="button" onClick={printGuide} disabled={busy || !steps.length} data-testid="guide-print" title="A picture and the words for every step, and the parts list (A4)">Print guide / PDF</button>
    </div>
  </details>;
}
