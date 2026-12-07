"use client";

import { useState } from "react";
import { DEBUG_SAMPLES, MAX_STEPS, traceHarness, type Trace } from "@/lib/dev/pytrace";
import { loadPython } from "./runtimes";
import { earn } from "./progress";
import { CodeEditor } from "./ui";
import { Btn, DocHead, EditorTabs, IdeLayout, PanelTabs, Section, Tree } from "./ide";

export function DebugPanel() {
  const [sample, setSample] = useState(DEBUG_SAMPLES[0].id);
  const [code, setCode] = useState(DEBUG_SAMPLES[0].code);
  const [trace, setTrace] = useState<Trace | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState("");
  const [breakLine, setBreakLine] = useState<number | null>(null);
  const [moved, setMoved] = useState(0);

  async function start() {
    setBusy("Starting Python…"); setTrace(null);
    try {
      const py = await loadPython();
      setBusy("Running under the debugger…");
      const t = JSON.parse(String(await py.runPythonAsync(traceHarness(code)))) as Trace;
      setTrace(t); setAt(0); setMoved(0);
    } catch (e) { setTrace({ steps: [], truncated: false, error: e instanceof Error ? e.message : String(e), out: "" }); }
    setBusy("");
  }
  const go = (i: number) => {
    if (!trace) return;
    setAt(Math.max(0, Math.min(trace.steps.length - 1, i)));
    const m = moved + 1;
    setMoved(m);
    if (m >= 5) earn("debug:used");
  };
  const toBreak = () => {
    if (!trace || breakLine === null) return;
    for (let i = at + 1; i < trace.steps.length; i++) if (trace.steps[i].line === breakLine && trace.steps[i].event === "line") { go(i); return; }
    go(trace.steps.length - 1);
  };
  const step = trace?.steps[at];
  const codeLines = code.replace(/\n$/, "").split("\n");
  // The call stack at this step: walk back to the most recent step at each shallower depth.
  const stack: { func: string; line: number }[] = [];
  if (trace && step) { let d = step.depth; stack.push({ func: step.func, line: step.line }); for (let i = at - 1; i >= 0 && d > 0; i--) if (trace.steps[i].depth === d - 1) { stack.push({ func: trace.steps[i].func, line: trace.steps[i].line }); d--; } }

  const explorer = <>
    {trace ? <>
      <Section title="Variables">
        {step && Object.keys(step.vars).length ? <table className="ide-vars" data-testid="debug-vars"><tbody>{Object.entries(step.vars).map(([k, v]) => { const prev = trace.steps[at - 1]?.vars[k]; return <tr key={k} className={prev !== undefined && prev !== v ? "changed" : prev === undefined && at > 0 ? "new" : ""}><th>{k}</th><td>{v}</td></tr>; })}</tbody></table> : <p className="ide-muted ide-pad">No variables yet.</p>}
        {step?.event === "return" ? <p className="ide-muted ide-pad">Returning {step.ret}</p> : null}
        {step?.error ? <p className="ide-bad ide-pad">Exception: {step.error}</p> : null}
      </Section>
      <Section title="Call stack">
        <ul className="ide-stack">{stack.map((s, i) => <li key={i} className={i === 0 ? "on" : ""}><span>{s.func}</span><span className="ide-muted">main.py:{s.line}</span></li>)}</ul>
      </Section>
      <Section title="Breakpoints">
        <p className="ide-muted ide-pad">{breakLine ? `main.py:${breakLine}` : "Click a line number to set one."}</p>
      </Section>
    </> : null}
    <Section title="Examples">
      <Tree label="Examples" active={sample} onPick={(id) => { const s = DEBUG_SAMPLES.find((x) => x.id === id)!; setSample(id); setCode(s.code); setTrace(null); setBreakLine(null); }} items={DEBUG_SAMPLES.map((s) => ({ id: s.id, label: s.title, icon: "file" }))} />
    </Section>
  </>;

  const main = <>
    <DocHead crumbs={["Debug", "main.py"]} meta={trace ? [`step ${trace.steps.length ? at + 1 : 0} of ${trace.steps.length}`] : ["Python 3.12 · sys.settrace"]}>
      {!trace ? <Btn icon="bug" primary disabled={!!busy} onClick={() => void start()} testId="debug-start">{busy || "Start debugging"}</Btn> : <>
        <div className="ide-debugbar" role="toolbar" aria-label="Debug controls">
          <Btn icon="first" title="First step" onClick={() => go(0)} disabled={at === 0} />
          <Btn icon="back" title="Step back" onClick={() => go(at - 1)} disabled={at === 0} testId="debug-back" />
          <Btn icon="step" title="Step" primary onClick={() => go(at + 1)} disabled={at >= trace.steps.length - 1} testId="debug-step" />
          <Btn icon="play" title="Continue to the breakpoint" onClick={toBreak} disabled={breakLine === null} />
          <Btn icon="last" title="Last step" onClick={() => go(trace.steps.length - 1)} />
          <Btn icon="stop" title="Stop debugging and edit" onClick={() => setTrace(null)} testId="debug-edit" />
        </div>
      </>}
    </DocHead>
    {!trace ? <>
      <EditorTabs files={[{ id: "main.py", label: "main.py" }]} active="main.py" />
      <CodeEditor value={code} onChange={setCode} lang="py" label="Python program" testId="debug-editor" fill />
    </> : <>
      <EditorTabs files={[{ id: "main.py", label: "main.py" }]} active="main.py" right={<input type="range" min={0} max={Math.max(0, trace.steps.length - 1)} value={at} onChange={(e) => go(Number(e.target.value))} aria-label="Step" className="ide-range" />} />
      <pre className="ide-trace">{codeLines.map((l, i) => <span key={i} className={step?.line === i + 1 ? (step.event === "exception" ? "err" : "cur") : ""} onClick={() => setBreakLine(breakLine === i + 1 ? null : i + 1)} title="Click to set a breakpoint"><i className={breakLine === i + 1 ? "bp" : ""}>{i + 1}</i>{l}{"\n"}</span>)}</pre>
    </>}
  </>;

  const bottom = <>
    <PanelTabs label="Debug output" value="out" onChange={() => undefined} tabs={[{ id: "out", label: "Debug console" }]} right={<span className="ide-muted" data-testid="debug-pos">{trace ? `Step ${trace.steps.length ? at + 1 : 0} of ${trace.steps.length}${trace.truncated ? ` (stopped after ${MAX_STEPS} steps)` : ""}${step ? ` · line ${step.line} in ${step.func}` : ""}` : "Not running"}</span>} />
    <div className="ide-bottom-body">
      {trace?.error ? <pre className="ide-err" data-testid="debug-error">{trace.error}</pre> : null}
      {trace ? <pre className="ide-out" data-testid="debug-out">{(at === trace.steps.length - 1 ? trace.out : step?.out) || " "}</pre> : <p className="ide-muted">The program really runs in CPython while sys.settrace records every line and variable. Then step forwards and backwards through what happened.</p>}
    </div>
  </>;

  return <div className="ide-panel" data-testid="debug-panel"><IdeLayout title="Run and debug" explorer={explorer} main={main} bottom={bottom} bottomHeight={28} /></div>;
}
