"use client";

// STEMBuild 3D Engineering Workshop: one project, one 3D space, several modes. This component holds
// the project state (undo / redo, autosave, files) and the panels; the engineering models live in
// src/lib/workshop and the 3D view in viewport.ts.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { MachineRunner, type RunnerSnapshot } from "./machine-runner";
import { CodePanel, TestLab } from "./test-lab";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { useStoredValue } from "@/lib/use-stored-value";
import { featureKey, type EvalResult, type PartDef } from "@/lib/workshop/cad";
import { PART_TEMPLATES, STOCK, STOCK_BY_ID } from "@/lib/workshop/catalog";
import { KIT_MODELS } from "@/lib/workshop/catalog-kit";
import { FitFaces } from "./fit-faces";
import { CopyTools } from "./copy-tools";
import { boxOverlap, worldBox, type Transform } from "@/lib/workshop/fit";
import { freeSpot, moveBody as moveWithChildren, posedBodies, poseOf, toTransform, worldBounds, type LocalBox } from "@/lib/workshop/kinematics";
import { boxMesh } from "@/lib/workshop/blueprint";
import { DRAWING_NOTE } from "@/lib/workshop/tasks";
import { BlueprintViewer, type BlueprintSubject } from "./blueprint-viewer";
import { SketchBoard } from "./sketch-board";
import { AssemblyGuidePanel } from "./assembly-guide-panel";
import type { GuideItem, GuideJoint } from "@/lib/workshop/assembly-guide";
import { checkInterference, type Clash } from "@/lib/workshop/kernel-client";
import { AssemblyTools, solidSpecs } from "./assembly-tools";
import { WirePanel } from "./wire-panel";
import { MachineControls } from "./machine-controls";
import { decodePart } from "@/lib/workshop/share";
import { connect, linkElectronics, pinLabel, pinsOf, pinWorld, unlinkElectronics } from "@/lib/workshop/wiring";
import type { ViewPin, ViewWire } from "./viewport";
import { buildPart } from "@/lib/workshop/kernel-client";
import { newProject, parseProject, wid, type Body, type WorkshopProject } from "@/lib/workshop/project";
import { MachineAudio } from "@/lib/workshop/audio";
import { WorkshopViewport, type ViewBody } from "./viewport";
import { PartEditor } from "./part-editor";
import { PrinterPanel } from "./printer-panel";
import { ComparePanel, CompareRig, CompareStage } from "./compare-lab";
import { POWDER_FOR, type Estimate } from "@/lib/print/compare";
import { PowderPanel, PowderRig, PowderStage } from "./powder-lab";
import { ResinPanel, ResinRig, ResinStage } from "./resin-lab";
import { PrinterRig } from "./printer-rig";
import type { Quality } from "./printer-scene";
import { lowPowerGraphics } from "@/components/three/primitives";
import { PRINTER_BY_ID } from "@/lib/workshop/slicer";
import { manifest } from "@/lib/workshop/manifest";
import type { PrintRecord } from "@/lib/workshop/project";
import { BodyProperties } from "./body-properties";
import { DrawingButton } from "./drawing-button";
import { ProjectFiles, type GcodeFile } from "./project-files";
import { EnclosurePanel } from "./enclosure-panel";
import { GroupTools } from "./group-tools";
import { MeasureTool } from "./measure-tool";
import { loadMyParts, saveMyPart, type MyPart } from "./my-parts";
import { AccountOpen, AccountSave, openFromAccount } from "@/components/workspace/account-save";
import { summarizeWorkshopDoc } from "@/lib/workshop/account-save";
import { loadWorkshopProjectForReview } from "@/lib/engineering-project-actions";
import { changedPath, emptyHistory, groupKey, record, redo as redoHistory, undo as undoHistory, type History } from "@/lib/workshop/history";

/** One undo step: the project file and the part being designed (null when none is open). */
type Snap = { raw: string; edit: PartDef | null };

export type Mode = "assemble" | "part" | "print" | "wire" | "code" | "simulate";
const PROJECT_KEY = "stembuild-workshop-project-v1";
const NAMES = ["My First Robot Car", "Automatic Smart Dustbin", "Smart Irrigation Machine", "Robotic Arm", "Automatic Gate", "Smart Walking Stick", "Custom Engineering Project"];
// Everything that changes the built geometry or its colour regions.
const partKey = (p: PartDef) => JSON.stringify([p.params, p.mounts, p.scale ?? 1, p.colour ?? ""]) + featureKey(p.features);

export function Workshop() {
  // Teacher review (/workshop?review=<id>): a student's project is held in memory only, so the
  // teacher's own browser project is untouched and nothing is saved anywhere.
  const [reviewId] = useState(() => new URL(window.location.href).searchParams.get("review"));
  const [review, setReview] = useState<{ student: string; updatedAt: string } | { error: string } | null>(null);
  const [storedRaw, setStoredRaw] = useStoredValue(PROJECT_KEY);
  const [reviewRaw, setReviewRaw] = useState<string | null>(null);
  const raw = reviewId ? reviewRaw : storedRaw;
  const setRaw = reviewId ? setReviewRaw : setStoredRaw;
  // The virtual printer: created the first time the 3D print mode opens, kept while the page is open.
  const [rig, setRig] = useState<PrinterRig | null>(null);
  const [quality, setQuality] = useState<Quality>(() => (typeof window !== "undefined" && lowPowerGraphics() ? "low" : "high"));
  const printerHost = useRef<HTMLDivElement>(null);
  // 3D print technology: filament (FDM, the 3D printer rig) resin (SLA / MSLA / DLP) or powder (SLS, metal, binder jetting).
  const [printTech, setPrintTech] = useState<"compare" | "fdm" | "resin" | "powder">("fdm");
  const [compareRig] = useState(() => new CompareRig());
  const [fdmPart, setFdmPart] = useState<string | undefined>(undefined);
  const [resinRig] = useState(() => new ResinRig());
  const [powderRig] = useState(() => new PowderRig());
  useEffect(() => () => { resinRig.dispose(); powderRig.dispose(); compareRig.dispose(); }, [resinRig, powderRig, compareRig]);
  const project = useMemo(() => (raw ? parseProject(raw) : null), [raw]);
  // Undo / redo: each step keeps the project and the part being designed (saved or not), so one
  // Ctrl+Z reverses one command wherever it was made.
  const [hist, setHist] = useState<History<Snap>>(emptyHistory);
  const [mode, setMode] = useState<Mode>("assemble");
  const [sel, setSel] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<PartDef | null>(null);
  const [log, setLog] = useState<{ at: number; kind: "info" | "warn" | "error"; text: string }[]>([]);
  const [meshes, setMeshes] = useState<Record<string, { key: string; result?: EvalResult; error?: string }>>({});
  const [explode, setExplode] = useState(0);
  const [explodeStyle, setExplodeStyle] = useState<"layers" | "apart">("layers");
  // G-code sliced in this session (large, so kept in memory, not in the project file).
  const [gcodes, setGcodes] = useState<GcodeFile[]>([]);
  const [blueprintOpen, setBlueprintOpen] = useState(false);
  const [drawNew, setDrawNew] = useState<PartDef | null>(null);
  const [gizmo, setGizmo] = useState<"translate" | "rotate">("translate");
  const [newName, setNewName] = useState(NAMES[0]);
  // Wiring: the pin picked by the first click in the 3D view, and a traced net to highlight.
  const [pickedPin, setPickedPin] = useState<string | null>(null);
  /** Set when a part is added: the view zooms out to show it. */
  const frameNext = useRef(false);
  // The virtual controller: created the first time Code or Test opens; it reads the live project each frame.
  const [runner, setRunner] = useState<MachineRunner | null>(null);
  // A share link (#print=…): the part to print, read once from the address.
  const [shared, setShared] = useState<PartDef | null>(() => (typeof window !== "undefined" && window.location.hash.startsWith("#print=") ? decodePart(window.location.hash.slice(7)) : null));
  const [sharedReady, setSharedReady] = useState<PartDef | null>(null);
  useEffect(() => {
    if (!sharedReady || !rig) return;
    const t = window.setTimeout(() => { void rig.prepare(sharedReady); setSharedReady(null); }, 300);
    return () => window.clearTimeout(t);
  });
  const live = useRef<{ project: WorkshopProject | null; meshes: typeof meshes }>({ project: null, meshes: {} });
  const runSnap = useSyncExternalStore(runner ? runner.subscribe : noSubscribe, runner ? runner.getSnapshot : noSnapshot, runner ? runner.getSnapshot : noSnapshot);
  const running = runSnap.state === "running" || runSnap.state === "paused";
  const [traced, setTraced] = useState<string[]>([]);
  const [myParts, setMyParts] = useState<MyPart[]>(() => (typeof window === "undefined" ? [] : loadMyParts()));
  const [volume, setVolume] = useState(0.5);
  const [muted, setMuted] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<WorkshopViewport | null>(null);
  const audio = useRef<MachineAudio | null>(null);

  const note = (kind: "info" | "warn" | "error", text: string) => setLog((l) => [...l.slice(-199), { at: Date.now(), kind, text }]);
  /**
   * A command changed the project: one undo step. `merge`: a stream of small changes (typing the
   * name, dragging a part, typing code) — changes to the same thing close together are one step.
   */
  const commit = (next: WorkshopProject, merge = false) => {
    const s = JSON.stringify({ ...next, updatedAt: Date.now() });
    if (raw) setHist((h) => record(h, { raw, edit: editing }, merge ? `project:${groupKey(changedPath(project, next))}` : undefined));
    setRaw(s);
  };
  /** A change to the part being designed (not yet saved): one undo step, typing in one field grouped. */
  const editPart = (next: PartDef | null, group?: string) => {
    if (raw) setHist((h) => record(h, { raw, edit: editing }, group));
    setEditing(next);
  };
  const restoreSnap = (s: Snap) => { setRaw(s.raw); setEditing(s.edit); };
  const undo = () => { if (!raw) return false; const r = undoHistory(hist, { raw, edit: editing }); if (!r) return false; setHist(r.history); restoreSnap(r.restore); return true; };
  const redo = () => { if (!raw) return false; const r = redoHistory(hist, { raw, edit: editing }); if (!r) return false; setHist(r.history); restoreSnap(r.restore); return true; };
  // Ctrl+Z undoes, Ctrl+Y or Ctrl+Shift+Z redoes. Text fields keep their own undo; the drawing board has its own.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || drawNew) return;
      const el = e.target as HTMLElement | null, tag = el?.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable || (tag === "INPUT" && !["checkbox", "radio", "range", "button"].includes((el as HTMLInputElement).type))) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (key === "y" || (key === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  });

  // Build meshes for custom parts (in the geometry worker) whenever a part's geometry changes.
  useEffect(() => {
    if (!project) return;
    let live = true;
    for (const p of project.parts) {
      const key = partKey(p);
      if (meshes[p.id]?.key === key) continue;
      buildPart(p).then((result) => { if (live) setMeshes((m) => ({ ...m, [p.id]: { key, result } })); })
        .catch((e: Error) => { if (live) setMeshes((m) => ({ ...m, [p.id]: { key, error: e.message } })); });
    }
    return () => { live = false; };
  }, [project, meshes]);

  // Viewport lifecycle.
  useEffect(() => {
    if (!host.current) return;
    const v = new WorkshopViewport(host.current);
    view.current = v;
    audio.current = new MachineAudio();
    return () => { v.dispose(); view.current = null; audio.current?.dispose(); audio.current = null; };
  }, [project !== null]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = view.current; if (!v) return; v.onSelect = (id) => setSel(id); }, [project]);
  // Opened from "My engineering projects" (/workshop?open=<id>): load that account project once, then
  // drop the parameter so a reload does not open it again over later work.
  useEffect(() => {
    if (!reviewId) return;
    void loadWorkshopProjectForReview(reviewId).then((r) => {
      if (r.ok) { setReviewRaw(JSON.stringify(r.doc)); setReview({ student: r.student, updatedAt: r.updatedAt }); }
      else setReview({ error: r.message });
    }, () => setReview({ error: "Could not reach the server. Check your connection and try again." }));
  }, [reviewId]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("open");
    if (!id || reviewId) return;
    url.searchParams.delete("open");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    void openFromAccount("workshop", id).then((r) => {
      if (!r.ok) { note("error", r.message); return; }
      const opened = r.doc as WorkshopProject;
      const current = live.current.project;
      if (current && current.id !== opened.id && !window.confirm(`Open “${opened.name}” from your account? The project open now (“${current.name}”) will be replaced: use File → Save project file first if it is not saved to your account.`)) return;
      setRaw(JSON.stringify(opened)); setHist(emptyHistory()); setEditing(null); setSel(null);
      note("info", `Opened ${opened.name} from your account.`);
    });
    // Runs once, when the Workshop first opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { view.current?.setGizmoMode(gizmo); }, [gizmo]);
  const getView = useCallback(() => view.current, []);
  useEffect(() => { audio.current?.setVolume(volume); }, [volume]);
  useEffect(() => { audio.current?.setMuted(muted); }, [muted]);

  // What the viewport shows: the assembly, or the part being designed.
  // Where every body really is: its placement moved by any joints (shared by the view and every check).
  // While the firmware runs, joints are where the simulation has moved them.
  const poses = useMemo(() => (project ? posedBodies(project, running ? runSnap.joints : {}) : new Map()), [project, running, runSnap.joints]);
  // Parts for the exploded view and the assembly guide: where each really is (test props left out).
  const guideItems = useMemo((): GuideItem[] => (project ? project.bodies.flatMap((b): GuideItem[] => {
    const pz = poses.get(b.id);
    if (!pz) return [];
    if (b.kind === "stock") {
      const st = STOCK_BY_ID[b.stockId];
      if (!st || st.category === "Test objects") return [];
      return [{ id: b.id, name: b.name, box: worldBounds(pz, { min: [0, 0, 0], max: st.size }), kind: st.category === "Mechanical" ? "fastener" : "electronics", key: b.stockId }];
    }
    const r = meshes[b.partId]?.result;
    return [{ id: b.id, name: b.name, box: r ? worldBounds(pz, { min: r.bbox.min, max: r.bbox.max }) : { min: [0, 0, 0], max: [0, 0, 0] }, kind: "printed", key: b.partId }];
  }) : []), [project, poses, meshes]);
  const guideJoints = useMemo((): GuideJoint[] => (project?.joints ?? []).map((j) => ({ parent: j.parent, child: j.child, type: j.type, name: j.name })), [project?.joints]);
  const posedT = (id: string, fallback: Transform) => { const pz = poses.get(id); return pz ? toTransform(pz) : fallback; };
  const clashes = useMemo(() => {
    if (!project) return new Set<string>();
    const boxes = project.bodies.map((b) => ({ b, box: worldBox(poses.has(b.id) ? toTransform(poses.get(b.id)) : b.t, b.kind === "stock" ? STOCK_BY_ID[b.stockId].size : sizeOf(meshes[b.partId]?.result)) }));
    const out = new Set<string>();
    // Parts joined by a joint are meant to interlock (a lid pinned in its hinge), and parts glued into one
    // group (walls glued to the same floor) were fitted on purpose: the quick box check skips them; the
    // real-shape check does not.
    const joined = new Set(project.joints.map((j) => [j.parent, j.child].sort().join("|")));
    const group = new Map<string, string>();
    const root = (id: string): string => { const p = group.get(id); return !p || p === id ? id : root(p); };
    for (const j of project.joints) if (j.type === "fixed") group.set(root(j.child), root(j.parent));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (!joined.has([boxes[i].b.id, boxes[j].b.id].sort().join("|")) && root(boxes[i].b.id) !== root(boxes[j].b.id) && boxOverlap(boxes[i].box, boxes[j].box) > 1) { out.add(boxes[i].b.id); out.add(boxes[j].b.id); }
    return out;
  }, [project, meshes, poses]);
  const editMesh = editing ? meshes[`edit:${editing.id}`] : undefined;
  useEffect(() => () => rig?.dispose(), [rig]);
  useEffect(() => { live.current = { project, meshes }; });
  useEffect(() => () => runner?.dispose(), [runner]);
  // While a robot drives, the 3D view follows it every frame (the panels update more slowly).
  useEffect(() => { runner?.watchLive((s) => view.current?.setLive(s)); return () => runner?.watchLive(null); }, [runner]);
  useEffect(() => {
    if (!shared) return;
    const t = window.setTimeout(() => {
      const base = project ?? newProject(`Shared: ${shared.name}`);
      const def: PartDef = { ...shared, id: wid("p") };
      setRaw(JSON.stringify({ ...base, parts: [...base.parts, def], updatedAt: Date.now() }));
      setMode("print");
      setRig((r) => r ?? new PrinterRig(PRINTER_BY_ID["generic-large-300"]));
      setSharedReady(def);
      setShared(null);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }, 0);
    return () => window.clearTimeout(t);
  });
  // Printer messages go to the Workshop console, each once.
  useEffect(() => { rig?.setLogger((l) => note(l.level, `Printer: ${l.text}`)); });
  useEffect(() => {
    if (mode !== "print" || !rig || !printerHost.current) return;
    rig.attach(printerHost.current, quality);
    return () => rig.detach();
  }, [mode, rig, quality]);
  useEffect(() => {
    const v = view.current;
    if (!v || !project) return;
    v.setArena(mode === "part" || mode === "print" ? null : project.arena?.size ?? null, !!project.arena?.line, project.arena?.goal ?? null);
    if (mode === "part" && editing) {
      v.setBodies(editMesh?.result ? [{ id: "edit", name: editing.name, t: { pos: [0, 0, 0], rot: [0, 0, 0] }, colour: editing.colour ?? "#4f8fd6", mesh: editMesh.result.mesh, regions: editMesh.result.regions, holes: editMesh.result.mounts.filter((m) => m.kind === "screw").map((m) => ({ at: m.at, d: m.d ?? 3 })) }] : []);
      return;
    }
    if (mode === "print") { v.setBodies([]); return; }
    v.clearPrint();
    v.onMove = (id, t) => { const b = project.bodies.find((x) => x.id === id); if (b) commit({ ...project, bodies: moveWithChildren(project, id, t) }, true); };
    const list: ViewBody[] = project.bodies.map((b) => b.kind === "stock"
      ? { id: b.id, name: b.name, t: posedT(b.id, b.t), colour: STOCK_BY_ID[b.stockId].colour, size: STOCK_BY_ID[b.stockId].size, holes: STOCK_BY_ID[b.stockId].holes, clash: clashes.has(b.id), model: KIT_MODELS[b.stockId] }
      : { id: b.id, name: b.name, t: posedT(b.id, b.t), colour: project.parts.find((d) => d.id === b.partId)?.colour ?? b.colour, mesh: meshes[b.partId]?.result?.mesh, regions: meshes[b.partId]?.result?.regions, holes: meshes[b.partId]?.result?.mounts.filter((m) => m.kind === "screw").map((m) => ({ at: m.at, d: m.d ?? 3 })), clash: clashes.has(b.id) });
    v.setBodies(list);
    v.setHidden(hidden);
    if (frameNext.current) { frameNext.current = false; v.frame(); }
    const wiredEnds = new Set(project.circuit.wires.flatMap((w) => [w.a, w.b]));
    const pins: ViewPin[] = project.bodies.flatMap((b) => pinsOf(b).map((pin) => ({ endpoint: pin.endpoint, label: pin.label, at: pinWorld(project, poses, pin.endpoint)!, state: pin.endpoint === pickedPin ? "picked" as const : traced.includes(pin.endpoint) ? "highlight" as const : wiredEnds.has(pin.endpoint) ? "wired" as const : "free" as const }))).filter((x) => x.at);
    const wires: ViewWire[] = project.circuit.wires.flatMap((w) => { const a = pinWorld(project, poses, w.a), b = pinWorld(project, poses, w.b); return a && b ? [{ id: w.id, a, b, colour: w.colour, highlight: traced.includes(w.a) }] : []; });
    v.setWiring(pins, wires);
    v.showPins(mode === "wire");
    // A pin clicked in the 3D view: the first click picks it, the second runs a wire to the other pin.
    v.onPin = (endpoint) => {
      if (!pickedPin) { setPickedPin(endpoint); note("info", `Wiring from ${pinLabel(project, endpoint)}: click the other pin.`); return; }
      if (pickedPin === endpoint) { setPickedPin(null); return; }
      const r = connect(project, pickedPin, endpoint, "#e5484d");
      if (r.error) note("warn", r.error); else { commit(r.project); note("info", `Wired ${pinLabel(project, pickedPin)} → ${pinLabel(project, endpoint)}.`); }
      setPickedPin(null);
    };
  }, [project, meshes, mode, editing, editMesh, clashes, pickedPin, traced, poses, hidden]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the 3D move/rotate handles on the part selected in the panels (after the bodies above are in place).
  // Parts moved by a joint are moved with the joint's slider, not dragged.
  useEffect(() => { if (mode === "assemble") view.current?.select(sel && project?.joints.some((j) => j.child === sel) ? null : sel); }, [sel, mode, project, meshes]);

  // Live preview while designing a part.
  useEffect(() => {
    if (!editing) return;
    let live = true;
    const key = partKey(editing), slot = `edit:${editing.id}`;
    if (meshes[slot]?.key === key) return;
    const t = window.setTimeout(() => {
      buildPart(editing).then((result) => { if (live) setMeshes((m) => ({ ...m, [slot]: { key, result } })); })
        .catch((e: Error) => { if (live) setMeshes((m) => ({ ...m, [slot]: { key, error: e.message } })); });
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [editing, meshes]);

  if (reviewId && !project) {
    return <div className="ws-empty-start" data-testid="workshop-review-status" role={review && "error" in review ? "alert" : "status"}>
      {review && "error" in review ? <><h2>Cannot open this project</h2><p>{review.error}</p></> : <p>Loading the student’s project…</p>}
      <Link className="btn" href="/dashboard/engineering">Back to engineering projects</Link>
    </div>;
  }
  if (!project) {
    return <div className="ws-empty-start" data-testid="workshop-start">
      {/* The start screen has no message console: show the latest error here (e.g. a link that cannot be opened). */}
      {log.filter((l) => l.kind === "error").slice(-1).map((l) => <p key={l.at} className="ws-log error" role="alert">{l.text}</p>)}
      <h2>Start a new engineering project</h2>
      <p>Begin with an empty project, then design parts, print them virtually and assemble your machine. Or open a ready-made one: a robot car that finds its way round boxes, one that follows a line, or a model house.</p>
      <label className="field"><span>Project name</span><input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} list="ws-project-names" data-testid="new-project-name" /></label>
      <datalist id="ws-project-names">{NAMES.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="inline"><button type="button" className="btn btn-primary" data-testid="create-project" onClick={() => { setRaw(JSON.stringify(newProject(newName))); }}>Create empty project</button>
        <button type="button" className="btn" data-testid="open-robot-car" onClick={() => { void import("@/lib/robotics/robot-car").then(({ robotCarProject }) => setRaw(JSON.stringify(robotCarProject()))); }}>Open the ready-made robot car</button>
        <button type="button" className="btn" data-testid="open-line-car" onClick={() => { void import("@/lib/robotics/robot-car").then(({ lineCarProject }) => setRaw(JSON.stringify(lineCarProject()))); }}>Open the line-following car</button>
        <button type="button" className="btn" data-testid="open-house" onClick={() => { void import("@/lib/workshop/sample-house").then(({ houseProject }) => setRaw(JSON.stringify(houseProject()))); }}>Open the ready-made house</button>
        <label className="btn">Open a project file<input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { const p = parseProject(t); if (p) setRaw(JSON.stringify(p)); }); }} /></label></div>
      <AccountOpen kind="workshop" label="Workshop" note={note} onOpen={(p) => { setRaw(JSON.stringify(p)); setHist(emptyHistory()); }} />
    </div>;
  }

  const selBody = project.bodies.find((b) => b.id === sel) ?? null;
  /** A body's own bounding box (stock outline, or the CAD result's box). */
  const localBox = (b: Body): LocalBox => {
    if (b.kind === "stock") return { min: [0, 0, 0], max: STOCK_BY_ID[b.stockId].size };
    const r = meshes[b.partId]?.result;
    return r ? { min: r.bbox.min, max: r.bbox.max } : { min: [0, 0, 0], max: [0, 0, 0] };
  };
  /** New parts go beside the assembly, on the floor: never hidden inside another part. */
  const spotFor = (incoming: LocalBox) => freeSpot(project.bodies.flatMap((b) => { const pz = poses.get(b.id); return pz ? [worldBounds(pz, localBox(b))] : []; }), incoming);
  /** Dropped at a point: centred there, standing on the floor. Otherwise beside the assembly. */
  const placeAt = (box: LocalBox, at?: [number, number]): [number, number, number] => (at ? [at[0] - (box.min[0] + box.max[0]) / 2, at[1] - (box.min[1] + box.max[1]) / 2, 0 - box.min[2]] : spotFor(box));
  const addStock = (stockId: string, at?: [number, number]) => {
    const s = STOCK_BY_ID[stockId];
    const id = wid("b");
    const body: Body = { id, kind: "stock", stockId, name: s.name, t: { pos: placeAt({ min: [0, 0, 0], max: s.size }, at), rot: [0, 0, 0] } };
    frameNext.current = !at;
    // Electronics join the circuit as soon as they are placed, so their pins can be wired.
    const linked = linkElectronics({ ...project, bodies: [...project.bodies, body] }, body);
    commit(linked.project);
    setSel(id); note("info", `Added ${s.name}${s.accuracy === "nominal" ? " (nominal dimensions: measure yours)" : ""}.`);
    if (linked.note) note("warn", linked.note);
  };
  const addCustom = (def: PartDef, at?: [number, number]) => {
    const exists = project.parts.find((p) => p.id === def.id);
    const parts = exists ? project.parts.map((p) => (p.id === def.id ? def : p)) : [...project.parts, def];
    const id = wid("b");
    const r = meshes[def.id]?.result ?? meshes[`edit:${def.id}`]?.result;
    const pos = placeAt(r ? { min: r.bbox.min, max: r.bbox.max } : { min: [0, 0, 0], max: [0, 0, 0] }, at);
    frameNext.current = !at;
    commit({ ...project, parts, bodies: [...project.bodies, { id, kind: "custom", partId: def.id, name: def.name, t: { pos, rot: [0, 0, 0] }, colour: "#4f8fd6" }] });
    setSel(id); setMode("assemble"); note("info", `Placed ${def.name} in the assembly.`);
  };
  const removeBody = (id: string) => {
    const b = project.bodies.find((x) => x.id === id);
    const base = b ? unlinkElectronics(project, b) : project;   // its circuit part and wires go too
    commit({ ...base, bodies: base.bodies.filter((x) => x.id !== id), joints: base.joints.filter((j) => j.parent !== id && j.child !== id) }); setSel(null);
  };
  /** Move a part; everything jointed to it moves with it. */
  const moveBody = (id: string, t: Transform) => commit({ ...project, bodies: moveWithChildren(project, id, t) });
  const saveFile = () => {
    const blob = new Blob([JSON.stringify(project, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${project.name.replace(/[^\w-]+/g, "_") || "project"}.stembuild-workshop.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    note("info", "Project file saved.");
  };
  const savePart = (def: PartDef, extra?: Partial<MyPart>) => {
    setMyParts(saveMyPart(def, { ...extra, preview: view.current?.thumbnail() }));
    const parts = project.parts.some((p) => p.id === def.id) ? project.parts.map((p) => (p.id === def.id ? def : p)) : [...project.parts, def];
    commit({ ...project, parts, revisions: [...project.revisions, { at: Date.now(), note: `Saved part ${def.name} (revision ${def.revision})` }] });
    note("info", `${def.name} saved to My Engineering Parts (revision ${def.revision}).`);
  };

  const printedIds = project.parts.filter((p) => project.prints.some((x) => x.partId === p.id && x.revision === p.revision)).map((p) => p.id);
  const recordPrint = (def: PartDef, record: PrintRecord) => {
    const parts = project.parts.some((p) => p.id === def.id) ? project.parts : [...project.parts, def];
    commit({ ...project, parts, prints: [...project.prints, { partId: def.id, revision: def.revision, record }], revisions: [...project.revisions, { at: Date.now(), note: `Printed ${def.name} (revision ${def.revision})` }] });
    note("info", `Virtual print of ${def.name} (revision ${def.revision}) recorded in this project.`);
  };
  /** From a finished print to the assembly: the part is placed (once) and selected. */
  const assemblePart = (partId: string) => {
    const existing = project.bodies.find((b) => b.kind === "custom" && b.partId === partId);
    const def = project.parts.find((p) => p.id === partId);
    if (existing) { setSel(existing.id); setMode("assemble"); note("info", `${existing.name} is already in the assembly: selected.`); return; }
    if (def) addCustom(def);
  };
  // What the blueprint can draw: the part being designed, the whole assembled model, the selected part.
  const IDENTITY = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] as [number, number, number] };
  const blueprintSubjects: BlueprintSubject[] = [];
  if (mode === "part" && editing && editMesh?.result) { const mesh = editMesh.result.mesh; blueprintSubjects.push({ id: "editing", label: `Part: ${editing.name}`, title: editing.name, bodies: () => [{ name: editing.name, mesh, pose: IDENTITY }] }); }
  if (project.bodies.length) blueprintSubjects.push({ id: "model", label: `Whole model (${project.bodies.length} parts)`, title: project.name, note: hidden.size ? `${hidden.size} hidden parts left out` : undefined,
    bodies: () => project.bodies.filter((b) => !hidden.has(b.id)).flatMap((b) => {
      const mesh = b.kind === "stock" ? boxMesh(STOCK_BY_ID[b.stockId].size) : meshes[b.partId]?.result?.mesh;
      return mesh ? [{ name: b.name, mesh, pose: poses.get(b.id) ?? poseOf(b.t) }] : [];
    }) });
  if (selBody) { const b = selBody; const mesh = b.kind === "stock" ? boxMesh(STOCK_BY_ID[b.stockId].size) : meshes[b.partId]?.result?.mesh; if (mesh) blueprintSubjects.push({ id: `sel:${b.id}`, label: `Selected: ${b.name}`, title: b.name, bodies: () => [{ name: b.name, mesh, pose: IDENTITY }] }); }
  const toolbar = <>
    <details className="pcb-menu"><summary className="ws-icon-btn">File ▾</summary>
      <div className="pcb-menu-body" role="menu" onClick={(e) => { if ((e.target as HTMLElement).closest("button")) (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }}>
        <button type="button" role="menuitem" onClick={() => { if (window.confirm("Start a new project? Save this one as a file first if you want to keep it.")) { setRaw(""); setHist(emptyHistory()); } }}>New project…</button>
        <button type="button" role="menuitem" onClick={saveFile}>Save project file</button>
        <button type="button" role="menuitem" onClick={() => { const copy = { ...project, id: wid("ws"), name: `${project.name} (copy)` }; commit(copy); note("info", "Working on a copy now."); }}>Save a copy</button>
        <label className="pcb-file-open">Open project file…<input type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void f.text().then((t) => { const p = parseProject(t); if (p) { commit(p); note("info", `Opened ${p.name}.`); } else note("error", "That file is not a Workshop project."); }); }} /></label>
      </div>
    </details>
    {reviewId ? <span className="ws-review-banner" data-testid="review-banner" title="Changes you make while reviewing are not saved anywhere">
      Read-only: {review && "student" in review ? `${review.student}’s project, saved ${new Date(review.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "student project"} · <Link href="/dashboard/engineering">Back</Link>
    </span> : <AccountSave kind="workshop" label="Workshop" docId={project.id} name={project.name} raw={raw ?? ""} summary={summarizeWorkshopDoc(project)} note={note} onOpen={(p) => { setRaw(JSON.stringify(p)); setHist(emptyHistory()); setEditing(null); setSel(null); }} />}
    <button type="button" className="ws-icon-btn" onClick={() => setDrawNew({ id: wid("p"), name: "Drawn part", params: [], features: [], mounts: [], material: "PLA", revision: 1 })} data-testid="open-draw" title="Draw a plan in 2D (outlines, rooms, holes) and the part rises from it in 3D">✏ Draw</button>
    <button type="button" className="ws-icon-btn" onClick={() => setBlueprintOpen(true)} disabled={!blueprintSubjects.length} data-testid="open-blueprint" title={blueprintSubjects.length ? "Front, back, side and top views with dimensions (A3)" : "Add or design a part first"}>Blueprint</button>
    <input className="pcb-name" aria-label="Project name" value={project.name} onChange={(e) => commit({ ...project, name: e.target.value.slice(0, 80) }, true)} />
    <button type="button" className="ws-icon-btn" onClick={() => { undo(); }} disabled={!hist.past.length} aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="ws-undo">↶</button>
    <button type="button" className="ws-icon-btn" onClick={() => { redo(); }} disabled={!hist.future.length} aria-label="Redo" title="Redo (Ctrl+Y)" data-testid="ws-redo">↷</button>
    <div className="pcb-seg" role="tablist" aria-label="Workshop mode">
      {([["assemble", "Assemble"], ["part", "Design part"], ["print", "3D print"], ["wire", "Wire"], ["code", "Code"], ["simulate", "Test"]] as [Mode, string][]).map(([m, l]) =>
        <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? "active" : ""} onClick={() => { setMode(m); if (m === "part" && !editing) editPart({ ...PART_TEMPLATES[0].make(), id: wid("p") }); if (m === "print" && !rig) setRig(new PrinterRig(PRINTER_BY_ID["generic-large-300"])); if ((m === "code" || m === "simulate") && !runner) setRunner(new MachineRunner(() => live.current.project, () => live.current.meshes)); }}>{l}</button>)}
    </div>
    {mode === "assemble" ? <>
      <div className="pcb-seg" role="group" aria-label="Move or rotate"><button type="button" className={gizmo === "translate" ? "active" : ""} onClick={() => setGizmo("translate")}>Move</button><button type="button" className={gizmo === "rotate" ? "active" : ""} onClick={() => setGizmo("rotate")}>Rotate</button></div>
      <label className="pcb-check">Exploded <input type="range" min={0} max={1} step={0.05} value={explode} onChange={(e) => setExplode(Number(e.target.value))} aria-label="Exploded view" /></label>
      <button type="button" className="ws-icon-btn" onClick={() => view.current?.frame()} title="Zoom to fit">Fit</button>
    </> : null}
    <label className="pcb-check" title="Machine sounds"><input type="checkbox" checked={!muted} onChange={(e) => setMuted(!e.target.checked)} /> Sound <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label="Volume" style={{ width: 70 }} /></label>
  </>;

  const files = <ProjectFiles project={project} meshes={meshes} gcodes={gcodes} onSaveProject={saveFile} onLog={(t) => note("info", t)} />;
  const library = <div className="pcb-lib" data-testid="workshop-library">
    {files}
    <p className="ws-hint" data-testid="library-hint">Drag a part into the 3D view (or click <b>Add</b>). Then click it to select it, drag its arrows to move it, and use Snap and Fasten on the right.</p>
    <details open><summary>My Engineering Parts <small>({myParts.length})</small></summary>
      {myParts.length ? myParts.map((m) => <div key={m.def.id} className="ws-mypart" draggable title="Drag into the 3D view, or click Add" onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: "mypart", id: m.def.id })); e.dataTransfer.effectAllowed = "copy"; }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a tiny local data: URL preview */}
        {m.preview ? <img src={m.preview} alt="" width={48} height={36} /> : null}
        <span><b>{m.def.name}</b><small> rev {m.def.revision}{m.printed ? ` · printed in ${m.printed.material}` : ""}</small></span>
        <button type="button" className="pcb-lib-add" onClick={() => addCustom(m.def)} aria-label={`Add ${m.def.name} to the assembly`}>Add</button>
        <button type="button" className="kit-clear" onClick={() => { editPart(structuredClone(m.def)); setMode("part"); }}>Edit</button>
      </div>) : <p className="pcb-muted">Parts you design and save appear here, for any project.</p>}
    </details>
    <details open><summary>Design a new part</summary>
      {PART_TEMPLATES.map((t) => <div key={t.id} className="pcb-lib-item"><span className="pcb-lib-name" title={t.summary}>{t.title}</span>
        <button type="button" className="pcb-lib-add" onClick={() => { editPart({ ...t.make(), id: wid("p") }); setMode("part"); }} aria-label={`Design ${t.title}`}>Design</button></div>)}
    </details>
    {(["Microcontrollers", "Computers", "Displays", "Sensors", "Motors", "Drivers", "Power", "Mechanical", "Test objects"] as const).map((cat) => <details key={cat} open={cat === "Microcontrollers"}><summary>{cat}</summary>
      {STOCK.filter((s) => s.category === cat).map((s) => <div key={s.id} className="pcb-lib-item" draggable title="Drag into the 3D view, or click Add" onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: "stock", id: s.id })); e.dataTransfer.effectAllowed = "copy"; }}><span className="pcb-lib-name" title={s.source}>{s.name}{s.accuracy === "nominal" ? <small className="pcb-muted"> · nominal</small> : null}</span>
        <button type="button" className="pcb-lib-add" onClick={() => addStock(s.id)} aria-label={`Add ${s.name}`}>Add</button></div>)}
    </details>)}
    <details open><summary>Assembly tree <small>({project.bodies.length})</small></summary>
      <ul className="ws-tree">{project.bodies.map((b) => <li key={b.id}><button type="button" className={sel === b.id ? "active" : ""} onClick={() => { setSel(b.id); view.current?.select(b.id); setMode("assemble"); }}>{b.name}{clashes.has(b.id) ? " ⚠" : ""}</button></li>)}</ul>
    </details>
  </div>;

  // Open the process chosen in the comparison, with the same part, number and printer.
  const openProcess = (e: Estimate, part: PartDef) => {
    const tech = e.process === "fdm" ? "fdm" : e.process === "resin" ? "resin" : "powder", key = `${part.id}@${part.revision}`;
    const opened = e.process === "fdm" ? !rig?.machine.printing : e.process === "resin" ? resinRig.openFor(resinRig.printerId, key)
      : powderRig.openWith(POWDER_FOR[e.process], key, { layerHeight: e.layerHeight, copies: Math.max(1, Math.min(compareRig.made, e.perBuild)) });
    if (opened && e.process === "fdm") setFdmPart(part.id);
    if (!opened) note("warn", "That printer is still printing another part. Cancel or finish it first, then open this one.");
    setPrintTech(tech);
  };
  let right: React.ReactNode = null;
  if (mode === "part" && editing) right = <PartEditor part={editing} onChange={(p) => editPart(p, `part:${groupKey(changedPath(editing, p))}`)} result={editMesh?.result} error={editMesh?.error} onSave={(d) => { const next = { ...d, revision: (project.parts.find((p) => p.id === d.id)?.revision ?? d.revision - 1) + 1 }; setEditing(next); savePart(next); }} onPlace={(d) => addCustom(d)}
    onSplit={(pieces, assemble) => {
      const ids = new Set(pieces.map((p) => p.id));
      const parts = [...project.parts.filter((p) => !ids.has(p.id)), ...pieces];
      let bodies = project.bodies, joints = project.joints;
      if (assemble) {
        // The pieces share the original's coordinates, so placing them all at one spot rebuilds the
        // original shape; each is glued (a fixed joint) to the first piece and moves with it.
        const r = editMesh?.result;
        const pos = placeAt(r ? { min: r.bbox.min, max: r.bbox.max } : { min: [0, 0, 0], max: [0, 0, 0] });
        const placed = pieces.map((d) => ({ id: wid("b"), kind: "custom" as const, partId: d.id, name: d.name, t: { pos, rot: [0, 0, 0] as [number, number, number] }, colour: "#4f8fd6" }));
        bodies = [...project.bodies, ...placed];
        joints = [...project.joints, ...placed.slice(1).map((b, i) => ({ id: wid("j"), type: "fixed" as const, name: `${b.name} glued to piece ${i + 1}`, parent: placed[i].id, child: b.id, origin: [0, 0, 0] as [number, number, number], axis: "z" as const, min: 0, max: 0, value: 0 }))];
      }
      commit({ ...project, parts, bodies, joints, revisions: [...project.revisions, { at: Date.now(), note: `Cut ${editing.name} into ${pieces.length} pieces` }] });
      note("info", `${editing.name} cut into ${pieces.length} pieces.${assemble ? " They are put together and glued in the assembly (use Explode to see them apart)." : ""} Print them one by one from Print…, then glue them with pegs or 3 mm filament in the peg holes.`);
      setEditing(pieces[0]);
    }} />;
  else if (mode === "print" && printTech === "compare") right = rig ? <ComparePanel rig={compareRig} parts={project.parts} printer={rig.printer} resinPrinterId={resinRig.printerId} onOpen={openProcess} /> : null;
  else if (mode === "print" && printTech === "resin") right = <ResinPanel rig={resinRig} parts={project.parts} onLog={note} />;
  else if (mode === "print" && printTech === "powder") right = <PowderPanel rig={powderRig} parts={project.parts} onLog={note} />;
  else if (mode === "print") right = rig ? <PrinterPanel key={rig.printer.id} startPart={fdmPart} rig={rig} onGcode={(name, text, printer) => setGcodes((g) => [{ name, text, printer, at: Date.now() }, ...g.filter((x) => x.name !== name)].slice(0, 5))} parts={project.parts} quality={quality} onQuality={setQuality} onLog={note}
      onPrinter={(id) => { if (rig.machine.printing) return; rig.dispose(); setRig(new PrinterRig(PRINTER_BY_ID[id])); }}
      onSavePrinted={(def, printed) => savePart(def, { printed })}
      onPrinted={(def, record) => recordPrint(def, record)}
      onAssemble={(partId) => assemblePart(partId)}
      printedIds={printedIds} /> : null;
  else if (mode === "assemble") right = <><AssemblyGuidePanel items={guideItems} joints={guideJoints} getView={getView} explode={explode} style={explodeStyle} onExplode={setExplode} onStyle={setExplodeStyle} projectName={project.name}
        bom={[...project.bodies.reduce((m, b) => { const st = b.kind === "stock" ? STOCK_BY_ID[b.stockId] : null; if (st?.category === "Test objects") return m; const part = b.kind === "custom" ? project.parts.find((d) => d.id === b.partId) : null; const name = st?.name ?? part?.name ?? b.name; const kind = st ? (st.category === "Mechanical" ? "Buy (fastener)" : `Buy (${st.category.toLowerCase()})`) : `Print (${part?.material ?? "PLA"})`; const e = m.get(name) ?? { name, count: 0, kind }; e.count++; return m.set(name, e); }, new Map<string, { name: string; count: number; kind: string }>()).values()]}
        onPrinted={(msg) => note("info", msg)} />{<FitFaces project={project} getView={() => view.current} onProject={(next, msg) => { commit(next); note("info", msg); }} />}
      <EnclosurePanel project={project} onProject={(next, msg, warnings) => { commit(next); note("info", msg); for (const w of warnings) note("warn", w); }} />
      <MeasureTool getView={() => view.current} />
      <GroupTools project={project} hidden={hidden} onHidden={setHidden} onProject={(next, msg) => { commit(next); note("info", msg); }} />{selBody ? <BodyProperties project={project} body={selBody} result={selBody.kind === "custom" ? meshes[selBody.partId]?.result : undefined} onMove={(t) => moveBody(selBody.id, t)} onRename={(name) => commit({ ...project, bodies: project.bodies.map((b) => (b.id === selBody.id ? { ...b, name } as Body : b)) }, true)} onRemove={() => removeBody(selBody.id)} meshes={meshes} clash={clashes.has(selBody.id)} posed={(id) => posedT(id, project.bodies.find((b) => b.id === id)!.t)}>
      <AssemblyTools project={project} body={selBody} meshes={meshes} poses={poses} onMove={(t) => moveBody(selBody.id, t)}
        onProject={(next, msg) => { commit(next, !msg); if (msg) note("info", msg); }} />
      {selBody.kind === "custom" && project.parts.find((d) => d.id === selBody.partId) ? <DrawingButton part={project.parts.find((d) => d.id === selBody.partId)!} mesh={meshes[selBody.partId]?.result?.mesh} projectName={project.name}
        onMade={(msg, rev) => { commit({ ...project, revisions: [...project.revisions, { at: Date.now(), note: rev }] }); note("info", msg); }} /> : null}
      <CopyTools key={selBody.id} project={project} body={selBody} size={selBody.kind === "stock" ? STOCK_BY_ID[selBody.stockId].size : (() => { const r = meshes[selBody.partId]?.result; return r ? r.bbox.max.map((v, i) => v - r.bbox.min[i]) as [number, number, number] : null; })()} onProject={(next, msg) => { commit(next); note("info", msg); }} /></BodyProperties>
    : <div className="pcb-props"><h3>{project.name}</h3><p className="pcb-muted">{project.bodies.length} bodies · {project.parts.length} custom parts. Add parts from the library, then click a part to move it, check its fit or see its mounting holes.</p>
      {clashes.size ? <p className="pcb-warn">⚠ {clashes.size} parts overlap (bounding-box check). Move them apart or check whether they are meant to touch.</p> : null}
      <InterferenceCheck project={project} meshes={meshes} onSelect={(id) => setSel(id)} />
      <ManifestView project={project} onPrint={(id) => { setMode("print"); if (!rig) setRig(new PrinterRig(PRINTER_BY_ID["generic-large-300"])); note("info", `Choose ${project.parts.find((p) => p.id === id)?.name ?? "the part"} in the printer panel.`); }} onPlace={(id) => assemblePart(id)} /></div>}</>;
  else if (mode === "wire") right = <WirePanel project={project} selectedBodyId={sel} picked={pickedPin} onPick={setPickedPin} onHighlight={setTraced}
      onProject={(next, msg) => { commit(next); if (msg) note("info", msg); }} />;
  else if (mode === "code" && runner) right = <CodePanel runner={runner} project={project} onGo={setMode} onProject={(next, msg, merge) => { commit(next, merge); if (msg) note("info", msg); }} />;
  else if (mode === "simulate" && runner) right = <TestLab runner={runner} project={project} poses={poses} onGo={setMode} latest={() => live.current.project ?? project} onLookAtArena={() => view.current?.frameArena()} meshes={meshes}
      onProject={(next, msg, merge) => { commit(next, merge); if (msg) note("info", msg); }} />;
  else right = null;

  const bottom = <div className="ws-console" role="log" aria-label="Messages" data-testid="workshop-console">
    {log.length ? log.slice(-80).map((l, i) => <div key={i} className={`ws-log ${l.kind}`}>{new Date(l.at).toLocaleTimeString()} · {l.text}</div>) : <div className="pcb-muted">Messages, checks and errors appear here.</div>}
  </div>;

  return <div className="workshop" data-testid="workshop">
    {drawNew ? <SketchBoard part={drawNew} onClose={() => setDrawNew(null)} onDone={(p) => { setDrawNew(null); editPart(p); setMode("part"); note("info", `${p.name}: made from your drawing. Press Save to keep it in the project.`); }} /> : null}
    {blueprintOpen && blueprintSubjects.length ? <BlueprintViewer subjects={blueprintSubjects} projectName={project.name} onClose={() => setBlueprintOpen(false)}
      onMade={(msg, title) => { commit({ ...project, revisions: [...project.revisions, { at: Date.now(), note: `${DRAWING_NOTE} ${title} (blueprint)` }] }); note("info", msg); }} /> : null}
    {/* 3D printing has its own remembered layout: only the project files on the left, a slim console, the most room for the printer. */}
    <WorkspaceShell id={mode === "print" ? "workshop-print" : "workshop"} label="3D Engineering Workshop" title={<strong>3D Engineering Workshop</strong>} toolbar={toolbar}
      left={mode === "print" ? { title: "Project files", content: files, defaultSize: 230 } : { title: "Engineering library", content: library, defaultSize: 270 }}
      right={{ title: mode === "print" ? "Printer" : "Properties", content: mode === "print" ? <>
        <div className="pcb-seg ws-print-tech" role="radiogroup" aria-label="Printing technology" data-testid="print-tech">
          {([["compare", "Compare all"], ["fdm", "Filament (FDM)"], ["resin", "Resin (SLA / MSLA / DLP)"], ["powder", "Powder (SLS / metal / binder)"]] as const).map(([t, l]) => <button key={t} type="button" role="radio" aria-checked={printTech === t} className={printTech === t ? "active" : ""} onClick={() => setPrintTech(t)}>{l}</button>)}
        </div>{right}</> : right, defaultSize: 340 }}
      bottom={{ title: "Console", content: bottom, defaultSize: mode === "print" ? 120 : 150, defaultOpen: true }}>
      <div ref={host} className="ws-viewport" data-testid="workshop-viewport" style={mode === "print" ? { display: "none" } : undefined}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
        onDrop={(e) => {
          const raw = e.dataTransfer.getData(DRAG_TYPE);
          if (!raw) return;
          e.preventDefault();
          const item = JSON.parse(raw) as { kind: "stock" | "mypart"; id: string };
          const at = view.current?.floorPointAt(e.clientX, e.clientY) ?? undefined;
          if (mode !== "assemble") setMode("assemble");
          if (item.kind === "stock" && STOCK_BY_ID[item.id]) addStock(item.id, at);
          else { const m = myParts.find((x) => x.def.id === item.id); if (m) addCustom(structuredClone(m.def), at); }
        }} />
      {mode === "print" ? <div ref={printerHost} className="ws-viewport ws-printer-stage" data-printer-stage data-testid="printer-stage" style={printTech !== "fdm" ? { display: "none" } : undefined} /> : null}
      {mode === "print" && printTech === "compare" && rig ? <CompareStage rig={compareRig} parts={project.parts} printer={rig.printer} resinPrinterId={resinRig.printerId} onOpen={openProcess} /> : null}
      {mode === "print" && printTech === "resin" ? <ResinStage rig={resinRig} /> : null}
      {mode === "print" && printTech === "powder" ? <PowderStage rig={powderRig} /> : null}
      {mode === "print" && rig && printTech === "fdm" ? <MachineControls rig={rig} parts={project.parts}
        onChoose={(def) => { if (!project.parts.some((p) => p.id === def.id)) { commit({ ...project, parts: [...project.parts, def] }); note("info", `${def.name} added to this project for printing.`); } void rig.prepare(def); }}
        onDesign={() => { editPart({ ...PART_TEMPLATES[0].make(), id: wid("p") }); setMode("part"); }} /> : null}
    </WorkspaceShell>
  </div>;
}

function sizeOf(r?: EvalResult): [number, number, number] {
  if (!r) return [0, 0, 0];
  return [r.bbox.max[0] - r.bbox.min[0], r.bbox.max[1] - r.bbox.min[1], r.bbox.max[2] - r.bbox.min[2]];
}

function ManifestView({ project, onPrint, onPlace }: { project: WorkshopProject; onPrint: (partId: string) => void; onPlace: (partId: string) => void }) {
  const m = manifest(project);
  return <section className="ws-manifest" data-testid="manifest">
    <h4>Assembly manifest</h4>
    <p className="pcb-muted">Project ID <code>{project.id}</code></p>
    <h5>Printed parts ({m.printed.length})</h5>
    {m.printed.length ? <ul>{m.printed.map(({ part, record, placed }) => <li key={part.id}>✓ {part.name} <small>rev {part.revision} · {record.material} · {record.grams.toFixed(0)} g</small> {placed ? <small>· in the assembly{placed > 1 ? ` ×${placed}` : ""}</small> : <button type="button" className="kit-clear" onClick={() => onPlace(part.id)}>Place</button>}</li>)}</ul> : <p className="pcb-muted">None yet.</p>}
    <h5>Still to print ({m.awaiting.length})</h5>
    {m.awaiting.length ? <ul>{m.awaiting.map(({ part, reason }) => <li key={part.id}>○ {part.name} <small>{reason}</small> <button type="button" className="kit-clear" onClick={() => onPrint(part.id)}>Print</button></li>)}</ul> : <p className="pcb-muted">Nothing: every custom part is printed at its current revision.</p>}
    <h5>Bought components ({m.bought.reduce((n, b) => n + b.count, 0)})</h5>
    {m.bought.length ? <ul>{m.bought.map(({ stock, count, kind }) => <li key={stock.id}>{count} × {stock.name} <small>{kind === "fastener" ? "fastener" : stock.category.toLowerCase()} · not printed</small></li>)}</ul> : <p className="pcb-muted">No electronics or fasteners added yet.</p>}
    <h5>How the parts attach ({m.dependencies.length})</h5>
    {m.dependencies.length ? <ul>{m.dependencies.map((d) => <li key={d}>{d}</li>)}</ul> : <p className="pcb-muted">No joints yet.</p>}
  </section>;
}

function InterferenceCheck({ project, meshes, onSelect }: { project: WorkshopProject; meshes: Record<string, { result?: EvalResult } | undefined>; onSelect: (id: string) => void }) {
  const [res, setRes] = useState<{ at: number; clashes: Clash[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const name = (id: string) => project.bodies.find((b) => b.id === id)?.name ?? id;
  const run = async () => {
    setBusy(true);
    try { setRes({ at: project.updatedAt, clashes: await checkInterference(project, solidSpecs(project, meshes)) }); }
    finally { setBusy(false); }
  };
  const stale = res && res.at !== project.updatedAt;
  return <section className="ws-interference" data-testid="interference">
    <button type="button" onClick={() => void run()} disabled={busy || project.bodies.length < 2} data-testid="check-interference">{busy ? "Checking…" : "Check interference (real shapes)"}</button>
    {res ? <div data-testid="interference-report">
      {stale ? <p className="pcb-warn">The assembly changed since this check: run it again.</p> : null}
      {res.clashes.length ? <ul>{res.clashes.map((c) => <li key={c.a + c.b} className="pcb-bad"><button type="button" className="kit-clear" onClick={() => onSelect(c.a)}>{name(c.a)}</button> and <button type="button" className="kit-clear" onClick={() => onSelect(c.b)}>{name(c.b)}</button> share {c.volume.toFixed(0)} mm³ around ({c.at.map((v) => v.toFixed(0)).join(", ")}) mm</li>)}</ul>
        : <p className="pcb-ok">✓ No two parts occupy the same space.</p>}
      <p className="pcb-muted">Custom parts use their real CAD shapes; electronics and screws use their outline boxes. Parts that only touch do not count.</p>
    </div> : null}
  </section>;
}

const noSubscribe = () => () => undefined;
const IDLE_RUN: RunnerSnapshot = { version: 0, state: "idle", message: "", diagnostics: [], serial: "", joints: {}, sonar: {}, views: {}, levels: [], warnings: [], seconds: 0, sounds: [], commanded: [], heard: [], motors: {}, batteries: {}, drive: null, lines: {}, pins: null };
const noSnapshot = () => IDLE_RUN;

/** Drag-and-drop payload type for library items. */
const DRAG_TYPE = "application/x-stembuild-part";
