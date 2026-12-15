"use client";

// Test scenarios and reports in the Testing Lab. A scenario is carried out on the running virtual
// machine step by step (move the test object, wait in emulated time, check a joint or the serial
// output); its report records what was observed, for which design and firmware revision. Reports
// of a design or program that has since changed are marked out of date. Every report keeps apart what was
// simulated, what was only assumed, and what the test does not show.

import { useState } from "react";
import { wid, type WorkshopProject } from "@/lib/workshop/project";
import { dustbinPreset, drivePresets, isDrivingTest, staleness, type ScenarioStep, type TestReport, type TestScenario } from "@/lib/workshop/scenarios";
import { runScenario } from "./scenario-runner";
import type { MachineRunner } from "./machine-runner";

type Props = {
  runner: MachineRunner; project: WorkshopProject;
  /** Put the test object `mm` in front of the sensor (merged, not an undo step). */
  place: (mm: number) => void;
  /** The project as it is now (the test moves the object while it runs). */
  latest: () => WorkshopProject;
  onProject: (next: WorkshopProject, note: string, merge?: boolean) => void;
};

export function ScenarioPanel({ runner, project, place, latest, onProject }: Props) {
  const [running, setRunning] = useState<{ id: string; step: number } | null>(null);
  const [editing, setEditing] = useState<TestScenario | null>(null);
  const [openReport, setOpenReport] = useState<string | null>(null);
  const jointName = (id: string) => project.joints.find((j) => j.id === id)?.name ?? id;
  const preset = dustbinPreset(project, "preset");
  const drives = drivePresets(project).filter((d) => !project.tests.some((t) => t.name === d.name));
  const canDrive = !!project.arena;

  const run = async (sc: TestScenario) => {
    setRunning({ id: sc.id, step: 0 });
    const report = await runScenario({ runner, scenario: sc, project, place, onStep: (n) => setRunning({ id: sc.id, step: n }) });
    const now = latest();
    onProject({ ...now, reports: [...now.reports, report].slice(-20) }, `Test “${sc.name}”: ${report.status === "pass" ? "PASSED" : report.status === "fail" ? "FAILED" : "could not run"}.`);
    setOpenReport(report.id);
    setRunning(null);
  };

  const save = (sc: TestScenario) => {
    const exists = project.tests.some((t) => t.id === sc.id);
    onProject({ ...project, tests: exists ? project.tests.map((t) => (t.id === sc.id ? sc : t)) : [...project.tests, sc] }, `Saved test scenario “${sc.name}”.`);
    setEditing(null);
  };

  return <section className="ws-scenarios" data-testid="scenarios">
    <h4>Test scenarios</h4>
    {project.tests.length ? <ul className="ws-scenario-list">{project.tests.map((sc) => <li key={sc.id}>
      <b>{sc.name}</b> <small>{sc.steps.length} steps</small>
      <span className="ws-chips">
        <button type="button" className="pcb-primary" disabled={!!running} onClick={() => void run(sc)} data-testid={`run-scenario-${sc.name}`}>{running?.id === sc.id ? `Step ${running.step} of ${sc.steps.length}…` : "▶ Run test"}</button>
        <button type="button" disabled={!!running} onClick={() => setEditing(structuredClone(sc))}>Edit</button>
        <button type="button" disabled={!!running} onClick={() => onProject({ ...project, tests: project.tests.filter((t) => t.id !== sc.id) }, `Deleted test scenario “${sc.name}”.`)} aria-label={`Delete ${sc.name}`}>✕</button>
      </span></li>)}</ul> : <p className="pcb-muted">No saved tests yet.</p>}
    <div className="ws-chips">
      {preset && !project.tests.some((t) => t.name === preset.name) ? <button type="button" onClick={() => save({ ...preset, id: wid("sc") })} data-testid="add-dustbin-test">＋ Ready-made: lid opens and closes</button> : null}
      {drives.map((d) => <button key={d.name} type="button" disabled={!!running} onClick={() => save({ ...d, id: wid("sc") })} data-testid="add-drive-test">＋ Ready-made: {d.name.charAt(0).toLowerCase() + d.name.slice(1)}</button>)}
      <button type="button" onClick={() => setEditing({ id: wid("sc"), name: "My test", steps: canDrive ? [{ kind: "drive", cm: 50, s: 20 }, { kind: "no-touch" }] : [{ kind: "place", mm: 300 }, { kind: "wait", s: 1 }] })} data-testid="new-scenario">＋ New test</button>
    </div>
    {project.tests.some(isDrivingTest) ? <p className="pcb-muted">A driving test puts the robot and the boxes back, starts your program again, and pauses where the test ends. Times are the robot’s own: a slow computer only takes longer.</p> : null}
    {editing ? <ScenarioEditor value={editing} project={project} onChange={setEditing} onSave={() => save(editing)} onCancel={() => setEditing(null)} /> : null}

    <h4>Test reports</h4>
    {project.reports.length ? <ul className="ws-reports" data-testid="reports">{[...project.reports].reverse().map((r) => {
      const stale = staleness(r, project);
      return <li key={r.id} className={`ws-report ${r.status}`}>
        <button type="button" className="ws-report-head" onClick={() => setOpenReport(openReport === r.id ? null : r.id)} data-testid="report-head">
          <b className={`ws-badge ${r.status}`}>{r.status === "pass" ? "PASS" : r.status === "fail" ? "FAIL" : "ERROR"}</b> {r.scenarioName} <small>{new Date(r.at).toLocaleString()}</small>{stale ? <small className="pcb-warn"> · out of date</small> : null}
        </button>
        {openReport === r.id ? <div className="ws-report-body" data-testid="report-body">
          <p className="pcb-muted">Project {r.projectName} (<code>{r.projectId}</code>) · design revision <code>{r.designRev}</code> · firmware revision <code>{r.firmwareRev}</code></p>
          {stale ? <p className="pcb-warn">{stale}</p> : null}
          {r.error ? <p className="pcb-bad">{r.error}</p> : null}
          <table className="ws-table"><thead><tr><th>#</th><th>Step</th><th>Observed</th><th></th></tr></thead>
            <tbody>{r.results.map((x) => <tr key={x.step}><td>{x.step}</td><td>{x.text}</td><td>{x.observed}</td><td>{x.ok === true ? "✓" : x.ok === false ? "✗" : ""}</td></tr>)}</tbody></table>
          {r.measured?.length ? <table className="ws-table" data-testid="report-measured"><caption>What the simulated robot did</caption><tbody>{r.measured.map((m) => <tr key={m.name}><th scope="row">{m.name}</th><td>{m.value}</td></tr>)}</tbody></table> : null}
          <p className="pcb-muted">{r.config.controller} · {r.config.sensorModel} · {r.config.servoSpeed}</p>
          {r.simulated?.length ? <><h5>Simulated: the computer worked this out</h5><ul className="pcb-muted" data-testid="report-simulated">{r.simulated.map((l) => <li key={l}>{l}</li>)}</ul></> : null}
          {r.assumed?.length ? <><h5>Assumed: not checked on your machine</h5><ul className="pcb-muted" data-testid="report-assumed">{r.assumed.map((l) => <li key={l}>{l}</li>)}</ul></> : null}
          <h5>Not shown by this test</h5>
          <ul className="pcb-muted" data-testid="report-limits">{r.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
          <button type="button" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([reportText(r, stale)], { type: "text/markdown" })); a.download = `${r.projectName.replace(/[^\w-]+/g, "_")}-test-${new Date(r.at).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.md`; a.click(); }} data-testid="download-report">Download report</button>
        </div> : null}
      </li>;
    })}</ul> : <p className="pcb-muted">Run a test to get a report.</p>}
  </section>;
}

function ScenarioEditor({ value, project, onChange, onSave, onCancel }: { value: TestScenario; project: WorkshopProject; onChange: (v: TestScenario) => void; onSave: () => void; onCancel: () => void }) {
  const set = (i: number, step: ScenarioStep) => onChange({ ...value, steps: value.steps.map((s, j) => (j === i ? step : s)) });
  const driven = project.joints;
  const add = (kind: ScenarioStep["kind"]) => {
    const step: ScenarioStep = kind === "place" ? { kind, mm: 200 } : kind === "wait" ? { kind, s: 1 } : kind === "expect-serial" ? { kind, text: "Distance" } : kind === "reach-goal" ? { kind, s: 90 } : kind === "follow-line" ? { kind, s: 60, mm: 80 } : kind === "drive" ? { kind, cm: 50, s: 20 } : kind === "no-touch" ? { kind } : { kind: "expect-joint", jointId: driven[0]?.id ?? "", op: "<=", deg: 0 };
    if (step.kind === "expect-joint" && !step.jointId) return;
    onChange({ ...value, steps: [...value.steps, step] });
  };
  const num = (v: string, f: (n: number) => void) => { const n = Number(v); if (Number.isFinite(n)) f(n); };
  return <div className="ws-scenario-editor" data-testid="scenario-editor">
    <label className="pcb-field"><span>Name</span><input value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value.slice(0, 80) })} data-testid="scenario-name" /></label>
    <ol>{value.steps.map((s, i) => <li key={i}>
      {s.kind === "place" ? <>Put the test object <input type="number" className="ws-num" value={s.mm} onChange={(e) => num(e.target.value, (mm) => set(i, { ...s, mm }))} /> mm in front of the sensor</> : null}
      {s.kind === "wait" ? <>Wait <input type="number" className="ws-num" step={0.5} value={s.s} onChange={(e) => num(e.target.value, (sec) => set(i, { ...s, s: sec }))} /> s</> : null}
      {s.kind === "expect-joint" ? <>Expect <select value={s.jointId} onChange={(e) => set(i, { ...s, jointId: e.target.value })}>{driven.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select> <select value={s.op} onChange={(e) => set(i, { ...s, op: e.target.value === ">=" ? ">=" : "<=" })}><option value="<=">at or below</option><option value=">=">at or above</option></select> <input type="number" className="ws-num" value={s.deg} onChange={(e) => num(e.target.value, (deg) => set(i, { ...s, deg }))} />°</> : null}
      {s.kind === "reach-goal" ? <>Reach the goal within <input type="number" className="ws-num" min={1} max={600} value={s.s} onChange={(e) => num(e.target.value, (sec) => set(i, { ...s, s: Math.max(1, sec) }))} /> s of the start</> : null}
      {s.kind === "follow-line" ? <>Go once round the line within <input type="number" className="ws-num" min={1} max={600} value={s.s} onChange={(e) => num(e.target.value, (sec) => set(i, { ...s, s: Math.max(1, sec) }))} /> s, never more than <input type="number" className="ws-num" min={10} max={500} value={s.mm} onChange={(e) => num(e.target.value, (mm) => set(i, { ...s, mm: Math.max(10, mm) }))} /> mm from it</> : null}
      {s.kind === "drive" ? <>Drive at least <input type="number" className="ws-num" min={1} value={s.cm} onChange={(e) => num(e.target.value, (cm) => set(i, { ...s, cm: Math.max(1, cm) }))} /> cm within <input type="number" className="ws-num" min={1} max={600} value={s.s} onChange={(e) => num(e.target.value, (sec) => set(i, { ...s, s: Math.max(1, sec) }))} /> s of the start</> : null}
      {s.kind === "no-touch" ? <>Touch nothing on the way</> : null}
      {s.kind === "expect-serial" ? <>Expect the serial monitor to show <input value={s.text} onChange={(e) => set(i, { ...s, text: e.target.value.slice(0, 120) })} /></> : null}
      <button type="button" className="kit-clear" onClick={() => onChange({ ...value, steps: value.steps.filter((_, j) => j !== i) })} aria-label={`Remove step ${i + 1}`}>✕</button>
    </li>)}</ol>
    <div className="ws-chips">
      {project.arena ? <>
        {project.arena.goal ? <button type="button" onClick={() => add("reach-goal")}>＋ Reach the goal</button> : null}
        {project.arena.line ? <button type="button" onClick={() => add("follow-line")}>＋ Follow the line</button> : null}
        <button type="button" onClick={() => add("drive")}>＋ Drive a distance</button>
        <button type="button" onClick={() => add("no-touch")}>＋ Touch nothing</button>
      </> : <button type="button" onClick={() => add("place")}>＋ Move object</button>}
      <button type="button" onClick={() => add("wait")}>＋ Wait</button>
      <button type="button" onClick={() => add("expect-joint")} disabled={!driven.length}>＋ Check a joint</button>
      <button type="button" onClick={() => add("expect-serial")}>＋ Check serial output</button>
    </div>
    <div className="pcb-row"><button type="button" className="pcb-primary" onClick={onSave} disabled={!value.steps.length} data-testid="save-scenario">Save test</button><button type="button" onClick={onCancel}>Cancel</button></div>
  </div>;
}

/** The report as a Markdown document. */
function reportText(r: TestReport, stale: string | null) {
  return [
    `# Test report: ${r.scenarioName}`, "",
    `- Project: ${r.projectName} (${r.projectId})`, `- Date: ${new Date(r.at).toISOString()}`,
    `- Design revision: ${r.designRev} · Firmware revision: ${r.firmwareRev}`, `- Result: **${r.status.toUpperCase()}**${stale ? ` (${stale})` : ""}`,
    ...(r.error ? [`- Could not finish: ${r.error}`] : []), "",
    "## Configuration", `- ${r.config.controller}`, `- ${r.config.sensorModel}`, `- ${r.config.servoSpeed}`, "",
    "## Steps", "| # | Step | Observed | Result |", "|---|---|---|---|",
    ...r.results.map((x) => `| ${x.step} | ${x.text} | ${x.observed} | ${x.ok === true ? "pass" : x.ok === false ? "FAIL" : ""} |`), "",
    ...(r.measured?.length ? ["## What the simulated robot did", "| | |", "|---|---|", ...r.measured.map((m) => `| ${m.name} | ${m.value} |`), ""] : []),
    ...(r.simulated?.length ? ["## Simulated (the computer worked this out)", ...r.simulated.map((l) => `- ${l}`), ""] : []),
    ...(r.assumed?.length ? ["## Assumed (not checked on your machine)", ...r.assumed.map((l) => `- ${l}`), ""] : []),
    "## Not shown by this test", ...r.limitations.map((l) => `- ${l}`), "",
    "This is a virtual test. It does not show that a physical build works: test the real machine too.", "",
  ].join("\n");
}
