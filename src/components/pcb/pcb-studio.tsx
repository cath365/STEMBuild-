"use client";

// PCB Studio: schematic capture, board layout, design checks, realistic 3D and manufacturing
// exports in one workspace. The design autosaves in this browser and can be saved / opened as a
// project file. Nothing is sent to a server.

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { AccountSave, openFromAccount } from "@/components/workspace/account-save";
import { summarizePcbDoc } from "@/lib/workshop/account-save";
import { ipc2221Width } from "@/lib/equipment/pcb";
import { connectivity, ratsnest } from "@/lib/pcb/copper";
import { runDrc, type DrcIssue } from "@/lib/pcb/drc";
import { manufacturingFiles, zip } from "@/lib/pcb/export";
import { LEVELS } from "@/lib/pcb/learn";
import { LIB_BY_ID, LIB_CATEGORIES, LIBRARY, UNVERIFIED, type LibPart } from "@/lib/pcb/library";
import { addPart, bbox, blankDoc, flatten, MASK_COLOURS, parseDoc, RULE_PRESETS, roundedRect, uid, type CuLayer, type MaskColour, type PcbDoc, type Pt, type Rules } from "@/lib/pcb/model";
import { buildNetlist, pendingChanges, schPins, syncToPcb } from "@/lib/pcb/schematic";
import { STARTERS, STARTER_BY_ID } from "@/lib/pcb/starters";
import { PCB_HANDOFF_KEY } from "@/lib/studio/to-pcb";
import { PcbCanvas } from "./pcb-canvas";
import { SchCanvas } from "./sch-canvas";
import { DEFAULT_VIS, LAYER_COLOURS, type LayerVis, type PcbTool, type SchTool, type Sel } from "./view";

const Pcb3D = dynamic(() => import("./pcb-3d").then((m) => m.Pcb3D), { ssr: false, loading: () => <div className="pcb-3d-fallback" role="status">Loading the 3D view…</div> });

const STORE = "stembuild-pcb-studio-v1";
type Mode = "sch" | "pcb" | "split" | "3d";
type Hist = { past: PcbDoc[]; doc: PcbDoc; future: PcbDoc[] };

/** Every board has its own id (one board is one account project); boards from before ids existed get one. */
const withId = (d: PcbDoc): PcbDoc => (d.id ? d : { ...d, id: uid("board") });
function loadDoc(): PcbDoc {
  try { const raw = localStorage.getItem(STORE); if (raw) { const d = parseDoc(JSON.parse(raw)); if (d) return withId(d); } } catch { /* ignore */ }
  return blankDoc();
}
function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const fileBase = (d: PcbDoc) => (d.name.trim().replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "board").slice(0, 40);
const num = (v: string, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

function NumField({ label, value, step = 0.1, min, max, onChange, testid }: { label: string; value: number; step?: number; min?: number; max?: number; onChange: (v: number) => void; testid?: string }) {
  return <label className="pcb-field"><span>{label}</span><input type="number" value={Number(value.toFixed(4))} step={step} min={min} max={max} data-testid={testid} onChange={(e) => { const v = num(e.target.value, value); if (min !== undefined && v < min) return; if (max !== undefined && v > max) return; onChange(v); }} /></label>;
}

export function PcbStudio() {
  const [hist, setHist] = useState<Hist>(() => ({ past: [], doc: loadDoc(), future: [] }));
  const doc = hist.doc;
  const [mode, setMode] = useState<Mode>("split");
  const [sel, setSel] = useState<Sel>(null);
  const [net, setNet] = useState<string | null>(null);
  const [pcbTool, setPcbTool] = useState<PcbTool>("select");
  const [schTool, setSchTool] = useState<SchTool>("select");
  const [layer, setLayer] = useState<CuLayer>("F.Cu");
  const [width, setWidth] = useState(0.4);
  const [grid, setGrid] = useState(0.25);
  const [vis, setVis] = useState<LayerVis>(DEFAULT_VIS);
  const [zoneNet, setZoneNet] = useState("GND");
  const [labelName, setLabelName] = useState("VCC");
  const [powerName, setPowerName] = useState("GND");
  const [status, setStatus] = useState("Saved automatically in this browser.");
  const [drc, setDrc] = useState<{ issues: DrcIssue[]; doc: PcbDoc } | null>(null);
  const [focus, setFocus] = useState<{ view: "sch" | "pcb"; at: Pt } | null>(null);
  const [flags, setFlags] = useState({ viewed3d: false, exported: false, reloaded: false });
  const [leftTab, setLeftTab] = useState<"library" | "layers" | "learn">("library");
  const [rightTab, setRightTab] = useState<"props" | "checks" | "export">("props");
  const [lastView, setLastView] = useState<"sch" | "pcb">("sch");
  const [libQuery, setLibQuery] = useState("");
  const [libPick, setLibPick] = useState<LibPart | null>(null);
  const [levelId, setLevelId] = useState(LEVELS[0].id);
  const [amps, setAmps] = useState(1);

  /** Apply a change. merge: fold into the previous history step (used while dragging). */
  const apply = (fn: (d: PcbDoc) => PcbDoc, opts?: { merge?: boolean }) => setHist((h) => {
    const next = fn(h.doc);
    if (next === h.doc) return h;
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* storage full: the file save still works */ }
    return { past: opts?.merge ? h.past : [...h.past.slice(-99), h.doc], doc: next, future: [] };
  });
  const docJson = useMemo(() => JSON.stringify(doc), [doc]);
  const replaceDoc = (d: PcbDoc, msg: string) => { apply(() => withId(d)); setSel(null); setNet(null); setDrc(null); setStatus(msg); };
  // Opened from "My engineering projects" (/pcb-studio?open=<id>): load that account board once, then
  // drop the parameter so a reload does not open it again over later work.
  useEffect(() => {
    const url = new URL(window.location.href);
    // Sent from Maker Studio (/pcb-studio?from=maker): the circuit waits in browser storage, read once.
    if (url.searchParams.get("from") === "maker") {
      url.searchParams.delete("from");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      let sent: { doc?: unknown; summary?: unknown } | null = null;
      try { sent = JSON.parse(localStorage.getItem(PCB_HANDOFF_KEY) ?? "null"); localStorage.removeItem(PCB_HANDOFF_KEY); } catch { /* unreadable: reported below */ }
      const p = sent ? parseDoc(sent.doc) : null;
      const summary = typeof sent?.summary === "string" ? sent.summary.slice(0, 400) : p ? `Opened ${p.name}.` : "";
      // After this render, like the account load below.
      void Promise.resolve().then(() => {
        if (!p) { setStatus("Nothing arrived from Maker Studio. Use File → Send to PCB Studio there again."); return; }
        replaceDoc(p, `${summary} Undo brings back the board you had open before.`);
      });
      return;
    }
    const id = url.searchParams.get("open");
    if (!id) return;
    url.searchParams.delete("open");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    void openFromAccount("pcb", id).then((r) => {
      const p = r.ok ? parseDoc(r.doc) : null;
      if (!p) { setStatus(r.ok ? "That board could not be read." : r.message); return; }
      replaceDoc(p, `Opened ${p.name} from your account.`);
    });
    // Runs once, when the studio first opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const undo = () => setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), doc: h.past[h.past.length - 1], future: [h.doc, ...h.future] } : h));
  const redo = () => setHist((h) => (h.future.length ? { past: [...h.past, h.doc], doc: h.future[0], future: h.future.slice(1) } : h));

  const conn = useMemo(() => connectivity(doc), [doc]);
  const rats = useMemo(() => ratsnest(doc, conn), [doc, conn]);
  const netlist = useMemo(() => buildNetlist(doc), [doc]);
  const pending = useMemo(() => pendingChanges(doc), [doc]);
  const nets = useMemo(() => [...new Set([...Object.values(doc.netlist), ...netlist.nets.keys()])].sort(), [doc.netlist, netlist]);
  const drcIssues = drc?.issues ?? null;
  const drcStale = drc !== null && drc.doc !== doc;
  const box = bbox(flatten(doc.board.outline));

  const updatePcb = () => {
    const r = syncToPcb(doc);
    apply(() => r.doc);
    setStatus(r.changes.length ? `Board updated from the schematic: ${r.changes.length} change${r.changes.length > 1 ? "s" : ""}. Placement and routing kept.` : "Board already matches the schematic.");
  };
  const runChecks = () => { const issues = runDrc(doc, conn); setDrc({ issues, doc }); setRightTab("checks"); setStatus(`DRC: ${issues.filter((i) => i.severity === "error").length} errors, ${issues.filter((i) => i.severity === "warning").length} warnings.`); };

  const addFromLibrary = (lib: LibPart) => {
    const pins = schPins(doc);
    const x = pins.length ? Math.ceil(Math.max(...pins.map((p) => p.at.x)) + 5) : 0;
    const part = addPart(doc, lib, { x, y: 0 });
    apply((d) => ({ ...d, parts: [...d.parts, part] }));
    setSel({ kind: "part", id: part.id });
    if (mode === "pcb" || mode === "3d") setMode("split");
    setStatus(`Added ${part.ref} (${lib.name}) to the schematic. Wire it, then press Update PCB.`);
  };

  const deleteSel = () => {
    const s = sel;
    if (!s) return;
    apply((d) => {
      switch (s.kind) {
        case "part": return { ...d, parts: d.parts.filter((p) => p.id !== s.id) };
        case "track": return { ...d, tracks: d.tracks.filter((t) => t.id !== s.id) };
        case "via": return { ...d, vias: d.vias.filter((t) => t.id !== s.id) };
        case "zone": return { ...d, zones: d.zones.filter((t) => t.id !== s.id) };
        case "text": return { ...d, texts: d.texts.filter((t) => t.id !== s.id) };
        case "hole": return { ...d, holes: d.holes.filter((t) => t.id !== s.id) };
        case "wire": return { ...d, wires: d.wires.filter((t) => t.id !== s.id) };
        case "label": return { ...d, labels: d.labels.filter((t) => t.id !== s.id) };
        case "vertex": return d.board.outline.length > 3 ? { ...d, board: { ...d.board, outline: d.board.outline.filter((_, i) => i !== s.index) } } : d;
      }
    });
    setSel(null);
  };
  const rotateSel = () => {
    const s = sel;
    if (s?.kind === "part") apply((d) => ({ ...d, parts: d.parts.map((p) => (p.id !== s.id ? p : lastView === "sch" || !p.pcb ? { ...p, sch: { ...p.sch, rot: (p.sch.rot + 90) % 360 } } : { ...p, pcb: { ...p.pcb, rot: (p.pcb.rot + 90) % 360 } })) }));
    if (s?.kind === "text") apply((d) => ({ ...d, texts: d.texts.map((t) => (t.id === s.id ? { ...t, rot: (t.rot + 90) % 360 } : t)) }));
  };
  const flipSel = () => { const s = sel; if (s?.kind === "part") apply((d) => ({ ...d, parts: d.parts.map((p) => (p.id === s.id && p.pcb ? { ...p, pcb: { ...p.pcb, side: p.pcb.side === "top" ? "bottom" : "top" } } : p)) })); };
  const pourPlane = () => {
    const n = nets.includes(zoneNet) ? zoneNet : nets.find((x) => /gnd/i.test(x)) ?? nets[0];
    if (!n) { setStatus("No nets yet: wire the schematic and Update PCB first."); return; }
    const id = uid("z");
    apply((d) => ({ ...d, zones: [...d.zones.filter((z) => !(z.layer === layer && z.net === n)), { id, layer, net: n, pts: flatten(d.board.outline, 0.5), clearance: Math.max(0.3, d.rules.clearance), thermal: true }] }));
    setSel({ kind: "zone", id });
    setStatus(`Poured ${n} over the whole board on ${layer}. Other nets get ${Math.max(0.3, doc.rules.clearance)} mm clearance; ${n} pads connect through thermal spokes.`);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName)) return;
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (ctrl && k === "y") { e.preventDefault(); redo(); return; }
    if (ctrl && k === "s") { e.preventDefault(); download(`${fileBase(doc)}.stembuild-pcb.json`, JSON.stringify(doc, null, 1), "application/json"); setStatus("Project file saved."); return; }
    if (ctrl) return;
    if (k === "delete" || (k === "backspace" && pcbTool !== "route")) { e.preventDefault(); deleteSel(); return; }
    if (k === "r") { rotateSel(); return; }
    if (k === "f" && lastView === "pcb") { flipSel(); return; }
    if (lastView === "pcb") {
      const map: Record<string, PcbTool> = { s: "select", x: "route", v: "via", z: "zone", t: "text", h: "hole", o: "outline", m: "measure" };
      if (k === "l") { setLayer(layer === "F.Cu" ? "B.Cu" : "F.Cu"); return; }
      if (map[k] && !(pcbTool === "route" && k === "v")) { setPcbTool(map[k]); return; }
    } else {
      const map: Record<string, SchTool> = { s: "select", w: "wire", l: "label", p: "power", q: "nc" };
      if (map[k]) setSchTool(map[k]);
    }
  };

  const openFile = async (f: File) => {
    try {
      const text = await f.text();
      if (text.length > 2_000_000) throw new Error("too large");
      const d = parseDoc(JSON.parse(text));
      if (!d) throw new Error("not a project");
      if (JSON.stringify(d) === JSON.stringify(doc)) { setFlags((x) => ({ ...x, reloaded: true })); setStatus("Project reopened: identical to the design in the editor."); return; }
      replaceDoc(d, `Opened ${f.name}.`);
    } catch { setStatus("That file is not a PCB Studio project (.stembuild-pcb.json)."); }
  };
  const exportAll = () => {
    const files = manufacturingFiles(doc);
    download(`${fileBase(doc)}-fabrication.zip`, zip(files) as BlobPart, "application/zip");
    setFlags((x) => ({ ...x, exported: true }));
    setStatus(`Exported ${files.length} files in a zip.`);
  };
  const showIssue = (view: "sch" | "pcb", at: Pt) => { setFocus({ view, at }); if (mode === "3d" || (mode === "sch" && view === "pcb") || (mode === "pcb" && view === "sch")) setMode(view); };
  const setModeTracked = (m: Mode) => { setMode(m); if (m === "3d") setFlags((x) => ({ ...x, viewed3d: true })); };

  // ───────────── panels ─────────────
  const selPart = sel?.kind === "part" ? doc.parts.find((p) => p.id === sel.id) ?? null : null;
  const selTrack = sel?.kind === "track" ? doc.tracks.find((t) => t.id === sel.id) ?? null : null;
  const selVia = sel?.kind === "via" ? doc.vias.find((t) => t.id === sel.id) ?? null : null;
  const selZone = sel?.kind === "zone" ? doc.zones.find((t) => t.id === sel.id) ?? null : null;
  const selText = sel?.kind === "text" ? doc.texts.find((t) => t.id === sel.id) ?? null : null;
  const selHole = sel?.kind === "hole" ? doc.holes.find((t) => t.id === sel.id) ?? null : null;
  const selLabel = sel?.kind === "label" ? doc.labels.find((t) => t.id === sel.id) ?? null : null;
  const selVertex = sel?.kind === "vertex" ? doc.board.outline[sel.index] : null;
  const patch = <K extends "parts" | "tracks" | "vias" | "zones" | "texts" | "holes" | "labels">(key: K, id: string, change: Partial<PcbDoc[K][number]>) =>
    apply((d) => ({ ...d, [key]: (d[key] as { id: string }[]).map((x) => (x.id === id ? { ...x, ...change } : x)) }));

  const library = <div className="pcb-lib">
    <input type="search" placeholder="Search parts…" value={libQuery} onChange={(e) => setLibQuery(e.target.value)} aria-label="Search the component library" />
    {LIB_CATEGORIES.map((cat) => {
      const items = LIBRARY.filter((p) => p.category === cat && `${p.name} ${p.value} ${p.footprint.name}`.toLowerCase().includes(libQuery.toLowerCase()));
      if (!items.length) return null;
      return <details key={cat} open={Boolean(libQuery) || cat === "Resistors" || cat === "Diodes & LEDs" || cat === "Connectors"}><summary>{cat} <small>({items.length})</small></summary>
        {items.map((p) => <div key={p.id} className={`pcb-lib-item${libPick?.id === p.id ? " is-picked" : ""}`}>
          <button type="button" className="pcb-lib-name" onClick={() => setLibPick(libPick?.id === p.id ? null : p)} aria-expanded={libPick?.id === p.id}>{p.name}</button>
          <button type="button" className="pcb-lib-add" onClick={() => addFromLibrary(p)} aria-label={`Add ${p.name}`}>Add</button>
          {libPick?.id === p.id ? <dl className="pcb-lib-info">
            <dt>Footprint</dt><dd>{p.footprint.name} · {p.footprint.pads.length} pads{p.footprint.smd ? " (SMD)" : " (through-hole)"}</dd>
            <dt>Body</dt><dd>{p.footprint.body.w} × {p.footprint.body.h} mm, {p.height} mm tall</dd>
            <dt>Pins</dt><dd>{p.symbol.pins.map((s) => `${s.num} ${s.name}`).join(" · ")}</dd>
            <dt>Datasheet</dt><dd>{p.datasheet}</dd>
            <dt>Source</dt><dd>{p.source}</dd>
            <dt>3D</dt><dd>Procedural model from the body dimensions (not a manufacturer STEP file)</dd>
            {p.note ? <><dt>Note</dt><dd>{p.note}</dd></> : null}
          </dl> : null}
        </div>)}
      </details>;
    })}
    <p className="pcb-muted">Not yet in the library (land patterns still to be checked against manufacturer drawings): {UNVERIFIED.join(", ")}.</p>
  </div>;

  const layersPanel = <div className="pcb-layers">
    <fieldset><legend>Active copper layer</legend>
      {(["F.Cu", "B.Cu"] as CuLayer[]).map((l) => <label key={l} className="pcb-check"><input type="radio" name="active-layer" checked={layer === l} onChange={() => setLayer(l)} /> <span style={{ color: LAYER_COLOURS[l] }}>■</span> {l} {l === "F.Cu" ? "(top)" : "(bottom)"}</label>)}
    </fieldset>
    <fieldset><legend>Show</legend>
      {(Object.keys(vis) as (keyof LayerVis)[]).map((k) => <label key={k} className="pcb-check"><input type="checkbox" checked={vis[k]} onChange={(e) => setVis({ ...vis, [k]: e.target.checked })} /> {k === "drc" ? "DRC markers" : k[0].toUpperCase() + k.slice(1)}</label>)}
    </fieldset>
    <fieldset><legend>Board stack-up</legend>
      <NumField label="Thickness (mm)" value={doc.board.thickness} step={0.2} min={0.4} max={3.2} onChange={(v) => apply((d) => ({ ...d, board: { ...d.board, thickness: v } }))} />
      <label className="pcb-field"><span>Solder mask</span><select value={doc.board.maskColour} onChange={(e) => apply((d) => ({ ...d, board: { ...d.board, maskColour: e.target.value as MaskColour } }))}>{Object.keys(MASK_COLOURS).map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="pcb-field"><span>Finish</span><select value={doc.board.finish} onChange={(e) => apply((d) => ({ ...d, board: { ...d.board, finish: e.target.value as "HASL" | "ENIG" } }))}><option>HASL</option><option>ENIG</option></select></label>
    </fieldset>
  </div>;

  const level = LEVELS.find((l) => l.id === levelId)!;
  const learnCtx = { doc, erc: netlist.issues, drc: drcStale ? null : drcIssues, conn, rats: rats.length, flags };
  const learnPanel = <div className="pcb-learn">
    <label className="pcb-field"><span>Level</span><select value={levelId} onChange={(e) => setLevelId(e.target.value)}>{LEVELS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
    <p>{level.goal}</p>
    {level.starter ? <button type="button" onClick={() => replaceDoc(STARTER_BY_ID[level.starter!].make(), `Loaded ${STARTER_BY_ID[level.starter!].name}.`)}>Load the starter design</button> : null}
    <ol className="pcb-tasks" data-testid="pcb-tasks">{level.tasks.map((t) => { const ok = t.done(learnCtx); return <li key={t.id} className={ok ? "is-done" : ""}><span aria-hidden>{ok ? "✓" : "○"}</span> <b>{t.text}</b>{ok ? <span className="sr-only"> (done)</span> : <small>{t.hint}</small>}</li>; })}</ol>
  </div>;

  let props: React.ReactNode;
  if (selPart) {
    const lib = LIB_BY_ID[selPart.libId];
    props = <div className="pcb-props" data-testid="pcb-props-part">
      <h3>{selPart.ref} · {lib?.name}</h3>
      <label className="pcb-field"><span>Reference</span><input value={selPart.ref} onChange={(e) => { const r = e.target.value.replace(/[^\w]/g, "").slice(0, 12); if (r && !doc.parts.some((p) => p.ref === r && p.id !== selPart.id)) patch("parts", selPart.id, { ref: r }); }} /></label>
      <label className="pcb-field"><span>Value</span><input value={selPart.value} onChange={(e) => patch("parts", selPart.id, { value: e.target.value.slice(0, 40) })} /></label>
      <p className="pcb-muted">{lib?.footprint.name} — {lib?.source}</p>
      {selPart.pcb ? <>
        <NumField label="X (mm)" testid="part-x" value={selPart.pcb.x} step={grid} onChange={(v) => patch("parts", selPart.id, { pcb: { ...selPart.pcb!, x: v } })} />
        <NumField label="Y (mm)" testid="part-y" value={selPart.pcb.y} step={grid} onChange={(v) => patch("parts", selPart.id, { pcb: { ...selPart.pcb!, y: v } })} />
        <label className="pcb-field"><span>Rotation</span><select value={selPart.pcb.rot} onChange={(e) => patch("parts", selPart.id, { pcb: { ...selPart.pcb!, rot: Number(e.target.value) } })}>{[0, 90, 180, 270].map((r) => <option key={r} value={r}>{r}°</option>)}</select></label>
        <label className="pcb-field"><span>Side</span><select value={selPart.pcb.side} onChange={(e) => patch("parts", selPart.id, { pcb: { ...selPart.pcb!, side: e.target.value as "top" | "bottom" } })}><option value="top">Top</option><option value="bottom">Bottom</option></select></label>
        <label className="pcb-check"><input type="checkbox" checked={Boolean(selPart.pcb.locked)} onChange={(e) => patch("parts", selPart.id, { pcb: { ...selPart.pcb!, locked: e.target.checked || undefined } })} /> Locked</label>
      </> : <p className="pcb-muted">Not on the board yet: press Update PCB.</p>}
      <p className="pcb-muted">Nets: {[...new Set(Object.entries(doc.netlist).filter(([k]) => k.startsWith(`${selPart.ref}.`)).map(([k, v]) => `${k.split(".")[1]}→${v}`))].join(", ") || "none yet"}</p>
      <div className="pcb-row"><button type="button" onClick={rotateSel}>Rotate (R)</button><button type="button" onClick={flipSel} disabled={!selPart.pcb}>Flip side (F)</button><button type="button" onClick={deleteSel}>Delete</button></div>
    </div>;
  } else if (selTrack) {
    const len = selTrack.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - selTrack.pts[i].x, q.y - selTrack.pts[i].y), 0);
    props = <div className="pcb-props"><h3>Track</h3>
      <label className="pcb-field"><span>Layer</span><select value={selTrack.layer} onChange={(e) => patch("tracks", selTrack.id, { layer: e.target.value as CuLayer })}><option>F.Cu</option><option>B.Cu</option></select></label>
      <NumField label="Width (mm)" value={selTrack.width} step={0.05} min={0.05} max={10} onChange={(v) => patch("tracks", selTrack.id, { width: v })} />
      <p className="pcb-muted">Length {len.toFixed(2)} mm{net ? ` · net ${net}` : ""}</p>
      <button type="button" onClick={deleteSel}>Delete track</button></div>;
  } else if (selVia) {
    props = <div className="pcb-props"><h3>Via</h3>
      <NumField label="Diameter (mm)" value={selVia.d} step={0.05} min={0.2} max={5} onChange={(v) => patch("vias", selVia.id, { d: v })} />
      <NumField label="Drill (mm)" value={selVia.drill} step={0.05} min={0.1} max={4} onChange={(v) => patch("vias", selVia.id, { drill: v })} />
      <button type="button" onClick={deleteSel}>Delete via</button></div>;
  } else if (selZone) {
    const zf = conn.zones.find((z) => z.zone.id === selZone.id);
    props = <div className="pcb-props"><h3>Copper zone</h3>
      <label className="pcb-field"><span>Net</span><select value={selZone.net} onChange={(e) => patch("zones", selZone.id, { net: e.target.value })}>{[...new Set([selZone.net, ...nets])].map((n) => <option key={n}>{n}</option>)}</select></label>
      <label className="pcb-field"><span>Layer</span><select value={selZone.layer} onChange={(e) => patch("zones", selZone.id, { layer: e.target.value as CuLayer })}><option>F.Cu</option><option>B.Cu</option></select></label>
      <NumField label="Clearance (mm)" value={selZone.clearance} step={0.05} min={0.1} max={5} onChange={(v) => patch("zones", selZone.id, { clearance: v })} />
      <label className="pcb-check"><input type="checkbox" checked={selZone.thermal} onChange={(e) => patch("zones", selZone.id, { thermal: e.target.checked })} /> Thermal reliefs on through-hole pads</label>
      <p className="pcb-muted">Filled {zf?.filledMm2.toFixed(0) ?? 0} mm² · {zf?.islands.length ?? 0} isolated island(s). The fill updates automatically after every edit.</p>
      <button type="button" onClick={deleteSel}>Delete zone</button></div>;
  } else if (selText) {
    props = <div className="pcb-props"><h3>Silkscreen text</h3>
      <label className="pcb-field"><span>Text</span><input data-testid="silk-text" value={selText.text} onChange={(e) => patch("texts", selText.id, { text: e.target.value.slice(0, 60) })} /></label>
      <NumField label="Height (mm)" value={selText.size} step={0.1} min={0.6} max={10} onChange={(v) => patch("texts", selText.id, { size: v })} />
      <NumField label="X (mm)" value={selText.x} step={grid} onChange={(v) => patch("texts", selText.id, { x: v })} />
      <NumField label="Y (mm)" value={selText.y} step={grid} onChange={(v) => patch("texts", selText.id, { y: v })} />
      <label className="pcb-field"><span>Side</span><select value={selText.side} onChange={(e) => patch("texts", selText.id, { side: e.target.value as "top" | "bottom" })}><option value="top">Top</option><option value="bottom">Bottom (mirrored)</option></select></label>
      <button type="button" onClick={deleteSel}>Delete text</button></div>;
  } else if (selHole) {
    props = <div className="pcb-props"><h3>Mounting hole</h3>
      <NumField label="Drill (mm)" value={selHole.drill} step={0.1} min={0.2} max={12} onChange={(v) => patch("holes", selHole.id, { drill: v })} />
      <NumField label="X (mm)" value={selHole.x} step={grid} onChange={(v) => patch("holes", selHole.id, { x: v })} />
      <NumField label="Y (mm)" value={selHole.y} step={grid} onChange={(v) => patch("holes", selHole.id, { y: v })} />
      <label className="pcb-check"><input type="checkbox" checked={selHole.plated} onChange={(e) => patch("holes", selHole.id, e.target.checked ? { plated: true, pad: selHole.drill + 2 } : { plated: false, pad: undefined })} /> Plated with copper pad</label>
      <p className="pcb-muted">M2.5: 2.7 mm · M3: 3.2 mm · M4: 4.3 mm clearance holes (ISO 273, medium).</p>
      <button type="button" onClick={deleteSel}>Delete hole</button></div>;
  } else if (selLabel) {
    props = <div className="pcb-props"><h3>{selLabel.nc ? "No-connect flag" : selLabel.power ? "Power port" : "Net label"}</h3>
      {!selLabel.nc ? <label className="pcb-field"><span>Net name</span><input value={selLabel.name} onChange={(e) => { const v = e.target.value.replace(/\s+/g, "_").slice(0, 40); if (v) patch("labels", selLabel.id, { name: v }); }} /></label> : null}
      <button type="button" onClick={deleteSel}>Delete</button></div>;
  } else if (selVertex && sel?.kind === "vertex") {
    const i = sel.index;
    const setV = (c: Partial<{ x: number; y: number; r: number }>) => apply((d) => ({ ...d, board: { ...d.board, outline: d.board.outline.map((v, k) => (k === i ? { ...v, ...c } : v)) } }));
    props = <div className="pcb-props"><h3>Outline corner {i + 1}</h3>
      <NumField label="X (mm)" value={selVertex.x} step={grid} onChange={(v) => setV({ x: v })} />
      <NumField label="Y (mm)" value={selVertex.y} step={grid} onChange={(v) => setV({ y: v })} />
      <NumField label="Corner radius (mm)" value={selVertex.r ?? 0} step={0.5} min={0} max={500} onChange={(v) => setV({ r: v })} />
      <button type="button" onClick={deleteSel} disabled={doc.board.outline.length <= 3}>Delete corner</button></div>;
  } else props = <BoardProps doc={doc} apply={apply} box={box} amps={amps} setAmps={setAmps} setStatus={setStatus} />;

  const ercErrors = netlist.issues.filter((i) => i.severity === "error").length;
  const checks = <div className="pcb-checks" data-testid="pcb-checks">
    <section><h3>Schematic → board</h3>
      {pending.length ? <><p>{pending.length} change{pending.length > 1 ? "s" : ""} not on the board yet:</p><ul className="pcb-list">{pending.slice(0, 12).map((c, i) => <li key={i}>{c.text}</li>)}{pending.length > 12 ? <li>…and {pending.length - 12} more</li> : null}</ul><button type="button" onClick={updatePcb}>Update PCB from schematic</button></> : <p className="pcb-ok">Board matches the schematic.</p>}
    </section>
    <section><h3>ERC <small>({ercErrors} errors, {netlist.issues.length - ercErrors} warnings)</small></h3>
      {netlist.issues.length ? <ul className="pcb-issues">{netlist.issues.map((x, i) => <li key={i} className={`is-${x.severity}`}><button type="button" onClick={() => showIssue("sch", x.at)}>{x.message}</button></li>)}</ul> : <p className="pcb-ok">No electrical rule problems.</p>}
    </section>
    <section><h3>Design rules</h3>
      <label className="pcb-field"><span>Preset</span><select value={RULE_PRESETS.some((r) => r.name === doc.rules.name) ? doc.rules.name : "custom"} onChange={(e) => { const r = RULE_PRESETS.find((x) => x.name === e.target.value); if (r) apply((d) => ({ ...d, rules: { ...r } })); }}>{RULE_PRESETS.map((r) => <option key={r.name}>{r.name}</option>)}<option value="custom" disabled>Custom</option></select></label>
      <details><summary>Edit rule values</summary>
        {(["clearance", "track", "viaDrill", "viaDia", "annular", "hole", "holeToHole", "edge", "silkWidth", "maskExpansion"] as (keyof Rules)[]).map((k) => <NumField key={k} label={`${k} (mm)`} value={doc.rules[k] as number} step={0.01} min={0} max={20} onChange={(v) => apply((d) => ({ ...d, rules: { ...d.rules, [k]: v, name: RULE_PRESETS.some((r) => r.name === d.rules.name) ? `${d.rules.name} (edited)` : d.rules.name } }))} />)}
        <p className="pcb-muted">Presets are conservative typical values, not any fab&apos;s guarantee. Enter your fab&apos;s published numbers.</p>
      </details>
      <button type="button" className="pcb-primary" onClick={runChecks} data-testid="run-drc">Run DRC</button>
      {drcIssues ? <>
        <p data-testid="drc-summary" className={drcIssues.some((d) => d.severity === "error") ? "pcb-bad" : "pcb-ok"}>{drcStale ? "(design changed since this run) " : ""}{drcIssues.filter((d) => d.severity === "error").length} errors, {drcIssues.filter((d) => d.severity === "warning").length} warnings</p>
        <ul className="pcb-issues">{drcIssues.map((x, i) => <li key={i} className={`is-${x.severity}`}><button type="button" onClick={() => showIssue("pcb", x.at)}>{x.message}</button>{x.why ? <small>{x.why}</small> : null}</li>)}</ul>
      </> : <p className="pcb-muted">Unrouted connections right now: {rats.length}.</p>}
    </section>
  </div>;

  const files = rightTab === "export" ? manufacturingFiles(doc) : [];
  const exportPanel = <div className="pcb-export">
    <button type="button" className="pcb-primary" onClick={exportAll} data-testid="export-zip">Download all (.zip)</button>
    {drcIssues === null || drcStale ? <p className="pcb-warn">Run DRC before ordering boards.</p> : drcIssues.some((d) => d.severity === "error") ? <p className="pcb-warn">DRC has errors: fix them before ordering.</p> : null}
    <ul className="pcb-files">{files.map((f) => <li key={f.name}><button type="button" onClick={() => download(f.name, f.content, f.name.endsWith(".json") ? "application/json" : "text/plain")}>{f.name}</button><small>{f.what}</small></li>)}</ul>
    <p className="pcb-muted">Gerber RS-274X X2 (mm, 4.6), Excellon drill (plated and unplated separately), KiCad-style BOM and position CSV. These outputs are checked by an independent Gerber/Excellon parser in STEMBuild&apos;s automated tests. Always check them in your fab&apos;s own viewer before ordering. The 3D model (.glb) is exported from the 3D view.</p>
  </div>;

  // ───────────── toolbar ─────────────
  const showPcbTools = mode === "pcb" || mode === "split";
  const showSchTools = mode === "sch" || mode === "split";
  const toolbar = <>
    <details className="pcb-menu"><summary className="ws-icon-btn">File ▾</summary>
      <div className="pcb-menu-body" role="menu" onClick={(e) => { if ((e.target as HTMLElement).closest("button")) (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }} onChange={(e) => { (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }}>
        <button type="button" role="menuitem" onClick={() => replaceDoc(blankDoc(), "New blank board: 50 × 40 mm with 2 mm corners. Start in the schematic.")}>New blank board</button>
        <div className="pcb-menu-head">Starter designs</div>
        {STARTERS.map((s) => <button key={s.id} type="button" role="menuitem" onClick={() => replaceDoc(s.make(), `Loaded ${s.name}${s.routed ? " (fully routed)" : " (placed, ready to route)"}.`)} title={s.summary}>{s.level} · {s.name}</button>)}
        <div className="pcb-menu-head">Project file</div>
        <button type="button" role="menuitem" onClick={() => { download(`${fileBase(doc)}.stembuild-pcb.json`, JSON.stringify(doc, null, 1), "application/json"); setStatus("Project file saved."); }}>Save project (Ctrl+S)</button>
        <label className="pcb-file-open">Open project…<input type="file" accept=".json,application/json" data-testid="open-project" onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = ""; }} /></label>
      </div>
    </details>
    <AccountSave kind="pcb" label="PCB Studio" docId={doc.id ?? ""} name={doc.name} raw={docJson} summary={summarizePcbDoc(doc)}
      note={(_, text) => setStatus(text)} onOpen={(d) => { const p = parseDoc(d); if (p) replaceDoc(p, `Opened ${p.name} from your account.`); }} />
    <input className="pcb-name" aria-label="Board name" value={doc.name} onChange={(e) => apply((d) => ({ ...d, name: e.target.value.slice(0, 80) }))} />
    <button type="button" className="ws-icon-btn" onClick={undo} disabled={!hist.past.length} aria-label="Undo" title="Undo (Ctrl+Z)">↶</button>
    <button type="button" className="ws-icon-btn" onClick={redo} disabled={!hist.future.length} aria-label="Redo" title="Redo (Ctrl+Y)">↷</button>
    <span className="ws-sep" />
    <div className="pcb-seg" role="group" aria-label="View">
      {([["sch", "Schematic"], ["pcb", "Board"], ["split", "Split"], ["3d", "3D"]] as [Mode, string][]).map(([m, l]) => <button key={m} type="button" aria-pressed={mode === m} className={mode === m ? "active" : ""} onClick={() => setModeTracked(m)}>{l}</button>)}
    </div>
    <span className="ws-sep" />
    {showSchTools ? <div className="pcb-seg" role="group" aria-label="Schematic tools">
      {([["select", "Select", "S"], ["wire", "Wire", "W"], ["label", "Label", "L"], ["power", "Power", "P"], ["nc", "No-connect", "Q"]] as [SchTool, string, string][]).map(([t, l, key]) => <button key={t} type="button" aria-pressed={schTool === t} className={schTool === t ? "active" : ""} onClick={() => { setSchTool(t); setLastView("sch"); }} title={`${l} (${key})`}>{l}</button>)}
    </div> : null}
    {showSchTools && schTool === "label" ? <input className="pcb-small" aria-label="Label net name" value={labelName} onChange={(e) => setLabelName(e.target.value.replace(/\s+/g, "_").slice(0, 40))} /> : null}
    {showSchTools && schTool === "power" ? <select aria-label="Power port" value={powerName} onChange={(e) => setPowerName(e.target.value)}>{["GND", "VCC", "+5V", "+3V3", "+12V", "VBAT"].map((n) => <option key={n}>{n}</option>)}</select> : null}
    {showSchTools ? <button type="button" className={pending.length ? "pcb-primary" : ""} onClick={updatePcb} data-testid="update-pcb" title="Push the schematic's netlist to the board, keeping placement and routing">Update PCB{pending.length ? ` (${pending.length})` : ""}</button> : null}
    {showPcbTools ? <>
      <span className="ws-sep" />
      <div className="pcb-seg" role="group" aria-label="Board tools">
        {([["select", "Select", "S"], ["route", "Route", "X"], ["via", "Via", "V"], ["zone", "Zone", "Z"], ["text", "Text", "T"], ["hole", "Hole", "H"], ["outline", "Outline", "O"], ["measure", "Measure", "M"]] as [PcbTool, string, string][]).map(([t, l, key]) => <button key={t} type="button" aria-pressed={pcbTool === t} className={pcbTool === t ? "active" : ""} onClick={() => { setPcbTool(t); setLastView("pcb"); }} title={`${l} (${key})`}>{l}</button>)}
      </div>
      <select aria-label="Active layer" value={layer} onChange={(e) => setLayer(e.target.value as CuLayer)} style={{ borderLeft: `6px solid ${LAYER_COLOURS[layer]}` }}><option>F.Cu</option><option>B.Cu</option></select>
      <select aria-label="Track width" value={width} onChange={(e) => setWidth(Number(e.target.value))}>{[0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.5, 2.0].map((w) => <option key={w} value={w}>{w} mm</option>)}</select>
      <select aria-label="Grid" value={grid} onChange={(e) => setGrid(Number(e.target.value))}>{[0.1, 0.25, 0.5, 1.0, 1.27, 2.54].map((g) => <option key={g} value={g}>grid {g}</option>)}</select>
      {pcbTool === "zone" ? <select aria-label="Zone net" value={zoneNet} onChange={(e) => setZoneNet(e.target.value)}>{[...new Set([zoneNet, ...nets])].map((n) => <option key={n}>{n}</option>)}</select> : null}
      <button type="button" onClick={pourPlane} data-testid="pour-plane" title="Copper pour over the whole board on the active layer">Pour {nets.includes(zoneNet) ? zoneNet : "GND"} plane</button>
    </> : null}
    <span className="ws-sep" />
    <button type="button" onClick={runChecks}>DRC</button>
  </>;

  const sch = <SchCanvas doc={doc} apply={apply} netlist={netlist} erc={netlist.issues} sel={sel} setSel={(s) => { setSel(s); setLastView("sch"); }} tool={schTool} setTool={setSchTool} net={net} setNet={setNet} labelName={labelName} powerName={powerName} focus={focus?.view === "sch" ? focus.at : null} onStatus={setStatus} />;
  const pcb = <PcbCanvas doc={doc} apply={apply} conn={conn} rats={rats} drc={drcStale ? null : drcIssues} sel={sel} setSel={(s) => { setSel(s); setLastView("pcb"); }} tool={pcbTool} setTool={setPcbTool} layer={layer} setLayer={setLayer} width={width} grid={grid} vis={vis} net={net} setNet={setNet} zoneNet={zoneNet} focus={focus?.view === "pcb" ? focus.at : null} onStatus={setStatus} />;

  return <div className="pcb-studio" onKeyDown={onKeyDown}>
    <WorkspaceShell id="pcb-studio" label="PCB Studio workspace" title={<strong>PCB Studio</strong>} toolbar={toolbar}
      left={{ title: "Library", defaultSize: 270, content: <div className="pcb-side">
        <div className="pcb-tabs" role="tablist">{(["library", "layers", "learn"] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={leftTab === t} className={leftTab === t ? "active" : ""} onClick={() => setLeftTab(t)}>{t === "library" ? "Parts" : t === "layers" ? "Layers" : "Learn"}</button>)}</div>
        {leftTab === "library" ? library : leftTab === "layers" ? layersPanel : learnPanel}
      </div> }}
      right={{ title: "Inspector", defaultSize: 330, content: <div className="pcb-side">
        <div className="pcb-tabs" role="tablist">{(["props", "checks", "export"] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={rightTab === t} className={rightTab === t ? "active" : ""} onClick={() => setRightTab(t)}>{t === "props" ? "Properties" : t === "checks" ? `Checks${drcIssues && !drcStale ? ` (${drcIssues.filter((d) => d.severity === "error").length})` : ""}` : "Export"}</button>)}</div>
        {rightTab === "props" ? props : rightTab === "checks" ? checks : exportPanel}
      </div> }}>
      <div className={`pcb-views mode-${mode}`} onPointerDownCapture={(e) => { const t = e.target as HTMLElement; if (t.closest(".sch-canvas")) setLastView("sch"); else if (t.closest(".pcb-canvas")) setLastView("pcb"); }}>
        {mode === "sch" ? sch : mode === "pcb" ? pcb : mode === "split" ? <>{sch}{pcb}</> : <Pcb3D doc={doc} onStatus={setStatus} />}
      </div>
      <div className="pcb-status" role="status" aria-live="polite" data-testid="pcb-status">{status}<span className="pcb-status-right">{doc.parts.length} parts · {nets.length} nets · {rats.length} unrouted · {box.w.toFixed(1)} × {box.h.toFixed(1)} mm</span></div>
    </WorkspaceShell>
  </div>;
}

function BoardProps({ doc, apply, box, amps, setAmps, setStatus }: { doc: PcbDoc; apply: (fn: (d: PcbDoc) => PcbDoc) => void; box: { w: number; h: number }; amps: number; setAmps: (v: number) => void; setStatus: (s: string) => void }) {
  const [w, setW] = useState(Number(box.w.toFixed(2)));
  const [h, setH] = useState(Number(box.h.toFixed(2)));
  const [r, setR] = useState(doc.board.outline[0]?.r ?? 0);
  const [cw, setCw] = useState(10);
  const [ch, setCh] = useState(5);
  return <div className="pcb-props" data-testid="pcb-props-board">
    <h3>Board</h3>
    <p className="pcb-muted">{doc.board.outline.length}-corner outline, {box.w.toFixed(2)} × {box.h.toFixed(2)} mm, {doc.board.cutouts.length} cutout(s), {doc.holes.length} mounting hole(s). Use the Outline tool (O) to drag corners or add new ones for an irregular shape.</p>
    <fieldset><legend>Rectangular outline</legend>
      <NumField label="Width (mm)" testid="board-w" value={w} step={0.5} min={5} max={500} onChange={setW} />
      <NumField label="Height (mm)" testid="board-h" value={h} step={0.5} min={5} max={500} onChange={setH} />
      <NumField label="Corner radius (mm)" testid="board-r" value={r} step={0.5} min={0} max={Math.min(w, h) / 2} onChange={setR} />
      <button type="button" data-testid="apply-outline" onClick={() => { apply((d) => ({ ...d, board: { ...d.board, outline: roundedRect(w, h, r) } })); setStatus(`Outline set to ${w} × ${h} mm with ${r} mm corners.`); }}>Apply outline</button>
    </fieldset>
    <fieldset><legend>Cutout (slot or window)</legend>
      <NumField label="Width (mm)" value={cw} step={0.5} min={1} max={400} onChange={setCw} />
      <NumField label="Height (mm)" value={ch} step={0.5} min={1} max={400} onChange={setCh} />
      <div className="pcb-row">
        <button type="button" onClick={() => apply((d) => { const b = bbox(flatten(d.board.outline)); return { ...d, board: { ...d.board, cutouts: [...d.board.cutouts, roundedRect(cw, ch, Math.min(cw, ch) / 2 - 0.01, (b.minX + b.maxX - cw) / 2, (b.minY + b.maxY - ch) / 2)] } }; })}>Add centred cutout</button>
        <button type="button" disabled={!doc.board.cutouts.length} onClick={() => apply((d) => ({ ...d, board: { ...d.board, cutouts: d.board.cutouts.slice(0, -1) } }))}>Remove last</button>
      </div>
    </fieldset>
    <fieldset><legend>Track width calculator (IPC-2221, outer layer, 1 oz, 10 °C rise)</legend>
      <NumField label="Current (A)" value={amps} step={0.1} min={0} max={30} onChange={setAmps} />
      <p data-testid="ipc-width">Minimum width: <b>{amps > 0 ? ipc2221Width(amps).toFixed(2) : "0.00"} mm</b> ({amps > 0 ? (ipc2221Width(amps) / 0.0254).toFixed(1) : 0} mil)</p>
    </fieldset>
    <p className="pcb-muted">Rules: {doc.rules.name}. Clearance {doc.rules.clearance} mm, track {doc.rules.track} mm, via {doc.rules.viaDia}/{doc.rules.viaDrill} mm.</p>
  </div>;
}
