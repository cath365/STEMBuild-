"use client";

// Parametric part editor: parameters, features (each value a number or an expression), mounting
// points, and the live result from the geometry kernel.

import { useState } from "react";
import { DEFAULT_COLOUR, splitPart, type Axis, type EvalResult, type Feature, type Mount, type PartDef, type V3 } from "@/lib/workshop/cad";
import { FILAMENTS, filamentName, MAX_TOOLS } from "@/lib/workshop/filament";
import { STEP_TYPES } from "@/lib/workshop/step-import";
import { ACCEPT, FONTS, IMAGE_TYPES, imagePolys, lithophaneFeature, MESH_TYPES, meshFeature, outlineFeature, outlineSize, stepFileFeatures, svgPolys, textFeature, textPolys } from "./file-import";
import { SharePart } from "./share-part";
import { AiDesigner } from "./ai-designer";
import { SketchBoard } from "./sketch-board";
import type { Value } from "@/lib/workshop/expr";
import { toBinaryStl } from "@/lib/workshop/mesh-export";
import { buildPart } from "@/lib/workshop/kernel-client";
import { forPrinting, hasCompensatedHoles } from "@/lib/workshop/sketch";
import { useHoleComp } from "./hole-comp";
import { wid } from "@/lib/workshop/project";
import { PRINTERS, PRINTER_BY_ID } from "@/lib/workshop/slicer";

type Props = { part: PartDef; onChange: (p: PartDef) => void; result?: EvalResult; error?: string; onSave: (p: PartDef) => void; onPlace: (p: PartDef) => void; onSplit?: (pieces: PartDef[], assemble: boolean) => void };
const TYPE_LABEL: Record<Feature["type"], string> = { box: "Box", hollowBox: "Hollow box (walls)", cylinder: "Cylinder", sphere: "Sphere", cone: "Cone / taper", torus: "Ring (torus)", extrude: "Sketch → extrude", revolve: "Spun profile (lathe)", hole: "Hole", shell: "Hollow out (shell)", mirror: "Mirror", pattern: "Linear pattern", polar: "Circular pattern", mesh: "Imported 3D model", outline: "Outline (text, logo, drawing)" };

/** A filament colour picker: the common spools plus any custom colour. */
export function ColourPicker({ value, onChange, label, allowDefault, testid }: { value?: string; onChange: (c: string | undefined) => void; label: string; allowDefault?: string; testid?: string }) {
  const cur = value?.toLowerCase();
  return <div className="ws-colours" role="group" aria-label={label} data-testid={testid}>
    <span>{label}</span>
    {allowDefault ? <button type="button" className={!cur ? "on" : ""} aria-pressed={!cur} onClick={() => onChange(undefined)} title={allowDefault}>Part colour</button> : null}
    {FILAMENTS.map((f) => <button key={f.hex} type="button" className={"ws-swatch" + (cur === f.hex ? " on" : "")} aria-pressed={cur === f.hex} aria-label={f.name} title={f.name} style={{ background: f.hex }} onClick={() => onChange(f.hex)} />)}
    <label className="ws-swatch ws-swatch-custom" title="Custom colour"><input type="color" value={cur ?? DEFAULT_COLOUR} aria-label={`${label}: custom colour`} onChange={(e) => onChange(e.target.value)} />+</label>
    {cur ? <small>{filamentName(cur)}</small> : null}
  </div>;
}
const asValue = (s: string): Value => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : s);

function ValueInput({ label, value, onChange, testid }: { label: string; value: Value; onChange: (v: Value) => void; testid?: string }) {
  return <label className="ws-val"><span>{label}</span><input value={String(value)} onChange={(e) => onChange(asValue(e.target.value))} data-testid={testid} spellCheck={false} /></label>;
}
function V3Input({ label, value, onChange, names = ["x", "y", "z"], testid }: { label: string; value: V3; onChange: (v: V3) => void; names?: string[]; testid?: string }) {
  return <div className="ws-v3"><span>{label}</span>{[0, 1, 2].map((i) => <input key={i} aria-label={`${label} ${names[i]}`} value={String(value[i])} spellCheck={false} data-testid={testid ? `${testid}-${names[i]}` : undefined}
    onChange={(e) => { const next = [...value] as V3; next[i] = asValue(e.target.value); onChange(next); }} />)}</div>;
}
function AxisSelect({ value, onChange, label = "Axis" }: { value: Axis; onChange: (a: Axis) => void; label?: string }) {
  return <label className="ws-val"><span>{label}</span><select value={value} onChange={(e) => onChange(e.target.value as Axis)}><option value="x">X</option><option value="y">Y</option><option value="z">Z</option></select></label>;
}

function newFeature(type: Feature["type"], earlier: string[]): Feature {
  const id = wid("f");
  switch (type) {
    case "box": return { id, type, size: [20, 20, 5], at: [0, 0, 0], op: "add" };
    case "hollowBox": return { id, type, size: [60, 40, 30], wall: 2, floor: 2, at: [0, 0, 0], op: "add" };
    case "cylinder": return { id, type, d: 10, h: 10, at: [0, 0, 0], axis: "z", op: "add" };
    case "extrude": return { id, type, profile: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 20, r: 4 }, { x: 0, y: 20 }], h: 5, at: [0, 0, 0], op: "add" };
    case "hole": return { id, type, d: 3.4, at: [10, 10, 0], axis: "z" };
    case "mirror": return { id, type, of: earlier.slice(-1), plane: "x", offset: 0 };
    case "pattern": return { id, type, of: earlier.slice(-1), count: 3, step: [10, 0, 0] };
    case "polar": return { id, type, of: earlier.slice(-1), count: 4, center: [0, 0, 0], axis: "z" };
    case "sphere": return { id, type, d: 20, at: [0, 0, 10], op: "add" };
    case "cone": return { id, type, d1: 20, d2: 0, h: 20, at: [0, 0, 0], axis: "z", op: "add" };
    case "torus": return { id, type, d: 30, tube: 6, at: [0, 0, 3], axis: "z", op: "add" };
    case "revolve": return { id, type, profile: [{ x: 0, y: 0 }, { x: 15, y: 0 }, { x: 12, y: 25, r: 3 }, { x: 16, y: 40 }, { x: 0, y: 40 }], at: [0, 0, 0], axis: "z", op: "add" };
    case "shell": return { id, type, wall: 2, openTop: false };
    case "mesh": case "outline": throw new Error("Added with Import a file or Add 3D text.");
  }
}

/** Read a 3D model file into a mesh feature (the kernel checks it is a closed solid when the part is built). */
export const meshFeatureFromFile = meshFeature;

type Pending =
  | { kind: "text"; value: string; font: string; bold: boolean; size: number; h: number }
  | { kind: "svg"; file: File; width: number; h: number }
  | { kind: "image"; file: File; mode: "logo" | "lithophane"; width: number; h: number; threshold: number; invert: boolean; min: number; max: number };

/** Size and fit: does the part fit a printer? Scale it to fit, or cut it into pieces that do. */
function SizeAndFit({ part, result, onChange, onSplit }: { part: PartDef; result?: EvalResult; onChange: (p: PartDef) => void; onSplit?: (pieces: PartDef[], assemble: boolean) => void }) {
  const [printerId, setPrinterId] = useState("generic-large-300");
  const [axis, setAxis] = useState<Axis>("x");
  const [pieces, setPieces] = useState(2);
  const [pegs, setPegs] = useState(true);
  const [assemble, setAssemble] = useState(true);
  // Opens by itself when the part is too big; after that only the learner closes it.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const printer = PRINTER_BY_ID[printerId];
  const scale = part.scale ?? 1;
  const size = result ? result.bbox.max.map((v, i) => v - result.bbox.min[i]) : null;
  const limit = [printer.bed[0], printer.bed[1], printer.height];
  const fits = size ? size.every((v, i) => v <= limit[i]) : true;
  // Largest uniform scale that fits, allowing the part to be turned so its longest side lies on the longest axis.
  const fitScale = size ? Math.min(...[...size].sort((a, b) => b - a).map((v, i) => [...limit].sort((a, b) => b - a)[i] / v)) * scale * 0.98 : 1;
  const ai = axis === "x" ? 0 : axis === "y" ? 1 : 2;
  const need = size ? Math.max(1, Math.ceil(size[ai] / limit[ai])) : 1;
  return <details open={manualOpen ?? !fits} onToggle={(e) => setManualOpen(e.currentTarget.open)} data-testid="size-fit"><summary>Size and fit {!fits ? <small className="pcb-bad">too big for this printer</small> : <small className="pcb-ok">fits</small>}</summary>
    <div className="ws-row">
      <label className="ws-val"><span>Scale (%)</span><input type="number" min={1} max={10000} step={5} value={Math.round(scale * 1000) / 10} onChange={(e) => { const v = Number(e.target.value) / 100; if (v >= 0.01 && v <= 100) onChange({ ...part, scale: v === 1 ? undefined : v }); }} data-testid="part-scale" /></label>
      <label className="ws-val"><span>Check against</span><select value={printerId} onChange={(e) => setPrinterId(e.target.value)} data-testid="fit-printer"><optgroup label="Real printers">{PRINTERS.filter((x) => x.real).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup><optgroup label="Learning printers">{PRINTERS.filter((x) => !x.real).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup></select></label>
    </div>
    {size ? <p className={fits ? "pcb-ok" : "pcb-bad"} data-testid="fit-verdict">{fits ? `Fits: ${size.map((v) => v.toFixed(0)).join(" × ")} mm on a ${limit.join(" × ")} mm printer.` : `${size.map((v) => v.toFixed(0)).join(" × ")} mm is bigger than this printer's ${limit.join(" × ")} mm.`}</p> : null}
    {size && !fits ? <>
      <div className="pcb-row"><button type="button" onClick={() => onChange({ ...part, scale: Math.round(fitScale * 1000) / 1000 })} data-testid="scale-to-fit">Scale to fit ({(fitScale * 100).toFixed(0)} %)</button></div>
      <p className="pcb-muted">Or keep the full size and print it in pieces that you glue together:</p>
      <div className="ws-row">
        <label className="ws-val"><span>Cut along</span><select value={axis} onChange={(e) => { setAxis(e.target.value as Axis); }}><option value="x">X (length)</option><option value="y">Y (width)</option><option value="z">Z (height)</option></select></label>
        <label className="ws-val"><span>Pieces</span><input type="number" min={2} max={20} value={Math.max(pieces, need)} onChange={(e) => setPieces(Math.max(2, Math.min(20, Math.round(Number(e.target.value)) || 2)))} data-testid="split-pieces" /></label>
        <label className="pcb-check"><input type="checkbox" checked={pegs} onChange={(e) => setPegs(e.target.checked)} /> Peg holes to line them up</label>
        <label className="pcb-check"><input type="checkbox" checked={assemble} onChange={(e) => setAssemble(e.target.checked)} data-testid="split-assemble" /> Put them together in the assembly (glued)</label>
      </div>
      {need > 1 ? <p className="pcb-muted">Along {axis.toUpperCase()} it needs at least {need} pieces for this printer; the other sides must fit too.</p> : null}
      <button type="button" disabled={!onSplit || !result} onClick={() => result && onSplit?.(splitPart(part, result.bbox, axis, Math.max(pieces, need), pegs), assemble)} data-testid="split-part">Cut into {Math.max(pieces, need)} pieces</button>
    </> : null}
  </details>;
}

export function PartEditor({ part, onChange, result, error, onSave, onPlace, onSplit }: Props) {
  const [drawing, setDrawing] = useState(false);
  const [importNote, setImportNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const add = (f: Feature) => onChange({ ...part, features: [...part.features, f] });
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setPending(null);
    if (/\.svg$/i.test(file.name)) { setPending({ kind: "svg", file, width: 60, h: 3 }); setImportNote(null); return; }
    if (IMAGE_TYPES.test(file.name)) { setPending({ kind: "image", file, mode: "logo", width: 60, h: 3, threshold: 128, invert: false, min: 0.8, max: 3 }); setImportNote(null); return; }
    if (STEP_TYPES.test(file.name)) {
      setImportNote({ ok: true, text: `Reading ${file.name}… The first STEP file takes longer: the reader is 8 MB.` });
      try {
        const { features, notes } = await stepFileFeatures(file);
        onChange({ ...part, features: [...part.features, ...features] });
        setImportNote({ ok: true, text: `Imported ${file.name}: ${notes.join(" ")}` });
      } catch (e) { setImportNote({ ok: false, text: (e as Error).message }); }
      return;
    }
    if (!MESH_TYPES.test(file.name)) { setImportNote({ ok: false, text: `${file.name}: choose a 3D model (STEP, STL, 3MF, OBJ, GLB, glTF), a drawing (SVG) or a picture (PNG, JPG).` }); return; }
    setImportNote({ ok: true, text: `Reading ${file.name}…` });
    try {
      const { feature, notes } = await meshFeature(file);
      add(feature);
      setImportNote({ ok: true, text: `Imported ${file.name}: ${notes.join(" ")}` });
    } catch (e) { setImportNote({ ok: false, text: (e as Error).message }); }
  };
  const finishPending = async () => {
    if (!pending) return;
    setImportNote({ ok: true, text: "Working…" });
    try {
      if (pending.kind === "text") add(textFeature(pending.value, pending.font, pending.bold, pending.size, pending.h));
      else if (pending.kind === "svg") add(await outlineFeature(pending.file.name, await svgPolys(await pending.file.text(), pending.width), pending.h));
      else if (pending.mode === "logo") add(await outlineFeature(pending.file.name, await imagePolys(pending.file, pending.width, pending.threshold, pending.invert), pending.h));
      else add(await lithophaneFeature(pending.file, { widthMm: pending.width, minMm: pending.min, maxMm: pending.max }));
      setImportNote({ ok: true, text: pending.kind === "image" && pending.mode === "lithophane" ? "Lithophane added. Print it standing up, in white PLA at 100 % infill, and hold it up to a light." : "Added. Change its height, position and colour below." });
      setPending(null);
    } catch (e) { setImportNote({ ok: false, text: (e as Error).message }); }
  };
  const num = (v: string, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
  const setFeature = (i: number, f: Feature) => onChange({ ...part, features: part.features.map((x, j) => (j === i ? f : x)) });
  const moveFeature = (i: number, d: -1 | 1) => { const fs = [...part.features]; const j = i + d; if (j < 0 || j >= fs.length) return; [fs[i], fs[j]] = [fs[j], fs[i]]; onChange({ ...part, features: fs }); };
  const setMount = (i: number, m: Mount) => onChange({ ...part, mounts: part.mounts.map((x, j) => (j === i ? m : x)) });
  const size = result ? result.bbox.max.map((v, i) => v - result.bbox.min[i]) : null;
  const [holeComp] = useHoleComp();
  const downloadStl = async () => {
    if (!result) return;
    // Print file: holes drawn on the drawing board are widened by the hole compensation setting (Project files).
    const comp = hasCompensatedHoles(part) ? holeComp : 0;
    const mesh = comp > 0 ? (await buildPart(forPrinting(part, comp))).mesh : result.mesh;
    const blob = new Blob([toBinaryStl(mesh, part.name) as BlobPart], { type: "model/stl" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${part.name.replace(/[^\w-]+/g, "_") || "part"}${comp > 0 ? `_holes+${comp}` : ""}.stl`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return <div className="pcb-props ws-part-editor" data-testid="part-editor">
    <AiDesigner current={part} onDesign={onChange} defaultOpen={part.features.length <= 1} />
    <div className="ws-draw-it">
      <button type="button" onClick={() => setDrawing(true)} data-testid="open-sketch">✏ {part.sketch?.shapes.length ? "Change the drawing" : "Draw it (2D plan → 3D)"}</button>
      <small className="pcb-muted">{part.sketch?.shapes.length ? `Drawn from ${part.sketch.shapes.length} shape${part.sketch.shapes.length === 1 ? "" : "s"}.` : "Draw outlines, rooms and holes on a plan; the part rises from it."}</small>
    </div>
    {drawing ? <SketchBoard part={part} onClose={() => setDrawing(false)} onDone={(p) => { setDrawing(false); onChange(p); }} /> : null}
    <label className="pcb-field"><span>Part name</span><input value={part.name} onChange={(e) => onChange({ ...part, name: e.target.value.slice(0, 80) })} data-testid="part-name" /></label>
    <label className="pcb-field"><span>Material</span><select value={part.material} onChange={(e) => onChange({ ...part, material: e.target.value as PartDef["material"] })}>{["PLA", "PETG", "ABS", "TPU"].map((m) => <option key={m}>{m}</option>)}</select></label>
    <ColourPicker label="Filament colour" value={part.colour ?? DEFAULT_COLOUR} onChange={(c) => onChange({ ...part, colour: c })} testid="part-colour" />
    {part.source ? <p className="pcb-muted">{part.source}</p> : null}

    <section className="ws-result" aria-live="polite" data-testid="part-result">
      {error ? <p className="pcb-bad" role="alert">{error}</p> : result ? <>
        <p><b>{size!.map((v) => v.toFixed(1)).join(" × ")} mm</b> · {(result.volume / 1000).toFixed(2)} cm³ · {result.watertight ? <span className="pcb-ok">watertight</span> : <span className="pcb-bad">not watertight</span>} · {result.genus} hole{result.genus === 1 ? "" : "s"} through</p>
        {result.regions ? <p data-testid="colour-regions">{result.regions.length} colours: {result.regions.map((r) => <span key={r.colour} className="ws-region"><i style={{ background: r.colour }} />{filamentName(r.colour)} {(r.volume / 1000).toFixed(1)} cm³</span>)}</p> : null}
        {result.regions && result.regions.length > MAX_TOOLS ? <p className="pcb-bad">{result.regions.length} colours: a multi-material printer holds up to {MAX_TOOLS} spools. Use fewer colours.</p> : null}
        {result.warnings.map((w) => <p key={w} className="pcb-warn">{w}</p>)}
      </> : <p className="pcb-muted">Building…</p>}
    </section>

    <SizeAndFit part={part} result={result} onChange={onChange} onSplit={onSplit} />

    <details open><summary>Parameters</summary>
      {part.params.map((p, i) => <div key={i} className="ws-param">
        <input aria-label="Parameter name" value={p.name} onChange={(e) => onChange({ ...part, params: part.params.map((x, j) => (j === i ? { ...x, name: e.target.value.replace(/[^\w]/g, "").slice(0, 30) } : x)) })} />
        <input aria-label={`${p.name} value`} data-testid={`param-${p.name}`} value={String(p.value)} onChange={(e) => onChange({ ...part, params: part.params.map((x, j) => (j === i ? { ...x, value: asValue(e.target.value) } : x)) })} />
        <button type="button" className="kit-clear" aria-label={`Remove ${p.name}`} onClick={() => onChange({ ...part, params: part.params.filter((_, j) => j !== i) })}>✕</button>
        {p.label ? <small className="pcb-muted">{p.label}</small> : null}
      </div>)}
      <button type="button" className="kit-clear" onClick={() => onChange({ ...part, params: [...part.params, { name: `p${part.params.length + 1}`, value: 10 }] })}>+ Parameter</button>
      <p className="pcb-muted">Any value below can be a number (mm) or an expression such as <code>width - 2*wall</code>.</p>
    </details>

    <details open><summary>Features <small>({part.features.length}, applied in order)</small></summary>
      {part.features.map((f, i) => <div key={f.id} className="ws-feature" data-testid={`feature-${f.id}`}>
        <div className="ws-feature-head"><b>{i + 1}. {TYPE_LABEL[f.type]}</b> <code>{f.id}</code>
          <span className="ws-feature-tools"><button type="button" className="kit-clear" onClick={() => moveFeature(i, -1)} aria-label="Move up">↑</button><button type="button" className="kit-clear" onClick={() => moveFeature(i, 1)} aria-label="Move down">↓</button><button type="button" className="kit-clear" onClick={() => onChange({ ...part, features: part.features.filter((_, j) => j !== i) })} aria-label={`Delete ${f.id}`}>✕</button></span></div>
        {"op" in f ? <label className="ws-val"><span>Operation</span><select value={f.op} onChange={(e) => setFeature(i, { ...f, op: e.target.value as "add" | "cut" })}><option value="add">Add material</option><option value="cut">Cut away</option></select></label> : null}
        {"op" in f && f.op === "add" ? <ColourPicker label="Colour" value={f.colour} allowDefault="Prints in the part's colour" onChange={(colour) => setFeature(i, { ...f, colour })} testid={`${f.id}-colour`} /> : null}
        {f.type === "sphere" ? <><div className="ws-row"><ValueInput label="Diameter" value={f.d} onChange={(d) => setFeature(i, { ...f, d })} testid={`${f.id}-d`} /></div><V3Input label="Centre" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} /></> : null}
        {f.type === "cone" ? <><div className="ws-row"><ValueInput label="Base diameter" value={f.d1} onChange={(d1) => setFeature(i, { ...f, d1 })} /><ValueInput label="Top diameter (0 = point)" value={f.d2} onChange={(d2) => setFeature(i, { ...f, d2 })} /><ValueInput label="Height" value={f.h} onChange={(h) => setFeature(i, { ...f, h })} /><AxisSelect value={f.axis} onChange={(axis) => setFeature(i, { ...f, axis })} /></div><V3Input label="Base centre" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} /></> : null}
        {f.type === "torus" ? <><div className="ws-row"><ValueInput label="Ring diameter" value={f.d} onChange={(d) => setFeature(i, { ...f, d })} /><ValueInput label="Thickness" value={f.tube} onChange={(tube) => setFeature(i, { ...f, tube })} /><AxisSelect label="Axis through the hole" value={f.axis} onChange={(axis) => setFeature(i, { ...f, axis })} /></div><V3Input label="Centre" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} /></> : null}
        {f.type === "revolve" ? <>
          <p className="pcb-muted">Half-outline to spin, like a lathe: x is the distance from the axis (radius), y the height. Points in order (x, y, corner radius):</p>
          {f.profile.map((p, k) => <div key={k} className="ws-v3"><span>{k + 1}</span>
            {(["x", "y", "r"] as const).map((c) => <input key={c} aria-label={`Point ${k + 1} ${c}`} value={String(p[c] ?? (c === "r" ? 0 : ""))} onChange={(e) => setFeature(i, { ...f, profile: f.profile.map((q, j) => (j === k ? { ...q, [c]: asValue(e.target.value) } : q)) })} />)}
            <button type="button" className="kit-clear" onClick={() => setFeature(i, { ...f, profile: f.profile.filter((_, j) => j !== k) })} aria-label={`Remove point ${k + 1}`}>✕</button></div>)}
          <button type="button" className="kit-clear" onClick={() => setFeature(i, { ...f, profile: [...f.profile, { x: 0, y: 0 }] })}>+ Point</button>
          <div className="ws-row"><ValueInput label="Spin angle (°)" value={f.degrees ?? 360} onChange={(degrees) => setFeature(i, { ...f, degrees })} /><AxisSelect label="Spin axis" value={f.axis} onChange={(axis) => setFeature(i, { ...f, axis })} /></div><V3Input label="Position" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} />
        </> : null}
        {f.type === "shell" ? <><p className="pcb-muted">Hollows everything above this line in the list, leaving walls this thick. Saves plastic and time on big, closed shapes.</p>
          <div className="ws-row"><ValueInput label="Wall" value={f.wall} onChange={(wall) => setFeature(i, { ...f, wall })} testid={`${f.id}-wall`} /><label className="ws-val"><span>Top</span><select value={f.openTop ? "open" : "closed"} onChange={(e) => setFeature(i, { ...f, openTop: e.target.value === "open" })}><option value="closed">Closed (hollow inside)</option><option value="open">Open (like a cup)</option></select></label></div></> : null}
        {f.type === "box" || f.type === "hollowBox" ? <>
          <V3Input label="Size" value={f.size} onChange={(size) => setFeature(i, { ...f, size })} names={["L", "W", "H"]} testid={`${f.id}-size`} />
          <V3Input label="Position" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} />
          {f.type === "hollowBox" ? <div className="ws-row"><ValueInput label="Wall" value={f.wall} onChange={(wall) => setFeature(i, { ...f, wall })} /><ValueInput label="Floor" value={f.floor} onChange={(floor) => setFeature(i, { ...f, floor })} /></div> : null}
          <div className="ws-row"><label className="ws-val"><span>Vertical edges</span><select value={f.edges?.kind ?? "none"} onChange={(e) => setFeature(i, { ...f, edges: e.target.value === "none" ? undefined : { kind: e.target.value as "fillet" | "chamfer", size: f.edges?.size ?? 2 } })}><option value="none">Sharp</option><option value="fillet">Fillet</option><option value="chamfer">Chamfer</option></select></label>
            {f.edges ? <ValueInput label="Size" value={f.edges.size} onChange={(size) => setFeature(i, { ...f, edges: { ...f.edges!, size } })} /> : null}</div>
        </> : null}
        {f.type === "cylinder" ? <><div className="ws-row"><ValueInput label="Diameter" value={f.d} onChange={(d) => setFeature(i, { ...f, d })} /><ValueInput label="Height" value={f.h} onChange={(h) => setFeature(i, { ...f, h })} /><AxisSelect value={f.axis} onChange={(axis) => setFeature(i, { ...f, axis })} /></div><V3Input label="Position" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} /></> : null}
        {f.type === "hole" ? <><div className="ws-row"><ValueInput label="Diameter" value={f.d} onChange={(d) => setFeature(i, { ...f, d })} testid={`${f.id}-d`} /><AxisSelect value={f.axis} onChange={(axis) => setFeature(i, { ...f, axis })} /><ValueInput label="Depth (empty = through)" value={f.depth ?? ""} onChange={(v) => setFeature(i, v === "" ? { ...f, depth: undefined } : { ...f, depth: v })} /></div><V3Input label="Centre" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} testid={`${f.id}-at`} /></> : null}
        {f.type === "extrude" ? <>
          <p className="pcb-muted">Sketch points (x, y, corner radius), in order:</p>
          {f.profile.map((p, k) => <div key={k} className="ws-v3"><span>{k + 1}</span>
            {(["x", "y", "r"] as const).map((c) => <input key={c} aria-label={`Point ${k + 1} ${c}`} value={String(p[c] ?? (c === "r" ? 0 : ""))} onChange={(e) => setFeature(i, { ...f, profile: f.profile.map((q, j) => (j === k ? { ...q, [c]: asValue(e.target.value) } : q)) })} />)}
            <button type="button" className="kit-clear" onClick={() => setFeature(i, { ...f, profile: f.profile.filter((_, j) => j !== k) })} aria-label={`Remove point ${k + 1}`}>✕</button></div>)}
          <button type="button" className="kit-clear" onClick={() => setFeature(i, { ...f, profile: [...f.profile, { x: 0, y: 0 }] })}>+ Point</button>
          <div className="ws-row"><ValueInput label="Height" value={f.h} onChange={(h) => setFeature(i, { ...f, h })} /></div><V3Input label="Position" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} />
        </> : null}
        {f.type === "outline" ? <>
          <p className="pcb-muted">{f.name}: {outlineSize(f.polys).map((v) => v.toFixed(1)).join(" × ")} mm outline, {f.polys.length} shape{f.polys.length === 1 ? "" : "s"}.</p>
          {f.text ? <div className="ws-text-edit">
            <label className="ws-val"><span>Text</span><textarea rows={2} value={f.text.value} onChange={(e) => setFeature(i, { ...f, text: { ...f.text!, value: e.target.value.slice(0, 200) } })} data-testid={`${f.id}-text`} /></label>
            <div className="ws-row"><label className="ws-val"><span>Font</span><select value={f.text.font} onChange={(e) => setFeature(i, { ...f, text: { ...f.text!, font: e.target.value } })}>{FONTS.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="ws-val"><span>Letter height (mm)</span><input type="number" min={2} max={200} value={f.text.size} onChange={(e) => setFeature(i, { ...f, text: { ...f.text!, size: num(e.target.value, f.text!.size) } })} /></label>
              <label className="pcb-check"><input type="checkbox" checked={f.text.bold} onChange={(e) => setFeature(i, { ...f, text: { ...f.text!, bold: e.target.checked } })} /> Bold</label></div>
            <button type="button" className="kit-clear" onClick={() => { try { const polys = textPolys(f.text!.value, f.text!.font, f.text!.bold, f.text!.size); if (polys.length) setFeature(i, { ...f, polys, name: `Text “${f.text!.value.slice(0, 30)}”` }); } catch (e) { setImportNote({ ok: false, text: (e as Error).message }); } }} data-testid={`${f.id}-update-text`}>Update the 3D text</button>
          </div> : null}
          <div className="ws-row"><ValueInput label="Height (thickness)" value={f.h} onChange={(h) => setFeature(i, { ...f, h })} testid={`${f.id}-h`} /></div>
          <V3Input label="Position" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} />
        </> : null}
        {f.type === "mesh" ? <>
          <p className="pcb-muted">{f.name}: {(f.indices.length / 3).toLocaleString()} triangles. Imported shapes are fixed geometry: move or turn them here, and add holes or cuts with other features.</p>
          <V3Input label="Position" value={f.at} onChange={(at) => setFeature(i, { ...f, at })} testid={`${f.id}-at`} />
          <V3Input label="Rotation (°)" value={f.rot} onChange={(rot) => setFeature(i, { ...f, rot })} testid={`${f.id}-rot`} />
        </> : null}
        {f.type === "mirror" || f.type === "pattern" || f.type === "polar" ? <label className="ws-val"><span>Copies features (ids, comma-separated)</span><input value={f.of.join(", ")} onChange={(e) => setFeature(i, { ...f, of: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} /></label> : null}
        {f.type === "mirror" ? <div className="ws-row"><AxisSelect label="Mirror across" value={f.plane} onChange={(plane) => setFeature(i, { ...f, plane })} /><ValueInput label="Plane at" value={f.offset} onChange={(offset) => setFeature(i, { ...f, offset })} /></div> : null}
        {f.type === "pattern" ? <><ValueInput label="Count" value={f.count} onChange={(count) => setFeature(i, { ...f, count })} /><V3Input label="Step" value={f.step} onChange={(step) => setFeature(i, { ...f, step })} /></> : null}
        {f.type === "polar" ? <><div className="ws-row"><ValueInput label="Count" value={f.count} onChange={(count) => setFeature(i, { ...f, count })} /><AxisSelect value={f.axis} onChange={(axis) => setFeature(i, { ...f, axis })} /></div><V3Input label="Centre" value={f.center} onChange={(center) => setFeature(i, { ...f, center })} /></> : null}
      </div>)}
      <label className="ws-val"><span>Add feature</span><select value="" data-testid="add-feature" onChange={(e) => { if (e.target.value) onChange({ ...part, features: [...part.features, newFeature(e.target.value as Feature["type"], part.features.map((x) => x.id))] }); }}>
        <option value="">Choose…</option>{(Object.keys(TYPE_LABEL) as Feature["type"][]).filter((t) => t !== "mesh").map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></label>
      <div className="pcb-row">
        <label className="pcb-file-open ws-import">Import a file…<input type="file" accept={ACCEPT} data-testid="import-mesh" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void importFile(f); }} /></label>
        <button type="button" className="kit-clear" onClick={() => { setImportNote(null); setPending({ kind: "text", value: "STEMBuild", font: "Arial", bold: true, size: 10, h: 3 }); }} data-testid="add-text">Add 3D text</button>
      </div>
      <p className="pcb-muted">CAD files: STEP. 3D models: STL, 3MF, OBJ, GLB, glTF. Drawings: SVG. Pictures: PNG, JPG (as a logo, or as a lithophane photo).</p>
      {pending ? <div className="ws-pending" data-testid="import-options">
        {pending.kind === "text" ? <>
          <b>3D text</b>
          <label className="ws-val"><span>Text (new line = Enter)</span><textarea rows={2} value={pending.value} onChange={(e) => setPending({ ...pending, value: e.target.value.slice(0, 200) })} data-testid="text-value" /></label>
          <div className="ws-row"><label className="ws-val"><span>Font</span><select value={pending.font} onChange={(e) => setPending({ ...pending, font: e.target.value })} data-testid="text-font">{FONTS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="pcb-check"><input type="checkbox" checked={pending.bold} onChange={(e) => setPending({ ...pending, bold: e.target.checked })} /> Bold</label></div>
          <div className="ws-row"><label className="ws-val"><span>Letter height (mm)</span><input type="number" min={2} max={200} value={pending.size} onChange={(e) => setPending({ ...pending, size: num(e.target.value, pending.size) })} data-testid="text-size" /></label>
            <label className="ws-val"><span>Thickness (mm)</span><input type="number" min={0.4} max={100} step={0.2} value={pending.h} onChange={(e) => setPending({ ...pending, h: num(e.target.value, pending.h) })} /></label></div>
          <p className="pcb-muted">Letters under about 5 mm tall lose detail with a 0.4 mm nozzle. Raised text on a plate: add a box first, then put the text on top of it (position z = the box height).</p>
        </> : pending.kind === "svg" ? <>
          <b>Drawing: {pending.file.name}</b>
          <div className="ws-row"><label className="ws-val"><span>Width (mm)</span><input type="number" min={2} max={1000} value={pending.width} onChange={(e) => setPending({ ...pending, width: num(e.target.value, pending.width) })} data-testid="import-width" /></label>
            <label className="ws-val"><span>Thickness (mm)</span><input type="number" min={0.4} max={200} step={0.2} value={pending.h} onChange={(e) => setPending({ ...pending, h: num(e.target.value, pending.h) })} /></label></div>
        </> : <>
          <b>Picture: {pending.file.name}</b>
          <div className="ws-row" role="group" aria-label="Make it into"><label className="pcb-check"><input type="radio" checked={pending.mode === "logo"} onChange={() => setPending({ ...pending, mode: "logo", width: 60 })} /> Logo / stencil (dark = solid)</label>
            <label className="pcb-check"><input type="radio" checked={pending.mode === "lithophane"} onChange={() => setPending({ ...pending, mode: "lithophane", width: 100 })} data-testid="mode-lithophane" /> Lithophane (photo you hold up to the light)</label></div>
          <div className="ws-row"><label className="ws-val"><span>Width (mm)</span><input type="number" min={5} max={1000} value={pending.width} onChange={(e) => setPending({ ...pending, width: num(e.target.value, pending.width) })} data-testid="import-width" /></label>
            {pending.mode === "logo" ? <><label className="ws-val"><span>Thickness (mm)</span><input type="number" min={0.4} max={200} step={0.2} value={pending.h} onChange={(e) => setPending({ ...pending, h: num(e.target.value, pending.h) })} /></label>
              <label className="ws-val"><span>Darkness threshold (0–255)</span><input type="number" min={1} max={254} value={pending.threshold} onChange={(e) => setPending({ ...pending, threshold: num(e.target.value, pending.threshold) })} /></label>
              <label className="pcb-check"><input type="checkbox" checked={pending.invert} onChange={(e) => setPending({ ...pending, invert: e.target.checked })} /> Invert (light parts solid)</label></>
              : <><label className="ws-val"><span>Thinnest (mm)</span><input type="number" min={0.4} max={5} step={0.1} value={pending.min} onChange={(e) => setPending({ ...pending, min: num(e.target.value, pending.min) })} /></label>
                <label className="ws-val"><span>Thickest (mm)</span><input type="number" min={1} max={10} step={0.1} value={pending.max} onChange={(e) => setPending({ ...pending, max: num(e.target.value, pending.max) })} /></label></>}</div>
        </>}
        <div className="pcb-row"><button type="button" className="pcb-primary" onClick={() => void finishPending()} data-testid="import-add">Add to the part</button><button type="button" onClick={() => setPending(null)}>Cancel</button></div>
      </div> : null}
      {importNote ? <p className={importNote.ok ? "pcb-muted" : "pcb-bad"} role={importNote.ok ? "status" : "alert"} data-testid="import-note">{importNote.text}</p> : null}
      <p className="pcb-muted">Fillets and chamfers apply to vertical edges and sketch corners. Curves are 48-sided (as in any STL).</p>
    </details>

    <details><summary>Mounting points <small>({part.mounts.length})</small></summary>
      {part.mounts.map((m, i) => <div key={m.id} className="ws-feature">
        <div className="ws-row"><label className="ws-val"><span>Name</span><input value={m.name} onChange={(e) => setMount(i, { ...m, name: e.target.value.slice(0, 60) })} /></label>
          <label className="ws-val"><span>Kind</span><select value={m.kind} onChange={(e) => setMount(i, { ...m, kind: e.target.value as Mount["kind"] })}><option value="screw">Screw hole</option><option value="shaft">Shaft</option><option value="hinge">Hinge axis</option><option value="surface">Mounting face</option></select></label>
          <button type="button" className="kit-clear" onClick={() => onChange({ ...part, mounts: part.mounts.filter((_, j) => j !== i) })} aria-label={`Remove ${m.name}`}>✕</button></div>
        <V3Input label="At" value={m.at} onChange={(at) => setMount(i, { ...m, at })} />
        <div className="ws-row"><AxisSelect value={m.axis} onChange={(axis) => setMount(i, { ...m, axis })} /><ValueInput label="Diameter" value={m.d ?? ""} onChange={(d) => setMount(i, { ...m, d: d === "" ? undefined : d })} /></div>
      </div>)}
      <button type="button" className="kit-clear" onClick={() => onChange({ ...part, mounts: [...part.mounts, { id: wid("m"), name: `Mount ${part.mounts.length + 1}`, kind: "screw", at: [0, 0, 0], axis: "z", d: 3.4 }] })}>+ Mounting point</button>
      <p className="pcb-muted">Mounting points are what the fit check lines up with other parts&apos; holes in the assembly.</p>
    </details>

    <div className="pcb-row">
      <button type="button" className="pcb-primary" disabled={!result} onClick={() => onSave(part)} data-testid="save-part">Save to My Parts</button>
      <button type="button" disabled={!result} onClick={() => onPlace(part)} data-testid="place-part">Place in assembly</button>
      <button type="button" disabled={!result} onClick={() => { downloadStl().catch(() => undefined); }}>Download STL</button>
      <SharePart part={part} />
    </div>
  </div>;
}
