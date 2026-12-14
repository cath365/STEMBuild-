"use client";

import Link from "next/link";
import { useState } from "react";
import { CABLE, FAULT_INFO, ISOLATION_STEPS, JOBS, LIVE_TESTS, MCB_RATINGS, assess, checkIsolation, designCheck, measure, motorCurrent, pfCorrectionKvar, starting, testOrderProblems, type Fault, type IsolationStep, type TestId } from "@/lib/equipment/electrical";
import { TrainingPanel } from "@/components/tools/training-panel";

const TEST_LABEL: Record<TestId, string> = { continuity: "Continuity R1+R2", insulation: "Insulation resistance 500 V", polarity: "Polarity", zs: "Earth-fault loop Zs (live)", rcd: "RCD trip time (live)" };

export function ElectricalLab() {
  const [jobIndex, setJobIndex] = useState(0);
  const job = JOBS[jobIndex];
  const [isolation, setIsolation] = useState<IsolationStep[]>([]);
  const [tests, setTests] = useState<TestId[]>([]);
  const [answer, setAnswer] = useState<Fault | null>(null);
  const [solved, setSolved] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const mark = (...ids: string[]) => setDone((d) => new Set([...d, ...ids]));
  const [design, setDesign] = useState({ loadA: 16, mcb: 20, csa: 2.5, lengthM: 25, ze: 0.35, lighting: false });
  const [motor, setMotor] = useState({ kw: 7.5, pf: 0.85, eff: 0.88, targetPf: 0.95 });

  const iso = checkIsolation(isolation);
  const readings = measure(job.circuit);
  const verdicts = assess(job.circuit, readings);
  const orderProblems = testOrderProblems(tests);
  const deadDone = ["continuity", "insulation", "polarity"].every((t) => tests.includes(t as TestId));
  const dc = designCheck(design.loadA, design.mcb, design.csa, design.lengthM, design.ze, design.lighting);
  const flc = motorCurrent(motor.kw, 400, motor.pf, motor.eff);
  const dol = starting(flc, "dol"), sd = starting(flc, "star-delta");

  function pickJob(i: number) { setJobIndex(i); setIsolation([]); setTests([]); setAnswer(null); }
  function doIsolation(step: IsolationStep) {
    const next = isolation.includes(step) ? isolation : [...isolation, step];
    setIsolation(next);
    if (next.length === ISOLATION_STEPS.length && checkIsolation(next).safe) mark("isolation");
  }
  function runTest(t: TestId) {
    const next = tests.includes(t) ? tests : [...tests, t];
    setTests(next);
    if (next.length === 5 && !testOrderProblems(next).length && iso.safe) mark("ordered");
  }
  function diagnoseAs(f: Fault) {
    setAnswer(f);
    if (f === job.circuit.fault && tests.length >= 3) setSolved((s) => new Set([...s, job.id]));
  }
  const shown = (t: TestId) => tests.includes(t);
  const verdictFor = (re: RegExp) => verdicts.filter((v) => re.test(v.test));

  const steps = [
    { id: "isolation", title: "Isolate safely", task: "Do every safe-isolation step in the right order before touching anything.", realLife: "Most electrical deaths happen on circuits people believed were dead. Prove dead, every time, with a tester you have just proved works.", done: done.has("isolation") },
    { id: "ordered", title: "Test in the right order", task: "Complete all five tests on a job: dead tests (continuity, insulation, polarity) before live tests (Zs, RCD).", realLife: "Dead tests find dangerous faults before you put power on the circuit.", done: done.has("ordered") },
    { id: "four", title: "Diagnose four jobs", task: "Use the readings to identify the fault on four different jobs.", realLife: "Readings only mean something against the limits: compare every number with the maximum or minimum.", done: solved.size >= 4 },
    { id: "all", title: "Diagnose all seven jobs", task: "Including the fault-free one: knowing when a circuit is satisfactory matters too.", realLife: "Certifying a faulty circuit, or condemning a good one, both have consequences.", done: solved.size >= JOBS.length },
    { id: "design", title: "Design a compliant circuit", task: "Find a cable size, breaker and length that pass all four design checks for a 3 kW load (13 A) 35 m away.", realLife: "Ib ≤ In ≤ Iz, voltage drop and disconnection time are checked for every circuit before it is installed.", done: done.has("design") },
    { id: "motor", title: "Start a motor gently", task: "Compare direct-on-line and star-delta starting for a 7.5 kW pump motor, and size its power-factor capacitor.", realLife: "Star-delta cuts starting current to a third, reducing voltage dips for the neighbours, at the cost of starting torque.", done: done.has("motor") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <p className="eq-note" role="note"><strong>Training simulation, pending review by a registered electrician.</strong> Limits follow IEC 60364-style values as published in BS 7671 tables; Zambia&apos;s adopted wiring regulations (ZABS) must be confirmed before use beyond practice. Never work on a live installation without training, supervision and the right equipment.</p>

      <section className="card stack">
        <div className="calc-head"><h2>Job</h2>
          <select className="select" value={jobIndex} onChange={(e) => pickJob(Number(e.target.value))} aria-label="Job">{JOBS.map((j, i) => <option key={j.id} value={i}>{i + 1}. {j.title}{solved.has(j.id) ? " ✓" : ""}</option>)}</select></div>
        <p><strong>{job.circuit.name}:</strong> B{job.circuit.mcb} MCB{job.circuit.rcd ? ", 30 mA RCD" : ""}, {job.circuit.csa} mm² twin and earth, {job.circuit.lengthM} m, external loop impedance Ze {job.circuit.ze} Ω.</p>
      </section>

      <section className="card stack" aria-labelledby="iso-title">
        <div className="calc-head"><h2 id="iso-title">1 · Safe isolation</h2><span className={iso.safe ? "badge badge-green" : "badge"}>{iso.safe ? "Isolated safely" : `${isolation.length}/${ISOLATION_STEPS.length}`}</span></div>
        <p className="small muted">Click the steps in the order you would do them on site.</p>
        <div className="eq-ladder-edit">{ISOLATION_STEPS.map((s) => <button key={s.id} type="button" className={isolation.includes(s.id) ? "chip active" : "chip"} aria-pressed={isolation.includes(s.id)} onClick={() => doIsolation(s.id)}>{isolation.includes(s.id) ? `${isolation.indexOf(s.id) + 1}. ` : ""}{s.label}</button>)}</div>
        {isolation.length === ISOLATION_STEPS.length && iso.problems.length ? <ul className="eq-issues">{iso.problems.map((p) => <li key={p} className="error">{p}</li>)}</ul> : null}
        <div className="inline"><button type="button" className="btn" onClick={() => setIsolation([])}>Start isolation again</button></div>
      </section>

      <section className="eq-instrument" aria-labelledby="mft-title">
        <div className="calc-head"><h2 id="mft-title">2 · Multifunction installation tester</h2></div>
        <div className="eq-controls">{(Object.keys(TEST_LABEL) as TestId[]).map((t) => <button key={t} type="button" className="eq-key" aria-pressed={tests.includes(t)} disabled={!iso.safe && !LIVE_TESTS.includes(t)} onClick={() => runTest(t)}>{TEST_LABEL[t]}</button>)}</div>
        {!iso.safe ? <p className="small" style={{ color: "#ffb347" }}>Dead tests are locked until the circuit is safely isolated.</p> : null}
        <div className="eq-display" aria-live="polite">
          <div><span>R1+R2</span><strong>{shown("continuity") ? (readings.r1r2 === null ? ">2000 Ω" : `${readings.r1r2.toFixed(2)} Ω`) : "—"}</strong></div>
          <div><span>Rn (neutral)</span><strong>{shown("continuity") ? `${readings.rn.toFixed(2)} Ω` : "—"}</strong></div>
          <div><span>Insulation L–E</span><strong>{shown("insulation") ? (readings.insulationMohm >= 299 ? ">299 MΩ" : `${readings.insulationMohm} MΩ`) : "—"}</strong></div>
          <div><span>Polarity</span><strong className={shown("polarity") && !readings.polarityOk ? "eq-fault" : undefined}>{shown("polarity") ? (readings.polarityOk ? "✓ correct" : "✗ REVERSED") : "—"}</strong></div>
          <div><span>Zs</span><strong>{shown("zs") ? (readings.zs === null ? "no path" : `${readings.zs.toFixed(2)} Ω`) : "—"}</strong></div>
          <div><span>RCD ×1 / ×5</span><strong>{shown("rcd") ? (readings.rcdX1ms === null ? "no RCD" : `${readings.rcdX1ms} / ${readings.rcdX5ms} ms`) : "—"}</strong></div>
        </div>
        {orderProblems.length ? <ul className="eq-issues">{orderProblems.map((p) => <li key={p} className="warning" style={{ color: "var(--ide-fg-2, #1f2933)" }}>{p}</li>)}</ul> : null}
        {tests.some((t) => LIVE_TESTS.includes(t)) && !deadDone ? <p className="small" style={{ color: "#ff8a80" }}>Live tests done before all dead tests: on a real job this could put a faulty circuit back on.</p> : null}
      </section>

      <section className="card stack" aria-labelledby="sched-title">
        <h2 id="sched-title">3 · Schedule of test results</h2>
        <ul className="eq-issues">
          {shown("continuity") ? verdictFor(/R1\+R2|Neutral/).map((v) => <li key={v.test} className={v.pass ? "pass" : "error"}><strong>{v.pass ? "PASS" : "FAIL"}</strong> {v.test}: {v.detail}</li>) : null}
          {shown("insulation") ? verdictFor(/Insulation/).map((v) => <li key={v.test} className={v.pass ? "pass" : "error"}><strong>{v.pass ? "PASS" : "FAIL"}</strong> {v.test}: {v.detail}</li>) : null}
          {shown("polarity") ? verdictFor(/Polarity/).map((v) => <li key={v.test} className={v.pass ? "pass" : "error"}><strong>{v.pass ? "PASS" : "FAIL"}</strong> {v.test}: {v.detail}</li>) : null}
          {shown("zs") ? verdictFor(/Zs/).map((v) => <li key={v.test} className={v.pass ? "pass" : "error"}><strong>{v.pass ? "PASS" : "FAIL"}</strong> {v.test}: {v.detail}</li>) : null}
          {shown("rcd") ? verdictFor(/RCD/).map((v) => <li key={v.test} className={v.pass ? "pass" : "error"}><strong>{v.pass ? "PASS" : "FAIL"}</strong> {v.test}: {v.detail}</li>) : null}
          {!tests.length ? <li>Run tests to fill in the schedule.</li> : null}
        </ul>
        <h3 className="small">Your diagnosis</h3>
        <div className="guide-options" role="radiogroup" aria-label="Diagnosis">{(Object.keys(FAULT_INFO) as Fault[]).map((f) => <button key={f} type="button" role="radio" aria-checked={answer === f} className={answer === f ? (f === job.circuit.fault ? "guide-option is-right" : "guide-option is-wrong") : "guide-option"} disabled={tests.length < 3} onClick={() => diagnoseAs(f)}>{FAULT_INFO[f].label}</button>)}</div>
        {tests.length < 3 ? <p className="small muted">Run at least three tests before deciding.</p> : null}
        {answer ? <p className="small" role="status">{answer === job.circuit.fault ? `Correct. Remedy: ${FAULT_INFO[answer].remedy}` : "Not what the readings show. Compare each reading with its limit."}</p> : null}
      </section>

      <section className="card stack" aria-labelledby="design-title">
        <div className="calc-head"><h2 id="design-title">4 · Design a final circuit</h2><span className={dc.ok ? "badge badge-green" : "badge"}>{dc.ok ? "Compliant" : "Not compliant"}</span></div>
        <div className="calc-grid">
          <label className="field"><span>Design current Ib (A)</span><input className="input" type="number" min={1} max={63} value={design.loadA} onChange={(e) => setDesign({ ...design, loadA: Number(e.target.value) })} /></label>
          <label className="field"><span>Type-B MCB</span><select className="select" value={design.mcb} onChange={(e) => setDesign({ ...design, mcb: Number(e.target.value) })}>{MCB_RATINGS.map((m) => <option key={m} value={m}>B{m}</option>)}</select></label>
          <label className="field"><span>Cable (mm² T&amp;E)</span><select className="select" value={design.csa} onChange={(e) => setDesign({ ...design, csa: Number(e.target.value) })}>{Object.keys(CABLE).map((c) => <option key={c} value={c}>{c} mm² (Iz {CABLE[Number(c)].iz} A)</option>)}</select></label>
          <label className="field"><span>Length (m)</span><input className="input" type="number" min={1} max={150} value={design.lengthM} onChange={(e) => setDesign({ ...design, lengthM: Number(e.target.value) })} /></label>
          <label className="field"><span>Ze (Ω)</span><input className="input" type="number" min={0.05} max={2} step={0.05} value={design.ze} onChange={(e) => setDesign({ ...design, ze: Number(e.target.value) })} /></label>
          <label className="ms-check"><input type="checkbox" checked={design.lighting} onChange={(e) => setDesign({ ...design, lighting: e.target.checked })} /> Lighting circuit (3 % voltage-drop limit)</label>
        </div>
        <ul className="eq-issues">{dc.checks.map((c) => <li key={c.label} className={c.pass ? "pass" : "error"}><strong>{c.pass ? "PASS" : "FAIL"}</strong> {c.label}</li>)}</ul>
        <div className="inline"><button type="button" className="btn" onClick={() => { if (dc.ok && design.loadA >= 13 && design.lengthM >= 35) mark("design"); }}>Submit design</button>{done.has("design") ? <span className="badge badge-green">Design accepted</span> : <span className="small muted">Target: 13 A or more, 35 m or longer, all checks passing.</span>}</div>
      </section>

      <section className="eq-instrument" aria-labelledby="motor-title">
        <div className="calc-head"><h2 id="motor-title">5 · Three-phase motor</h2><span className="eq-badge">400 V, 50 Hz</span></div>
        <div className="eq-controls">
          <label className="field">Output (kW)<input className="input" type="number" min={0.37} max={110} step={0.5} value={motor.kw} onChange={(e) => { setMotor({ ...motor, kw: Number(e.target.value) }); mark("motor"); }} /></label>
          <label className="field">Power factor<input className="input" type="number" min={0.5} max={0.99} step={0.01} value={motor.pf} onChange={(e) => setMotor({ ...motor, pf: Number(e.target.value) })} /></label>
          <label className="field">Efficiency<input className="input" type="number" min={0.5} max={0.98} step={0.01} value={motor.eff} onChange={(e) => setMotor({ ...motor, eff: Number(e.target.value) })} /></label>
          <label className="field">Target power factor<input className="input" type="number" min={0.8} max={0.99} step={0.01} value={motor.targetPf} onChange={(e) => { setMotor({ ...motor, targetPf: Number(e.target.value) }); mark("motor"); }} /></label>
        </div>
        <div className="eq-display">
          <div><span>Full-load current</span><strong>{flc.toFixed(1)} A</strong></div>
          <div><span>Direct-on-line start</span><strong>{dol.current.toFixed(0)} A</strong></div>
          <div><span>Star-delta start</span><strong>{sd.current.toFixed(0)} A</strong></div>
          <div><span>Star-delta torque</span><strong>{Math.round(sd.torqueFraction * 100)} %</strong></div>
          <div><span>PF capacitor</span><strong>{Math.max(0, pfCorrectionKvar(motor.kw / motor.eff, motor.pf, motor.targetPf)).toFixed(2)} kVAr</strong></div>
        </div>
        <p className="small">I = P ÷ (√3 × V × pf × η). Direct-on-line motors draw about 6–8 × full-load current while starting; star-delta connects the windings in star first, cutting current and torque to a third. Program the star-delta changeover in the <Link className="text-link" href="/tools/plc-trainer">PLC trainer</Link>.</p>
      </section>
    </div>
    <TrainingPanel title="Inspect, test and design installations" intro="Isolate safely, test circuits in the right order, find hidden faults from real readings, design a compliant circuit and size a motor starter." steps={steps}
      safety={["This is practice. Electrical installation work must be done or supervised by a qualified, registered electrician.", "Use a two-pole voltage indicator to GS38-style standards, proved before and after use.", "Insulation testers produce 500 V: disconnect sensitive equipment and warn others first.", "Never defeat an RCD or MCB that trips: find out why."]} />
  </div>;
}
