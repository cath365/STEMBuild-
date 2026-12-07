"use client";

import { useRef, useState } from "react";
import { EXERCISES, WORKER_SOURCE, pythonHarness, type Lang, type TestResult } from "@/lib/equipment/coding";
import { emptyRepo, git, writeFile, type Repo } from "@/lib/equipment/gitsim";
import { TrainingPanel, downloadText } from "@/components/tools/training-panel";

// Pyodide (CPython compiled to WebAssembly), pinned. Downloaded only when a learner chooses Python.
const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";
type Pyodide = { runPythonAsync: (code: string) => Promise<unknown> };
declare global { interface Window { loadPyodide?: (opts: { indexURL: string }) => Promise<Pyodide> } }
let pyodidePromise: Promise<Pyodide> | null = null;
function loadPython() {
  if (pyodidePromise) return pyodidePromise;
  pyodidePromise = new Promise<Pyodide>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `${PYODIDE_URL}pyodide.js`;
    s.onload = () => (window.loadPyodide ? window.loadPyodide({ indexURL: PYODIDE_URL }).then(resolve, reject) : reject(new Error("Pyodide did not load")));
    s.onerror = () => { pyodidePromise = null; reject(new Error("Could not download Python. Check your connection and try again.")); };
    document.head.appendChild(s);
  });
  return pyodidePromise;
}

function runInWorker(code: string, tests: unknown[], timeoutMs = 3000): Promise<{ results: TestResult[]; logs: string[] } | { timeout: true }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
    const worker = new Worker(url);
    const timer = setTimeout(() => { worker.terminate(); URL.revokeObjectURL(url); resolve({ timeout: true }); }, timeoutMs);
    worker.onmessage = (e) => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); resolve(e.data); };
    worker.onerror = (e) => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); resolve({ results: [{ name: "your code", pass: false, got: "error", expected: "", hidden: false, error: e.message }], logs: [] }); };
    worker.postMessage({ code, tests });
  });
}

/** A standalone file that runs the same checks with plain Node.js or Python, outside STEMBuild. */
function exportFile(lang: Lang, code: string, exIndex: number) {
  const ex = EXERCISES[exIndex];
  if (lang === "js") return `${code}\n// Checks (run with: node ${ex.id}.js)\nconst assert = require("node:assert/strict");\n${ex.tests.map((t) => `assert.deepEqual(${t.call}, ${JSON.stringify(t.expect)}, ${JSON.stringify(t.name)});`).join("\n")}\nconsole.log("All ${ex.tests.length} checks passed");\n`;
  const py = (s: string) => s.replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False").replace(/\bnull\b/g, "None");
  return `${code}\n# Checks (run with: python ${ex.id}.py)\nif __name__ == "__main__":\n${ex.tests.map((t) => `    assert ${py(t.call)} == ${py(JSON.stringify(t.expect))}, ${JSON.stringify(t.name)}`).join("\n")}\n    print("All ${ex.tests.length} checks passed")\n`;
}

const START_FILES = { "README.md": "# Farm monitor\nReads soil moisture and shows it on a dashboard.\n", "app.js": "const SOIL_PIN = 34;\nconst THRESHOLD = 25;\n" };

export function SoftwareLab() {
  const [exIndex, setExIndex] = useState(0);
  const [lang, setLang] = useState<Lang>("js");
  const [code, setCode] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ results: TestResult[]; logs: string[]; note?: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  const [repo, setRepo] = useState<Repo>(() => emptyRepo(START_FILES));
  const [gitLog, setGitLog] = useState("");
  const [gitCmd, setGitCmd] = useState("git init");
  const [openFile, setOpenFile] = useState("app.js");
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const editor = useRef<HTMLTextAreaElement>(null);
  const mark = (...ids: string[]) => setDone((d) => new Set([...d, ...ids]));

  const ex = EXERCISES[exIndex];
  const key = `${ex.id}:${lang}`;
  const source = code[key] ?? ex.starter[lang];

  async function runTests() {
    setBusy(lang === "py" ? "Starting Python…" : "Running tests…");
    try {
      let out: { results: TestResult[]; logs: string[]; note?: string };
      if (lang === "js") {
        const r = await runInWorker(source, ex.tests);
        out = "timeout" in r ? { results: [], logs: [], note: "Stopped after 3 seconds: does your code have an infinite loop?" } : r;
      } else {
        const py = await loadPython();
        setBusy("Running tests…");
        const json = await py.runPythonAsync(pythonHarness(source, ex.tests));
        out = JSON.parse(String(json));
      }
      setResult(out);
      if (out.results.length && out.results.every((r) => r.pass)) {
        setPassed((p) => new Set([...p, ex.id, `${ex.id}:${lang}`]));
        mark(`pass-${ex.id}`, ...(lang === "py" ? ["python"] : []), ...(ex.kind === "debug" ? ["debug"] : []), ...(ex.level === "Advanced" ? ["advanced"] : []));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setResult({ results: [], logs: [], note: msg.includes("Traceback") || /Error/.test(msg) ? msg.split("\n").slice(-4).join("\n") : msg });
    }
    setBusy("");
  }

  function runGit(line: string) {
    const r = git(repo, line.trim());
    setRepo(r.repo);
    setGitLog((l) => `${l}$ ${line}\n${r.out ? `${r.out}\n` : ""}`.slice(-8000));
    if (Object.keys(r.repo.commits).length) mark("git-commit");
    if (Object.keys(r.repo.branches).length > 1) mark("git-branch");
    if (/Fast-forward|Merge made by/.test(r.out)) mark("git-merge");
    if (/CONFLICT/.test(r.out)) mark("git-conflict-seen");
    if (Object.values(r.repo.commits).some((c) => c.parents.length === 2) && (done.has("git-conflict-seen") || /CONFLICT/.test(r.out))) mark("git-resolved");
  }

  const passCount = EXERCISES.filter((e) => passed.has(e.id)).length;
  const steps = [
    { id: "first", title: "Pass your first exercise", task: "Pick a Beginner exercise, write the function and press Run tests until every check is green.", realLife: "Automated tests are how professional teams know code works before it ships.", done: passCount >= 1 },
    { id: "three", title: "Pass three exercises", task: "Hidden tests check edge cases you are not shown, exactly like real autograders and code review.", realLife: "Edge cases (empty lists, bad input) cause most production bugs.", done: passCount >= 3 },
    { id: "debug", title: "Fix a bug from a user report", task: "Open the Debug exercise and fix the battery-life calculation.", realLife: "Reproduce with a known answer, find the faulty line, fix, re-run the tests.", done: done.has("debug") },
    { id: "advanced", title: "Write a real algorithm", task: "Pass the Advanced MQTT topic-matching exercise.", realLife: "This is the code inside every MQTT broker, the same rules the IoT sandbox uses.", done: done.has("advanced") },
    { id: "python", title: "Solve one in Python", task: "Switch to Python (downloads once, about 10 MB) and pass any exercise.", realLife: "Python dominates data, AI and automation; JavaScript dominates the web. Engineers use both.", done: done.has("python") },
    { id: "git-commit", title: "Make your first commit", task: "In the Git panel: git init, git add ., git commit -m \"First commit\".", realLife: "Commits are save points with a message explaining why. Small, frequent commits are good practice.", done: done.has("git-commit") },
    { id: "git-merge", title: "Branch and merge", task: "git switch -c feature, change a file, commit, git switch main, git merge feature.", realLife: "Teams build each feature on its own branch, then merge it after review.", done: done.has("git-branch") && done.has("git-merge") },
    { id: "git-resolved", title: "Resolve a merge conflict", task: "Change the same line on two branches, merge, then edit the file to remove the <<<<<<< ======= >>>>>>> markers, git add and git commit.", realLife: "Conflicts are normal when people edit the same code. Resolving them carefully is a core team skill.", done: done.has("git-resolved") },
    { id: "export", title: "Run it outside STEMBuild", task: "Download your solution file and run it with Node.js or Python on any computer.", realLife: "The files are ordinary code with checks at the bottom: no STEMBuild needed.", done: done.has("export") },
  ];

  const visible = result?.results.filter((r) => !r.hidden) ?? [];
  const hidden = result?.results.filter((r) => r.hidden) ?? [];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="card stack">
        <div className="calc-head"><h2>Exercises</h2><span className="badge">{passCount}/{EXERCISES.length} passed</span></div>
        <div className="project-area-chips" role="group" aria-label="Exercise">{EXERCISES.map((e, i) => <button key={e.id} type="button" className={i === exIndex ? "chip active" : "chip"} aria-pressed={i === exIndex} onClick={() => { setExIndex(i); setResult(null); }}>{passed.has(e.id) ? "✓ " : ""}{e.title}</button>)}</div>
        <div className="inline"><span className="badge">{ex.level}</span>{ex.kind === "debug" ? <span className="badge">Debugging</span> : null}</div>
        <p><strong>{ex.title}.</strong> {ex.brief}</p>
        <p className="small muted">{ex.why}</p>
      </section>

      <section className="eq-instrument" aria-label="Code editor">
        <div className="calc-head"><h2>{ex.fn}.{lang === "js" ? "js" : "py"}</h2>
          <div className="inline">
            <div role="group" aria-label="Language" className="eq-controls">
              <button type="button" className="eq-key" aria-pressed={lang === "js"} onClick={() => { setLang("js"); setResult(null); }}>JavaScript</button>
              <button type="button" className="eq-key" aria-pressed={lang === "py"} onClick={() => { setLang("py"); setResult(null); }}>Python</button>
            </div>
          </div></div>
        <label className="sr-only" htmlFor="sl-editor">Code</label>
        <textarea id="sl-editor" ref={editor} className="studio-code" spellCheck={false} value={source} style={{ minHeight: 260 }}
          onChange={(e) => setCode({ ...code, [key]: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== "Tab" || e.shiftKey) return;
            e.preventDefault();
            const el = e.currentTarget, s = el.selectionStart, end = el.selectionEnd, indent = lang === "py" ? "    " : "  ";
            const next = source.slice(0, s) + indent + source.slice(end);
            setCode({ ...code, [key]: next });
            requestAnimationFrame(() => { if (editor.current) editor.current.selectionStart = editor.current.selectionEnd = s + indent.length; });
          }} />
        <div className="eq-controls">
          <button type="button" className="eq-key on" disabled={!!busy} onClick={() => void runTests()}>{busy || "▶ Run tests"}</button>
          <button type="button" className="eq-key" onClick={() => { setCode({ ...code, [key]: ex.starter[lang] }); setResult(null); }}>Reset</button>
          <button type="button" className="eq-key" onClick={() => { downloadText(`${ex.id}.${lang}`, exportFile(lang, source, exIndex)); mark("export"); }}>⬇ Download with checks</button>
        </div>
        {lang === "py" && !busy && !result ? <p className="small">Python runs in your browser using Pyodide. The first run downloads it once (about 10 MB); after that it is cached.</p> : null}
        {result ? <div className="stack" aria-live="polite">
          {result.note ? <pre className="studio-error">{result.note}</pre> : null}
          <ul className="eq-issues">
            {visible.map((r) => <li key={r.name} className={r.pass ? "pass" : "error"} style={{ color: "var(--ide-fg-2, #1f2933)" }}><strong>{r.pass ? "PASS" : "FAIL"}</strong> {r.name}{!r.pass ? <span className="small"> · expected {r.expected}, got {r.got}{r.error ? ` (${r.error})` : ""}</span> : null}</li>)}
            {hidden.length ? <li className={hidden.every((r) => r.pass) ? "pass" : "error"} style={{ color: "var(--ide-fg-2, #1f2933)" }}><strong>{hidden.filter((r) => r.pass).length}/{hidden.length}</strong> hidden tests passed{hidden.some((r) => !r.pass) ? " · think about edge cases: empty input, bad data, limits" : ""}</li> : null}
          </ul>
          {result.logs.length ? <><h3 className="small">Console</h3><pre className="eq-code">{result.logs.join("\n")}</pre></> : null}
        </div> : null}
      </section>

      <section className="eq-instrument" aria-labelledby="git-title">
        <div className="calc-head"><h2 id="git-title">Git</h2><span className="eq-badge">{repo.initialised ? `on ${repo.head}${repo.merging ? " (MERGING)" : ""}` : "no repository"}</span></div>
        <div className="eq-row">
          <div className="stack">
            <div className="eq-controls">{Object.keys(repo.work).sort().map((f) => <button key={f} type="button" className="eq-key" aria-pressed={f === openFile} onClick={() => setOpenFile(f)}>{f}</button>)}
              <button type="button" className="eq-key" onClick={() => { const name = window.prompt("New file name", "notes.txt"); if (name && /^[\w.-]{1,40}$/.test(name)) { setRepo(writeFile(repo, name, "")); setOpenFile(name); } }}>+ file</button></div>
            <textarea className="studio-code" aria-label={`Edit ${openFile}`} spellCheck={false} style={{ minHeight: 160 }} value={repo.work[openFile] ?? ""} onChange={(e) => setRepo(writeFile(repo, openFile, e.target.value))} />
          </div>
          <div className="stack">
            <pre className="eq-code" style={{ minHeight: 160 }} aria-live="polite">{gitLog || "Type a git command, e.g. git init"}</pre>
            <form className="eq-controls" onSubmit={(e) => { e.preventDefault(); if (gitCmd.trim()) runGit(gitCmd); setGitCmd("git "); }}>
              <label className="field" style={{ flex: 1 }}><span className="sr-only">Git command</span><input className="input" value={gitCmd} onChange={(e) => setGitCmd(e.target.value)} style={{ fontFamily: "var(--ds-mono)" }} autoComplete="off" spellCheck={false} /></label>
              <button className="eq-key on">Run</button>
            </form>
            <div className="eq-controls">{["git status", "git add .", "git log --oneline", "git branch"].map((c) => <button key={c} type="button" className="eq-key" onClick={() => runGit(c)}>{c}</button>)}</div>
          </div>
        </div>
      </section>
    </div>
    <TrainingPanel title="Write, test and version real code" intro="Solve practical problems from IoT, networking and electronics in JavaScript or Python, checked by hidden tests, and learn the Git workflow every software team uses." steps={steps}
      safety={["Never paste passwords, API keys or personal data into code you share or commit.", "Code from the internet can be harmful: read it before you run it.", "Commit messages are permanent history: keep them professional and clear."]} />
  </div>;
}
