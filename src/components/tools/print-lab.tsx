"use client";

import { useEffect, useMemo, useState } from "react";
import { BOARD_PRESETS, DEFAULT_PARAMS, DEFAULT_SLICE, MATERIALS, designChecks, partMesh, partSize, partVolume, sliceLayer, toGcode, toStl, type Material, type PartKind, type PartParams, type SliceSettings, type Triangle } from "@/lib/equipment/print3d";
import { TrainingPanel, downloadText } from "@/components/tools/training-panel";

const KIND_LABEL: Record<PartKind, string> = { enclosure: "Enclosure base", lid: "Enclosure lid", standoff: "PCB standoff", bracket: "L-bracket" };
const FIELDS: Record<PartKind, [keyof PartParams, string, number, number, number][]> = {
  enclosure: [["innerW", "Inner width (mm)", 10, 200, 0.1], ["innerD", "Inner depth (mm)", 10, 200, 0.1], ["innerH", "Inner height (mm)", 5, 120, 0.5], ["wall", "Wall (mm)", 0.2, 6, 0.05], ["floor", "Floor (mm)", 0.6, 6, 0.1], ["clearance", "Fit clearance (mm/side)", 0, 1, 0.05]],
  lid: [["innerW", "Base inner width (mm)", 10, 200, 0.1], ["innerD", "Base inner depth (mm)", 10, 200, 0.1], ["wall", "Base wall (mm)", 0.2, 6, 0.05], ["floor", "Lid thickness (mm)", 0.6, 6, 0.1], ["clearance", "Lip clearance (mm/side)", 0, 1, 0.05]],
  standoff: [["outerDia", "Outer diameter (mm)", 3, 20, 0.1], ["holeDia", "Hole diameter (mm)", 1, 10, 0.1], ["height", "Height (mm)", 2, 60, 0.5]],
  bracket: [["armA", "Arm A (mm)", 10, 150, 1], ["armB", "Arm B (mm)", 10, 150, 1], ["thickness", "Thickness (mm)", 0.5, 12, 0.1], ["width", "Width (mm)", 5, 80, 1]],
};
const TROUBLE = [
  { q: "The first layer won't stick and the print comes loose.", options: ["Nozzle too far from the bed or a greasy bed: re-level, set Z-offset, clean with isopropyl alcohol", "Infill is too low", "Too many perimeters"], a: 0 },
  { q: "Thin hairs of plastic stretch between parts of the print (stringing).", options: ["The part is too big", "Retraction too short or the nozzle too hot", "Layer height too small"], a: 1 },
  { q: "The corners of an ABS part lift off the bed (warping).", options: ["Wrong slicer", "The plastic shrinks as it cools: use an enclosure, a hotter bed and a brim", "Not enough infill"], a: 1 },
  { q: "The part splits along a layer line when you bend it.", options: ["Layers didn't fuse: raise the nozzle temperature and reduce cooling, or reorient the part", "Too much infill", "The filament is the wrong colour"], a: 0 },
];

/** Isometric view from (1,1,1), painter-sorted, flat-shaded. */
function IsoPreview({ mesh, size }: { mesh: Triangle[]; size: [number, number, number] }) {
  const v = [1, 1, 1].map((n) => n / Math.sqrt(3));
  const light = [0.3, 0.5, 0.81];
  const proj = (p: number[]) => [(p[0] - p[1]) * 0.866, (p[0] + p[1]) * 0.5 - p[2]];
  const faces = mesh.map((t) => {
    const u = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], w = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    const facing = (n[0] * v[0] + n[1] * v[1] + n[2] * v[2]) / len;
    const depth = t.reduce((s, p) => s + p[0] * v[0] + p[1] * v[1] + p[2] * v[2], 0) / 3;
    const shade = 0.35 + 0.65 * Math.max(0, (n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / len);
    return { pts: t.map(proj), facing, depth, shade };
  }).filter((f) => f.facing > 1e-6).sort((a, b) => a.depth - b.depth);
  const all = faces.flatMap((f) => f.pts);
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0])), minY = Math.min(...all.map((p) => p[1])), maxY = Math.max(...all.map((p) => p[1]));
  const pad = Math.max(maxX - minX, maxY - minY) * 0.06;
  return <svg viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`} className="eq-svg" style={{ maxHeight: 320 }} role="img" aria-label={`3D preview, ${size.map((n) => n.toFixed(1)).join(" × ")} mm`}>
    {faces.map((f, i) => { const c = Math.round(80 + 150 * f.shade); return <polygon key={i} points={f.pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(" ")} fill={`rgb(${Math.round(c * 0.45)},${Math.round(c * 0.75)},${c})`} stroke={`rgb(${Math.round(c * 0.45)},${Math.round(c * 0.75)},${c})`} strokeWidth={0.05} />; })}
  </svg>;
}

type Printer = { phase: "idle" | "heating" | "printing" | "done"; bed: number; nozzle: number; progress: number };

export function PrintLab() {
  const [params, setParams] = useState<PartParams>(DEFAULT_PARAMS);
  const [slice, setSlice] = useState<SliceSettings>(DEFAULT_SLICE);
  const [layerIndex, setLayerIndex] = useState(5);
  const [printer, setPrinter] = useState<Printer>({ phase: "idle", bed: 25, nozzle: 25, progress: 0 });
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const mark = (...ids: string[]) => setDone((d) => (ids.every((i) => d.has(i)) ? d : new Set([...d, ...ids])));

  const size = partSize(params);
  const mesh = useMemo(() => partMesh(params), [params]);
  const { gcode, estimate } = useMemo(() => toGcode(params, slice), [params, slice]);
  const layer = useMemo(() => sliceLayer(params, slice, Math.min(layerIndex, estimate.layers - 1), estimate.layers), [params, slice, layerIndex, estimate.layers]);
  const checks = designChecks(params, slice);
  const blocked = checks.some((c) => c.severity === "error");
  const mat = MATERIALS[slice.material];
  const correct = TROUBLE.filter((t, i) => answers[i] === t.a).length;

  useEffect(() => {
    if (printer.phase !== "heating" && printer.phase !== "printing") return;
    const id = setInterval(() => setPrinter((p) => {
      if (p.phase === "heating") {
        const bed = Math.min(mat.bed, p.bed + 4), nozzle = bed >= mat.bed ? Math.min(mat.nozzle, p.nozzle + 15) : p.nozzle;
        return { ...p, bed, nozzle, phase: bed >= mat.bed && nozzle >= mat.nozzle ? "printing" : "heating" };
      }
      const progress = Math.min(1, p.progress + 0.2 * 120 / Math.max(1, estimate.seconds));
      return { ...p, progress, phase: progress >= 1 ? "done" : "printing" };
    }), 200);
    return () => clearInterval(id);
  }, [printer.phase, mat.bed, mat.nozzle, estimate.seconds]);
  const printFinished = printer.phase === "done";

  const setParam = (k: keyof PartParams, value: number) => { setParams((p) => ({ ...p, [k]: value })); mark("params"); };
  const fitBoard = (id: string) => {
    const b = BOARD_PRESETS.find((x) => x.id === id)!;
    setParams((p) => ({ ...p, kind: p.kind === "lid" ? "lid" : "enclosure", innerW: Number((b.w + 2 * p.clearance).toFixed(2)), innerD: Number((b.d + 2 * p.clearance).toFixed(2)), innerH: b.h + 5 }));
    mark("fit");
  };
  const fmtTime = (s: number) => `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  const lx = size[0], ly = size[1];

  const steps = [
    { id: "fit", title: "Design an enclosure for a real board", task: "Pick a board preset: the cavity is sized to the board plus the fit clearance on each side.", realLife: "Printed holes and cavities come out slightly small. Designers add 0.2–0.4 mm clearance per side for parts to fit.", done: done.has("fit") },
    { id: "params", title: "Change the design with parameters", task: "Edit any dimension and watch the model, volume and print time update.", realLife: "Parametric CAD (FreeCAD, Fusion, Onshape) works this way: dimensions and constraints drive the model, so changes are quick and exact.", done: done.has("params") },
    { id: "stl", title: "Export an STL", task: "Download the STL. It is a watertight triangle mesh any slicer can open.", realLife: "STL is the universal hand-off from CAD to slicer. Check that it is watertight (manifold) or the slicer may fail.", done: done.has("stl") },
    { id: "slice", title: "Inspect the layers", task: "Move the layer slider through the part: see solid bottom/top layers, perimeters and sparse infill.", realLife: "Always preview the slice: it catches missing walls, thin features and bad infill before you waste filament.", done: done.has("slice") },
    { id: "settings", title: "Trade speed against strength", task: "Change layer height or infill and compare print time, mass and cost.", realLife: "0.2 mm layers and 15–25 % infill suit most functional parts; more perimeters add more strength than more infill.", done: done.has("settings") },
    { id: "print", title: "Run the print", task: "Download the G-code, then press Print: heat the bed, then the nozzle, then print layer by layer.", realLife: "Watch the first layer: most failed prints fail there. Never leave a printer unattended for the first layers.", done: done.has("print") || printFinished },
    { id: "trouble", title: "Troubleshoot failed prints", task: "Answer the four troubleshooting cases correctly.", realLife: "Diagnosing prints from their symptoms is the core skill of running a print farm or maker space.", done: correct === TROUBLE.length },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="card stack">
        <div className="calc-head"><h2>1 · Design (parametric CAD)</h2><div className="project-area-chips" role="group" aria-label="Part">{(Object.keys(KIND_LABEL) as PartKind[]).map((k) => <button key={k} type="button" className={params.kind === k ? "chip active" : "chip"} aria-pressed={params.kind === k} onClick={() => setParams((p) => ({ ...p, kind: k }))}>{KIND_LABEL[k]}</button>)}</div></div>
        {params.kind === "enclosure" || params.kind === "lid" ? <div className="inline"><span className="small">Fit a board:</span>{BOARD_PRESETS.map((b) => <button key={b.id} type="button" className="btn" onClick={() => fitBoard(b.id)}>{b.name} ({b.w} × {b.d} mm)</button>)}</div> : null}
        <div className="calc-grid">{FIELDS[params.kind].map(([k, label, min, max, step]) => <label key={k} className="field">{label}<input className="input" type="number" min={min} max={max} step={step} value={params[k] as number} onChange={(e) => setParam(k, Math.min(max, Math.max(min, Number(e.target.value))))} /></label>)}</div>
        <div className="eq-row">
          <IsoPreview mesh={mesh} size={size} />
          <div className="stack small">
            <div className="calc-result"><span>Size</span><strong>{size.map((n) => n.toFixed(1)).join(" × ")} mm</strong></div>
            <div className="calc-result"><span>Solid volume</span><strong>{(partVolume(params) / 1000).toFixed(2)} cm³</strong></div>
            <div className="calc-result"><span>Mesh</span><strong>{mesh.length} triangles, watertight</strong></div>
            <button type="button" className="btn btn-primary" onClick={() => { downloadText(`${params.kind}.stl`, toStl(params.kind, mesh), "model/stl"); mark("stl"); }}>⬇ Download STL</button>
          </div>
        </div>
      </section>

      <section className="eq-instrument" aria-label="Slicer">
        <div className="calc-head"><h2>2 · Slice</h2><span className="eq-badge">Nozzle {slice.nozzle} mm · {slice.material}</span></div>
        <div className="eq-controls">
          <label className="field">Material<select className="select" value={slice.material} onChange={(e) => setSlice({ ...slice, material: e.target.value as Material })}>{(Object.keys(MATERIALS) as Material[]).map((m) => <option key={m}>{m}</option>)}</select></label>
          <label className="field">Layer height (mm)<select className="select" value={slice.layerHeight} onChange={(e) => { setSlice({ ...slice, layerHeight: Number(e.target.value) }); mark("settings"); }}>{[0.08, 0.12, 0.16, 0.2, 0.28, 0.32, 0.4].map((h) => <option key={h} value={h}>{h}</option>)}</select></label>
          <label className="field">Infill (%)<input className="input" type="number" min={0} max={100} step={5} value={slice.infill} onChange={(e) => { setSlice({ ...slice, infill: Math.min(100, Math.max(0, Number(e.target.value))) }); mark("settings"); }} /></label>
          <label className="field">Perimeters<input className="input" type="number" min={1} max={6} value={slice.perimeters} onChange={(e) => setSlice({ ...slice, perimeters: Math.min(6, Math.max(1, Math.round(Number(e.target.value)))) })} /></label>
          <label className="field">Top/bottom layers<input className="input" type="number" min={1} max={10} value={slice.topBottomLayers} onChange={(e) => setSlice({ ...slice, topBottomLayers: Math.min(10, Math.max(1, Math.round(Number(e.target.value)))) })} /></label>
          <label className="field">Speed (mm/s)<input className="input" type="number" min={10} max={150} step={5} value={slice.speed} onChange={(e) => setSlice({ ...slice, speed: Math.min(150, Math.max(10, Number(e.target.value))) })} /></label>
        </div>
        <p className="small">{mat.note} Nozzle {mat.nozzle} °C, bed {mat.bed} °C.</p>
        <div className="eq-display">
          <div><span>Print time</span><strong>{fmtTime(estimate.seconds)}</strong></div>
          <div><span>Filament</span><strong>{(estimate.filamentMm / 1000).toFixed(2)} m</strong></div>
          <div><span>Mass</span><strong>{estimate.grams.toFixed(1)} g</strong></div>
          <div><span>Material cost</span><strong>{estimate.cost.toFixed(2)}</strong></div>
          <div><span>Layers</span><strong>{estimate.layers}</strong></div>
        </div>
        <label className="field"><span>Layer {Math.min(layerIndex, estimate.layers - 1) + 1} of {estimate.layers} · z = {layer.z.toFixed(2)} mm {layer.solid ? "(solid top/bottom)" : `(${slice.infill} % infill)`}</span>
          <input type="range" min={0} max={estimate.layers - 1} value={Math.min(layerIndex, estimate.layers - 1)} onChange={(e) => { setLayerIndex(Number(e.target.value)); if (Number(e.target.value) > 2) mark("slice"); }} aria-label="Layer" /></label>
        <svg viewBox={`-2 -2 ${lx + 4} ${ly + 4}`} className="eq-svg" style={{ maxHeight: 300 }} role="img" aria-label={`Toolpaths for layer ${layerIndex + 1}: ${layer.paths.filter((p) => p.kind === "perimeter").length} perimeters, ${layer.paths.filter((p) => p.kind === "infill").length} infill lines`}>
          <rect x={0} y={0} width={lx} height={ly} fill="none" stroke="#3b4754" strokeWidth={0.2} strokeDasharray="1 1" />
          {layer.paths.map((p, i) => <polyline key={i} points={p.points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ")} fill="none" stroke={p.kind === "perimeter" ? "#ffb347" : "#7aa7d9"} strokeWidth={slice.nozzle * 1.1} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />)}
        </svg>
        <p className="small"><span style={{ color: "#ffb347" }}>orange = perimeters (walls)</span> · <span style={{ color: "#7aa7d9" }}>blue = infill</span></p>
        <ul className="eq-issues">{checks.map((c) => <li key={c.message} className={c.severity} style={{ color: "var(--ide-fg-2, #1f2933)" }}><strong>{c.severity === "error" ? "Error" : c.severity === "warning" ? "Warning" : "Tip"}:</strong> {c.message}</li>)}</ul>
      </section>

      <section className="eq-instrument" aria-label="3D printer">
        <div className="calc-head"><h2>3 · Print</h2><span className={printer.phase === "done" ? "eq-badge ok" : "eq-badge"}>{printer.phase.toUpperCase()}</span></div>
        <div className="eq-display">
          <div><span>Bed</span><strong>{printer.bed.toFixed(0)} / {mat.bed} °C</strong></div>
          <div><span>Nozzle</span><strong>{printer.nozzle.toFixed(0)} / {mat.nozzle} °C</strong></div>
          <div><span>Progress</span><strong>{Math.round(printer.progress * 100)} %</strong></div>
          <div><span>Layer</span><strong>{Math.min(estimate.layers, Math.ceil(printer.progress * estimate.layers))} / {estimate.layers}</strong></div>
        </div>
        <div className="eq-controls">
          <button type="button" className="eq-key" onClick={() => { downloadText(`${params.kind}-${slice.material}.gcode`, gcode); mark("gcode"); }}>⬇ Download G-code</button>
          <button type="button" className="eq-key on" disabled={blocked || printer.phase === "heating" || printer.phase === "printing"} onClick={() => { if (printFinished) mark("print"); setPrinter({ phase: "heating", bed: 25, nozzle: 25, progress: 0 }); }}>Print (simulated, 120× speed)</button>
          {printer.phase === "heating" || printer.phase === "printing" ? <button type="button" className="eq-key danger" onClick={() => setPrinter((p) => ({ ...p, phase: "idle" }))}>Cancel</button> : null}
        </div>
        {printFinished ? <p className="small" style={{ color: "#7dff9b" }} role="status">Print complete. Let the bed cool before removing the part.</p> : null}
        {blocked ? <p className="small" style={{ color: "#ff8a80" }}>Fix the errors above before printing.</p> : null}
        <details><summary className="small">First lines of the G-code</summary><pre className="eq-code">{gcode.split("\n").slice(0, 40).join("\n")}</pre></details>
      </section>

      <section className="card stack" aria-labelledby="trouble-title">
        <h2 id="trouble-title">4 · Troubleshoot failed prints</h2>
        {TROUBLE.map((t, i) => <div key={t.q}><p><strong>{t.q}</strong></p><div className="guide-options" role="radiogroup" aria-label={t.q}>{t.options.map((o, k) => <button key={o} type="button" role="radio" aria-checked={answers[i] === k} className={answers[i] === k ? (k === t.a ? "guide-option is-right" : "guide-option is-wrong") : "guide-option"} onClick={() => setAnswers((a) => ({ ...a, [i]: k }))}>{o}</button>)}</div></div>)}
      </section>
    </div>
    <TrainingPanel title="Design and 3D print a part" intro="Go from a parametric design to G-code, the same CAD → STL → slicer → printer workflow used in maker spaces and engineering labs." steps={steps}
      safety={["The nozzle (200–250 °C) and bed (60–110 °C) burn: wait for them to cool.", "ABS and resin release fumes: print in a ventilated room or an enclosure with filtration.", "Don't leave a printer running unattended, especially overnight."]} />
  </div>;
}
