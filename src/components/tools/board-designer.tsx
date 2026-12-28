"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  KIND_LABEL, METHOD_LABEL, SOILS, TE_CPC, autoSize, cableText, checkProject, defaultBoard, feederOf, homeWithWorkshop, isBuried, mainBoard, methodsFor, newCircuit, newSubBoard, parseProject, ratingsFor, sizesFor, swaCores, withSubBoards, workshopBoard,
  type Check, type CircuitDesign, type Curve, type Earthing, type Kind, type Level, type Method, type NamedBoard, type Phase, type Premises, type Project, type RcdDef, type RcdType, type Supply,
} from "@/lib/equipment/board-design";
import { RESULT_TEXT, inWayOrder, railDevices, rcdText, scheduleCsv, scheduleHtml } from "@/lib/equipment/board-schedule";
import { downloadText } from "@/components/tools/training-panel";
import styles from "./board-designer.module.css";

const KEY = "stembuild-board-design";
const MAX_CIRCUITS = 60, MAX_BOARDS = 20;
const MARK: Record<Level, string> = { ok: "✓", warn: "!", fail: "✗" };
const ISSUE: Record<Level, string> = { ok: "pass", warn: "warning", fail: "error" };
const RCD_TYPES = (["AC", "A", "F", "B"] as const).map((t) => [t, t] as const) as (readonly [RcdType, string])[];
const RCD_MA: (readonly [RcdDef["ma"], string])[] = [[30, "30"], [100, "100"], [300, "300"]];

function load(): Project {
  try { return parseProject(JSON.parse(localStorage.getItem(KEY) ?? "null")) ?? mainBoard(defaultBoard()); } catch { return mainBoard(defaultBoard()); }
}
const freeId = (b: NamedBoard) => { let i = 1; while (b.circuits.some((c) => c.id === `c${i}`)) i++; return `c${i}`; };

/** A number box that can be cleared and typed in freely; only numbers in range reach the design. */
function Num({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number | "any"; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className="field"><span>{label}</span>
    <input className="input" type="number" min={min} max={max} step={step} value={draft ?? value}
      onChange={(e) => { const t = e.target.value, v = Number(t); setDraft(t); if (t !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(v); }}
      onBlur={() => { const v = Number(draft); if (draft && Number.isFinite(v) && (v < min || v > max)) onChange(Math.min(max, Math.max(min, v))); setDraft(null); }} /></label>;
}

function Choice<T extends string | number>({ label, value, options, onChange, className = "" }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; className?: string }) {
  return <label className={`field ${className}`}><span>{label}</span>
    <select className="select" value={value} onChange={(e) => { const o = options.find(([v]) => String(v) === e.target.value); if (o) onChange(o[0]); }}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select></label>;
}

function Tick({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return <label className={styles.check}><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> {label}</label>;
}

function Checks({ checks }: { checks: Check[] }) {
  const order: Level[] = ["fail", "warn", "ok"];
  return <ul className="eq-issues">{[...checks].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)).map((k) => <li key={k.id} className={ISSUE[k.level]} data-check={k.id} data-level={k.level}>
    <strong>{RESULT_TEXT[k.level]}:</strong> {k.label}<br /><span className="small">{k.detail}</span> <span className={styles.ref}>{k.ref}</span></li>)}</ul>;
}

export function BoardDesigner() {
  const [project, setProject] = useState<Project>(load);
  const [boardId, setBoardId] = useState(() => project.boards[0].id);
  const [past, setPast] = useState<{ project: Project; field: string }[]>([]);
  const [selected, setSelected] = useState<string | null>(() => project.boards[0].circuits[0]?.id ?? null);
  const [note, setNote] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const results = useMemo(() => checkProject(project), [project]);
  // `board` is what the user entered; `shown` is the same board with the supply its sub-main really gives it.
  const active = results.find((x) => x.b.id === boardId) ?? results[0];
  const { b: shown, res, ctx } = active, up = ctx.up;
  const board = project.boards.find((b) => b.id === shown.id)!;
  const rail = useMemo(() => railDevices(shown), [shown]);
  const rows = useMemo(() => inWayOrder(shown, res), [shown, res]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(project)); } catch { /* storage full or blocked: the design still works */ } }, [project]);

  /** `field` joins typing in one box into a single undo step. */
  const changeProject = (next: Project, field = "") => {
    setPast((p) => (field && p.at(-1)?.field === field ? p : [...p.slice(-49), { project, field }]));
    setProject(next);
    setNote("");
  };
  const change = (next: NamedBoard, field = "") => changeProject({ boards: project.boards.map((b) => (b.id === next.id ? next : b)) }, field && `${next.id}-${field}`);
  const goTo = (id: string, p = project) => { setBoardId(id); setSelected(p.boards.find((b) => b.id === id)?.circuits[0]?.id ?? null); };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setProject(last.project); setPast(past.slice(0, -1)); setNote("");
    const b = last.project.boards.find((x) => x.id === shown.id);
    if (!b) goTo(last.project.boards[0].id, last.project);
    else if (!b.circuits.some((c) => c.id === selected)) setSelected(b.circuits[0]?.id ?? null);
  };
  const open = (p: Project, message = "") => { changeProject(p); goTo(p.boards[0].id, p); setNote(message); };

  const s = shown.supply, three = s.phases === 3;
  const current = res.circuits.find((x) => x.c.id === selected);
  const c = current?.c;

  const setSupply = (p: Partial<Supply>) => {
    // Going to single-phase puts single-phase circuits on the one phase there is.
    const circuits = p.phases === 1 ? board.circuits.map((x) => (x.phase === "3P" ? x : { ...x, phase: "L1" as const })) : board.circuits;
    change({ ...board, supply: { ...board.supply, ...p }, circuits }, `supply-${Object.keys(p).join()}`);
  };
  const edit = (p: Partial<CircuitDesign>) => {
    if (!c) return;
    const n = { ...c, ...p };
    if (n.phase === "3P" && n.cable === "TE") n.cable = "SC"; // twin-and-earth is single-phase only
    if (!methodsFor(n.cable).includes(n.method)) n.method = methodsFor(n.cable)[0];
    if (!sizesFor(n.cable).includes(n.csa)) n.csa = n.csa < 1.5 ? 1.5 : 16;
    if (n.cable === "TE") n.cpc = TE_CPC[n.csa];
    if (n.cable === "SWA") n.cpc = n.csa;
    if (n.device === "RCBO") n.ratingA = Math.min(n.ratingA, 63);
    change({ ...board, circuits: board.circuits.map((x) => (x.id === n.id ? n : x)) }, `${n.id}-${Object.keys(p).join()}`);
  };
  const append = (x: CircuitDesign) => { change({ ...board, circuits: [...board.circuits, x] }); setSelected(x.id); };
  const add = () => {
    const quietest = (["L1", "L2", "L3"] as const).reduce((a, p) => (res.phaseDemand[p] < res.phaseDemand[a] ? p : a), "L1");
    append({ ...newCircuit({ rcdId: board.rcds[0]?.id ?? null, device: board.rcds.length ? "MCB" : "RCBO", phase: three ? quietest : "L1" }), id: freeId(board) });
  };
  const addSub = () => {
    let i = 1; while (project.boards.some((b) => b.id === `sub${i}`)) i++;
    const sub = newSubBoard(`sub${i}`, freeId(board), `Sub-board ${i}`, three ? "3P" : "L1", s.premises);
    changeProject({ boards: [...project.boards.map((b) => (b.id === board.id ? { ...b, circuits: [...b.circuits, sub.circuit] } : b)), sub.board] });
    setSelected(sub.circuit.id);
    setNote(`${sub.board.name} added, fed by armoured cable from this board. Set the length of the cable here, then open ${sub.board.name} to add its circuits.`);
  };
  const remove = () => {
    if (!c) return;
    const i = rows.findIndex((x) => x.c.id === c.id);
    const gone = c.feeds ? withSubBoards(project, c.feeds) : new Set<string>();
    changeProject({ boards: project.boards.filter((b) => !gone.has(b.id)).map((b) => (b.id === board.id ? { ...b, circuits: b.circuits.filter((x) => x.id !== c.id) } : b)) });
    setSelected((rows[i + 1] ?? rows[i - 1])?.c.id ?? null);
    if (gone.size) setNote(`The sub-main and ${gone.size === 1 ? "the board" : `the ${gone.size} boards`} it fed were removed. Undo brings them back.`);
  };
  const size = (all: boolean) => {
    const failed: string[] = [];
    const circuits = shown.circuits.map((x) => {
      if (!all && x.id !== selected) return x;
      const fit = autoSize(shown, x, ctx);
      if (!fit) failed.push(x.name);
      return fit ? { ...x, ...fit } : x;
    });
    change({ ...board, circuits });
    setNote(failed.length ? `Nothing in the tables fits: ${failed.join(", ")}. Shorten the run, change the installation method, split the load, or check that the circuit has an RCD.` : all ? "Every circuit on this board now has the smallest breaker and cable that pass." : "Breaker and cable sized.");
  };
  const setRcd = (id: string, p: Partial<RcdDef>) => change({ ...board, rcds: board.rcds.map((r) => (r.id === id ? { ...r, ...p } : r)) }, `${id}-${Object.keys(p).join()}`);
  const setOrigin = (p: Partial<RcdDef>) => s.mainRcd && setSupply({ mainRcd: { ...s.mainRcd, ...p } });
  const setNamed = (p: Partial<Pick<NamedBoard, "name" | "earth" | "separate">>) => change({ ...board, ...p }, Object.keys(p).join());
  const addRcd = () => {
    let i = 1; while (board.rcds.some((r) => r.id === `RCD${i}`)) i++;
    change({ ...board, rcds: [...board.rcds, { id: `RCD${i}`, label: `RCD${i}`, ma: 30, type: "A", ratingA: 80, delayed: false }] });
  };
  // The circuits stay, without that RCD: the checks then say which of them still need one.
  const removeRcd = (id: string) => change({ ...board, rcds: board.rcds.filter((r) => r.id !== id), circuits: board.circuits.map((x) => (x.rcdId === id ? { ...x, rcdId: null } : x)) });

  const print = () => {
    const html = scheduleHtml(results, new Date().toLocaleDateString("en-GB"));
    const w = window.open("", "_blank");
    if (!w) { downloadText("board-schedule.html", html, "text/html"); setNote("The browser blocked the new window, so the sheet was downloaded instead. Open it and print."); return; }
    w.document.write(html); w.document.close(); w.focus(); w.print();
  };
  const openFile = async (f: File) => {
    let b: Project | null = null;
    try { if (f.size < 1_000_000) b = parseProject(JSON.parse(await f.text())); } catch { /* not JSON */ }
    if (b) open(b, `Opened ${f.name}.`); else setNote(`${f.name} is not a saved board design.`);
  };

  const all = results.flatMap((x) => [...x.res.checks, ...x.res.circuits.flatMap((y) => y.r.checks)]);
  const fails = all.filter((k) => k.level === "fail").length, warns = all.filter((k) => k.level === "warn").length;
  const levelOf = (id: string) => res.circuits.find((x) => x.c.id === id)!.r.level;
  const spare = Math.max(0, board.ways - res.modules);

  return <div className={styles.page} data-testid="board-designer">
    <p className="eq-note" role="note"><strong>Design aid, pending review by a registered electrician.</strong> Tables follow BS 7671 (IEC 60364 family). Confirm against the wiring rules in force where you work. A qualified person must check, install, test and certify the board.</p>

    <div className={styles.bar}>
      <span className={styles.state} role="status" data-testid="board-result">{fails ? `${fails} failed check${fails > 1 ? "s" : ""}` : "No failed checks"}{warns ? `, ${warns} to look at` : ""}</span>
      <button type="button" className="btn" onClick={undo} disabled={!past.length}>Undo</button>
      <button type="button" className="btn" onClick={() => open(mainBoard(defaultBoard()))}>Example: family home</button>
      <button type="button" className="btn" onClick={() => open(homeWithWorkshop())}>Example: home and garage sub-board</button>
      <button type="button" className="btn" onClick={() => open(mainBoard(workshopBoard()))}>Example: three-phase workshop</button>
      <button type="button" className="btn" onClick={() => file.current?.click()}>Open file</button>
      <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Open a saved board design" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void openFile(f); }} />
      <button type="button" className="btn" onClick={() => downloadText("board-design.json", JSON.stringify(project, null, 2), "application/json")}>Save file</button>
      <button type="button" className="btn" onClick={() => downloadText("board-schedule.csv", `﻿${scheduleCsv(results)}`, "text/csv")}>Export CSV</button>
      <button type="button" className="btn btn-primary" onClick={print}>Print schedule</button>
    </div>
    {note ? <p className="small" role="status" style={{ margin: 0 }}>{note}</p> : null}

    <nav className={styles.bar} aria-label="Boards">
      {results.map((x) => <button key={x.b.id} type="button" className={x.b.id === shown.id ? "chip active" : "chip"} aria-pressed={x.b.id === shown.id} onClick={() => goTo(x.b.id)}>{x.b.name || "Unnamed board"} <span className={styles.mark} data-level={x.res.level}>{MARK[x.res.level]}<span className="sr-only"> {RESULT_TEXT[x.res.level]}</span></span></button>)}
      <button type="button" className="btn" onClick={addSub} disabled={project.boards.length >= MAX_BOARDS || board.circuits.length >= MAX_CIRCUITS}>Add sub-board from {shown.name || "this board"}</button>
    </nav>

    <section className={styles.panel} aria-labelledby="bd-board">
      <div className={styles.head}><h2 id="bd-board">{shown.name || "Board"}: layout</h2><span className="small muted">{res.modules} of {board.ways} modules used. Click a breaker to edit its circuit.</span></div>
      <div className={styles.enclosure}><div className={styles.rail}>
        {rail.map((d) => {
          const style = { gridColumn: `span ${d.modules}` };
          if (!d.circuitId) return <div key={d.id} className={`${styles.device} ${d.type === "main" ? styles.main : styles.rcd}`} style={style}><span>{d.type === "main" ? "Main" : d.id === "MAIN" ? "Incoming" : d.title}</span><span><span className={styles.lever} />{d.rating}</span><span /></div>;
          const level = levelOf(d.circuitId);
          return <button key={d.id} type="button" className={styles.device} style={style} aria-pressed={d.circuitId === selected} aria-label={`Way ${d.way}: ${d.title}, ${d.rating}, ${RESULT_TEXT[level]}`} title={d.title} onClick={() => setSelected(d.circuitId!)}>
            <span>{d.way}</span><span><span className={styles.lever} />{d.rating}</span><span className={styles.mark} data-level={level}>{MARK[level]}</span></button>;
        })}
        {Array.from({ length: spare }, (_, i) => <div key={`spare-${i}`} className={`${styles.device} ${styles.spare}`} aria-hidden="true" />)}
      </div></div>
    </section>

    <div className={styles.work}>
      <div className={styles.col}>
        <section className={styles.panel} aria-labelledby="bd-circuits">
          <div className={styles.head}><h2 id="bd-circuits">Circuit schedule</h2><div className={styles.bar}>
            <button type="button" className="btn" onClick={() => size(true)} disabled={!board.circuits.length}>Size every circuit</button>
            <button type="button" className="btn btn-primary" onClick={add} disabled={board.circuits.length >= MAX_CIRCUITS}>Add circuit</button></div></div>
          {rows.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Circuit schedule table"><table className={styles.table}>
            <thead><tr><th>Way</th><th>Circuit</th>{three ? <th>Phase</th> : null}<th>Ib</th><th>Device</th><th>RCD</th><th>Cable</th><th>Iz</th><th>Volt drop</th><th>Zs</th><th>Result</th></tr></thead>
            <tbody>{rows.map(({ c: x, r, way }) => <tr key={x.id} data-selected={x.id === selected}>
              <td>{way}</td><td><button type="button" className={styles.link} onClick={() => setSelected(x.id)}>{x.name || "Unnamed circuit"}</button></td>{three ? <td>{x.phase === "3P" ? "All 3" : x.phase}</td> : null}
              <td>{r.ib.toFixed(1)} A</td><td>{x.device} {x.curve}{x.ratingA}</td><td>{rcdText(r)}</td><td>{cableText(x)} mm²</td><td>{r.iz === null ? "–" : `${r.iz.toFixed(1)} A`}</td><td>{r.vdTotalPct === null ? "–" : `${r.vdTotalPct.toFixed(1)} %`}</td><td>{r.zs === null ? "–" : `${r.zs.toFixed(2)} Ω`}</td>
              <td><span className={styles.mark} data-level={r.level}>{MARK[r.level]} {RESULT_TEXT[r.level]}</span></td></tr>)}</tbody>
          </table></div> : <p className="muted">No circuits yet. Add one to start.</p>}
        </section>

        <section className={styles.panel} aria-labelledby="bd-supply">
          <h2 id="bd-supply">Supply and earthing</h2>
          {up ? <p className="small" style={{ margin: 0 }} data-testid="fed-from">Fed from <button type="button" className={styles.link} onClick={() => { const from = feederOf(project, shown.id); if (from) { setBoardId(from.board.id); setSelected(from.c.id); } }}>{up.board}</button> through a {s.mainFuseA} A breaker. Worked out at the end of that cable: {s.earthing === "TT" ? "" : `Ze ${s.ze.toFixed(2)} Ω, `}fault level {s.pfcKa} kA, {up.vdropPct.toFixed(1)} % of the voltage drop already used, {three ? "three-phase" : "single-phase"}.</p> : null}
          <div className={`${styles.fields} ${styles.supply}`}>
            <label className="field"><span>Board name</span><input className="input" maxLength={80} value={board.name} onChange={(e) => setNamed({ name: e.target.value })} /></label>
            <Choice<Premises> label="Premises" value={s.premises} options={[["dwelling", "Home"], ["commercial", "Shop, office or workshop"]]} onChange={(premises) => setSupply({ premises })} />
            {up ? <>
              <Choice<NamedBoard["earth"]> label="Earthing of this board" value={board.earth} options={[["supply", "Through the sub-main"], ["rod", "Own earth rod (TT)"]]} onChange={(earth) => setNamed({ earth })} />
              {board.earth === "rod" ? <Num label="Earth electrode RA (Ω)" value={board.supply.ra} min={0} max={5000} step="any" onChange={(ra) => setSupply({ ra })} /> : null}
            </> : <>
            <Choice<1 | 3> label="Supply" value={s.phases} options={[[1, "Single-phase 230 V"], [3, "Three-phase 400 V"]]} onChange={(phases) => setSupply({ phases })} />
            <Choice<Earthing> label="Earthing system" value={s.earthing} options={[["TN-C-S", "TN-C-S (PME)"], ["TN-S", "TN-S (cable sheath)"], ["TT", "TT (earth rod)"]]} onChange={(earthing) => setSupply({ earthing })} />
            {s.earthing === "TT" ? <Num label="Earth electrode RA (Ω)" value={s.ra} min={0} max={5000} step="any" onChange={(ra) => setSupply({ ra })} /> : <Num label="External loop Ze (Ω)" value={s.ze} min={0} max={100} step={0.01} onChange={(ze) => setSupply({ ze })} />}
            <Num label="Fault level at board (kA)" value={s.pfcKa} min={0} max={100} step={0.1} onChange={(pfcKa) => setSupply({ pfcKa })} />
            <Num label="Supply fuse (A)" value={s.mainFuseA} min={6} max={200} onChange={(mainFuseA) => setSupply({ mainFuseA })} />
            </>}
            <Num label="Main switch (A)" value={s.mainSwitchA} min={6} max={200} onChange={(mainSwitchA) => setSupply({ mainSwitchA })} />
            <Num label="Board size (modules)" value={board.ways} min={4} max={72} onChange={(ways) => change({ ...board, ways: Math.round(ways) }, "ways")} />
          </div>
          {up ? <Tick label="In another building" value={board.separate} onChange={(separate) => setNamed({ separate })} /> : <p className="small muted" style={{ margin: 0 }}>Measure Ze, RA and the fault level on site, or ask the supply company. The starting figures are only examples.</p>}

          <div className={styles.head}><h3>RCDs</h3><button type="button" className="btn" onClick={addRcd} disabled={board.rcds.length >= 8}>Add RCD</button></div>
          <Tick label="Incoming RCD, protecting the whole board" value={s.mainRcd !== null} onChange={(on) => setSupply({ mainRcd: on ? { id: "MAIN", label: "Incoming RCD", ma: 100, type: "A", ratingA: Math.min(125, Math.max(80, s.mainFuseA)), delayed: true } : null })} />
          {s.mainRcd ? <div className={styles.rcdRow} role="group" aria-label="Incoming RCD">
            <Tick label="Time-delayed (type S)" value={s.mainRcd.delayed} onChange={(delayed) => setOrigin({ delayed })} />
            <Choice label="Trip (mA)" value={s.mainRcd.ma} options={RCD_MA} onChange={(ma) => setOrigin({ ma })} />
            <Choice label="Type" value={s.mainRcd.type} options={RCD_TYPES} onChange={(type) => setOrigin({ type })} />
            <Num label="Rating (A)" value={s.mainRcd.ratingA} min={16} max={125} onChange={(ratingA) => setOrigin({ ratingA })} />
          </div> : null}
          {board.rcds.map((r) => <div key={r.id} className={styles.rcdRow} role="group" aria-label={r.label}>
            <strong>{r.label}</strong>
            <Choice label="Trip (mA)" value={r.ma} options={RCD_MA} onChange={(ma) => setRcd(r.id, { ma })} />
            <Choice label="Type" value={r.type} options={RCD_TYPES} onChange={(type) => setRcd(r.id, { type })} />
            <Num label="Rating (A)" value={r.ratingA} min={16} max={125} onChange={(ratingA) => setRcd(r.id, { ratingA })} />
            <button type="button" className="btn" aria-label={`Remove ${r.label}`} onClick={() => removeRcd(r.id)}>Remove</button>
          </div>)}
        </section>

        <section className={styles.panel} aria-labelledby="bd-whole">
          <h2 id="bd-whole">Whole board: {shown.name}</h2>
          <dl className={styles.demand}>
            {Object.entries(res.demandParts).filter(([, a]) => a > 0).map(([name, a]) => <div key={name}><dt>{name}</dt><dd>{a.toFixed(1)} A</dd></div>)}
            <div><dt><strong>Maximum demand after diversity{three ? " (busiest phase)" : ""}</strong></dt><dd data-testid="max-demand"><strong>{res.maxDemandA.toFixed(1)} A</strong></dd></div>
          </dl>
          <Checks checks={res.checks} />
        </section>
      </div>

      <section className={styles.panel} aria-labelledby="bd-edit" data-testid="circuit-editor">
        {c && current ? <>
          <div className={styles.head}><h2 id="bd-edit">Way {rows.find((x) => x.c.id === c.id)?.way}</h2><div className={styles.bar}>
            <button type="button" className="btn" onClick={() => append({ ...c, id: freeId(board), name: `${c.name.slice(0, 73)} (copy)` })} disabled={c.feeds !== null || board.circuits.length >= MAX_CIRCUITS}>Copy</button>
            <button type="button" className="btn" onClick={remove}>Remove</button></div></div>
          <label className="field"><span>Circuit name</span><input className="input" maxLength={80} value={c.name} onChange={(e) => edit({ name: e.target.value })} /></label>
          {c.feeds ? <p className="small" style={{ margin: 0 }}>Load: <strong>{current.r.ib.toFixed(1)} A</strong>{c.phase === "3P" ? " on the busiest phase" : ""}, added up from the sub-board after diversity. <button type="button" className={styles.link} onClick={() => goTo(c.feeds!)}>Open {ctx.feeds?.get(c.id)?.name || "the sub-board"}</button></p> : null}
          <div className={styles.fields} key={`${shown.id}-${c.id}-load`}>
            {c.feeds ? null : <Choice<Kind> label="Load type" value={c.kind} options={(Object.entries(KIND_LABEL) as [Kind, string][]).filter(([k]) => k !== "submain")} onChange={(kind) => edit({ kind })} />}
            <Choice<Phase> label="Phase" value={c.phase} options={three ? [["L1", "L1"], ["L2", "L2"], ["L3", "L3"], ["3P", "Three-phase"]] : c.phase === "3P" ? [["L1", "Single-phase"], ["3P", "Three-phase"]] : [[c.phase, "Single-phase"]]} onChange={(phase) => edit({ phase })} />
            {c.feeds ? null : <><Num label={c.kind === "motor" ? "Electrical input (kW)" : "Load (kW)"} value={c.powerKw} min={0} max={100} step={0.1} onChange={(powerKw) => edit({ powerKw })} />
            <Num label="Power factor" value={c.pf} min={0.1} max={1} step={0.01} onChange={(pf) => edit({ pf })} /></>}
          </div>
          <h3>Protection</h3>
          <div className={styles.fields}>
            <Choice<CircuitDesign["device"]> label="Device" value={c.device} options={[["MCB", "MCB"], ["RCBO", "RCBO (own RCD)"]]} onChange={(device) => edit({ device })} />
            <Choice<Curve> label="Curve" value={c.curve} options={[["B", "B (general)"], ["C", "C (motors)"], ["D", "D (high inrush)"]]} onChange={(curve) => edit({ curve })} />
            <Choice<number> label="Rating In (A)" value={c.ratingA} options={ratingsFor(c.device).map((r) => [r, String(r)] as const)} onChange={(ratingA) => edit({ ratingA })} />
            <Choice<6 | 10> label="Breaking capacity" value={c.icnKa} options={[[6, "6 kA"], [10, "10 kA"]]} onChange={(icnKa) => edit({ icnKa })} />
            {c.device === "MCB" ? <Choice label="Behind RCD" value={c.rcdId ?? ""} options={[["", s.mainRcd ? "Incoming RCD only" : up?.rcd ? `RCD at ${up.board} only` : "None"], ...board.rcds.map((r) => [r.id, r.label] as const)]} onChange={(v) => edit({ rcdId: v || null })} /> : <>
              <Choice<30 | 100> label="RCBO trip (mA)" value={c.rcboMa} options={[[30, "30"], [100, "100"]]} onChange={(rcboMa) => edit({ rcboMa })} />
              <Choice label="RCBO type" value={c.rcboType} options={RCD_TYPES} onChange={(rcboType) => edit({ rcboType })} />
            </>}
          </div>
          <h3>Cable</h3>
          <div className={styles.fields} key={`${shown.id}-${c.id}-cable`}>
            <Choice<CircuitDesign["cable"]> label="Cable type" value={c.cable} className={styles.wide} options={[...(c.phase === "3P" ? [] : [["TE", "Twin and earth"] as const]), ["SC", "Single cores in conduit or trunking"], ["SWA", "Steel wire armoured (SWA)"]]} onChange={(cable) => edit({ cable })} />
            <Choice<Method> label="Installation method" value={c.method} className={styles.wide} options={methodsFor(c.cable).map((m) => [m, METHOD_LABEL[m]] as const)} onChange={(method) => edit({ method })} />
            <Choice<number> label="Line conductor (mm²)" value={c.csa} options={sizesFor(c.cable).map((m) => [m, String(m)] as const)} onChange={(csa) => edit({ csa })} />
            {c.cable === "SC" ? <Choice<number> label="Earth conductor (mm²)" value={c.cpc} options={sizesFor("SC").map((m) => [m, String(m)] as const)} onChange={(cpc) => edit({ cpc })} /> : null}
            {c.cable === "SWA" ? <Choice<CircuitDesign["earthBy"]> label="Earth conductor" value={c.earthBy} options={[["armour", "The steel armour"], ["core", "A core in the cable"]]} onChange={(earthBy) => edit({ earthBy })} /> : null}
            <Num label="Length (m)" value={c.lengthM} min={0} max={1000} step="any" onChange={(lengthM) => edit({ lengthM })} />
            <Num label={isBuried(c.method) ? "Hottest ground (°C)" : "Hottest surroundings (°C)"} value={c.ambientC} min={-10} max={70} onChange={(ambientC) => edit({ ambientC })} />
            <Num label="Circuits run together" value={c.grouped} min={1} max={20} onChange={(v) => edit({ grouped: Math.round(v) })} />
            {isBuried(c.method) ? <Choice<number> label="Soil (K·m/W)" value={c.soil} className={styles.wide} options={SOILS} onChange={(soil) => edit({ soil })} /> : null}
          </div>
          {c.cable === "SWA" ? <p className="small muted" style={{ margin: 0 }}>Order: {swaCores(c)}-core {c.csa} mm² SWA. Sized at 70 °C, because ordinary switchgear terminals are rated for 70 °C. The armour must be glanded and earthed at the supply end.</p> : null}
          {c.cable === "SWA" ? null : <Tick label="Hidden in a wall, less than 50 mm deep" value={c.inWall} onChange={(inWall) => edit({ inWall })} />}
          {c.feeds ? null : <Tick label="Supplies a bathroom" value={c.bathroom} onChange={(bathroom) => edit({ bathroom })} />}
          <button type="button" className="btn btn-primary" onClick={() => size(false)}>Size breaker and cable for me</button>
          <h3>Checks</h3>
          <Checks checks={current.r.checks} />
        </> : <><h2 id="bd-edit">Circuit</h2><p className="muted">Pick a circuit on the board or in the schedule to edit it.</p></>}
      </section>
    </div>
  </div>;
}
