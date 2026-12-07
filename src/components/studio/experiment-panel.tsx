"use client";

// The reference experiment in Maker Studio: guided steps verified from the real wiring and the
// running simulation, a free-build diagnostic, and an assessment marked by the test bench.

import Link from "next/link";
import { CONCEPTS, periodMs, SUPPLY_V, type Evidence, type LedD8Analysis, type Level, type StepState } from "@/lib/studio/experiments/led-d8";

export type ExpMode = "guided" | "free" | "assess";

type Props = {
  mode: ExpMode;
  onMode: (m: ExpMode) => void;
  level: Level;
  onLevel: (l: Level) => void;
  steps: StepState[];
  analysis: LedD8Analysis;
  evidence: Evidence;
  running: boolean;
  onInsertCode: () => void;
  onStartAssessment: () => void;
  onFreshBench: () => void;
  onFocusPart: (id: string) => void;
};

const STEP_CONCEPTS: Record<string, string[]> = {
  board: ["breadboard"], resistor: ["resistor", "breadboard"], led: ["polarity"], d8: ["output"], gnd: ["ground"],
  check: ["calc"], code: ["output"], run: ["output"], faster: [], break: ["open", "short"], fix: ["diagnose"], save: [],
};

export function ExperimentPanel(p: Props) {
  const current = p.steps.findIndex((s) => !s.done);
  const doneCount = p.steps.filter((s) => s.done).length;
  const period = periodMs(p.evidence.toggles);
  const a = p.analysis;
  const concept = (id: string) => CONCEPTS.find((c) => c.id === id);

  const faults = a.faults.length ? <ul className="exp-faults">{a.faults.map((f) => <li key={f.id} className={f.id === "too-dim" ? "warn" : "bad"}>
    <strong>{f.title}</strong><p>{f.explain[p.level]}</p>
    {f.partId ? <button type="button" className="kit-clear" onClick={() => p.onFocusPart(f.partId!)}>Show me the part</button> : null}
  </li>)}</ul> : null;

  const measurement = <dl className="exp-measure">
    <div><dt>Resistor</dt><dd>{a.ohms !== null ? `${a.ohms >= 1000 ? `${a.ohms / 1000} kΩ` : `${a.ohms} Ω`}` : "—"}</dd></div>
    <div><dt>LED forward voltage</dt><dd>{a.vf !== null ? `${a.vf} V` : "—"}</dd></div>
    <div><dt>Current (D8 HIGH)</dt><dd>{a.currentMa !== null ? <>{a.currentMa.toFixed(1)} mA <small>= ({SUPPLY_V} − {a.vf}) V ÷ {a.ohms} Ω</small></> : "—"}</dd></div>
    <div><dt>Blink period (simulated)</dt><dd>{period !== null ? `${Math.round(period)} ms` : p.running ? "measuring…" : "run to measure"}</dd></div>
  </dl>;

  return <div className="exp-panel">
    <div className="exp-head">
      <h3>Experiment: blink an LED on D8</h3>
      <p className="small muted">Uno, breadboard, 220 Ω resistor and an LED. Checks use the real connections and the running simulation.</p>
      <div className="exp-seg" role="group" aria-label="Experiment mode">
        {(["guided", "free", "assess"] as ExpMode[]).map((m) => <button key={m} type="button" aria-pressed={p.mode === m} className={p.mode === m ? "active" : ""} onClick={() => p.onMode(m)}>{m === "guided" ? "Guided" : m === "free" ? "Free build" : "Assessment"}</button>)}
      </div>
      <div className="exp-seg small" role="group" aria-label="Explanation level">
        {(["beginner", "advanced"] as Level[]).map((l) => <button key={l} type="button" aria-pressed={p.level === l} className={p.level === l ? "active" : ""} onClick={() => p.onLevel(l)}>{l === "beginner" ? "Beginner explanations" : "Advanced"}</button>)}
      </div>
    </div>

    {p.mode === "guided" ? <>
      <div className="hw-progress" role="progressbar" aria-valuemin={0} aria-valuemax={p.steps.length} aria-valuenow={doneCount} aria-label="Experiment progress"><span style={{ width: `${(doneCount / p.steps.length) * 100}%` }} /></div>
      <p className="small"><strong>{doneCount} of {p.steps.length}</strong> steps verified.{" "}<button type="button" className="kit-clear" onClick={p.onFreshBench}>Start on an empty bench</button></p>
      <ol className="hw-steps">{p.steps.map((s, i) => {
        const state = s.done ? "done" : i === current ? "current" : "todo";
        return <li key={s.id} className={`hw-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
          <span className="hw-step-mark" aria-hidden="true">{s.done ? "✓" : i + 1}</span>
          <div><strong>{s.title}</strong>{state === "current" ? <>
            <p className="small">{s.instruction}</p>
            {s.id === "code" ? <button type="button" className="btn btn-primary" onClick={p.onInsertCode}>Insert the D8 blink sketch</button> : null}
            {(s.id === "check" || s.id === "fix" || s.id === "gnd" || s.id === "d8") ? faults : null}
            {STEP_CONCEPTS[s.id]?.map((id) => { const c = concept(id); return c ? <details key={id} className="exp-concept"><summary>{c.title}</summary><p className="small">{c.explain[p.level]}</p></details> : null; })}
          </> : null}</div>
        </li>;
      })}</ol>
      {current === -1 ? <div className="hw-done" role="status"><strong>Experiment complete.</strong> Every step was verified from your wiring and the simulation. Try the Assessment next, then build it for real with the guide below.</div> : null}
    </> : null}

    {p.mode === "free" ? <>
      <p className="small">Build it your own way. The diagnostic below re-checks the real connections after every change.</p>
      <p className={`hw-verdict ${a.ok ? (a.faults.length ? "warn" : "good") : "bad"}`} role="status">{a.ok ? (a.faults.length ? "Working, with a note" : "D8 → resistor → LED → GND: complete and correct") : a.ledId ? "Not working yet" : "Add an LED and a resistor to start"}</p>
      {faults}
      <details className="exp-concept" open><summary>Concepts</summary>{CONCEPTS.map((c) => <details key={c.id} className="exp-concept"><summary>{c.title}</summary><p className="small">{c.explain[p.level]}</p></details>)}</details>
    </> : null}

    {p.mode === "assess" ? <div className="exp-assess">
      <p><strong>Objective:</strong> without step-by-step help, build a breadboard circuit in which D8 drives an LED through a suitable resistor, and program it to blink at 2 Hz (on 250 ms, off 250 ms).</p>
      <p className="small muted">The test bench checks your actual wiring (series loop, polarity, safe current) and measures the blink rate from the running simulation. Signed-in students get the attempt recorded as evidence; you can retry as often as you like.</p>
      <button type="button" className="btn btn-primary" onClick={p.onStartAssessment}>Open the assessment</button>
    </div> : null}

    <h4>Measurements</h4>
    {measurement}
    <p className="small"><Link className="text-link" href="/experiments/led-d8" target="_blank">Real-hardware build guide (printable) →</Link></p>
    <p className="small muted exp-limits">What is simulated: your compiled sketch runs on an emulated ATmega328P; the LED&apos;s state and current come from the circuit model (logic levels, series resistance, LED forward voltage). Not modelled: pin output resistance, temperature, contact resistance.</p>
  </div>;
}
