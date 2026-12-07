"use client";

// 3D Hardware Lab: inspect real boards in 3D, assemble parts into their footprints, and see whether
// the result is correct and what it does. Learning mode guides step by step; free build lets
// learners experiment and reports every fault.

import { useEffect, useMemo, useRef, useState } from "react";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { HwScene, webglAvailable, type FaultMap, type HwTarget, type SceneProps, type SceneView } from "@/components/hwlab/scene";
import { BOARD_BY_ID, HW_BOARDS, esp32Inputs, lessonProgress, partsForBoard } from "@/lib/hwlab/boards";
import { ESP32_EXAMPLES, Esp32Runtime, IDLE_FW, type FwView } from "@/lib/hwlab/esp32-runtime";
import { runOnRealBoard, webSerialAvailable, type BoardAction, type BoardSession } from "@/lib/hwlab/serial-repl";
import { canPlace, checkAssembly, checkPlacement, holeOfPin, movePart, netOf, placePart, removePart, rotatePart, slotOf, type Issue } from "@/lib/hwlab/assembly";
import { HW_CATEGORIES, HW_PART_BY_TYPE, HW_PARTS } from "@/lib/hwlab/parts";
import { emptyHwDoc, parseHwDoc, type HwDoc, type HwMode } from "@/lib/hwlab/doc";
import { deleteHwProject, listHwProjects, loadHwProject, saveHwProject, type HwProjectSummary } from "@/lib/hwlab-project-actions";
import type { FunctionResult, Placement } from "@/lib/hwlab/types";

const STORAGE_KEY = "stembuild-hwlab-v1";
const DRAG_TYPE = "application/x-stembuild-hw-part";
type Tab = "guide" | "inspect" | "check" | "code";

function loadLocal(): HwDoc {
  let saved: HwDoc | null = null;
  try { saved = parseHwDoc(window.localStorage.getItem(STORAGE_KEY) ?? ""); } catch { saved = null; }
  const wanted = new URLSearchParams(window.location.search).get("board");
  if (wanted && BOARD_BY_ID[wanted] && saved?.boardId !== wanted) return emptyHwDoc(wanted, "learn");
  return saved ?? emptyHwDoc();
}

const STATE_LABEL: Record<FunctionResult["state"], string> = { working: "Working", warning: "Works, with a risk", "not-working": "Not working", "no-power": "No power", damaged: "Damaged / unsafe" };

export function HardwareLab() {
  const [doc, setDoc] = useState<HwDoc>(loadLocal);
  const [past, setPast] = useState<Placement[][]>([]);
  const [future, setFuture] = useState<Placement[][]>([]);
  const [tab, setTab] = useState<Tab>(doc.mode === "learn" ? "guide" : "check");
  const [selected, setSelected] = useState<HwTarget | null>(null);
  const [hover, setHover] = useState<HwTarget | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [dragPart, setDragPart] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [view, setView] = useState({ exploded: false, xray: false, focus: false, labels: true });
  const [note, setNote] = useState("");
  const [now, setNow] = useState(0);
  const [webgl] = useState(webglAvailable);
  const [project, setProject] = useState<{ id: string | null; revision?: number }>({ id: null });
  const [saveMsg, setSaveMsg] = useState("");
  const [projects, setProjects] = useState<{ signedIn: boolean; list: HwProjectSummary[] } | null>(null);
  const [fw, setFw] = useState<FwView>(IDLE_FW);
  const [consoleText, setConsoleText] = useState("");
  const [runStatus, setRunStatus] = useState<"idle" | "starting" | "running" | "done" | "error" | "stopped">("idle");
  const [boardBusy, setBoardBusy] = useState(false);
  const runtimeRef = useRef<Esp32Runtime | null>(null);
  const sessionRef = useRef<BoardSession | null>(null);
  const log = (text: string) => setConsoleText((c) => (c + text + (text.endsWith("\n") ? "" : "\n")).slice(-20_000));

  const board = BOARD_BY_ID[doc.boardId] ?? BOARD_BY_ID.uno;
  const assembly = useMemo(() => ({ boardId: board.id, placements: doc.placements }), [board.id, doc.placements]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HwScene | null>(null);
  const docRef = useRef(doc);
  const dragRef = useRef<string | null>(null);
  const handlers = useRef<{ select: (t: HwTarget | null, at: { x: number; y: number }) => void; move: (id: string, slot: string | null) => void }>({ select: () => {}, move: () => {} });

  // Autosave locally.
  useEffect(() => { docRef.current = doc; try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(doc)); } catch { /* storage full or blocked */ } }, [doc]);

  // ---------- assembly edits (all undoable) ----------

  function commit(placements: Placement[], message = "") {
    const current = docRef.current;
    setPast((p) => [...p.slice(-60), current.placements]);
    setFuture([]);
    const next = { ...current, placements };
    docRef.current = next;
    setDoc(next);
    if (message) setNote(message);
  }
  function undo() {
    if (!past.length) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture([docRef.current.placements, ...future]);
    const next = { ...docRef.current, placements: prev };
    docRef.current = next; setDoc(next); setNote("Undone.");
  }
  function redo() {
    if (!future.length) return;
    setPast([...past, docRef.current.placements]);
    const next = { ...docRef.current, placements: future[0] };
    setFuture(future.slice(1));
    docRef.current = next; setDoc(next); setNote("Redone.");
  }
  function place(partType: string, slotId: string) {
    const a = { boardId: board.id, placements: docRef.current.placements };
    const r = placePart(board, a, partType, slotId);
    const slot = slotOf(board, slotId);
    if (!r.check.ok) { setNote(r.check.reason); return false; }
    const replaced = a.placements.find((p) => p.slot === slotId);
    commit(r.assembly.placements, `${HW_PART_BY_TYPE[partType].name} placed in ${slot?.ref}${replaced ? ` (replacing the ${HW_PART_BY_TYPE[replaced.part]?.name})` : ""}.`);
    setSelected(r.id ? { kind: "placement", id: r.id } : null);
    return true;
  }
  function rotate(id: string) {
    const r = rotatePart({ boardId: board.id, placements: docRef.current.placements }, id);
    if (!r.check.ok) { setNote(r.check.reason); return; }
    const p = r.assembly.placements.find((q) => q.id === id)!;
    const part = HW_PART_BY_TYPE[p.part];
    commit(r.assembly.placements, part.polarized ? `${part.name} turned 180°.` : `${part.name} turned 180°. It is not polarised, so nothing changes electrically.`);
  }
  function remove(id: string) {
    const p = docRef.current.placements.find((q) => q.id === id);
    commit(removePart({ boardId: board.id, placements: docRef.current.placements }, id).placements, p ? `${HW_PART_BY_TYPE[p.part]?.name} removed.` : "");
    setSelected(null);
  }
  function move(id: string, slotId: string | null) {
    if (!slotId) { setNote("Dropped away from any position that fits: the part stays where it was."); return; }
    const r = movePart(board, { boardId: board.id, placements: docRef.current.placements }, id, slotId);
    if (!r.check.ok) { setNote(r.check.reason); return; }
    commit(r.assembly.placements, `Moved to ${slotOf(board, slotId)?.ref}.`);
  }
  function setMode(mode: HwMode) {
    const next = { ...docRef.current, mode };
    docRef.current = next; setDoc(next);
    setTab(mode === "learn" ? "guide" : "check");
  }
  function switchBoard(id: string) {
    if (id === board.id) return;
    runtimeRef.current?.stop(false); setFw(IDLE_FW); setRunStatus("idle");
    if (docRef.current.placements.length && !window.confirm(`Switch to the ${BOARD_BY_ID[id].name}? Your current assembly stays saved in your account if you saved it; otherwise use Export first.`)) return;
    const next = emptyHwDoc(id, docRef.current.mode);
    docRef.current = next; setDoc(next); setPast([]); setFuture([]); setSelected(null); setArmed(null);
    setProject({ id: null }); setSaveMsg("");
  }
  function setInput<K extends keyof HwDoc["inputs"]>(key: K, value: HwDoc["inputs"][K]) {
    const next = { ...docRef.current, inputs: { ...docRef.current.inputs, [key]: value } };
    docRef.current = next; setDoc(next);
  }

  // ---------- 3D scene ----------

  // The scene calls back through this ref, so it always sees the latest state.
  useEffect(() => {
    handlers.current.select = (t, at) => {
      // With a part picked up from the library, a click places it in the nearest position it fits.
      if (armed) {
        const slotId = sceneRef.current?.slotAt(at.x, at.y, armed) ?? (t?.kind === "slot" ? t.id : t?.kind === "placement" ? docRef.current.placements.find((p) => p.id === t.id)?.slot : undefined);
        if (slotId) { if (place(armed, slotId)) setArmed(null); return; }
        setNote(`Click one of the glowing positions to place the ${HW_PART_BY_TYPE[armed].name}, or press Esc to cancel.`);
        return;
      }
      setSelected(t);
      if (t) setTab("inspect");
    };
    handlers.current.move = move;
  });
  useEffect(() => { if (!note) return; const id = window.setTimeout(() => setNote(""), 6000); return () => window.clearTimeout(id); }, [note]);

  useEffect(() => {
    if (!webgl || !wrapRef.current) return;
    const scene = new HwScene(wrapRef.current, {
      hover: (t) => setHover(t),
      select: (t, at) => handlers.current.select(t, at),
      movePlacement: (id, slot) => handlers.current.move(id, slot),
      dragSlot: (slot) => setDropSlot(slot),
    });
    sceneRef.current = scene;
    // Lets automated browser tests find positions on screen and act like a user.
    (wrapRef.current as HTMLDivElement & { hwScene?: HwScene }).hwScene = scene;
    return () => { scene.dispose(); sceneRef.current = null; };
  }, [webgl]);

  const issues = useMemo(() => checkAssembly(board, assembly, { missing: doc.mode === "free" }), [board, assembly, doc.mode]);
  const result = useMemo(() => board.evaluate(assembly, doc.inputs, now, board.id === "esp32" ? fw : undefined), [board, assembly, doc.inputs, now, fw]);
  // The running program sees the parts actually fitted, and the inputs as they change.
  useEffect(() => { if (board.id === "esp32") runtimeRef.current?.setInputs(esp32Inputs(assembly, doc.inputs)); }, [board.id, assembly, doc.inputs]);
  useEffect(() => () => { runtimeRef.current?.stop(false); void sessionRef.current?.stop(); }, []);
  const esp32Ready = board.id === "esp32" && result.functions.find((f) => f.id === "mcu")?.state === "working";
  const code = doc.code ?? ESP32_EXAMPLES[0].code;
  function runSim() {
    if (!runtimeRef.current) runtimeRef.current = new Esp32Runtime((t, err) => log(err ? `! ${t}` : t), setFw, setRunStatus);
    setConsoleText(Esp32Runtime.liveInputs() ? "" : "Note: this browser does not allow live inputs while a program runs (no cross-origin isolation); button and sensor changes apply when you press Run again.\n");
    runtimeRef.current.start(code, esp32Inputs(assembly, doc.inputs));
  }
  function stopSim() { runtimeRef.current?.stop(); setFw(IDLE_FW); }
  async function realBoard(action: BoardAction) {
    // Real hardware: every action is an explicit click, confirmed with what it will do.
    const warn = "This runs on your REAL ESP32: its outputs will switch, and anything connected (LEDs, relays, motors, pumps) may turn on. Check the wiring and keep mains equipment disconnected.";
    const ask = action === "run" ? `${warn}\n\nRun the program shown in the editor now?`
      : action === "save" ? `${warn}\n\nSave this program as main.py? It will start automatically every time the board powers up. If main.py already exists it is NOT deleted: it is renamed to main.bak1.py (or the next free number).`
      : "Disable main.py on the board? It is renamed to main.bakN.py (not deleted), so the board starts with an empty program. Use this to recover from a faulty main.py.";
    if (!window.confirm(ask)) return;
    try {
      setBoardBusy(true);
      await sessionRef.current?.stop();
      sessionRef.current = await runOnRealBoard(code, (t) => setConsoleText((c) => (c + t).slice(-20_000)), { action, onClose: () => { sessionRef.current = null; setBoardBusy(false); } });
    } catch (err) {
      setBoardBusy(false);
      log(`! ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  async function disconnectBoard() { await sessionRef.current?.stop(); sessionRef.current = null; setBoardBusy(false); }
  // A clock for blinking LEDs and sweeping servos, running only while the board has power.
  const animate = result.powered;
  useEffect(() => { if (!animate) return; const id = window.setInterval(() => setNow(performance.now()), 250); return () => window.clearInterval(id); }, [animate]);
  const faults = useMemo(() => {
    const map: FaultMap = {};
    const rank = { damage: 3, dead: 2, warn: 1 } as const;
    for (const i of issues) if (i.slot && i.effect && (!map[i.slot] || rank[i.effect] > rank[map[i.slot]])) map[i.slot] = i.effect;
    return map;
  }, [issues]);
  const progress = useMemo(() => lessonProgress(board, doc.lessonId, assembly), [board, doc.lessonId, assembly]);
  const lessonStep = doc.mode === "learn" && !progress.complete ? progress.lesson.steps[progress.current] : null;
  const activePart = dragPart ?? armed;
  const fittingSlots = useMemo(() => {
    if (!activePart) return [];
    const a = { boardId: board.id, placements: doc.placements };
    return board.slots.filter((s) => canPlace(board, a, activePart, s.id).ok).map((s) => s.id);
  }, [activePart, board, doc.placements]);

  const sceneProps: SceneProps = useMemo(() => ({
    board,
    placements: doc.placements,
    selected,
    targets: dropSlot ? [dropSlot] : fittingSlots,
    lessonSlot: lessonStep?.slot ?? null,
    faults,
    outputs: Object.fromEntries(result.functions.filter((f) => f.slot && f.output).map((f) => [f.slot!, f.output])),
    powered: result.powered,
    ...view,
  }), [board, doc.placements, selected, dropSlot, fittingSlots, lessonStep?.slot, faults, result, view]);
  useEffect(() => { sceneRef.current?.update(sceneProps); }, [sceneProps]);

  // ---------- keyboard ----------

  function onKeyDown(e: React.KeyboardEvent) {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const sel = selected?.kind === "placement" ? selected.id : null;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (e.key === "Escape") { setArmed(null); setSelected(null); return; }
    if (sel && (e.key === "r" || e.key === "R")) { e.preventDefault(); rotate(sel); return; }
    if (sel && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); remove(sel); return; }
    if (e.key === "e" || e.key === "E") setView((v) => ({ ...v, exploded: !v.exploded }));
    if (e.key === "x" || e.key === "X") setView((v) => ({ ...v, xray: !v.xray }));
    if (e.key === "l" || e.key === "L") setView((v) => ({ ...v, labels: !v.labels }));
    const views: Record<string, SceneView> = { "1": "iso", "2": "top", "3": "front", "4": "side" };
    if (views[e.key]) sceneRef.current?.setView(views[e.key]);
  }

  // ---------- library drag and drop ----------

  function onDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes(DRAG_TYPE) || !sceneRef.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const slot = sceneRef.current.slotAt(e.clientX, e.clientY, dragRef.current);
    if (slot !== dropSlot) setDropSlot(slot);
  }
  function onDrop(e: React.DragEvent) {
    const type = e.dataTransfer.getData(DRAG_TYPE) || dragRef.current;
    e.preventDefault();
    const slot = sceneRef.current?.slotAt(e.clientX, e.clientY, type) ?? null;
    setDropSlot(null); setDragPart(null); dragRef.current = null;
    if (!type) return;
    if (!slot) { setNote(`${HW_PART_BY_TYPE[type]?.name} does not fit there. Drop it on a highlighted position.`); return; }
    place(type, slot);
  }

  // ---------- account projects ----------

  async function saveToAccount(asCopy = false) {
    setSaveMsg("Saving…");
    const r = await saveHwProject(asCopy ? null : project.id, docRef.current, asCopy ? undefined : project.revision);
    if (r.ok) { setProject({ id: r.id, revision: r.revision }); setSaveMsg(`Saved to your account at ${new Date(r.savedAt).toLocaleTimeString()}.`); }
    else setSaveMsg(r.message);
  }
  async function openProjects() {
    const r = await listHwProjects();
    setProjects({ signedIn: r.signedIn, list: r.projects });
  }
  async function openProject(id: string) {
    const r = await loadHwProject(id);
    if (!r.ok) { setSaveMsg(r.reason === "signed-out" ? "Sign in to open saved assemblies." : "That assembly could not be opened."); return; }
    docRef.current = r.doc; setDoc(r.doc); setPast([]); setFuture([]); setSelected(null);
    setProject({ id: r.id, revision: r.revision }); setProjects(null);
    setSaveMsg(`Opened “${r.doc.name}”.`);
  }
  async function removeProject(id: string, name: string) {
    if (!window.confirm(`Delete “${name}” from your account? This cannot be undone.`)) return;
    await deleteHwProject(id);
    if (project.id === id) setProject({ id: null });
    await openProjects();
  }
  function exportDoc() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(docRef.current, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${docRef.current.name.replace(/[^\w-]+/g, "-")}.stembuild-hw.json`; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importDoc(file: File) {
    if (file.size > 60_000) { setNote("That file is too large to be an assembly."); return; }
    const parsed = parseHwDoc(await file.text());
    if (!parsed) { setNote("That file is not a STEMBuild 3D Hardware Lab assembly."); return; }
    docRef.current = parsed; setDoc(parsed); setPast([]); setFuture([]); setSelected(null); setProject({ id: null });
    setNote(`Imported “${parsed.name}”.`);
  }

  // ---------- panels ----------

  const q = query.trim().toLowerCase();
  const boardParts = partsForBoard(board);
  const library = (showAll ? HW_PARTS : boardParts).filter((p) => !q || [p.name, p.category, p.summary, p.keywords ?? ""].join(" ").toLowerCase().includes(q));
  const left = <div className="hw-lib">
    <label className="hw-search"><span className="sr-only">Search components</span>
      <input type="search" className="input" placeholder="Search parts…" value={query} onChange={(e) => setQuery(e.target.value)} />
    </label>
    <label className="hw-check small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show parts that fit no position on this board</label>
    {armed ? <p className="hw-armed small" role="status">Placing <strong>{HW_PART_BY_TYPE[armed].name}</strong>: click a glowing position, or <button type="button" className="kit-clear" onClick={() => setArmed(null)}>cancel</button>.</p> : <p className="small muted hw-lib-tip">Drag a part onto the board, or click it and then click a glowing position.</p>}
    {HW_CATEGORIES.map((cat) => {
      const items = library.filter((p) => p.category === cat);
      if (!items.length) return null;
      return <section key={cat}><h3>{cat}</h3><ul>{items.map((p) => {
        const fitsBoard = boardParts.includes(p);
        const isNext = lessonStep?.part === p.type;
        return <li key={p.type}>
          <button type="button" draggable={fitsBoard} disabled={!fitsBoard}
            className={`hw-lib-item${armed === p.type ? " armed" : ""}${isNext ? " next" : ""}`}
            aria-pressed={armed === p.type}
            title={p.summary}
            onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, p.type); e.dataTransfer.effectAllowed = "copy"; dragRef.current = p.type; setDragPart(p.type); }}
            onDragEnd={() => { dragRef.current = null; setDragPart(null); setDropSlot(null); }}
            onClick={() => setArmed(armed === p.type ? null : p.type)}>
            <span className={`hw-swatch hw-cat-${cat.toLowerCase()}`} aria-hidden="true" />
            <span className="hw-lib-name">{p.name}{isNext ? <em> next step</em> : null}</span>
          </button>
        </li>;
      })}</ul></section>;
    })}
    {!library.length ? <p className="small muted">No parts match “{query}”.</p> : null}
  </div>;

  const issuesFor = (placementId: string) => issues.filter((i) => i.placement === placementId);
  const inspect = (() => {
    if (selected?.kind === "placement") {
      const p = doc.placements.find((x) => x.id === selected.id);
      const part = p && HW_PART_BY_TYPE[p.part];
      const slot = p && slotOf(board, p.slot);
      if (!p || !part || !slot) return null;
      const own = checkPlacement(board, p);
      const alternatives = HW_PARTS.filter((x) => x.footprint === part.footprint && x.type !== part.type);
      return <div className="hw-inspect"><button type="button" className="kit-clear hw-back" onClick={() => setSelected(null)}>← All positions</button>
        <h3>{part.name}</h3>
        <p className="small muted">{slot.ref} · {slot.label}{part.polarized ? ` · ${p.rot === 0 ? "as marked" : "turned 180°"}` : ""}</p>
        <p className="small">{part.summary}</p>
        <div className="inline">
          <button type="button" className="btn" disabled={part.keyed} onClick={() => rotate(p.id)} title={part.keyed ? "Keyed: only fits one way" : "Turn 180° (R)"}>Turn 180°</button>
          <button type="button" className="btn" onClick={() => remove(p.id)}>Remove</button>
          {alternatives.length ? <label className="hw-replace"><span className="sr-only">Replace with</span>
            <select className="select" value="" onChange={(e) => { if (e.target.value) place(e.target.value, slot.id); }}>
              <option value="">Replace with…</option>
              {alternatives.map((x) => <option key={x.type} value={x.type}>{x.name}</option>)}
            </select></label> : null}
        </div>
        <table className="hw-pins">
          <thead><tr><th>Pin</th><th>Lands on</th></tr></thead>
          <tbody>{part.pins.map((pin, i) => {
            const net = netOf(board, slot.nets[holeOfPin(part, slot, p, i)] ?? "");
            return <tr key={pin.id}><td>{pin.label}</td><td>{net?.label ?? "—"}{net?.volts !== undefined ? ` (${net.volts} V)` : ""}</td></tr>;
          })}</tbody>
        </table>
        {own.length ? <ul className="hw-issues">{own.map((i) => <li key={i.code} className={`hw-issue ${i.level}`}>{i.message}</li>)}</ul> : <p className="hw-ok small">✓ Fitted correctly: every pin lands where it should.</p>}
        {issuesFor(p.id).filter((i) => i.level === "info").map((i) => <p key={i.code} className="small muted">{i.message}</p>)}
      </div>;
    }
    if (selected?.kind === "slot") {
      const slot = slotOf(board, selected.id);
      if (!slot) return null;
      const fitting = HW_PARTS.filter((p) => p.footprint === slot.footprint);
      return <div className="hw-inspect"><button type="button" className="kit-clear hw-back" onClick={() => setSelected(null)}>← All positions</button>
        <h3>{slot.ref}: {slot.label}</h3>
        {slot.hint ? <p className="small">{slot.hint}</p> : null}
        <table className="hw-pins"><thead><tr><th>Hole</th><th>Net</th></tr></thead>
          <tbody>{slot.nets.map((n, i) => { const net = netOf(board, n); return <tr key={i}><td>{i + 1}{i === 0 && slot.nets.length > 1 ? " (square pad)" : ""}</td><td>{net?.label ?? n}{net?.volts !== undefined ? ` (${net.volts} V)` : ""}</td></tr>; })}</tbody></table>
        <p className="small muted">Reference part: {(slot.intended ?? []).map((t) => HW_PART_BY_TYPE[t]?.name).join(" or ") || "none"}</p>
        <h4>Place here</h4>
        <div className="hw-place-list">{fitting.map((p) => <button key={p.type} type="button" className="btn" onClick={() => place(p.type, slot.id)}>{p.name}</button>)}</div>
      </div>;
    }
    if (selected?.kind === "feature") {
      const f = [...board.features, ...(board.base?.features ?? [])].find((x) => x.id === selected.id);
      if (!f) return null;
      return <div className="hw-inspect"><button type="button" className="kit-clear hw-back" onClick={() => setSelected(null)}>← All positions</button><h3>{f.label}</h3><p className="small">{f.detail}</p>
        {f.pinLabels?.length ? <ol className="hw-pinlist">{f.pinLabels.map((l, i) => l ? <li key={i} value={i + 1}>{l}</li> : null)}</ol> : null}</div>;
    }
    return <div className="hw-inspect">
      <h3>{board.name}</h3>
      <p className="small">{board.summary}</p>
      <p className="small muted">{board.width} × {board.depth} mm · {board.logicVolts} V logic · {board.level}</p>
      <h4>Positions</h4>
      <ul className="hw-slot-list">{board.slots.map((s) => {
        const p = doc.placements.find((x) => x.slot === s.id);
        return <li key={s.id}><button type="button" className="kit-clear" onClick={() => setSelected(p ? { kind: "placement", id: p.id } : { kind: "slot", id: s.id })}>
          <strong>{s.ref}</strong> {s.label}: {p ? HW_PART_BY_TYPE[p.part]?.name : <span className="muted">empty</span>}{faults[s.id] ? <span className={`hw-dot ${faults[s.id]}`} aria-label="has a fault" /> : null}
        </button></li>;
      })}</ul>
    </div>;
  })();

  const guide = <div className="hw-guide">
    <label className="field"><span>Lesson</span>
      <select className="select" value={progress.lesson.id} onChange={(e) => setDoc({ ...docRef.current, lessonId: e.target.value })}>{board.lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select>
    </label>
    <p className="small muted">{progress.lesson.summary}</p>
    <div className="hw-progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.lesson.steps.length} aria-valuenow={progress.done.filter(Boolean).length} aria-label="Lesson progress"><span style={{ width: `${(progress.done.filter(Boolean).length / progress.lesson.steps.length) * 100}%` }} /></div>
    <p className="small"><strong>{progress.done.filter(Boolean).length} of {progress.lesson.steps.length}</strong> steps done{progress.complete ? ". Assembly complete!" : ""}</p>
    {doc.mode !== "learn" ? <p className="hw-note small">You are in free build: steps still tick off, but positions are not highlighted. <button type="button" className="kit-clear" onClick={() => setMode("learn")}>Switch to learning mode</button></p> : null}
    <ol className="hw-steps">{progress.lesson.steps.map((s, i) => {
      const state = progress.done[i] ? "done" : i === progress.current ? "current" : "todo";
      return <li key={s.id} className={`hw-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
        <span className="hw-step-mark" aria-hidden="true">{progress.done[i] ? "✓" : i + 1}</span>
        <div><strong>{s.title}</strong>{state === "current" ? <><p className="small">{s.instruction}</p>
          {s.part && s.slot ? <button type="button" className="btn btn-primary" onClick={() => { setArmed(s.part!); setNote(`Now click ${slotOf(board, s.slot!)?.ref} on the board, or drag the part there.`); }}>Pick up the {HW_PART_BY_TYPE[s.part]?.name}</button> : null}
          {(() => { const f = faults[s.slot ?? ""]; const own = issues.find((x) => x.slot === s.slot && x.level !== "info"); return f && own ? <p className={`hw-issue ${own.level} small`}>{own.message}</p> : null; })()}
        </> : null}</div>
      </li>;
    })}</ol>
    {progress.complete ? <div className="hw-done" role="status"><strong>Well done.</strong> Everything is fitted correctly. Check the Bench panel to see it working, then try free build and break things on purpose to see what happens.</div> : null}
  </div>;

  const errors = issues.filter((i) => i.level === "error"), warnings = issues.filter((i) => i.level === "warning"), infos = issues.filter((i) => i.level === "info");
  const issueItem = (i: Issue, k: number) => <li key={k} className={`hw-issue ${i.level}`}>
    {i.placement ? <button type="button" className="kit-clear" onClick={() => { setSelected({ kind: "placement", id: i.placement! }); setTab("inspect"); }}>{i.message}</button> : i.message}
  </li>;
  const check = <div className="hw-checkpanel">
    <p className={`hw-verdict ${errors.length ? "bad" : warnings.length ? "warn" : "good"}`} role="status">
      {errors.length ? `${errors.length} fault${errors.length === 1 ? "" : "s"} to fix` : warnings.length ? "No faults, but some risks" : doc.placements.length ? "No faults found" : "Nothing fitted yet"}
    </p>
    {errors.length ? <><h4>Faults</h4><ul className="hw-issues">{errors.map(issueItem)}</ul></> : null}
    {warnings.length ? <><h4>Warnings</h4><ul className="hw-issues">{warnings.map(issueItem)}</ul></> : null}
    {infos.length ? <><h4>Notes</h4><ul className="hw-issues">{infos.map(issueItem)}</ul></> : null}
  </div>;

  const simRunning = runStatus === "starting" || runStatus === "running";
  const codePanel = <div className="hw-code">
    <p className="small"><strong>MicroPython for ESP32.</strong> Your program runs on the real MicroPython interpreter. <code>machine.Pin</code>, <code>I2C</code>, <code>time_pulse_us</code>, <code>dht</code> and <code>ssd1306</code> are connected to the parts fitted on this board, and the same code runs unchanged on a real ESP32 with MicroPython. The ESP32 chip itself (Wi-Fi, timers, interrupts) is not emulated.</p>
    <label className="field"><span>Example</span>
      <select className="select" value="" onChange={(e) => { const ex = ESP32_EXAMPLES.find((x) => x.id === e.target.value); if (!ex) return; if (doc.code && doc.code !== ex.code && !window.confirm(`Replace your program with "${ex.title}"?`)) return; setDoc({ ...docRef.current, code: ex.code }); }}>
        <option value="">Load an example…</option>
        {ESP32_EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
      </select></label>
    <textarea className="hw-editor" spellCheck={false} aria-label="MicroPython program" value={code} onChange={(e) => setDoc({ ...docRef.current, code: e.target.value.slice(0, 20_000) })} />
    <div className="inline">
      {simRunning
        ? <button type="button" className="btn" onClick={stopSim}>■ Stop</button>
        : <button type="button" className="btn btn-primary" disabled={!esp32Ready} title={esp32Ready ? "Run on the virtual ESP32" : "Seat the DevKit and plug in the USB-C supply first"} onClick={runSim}>▶ Run on the virtual ESP32</button>}
      <span className="small muted">{runStatus === "starting" ? "Loading MicroPython…" : runStatus === "running" ? "Running" : runStatus === "error" ? "Stopped with an error" : runStatus === "done" ? "Finished" : esp32Ready ? "" : "Seat the DevKit (U1) and plug in USB-C (J1) to run."}</span>
    </div>
    <details className="hw-realboard">
      <summary>Run it on a real ESP32 (USB)</summary>
      <p className="hw-warn small" role="note"><strong>Real hardware.</strong> Running code on a physical board switches real outputs: relays, motors and pumps connected to it can start. Never connect mains equipment to a breadboard project. Examples are never sent to a board automatically: only when you press a button below and confirm.</p>
      <p className="small">Flash MicroPython onto your ESP32 once (<a className="text-link" href="https://micropython.org/download/ESP32_GENERIC/" target="_blank" rel="noreferrer">firmware</a>, <a className="text-link" href="https://espressif.github.io/esptool-js/" target="_blank" rel="noreferrer">browser flasher</a>), wire it like this board (LED on GPIO2, button on GPIO15, OLED on GPIO21/22…), connect it by USB, then choose your board in the browser&apos;s device list:</p>
      {webSerialAvailable() ? <div className="inline">
        <button type="button" className="btn" disabled={boardBusy} onClick={() => void realBoard("run")}>Run on my ESP32</button>
        <button type="button" className="btn" disabled={boardBusy} onClick={() => void realBoard("save")}>Save as main.py…</button>
        <button type="button" className="btn" disabled={boardBusy} onClick={() => void realBoard("disable-main")}>Disable main.py…</button>
        {boardBusy ? <button type="button" className="btn btn-primary" onClick={() => void disconnectBoard()}>■ Stop and disconnect</button> : null}
      </div> : <p className="small muted">Your browser has no Web Serial: use Chrome or Edge on a computer.</p>}
      <details className="small"><summary>Stopping a program and recovering a board</summary>
        <ul>
          <li><strong>Stop:</strong> press ■ Stop and disconnect (it sends Ctrl-C, like Thonny&apos;s Stop). Unplugging USB also stops it.</li>
          <li><strong>A faulty main.py</strong> (crashes, or keeps a relay on at power-up): connect, press <em>Disable main.py…</em>. It is renamed to main.bakN.py, not deleted, and the board restarts with no program.</li>
          <li><strong>The board does not answer:</strong> press its EN/RST button, then try again; close Thonny or any serial monitor; try another USB cable (some carry power only).</li>
          <li><strong>Still stuck:</strong> re-flash MicroPython with the browser flasher. This erases the board&apos;s files, so copy anything you need first.</li>
        </ul>
      </details>
    </details>
    <h4>Console</h4>
    <pre className="hw-console" aria-live="polite" aria-label="Program output">{consoleText || "print() output appears here."}</pre>
    <button type="button" className="kit-clear" onClick={() => setConsoleText("")}>Clear console</button>
  </div>;

  const right = <div className="hw-right">
    <div className="studio-tabs" role="tablist" aria-label="Lab panels">
      {((board.id === "esp32" ? ["guide", "inspect", "check", "code"] : ["guide", "inspect", "check"]) as Tab[]).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
        {t === "guide" ? "Guide" : t === "inspect" ? "Inspect" : t === "code" ? "Code" : `Check${errors.length ? ` (${errors.length})` : ""}`}
      </button>)}
    </div>
    <div className="hw-tabpanel" role="tabpanel">{tab === "guide" ? guide : tab === "inspect" ? inspect : tab === "code" && board.id === "esp32" ? codePanel : check}</div>
  </div>;

  const bottom = <div className="hw-bench">
    <div className="hw-bench-power"><span className={`hw-led ${result.powered ? "on" : ""}`} aria-hidden="true" /><strong>{result.powered ? "Powered" : "No power"}</strong><span className="small muted">{result.powerNote}</span></div>
    <div className="hw-bench-grid">
      <ul className="hw-functions" aria-label="What the board does">{result.functions.map((f) => <li key={f.id} className={`hw-fn ${f.state}`}>
        <span className="hw-fn-state">{STATE_LABEL[f.state]}</span>
        <div><strong>{f.label}</strong>{f.output?.reading ? <span className="hw-reading">{f.output.reading}</span> : null}<p className="small muted">{f.reason}</p></div>
      </li>)}</ul>
      <div className="hw-inputs" aria-label="Inputs">
        <strong className="small">Inputs</strong>
        <button type="button" className={doc.inputs.button ? "btn btn-primary" : "btn"} onPointerDown={() => setInput("button", true)} onPointerUp={() => setInput("button", false)} onPointerLeave={() => { if (docRef.current.inputs.button) setInput("button", false); }} onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") setInput("button", true); }} onKeyUp={() => setInput("button", false)}>{doc.inputs.button ? "Button held" : "Hold the button"}</button>
        <label><span>Temperature {doc.inputs.celsius} °C</span><input type="range" min={-10} max={60} value={doc.inputs.celsius} onChange={(e) => setInput("celsius", Number(e.target.value))} /></label>
        <label><span>Humidity {doc.inputs.humidity} %</span><input type="range" min={0} max={100} value={doc.inputs.humidity} onChange={(e) => setInput("humidity", Number(e.target.value))} /></label>
        <label><span>Distance {doc.inputs.distanceCm} cm</span><input type="range" min={2} max={400} value={doc.inputs.distanceCm} onChange={(e) => setInput("distanceCm", Number(e.target.value))} /></label>
        <label><span>Light {Math.round(doc.inputs.light * 100)} %</span><input type="range" min={0} max={1} step={0.01} value={doc.inputs.light} onChange={(e) => setInput("light", Number(e.target.value))} /></label>
        <p className="small muted hw-honest">Behaviour model: supply voltages, polarity, pin functions and LED current by Ohm&apos;s law, running fixed training firmware. It is not an analogue (SPICE) simulation and does not run your own code; for that, use Maker Studio.</p>
      </div>
    </div>
  </div>;

  const toolbar = <>
    <label className="hw-board-pick"><span className="sr-only">Board</span>
      <select className="select" value={board.id} onChange={(e) => switchBoard(e.target.value)}>{HW_BOARDS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
    </label>
    <div className="hw-seg" role="group" aria-label="Mode">
      <button type="button" aria-pressed={doc.mode === "learn"} className={doc.mode === "learn" ? "active" : ""} onClick={() => setMode("learn")}>Learning</button>
      <button type="button" aria-pressed={doc.mode === "free"} className={doc.mode === "free" ? "active" : ""} onClick={() => setMode("free")}>Free build</button>
    </div>
    <div className="hw-seg" role="group" aria-label="Camera">
      {(["iso", "top", "front", "side"] as SceneView[]).map((v, i) => <button key={v} type="button" title={`${v} view (${i + 1})`} onClick={() => sceneRef.current?.setView(v)}>{v === "iso" ? "3D" : v[0].toUpperCase() + v.slice(1)}</button>)}
    </div>
    <div className="hw-seg" role="group" aria-label="Display">
      <button type="button" aria-pressed={view.exploded} className={view.exploded ? "active" : ""} title="Exploded view (E)" onClick={() => setView((v) => ({ ...v, exploded: !v.exploded }))}>Exploded</button>
      <button type="button" aria-pressed={view.xray} className={view.xray ? "active" : ""} title="X-ray: see through the board (X)" onClick={() => setView((v) => ({ ...v, xray: !v.xray }))}>X-ray</button>
      <button type="button" aria-pressed={view.focus} className={view.focus ? "active" : ""} title="Focus: fade everything except the selection" onClick={() => setView((v) => ({ ...v, focus: !v.focus }))}>Focus</button>
      <button type="button" aria-pressed={view.labels} className={view.labels ? "active" : ""} title="Pin and part labels (L)" onClick={() => setView((v) => ({ ...v, labels: !v.labels }))}>Labels</button>
    </div>
    <button type="button" className="ws-icon-btn" aria-label="Zoom in" onClick={() => sceneRef.current?.zoomBy(0.8)}>＋</button>
    <button type="button" className="ws-icon-btn" aria-label="Zoom out" onClick={() => sceneRef.current?.zoomBy(1.25)}>－</button>
    <button type="button" className="ws-icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!past.length} onClick={undo}>↶</button>
    <button type="button" className="ws-icon-btn" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!future.length} onClick={redo}>↷</button>
    <details className="hw-menu" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) void openProjects(); }}>
      <summary className="ws-icon-btn">Projects</summary>
      <div className="hw-menu-body">
        <div className="inline"><button type="button" className="btn btn-primary" onClick={() => void saveToAccount()}>Save to account</button><button type="button" className="btn" onClick={() => void saveToAccount(true)}>Save a copy</button></div>
        {saveMsg ? <p className="small" role="status">{saveMsg}</p> : null}
        <div className="inline"><button type="button" className="btn" onClick={exportDoc}>Export file</button><label className="btn">Import file<input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importDoc(f); e.target.value = ""; }} /></label>
          <button type="button" className="btn" onClick={() => { if (window.confirm("Remove every part from the board?")) commit([], "Board cleared."); }}>Clear board</button></div>
        <h4>Your saved assemblies</h4>
        {!projects ? <p className="small muted">Loading…</p> : !projects.signedIn ? <p className="small muted">Sign in to keep assemblies in your account. Your work is saved in this browser meanwhile.</p> : !projects.list.length ? <p className="small muted">None yet.</p> :
          <ul className="hw-projects">{projects.list.map((p) => <li key={p.id}><button type="button" className="kit-clear" onClick={() => void openProject(p.id)}><strong>{p.name}</strong> <span className="small muted">{p.board} · {p.parts} parts · {new Date(p.updatedAt).toLocaleDateString()}</span></button><button type="button" className="kit-clear" aria-label={`Delete ${p.name}`} onClick={() => void removeProject(p.id, p.name)}>✕</button></li>)}</ul>}
      </div>
    </details>
  </>;

  const title = <label className="ms-name"><span className="sr-only">Assembly name</span>
    <input value={doc.name} maxLength={80} onChange={(e) => setDoc({ ...docRef.current, name: e.target.value })} />
  </label>;

  const hoverText = (() => {
    const t = hover ?? null;
    if (!t) return "";
    if (t.kind === "placement") { const p = doc.placements.find((x) => x.id === t.id); const s = p && slotOf(board, p.slot); return p ? `${HW_PART_BY_TYPE[p.part]?.name} in ${s?.ref}. Drag to move, click to inspect.` : ""; }
    if (t.kind === "slot") { const s = slotOf(board, t.id); return s ? `${s.ref}: ${s.label} (empty)` : ""; }
    if (t.kind === "feature") { const f = [...board.features, ...(board.base?.features ?? [])].find((x) => x.id === t.id); return f ? `${f.label}: ${f.detail}` : ""; }
    return board.name;
  })();

  return <WorkspaceShell
    id="hardware-lab"
    label="3D Hardware Lab workspace"
    title={title}
    toolbar={toolbar}
    left={{ title: "Components", content: left, defaultSize: 240, min: 190, max: 420 }}
    right={{ title: "Guide & inspect", content: right, defaultSize: 360, min: 260, max: 640 }}
    bottom={{ title: "Bench", content: bottom, defaultSize: 230, min: 120, max: 520, defaultOpen: true }}
  >
    <div className="hw-stage" onKeyDown={onKeyDown} tabIndex={-1}>
      <div ref={wrapRef} className="hw-canvas-wrap" onDragOver={onDragOver} onDrop={onDrop} onDragLeave={() => setDropSlot(null)} tabIndex={0}
        role="application" aria-label={`3D view of the ${board.name}. ${doc.placements.length} parts fitted. Use the Inspect panel's Positions list to work without a mouse.`}>
        {!webgl ? <div className="hw-nowebgl" role="alert"><strong>3D view unavailable</strong><p>This browser or computer has WebGL turned off. You can still assemble the board: open <em>Inspect → Positions</em>, pick a position and place parts, and every check works the same.</p></div> : null}
      </div>
      <div className="hw-hud" aria-live="polite">{note || hoverText || (lessonStep ? `Step ${progress.current + 1}: ${lessonStep.title}` : "Drag to orbit · right-drag or two fingers to pan · scroll or pinch to zoom")}</div>
      {lessonStep && doc.mode === "learn" ? <div className="hw-lesson-chip"><span>Step {progress.current + 1}/{progress.lesson.steps.length}</span> {lessonStep.title}</div> : null}
    </div>
  </WorkspaceShell>;
}

