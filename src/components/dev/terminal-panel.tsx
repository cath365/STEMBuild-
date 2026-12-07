"use client";

import { useRef, useState } from "react";
import { commitHash, emptyRepo, writeFile, type Repo } from "@/lib/equipment/gitsim";
import { emptyHub, mergeable, mergePull, openPull, pullDiff, updatePull, type Hub } from "@/lib/dev/hub";
import { newShell, runShell, type Exec, type ShellState } from "@/lib/dev/shell";
import { isPractice, PRACTICE_HOST } from "@/lib/dev/api";
import { runCi, runNode, runPython } from "./runtimes";
import { send } from "./api-store";
import { earn } from "./progress";
import { CodeEditor } from "./ui";
import { Btn, DocHead, EditorTabs, Icon, IdeLayout, PanelTabs, Section, Tree } from "./ide";

const KEY = "stembuild-dev-terminal-v1";
const REMOTE_URL = "https://git.stembuild.local/learner/farm-monitor.git";
const START: Record<string, string> = {
  "README.md": "# Farm monitor\n\nAlarms for a school greenhouse.\n\nRun the tests with `npm test`.\n",
  "package.json": "{\n  \"name\": \"farm-monitor\",\n  \"version\": \"1.0.0\",\n  \"scripts\": { \"test\": \"node --test\" }\n}\n",
  "src/alarm.js": "// Returns 'ALARM' when the temperature is at or above the limit.\nfunction tempAlarm(tempC, limitC) {\n  return tempC >= limitC ? 'ALARM' : 'ok';\n}\n\nmodule.exports = { tempAlarm };\n",
  "tests/alarm.test.js": "const assert = require('assert');\nconst { tempAlarm } = require('../src/alarm');\n\nassert.strictEqual(tempAlarm(35, 30), 'ALARM');\nassert.strictEqual(tempAlarm(30, 30), 'ALARM');\nassert.strictEqual(tempAlarm(20, 30), 'ok');\nconsole.log('tempAlarm: 3 checks');\n",
  "app.js": "const { tempAlarm } = require('./src/alarm');\n\nconst readings = [24, 29, 31, 27];\nfor (const t of readings) {\n  console.log(`${t} °C -> ${tempAlarm(t, 30)}`);\n}\n",
};
type Saved = { repo: Repo; shell: ShellState; hub: Hub; used: string[] };
function loadSaved(): Saved {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? "") as Saved; if (s.repo && s.shell && s.hub) return { ...s, used: s.used ?? [] }; } catch { /* fresh */ }
  return { repo: emptyRepo(START), shell: newShell(), hub: emptyHub(), used: [] };
}

const TASKS = [
  { title: "Look around", cmds: ["ls", "cat README.md", "cd src", "ls", "cd .."] },
  { title: "Run the app and its tests", cmds: ["node app.js", "npm test"] },
  { title: "First commit", cmds: ["git init", "git add .", "git commit -m \"First version\""] },
  { title: "Publish to the host", cmds: [`git remote add origin ${REMOTE_URL}`, "git push -u origin main"] },
  { title: "Work on a branch", cmds: ["git switch -c humidity", "(edit src/alarm.js and the test in the editor)", "npm test", "git add .", "git commit -m \"Add humidity alarm\"", "git push -u origin humidity"] },
  { title: "Pull request", cmds: ["Pull requests → New pull request → humidity into main", "Run checks, review, approve, merge", "git switch main", "git pull origin main"] },
];

export function TerminalPanel() {
  const [saved, setSaved] = useState<Saved>(() => (typeof window === "undefined" ? { repo: emptyRepo(START), shell: newShell(), hub: emptyHub(), used: [] } : loadSaved()));
  const { repo, shell, hub } = saved;
  const [lines, setLines] = useState<string[]>(["STEMBuild terminal: a Linux-style shell over your project. Type 'help' to see the commands.", ""]);
  const [input, setInput] = useState("");
  const [histPos, setHistPos] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState("src/alarm.js");
  const [view, setView] = useState<"files" | "host">("files");
  const [prForm, setPrForm] = useState({ head: "", base: "main", title: "" });
  const [prError, setPrError] = useState("");
  const [openPr, setOpenPr] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [protect, setProtect] = useState(true);
  const [btab, setBtab] = useState<"terminal" | "guide">("terminal");
  const screen = useRef<HTMLPreElement>(null);

  const persist = (s: Saved) => { setSaved(s); try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ } };
  const print = (...t: string[]) => { setLines((l) => [...l, ...t].slice(-600)); requestAnimationFrame(() => { if (screen.current) screen.current.scrollTop = screen.current.scrollHeight; }); };
  const prompt = `learner@stembuild:/project${shell.cwd ? `/${shell.cwd}` : ""}${repo.initialised ? ` (${repo.head})` : ""}$`;

  function noteEarned(s: Saved, cmd: string) {
    const used = new Set(s.used);
    const word = cmd.trim().split(/\s+/)[0];
    if (["ls", "cd", "mkdir", "cat", "pwd", "touch"].includes(word)) used.add(word);
    if (/^echo .*>/.test(cmd.trim())) used.add("echo>");
    if (used.size >= 4 && used.has("echo>")) earn("term:basics");
    if (Object.keys(s.repo.commits).length) earn("git:commit");
    if (s.repo.remote && Object.values(s.repo.remote.branches).some(Boolean)) earn("git:push");
    return [...used];
  }

  async function exec(e: Exec, r: Repo) {
    if (e.kind === "node" || e.kind === "python") {
      if (e.kind === "node") {
        const out = await runNode(r.work, e.file, e.args);
        print(...(out.out ? out.out.split("\n") : []));
        if (out.code === 0) earn("term:node");
        return;
      }
      const out = await runPython(r.work[e.file], (s) => print(`(${s})`));
      print(...(out.out ? out.out.replace(/\n$/, "").split("\n") : []), ...(out.error ? out.error.split("\n") : []));
      if (!out.error) earn("term:node");
    } else if (e.kind === "npm-test") {
      const res = await runCi(r.work);
      if (!res.length) { print("No test files found (name them *.test.js)."); return; }
      for (const t of res) print(`${t.pass ? "✔" : "✖"} ${t.file}`, ...t.output.split("\n").map((l) => `    ${l}`));
      const failed = res.filter((t) => !t.pass).length;
      print(`ℹ tests ${res.length}`, `ℹ pass ${res.length - failed}`, `ℹ fail ${failed}`);
    } else if (e.kind === "curl") {
      const res = await send({ method: e.method, url: e.url, headers: e.headers, body: e.body });
      if (res.status === 0) print(`curl: (6) ${res.body.split("\n")[0]}`);
      else print(...res.body.split("\n"), ...(res.status >= 400 ? [`(HTTP ${res.status} ${res.statusText})`] : []));
      if (isPractice(e.url) && res.status > 0 && res.status < 400) earn("api:curl");
    }
  }

  async function submit(line: string) {
    print(`${prompt} ${line}`);
    setInput(""); setHistPos(-1);
    // a && b: run b only if a worked (errors here start with the command name, "fatal:" or "error:").
    let cur: Saved = saved;
    const parts = line.split("&&").map((p) => p.trim()).filter(Boolean);
    setBusy(true);
    try {
      for (const [i, cmd] of parts.entries()) {
        const r = runShell(cur.repo, cur.shell, cmd);
        // History keeps the whole line once, as a real shell does.
        if (parts.length > 1) r.shell.history = i === 0 ? [...r.shell.history.slice(0, -1), line] : cur.shell.history;
        if (r.clear) setLines([]);
        if (r.out) print(...r.out.split("\n"));
        cur = { ...cur, repo: r.repo, shell: r.shell };
        cur.used = noteEarned(cur, cmd);
        persist(cur);
        if (r.exec) await exec(r.exec, r.repo);
        if (/^(fatal|error|usage)|: (command not found|cannot|No such)/m.test(r.out)) break;
      }
    } finally { setBusy(false); }
  }

  function teammatePush() {
    if (!repo.remote?.branches.main) { print("(The host has no main branch yet: push yours first.)"); return; }
    const r: Repo = structuredClone(repo);
    const base = r.remote!.branches.main!;
    const tree = { ...r.commits[base].tree, "README.md": `${r.commits[base].tree["README.md"] ?? ""}\nMaintained by the greenhouse club.\n` };
    r.counter++;
    const id = commitHash(`teammate|${base}|${r.counter}`);
    r.commits[id] = { id, parents: [base], message: "Update README (by Mutale)", tree };
    r.remote!.branches.main = id;
    persist({ ...saved, repo: r });
    print("(Mutale pushed a commit to main on the host. Your next push to main will be rejected until you pull.)");
  }

  const pr = hub.pulls.find((p) => p.number === openPr) ?? null;
  const remoteBranches = Object.keys(repo.remote?.branches ?? {}).filter((b) => repo.remote!.branches[b]);

  async function runChecks(n: number) {
    const p = hub.pulls.find((x) => x.number === n)!;
    const head = repo.remote!.branches[p.head]!;
    const files = await runCi(repo.commits[head].tree);
    const status = !files.length ? "none" : files.every((f) => f.pass) ? "passed" : "failed";
    const h = updatePull(hub, n, { checks: { status, commit: head, files } });
    persist({ ...saved, hub: h });
    if (status === "passed") earn("ci:passed");
  }

  const files = Object.keys(repo.work).sort();
  const sel = view === "files" ? `file:${file}` : openPr ? `pr:${openPr}` : "pr:new";
  const pickItem = (id: string) => {
    if (id.startsWith("file:")) { setFile(id.slice(5)); setView("files"); return; }
    setView("host"); setPrError("");
    setOpenPr(id === "pr:new" ? null : Number(id.slice(3)));
  };
  const resetProject = () => { if (window.confirm("Start the project again? Your files, commits and pull requests here will be deleted.")) { persist({ repo: emptyRepo(START), shell: newShell(), hub: emptyHub(), used: saved.used }); setLines(["Project reset.", ""]); } };

  const explorer = <>
    <Section title="farm-monitor" actions={<Btn icon="reset" title="Reset the project" onClick={resetProject} />}>
      <Tree label="Files" active={sel} onPick={pickItem} items={files.map((f) => ({ id: `file:${f}`, label: f, icon: "file", testId: `file-${f}` }))} />
    </Section>
    <Section title="Source control">
      <div className="ide-kv"><span><Icon name="branch" size={13} />{repo.initialised ? repo.head : "not a repository"}{repo.merging ? " (merging)" : ""}</span>
        <span className="ide-muted">{repo.remote ? `origin → ${repo.remote.url.replace("https://", "")}` : "no remote"}</span>
        {Object.keys(repo.branches).length ? <span className="ide-muted">local: {Object.keys(repo.branches).join(", ")}</span> : null}
        {remoteBranches.length ? <span className="ide-muted">on host: {remoteBranches.join(", ")}</span> : null}
      </div>
      <Tree label="Team" active="" onPick={teammatePush} items={[{ id: "teammate", label: "Simulate a teammate's push", icon: "cloud", testId: "teammate-push", hint: "Mutale pushes a commit to main on the host" }]} />
    </Section>
    <Section title={`Pull requests  ${hub.pulls.filter((p) => p.state === "open").length} open`}>
      <Tree label="Pull requests" active={sel} onPick={pickItem} items={[
        { id: "pr:new", label: "New pull request", icon: "plus", testId: "host-tab" },
        ...[...hub.pulls].reverse().map((p) => ({ id: `pr:${p.number}`, label: `#${p.number} ${p.title}`, icon: "pr" as const, status: p.state === "merged" ? "done" as const : p.state === "closed" ? "fail" as const : null, hint: `${p.head} → ${p.base} · ${p.state}` })),
      ]} />
    </Section>
  </>;

  const fileView = <>
    <DocHead crumbs={["farm-monitor", ...file.split("/")]} meta={[repo.initialised ? `branch ${repo.head}` : "not committed"]} />
    {file in repo.work ? <><EditorTabs files={[{ id: file, label: file.split("/").pop()! }]} active={file} />
      <CodeEditor value={repo.work[file]} onChange={(v) => persist({ ...saved, repo: writeFile(repo, file, v) })} lang={file.split(".").pop() ?? ""} label={`Edit ${file}`} testId="term-editor" fill /></>
      : <p className="ide-muted ide-pad">Pick a file in the explorer.</p>}
  </>;

  const hostView = <div className="ide-doc" data-testid="host">
    {!repo.remote ? <p className="ide-muted">No remote yet. In the terminal: <code>git remote add origin {REMOTE_URL}</code>, then <code>git push -u origin main</code>.</p> : !pr ? <>
      <h3>New pull request</h3>
      <div className="ide-form">
        <label>Compare<select value={prForm.head} onChange={(e) => setPrForm({ ...prForm, head: e.target.value, title: prForm.title || e.target.value })} data-testid="pr-head"><option value="">choose a branch</option>{remoteBranches.filter((b) => b !== prForm.base).map((b) => <option key={b}>{b}</option>)}</select></label>
        <label>Base<select value={prForm.base} onChange={(e) => setPrForm({ ...prForm, base: e.target.value })}>{remoteBranches.map((b) => <option key={b}>{b}</option>)}</select></label>
        <label className="grow">Title<input value={prForm.title} onChange={(e) => setPrForm({ ...prForm, title: e.target.value })} data-testid="pr-title" /></label>
        <Btn icon="pr" primary onClick={() => { const r = openPull(repo, hub, prForm); setPrError(r.error ?? ""); if (!r.error) { persist({ ...saved, hub: r.hub }); setOpenPr(r.hub.pulls.at(-1)!.number); } }} testId="pr-create">Create pull request</Btn>
      </div>
      {prError ? <p className="ide-bad">{prError}</p> : null}
      <label className="ide-check"><input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} /> Protect main: require passing checks and an approving review before merging</label>
    </> : <div className="ide-pr" data-testid="pr-view">
      <h3>{pr.title} <span className="ide-muted">#{pr.number}</span> <span className={`ide-state ${pr.state}`} data-testid="pr-state">{pr.state}</span></h3>
      <p className="ide-muted"><Icon name="branch" size={13} /> {pr.head} → {pr.base}</p>
      <div className="ide-label">Files changed</div>
      {pullDiff(repo, pr).map((d) => <details key={d.file} open className="ide-diff-file"><summary>{d.file} <span className="ide-muted">{d.status}</span></summary><pre className="ide-diff">{d.lines.map((l, i) => <span key={i} className={l.op === "+" ? "add" : l.op === "-" ? "del" : ""}>{l.op}{l.text}{"\n"}</span>)}</pre></details>)}
      <div className="ide-label">Checks</div>
      {pr.checks ? <div data-testid="pr-checks" className="ide-checks"><p className={pr.checks.status === "passed" ? "ide-ok" : "ide-bad"}>{pr.checks.status === "passed" ? "All checks passed" : pr.checks.status === "none" ? "No tests found (*.test.js)" : "Some checks failed"}{pr.checks.commit !== repo.remote.branches[pr.head] ? " (for an older commit: run again)" : ""}</p>
        {pr.checks.files.map((f) => <details key={f.file}><summary><Icon name={f.pass ? "check" : "x"} size={13} className={f.pass ? "ok" : "bad"} /> {f.file}</summary><pre className="ide-out">{f.output}</pre></details>)}</div> : <p className="ide-muted">Not run yet.</p>}
      {pr.state === "open" ? <>
        <div className="ide-actions"><Btn icon="play" onClick={() => void runChecks(pr.number)} testId="pr-run-checks">Run checks</Btn>
          <Btn icon="check" disabled={pr.approved} onClick={() => persist({ ...saved, hub: updatePull(hub, pr.number, { approved: true, comments: [...pr.comments, { author: "Reviewer (Mr Banda)", text: "Approved: looks good to me." }] }) })} testId="pr-approve">{pr.approved ? "Approved" : "Approve"}</Btn></div>
        <div className="ide-label">Conversation</div>
        <ul className="ide-comments">{pr.comments.map((c, i) => <li key={i}><b>{c.author}</b> {c.text}</li>)}</ul>
        <form className="ide-form" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) { persist({ ...saved, hub: updatePull(hub, pr.number, { comments: [...pr.comments, { author: "You", text: comment.trim() }] }) }); setComment(""); } }}><label className="grow">Comment<input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Leave a comment" /></label><Btn icon="comment" type="submit">Comment</Btn></form>
        {(() => { const m = mergeable(repo, pr); return m.ok ? null : <p className="ide-bad">Conflicts with {pr.base}: {m.conflicts.join(", ")}</p>; })()}
        <div className="ide-actions"><Btn icon="pr" primary onClick={() => {
          const r = mergePull(repo, hub, pr.number, { requireChecks: protect, requireReview: protect });
          setPrError(r.error ?? "");
          if (!r.error) { persist({ ...saved, repo: r.repo, hub: r.hub }); if (protect) earn("git:pr-merged"); print(`(Pull request #${pr.number} merged into ${pr.base} on the host. Run: git switch ${pr.base} && git pull origin ${pr.base})`); }
        }} testId="pr-merge">Merge pull request</Btn>
          <Btn onClick={() => persist({ ...saved, hub: updatePull(hub, pr.number, { state: "closed" }) })}>Close</Btn>
          <label className="ide-check"><input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} /> Branch protection</label></div>
        {prError ? <p className="ide-bad" data-testid="pr-error">{prError}</p> : null}
      </> : pr.state === "merged" ? <p className="ide-ok">Merged as {pr.mergedAs}. Bring it to your computer with <code>git switch {pr.base}</code> then <code>git pull origin {pr.base}</code>.</p> : null}
    </div>}
  </div>;

  const main = view === "files" ? fileView : <><DocHead crumbs={["git.stembuild.local", "learner/farm-monitor", pr ? `Pull request #${pr.number}` : "New pull request"]} />{hostView}</>;

  const bottom = <>
    <PanelTabs label="Panel" value={btab} onChange={setBtab} tabs={[{ id: "terminal", label: "Terminal" }, { id: "guide", label: "Guide" }]} right={<span className="ide-muted">bash · /project</span>} />
    {btab === "terminal" ? <div className="ide-term">
      <pre ref={screen} className="ide-screen" data-testid="terminal-screen" onClick={() => document.getElementById("dev-term-input")?.focus()}>{lines.join("\n")}</pre>
      <form className="ide-prompt" onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(input); }}>
        <label htmlFor="dev-term-input">{prompt}</label>
        <input id="dev-term-input" value={input} disabled={busy} onChange={(e) => setInput(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} data-testid="terminal-input"
          onKeyDown={(e) => {
            const h = shell.history;
            if (e.key === "ArrowUp" && h.length) { e.preventDefault(); const p = histPos < 0 ? h.length - 1 : Math.max(0, histPos - 1); setHistPos(p); setInput(h[p]); }
            if (e.key === "ArrowDown" && histPos >= 0) { e.preventDefault(); const p = histPos + 1; if (p >= h.length) { setHistPos(-1); setInput(""); } else { setHistPos(p); setInput(h[p]); } }
          }} />
      </form>
    </div> : <div className="ide-bottom-body"><ol className="ide-guide">{TASKS.map((t) => <li key={t.title}><b>{t.title}</b><div>{t.cmds.map((c) => c.startsWith("(") || !/^[a-z]/.test(c) || c.startsWith("Open") || c.startsWith("Run checks") ? <span key={c} className="ide-muted">{c}</span> : <button key={c} type="button" className="ide-cmd" onClick={() => { setInput(c); setBtab("terminal"); }}>{c}</button>)}</div></li>)}</ol>
      <p className="ide-muted">Also try <button type="button" className="ide-cmd" onClick={() => { setInput(`curl ${PRACTICE_HOST}/sensors`); setBtab("terminal"); }}>curl {PRACTICE_HOST}/sensors</button></p></div>}
  </>;

  return <div className="ide-panel" data-testid="terminal-panel"><IdeLayout title="Explorer" explorer={explorer} main={main} bottom={bottom} bottomHeight={46} /></div>;
}
