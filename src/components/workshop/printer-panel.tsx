"use client";

// Control panel for the virtual 3D printer: operate the machine (power, home, jog, emergency stop),
// check and orient a part, slice it with real settings, send the G-code to the printer, run the print
// (pause / resume / cancel, playback speed), inspect it layer by layer, learn what each part does, and
// practise faults (clearly labelled training scenarios).

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { SPEEDS, STATE_TEXT } from "./machine-controls";
import { SharePart } from "./share-part";
import type { PartDef } from "@/lib/workshop/cad";
import { readGcode, type GcodeCheck } from "@/lib/workshop/gcode";
import { buildPart, slicePart, type SliceOutput } from "@/lib/workshop/kernel-client";
import { heatingSeconds, motionSeconds } from "@/lib/workshop/machine";
import { bestOrientation, compareOrientations, type Orientation } from "@/lib/workshop/mesh-import";
import { toBinaryStl, toThreeMf } from "@/lib/workshop/mesh-export";
import { MachineChooser } from "./machine-chooser";
import { forPrinting } from "@/lib/workshop/sketch";
import { readHoleComp } from "./hole-comp";
import { checkSettings, DEFAULT_SETTINGS, MATERIALS, type Material, type SliceIssue, type SliceSettings } from "@/lib/workshop/slicer";
import type { PrintRecord } from "./my-parts";
import { ColourPicker } from "./part-editor";
import { DEFAULT_COLOUR } from "@/lib/workshop/cad";
import { filamentName } from "@/lib/workshop/filament";
import type { PrinterRig } from "./printer-rig";
import { componentsFor, type ComponentId, type Quality } from "./printer-scene";

type Props = {
  /** The part to show first, when opened from the comparison. */
  startPart?: string;
  rig: PrinterRig;
  parts: PartDef[];
  quality: Quality;
  onQuality: (q: Quality) => void;
  onPrinter: (id: string) => void;
  onLog: (kind: "info" | "warn" | "error", text: string) => void;
  onSavePrinted: (def: PartDef, printed: PrintRecord) => void;
  /** A print finished: record it in the project (the part is then ready to assemble). */
  onPrinted: (def: PartDef, printed: PrintRecord) => void;
  /** Go to the assembly with this part. */
  onAssemble: (partId: string) => void;
  /** Project parts whose current revision has a finished print. */
  printedIds: string[];
  /** A part was sliced: its G-code, for the project's file list. */
  onGcode?: (name: string, text: string, printer: string) => void;
};
const download = (data: BlobPart, type: string, name: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
export const fmtTime = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
type Sliced = { out: SliceOutput; check: GcodeCheck; issues: SliceIssue[]; partId: string; heat: number; motion: number; lineWidth: number };

export function PrinterPanel({ startPart, rig, parts, quality, onQuality, onPrinter, onLog, onSavePrinted, onPrinted, onAssemble, printedIds, onGcode }: Props) {
  const snap = useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const printer = rig.printer;
  const [partId, setPartId] = useState(startPart ?? parts[0]?.id ?? "");
  const [material, setMaterial] = useState<Material>("PLA");
  const [settings, setSettings] = useState<SliceSettings>(DEFAULT_SETTINGS);
  const [nozzle, setNozzle] = useState(printer.nozzle);
  const [filament, setFilament] = useState(printer.filament);
  const [orient, setOrient] = useState<{ partId: string; list: Orientation[]; chosen: number; watertight: boolean; volume: number } | null>(null);
  const [busy, setBusy] = useState("");
  const [sliced, setSliced] = useState<Sliced | null>(null);
  const [error, setError] = useState("");
  const [layer, setLayer] = useState<number | null>(null);
  const [beginner, setBeginner] = useState(true);
  const [follow, setFollow] = useState(false);
  const [covers, setCovers] = useState({ shroud: true, base: true });
  const [inspected, setInspected] = useState(false);
  const [saved, setSaved] = useState(false);
  const [scenario, setScenario] = useState({ runout: false, runoutLayer: 5, sensor: true, clog: false, clogLayer: 4, detach: false, detachLayer: 3 });
  const part = parts.find((p) => p.id === partId) ?? parts[0] ?? null;
  const prof = useMemo(() => ({ ...printer, nozzle, filament }), [printer, nozzle, filament]);
  const settingIssues = useMemo(() => checkSettings(prof, settings, material), [prof, settings, material]);
  const m = snap;
  const comps = componentsFor(printer);
  const picked = comps.find((c) => c.id === (m.picked as ComponentId)) ?? null;
  const printing = ["heating", "homing", "printing", "pausing", "paused", "runout"].includes(m.state);
  // Axes can be moved by hand only when the printer is on, not printing, and not stopped by the emergency stop.
  const canMove = m.state !== "off" && m.state !== "estop" && !printing;

  // Record a finished print in the project once, as soon as the machine reports it done.
  const [recorded, setRecorded] = useState<GcodeCheck | null>(null);
  const record = (): PrintRecord | null => (sliced ? { printer: printer.name, material, layers: sliced.check.layers, seconds: sliced.motion, grams: sliced.out.gcode!.grams, layerHeight: settings.layerHeight, infill: settings.infill, at: Date.now() } : null);
  useEffect(() => {
    if (m.state !== "done" || !sliced || rig.check !== sliced.check || recorded === sliced.check) return;
    const def = parts.find((x) => x.id === sliced.partId);
    const r = record();
    if (!def || !r) return;
    const t = window.setTimeout(() => { onPrinted(def, r); setRecorded(sliced.check); }, 0);
    return () => window.clearTimeout(t);
  });



  const check = async () => {
    if (!part) return;
    setBusy("Checking the part…"); setError("");
    try {
      const r = await buildPart(part);
      const list = compareOrientations(r.mesh.positions, r.mesh.indices, settings.supportAngle);
      const best = bestOrientation(list);
      setOrient({ partId: part.id, list, chosen: list.indexOf(best), watertight: r.watertight, volume: r.volume });
      onLog(r.watertight ? "info" : "error", `${part.name}: ${r.watertight ? "closed solid" : "NOT a closed solid"}, ${(r.volume / 1000).toFixed(2)} cm³. Least overhang: ${best.label}.`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  };

  const doSlice = async (p: PartDef | null = part, autoLoad = false) => {
    if (!p) return;
    const part = p;
    const errs = settingIssues.filter((i) => i.severity === "error");
    if (errs.length) { setError(errs.map((i) => i.message).join(" ")); return; }
    setBusy("Slicing…"); setError(""); setSliced(null); setLayer(null);
    try {
      const rot = orient && orient.partId === part.id ? orient.list[orient.chosen].rot : undefined;
      const out = await slicePart(forPrinting(part, readHoleComp()), prof, settings, material, rot);
      if (!out.gcode) { setError(out.sliced.issues.map((i) => i.message).join(" ") || "Nothing to print."); return; }
      const c = readGcode(out.gcode.gcode, { bed: prof.bed, height: prof.height, filament: prof.filament });
      const nt = settings.nozzleTemp ?? MATERIALS[material].nozzle, bt = settings.bedTemp ?? MATERIALS[material].bed;
      setSliced({ out, check: c, issues: [...settingIssues, ...out.sliced.issues], partId: part.id, heat: heatingSeconds(nt, bt), motion: motionSeconds(c), lineWidth: prof.nozzle * 1.125 });
      setInspected(false); setSaved(false);
      if (!c.errors.length) onGcode?.(`${part.name.replace(/[^\w-]+/g, "_")}_rev${part.revision}_${printer.id}.gcode`, out.gcode.gcode, printer.name);
      if (autoLoad && !c.errors.length) { rig.loadGcode(c, `${part.name} (rev ${part.revision})`, prof.nozzle * 1.125); setLayer(0); rig.scene?.showPaths(0); }
      onLog(c.errors.length ? "error" : "info", `Sliced ${part.name}: ${c.layers} layers, ${out.gcode.grams.toFixed(1)} g, ${(out.gcode.filamentMm / 1000).toFixed(2)} m of filament. G-code check: ${c.errors.length ? `${c.errors.length} errors` : "passed"}.`);
    } catch (e) { setError((e as Error).message); onLog("error", (e as Error).message); }
    finally { setBusy(""); }
  };
  const sendToPrinter = () => {
    if (!sliced || !part) return;
    rig.loadGcode(sliced.check, `${part.name} (rev ${part.revision})`, sliced.lineWidth);
    setLayer(0); rig.scene?.showPaths(0);
  };
  function loadedHereOf() { return !!sliced && m.loaded && rig.check === sliced.check; }
  const applyScenario = () => rig.run("Scenario", (mm) => mm.setScenario({
    runoutAtLayer: scenario.runout ? scenario.runoutLayer - 1 : undefined, runoutSensor: scenario.sensor,
    clogAtLayer: scenario.clog ? scenario.clogLayer - 1 : undefined, detachAtLayer: scenario.detach ? scenario.detachLayer - 1 : undefined,
  }));
  const inspect = (l: number) => {
    setLayer(l);
    rig.scene?.showPaths(l);
    if (m.state === "done" || m.state === "cancelled") rig.scene?.showLayersUpTo(l, rig.machine.flow);
    else if (!printing) rig.scene?.showLayersUpTo(l - 1);
  };
  const finishInspection = () => { rig.scene?.showPaths(null); rig.scene?.endInspection(); rig.scene?.focus("bed"); setInspected(true); setLayer(null); };
  const totalLayers = sliced?.check.layers ?? 0;
  const loadedHere = !!sliced && m.loaded && rig.check === sliced.check;
  const remaining = sliced ? Math.max(0, (sliced.motion + sliced.heat) * (1 - m.progress)) : 0;

  const steps: [string, boolean, string][] = [
    ["Switch the printer on", m.state !== "off", "The power switch is at the back. The screen lights up; the motors are not yet holding position."],
    ["Home all axes", m.homed.x && m.homed.y && m.homed.z, "Homing drives each axis to its endstop switch so the printer knows where zero is. Listen for the double click on each switch."],
    ["Check the part", !!orient && orient.partId === part?.id, "The printer needs a closed solid that fits the build volume. Turning it so a flat face is on the bed avoids overhangs."],
    ["Slice it", !!sliced, "The slicer cuts the part into layers and writes G-code: every move, speed and length of filament."],
    ["Send the G-code to the printer", loadedHere, "On a real printer you copy the G-code to its SD card or USB and select it on the screen."],
    ["Start the print", m.progress > 0 || printing || m.state === "done", "The printer heats the bed and nozzle first (watch the temperatures), homes, then prints."],
    ["Watch the first layer", m.layer >= 1 || m.state === "done", "The first layer decides everything: lines should be slightly squashed and stick firmly."],
    ["Let it finish", m.state === "done", "Pause and resume whenever you like. Cancel stops for good and lifts the nozzle."],
    ["Inspect the finished part", inspected, "Step through the layers: walls, infill, top skin. Look for gaps or thin spots."],
    ["Save it to My Engineering Parts", saved, "The printed part goes into your library with its print record, ready for any project."],
  ];
  const current = steps.findIndex((s) => !s[1]);

  // The machine prepared a part (its own Print… button or a share link): show it here too.
  useEffect(() => {
    const j = rig.job;
    if (!j || sliced?.check === j.check) return;
    const t = window.setTimeout(() => { setSliced({ out: j.out, check: j.check, issues: j.issues, partId: j.partId, heat: j.heat, motion: j.motion, lineWidth: j.lineWidth }); setPartId(j.partId); setOrient(null); setInspected(false); setSaved(false); }, 0);
    return () => window.clearTimeout(t);
  });
  // The machine slices with the settings chosen here.
  useEffect(() => { rig.setSetup({ printer: prof, settings, material }); }, [rig, prof, settings, material]);
  // Nothing printable yet: the machine controls still offer ready-made designs and saved parts.
  if (!parts.length) return <div className="pcb-props" data-testid="printer-panel"><h3>3D printer</h3><MachineChooser printer={printer} onChoose={onPrinter} /><p>Nothing to print in this project yet. Use <b>Print…</b> on the printer (bottom-left of the 3D view) to pick a ready-made design or one of your saved parts, design your own (Design part), or import an STL / 3MF file in the part editor.</p></div>;
  return <div className="pcb-props ws-printer-panel" data-testid="printer-panel">
    
    <div className="ws-printer-status" role="status" aria-live="polite" data-testid="printer-status" data-state={m.state} data-layer={m.layer} data-beads={m.beads} data-sounds={m.sounds.join(" ")} data-signals={m.signals.join(" ")} data-progress={m.progress.toFixed(4)}>
      <b className={`ws-state ws-state-${m.state}`}>{STATE_TEXT[m.state]}</b>
      <span>Nozzle <b data-testid="temp-nozzle">{m.temps.nozzle.toFixed(0)}</b>/{m.targets.nozzle.toFixed(0)} °C</span>
      <span>Bed <b>{m.temps.bed.toFixed(0)}</b>/{m.targets.bed.toFixed(0)} °C</span>
      <span>X {m.homed.x ? m.pos.x.toFixed(1) : "?"} Y {m.homed.y ? m.pos.y.toFixed(1) : "?"} Z {m.homed.z ? m.pos.z.toFixed(2) : "?"}</span>
      {m.loaded ? <span data-testid="print-progress">Layer {Math.max(0, m.layer + 1)} of {rig.check?.layers ?? 0} · {(m.progress * 100).toFixed(1)} % · {fmtTime(m.printSeconds)} machine time{printing ? ` · about ${fmtTime(remaining)} left` : ""}</span> : null}
    </div>

    <MachineChooser printer={printer} disabled={printing} onChoose={onPrinter} partSize={orient && orient.partId === part?.id ? orient.list[orient.chosen]?.size ?? null : null} />

    <NextStep m={m} part={part?.name ?? "the part"} sliced={!!sliced} loaded={loadedHere} busy={busy} error={!!sliced && sliced.check.errors.length > 0}
      onPower={() => rig.run("Power", (mm) => mm.powerOn())} onHome={() => rig.run("Home", (mm) => mm.home())} onSlice={() => void doSlice()} onSend={sendToPrinter}
      onStart={() => rig.start()} onPause={() => rig.run("Pause", (mm) => mm.pause())} onResume={() => rig.run("Resume", (mm) => mm.resume())} onCancel={() => rig.run("Cancel", (mm) => mm.cancel())} />
    <div className="pcb-row ws-machine-row">
      <button type="button" onClick={() => rig.run("Power", (mm) => (mm.state === "off" ? mm.powerOn() : mm.powerOff()))} data-testid="power" aria-pressed={m.state !== "off"}>{m.state === "off" ? "⏻ Power on" : "⏻ Power off"}</button>
      <button type="button" className="ws-estop" onClick={() => rig.emergencyStop()} disabled={m.state === "off" || m.state === "estop"} data-testid="estop">EMERGENCY STOP</button>
      {m.state === "estop" ? <button type="button" onClick={() => rig.run("Reset", (mm) => mm.reset())} data-testid="reset">Reset printer</button> : null}
    </div>

    <label className="pcb-check"><input type="checkbox" checked={beginner} onChange={(e) => setBeginner(e.target.checked)} /> Beginner mode (step-by-step guide)</label>
    {beginner ? <ol className="ws-guide" data-testid="guide">{steps.map(([t, done, why], i) => <li key={t} className={done ? "done" : i === current ? "current" : ""}>{done ? "✓ " : ""}{t}{i === current ? <p className="pcb-muted">{why}</p> : null}</li>)}</ol> : null}

    <details open={!printing}><summary>Move the axes</summary>
      <div className="ws-jog">
        <button type="button" onClick={() => rig.run("Home", (mm) => mm.home())} disabled={!canMove} data-testid="home-all">⌂ Home all</button>
        {(["x", "y", "z"] as const).map((a) => <div key={a} className="ws-jog-row"><b>{a.toUpperCase()}</b>
          {(a === "z" ? [-1, -0.1, 0.1, 1, 10] : [-10, -1, 1, 10, 50]).map((d) => <button type="button" key={d} disabled={!canMove} onClick={() => rig.run("Jog", (mm) => mm.jog(a, d))} data-testid={`jog-${a}${d > 0 ? "+" : ""}${d}`}>{d > 0 ? "+" : ""}{d}</button>)}
          <button type="button" disabled={!canMove} onClick={() => rig.run("Home", (mm) => mm.home([a]))}>⌂</button></div>)}
      </div>
      <p className="pcb-muted">{printer.kinematics === "corexy" ? "X and Y move the print head; Z lowers the bed." : printer.kinematics === "gantry" ? "X moves the print head along the beam, Y moves the beam, Z lifts the whole gantry; the bed stays still." : "X moves the print head, Y moves the bed, Z lifts the gantry."} Until an axis is homed the printer does not know where it is (shown as ?), so it cannot stop at the edges.</p>
    </details>

    <details open={!sliced}><summary>Model and printability</summary>
      <ul className="ws-print-list" data-testid="project-print-list">{parts.map((x) => <li key={x.id} className={printedIds.includes(x.id) ? "done" : ""}>{printedIds.includes(x.id) ? "✓" : "○"} {x.name} <small>rev {x.revision}{printedIds.includes(x.id) ? " · printed" : " · to print"}</small></li>)}</ul>
      <label className="pcb-field"><span>Part</span><select value={part?.id ?? ""} onChange={(e) => { if (e.target.value === part?.id) return; setPartId(e.target.value); setOrient(null); setSliced(null); }} data-testid="print-part">{parts.map((p) => <option key={p.id} value={p.id}>{p.name} (rev {p.revision})</option>)}</select></label>
      <button type="button" onClick={() => void check()} disabled={!!busy} data-testid="check-part">Check printability</button>
      {orient && orient.partId === part?.id ? <div data-testid="printability">
        <p className={orient.watertight ? "pcb-ok" : "pcb-bad"}>{orient.watertight ? "✓ Closed solid" : "✗ Not a closed solid: the slicer cannot tell inside from outside"} · {(orient.volume / 1000).toFixed(2)} cm³</p>
        <table className="ws-table"><thead><tr><th></th><th>Lay it</th><th>Size (mm)</th><th>Overhang</th><th>On the bed</th></tr></thead>
          <tbody>{orient.list.map((o, i) => { const fits = o.size[0] <= printer.bed[0] && o.size[1] <= printer.bed[1] && o.size[2] <= printer.height; return <tr key={o.label} className={i === orient.chosen ? "sel" : ""}>
            <td><input type="radio" name="orient" checked={i === orient.chosen} onChange={() => { setOrient({ ...orient, chosen: i }); setSliced(null); }} aria-label={o.label} /></td>
            <td>{o.label}{o === bestOrientation(orient.list) ? " ★" : ""}</td><td className={fits ? "" : "pcb-bad"}>{o.size.map((v) => v.toFixed(0)).join("×")}{fits ? "" : " too big"}</td><td>{o.overhang.toFixed(0)} mm²</td><td>{o.onBed.toFixed(0)} mm²</td></tr>; })}</tbody></table>
        <p className="pcb-muted">Calculated from the part&apos;s triangles: faces pointing down more steeply than {settings.supportAngle}° from vertical need support; ★ has the least.</p>
      </div> : null}
    </details>

    <details open={!sliced}><summary>Slicing settings</summary>
      <p className="pcb-muted">Slicing for: <b>{printer.name}</b> (change it under Printer, at the top).</p>
      {printer.assumed ? <p className="pcb-muted">{printer.assumed}</p> : null}
      <div className="ws-row">
        <label className="pcb-field"><span>Nozzle (mm)</span><select value={nozzle} onChange={(e) => setNozzle(Number(e.target.value))}>{[0.2, 0.25, 0.4, 0.6, 0.8].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="pcb-field"><span>Filament (mm)</span><select value={filament} onChange={(e) => setFilament(Number(e.target.value))}><option value={1.75}>1.75</option><option value={2.85}>2.85</option></select></label>
      </div>
      <div className="ws-row">
        <label className="pcb-field"><span>Material</span><select value={material} onChange={(e) => { setMaterial(e.target.value as Material); setSettings({ ...settings, nozzleTemp: undefined, bedTemp: undefined }); }} data-testid="material">{(Object.keys(MATERIALS) as Material[]).map((x) => <option key={x}>{x}</option>)}</select></label>
      </div>
      <ColourPicker label="Spool colour" value={settings.colour} allowDefault="The colour chosen for the part" onChange={(c) => { setSettings({ ...settings, colour: c }); rig.setFilamentColour(c ?? part?.colour ?? DEFAULT_COLOUR); }} testid="spool-colour" />
      <fieldset className="ws-colour-changes" data-testid="colour-changes"><legend>Colour changes by height</legend>
        <p className="pcb-muted">At each height the printer pauses (M600) so you can load the next spool, like a real printer. Good for two-colour signs, name tags and stripes.</p>
        {(settings.colourChanges ?? []).map((c, i) => <div key={i} className="ws-row ws-colour-change">
          <Num label="At height (mm)" value={c.z} min={0} max={printer.height} step={0.2} onChange={(v) => setSettings({ ...settings, colourChanges: settings.colourChanges!.map((x, j) => (j === i ? { ...x, z: v } : x)) })} testid={`colour-change-z-${i}`} />
          <ColourPicker label="Change to" value={c.colour} onChange={(col) => setSettings({ ...settings, colourChanges: settings.colourChanges!.map((x, j) => (j === i ? { ...x, colour: col ?? x.colour } : x)) })} testid={`colour-change-colour-${i}`} />
          <button type="button" className="kit-clear" aria-label={`Remove colour change ${i + 1}`} onClick={() => setSettings({ ...settings, colourChanges: settings.colourChanges!.filter((_, j) => j !== i) })}>✕</button>
        </div>)}
        <button type="button" className="kit-clear" onClick={() => setSettings({ ...settings, colourChanges: [...(settings.colourChanges ?? []), { z: Math.round(((settings.colourChanges?.at(-1)?.z ?? 0) + 2) * 10) / 10, colour: "#f2f2f0" }] })} data-testid="add-colour-change">+ Colour change</button>
      </fieldset>
      <p className="pcb-muted">{MATERIALS[material].note} Usual: {MATERIALS[material].nozzleRange.join("–")} °C nozzle, {MATERIALS[material].bedRange.join("–")} °C bed.</p>
      <div className="ws-row">
        <Num label="Nozzle °C" value={settings.nozzleTemp ?? MATERIALS[material].nozzle} min={150} max={300} step={5} onChange={(v) => setSettings({ ...settings, nozzleTemp: v })} />
        <Num label="Bed °C" value={settings.bedTemp ?? MATERIALS[material].bed} min={0} max={120} step={5} onChange={(v) => setSettings({ ...settings, bedTemp: v })} />
      </div>
      <div className="ws-row">
        <Num label="Layer height (mm)" value={settings.layerHeight} min={0.05} max={0.6} step={0.02} onChange={(v) => setSettings({ ...settings, layerHeight: v })} testid="layer-height" />
        <Num label="First layer (mm)" value={settings.firstLayer} min={0.1} max={0.6} step={0.02} onChange={(v) => setSettings({ ...settings, firstLayer: v })} />
      </div>
      <div className="ws-row">
        <Num label="Walls (perimeters)" value={settings.walls} min={1} max={6} step={1} onChange={(v) => setSettings({ ...settings, walls: v })} />
        <Num label="Top / bottom layers" value={settings.topBottom} min={0} max={10} step={1} onChange={(v) => setSettings({ ...settings, topBottom: v })} />
      </div>
      <div className="ws-row">
        <Num label="Infill (%)" value={settings.infill} min={0} max={100} step={5} onChange={(v) => setSettings({ ...settings, infill: v })} testid="infill" />
        <Num label="Speed (mm/s)" value={settings.speed} min={10} max={300} step={5} onChange={(v) => setSettings({ ...settings, speed: v })} />
      </div>
      <div className="ws-row">
        <label className="pcb-check"><input type="checkbox" checked={settings.supports} onChange={(e) => setSettings({ ...settings, supports: e.target.checked })} data-testid="supports" /> Supports</label>
        <Num label="steeper than (°)" value={settings.supportAngle} min={30} max={80} step={5} onChange={(v) => setSettings({ ...settings, supportAngle: v })} />
      </div>
      <div className="ws-row">
        <label className="pcb-field"><span>Bed adhesion</span><select value={settings.adhesion ?? "none"} onChange={(e) => setSettings({ ...settings, adhesion: e.target.value as SliceSettings["adhesion"] })} data-testid="adhesion"><option value="none">None</option><option value="skirt">Skirt</option><option value="brim">Brim</option></select></label>
        {settings.adhesion === "brim" ? <Num label="Brim lines" value={settings.brimLines ?? 8} min={1} max={30} step={1} onChange={(v) => setSettings({ ...settings, brimLines: v })} /> : null}
      </div>
      {settingIssues.map((i) => <p key={i.message} className={i.severity === "error" ? "pcb-bad" : "pcb-warn"}>{i.message}</p>)}
    </details>

    <button type="button" className="pcb-primary" onClick={() => void doSlice()} disabled={!!busy || !part || printing} data-testid="slice">{busy || "Slice"}</button>
    {error ? <p className="pcb-bad" role="alert">{error}</p> : null}

    {sliced ? <div data-testid="slice-report">
      <p><b>{sliced.check.layers} layers</b> · {sliced.out.gcode!.grams.toFixed(1)} g of {material} · {(sliced.out.gcode!.filamentMm / 1000).toFixed(2)} m · {fmtTime(sliced.motion)} printing + {fmtTime(sliced.heat)} heating</p>
      <p className={sliced.check.errors.length ? "pcb-bad" : "pcb-ok"}>{sliced.check.errors.length ? `G-code check: ${sliced.check.errors.length} problems` : "✓ G-code checked independently: heated and homed before extruding, every move inside the build volume, layers in order."}</p>
      {sliced.check.colours.length > 1 ? <p data-testid="slice-colours">Colours: {sliced.check.colours.map((c) => <span key={c} className="ws-region"><i style={{ background: c }} />{filamentName(c)}{sliced.out.gcode?.gramsByColour?.[c] !== undefined ? ` ${sliced.out.gcode.gramsByColour[c].toFixed(1)} g` : ""}</span>)}{sliced.out.gcode?.toolChanges ? ` · ${sliced.out.gcode.toolChanges} tool changes` : ""}{sliced.out.gcode?.colourChanges ? ` · ${sliced.out.gcode.colourChanges} pauses to swap spools` : ""}</p> : null}
      {sliced.issues.map((i) => <p key={i.message} className={i.severity === "error" ? "pcb-bad" : i.severity === "warning" ? "pcb-warn" : "pcb-muted"}>{i.message}</p>)}
      {sliced.check.errors.slice(0, 5).map((e) => <p key={e} className="pcb-bad">{e}</p>)}
      <p className="pcb-muted">Times: moves at their programmed speeds plus an approximate heater model. Real printers accelerate and slow down at corners, so expect the real print to take somewhat longer.</p>
      <div className="pcb-row">
        <button type="button" className="pcb-primary" onClick={sendToPrinter} disabled={printing || sliced.check.errors.length > 0} data-testid="send-to-printer">{loadedHere ? "✓ Loaded in the printer" : "Send to printer"}</button>
        <button type="button" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([sliced.out.gcode!.gcode], { type: "text/plain" })); a.download = `${part?.name.replace(/[^\w-]+/g, "_") ?? "part"}.gcode`; a.click(); }}>Download G-code</button>
      </div>
    </div> : null}

    {loadedHere ? <fieldset className="ws-print-controls"><legend>Print</legend>
      <div className="pcb-row">
        {m.state === "printing" || m.state === "heating" || m.state === "homing" ? <button type="button" onClick={() => rig.run("Pause", (mm) => mm.pause())} data-testid="pause">⏸ Pause</button>
          : m.state === "paused" || m.state === "runout" ? <button type="button" className="pcb-primary" onClick={() => rig.run("Resume", (mm) => mm.resume())} data-testid="resume">▶ Resume</button>
            : <button type="button" className="pcb-primary" onClick={() => rig.start()} disabled={m.state === "off" || m.state === "estop" || m.state === "pausing"} data-testid="start-print">▶ Start print</button>}
        {printing ? <button type="button" onClick={() => rig.run("Cancel", (mm) => mm.cancel())} data-testid="cancel">■ Cancel</button> : null}
        {m.state === "runout" ? <button type="button" onClick={() => rig.run("Load filament", (mm) => mm.loadFilament())} data-testid="load-filament">Load filament</button> : null}
      </div>
      {m.state === "off" ? <p className="pcb-warn">Switch the printer on to print.</p> : null}
      <label className="pcb-field"><span>Playback speed</span><select value={m.speed} onChange={(e) => rig.setSpeed(Number(e.target.value))} data-testid="playback">{SPEEDS.map((s) => <option key={s} value={s}>{s === 1 ? "1× (real time)" : `${s}×`}</option>)}</select></label>
      <label className="pcb-check"><input type="checkbox" checked={follow} onChange={(e) => { setFollow(e.target.checked); rig.scene?.setFollow(e.target.checked); }} /> Camera follows the nozzle</label>
    </fieldset> : null}

    {sliced && loadedHere ? <details open={!printing}><summary>Inspect layers and toolpaths</summary>
      <label className="pcb-field"><span>Layer {layer === null ? "–" : layer + 1} of {totalLayers}</span><input type="range" min={0} max={Math.max(0, totalLayers - 1)} value={layer ?? 0} onChange={(e) => inspect(Number(e.target.value))} disabled={printing} data-testid="layer-slider" /></label>
      <p className="ws-key"><i style={{ background: "#e5484d" }} />outer wall <i style={{ background: "#f5a524" }} />inner wall <i style={{ background: "#f2d53c" }} />top/bottom <i style={{ background: "#3fb950" }} />infill <i style={{ background: "#58a6ff" }} />support <i style={{ background: "#bc8cff" }} />skirt/brim <i className="dash" />travel (no plastic)</p>
      {m.state === "done" || m.state === "cancelled" ? <button type="button" onClick={finishInspection} data-testid="inspect-done">Show the whole part</button> : null}
    </details> : null}

    {m.state === "done" && part && sliced && loadedHere ? <section className="ws-complete" data-testid="print-complete">
      <h3>Your Virtual Print Is Complete!</h3>
      <p>{part.name} (revision {part.revision}): {sliced.check.layers} layers, {sliced.out.gcode!.grams.toFixed(1)} g of {material}. {recorded === sliced.check ? "Recorded in this project: it is ready to assemble." : ""}</p>
      <div className="ws-complete-actions">
        <button type="button" onClick={() => { inspect(Math.max(0, totalLayers - 1)); rig.scene?.focus("bed"); }} data-testid="inspect-finished">Inspect Finished Part</button>
        <button type="button" data-testid="save-printed" onClick={() => { const r = record(); if (r) { onSavePrinted(part, r); setSaved(true); } }}>{saved ? "✓ Saved to My Engineering Parts" : "Save to My Engineering Parts"}</button>
        <button type="button" data-testid="print-another" onClick={() => {
          rig.run("Clear", (mm) => mm.clearBed()); rig.scene?.endInspection(); rig.scene?.showPaths(null);
          const next = parts.find((x) => x.id !== part.id && !printedIds.includes(x.id)) ?? parts.find((x) => x.id !== part.id);
          setSliced(null); setOrient(null); setLayer(null); setInspected(false); setSaved(false);
          if (next) setPartId(next.id);
        }}>Print Another Part</button>
        <button type="button" className="pcb-primary" data-testid="assemble-project" onClick={() => onAssemble(part.id)}>Assemble My Project</button>
        <SharePart part={part} />
        <details className="ws-export"><summary data-testid="export-files">Export Printable Files</summary>
          <button type="button" onClick={() => download(toBinaryStl(sliced.out.mesh, part.name) as BlobPart, "model/stl", `${part.name.replace(/[^\w-]+/g, "_")}.stl`)} data-testid="export-stl">STL (mesh)</button>
          <button type="button" onClick={() => download(toThreeMf(sliced.out.mesh, part.name) as BlobPart, "model/3mf", `${part.name.replace(/[^\w-]+/g, "_")}.3mf`)} data-testid="export-3mf">3MF (mesh, millimetres)</button>
          <button type="button" onClick={() => download(sliced.out.gcode!.gcode, "text/plain", `${part.name.replace(/[^\w-]+/g, "_")}_${printer.id}.gcode`)} data-testid="export-gcode">G-code for {printer.name.split(" (")[0]}</button>
        </details>
      </div>
    </section> : null}
    {m.state === "cancelled" && sliced ? <button type="button" onClick={() => { rig.run("Clear", (mm) => mm.clearBed()); rig.scene?.endInspection(); rig.scene?.showPaths(null); rig.loadGcode(sliced.check, rig.label, sliced.lineWidth); }} data-testid="clear-bed">Remove print from bed</button> : null}

    <details><summary>View</summary>
      <div className="ws-chips">{(["front", "nozzle", "bed", "top", "side", "back"] as const).map((v) => <button type="button" key={v} onClick={() => rig.scene?.focus(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}
        <button type="button" onClick={() => void rig.scene?.fullscreen()} data-testid="fullscreen">⛶ Full screen</button></div>
      <label className="pcb-check"><input type="checkbox" checked={!covers.shroud} onChange={(e) => { setCovers({ ...covers, shroud: !e.target.checked }); rig.scene?.setCover("shroud", !e.target.checked); }} data-testid="hide-shroud" /> Remove the print-head cover</label>
      {printer.real ? null : <label className="pcb-check"><input type="checkbox" checked={!covers.base} onChange={(e) => { setCovers({ ...covers, base: !e.target.checked }); rig.scene?.setCover("base", !e.target.checked); }} /> Remove the base cover (electronics)</label>}
      <label className="pcb-field"><span>Graphics</span><select value={quality} onChange={(e) => onQuality(e.target.value as Quality)} data-testid="graphics"><option value="high">High (shadows, reflections)</option><option value="low">Low (laptops and phones)</option></select></label>
    </details>

    <details open={!!m.picked}><summary>Learn the parts</summary>
      <div className="ws-chips">{comps.map((c) => <button type="button" key={c.id} className={m.picked === c.id ? "active" : ""} onClick={() => { rig.picked = c.id; rig.scene?.focus(c.id); if (c.id === "electronics") { setCovers((v) => ({ ...v, base: false })); rig.scene?.setCover("base", false); } rig.run("Look", () => undefined); }}>{c.name}</button>)}</div>
      {picked ? <p data-testid="component-info"><b>{picked.name}.</b> {picked.what}</p> : <p className="pcb-muted">Click any part of the printer, or a name above.</p>}
    </details>

    <details><summary>Practise faults (training scenarios)</summary>
      <p className="pcb-warn">These are teaching scenarios, not physics: they show what the fault looks like and how to respond. Build-volume, closed-solid, overhang and settings problems above are calculated.</p>
      <label className="pcb-check"><input type="checkbox" checked={scenario.runout} onChange={(e) => setScenario({ ...scenario, runout: e.target.checked })} data-testid="sc-runout" /> Filament runs out at layer <input type="number" className="ws-num" min={1} max={999} value={scenario.runoutLayer} onChange={(e) => setScenario({ ...scenario, runoutLayer: Math.max(1, Number(e.target.value) || 1) })} /></label>
      <label className="pcb-check ws-indent"><input type="checkbox" checked={scenario.sensor} onChange={(e) => setScenario({ ...scenario, sensor: e.target.checked })} /> The printer has a runout sensor</label>
      <label className="pcb-check"><input type="checkbox" checked={scenario.clog} onChange={(e) => setScenario({ ...scenario, clog: e.target.checked })} /> Nozzle clogs from layer <input type="number" className="ws-num" min={1} max={999} value={scenario.clogLayer} onChange={(e) => setScenario({ ...scenario, clogLayer: Math.max(1, Number(e.target.value) || 1) })} /></label>
      <label className="pcb-check"><input type="checkbox" checked={scenario.detach} onChange={(e) => setScenario({ ...scenario, detach: e.target.checked })} /> Part comes off the bed at layer <input type="number" className="ws-num" min={1} max={999} value={scenario.detachLayer} onChange={(e) => setScenario({ ...scenario, detachLayer: Math.max(1, Number(e.target.value) || 1) })} /></label>
      <div className="pcb-row"><button type="button" onClick={applyScenario} disabled={printing} data-testid="apply-scenario">Use these for the next print</button>
        <button type="button" onClick={() => rig.run("Clear nozzle", (mm) => mm.clearNozzle())}>Clear the nozzle</button></div>
      <p className="pcb-muted">What to do: runout → load filament and resume (with a sensor nothing is lost). Clog → stop, heat, clear the nozzle (cold pull), reprint. Part came loose → stop at once; clean the bed, add a brim, check the bed temperature and first-layer height, reprint.</p>
    </details>
    <p className="pcb-muted">A digital simulation of a generic printer: the motion follows the G-code exactly; heating, timing and the training faults are approximations. Before printing for real, level the bed, check the temperatures for your filament and stay near the printer.</p>
  </div>;
}

/** The one thing to do next, always at the top of the panel. */
function NextStep({ m, part, sliced, loaded, busy, error, onPower, onHome, onSlice, onSend, onStart, onPause, onResume, onCancel }: {
  m: { state: string; homed: { x: boolean; y: boolean; z: boolean } }; part: string; sliced: boolean; loaded: boolean; busy: string; error: boolean;
  onPower: () => void; onHome: () => void; onSlice: () => void; onSend: () => void; onStart: () => void; onPause: () => void; onResume: () => void; onCancel: () => void;
}) {
  const running = ["heating", "homing", "printing", "pausing"].includes(m.state);
  let step: [string, string, (() => void) | null];
  if (m.state === "off") step = ["Step 1: switch the printer on", "⏻ Power on", onPower];
  else if (m.state === "estop") step = ["Emergency stop: reset the printer (button below) to continue", "", null];
  else if (running) step = [m.state === "heating" ? "Heating the bed and nozzle…" : m.state === "homing" ? "Homing…" : "Printing", "⏸ Pause", onPause];
  else if (m.state === "paused" || m.state === "runout") step = [m.state === "runout" ? "Filament ran out: load filament below, then resume" : "Paused", "▶ Resume", onResume];
  else if (m.state === "done") step = ["✓ Print finished: see the options below", "", null];
  else if (!(m.homed.x && m.homed.y && m.homed.z) && !loaded) step = ["Step 2: home the axes (each one drives to its switch)", "⌂ Home all", onHome];
  else if (!sliced) step = [`Step 3: slice ${part} into layers`, busy || "Slice", busy ? null : onSlice];
  else if (error) step = ["The G-code check found problems: see the report below", "", null];
  else if (!loaded) step = ["Step 4: send the G-code to the printer", "Send to printer", onSend];
  else step = ["Step 5: start printing", "▶ Start print", onStart];
  return <div className="ws-nextstep" data-testid="next-step">
    <span>{step[0]}</span>
    {step[2] ? <button type="button" className="pcb-primary" onClick={step[2]} data-testid="next-step-action">{step[1]}</button> : null}
    {running || m.state === "paused" ? <button type="button" onClick={onCancel}>■ Cancel</button> : null}
  </div>;
}


function Num({ label, value, min, max, step, onChange, testid }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; testid?: string }) {
  return <label className="pcb-field"><span>{label}</span><input type="number" min={min} max={max} step={step} value={value} data-testid={testid} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= min && v <= max) onChange(v); }} /></label>;
}
