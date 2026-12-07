"use client";

import { useEffect, useState } from "react";
import { COUNTERS, MEMORY, OUTPUTS, READABLE, SCAN_MS, SCENARIOS, TIMERS, checkProgram, commissioningTest, createRig, programListing, readTag, rungPower, stepRig, type Contact, type ContactKind, type HmiWidget, type OutputKind, type PlcState, type Program, type RigState, type Rung, type TestResult } from "@/lib/equipment/plc";
import { TrainingPanel, downloadText } from "@/components/tools/training-panel";

type St = {
  scenarioId: string;
  programs: Record<string, Program>;
  running: boolean;
  rig: RigState<unknown>;
  panel: Record<string, boolean>;
  hmiBits: Record<string, boolean>;
  hmi: Record<string, HmiWidget[]>;
  results: TestResult[] | null;
  done: ReadonlySet<string>;
  nextId: number;
};

const scenarioOf = (id: string) => SCENARIOS.find((s) => s.id === id)!;
const isExample = (st: St) => JSON.stringify(st.programs[st.scenarioId]) === JSON.stringify(scenarioOf(st.scenarioId).example);
const addDone = (st: St, ...ids: string[]): St => (ids.every((i) => st.done.has(i)) ? st : { ...st, done: new Set([...st.done, ...ids]) });

function initial(): St {
  const s = SCENARIOS[0];
  return { scenarioId: s.id, programs: Object.fromEntries(SCENARIOS.map((x) => [x.id, []])), running: false, rig: createRig(s), panel: {}, hmiBits: {}, hmi: Object.fromEntries(SCENARIOS.map((x) => [x.id, x.hmi])), results: null, done: new Set(), nextId: 1 };
}

function tick(st: St): St {
  const scenario = scenarioOf(st.scenarioId);
  return { ...st, rig: stepRig(scenario, st.programs[st.scenarioId], st.rig, st.panel, st.hmiBits, st.running) };
}

// ─────────────────────────── Ladder drawing ───────────────────────────

const W = 640, CW = 92;
function LadderRung({ rung, plc, index }: { rung: Rung; plc: PlcState; index: number }) {
  const { closed, power } = rungPower(plc, rung);
  const rows = Math.max(1, rung.branches.length);
  const longest = Math.max(1, ...rung.branches.map((b) => b.length));
  const joinX = 30 + longest * CW;
  const h = 26 + rows * 44;
  const on = "#18a957", off = "#5f6b77";
  const outLabel = rung.output.kind === "COIL" ? "( )" : rung.output.kind === "SET" ? "(S)" : rung.output.kind === "RESET" ? "(R)" : rung.output.kind === "RES" ? "(RES)" : `[${rung.output.kind}]`;
  const t = rung.output.kind === "TON" || rung.output.kind === "TOF" ? plc.timers[rung.output.tag] : null;
  const c = rung.output.kind === "CTU" ? plc.counters[rung.output.tag] : null;
  return <svg viewBox={`0 0 ${W} ${h}`} className="eq-svg" style={{ background: "#fff" }} role="img" aria-label={`Rung ${index}: ${rung.branches.map((b) => b.map((x) => `${x.kind} ${x.tag}`).join(" and ")).join(" or ") || "always"} drives ${rung.output.kind} ${rung.output.tag}. Rung is ${power ? "true" : "false"}.`}>
    <line x1={8} y1={0} x2={8} y2={h} stroke={on} strokeWidth={4} />
    <line x1={W - 8} y1={0} x2={W - 8} y2={h} stroke="#5f6b77" strokeWidth={4} />
    <text x={14} y={14} fontSize={11} fill="#5f6b77">{String(index).padStart(3, "0")}</text>
    {(rung.branches.length ? rung.branches : [[]]).map((branch, b) => {
      const y = 30 + b * 44;
      let live = true;
      return <g key={b}>
        {b > 0 ? <><line x1={20} y1={30} x2={20} y2={y} stroke={off} strokeWidth={2} /><line x1={joinX} y1={30} x2={joinX} y2={y} stroke={off} strokeWidth={2} /></> : null}
        <line x1={8} y1={y} x2={30} y2={y} stroke={on} strokeWidth={2} />
        {branch.map((ct, i) => {
          const x = 30 + i * CW;
          const isClosed = closed[b]?.[i] ?? false;
          const before = live;
          live = live && isClosed;
          return <g key={i}>
            <line x1={x} y1={y} x2={x + 30} y2={y} stroke={before ? on : off} strokeWidth={2} />
            <line x1={x + 30} y1={y - 10} x2={x + 30} y2={y + 10} stroke={isClosed ? on : "#1f2933"} strokeWidth={3} />
            <line x1={x + 46} y1={y - 10} x2={x + 46} y2={y + 10} stroke={isClosed ? on : "#1f2933"} strokeWidth={3} />
            {ct.kind === "NC" ? <line x1={x + 28} y1={y + 10} x2={x + 48} y2={y - 10} stroke="#1f2933" strokeWidth={2} /> : null}
            {ct.kind === "RISE" ? <text x={x + 38} y={y + 4} fontSize={11} textAnchor="middle" fill="#1f2933">P</text> : null}
            <line x1={x + 46} y1={y} x2={x + CW} y2={y} stroke={live ? on : off} strokeWidth={2} />
            <text x={x + 38} y={y - 14} fontSize={11} textAnchor="middle" fill="#1f2933">{ct.tag}</text>
          </g>;
        })}
        <line x1={30 + branch.length * CW} y1={y} x2={joinX} y2={y} stroke={live && branch.length ? on : branch.length === 0 && rung.branches.length === 0 ? on : off} strokeWidth={2} />
      </g>;
    })}
    <line x1={joinX} y1={30} x2={W - 90} y2={30} stroke={power ? on : off} strokeWidth={2} />
    <text x={W - 64} y={35} fontSize={16} textAnchor="middle" fill={power ? on : "#1f2933"} fontWeight={700}>{outLabel}</text>
    <line x1={W - 36} y1={30} x2={W - 8} y2={30} stroke={off} strokeWidth={2} />
    <text x={W - 64} y={16} fontSize={11} textAnchor="middle" fill="#1f2933">{rung.output.tag}{rung.output.preset ? ` ${rung.output.kind === "CTU" ? "PRE" : "ms"} ${rung.output.preset}` : ""}</text>
    {t ? <text x={W - 64} y={54} fontSize={10} textAnchor="middle" fill="#5f6b77">ACC {t.acc} {t.dn ? "DN" : ""}</text> : null}
    {c ? <text x={W - 64} y={54} fontSize={10} textAnchor="middle" fill="#5f6b77">ACC {c.acc} {c.dn ? "DN" : ""}</text> : null}
  </svg>;
}

const OUTPUT_TAGS: Record<OutputKind, string[]> = { COIL: [...OUTPUTS, ...MEMORY], SET: [...OUTPUTS, ...MEMORY], RESET: [...OUTPUTS, ...MEMORY], TON: TIMERS, TOF: TIMERS, CTU: COUNTERS, RES: [...TIMERS, ...COUNTERS] };

function RungEditor({ rung, onChange, onDelete, onMove }: { rung: Rung; onChange: (r: Rung) => void; onDelete: () => void; onMove: (d: -1 | 1) => void }) {
  const setContact = (b: number, i: number, c: Contact | null) => {
    const branches = rung.branches.map((br, bi) => (bi !== b ? br : c ? br.map((x, xi) => (xi === i ? c : x)) : br.filter((_, xi) => xi !== i))).filter((br) => br.length);
    onChange({ ...rung, branches });
  };
  return <div className="stack" style={{ gap: 6 }}>
    {rung.branches.map((branch, b) => <div key={b} className="eq-ladder-edit">
      <span className="small muted">{b === 0 ? "Branch 1" : `OR branch ${b + 1}`}:</span>
      {branch.map((c, i) => <span key={i} className="eq-ladder-edit">
        <select aria-label="Contact type" value={c.kind} onChange={(e) => setContact(b, i, { ...c, kind: e.target.value as ContactKind })}><option value="NO">-| |- NO (XIC)</option><option value="NC">-|/|- NC (XIO)</option><option value="RISE">-|P|- rising edge</option></select>
        <select aria-label="Address" value={c.tag} onChange={(e) => setContact(b, i, { ...c, tag: e.target.value })}>{READABLE.map((t) => <option key={t}>{t}</option>)}</select>
        <button type="button" className="btn" aria-label="Remove contact" onClick={() => setContact(b, i, null)}>✕</button>
        {i < branch.length - 1 ? <span aria-hidden="true">AND</span> : null}
      </span>)}
      <button type="button" className="btn" onClick={() => onChange({ ...rung, branches: rung.branches.map((br, bi) => (bi === b ? [...br, { kind: "NO", tag: "I0.0" }] : br)) })}>+ contact</button>
    </div>)}
    <div className="eq-ladder-edit">
      <button type="button" className="btn" onClick={() => onChange({ ...rung, branches: [...rung.branches, [{ kind: "NO", tag: "I0.0" }]] })}>+ {rung.branches.length ? "parallel (OR) branch" : "contact"}</button>
      <span className="small muted">Output:</span>
      <select aria-label="Output instruction" value={rung.output.kind} onChange={(e) => { const kind = e.target.value as OutputKind; onChange({ ...rung, output: { kind, tag: OUTPUT_TAGS[kind][0], preset: kind === "TON" || kind === "TOF" ? 1000 : kind === "CTU" ? 5 : undefined } }); }}>
        <option value="COIL">( ) Coil</option><option value="SET">(S) Set / latch</option><option value="RESET">(R) Reset / unlatch</option><option value="TON">TON on-delay timer</option><option value="TOF">TOF off-delay timer</option><option value="CTU">CTU up-counter</option><option value="RES">RES reset timer/counter</option>
      </select>
      <select aria-label="Output address" value={rung.output.tag} onChange={(e) => onChange({ ...rung, output: { ...rung.output, tag: e.target.value } })}>{OUTPUT_TAGS[rung.output.kind].map((t) => <option key={t}>{t}</option>)}</select>
      {rung.output.kind === "TON" || rung.output.kind === "TOF" || rung.output.kind === "CTU" ? <label>Preset{rung.output.kind === "CTU" ? "" : " (ms)"} <input type="number" min={1} value={rung.output.preset ?? 0} onChange={(e) => onChange({ ...rung, output: { ...rung.output, preset: Math.max(0, Math.round(Number(e.target.value))) } })} /></label> : null}
      <input aria-label="Rung comment" placeholder="comment" style={{ width: 180 }} value={rung.comment ?? ""} onChange={(e) => onChange({ ...rung, comment: e.target.value })} />
      <button type="button" className="btn" aria-label="Move rung up" onClick={() => onMove(-1)}>↑</button>
      <button type="button" className="btn" aria-label="Move rung down" onClick={() => onMove(1)}>↓</button>
      <button type="button" className="btn" onClick={onDelete}>Delete rung</button>
    </div>
  </div>;
}

// ─────────────────────────── Plant views ───────────────────────────

function PlantView({ view, time }: { view: Record<string, unknown>; time: number }) {
  if (view.kind === "motor") {
    const speed = view.speed as number;
    const angle = ((time / 1000) * speed * 300) % 360;
    return <div className="inline" style={{ gap: 20 }}>
      <svg viewBox="0 0 120 120" width={120} role="img" aria-label={`Motor ${view.running ? "running" : "stopped"}, ${Math.round(speed * 100)} % speed`}>
        <circle cx={60} cy={60} r={50} fill="#2b3743" stroke="#9aa5b1" strokeWidth={3} />
        <g transform={`rotate(${angle.toFixed(1)} 60 60)`}>
          {[0, 120, 240].map((a) => <rect key={a} x={56} y={16} width={8} height={44} rx={4} fill={speed > 0.05 ? "#7dff9b" : "#9aa5b1"} transform={`rotate(${a} 60 60)`} />)}
        </g>
      </svg>
      <div className="small">
        <div>Motor speed: <strong>{Math.round(speed * 1450)} rpm</strong></div>
        <div>Motor heating: <strong>{Math.round(Math.min(1, view.heat as number) * 100)} %</strong> of trip</div>
        <div>Overload relay: <strong style={{ color: view.olTripped ? "#ff8a80" : "#7dff9b" }}>{view.olTripped ? "TRIPPED" : "healthy"}</strong></div>
        {view.stopWireBroken ? <div style={{ color: "#ffb347" }}>STOP circuit wire is cut</div> : null}
      </div>
    </div>;
  }
  if (view.kind === "traffic") {
    return <svg viewBox="0 0 70 190" width={70} role="img" aria-label={`Traffic light: ${view.red ? "red " : ""}${view.amber ? "amber " : ""}${view.green ? "green" : ""}`}>
      <rect x={5} y={5} width={60} height={180} rx={10} fill="#111" />
      {[["red", "#ff3b30", 35], ["amber", "#ffb340", 95], ["green", "#34c759", 155]].map(([k, colour, y]) => <circle key={k as string} cx={35} cy={y as number} r={22} fill={view[k as string] ? (colour as string) : "#333"} />)}
    </svg>;
  }
  if (view.kind === "conveyor") {
    const boxes = view.boxes as number[];
    return <svg viewBox="0 0 600 110" className="eq-svg" role="img" aria-label={`Conveyor ${view.running ? "running" : "stopped"} with ${boxes.length} boxes; ${view.delivered} delivered`}>
      <rect x={10} y={70} width={580} height={16} rx={8} fill={view.running ? "#3b4754" : "#2b3743"} stroke="#9aa5b1" />
      {boxes.map((p, i) => <rect key={i} x={10 + p * 580 - 58} y={30} width={58} height={40} fill="#c8963e" stroke="#7a5420" />)}
      <line x1={10 + (view.sensorAt as number) * 580} y1={10} x2={10 + (view.sensorAt as number) * 580} y2={95} stroke="#ff3b30" strokeDasharray="4 3" strokeWidth={2} />
      <text x={14 + (view.sensorAt as number) * 580} y={20} fill="#ff8a80" fontSize={12}>photo-eye I0.2</text>
      <text x={12} y={104} fill="#c4cfda" fontSize={12}>Delivered: {view.delivered as number}{view.done ? " · BATCH DONE" : ""}</text>
    </svg>;
  }
  if (view.kind === "tank") {
    const level = view.level as number, low = view.low as number, high = view.high as number;
    return <div className="inline" style={{ gap: 20 }}>
      <svg viewBox="0 0 120 170" width={120} role="img" aria-label={`Tank ${Math.round(level * 100)} % full, pump ${view.pump ? "on" : "off"}`}>
        <rect x={20} y={10} width={80} height={150} fill="#0f1720" stroke="#9aa5b1" strokeWidth={3} />
        <rect x={22} y={10 + 150 * (1 - Math.min(1, level))} width={76} height={150 * Math.min(1, level)} fill="#3b8bff" />
        {[["HIGH", high], ["LOW", low]].map(([l, v]) => <g key={l as string}><line x1={14} x2={106} y1={10 + 150 * (1 - (v as number))} y2={10 + 150 * (1 - (v as number))} stroke="#ffb340" strokeDasharray="4 3" /><text x={108} y={14 + 150 * (1 - (v as number))} fill="#ffb340" fontSize={10}>{l as string}</text></g>)}
      </svg>
      <div className="small"><div>Level: <strong>{Math.round(level * 100)} %</strong></div><div>Pump: <strong style={{ color: view.pump ? "#7dff9b" : undefined }}>{view.pump ? "RUNNING" : "off"}</strong></div>{view.overflowed ? <div style={{ color: "#ff8a80" }}>The tank OVERFLOWED</div> : null}</div>
    </div>;
  }
  return null;
}

// ─────────────────────────────── Trainer ───────────────────────────────

export function PlcTrainer() {
  const [st, setSt] = useState<St>(initial);
  const [newWidget, setNewWidget] = useState<HmiWidget>({ id: "", kind: "button", label: "HMI START", tag: "M0.0" });
  const scenario = scenarioOf(st.scenarioId);
  const program = st.programs[st.scenarioId];
  const plc = st.rig.plc;
  const issues = checkProgram(program);
  const view = scenario.view(st.rig.plant, st.rig.outputs);
  const wiredInputs = scenario.wiring.filter((w) => w.tag.startsWith("I"));
  const wiredOutputs = scenario.wiring.filter((w) => w.tag.startsWith("Q"));

  useEffect(() => {
    const id = setInterval(() => setSt(tick), SCAN_MS);
    return () => clearInterval(id);
  }, []);

  const setProgram = (p: Program) => setSt((s) => ({ ...s, programs: { ...s.programs, [s.scenarioId]: p }, results: null }));
  const press = (id: string, value: boolean) => setSt((s) => addDone({ ...s, panel: { ...s.panel, [id]: value } }, ...(value ? ["io"] : [])));
  const hmiWrite = (tag: string, value: boolean) => setSt((s) => {
    const next = { ...s, hmiBits: { ...s.hmiBits, [tag]: value } };
    const used = s.programs[s.scenarioId].some((r) => r.branches.some((b) => b.some((c) => c.tag === tag)));
    return value && s.running && used ? addDone(next, "hmi") : next;
  });
  const runTest = () => setSt((s) => {
    const results = commissioningTest(s.scenarioId, s.programs[s.scenarioId]);
    const pass = results.length > 0 && results.every((r) => r.pass);
    const ids = pass ? [`pass-${s.scenarioId}`, ...(isExample(s) ? [] : ["own"])] : [];
    return addDone({ ...s, results }, ...ids);
  });
  const momentary = (id: string) => ({
    onPointerDown: () => press(id, true), onPointerUp: () => press(id, false), onPointerLeave: () => { if (st.panel[id]) press(id, false); },
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); press(id, true); } },
    onKeyUp: (e: React.KeyboardEvent) => { if (e.key === " " || e.key === "Enter") press(id, false); },
  });

  const steps = [
    { id: "io", title: "Read the wiring and test the inputs", task: "Read the I/O wiring table. Press panel buttons and watch the input LEDs, even in STOP mode.", realLife: "Commissioning always starts with an I/O check: prove every field device reaches the right input before running any logic.", done: st.done.has("io") },
    { id: "pass-motor", title: "Commission the motor station", task: "Motor scenario: build the seal-in circuit (or load the example to study it), switch to RUN and press 'Run commissioning test' until every check passes.", realLife: "The start/stop seal-in with an NC stop button is the most common circuit in industry, and it is designed to fail safe.", done: st.done.has("pass-motor") },
    { id: "own", title: "Pass a test with your own program", task: "Write a program yourself (not the unchanged example) that passes any scenario's commissioning test.", realLife: "Real programs are written to a specification and proven with a test procedure (FAT/SAT) before handover.", done: st.done.has("own") },
    { id: "pass-traffic", title: "Sequence with timers", task: "Traffic scenario: use TON timers to make GREEN 5 s → AMBER 2 s → RED 5 s. Pass the test.", realLife: "Timers sequence everything from traffic lights to wash cycles and conveyor start-up warnings.", done: st.done.has("pass-traffic") },
    { id: "pass-conveyor", title: "Count with a counter", task: "Conveyor scenario: count boxes with CTU, stop at 5, reset with RES. Pass the test.", realLife: "Counters batch products, count cycles for maintenance and track parts in machines.", done: st.done.has("pass-conveyor") },
    { id: "pass-tank", title: "Control a process with hysteresis", task: "Tank scenario: use SET/RESET (latch) so the pump starts at LOW and stops at HIGH. Pass the test.", realLife: "Level, pressure and temperature control all need a dead-band, or the pump or heater chatters on and off and wears out.", done: st.done.has("pass-tank") },
    { id: "hmi", title: "Control the program from the HMI", task: "Add an HMI button or switch bound to a memory bit (e.g. M0.0), use that bit in your program, then operate it in RUN.", realLife: "HMIs never write to physical inputs; they write memory bits the program reads, often in parallel with hard-wired buttons.", done: st.done.has("hmi") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="card stack">
        <div className="calc-head"><h2>Training rig</h2><div className="project-area-chips" role="group" aria-label="Scenario">{SCENARIOS.map((s) => <button key={s.id} type="button" className={st.scenarioId === s.id ? "chip active" : "chip"} aria-pressed={st.scenarioId === s.id} onClick={() => setSt((x) => ({ ...x, scenarioId: s.id, rig: createRig(s), panel: {}, hmiBits: {}, running: false, results: null }))}>{s.name}</button>)}</div></div>
        <p><strong>Goal:</strong> {scenario.goal}</p>
        <div className="table-wrap"><table className="logic-table" style={{ minWidth: 0 }}><caption>I/O wiring (the electrical drawing)</caption><thead><tr><th>Address</th><th>Field device</th><th>Notes</th></tr></thead><tbody>{scenario.wiring.map((w) => <tr key={w.tag}><td><code>{w.tag}</code></td><td>{w.device}</td><td className="small">{w.note}</td></tr>)}</tbody></table></div>
      </section>

      <section className="eq-instrument" aria-label="PLC and plant">
        <div className="calc-head"><h2>PLC · scan {SCAN_MS} ms · {plc.scans} scans</h2>
          <div className="inline">
            <button type="button" className={st.running ? "eq-key on" : "eq-key"} aria-pressed={st.running} onClick={() => setSt((s) => ({ ...s, running: true }))}>RUN</button>
            <button type="button" className={!st.running ? "eq-key danger" : "eq-key"} aria-pressed={!st.running} onClick={() => setSt((s) => ({ ...s, running: false }))}>STOP</button>
            <button type="button" className="eq-key" onClick={() => setSt((s) => ({ ...s, rig: createRig(scenarioOf(s.scenarioId)), panel: {}, hmiBits: {} }))}>Reset plant</button>
          </div></div>
        <div className="eq-row">
          <div><h3 className="small">Inputs</h3><ul className="eq-issues">{wiredInputs.map((w) => <li key={w.tag} className={readTag(plc, w.tag) ? "pass" : undefined} style={{ color: "var(--ide-fg-2, #1f2933)" }}><code>{w.tag}</code> {readTag(plc, w.tag) ? "■ ON" : "□ off"} · {w.device}</li>)}</ul></div>
          <div><h3 className="small">Outputs</h3><ul className="eq-issues">{wiredOutputs.map((w) => <li key={w.tag} className={st.rig.outputs[w.tag] ? "pass" : undefined} style={{ color: "var(--ide-fg-2, #1f2933)" }}><code>{w.tag}</code> {st.rig.outputs[w.tag] ? "■ ON" : "□ off"} · {w.device}</li>)}</ul></div>
        </div>
        <div><h3 className="small">Operator panel</h3><div className="eq-controls">{scenario.controls.map((c) => c.kind === "momentary"
          ? <button key={c.id} type="button" className={c.id === "stop" ? "eq-key danger" : "eq-key"} aria-pressed={!!st.panel[c.id]} title={c.help} {...momentary(c.id)}>{c.label}</button>
          : <button key={c.id} type="button" className="eq-key" aria-pressed={!!st.panel[c.id]} title={c.help} onClick={() => press(c.id, !st.panel[c.id])}>{c.label}: {st.panel[c.id] ? "ON" : "OFF"}</button>)}</div>
          <p className="small">Hold momentary buttons (mouse, touch, or Space/Enter) like real push-buttons.</p></div>
        <PlantView view={view} time={st.rig.time} />
      </section>

      <section className="card stack" aria-labelledby="hmi-title">
        <div className="calc-head"><h2 id="hmi-title">HMI panel</h2><span className="badge">Touch screen</span></div>
        <div className="eq-hmi">{st.hmi[st.scenarioId].map((w) => {
          if (w.kind === "lamp") return <div key={w.id} className="eq-hmi-widget"><span className={`eq-hmi-lamp ${readTag(plc, w.tag) ? `on ${w.colour ?? "green"}` : ""}`} />{w.label} <code className="small">{w.tag}</code></div>;
          if (w.kind === "value") { const v = plc.timers[w.tag]?.acc ?? plc.counters[w.tag]?.acc ?? 0; return <div key={w.id} className="eq-hmi-widget"><span className="small">{w.label}</span><strong style={{ fontSize: 22 }}>{v}</strong></div>; }
          if (w.kind === "alarm") return readTag(plc, w.tag) ? <div key={w.id} className="eq-hmi-alarm" role="alert">⚠ {w.label}</div> : null;
          if (w.kind === "switch") return <button key={w.id} type="button" className="eq-hmi-widget" aria-pressed={!!st.hmiBits[w.tag]} onClick={() => hmiWrite(w.tag, !st.hmiBits[w.tag])}>{w.label}: <strong>{st.hmiBits[w.tag] ? "ON" : "OFF"}</strong> <code className="small">{w.tag}</code></button>;
          return <button key={w.id} type="button" className="eq-hmi-widget" onPointerDown={() => hmiWrite(w.tag, true)} onPointerUp={() => hmiWrite(w.tag, false)} onPointerLeave={() => { if (st.hmiBits[w.tag]) hmiWrite(w.tag, false); }} onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); hmiWrite(w.tag, true); } }} onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") hmiWrite(w.tag, false); }}>{w.label} <code className="small">{w.tag}</code></button>;
        })}</div>
        <div className="eq-ladder-edit">
          <strong className="small">Add widget:</strong>
          <select aria-label="Widget type" value={newWidget.kind} onChange={(e) => setNewWidget({ ...newWidget, kind: e.target.value as HmiWidget["kind"] })}><option value="button">Momentary button</option><option value="switch">Toggle switch</option><option value="lamp">Indicator lamp</option><option value="value">Numeric display</option><option value="alarm">Alarm banner</option></select>
          <input aria-label="Widget label" value={newWidget.label} onChange={(e) => setNewWidget({ ...newWidget, label: e.target.value })} />
          <select aria-label="Bound tag" value={newWidget.tag} onChange={(e) => setNewWidget({ ...newWidget, tag: e.target.value })}>{(newWidget.kind === "button" || newWidget.kind === "switch" ? MEMORY : newWidget.kind === "value" ? [...TIMERS, ...COUNTERS] : [...OUTPUTS, ...MEMORY, ...READABLE.filter((t) => t.includes("."))]).filter((t, i, a) => a.indexOf(t) === i).map((t) => <option key={t}>{t}</option>)}</select>
          <button type="button" className="btn" onClick={() => setSt((s) => ({ ...s, nextId: s.nextId + 1, hmi: { ...s.hmi, [s.scenarioId]: [...s.hmi[s.scenarioId], { ...newWidget, id: `w${s.nextId}`, colour: "green" }] } }))}>Add</button>
        </div>
        <p className="small muted">HMI buttons and switches write memory bits (M0.x). Your program must read those bits, typically in parallel with the hard-wired buttons.</p>
      </section>

      <section className="card stack" aria-labelledby="ladder-title">
        <div className="calc-head"><h2 id="ladder-title">Ladder program</h2>
          <div className="inline">
            <button type="button" className="btn" onClick={() => setSt((s) => addDone({ ...s, programs: { ...s.programs, [s.scenarioId]: scenarioOf(s.scenarioId).example }, results: null }, "example"))}>Load worked example</button>
            <button type="button" className="btn" onClick={() => setProgram([])}>Clear</button>
            <button type="button" className="btn" disabled={!program.length} onClick={() => downloadText(`${scenario.id}-ladder.txt`, programListing(program))}>Export listing</button>
          </div></div>
        {!program.length ? <p className="notice small">Empty program. Add a rung, or load the worked example to study it. Live power flow shows green while RUN is on.</p> : null}
        {program.map((rung, i) => <div key={rung.id} className="eq-ladder-rung">
          {rung.comment ? <p className="small muted" style={{ margin: 0 }}>{`// ${rung.comment}`}</p> : null}
          <LadderRung rung={rung} plc={plc} index={i} />
          <RungEditor rung={rung} onChange={(r) => setProgram(program.map((x) => (x.id === rung.id ? r : x)))} onDelete={() => setProgram(program.filter((x) => x.id !== rung.id))}
            onMove={(d) => { const j = i + d; if (j < 0 || j >= program.length) return; const p = [...program]; [p[i], p[j]] = [p[j], p[i]]; setProgram(p); }} />
        </div>)}
        <div className="inline">
          <button type="button" className="btn btn-primary" onClick={() => setSt((s) => ({ ...s, nextId: s.nextId + 1, programs: { ...s.programs, [s.scenarioId]: [...s.programs[s.scenarioId], { id: `r${s.nextId}`, branches: [[{ kind: "NO", tag: "I0.0" }]], output: { kind: "COIL", tag: "Q0.0" } }] }, results: null }))}>+ Add rung</button>
        </div>
        {issues.length ? <ul className="eq-issues">{issues.map((x, k) => <li key={k} className={x.severity}>{x.message}</li>)}</ul> : null}
      </section>

      <section className="card stack" aria-labelledby="test-title">
        <div className="calc-head"><h2 id="test-title">Commissioning test</h2><button type="button" className="btn btn-primary" onClick={runTest}>Run commissioning test</button></div>
        <p className="small muted">Runs your program against a scripted sequence of operator actions and plant events in simulated time, like a factory acceptance test.</p>
        {st.results ? <ul className="eq-issues" aria-live="polite">{st.results.map((r) => <li key={r.label} className={r.pass ? "pass" : "error"}><strong>{r.pass ? "PASS" : "FAIL"}:</strong> {r.label}. <span className="small">{r.detail}</span></li>)}</ul> : null}
      </section>
    </div>
    <TrainingPanel title="Program a PLC" intro="PLCs run factories, water plants and building services. Wire, program, test and hand over like a controls technician." steps={steps}
      safety={["Real panels carry 230/400 V: isolate and lock off (LOTO) before touching wiring.", "Emergency stops must be hard-wired safety circuits, never only PLC logic.", "Test changes with the machine guarded and people clear; never edit a running machine's program without a plan."]} />
  </div>;
}
