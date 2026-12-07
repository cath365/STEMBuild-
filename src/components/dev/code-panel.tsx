"use client";

import { useRef, useState } from "react";
import { pythonHarness } from "@/lib/equipment/coding";
import { CPP_TESTS, DEV_EXERCISES, LANG_EXT, LANG_NAMES, languagesOf, starterFor, type DevLang } from "@/lib/dev/exercises";
import { compileErrorText, compileTs, loadPython, runCppTests, runJsTests, runNode, runPython, runSketch, type TestRun } from "./runtimes";
import { earn, useProgress } from "./progress";
import { CodeEditor, download } from "./ui";
import { Btn, DocHead, EditorTabs, Icon, IdeLayout, PanelTabs, Section, Tree } from "./ide";

const CODE_KEY = "stembuild-dev-code-v1";
function loadCode(): Record<string, string> { try { return JSON.parse(localStorage.getItem(CODE_KEY) ?? "{}"); } catch { return {}; } }
function saveCode(c: Record<string, string>) { try { localStorage.setItem(CODE_KEY, JSON.stringify(c)); } catch { /* full */ } }

export const PLAYGROUND: { id: string; title: string; lang: DevLang; code: string }[] = [
  { id: "playground-js", title: "hello.js", lang: "js", code: "const name = 'world';\nconsole.log(`Hello, ${name}!`);\n\nconst readings = [21.5, 23, 22.4];\nconst avg = readings.reduce((a, b) => a + b, 0) / readings.length;\nconsole.log('Average:', avg.toFixed(1));\n" },
  { id: "playground-ts", title: "types.ts", lang: "ts", code: "type Reading = { sensor: string; value: number };\n\nconst readings: Reading[] = [\n  { sensor: 'greenhouse', value: 26.5 },\n  { sensor: 'field', value: 18 },\n];\n\nfunction hottest(rs: Reading[]): Reading {\n  return rs.reduce((a, b) => (b.value > a.value ? b : a));\n}\n\nconsole.log(hottest(readings).sensor);\n// Try: hottest('oops') — the compiler stops the mistake before it runs.\n" },
  { id: "playground-py", title: "hello.py", lang: "py", code: "name = 'world'\nprint(f'Hello, {name}!')\n\nreadings = [21.5, 23, 22.4]\nprint('Average:', round(sum(readings) / len(readings), 1))\n" },
  { id: "playground-pandas", title: "analysis.py (pandas)", lang: "py", code: "import pandas as pd\n\n# Readings from a school greenhouse (real pandas, running in your browser)\ndata = pd.DataFrame({\n    'hour': [6, 8, 10, 12, 14, 16, 18],\n    'temp': [17.5, 20.1, 24.8, 29.3, 30.2, 27.4, 22.0],\n    'soil': [44, 42, 38, 33, 29, 27, 26],\n})\n\nprint(data.describe().round(1))\nprint()\nprint('Hottest hour:', data.loc[data.temp.idxmax(), 'hour'])\nprint('Correlation temp vs soil:', round(data.temp.corr(data.soil), 2))\nprint()\nprint(data[data.temp > 25])\n" },
  { id: "playground-numpy", title: "calibrate.py (NumPy)", lang: "py", code: "import numpy as np\n\n# Fit a straight line to sensor calibration points\nraw = np.array([102, 305, 511, 718, 920])   # ADC readings\nreal = np.array([10, 30, 50, 70, 90])       # reference °C\nslope, intercept = np.polyfit(raw, real, 1)\nprint(f'°C = {slope:.4f} × raw + {intercept:.2f}')\nprint('Predicted at raw=600:', round(slope * 600 + intercept, 1), '°C')\n" },
  { id: "playground-cpp", title: "sketch.cpp (ATmega328P)", lang: "cpp", code: "// Real C++: compiled by avr-gcc and run on an emulated ATmega328P (an Arduino Uno's chip).\n\nint square(int x) { return x * x; }\n\nvoid setup() {\n  Serial.begin(9600);\n  Serial.println(\"Hello from C++!\");\n  for (int i = 1; i <= 5; i++) {\n    Serial.print(i);\n    Serial.print(\" squared is \");\n    Serial.println(square(i));\n  }\n}\n\nvoid loop() {}\n" },
];

const ENGINE: Record<DevLang, string> = { js: "JavaScript · Web Worker", ts: "TypeScript 5.8 · strict", py: "Python 3.12 · Pyodide", cpp: "avr-gcc · ATmega328P emulator" };
const NOTE: Record<DevLang, string> = {
  js: "Runs in an isolated Web Worker with a 4-second limit.",
  ts: "Type-checked by the real TypeScript compiler in strict mode, then run as JavaScript.",
  py: "Real CPython running in your browser (Pyodide). The first run downloads it once, about 10 MB.",
  cpp: "Compiled by GCC for the ATmega328P (an Arduino Uno's chip) and run on an emulator of that chip. Arduino C++: String and Serial work; the standard library (iostream, vector) does not fit on this chip.",
};

export function CodePanel({ open }: { open?: string }) {
  const progress = useProgress();
  const initialPlay = PLAYGROUND.find((p) => p.id === open);
  const [sel, setSel] = useState<string>(initialPlay?.id ?? (DEV_EXERCISES.some((e) => e.id === open) ? open! : DEV_EXERCISES[0].id));
  const [lang, setLang] = useState<DevLang>("js");
  const [code, setCode] = useState<Record<string, string>>(() => (typeof window === "undefined" ? {} : loadCode()));
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<(TestRun & { typeErrors?: string[] }) | null>(null);
  const [output, setOutput] = useState<{ text: string; error?: string } | null>(null);
  const [ptab, setPtab] = useState<"tests" | "console">("tests");
  const stop = useRef({ stop: false });

  const pg = PLAYGROUND.find((p) => p.id === sel) ?? null;
  const ex = DEV_EXERCISES.find((e) => e.id === sel) ?? DEV_EXERCISES[0];
  const langs = languagesOf(ex);
  const exLang: DevLang = langs.includes(lang) ? lang : "js";
  const curLang: DevLang = pg ? pg.lang : exLang;
  const key = pg ? `play:${pg.id}` : `${ex.id}:${exLang}`;
  const source = code[key] ?? (pg ? pg.code : starterFor(ex, exLang) ?? "");
  const fileName = pg ? pg.title.split(" ")[0] : `${ex.fn}.${LANG_EXT[exLang]}`;
  const edit = (v: string) => { const next = { ...code, [key]: v }; setCode(next); saveCode(next); };
  const pick = (id: string) => { setSel(id); setResult(null); setOutput(null); setPtab(PLAYGROUND.some((p) => p.id === id) ? "console" : "tests"); };

  async function runTests() {
    setResult(null); setPtab("tests");
    try {
      let out: TestRun & { typeErrors?: string[] };
      if (exLang === "js") { setBusy("Running tests…"); out = await runJsTests(source, ex.tests); }
      else if (exLang === "ts") {
        setBusy("Type-checking…");
        const c = await compileTs(source);
        setBusy("Running tests…");
        out = { ...(await runJsTests(c.js, ex.tests)), typeErrors: c.errors };
      } else if (exLang === "py") {
        setBusy("Starting Python…");
        const py = await loadPython();
        setBusy("Running tests…");
        out = JSON.parse(String(await py.runPythonAsync(pythonHarness(source, ex.tests))));
      } else out = await runCppTests(source, CPP_TESTS[ex.id], setBusy);
      setResult(out);
      if (out.results.length && out.results.every((r) => r.pass) && !out.typeErrors?.length) earn(`ex:${ex.id}`, `${exLang}:any`, ...(ex.kind === "debug" ? ["debug:fixed"] : []));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setResult({ results: [], logs: [], note: msg.includes("Traceback") ? msg.split("\n").slice(-4).join("\n") : msg });
    }
    setBusy("");
  }

  async function runPlayground() {
    if (!pg) return;
    setOutput(null); setPtab("console");
    stop.current = { stop: false };
    try {
      if (pg.lang === "js") { setBusy("Running…"); const r = await runNode({ "main.js": source }, "main.js"); setOutput({ text: r.out, error: r.code ? `Process exited with code ${r.code}` : undefined }); }
      else if (pg.lang === "ts") {
        setBusy("Type-checking…");
        const c = await compileTs(source);
        if (c.errors.length) { setOutput({ text: "", error: `${c.errors.join("\n")}\n\nFound ${c.errors.length} error${c.errors.length === 1 ? "" : "s"}.` }); setBusy(""); return; }
        setBusy("Running…");
        const r = await runNode({ "main.js": c.js }, "main.js");
        setOutput({ text: r.out, error: r.code ? `Process exited with code ${r.code}` : undefined });
      } else if (pg.lang === "py") {
        const r = await runPython(source, setBusy);
        setOutput({ text: r.out, error: r.error });
        if (!r.error && /import\s+pandas/.test(source)) earn("py:pandas");
      } else {
        const r = await runSketch(source, { seconds: 5, onStatus: setBusy, onSerial: (s) => setOutput({ text: s }), signal: stop.current });
        setOutput({ text: `${r.serial}\n[ran 5 s on the emulated ATmega328P · ${r.flashBytes} bytes of 32 KB flash]` });
        earn("cpp:ran");
      }
    } catch (e) { setOutput({ text: "", error: pg.lang === "cpp" ? compileErrorText(e) : e instanceof Error ? e.message : String(e) }); }
    setBusy("");
  }

  const visible = result?.results.filter((r) => !r.hidden) ?? [];
  const hidden = result?.results.filter((r) => r.hidden) ?? [];
  const passed = result && result.results.length > 0 && result.results.every((r) => r.pass) && !result.typeErrors?.length;
  const failed = result ? result.results.filter((r) => !r.pass).length + (result.typeErrors?.length ?? 0) + (result.note ? 1 : 0) : 0;
  const topics = [...new Set(DEV_EXERCISES.map((e) => e.topic))];
  const run = pg ? runPlayground : runTests;

  const explorer = <>
    <Section title={`Exercises  ${DEV_EXERCISES.filter((e) => progress.has(`ex:${e.id}`)).length}/${DEV_EXERCISES.length}`}>
      {topics.map((t) => <div key={t}><div className="ide-group">{t}</div>
        <Tree label={`${t} exercises`} active={sel} onPick={pick} items={DEV_EXERCISES.filter((e) => e.topic === t).map((e) => ({ id: e.id, label: e.title, icon: "file", status: progress.has(`ex:${e.id}`) ? "done" : null, testId: `ex-${e.id}`, hint: `${e.level}${e.kind === "debug" ? " · debugging" : ""}` }))} /></div>)}
    </Section>
    <Section title="Scratch files">
      <Tree label="Scratch files" active={sel} onPick={pick} items={PLAYGROUND.map((p) => ({ id: p.id, label: p.title, icon: "file", testId: `play-${p.id}` }))} />
    </Section>
  </>;

  const main = <>
    <DocHead crumbs={pg ? ["Scratch", pg.title] : ["Exercises", ex.topic, ex.title]} meta={pg ? [LANG_NAMES[pg.lang]] : [ex.level, ex.kind === "debug" ? "Fix the bug" : "Write the function"]}>
      {!pg ? <div className="ide-seg" role="group" aria-label="Language">{(["js", "ts", "py", "cpp"] as DevLang[]).map((l) => <button key={l} type="button" aria-pressed={exLang === l} disabled={!langs.includes(l)} title={langs.includes(l) ? LANG_NAMES[l] : "Not available for this exercise"} onClick={() => { setLang(l); setResult(null); }} data-testid={`lang-${l}`}>{LANG_NAMES[l]}</button>)}</div> : null}
      <Btn icon="play" primary disabled={!!busy} onClick={() => void run()} testId={pg ? "run-code" : "run-tests"}>{busy || (pg ? "Run" : "Run tests")}</Btn>
      {busy && pg?.lang === "cpp" ? <Btn icon="stop" onClick={() => { stop.current.stop = true; }}>Stop</Btn> : null}
      <Btn icon="reset" title="Reset to the starting code" onClick={() => { edit(pg ? pg.code : starterFor(ex, exLang) ?? ""); setResult(null); setOutput(null); }} />
      <Btn icon="download" title="Download this file" onClick={() => download(fileName, source)} />
    </DocHead>
    {!pg ? <div className="ide-brief"><p>{ex.brief}</p><p className="ide-muted">{ex.why}</p></div> : null}
    <EditorTabs files={[{ id: fileName, label: fileName }]} active={fileName} right={<span className="ide-muted">{ENGINE[curLang]}</span>} />
    <CodeEditor value={source} onChange={edit} lang={curLang} label="Code" testId={pg ? "play-editor" : "ex-editor"} onRun={() => void run()} fill />
  </>;

  const bottom = <>
    <PanelTabs label="Output" value={ptab} onChange={setPtab} tabs={[{ id: "tests", label: "Tests", badge: result ? (passed ? "✓" : failed) : "" }, { id: "console", label: pg ? "Output" : "Console" }]}
      right={result && ptab === "tests" ? <span className={passed ? "ide-ok" : "ide-bad"}>{passed ? `${result.results.length} passed` : `${result.results.filter((r) => r.pass).length} passed · ${result.results.filter((r) => !r.pass).length} failed`}</span> : null} />
    <div className="ide-bottom-body">
      {ptab === "tests" ? (pg ? <p className="ide-muted">Scratch files have no tests. Open an exercise to be checked.</p> : result ? <div aria-live="polite" data-testid="test-results">
        {result.typeErrors?.length ? <pre className="ide-err">{result.typeErrors.join("\n")}</pre> : null}
        {result.note ? <pre className="ide-err">{result.note}</pre> : null}
        <ul className="ide-results">
          {visible.map((r) => <li key={r.name} className={r.pass ? "pass" : "fail"}><Icon name={r.pass ? "check" : "x"} size={14} /><span className="sr-only">{r.pass ? "Passed:" : "Failed:"}</span><span>{r.name}</span>{!r.pass ? <code>expected {r.expected}, got {r.got}{r.error ? ` (${r.error})` : ""}</code> : null}</li>)}
          {hidden.length ? <li className={hidden.every((r) => r.pass) ? "pass" : "fail"}><Icon name={hidden.every((r) => r.pass) ? "check" : "x"} size={14} /><span className="sr-only">{hidden.every((r) => r.pass) ? "Passed:" : "Failed:"}</span><span>{hidden.filter((r) => r.pass).length}/{hidden.length} hidden tests</span>{hidden.some((r) => !r.pass) ? <code>check edge cases: empty input, limits, bad data</code> : null}</li> : null}
        </ul>
        {passed ? <p className="ide-ok" data-testid="all-passed">All {result.results.length} tests passed in {LANG_NAMES[exLang]}.</p> : null}
      </div> : <p className="ide-muted">{busy || `Press Run tests (Ctrl+Enter). ${NOTE[exLang]}`}</p>)
        : pg ? (output ? <div aria-live="polite" data-testid="run-output">{output.text ? <pre className="ide-out">{output.text}</pre> : null}{output.error ? <pre className="ide-err">{output.error}</pre> : null}</div> : <p className="ide-muted">{busy || `Press Run (Ctrl+Enter). ${NOTE[pg.lang]}`}</p>)
          : result?.logs.length ? <pre className="ide-out">{result.logs.join("\n")}</pre> : <p className="ide-muted">console.log / print output from the tests appears here.</p>}
    </div>
  </>;

  return <div className="ide-panel" data-testid="code-panel"><IdeLayout title="Explorer" explorer={explorer} main={main} bottom={bottom} /></div>;
}
