"use client";

// Panel for a framework reference project: guided steps verified from the real nets and the running
// simulation, a free-build connection report, and the test-bench assessment.

import Link from "next/link";
import type { ExperimentDef, Fact, ReqResult } from "@/lib/studio/experiments/framework";
import type { Fault, Level } from "@/lib/studio/experiments/led-d8";
import type { ExpMode } from "@/components/studio/experiment-panel";

type Step = { id: string; title: string; instruction: string; done: boolean };
type Props = {
  def: ExperimentDef;
  mode: ExpMode; onMode: (m: ExpMode) => void;
  level: Level; onLevel: (l: Level) => void;
  steps: Step[]; reqs: ReqResult[]; faults: Fault[]; facts: Fact[];
  onInsertCode: () => void; onStartAssessment: () => void; onFreshBench: () => void;
};

export function ProjectPanel(p: Props) {
  const current = p.steps.findIndex((s) => !s.done);
  const done = p.steps.filter((s) => s.done).length;
  const faultList = p.faults.length ? <ul className="exp-faults">{p.faults.map((f) => <li key={f.id} className="bad"><strong>{f.title}</strong><p>{f.explain[p.level]}</p></li>)}</ul> : null;
  const reqList = <ul className="exp-reqs">{p.reqs.map((r) => <li key={r.req.id} className={r.ok ? "ok" : "bad"}><span aria-hidden="true">{r.ok ? "✓" : "✗"}</span> {r.req.label}{r.ok ? <small> → {r.found}</small> : r.detail ? <small> {r.detail}</small> : null}</li>)}</ul>;

  return <div className="exp-panel">
    <div className="exp-head">
      <h3>{p.def.title}</h3>
      <p className="small muted">{p.def.summary} <span className="badge">{p.def.level}</span> <span className="badge">{p.def.platform}</span></p>
      <div className="exp-seg" role="group" aria-label="Experiment mode">
        {(["guided", "free", "assess"] as ExpMode[]).map((m) => <button key={m} type="button" aria-pressed={p.mode === m} className={p.mode === m ? "active" : ""} onClick={() => p.onMode(m)}>{m === "guided" ? "Guided" : m === "free" ? "Free build" : "Assessment"}</button>)}
      </div>
      <div className="exp-seg small" role="group" aria-label="Explanation level">
        {(["beginner", "advanced"] as Level[]).map((l) => <button key={l} type="button" aria-pressed={p.level === l} className={p.level === l ? "active" : ""} onClick={() => p.onLevel(l)}>{l === "beginner" ? "Beginner explanations" : "Advanced"}</button>)}
      </div>
    </div>

    {p.mode === "guided" ? <>
      <div className="hw-progress" role="progressbar" aria-valuemin={0} aria-valuemax={p.steps.length} aria-valuenow={done} aria-label="Experiment progress"><span style={{ width: `${(done / p.steps.length) * 100}%` }} /></div>
      <p className="small"><strong>{done} of {p.steps.length}</strong> steps verified.{" "}<button type="button" className="kit-clear" onClick={p.onFreshBench}>Start on an empty bench</button></p>
      <ol className="hw-steps">{p.steps.map((s, i) => {
        const state = s.done ? "done" : i === current ? "current" : "todo";
        return <li key={s.id} className={`hw-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
          <span className="hw-step-mark" aria-hidden="true">{s.done ? "✓" : i + 1}</span>
          <div><strong>{s.title}</strong>{state === "current" ? <>
            <p className="small">{s.instruction}</p>
            {s.id === "code" ? <button type="button" className="btn btn-primary" onClick={p.onInsertCode}>Insert a sketch for my wiring</button> : null}
            {s.id.startsWith("wire-") || s.id === "check" || s.id === "fix" ? <>{reqList}{faultList}</> : null}
          </> : null}</div>
        </li>;
      })}</ol>
      {current === -1 ? <div className="hw-done" role="status"><strong>Project complete.</strong> Every step was verified from your wiring and the simulation. Try the assessment, then build it for real.</div> : null}
    </> : null}

    {p.mode === "free" ? <>
      <p className={`hw-verdict ${p.faults.length || p.reqs.some((r) => !r.ok) ? "bad" : "good"}`} role="status">{p.faults.length || p.reqs.some((r) => !r.ok) ? "Not finished yet" : "Every connection checks out"}</p>
      {reqList}{faultList}
      <button type="button" className="btn" onClick={p.onInsertCode}>Insert a sketch for my wiring</button>
    </> : null}

    {p.mode === "assess" ? <div className="exp-assess">
      <p><strong>Objective:</strong> {p.def.brief}</p>
      <p className="small muted">The test bench checks your wiring against the datasheet pinout, then changes the inputs and measures the outputs of your running sketch. Signed-in students get the attempt recorded; retry as often as you like.</p>
      <button type="button" className="btn btn-primary" onClick={p.onStartAssessment}>Open the assessment</button>
    </div> : null}

    {p.facts.length ? <><h4>Measurements</h4><dl className="exp-measure">{p.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}{f.note ? <small>{f.note}</small> : null}</dd></div>)}</dl></> : null}
    <details className="exp-concept"><summary>Concepts</summary>{p.def.concepts.map((c) => <details key={c.title} className="exp-concept"><summary>{c.title}</summary><p className="small">{c.explain[p.level]}</p></details>)}</details>
    <p className="small"><Link className="text-link" href={`/experiments/${p.def.id}`} target="_blank">Real-hardware build guide (printable) →</Link></p>
    <p className="small muted exp-limits">{p.def.guide.limitations[0]}</p>
  </div>;
}
