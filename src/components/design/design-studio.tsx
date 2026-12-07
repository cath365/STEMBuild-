"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SketchCanvas, type SketchTool } from "@/components/design/sketch-canvas";
import { DesignViewer } from "@/components/design/design-viewer";
import { mirrorX, mirrorY, type Symmetry } from "@/lib/design/geometry";
import { offsetShape, shapeLoop, transformShape, type Shape } from "@/lib/design/sketch";
import { checkWatertight, meshBounds, scaleMesh, triangleCount, type Mesh } from "@/lib/design/mesh";
import { checkDesign, mountingHoleShapes, PARTS, partById, placePart, type PartCategory, type PlacedPart, type Purpose } from "@/lib/design/engineering";
import { analysePrint, bestOrientation, MATERIALS, orientMesh, ORIENTATIONS, PRINTERS, type Finding } from "@/lib/design/print";
import { JOBS, materialFit, printerName, recommendPrinters, type Job, type Material, type PrinterProfile } from "@/lib/design/printers";
import { PrintSimulator } from "@/components/design/print-simulator";
import { buildDesign, deleteSavedDesign, isDesign, loadSavedDesigns, saveDesign, TEMPLATES, type Design } from "@/lib/design/design";
import { importModelFile, MAX_MODEL_BYTES, write3mf, writeStl } from "@/lib/design/model-files";

type Step = "sketch" | "parts" | "check" | "print";
const STEPS: { id: Step; label: string }[] = [
  { id: "sketch", label: "1 Sketch" },
  { id: "parts", label: "2 Parts & 3D" },
  { id: "check", label: "3 Engineering check" },
  { id: "print", label: "4 Print" },
];

const TOOLS: { id: SketchTool; label: string; hint: string }[] = [
  { id: "select", label: "Select / move", hint: "Click a shape to select it, drag to move it or its points." },
  { id: "spline", label: "Spline (smooth)", hint: "Click points; the curve flows smoothly through them." },
  { id: "line", label: "Lines", hint: "Click corner points of a straight-edged outline." },
  { id: "rect", label: "Rectangle", hint: "Drag from one corner to the opposite corner." },
  { id: "circle", label: "Circle", hint: "Drag from the centre outward. Small circles inside a part become holes." },
  { id: "polygon", label: "Polygon", hint: "Drag from the centre outward." },
];

const CATEGORY_LABEL: Record<PartCategory, string> = { motor: "Motors", prop: "Propellers", controller: "Controllers", esc: "Speed controllers", battery: "Batteries", sensor: "Sensors & cameras", driver: "Motor drivers", wheel: "Wheels", other: "Other" };

function download(name: string, data: Uint8Array | string, type: string) {
  const blob = new Blob([typeof data === "string" ? data : (data as BlobPart)], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const fileSafe = (name: string) => name.trim().replace(/[^a-zA-Z0-9-_ ]/g, "").replace(/\s+/g, "-").toLowerCase() || "design";

const TECH_LABEL = { FDM: "Filament (FDM)", RESIN: "Resin (MSLA)", SLS: "Nylon powder (SLS)" } as const;
const KINEMATICS_LABEL: Record<PrinterProfile["kinematics"], string> = { bedslinger: "Bed-slinger", corexy: "Core-XY", gantry: "Large-format gantry", msla: "Resin vat", sls: "Laser powder bed" };
const ENCLOSURE_LABEL = { open: "Open frame", enclosed: "Enclosed", heated: "Heated chamber" } as const;

/** Keep the chosen material if this printer can use it; otherwise the first material it prints well. */
function materialFor(printer: PrinterProfile, wanted: string): Material {
  const current = MATERIALS.find((m) => m.id === wanted);
  if (current && materialFit(printer, current).severity !== "fail") return current;
  const own = MATERIALS.filter((m) => m.technology === printer.technology);
  return own.find((m) => materialFit(printer, m).severity === "ok") ?? own[0];
}

function FindingList({ findings }: { findings: Finding[] }) {
  if (!findings.length) return null;
  return <ul className="ds-findings">{findings.map((f, i) => <li key={i} className={`ds-finding is-${f.severity}`}>
    <span className="ds-finding-mark" aria-hidden>{f.severity === "ok" ? "✓" : f.severity === "warn" ? "!" : "✕"}</span>
    <div><strong>{f.title}</strong><p>{f.detail}</p></div>
    <span className="sr-only">{f.severity === "ok" ? "Passed" : f.severity === "warn" ? "Warning" : "Problem"}</span>
  </li>)}</ul>;
}

export function DesignStudio() {
  // This component only renders in the browser (see design-studio-loader), so storage is readable here.
  const [saved, setSaved] = useState<Design[]>(() => loadSavedDesigns());
  const [design, setDesign] = useState<Design>(() => loadSavedDesigns()[0] ?? TEMPLATES[0].make());
  const [step, setStep] = useState<Step>("sketch");
  const [tool, setTool] = useState<SketchTool>("select");
  const [symmetry, setSymmetry] = useState<Symmetry>("none");
  const [snap, setSnap] = useState(true);
  const [sides, setSides] = useState(6);
  const [offsetMm, setOffsetMm] = useState(3);
  const [selectedShape, setSelectedShape] = useState<string | null>(null);
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [printSource, setPrintSource] = useState<"design" | "import">("design");
  const [imported, setImported] = useState<{ name: string; mesh: Mesh; note?: string } | null>(null);
  const [importScale, setImportScale] = useState(1);
  const [importing, setImporting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTech, setPickerTech] = useState<"ALL" | "FDM" | "RESIN" | "SLS">("ALL");
  const [printTab, setPrintTab] = useState<"check" | "material" | "machine" | "send">("check");
  const history = useRef<{ past: Design[]; future: Design[] }>({ past: [], future: [] });
  const [canUndo, setCanUndo] = useState({ undo: false, redo: false });
  const syncHistory = () => setCanUndo({ undo: history.current.past.length > 0, redo: history.current.future.length > 0 });
  // Autosave shortly after each change.
  useEffect(() => {
    const t = setTimeout(() => { try { setSaved(saveDesign(design)); } catch { setMessage("This browser's storage is full, so the design was not saved. Export it as a file instead."); } }, 700);
    return () => clearTimeout(t);
  }, [design]);

  function commit(next: Design) {
    history.current.past = [...history.current.past.slice(-49), design];
    history.current.future = [];
    setDesign(next);
    syncHistory();
  }
  const live = (next: Design) => setDesign(next);
  function undo() { const prev = history.current.past.pop(); if (prev) { history.current.future.push(design); setDesign(prev); } syncHistory(); }
  function redo() { const next = history.current.future.pop(); if (next) { history.current.past.push(design); setDesign(next); } syncHistory(); }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
      if (e.key === "Delete" || (e.key === "Backspace" && tool === "select")) {
        if (step === "sketch" && selectedShape) { commit({ ...design, shapes: design.shapes.filter((s) => s.id !== selectedShape) }); setSelectedShape(null); }
        if (step === "parts" && selectedPart) { commit({ ...design, parts: design.parts.filter((p) => p.uid !== selectedPart) }); setSelectedPart(null); }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ----- derived engineering data -----
  const built = useMemo(() => buildDesign(design), [design]);
  const problemShapes = useMemo(() => new Set(built.problems.flatMap((p) => (p.shapeId ? [p.shapeId] : []))), [built]);
  const printSettings = design.print;
  const printer = PRINTERS.find((p) => p.id === printSettings.printerId) ?? PRINTERS.find((p) => p.id === "bambu-a1") ?? PRINTERS[0];
  const material = MATERIALS.find((m) => m.id === printSettings.materialId && m.technology === printer.technology) ?? materialFor(printer, printSettings.materialId);
  const fit = materialFit(printer, material);
  const job = (JOBS.some((j) => j.id === printSettings.job) ? printSettings.job : "everyday") as Job;
  const colours = Math.max(1, Math.min(16, Math.round(printSettings.colours ?? 1)));
  const frameReport = useMemo(() => (built.mesh ? analysePrint(orientMesh(built.mesh, "as-is"), printSettings) : null), [built, printSettings]);
  const strengthMPa = material.printedStrengthMPa;
  // The React Compiler memoizes this; it only reruns when its inputs change.
  const engineering = checkDesign({
    purpose: design.purpose, profiles: built.profiles, thicknessMm: design.solid.mode === "extrude" ? design.solid.thicknessMm : 3,
    frameMassG: frameReport?.grams ?? 0, frameStrengthMPa: strengthMPa, narrowestMm: built.narrowestMm, parts: design.parts,
  });

  const sourceMesh = useMemo(() => (printSource === "import" ? (imported ? scaleMesh(imported.mesh, importScale) : null) : built.mesh), [printSource, imported, importScale, built.mesh]);
  const printMesh = useMemo(() => (sourceMesh ? orientMesh(sourceMesh, printSettings.orientationId, printSettings.spin) : null), [sourceMesh, printSettings.orientationId, printSettings.spin]);
  const printReport = useMemo(() => (printMesh ? analysePrint(printMesh, printSettings, printSource === "design" ? built.narrowestMm : undefined) : null), [printMesh, printSettings, printSource, built.narrowestMm]);

  const selected = design.shapes.find((s) => s.id === selectedShape) ?? null;
  const selectedPlaced = design.parts.find((p) => p.uid === selectedPart) ?? null;
  const selectedSpec = selectedPlaced ? partById(selectedPlaced.partId) ?? null : null;
  const updatePart = (uid: string, patch: Partial<PlacedPart>) => commit({ ...design, parts: design.parts.map((p) => (p.uid === uid ? { ...p, ...patch } : p)) });
  const setPrint = (patch: Partial<Design["print"]>) => commit({ ...design, print: { ...design.print, ...patch } });
  function choosePrinter(p: PrinterProfile, materialId = printSettings.materialId) {
    const layerHeight = p.layerHeights.includes(printSettings.layerHeight) ? printSettings.layerHeight : p.layerHeights[Math.min(1, p.layerHeights.length - 1)];
    setPrint({ printerId: p.id, materialId: materialFor(p, materialId).id, layerHeight });
  }
  const partSize = printReport?.size ?? null;
  const recommendations = recommendPrinters(job, partSize, colours);
  const best = recommendations.filter((r) => r.problems.length === 0).slice(0, 3);
  /** Does the part, as it lies now, fit this machine? (Turning it on the bed is allowed.) */
  const fitOn = (p: PrinterProfile): { severity: "ok" | "warn" | "fail"; label: string } | null => {
    if (!partSize) return null;
    const [w, d, h] = partSize, [bx, by, bz] = p.volume;
    if (h <= bz && ((w <= bx && d <= by) || (d <= bx && w <= by))) return { severity: "ok", label: "Your part fits" };
    const part = [...partSize].sort((x, y) => y - x), vol = [...p.volume].sort((x, y) => y - x);
    return part.every((n, i) => n <= vol[i]) ? { severity: "warn", label: "Fits only on its side" } : { severity: "fail", label: "Too big for this machine" };
  };

  function newFromTemplate(id: string) {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    commit(t.make());
    setSelectedShape(null); setSelectedPart(null); setStep("sketch");
  }

  function addPart(partId: string) {
    const spec = partById(partId)!;
    let at = { x: 0, y: 0 };
    if (spec.category === "prop") {
      const free = design.parts.find((m) => partById(m.partId)?.category === "motor" && !design.parts.some((p) => partById(p.partId)?.category === "prop" && p.x === m.x && p.y === m.y));
      if (free) at = { x: free.x, y: free.y };
    }
    const placed = placePart(partId, at);
    commit({ ...design, parts: [...design.parts, placed] });
    setSelectedPart(placed.uid);
  }

  function cutMountingHoles() {
    const holes = mountingHoleShapes(design.parts);
    const existing = design.shapes.filter((s) => s.kind === "circle");
    const fresh = holes.filter((h) => h.kind === "circle" && !existing.some((e) => e.kind === "circle" && Math.hypot(e.center.x - h.center.x, e.center.y - h.center.y) < 0.5));
    if (!fresh.length) { setMessage("The mounting holes are already in the frame, or no placed part has mounting holes."); return; }
    commit({ ...design, shapes: [...design.shapes, ...fresh] });
    setMessage(`${fresh.length} mounting holes cut into the frame. Check them in the Sketch step.`);
  }

  async function onImportFile(file: File) {
    setImporting(true); setMessage(null);
    try {
      if (file.size > MAX_MODEL_BYTES) throw new Error("This file is larger than 60 MB. Simplify the model before importing.");
      const model = await importModelFile(file.name, new Uint8Array(await file.arrayBuffer()));
      const size = meshBounds(model.mesh).size;
      const tiny = Math.max(...size) < 5;
      setImported({ name: model.name, mesh: model.mesh, note: tiny ? `The model is only ${Math.max(...size).toFixed(2)} units across. It was probably saved in centimetres, inches or metres. Use the size buttons below.` : model.unitNote });
      setImportScale(1);
      setPrintSource("import");
      setPrint({ orientationId: "as-is", spin: 0 });
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setImporting(false);
    }
  }

  async function onImportDesign(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      if (!isDesign(parsed)) throw new Error();
      commit({ ...parsed, updatedAt: new Date().toISOString() });
      setStep("sketch");
    } catch {
      setMessage("That file is not a STEMBuild design file (.stembuild.json).");
    }
  }

  const purposeParts = PARTS.filter((p) => design.purpose === "part" ? true : p.use.includes(design.purpose as "drone" | "rover"));
  const grouped = purposeParts.reduce<Record<string, typeof PARTS>>((acc, p) => { (acc[p.category] ??= []).push(p); return acc; }, {});
  const fails = engineering.findings.filter((f) => f.severity === "fail").length;
  const warns = engineering.findings.filter((f) => f.severity === "warn").length;

  return <div className="ds-root">
    <div className="ds-topbar">
      <label className="ds-name"><span className="sr-only">Design name</span>
        <input className="input" value={design.name} maxLength={80} onChange={(e) => live({ ...design, name: e.target.value })} onBlur={() => commit(design)} />
      </label>
      <select className="select" value="" onChange={(e) => { newFromTemplate(e.target.value); e.target.value = ""; }} aria-label="Start a new design from a template">
        <option value="" disabled>New design…</option>
        {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <select className="select" value="" onChange={(e) => { const d = saved.find((x) => x.id === e.target.value); if (d) { commit(d); setStep("sketch"); } e.target.value = ""; }} aria-label="Open a saved design">
        <option value="" disabled>Open saved ({saved.length})…</option>
        {saved.map((d) => <option key={d.id} value={d.id}>{d.name} · {new Date(d.updatedAt).toLocaleDateString()}</option>)}
      </select>
      <div className="ds-topbar-actions">
        <button type="button" className="btn btn-sm" onClick={undo} disabled={!canUndo.undo} title="Undo (Ctrl+Z)">Undo</button>
        <button type="button" className="btn btn-sm" onClick={redo} disabled={!canUndo.redo} title="Redo (Ctrl+Y)">Redo</button>
        <button type="button" className="btn btn-sm" onClick={() => download(`${fileSafe(design.name)}.stembuild.json`, JSON.stringify(design, null, 1), "application/json")}>Save as file</button>
        <label className="btn btn-sm">Open file<input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImportDesign(f); e.target.value = ""; }} /></label>
        <button type="button" className="btn btn-sm" onClick={() => { if (confirm(`Delete "${design.name}" from this device?`)) { setSaved(deleteSavedDesign(design.id)); commit(TEMPLATES[3].make()); } }}>Delete</button>
      </div>
    </div>
    <p className="small muted ds-saved-note">Designs save automatically in this browser. Use “Save as file” to keep a copy or move it to another device.</p>

    <nav className="ds-steps" aria-label="Design steps">
      {STEPS.map((s) => <button key={s.id} type="button" aria-current={step === s.id ? "step" : undefined} className={step === s.id ? "is-active" : ""} onClick={() => setStep(s.id)}>
        {s.label}{s.id === "check" && (fails || warns) ? <span className={`ds-step-badge ${fails ? "is-fail" : "is-warn"}`}>{fails || warns}</span> : null}
      </button>)}
    </nav>

    {message && <div className="ds-message" role="status"><span>{message}</span><button type="button" className="btn btn-sm" onClick={() => setMessage(null)}>Dismiss</button></div>}

    {step === "sketch" && <div className="ds-layout">
      <div className="ds-toolbar" role="toolbar" aria-label="Drawing tools">
        {TOOLS.map((t) => <button key={t.id} type="button" className={`btn btn-sm${tool === t.id ? " btn-primary" : ""}`} aria-pressed={tool === t.id} title={t.hint} onClick={() => setTool(t.id)}>{t.label}</button>)}
      </div>
      <div className="ds-main">
        <SketchCanvas layer="sketch" shapes={design.shapes} profiles={built.profiles} parts={design.parts} tool={tool} symmetry={symmetry} snap={snap} polygonSides={sides}
          selectedShape={selectedShape} selectedPart={selectedPart} problemShapes={problemShapes}
          onShapes={(shapes, c) => (c ? commit : live)({ ...design, shapes })} onParts={(parts, c) => (c ? commit : live)({ ...design, parts })}
          onSelectShape={setSelectedShape} onSelectPart={setSelectedPart} onToolDone={() => setTool("select")} />
        <p className="small muted">{TOOLS.find((t) => t.id === tool)?.hint} Grey fill shows what will become solid; a shape drawn inside another becomes a hole.</p>
      </div>
      <aside className="ds-side">
        <section className="ds-panel">
          <h3>Drawing aids</h3>
          <div className="field"><label htmlFor="ds-sym">Symmetry</label>
            <select id="ds-sym" className="select" value={symmetry} onChange={(e) => setSymmetry(e.target.value as Symmetry)}>
              <option value="none">Off: draw the whole outline</option>
              <option value="mirror">Mirror: draw the right half</option>
              <option value="quad">4-way: draw the top-right quarter</option>
            </select>
          </div>
          {symmetry !== "none" && <p className="small muted">{symmetry === "quad" ? "Start near the horizontal centre line, curve out to where the arm ends, and finish near the vertical line. The other three quarters are mirrored for you, like the drone frame." : "Start near the bottom of the vertical centre line and finish near its top. The left half is mirrored."}</p>}
          <label className="ds-check"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap to 1 mm grid</label>
          {tool === "polygon" && <div className="field"><label htmlFor="ds-sides">Polygon sides</label><input id="ds-sides" className="input" type="number" min={3} max={24} value={sides} onChange={(e) => setSides(Math.min(24, Math.max(3, Number(e.target.value) || 6)))} /></div>}
        </section>

        {selected && <section className="ds-panel">
          <h3>Selected shape</h3>
          <ShapeEditor shape={selected} onChange={(s) => commit({ ...design, shapes: design.shapes.map((x) => (x.id === s.id ? s : x)) })} />
          <div className="ds-row">
            <button type="button" className="btn btn-sm" onClick={() => { const c = transformShape(selected, mirrorX); commit({ ...design, shapes: [...design.shapes, c] }); setSelectedShape(c.id); }}>Mirror copy ↔</button>
            <button type="button" className="btn btn-sm" onClick={() => { const c = transformShape(selected, mirrorY); commit({ ...design, shapes: [...design.shapes, c] }); setSelectedShape(c.id); }}>Mirror copy ↕</button>
            <button type="button" className="btn btn-sm" onClick={() => { const c = transformShape(selected, (p) => ({ x: p.x + 10, y: p.y - 10 })); commit({ ...design, shapes: [...design.shapes, c] }); setSelectedShape(c.id); }}>Duplicate</button>
          </div>
          <div className="field"><label htmlFor="ds-offset">Offset edge (mm)</label>
            <div className="ds-row"><input id="ds-offset" className="input" type="number" step={0.5} min={0.5} max={100} value={offsetMm} onChange={(e) => setOffsetMm(Math.max(0.5, Number(e.target.value) || 1))} />
              <button type="button" className="btn btn-sm" onClick={() => { const o = offsetShape(selected, offsetMm); if (!o) setMessage("That offset would make the outline cross itself."); else commit({ ...design, shapes: [...design.shapes, o] }); }}>Outside</button>
              <button type="button" className="btn btn-sm" onClick={() => { const o = offsetShape(selected, -offsetMm); if (!o) setMessage("That offset is too large for this shape: the outline would cross itself or vanish. Use a smaller distance."); else commit({ ...design, shapes: [...design.shapes, o] }); }}>Inside</button>
            </div>
            <p className="small muted">An inside offset turns a solid plate into a frame with a {offsetMm} mm rim.</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => { commit({ ...design, shapes: design.shapes.filter((s) => s.id !== selected.id) }); setSelectedShape(null); }}>Delete shape</button>
        </section>}

        <section className="ds-panel">
          <h3>Make it 3D</h3>
          <div className="ds-row" role="radiogroup" aria-label="How the sketch becomes a solid">
            <label className="ds-check"><input type="radio" name="ds-mode" checked={design.solid.mode === "extrude"} onChange={() => commit({ ...design, solid: { mode: "extrude", thicknessMm: design.solid.thicknessMm || 4 } })} /> Extrude (plate)</label>
            <label className="ds-check"><input type="radio" name="ds-mode" checked={design.solid.mode === "revolve"} onChange={() => commit({ ...design, solid: { ...design.solid, mode: "revolve" } })} /> Revolve (spin)</label>
          </div>
          {design.solid.mode === "extrude"
            ? <div className="field"><label htmlFor="ds-thick">Thickness: {design.solid.thicknessMm} mm</label><input id="ds-thick" type="range" min={1} max={60} step={0.5} value={design.solid.thicknessMm} onChange={(e) => live({ ...design, solid: { ...design.solid, thicknessMm: Number(e.target.value) } })} onPointerUp={() => commit(design)} onKeyUp={() => commit(design)} /></div>
            : <p className="small muted">The outline spins around the vertical centre line, like a potter&apos;s wheel. Draw it on the right of the line: its distance from the line becomes the radius.</p>}
        </section>

        <section className="ds-panel">
          <h3>Sketch status</h3>
          {built.problems.length ? <ul className="ds-findings">{built.problems.map((p, i) => <li key={i} className="ds-finding is-fail"><span className="ds-finding-mark" aria-hidden>✕</span><div><p>{p.message}</p></div></li>)}</ul>
            : built.profiles.length ? <p className="small">✓ {built.profiles.length} solid region{built.profiles.length === 1 ? "" : "s"}, {built.profiles.reduce((n, p) => n + p.holes.length, 0)} hole{built.profiles.reduce((n, p) => n + p.holes.length, 0) === 1 ? "" : "s"}. Narrowest section {Number.isFinite(built.narrowestMm) ? `${built.narrowestMm.toFixed(1)} mm` : "—"}.</p>
            : <p className="small muted">Draw a closed shape to start.</p>}
          <button type="button" className="btn btn-primary btn-sm" disabled={!built.mesh} onClick={() => setStep("parts")}>Next: add parts →</button>
        </section>
      </aside>
    </div>}

    {step === "parts" && <div className="ds-layout ds-layout-parts">
      <aside className="ds-palette">
        <div className="field"><label htmlFor="ds-purpose">What are you building?</label>
          <select id="ds-purpose" className="select" value={design.purpose} onChange={(e) => commit({ ...design, purpose: e.target.value as Purpose })}>
            <option value="drone">Drone (multirotor)</option>
            <option value="rover">Rover / wheeled robot</option>
            <option value="part">Just a part (fit checks only)</option>
          </select>
        </div>
        {Object.entries(grouped).map(([cat, list]) => <details key={cat} open={["motor", "prop", "battery", "controller"].includes(cat)}>
          <summary>{CATEGORY_LABEL[cat as PartCategory]}</summary>
          {list.map((p) => <button key={p.id} type="button" className="ds-part-btn" onClick={() => addPart(p.id)}>
            <span className="ds-swatch" style={{ background: p.color }} aria-hidden /> <span>{p.name}<small>{p.massG} g</small></span>
          </button>)}
        </details>)}
      </aside>
      <div className="ds-main">
        <div className="ds-split">
          <div>
            <h3 className="ds-h">Top view: drag parts into place</h3>
            <SketchCanvas layer="parts" shapes={design.shapes} profiles={built.profiles} parts={design.parts} tool="select" symmetry="none" snap={snap} polygonSides={sides}
              selectedShape={null} selectedPart={selectedPart} problemShapes={problemShapes} centreOfMass={engineering.centreOfMass}
              onShapes={(shapes, c) => (c ? commit : live)({ ...design, shapes })} onParts={(parts, c) => (c ? commit : live)({ ...design, parts })}
              onSelectShape={() => undefined} onSelectPart={setSelectedPart} onToolDone={() => undefined} />
            <p className="small muted">The crosshair marks the centre of mass. Propellers snap onto motors.</p>
          </div>
          <div>
            <h3 className="ds-h">3D view</h3>
            <DesignViewer mesh={built.mesh} parts={design.parts} plateTop={design.solid.mode === "extrude" ? design.solid.thicknessMm : 0} label="3D view of the frame with its parts" />
          </div>
        </div>
      </div>
      <aside className="ds-side">
        {selectedPlaced && selectedSpec && <section className="ds-panel">
          <h3>{selectedSpec.name}</h3>
          <p className="small muted">{selectedSpec.massG} g · {selectedSpec.w} × {selectedSpec.d} × {selectedSpec.h} mm{selectedSpec.note ? ` · ${selectedSpec.note}` : ""}</p>
          <div className="ds-row">
            <label className="field">X mm<input className="input" type="number" value={selectedPlaced.x} onChange={(e) => updatePart(selectedPlaced.uid, { x: Number(e.target.value) || 0 })} /></label>
            <label className="field">Y mm<input className="input" type="number" value={selectedPlaced.y} onChange={(e) => updatePart(selectedPlaced.uid, { y: Number(e.target.value) || 0 })} /></label>
          </div>
          <div className="ds-row">
            {selectedSpec.shape === "rect" && <button type="button" className="btn btn-sm" onClick={() => updatePart(selectedPlaced.uid, { rotation: (selectedPlaced.rotation + 90) % 360 })}>Turn 90°</button>}
            {selectedSpec.shape === "rect" && <button type="button" className="btn btn-sm" onClick={() => updatePart(selectedPlaced.uid, { rotation: (selectedPlaced.rotation + 45) % 360 })}>Turn 45°</button>}
            <button type="button" className="btn btn-sm" onClick={() => { commit({ ...design, parts: design.parts.filter((p) => p.uid !== selectedPlaced.uid) }); setSelectedPart(null); }}>Remove</button>
          </div>
        </section>}
        <section className="ds-panel">
          <h3>Live numbers</h3>
          <dl className="ds-metrics">{engineering.metrics.map((m) => <div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd>{m.hint && <dd className="small muted">{m.hint}</dd>}</div>)}</dl>
          <button type="button" className="btn btn-sm" onClick={cutMountingHoles}>Cut mounting holes into the frame</button>
          <p className="small muted">Adds the screw holes for motors, the electronics stack and boards to your sketch.</p>
        </section>
        <section className="ds-panel">
          <h3>Engineering check</h3>
          <p className="small">{fails ? `✕ ${fails} problem${fails === 1 ? "" : "s"}` : "✓ No blocking problems"}{warns ? ` · ${warns} warning${warns === 1 ? "" : "s"}` : ""}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep("check")}>See the full check →</button>
        </section>
      </aside>
    </div>}

    {step === "check" && <div className="ds-check-layout">
      <section className="ds-panel">
        <h2>Will it work?</h2>
        <p className="muted">STEMBuild checks the design the way an engineer would before buying parts: does everything fit, is it balanced, is it strong enough, and do the motor, battery and controller match. Figures use typical data for each part and simple physics, so treat them as good estimates and test the real build carefully.</p>
        <dl className="ds-metrics ds-metrics-wide">{engineering.metrics.map((m) => <div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd>{m.hint && <dd className="small muted">{m.hint}</dd>}</div>)}</dl>
        <FindingList findings={engineering.findings} />
        <div className="ds-row" style={{ marginTop: 16 }}>
          <button type="button" className="btn btn-sm" onClick={() => setStep("parts")}>← Adjust parts</button>
          <button type="button" className="btn btn-sm" onClick={() => setStep("sketch")}>← Change the frame</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setPrintSource("design"); setStep("print"); }}>Next: prepare to print →</button>
        </div>
      </section>
      <section className="ds-panel">
        <h3>How the frame affects the result</h3>
        <ul className="small ds-explain">
          <li><strong>Weight</strong> comes from the frame volume, the material ({material.name}, {material.density} g/cm³) and the infill you choose in Print ({printSettings.infillPercent}%).</li>
          <li><strong>Strength</strong> uses the narrowest section of your outline and the plate thickness. Doubling thickness makes an arm about four times stiffer; doubling width only twice.</li>
          <li><strong>Balance</strong> compares the centre of mass (crosshair in the top view) with the centre of the motors.</li>
        </ul>
      </section>
    </div>}

    {step === "print" && <div className="ds-print">
      <section className="ds-panel ds-print-bar">
        <div className="ds-bar-item">
          <span className="ds-bar-label">Print</span>
          <div className="ds-seg" role="radiogroup" aria-label="Model to print">
            <button type="button" role="radio" aria-checked={printSource === "design"} className={printSource === "design" ? "is-on" : ""} onClick={() => setPrintSource("design")}>This design</button>
            <button type="button" role="radio" aria-checked={printSource === "import"} className={printSource === "import" ? "is-on" : ""} onClick={() => setPrintSource("import")}>A file</button>
          </div>
        </div>
        <div className="ds-bar-item ds-bar-job">
          <label className="ds-bar-label" htmlFor="ds-job">What are you printing?</label>
          <select id="ds-job" className="select" value={job} onChange={(e) => setPrint({ job: e.target.value })}>
            {JOBS.map((j) => <option key={j.id} value={j.id} title={j.hint}>{j.label}</option>)}
          </select>
        </div>
        {(job === "colour" || printer.maxColours > 1) && <div className="ds-bar-item ds-bar-colours">
          <label className="ds-bar-label" htmlFor="ds-colours">Colours</label>
          <input id="ds-colours" className="input" type="number" min={1} max={16} value={colours} onChange={(e) => setPrint({ colours: Math.max(1, Math.min(16, Number(e.target.value) || 1)) })} />
        </div>}
        <div className="ds-bar-item ds-bar-machine">
          <span className="ds-bar-label">Machine</span>
          <strong>{printerName(printer)}</strong>
          <span className="small muted">{TECH_LABEL[printer.technology]} · {KINEMATICS_LABEL[printer.kinematics]} · {printer.volume.map((n) => Math.round(n)).join(" × ")} mm</span>
        </div>
        <button type="button" className="btn btn-primary ds-bar-choose" aria-expanded={pickerOpen} aria-controls="ds-picker" onClick={() => setPickerOpen(!pickerOpen)}>{pickerOpen ? "Close" : "Choose machine"}</button>
      </section>

      {printSource === "import" && <section className="ds-panel ds-import">
        <label className="btn btn-sm btn-primary">{importing ? "Reading…" : imported ? "Choose another file" : "Choose STL, OBJ or 3MF"}<input type="file" accept=".stl,.obj,.3mf" hidden disabled={importing} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImportFile(f); e.target.value = ""; }} /></label>
        {imported ? <>
          <span className="small"><strong>{imported.name}</strong> · {triangleCount(imported.mesh).toLocaleString()} triangles</span>
          <div className="ds-seg" aria-label="Fix the model size">
            {[[1, "As is"], [10, "cm → mm"], [25.4, "in → mm"], [1000, "m → mm"]].map(([k, l]) => <button key={String(k)} type="button" className={importScale === k ? "is-on" : ""} onClick={() => setImportScale(Number(k))}>{l}</button>)}
          </div>
          <label className="ds-inline-field">Scale %<input className="input" type="number" min={1} max={10000} value={Math.round(importScale * 100)} onChange={(e) => setImportScale(Math.max(0.01, (Number(e.target.value) || 100) / 100))} /></label>
          {imported.note && <p className="small ds-note">{imported.note}</p>}
        </> : <span className="small muted">Files stay on this device; nothing is uploaded. Export CAD files (STEP, Fusion, SolidWorks) as STL or 3MF first.</span>}
      </section>}

      {pickerOpen && <section id="ds-picker" className="ds-panel ds-picker" aria-label="Choose a machine">
        <div className="ds-picker-head">
          <h3>Choose your machine</h3>
          <div className="ds-seg" role="tablist" aria-label="Kind of machine">
            {([["ALL", "All"], ["FDM", "Filament"], ["RESIN", "Resin"], ["SLS", "Nylon powder"]] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={pickerTech === id} className={pickerTech === id ? "is-on" : ""} onClick={() => setPickerTech(id)}>{label}</button>)}
          </div>
        </div>
        {best.length > 0 && <p className="small muted">Marked <span className="ds-best-tag">Best for this</span> = the strongest matches for “{JOBS.find((j) => j.id === job)?.label.toLowerCase()}”{partSize ? " at this size" : ""}. You can still pick any machine.</p>}
        <div className="ds-machine-grid">{PRINTERS.filter((p) => pickerTech === "ALL" || p.technology === pickerTech).map((p) => {
          const rec = best.find((r) => r.printer.id === p.id);
          const fits = fitOn(p);
          return <button key={p.id} type="button" className={`ds-machine${p.id === printer.id ? " is-active" : ""}`} aria-pressed={p.id === printer.id} onClick={() => { choosePrinter(p, rec?.material.id); setPickerOpen(false); }}>
            {rec && <span className="ds-best-tag">Best for this</span>}
            <span className="ds-machine-brand">{p.brand}</span>
            <strong className="ds-machine-model">{p.model}</strong>
            <span className="ds-machine-tags"><span className="badge">{TECH_LABEL[p.technology].split(" (")[0]}</span><span className="badge">{KINEMATICS_LABEL[p.kinematics]}</span></span>
            <span className="ds-machine-size">{p.volume.map((n) => Math.round(n)).join(" × ")} mm</span>
            <span className="small muted">{p.goodFor}</span>
            <span className="ds-machine-facts small">{ENCLOSURE_LABEL[p.enclosure]}{p.technology === "FDM" ? ` · ${p.maxColours > 1 ? `${p.maxColours} colours` : "1 colour"}` : ""}{p.hardenedNozzle ? " · carbon fibre OK" : ""}</span>
            {fits && <span className={`ds-fit is-${fits.severity}`}>{fits.label}</span>}
            {p.id === printer.id && <span className="ds-machine-current">Selected</span>}
          </button>;
        })}</div>
      </section>}

      <div className="ds-print-layout">
        <div className="ds-main">
          <PrintSimulator mesh={printMesh} printer={printer} hours={printReport?.hours ?? 0} showOverhangs={printer.technology !== "SLS"} />
          <section className="ds-panel ds-orient">
            <span className="ds-bar-label">Orientation on the bed</span>
            <select className="select" value={printSettings.orientationId} onChange={(e) => setPrint({ orientationId: e.target.value })} aria-label="Orientation">
              {ORIENTATIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <button type="button" className="btn btn-sm" onClick={() => setPrint({ spin: (printSettings.spin + 90) % 360 })}>Spin 90°</button>
            <button type="button" className="btn btn-sm btn-primary" disabled={!sourceMesh} onClick={() => { if (sourceMesh) setPrint(bestOrientation(sourceMesh, printSettings)); }}>Find the best orientation</button>
            {printer.technology !== "SLS" && <span className="small muted">Orange faces hang in the air and need supports.</span>}
          </section>
        </div>

        <aside className="ds-panel ds-print-side">
          <div className="ds-tabs" role="tablist" aria-label="Print details">
            {([["check", "Check"], ["material", "Material"], ["machine", "Machine"], ["send", "Send"]] as const).map(([id, label]) => <button key={id} type="button" role="tab" id={`ds-tab-${id}`} aria-selected={printTab === id} aria-controls="ds-tabpanel" className={printTab === id ? "is-on" : ""} onClick={() => setPrintTab(id)}>
              {label}{id === "check" && printReport && printReport.findings.some((f) => f.severity !== "ok") && <span className={`ds-step-badge is-${printReport.findings.some((f) => f.severity === "fail") ? "fail" : "warn"}`}>{printReport.findings.filter((f) => f.severity !== "ok").length}</span>}
            </button>)}
          </div>
          <div id="ds-tabpanel" role="tabpanel" aria-labelledby={`ds-tab-${printTab}`} className="ds-tabpanel">
            {printTab === "check" && (!printReport ? <p className="muted">{printSource === "import" ? "Choose a model file to check it." : "Draw a closed shape in the Sketch step first."}</p> : <>
              <dl className="ds-metrics">
                <div><dt>Size</dt><dd>{printReport.size.map((n) => n.toFixed(0)).join(" × ")} mm</dd></div>
                <div><dt>Time (estimate)</dt><dd>{printReport.hours < 1 ? `${Math.round(printReport.hours * 60)} min` : `${printReport.hours.toFixed(1)} h`}</dd></div>
                <div><dt>Material</dt><dd>{printReport.grams.toFixed(0)} g</dd></div>
                <div><dt>Cost</dt><dd>{printReport.cost.toFixed(2)}</dd></div>
                <div><dt>Layers</dt><dd>{printReport.layers.toLocaleString()}</dd></div>
                {printReport.colourChanges > 0 && <div><dt>Colour changes</dt><dd>{printReport.colourChanges.toLocaleString()}</dd></div>}
              </dl>
              <FindingList findings={printReport.findings} />
              <p className="small muted">Rough estimates from the volume and layer count. Your slicer gives exact figures.</p>
            </>)}

            {printTab === "material" && <>
              <div className="field"><label htmlFor="ds-mat">Material</label>
                <select id="ds-mat" className="select" value={material.id} onChange={(e) => setPrint({ materialId: e.target.value })}>
                  {MATERIALS.filter((m) => m.technology === printer.technology).map((m) => { const f = materialFit(printer, m).severity; return <option key={m.id} value={m.id}>{m.name}: {m.strength}{f === "fail" ? " (can't print)" : f === "warn" ? " (difficult)" : ""}</option>; })}
                </select>
                <p className="small muted">{material.notes} Safe up to about {material.maxTempC} °C.{material.nozzleC ? ` Prints at about ${material.nozzleC} °C nozzle${material.bedC ? `, ${material.bedC} °C bed` : ""}.` : ""}</p>
                {fit.reasons.length > 0 && <p className={`small ${fit.severity === "ok" ? "muted" : "ds-note"}`}>{fit.severity === "fail" ? "✕ " : fit.severity === "warn" ? "! " : ""}{fit.reasons.join(" ")}</p>}
              </div>
              <div className="ds-row">
                <div className="field"><label htmlFor="ds-layer">Layer height</label>
                  <select id="ds-layer" className="select" value={printSettings.layerHeight} onChange={(e) => setPrint({ layerHeight: Number(e.target.value) })}>
                    {printer.layerHeights.map((h) => <option key={h} value={h}>{h} mm{h === printer.layerHeights[0] ? " (finest)" : h === printer.layerHeights[printer.layerHeights.length - 1] ? " (fastest)" : ""}</option>)}
                  </select>
                </div>
                <div className="field"><label htmlFor="ds-cost">Price per kg</label>
                  <input id="ds-cost" className="input" type="number" min={0} step={1} value={printSettings.costPerKg ?? material.costPerKg} onChange={(e) => setPrint({ costPerKg: Math.max(0, Number(e.target.value) || 0) })} />
                </div>
              </div>
              {printer.technology === "FDM" && <div className="field"><label htmlFor="ds-infill">Infill: {printSettings.infillPercent}%</label>
                <input id="ds-infill" type="range" min={5} max={100} step={5} value={printSettings.infillPercent} onChange={(e) => live({ ...design, print: { ...printSettings, infillPercent: Number(e.target.value) } })} onPointerUp={() => commit(design)} onKeyUp={() => commit(design)} />
                <p className="small muted">How solid the inside is. 15–20% for display parts, 30–50% for drone arms and brackets.</p>
              </div>}
            </>}

            {printTab === "machine" && <>
              <h3>{printerName(printer)}</h3>
              <p className="small">{printer.description}</p>
              <dl className="ds-specs">
                <dt>Type</dt><dd>{TECH_LABEL[printer.technology]}, {KINEMATICS_LABEL[printer.kinematics].toLowerCase()}</dd>
                <dt>Build volume</dt><dd>{printer.volume.join(" × ")} mm</dd>
                <dt>Body</dt><dd>{ENCLOSURE_LABEL[printer.enclosure]}{printer.maxChamberC ? ` (up to ${printer.maxChamberC} °C)` : ""}</dd>
                {printer.maxNozzleC !== null && <><dt>Nozzle</dt><dd>up to {printer.maxNozzleC} °C{printer.nozzleMm ? `, ${printer.nozzleMm} mm` : ""}{printer.hardenedNozzle ? ", hardened steel" : ""}</dd></>}
                {printer.technology === "FDM" && <><dt>Bed</dt><dd>{printer.maxBedC === null ? "not confirmed" : `up to ${printer.maxBedC} °C`}</dd></>}
                {printer.maxSpeed && <><dt>Top speed</dt><dd>{printer.maxSpeed} mm/s</dd></>}
                {printer.technology === "FDM" && <><dt>Colours</dt><dd>{printer.maxColours > 1 ? `${printer.maxColours} with ${printer.colourSystem}` : "1 (swap by hand)"}</dd></>}
                <dt>Finest detail</dt><dd>about {printer.minFeature} mm</dd>
              </dl>
              <p className="small ds-note"><strong>Limits:</strong> {printer.limits}</p>
              <p className="small muted">Specs from the maker: {printer.sources.map((u, i) => <span key={u}>{i > 0 && " · "}<a href={u} target="_blank" rel="noreferrer">source {i + 1}</a></span>)}</p>
              <button type="button" className="btn btn-sm" onClick={() => setPickerOpen(true)}>Choose a different machine</button>
            </>}

            {printTab === "send" && <>
              <div className="ds-row">
                <button type="button" className="btn btn-primary btn-sm" disabled={!printMesh} onClick={() => printMesh && download(`${fileSafe(printSource === "import" ? imported?.name.replace(/\.[^.]+$/, "") ?? "model" : design.name)}.3mf`, write3mf(printMesh, design.name), "model/3mf")}>Download 3MF</button>
                <button type="button" className="btn btn-sm" disabled={!printMesh} onClick={() => printMesh && download(`${fileSafe(printSource === "import" ? imported?.name.replace(/\.[^.]+$/, "") ?? "model" : design.name)}.stl`, writeStl(printMesh, design.name), "model/stl")}>Download STL</button>
              </div>
              <ol className="small ds-explain">
                <li>Open the file in your printer&apos;s slicer program ({printer.technology === "RESIN" ? "the resin printer's own software, or Chitubox / Lychee" : printer.technology === "SLS" ? "the print service's upload page" : "Cura, PrusaSlicer, OrcaSlicer or your printer's own app"}).</li>
                <li>Choose the same material and layer height, and {printReport && printReport.overhangCm2 > 0.5 && printer.technology !== "SLS" ? "turn supports on" : "leave supports off"}.</li>
                <li>{printer.technology === "FDM" ? "Slice, copy the G-code to the printer, and watch the first layer." : printer.technology === "RESIN" ? "Slice, then print with gloves and ventilation; wash and cure afterwards." : "Order the part or send it to the print operator."}</li>
              </ol>
              {printSource === "import" && imported && !checkWatertight(imported.mesh).watertight && <p className="small ds-note">This model has open edges. Some slicers repair this automatically; others print it wrongly.</p>}
            </>}
          </div>
        </aside>
      </div>
    </div>}
  </div>;
}

function ShapeEditor({ shape, onChange }: { shape: Shape; onChange: (s: Shape) => void }) {
  const num = (label: string, value: number, set: (n: number) => void, min = 0.5) => <label className="field">{label}<input className="input" type="number" step={0.5} min={min} value={Number(value.toFixed(2))} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= min) set(n); }} /></label>;
  switch (shape.kind) {
    case "circle": return <div className="ds-row">{num("Diameter mm", shape.radius * 2, (n) => onChange({ ...shape, radius: n / 2 }))}{num("Centre X", shape.center.x, (n) => onChange({ ...shape, center: { ...shape.center, x: n } }), -5000)}{num("Centre Y", shape.center.y, (n) => onChange({ ...shape, center: { ...shape.center, y: n } }), -5000)}</div>;
    case "ngon": return <div className="ds-row">{num("Size mm", shape.radius * 2, (n) => onChange({ ...shape, radius: n / 2 }))}{num("Sides", shape.sides, (n) => onChange({ ...shape, sides: Math.round(Math.min(24, Math.max(3, n))) }), 3)}</div>;
    case "rect": {
      const w = Math.abs(shape.b.x - shape.a.x), h = Math.abs(shape.b.y - shape.a.y);
      const cx = (shape.a.x + shape.b.x) / 2, cy = (shape.a.y + shape.b.y) / 2;
      const resize = (nw: number, nh: number) => onChange({ ...shape, a: { x: cx - nw / 2, y: cy - nh / 2 }, b: { x: cx + nw / 2, y: cy + nh / 2 } });
      return <div className="ds-row">{num("Width mm", w, (n) => resize(n, h))}{num("Height mm", h, (n) => resize(w, n))}{num("Corner radius", shape.radius, (n) => onChange({ ...shape, radius: n }), 0)}</div>;
    }
    case "path": {
      const loop = shapeLoop(shape);
      const xs = loop.map((p) => p.x), ys = loop.map((p) => p.y);
      return <div>
        <p className="small muted">{shape.points.length} points · {(Math.max(...xs) - Math.min(...xs)).toFixed(1)} × {(Math.max(...ys) - Math.min(...ys)).toFixed(1)} mm. Drag the round handles to reshape it.</p>
        <label className="ds-check"><input type="checkbox" checked={shape.smooth} onChange={(e) => onChange({ ...shape, smooth: e.target.checked })} /> Smooth curve</label>
      </div>;
    }
  }
}
