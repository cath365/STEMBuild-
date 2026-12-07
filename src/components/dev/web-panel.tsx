"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WEB_PROJECTS, webDocument, type WebFiles } from "@/lib/dev/web";
import { earn, useProgress } from "./progress";
import { CodeEditor, download } from "./ui";
import { Btn, DocHead, EditorTabs, Icon, IdeLayout, PanelTabs, Section, Tree, type IconName } from "./ide";

const FILES_KEY = "stembuild-dev-web-v1";
const STORE_KEY = "stembuild-dev-web-storage-v1";
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") as T; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
const DEVICES: Record<"phone" | "tablet" | "desktop", { w: number; h: number; label: string; icon: IconName }> = { phone: { w: 375, h: 667, label: "Phone", icon: "phone" }, tablet: { w: 768, h: 1024, label: "Tablet", icon: "tablet" }, desktop: { w: 1024, h: 720, label: "Desktop", icon: "desktop" } };
type Device = keyof typeof DEVICES;
type CheckResult = { name: string; pass: boolean; skipped?: boolean; error?: string };

export function WebPanel({ open }: { open?: string }) {
  const progress = useProgress();
  const [id, setId] = useState(WEB_PROJECTS.some((p) => p.id === open) ? open! : WEB_PROJECTS[0].id);
  const [all, setAll] = useState<Record<string, WebFiles>>(() => (typeof window === "undefined" ? {} : load(FILES_KEY, {})));
  const [storage, setStorage] = useState<Record<string, Record<string, string>>>(() => (typeof window === "undefined" ? {} : load(STORE_KEY, {})));
  const [file, setFile] = useState<keyof WebFiles>("html");
  const [device, setDevice] = useState<Device>("desktop");
  const [runId, setRunId] = useState(1);
  const [checking, setChecking] = useState(false);
  const [results, setResults] = useState<CheckResult[] | null>(null);
  const [passedAt, setPassedAt] = useState<Record<string, true>>({});
  const [logs, setLogs] = useState<string[]>([]);
  const frame = useRef<HTMLIFrameElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [ptab, setPtab] = useState<"checks" | "console">("checks");

  const project = WEB_PROJECTS.find((p) => p.id === id)!;
  const files = all[id] ?? project.files;
  const tag = `${id}-${runId}`;
  // The page is rebuilt only when Run/Check is pressed (like saving and reloading), not on each key.
  const [shown, setShown] = useState(() => ({ files, checks: false, store: storage[id] ?? {} }));
  const doc = useMemo(() => webDocument(shown.files, shown.checks ? project.checks : null, tag, shown.store), [shown, project, tag]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { stembuildWeb?: string; results?: CheckResult[]; log?: string; storage?: Record<string, string> };
      if (!d || d.stembuildWeb !== tag || e.source !== frame.current?.contentWindow) return;
      if (d.log) setLogs((l) => [...l, d.log!].slice(-50));
      if (d.storage) setStorage((s) => { const n = { ...s, [id]: d.storage! }; save(STORE_KEY, n); return n; });
      if (d.results) {
        setChecking(false);
        setResults(d.results);
        setPtab("checks");
        setPassedAt((p) => { const n = { ...p }; for (const r of d.results!) if (r.pass) n[`${id}:${r.name}`] = true; if (project.checks.every((c) => n[`${id}:${c.name}`])) earn(`web:${id}`); return n; });
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [tag, id, project]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, (el.clientWidth - 16) / DEVICES[device].w, (el.clientHeight - 16) / DEVICES[device].h)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [device]);

  const edit = (v: string) => { const n = { ...all, [id]: { ...files, [file]: v } }; setAll(n); save(FILES_KEY, n); };
  const run = (checks: boolean) => { setLogs([]); setResults(null); setChecking(checks); setShown({ files, checks, store: storage[id] ?? {} }); setRunId((r) => r + 1); };
  const pick = (pid: string) => { const p = WEB_PROJECTS.find((x) => x.id === pid)!; setId(pid); setResults(null); setLogs([]); setShown({ files: all[pid] ?? p.files, checks: false, store: storage[pid] ?? {} }); setRunId((r) => r + 1); };
  const passedCount = project.checks.filter((c) => passedAt[`${id}:${c.name}`]).length;
  const FILE_NAMES: Record<keyof WebFiles, string> = { html: "index.html", css: "style.css", js: "script.js" };
  const reset = () => { const n = { ...all }; delete n[id]; setAll(n); save(FILES_KEY, n); setStorage((s) => { const m = { ...s }; delete m[id]; save(STORE_KEY, m); return m; }); setShown({ files: project.files, checks: false, store: {} }); setRunId((r) => r + 1); };
  const failing = results ? results.filter((r) => !r.pass && !r.skipped).length : 0;

  const explorer = <>
    <Section title={`Projects  ${WEB_PROJECTS.filter((p) => progress.has(`web:${p.id}`)).length}/${WEB_PROJECTS.length}`}>
      <Tree label="Web projects" active={id} onPick={pick} items={WEB_PROJECTS.map((p) => ({ id: p.id, label: p.title, icon: "folder", status: progress.has(`web:${p.id}`) ? "done" : null, testId: `webp-${p.id}`, hint: `${p.level} · ${p.track}` }))} />
    </Section>
    <Section title="Files">
      <Tree label="Files" active={file} onPick={(f) => setFile(f as keyof WebFiles)} items={(["html", "css", "js"] as const).map((f) => ({ id: f, label: FILE_NAMES[f], icon: "file", testId: `webfile-${f}` }))} />
    </Section>
  </>;

  const main = <>
    <DocHead crumbs={["Web", project.title]} meta={[project.level, `${passedCount}/${project.checks.length} checks`]}>
      <Btn icon="play" onClick={() => run(false)} testId="web-run" title="Reload the preview (Ctrl+Enter)">Run</Btn>
      <Btn icon="check" primary disabled={checking} onClick={() => run(true)} testId="web-check">{checking ? "Checking…" : "Check page"}</Btn>
      <Btn icon="reset" title="Reset to the starting files" onClick={reset} />
      <Btn icon="download" title="Download the page as one HTML file" onClick={() => download(`${id}.html`, webDocument(files, null, "download").replace(/<script>\(function\(\)\{var data=[\s\S]*?<\/script>/, ""), "text/html")} />
    </DocHead>
    <div className="ide-brief"><p>{project.brief}</p></div>
    <div className="ide-split">
      <div className="ide-split-pane">
        <EditorTabs files={(["html", "css", "js"] as const).map((f) => ({ id: f, label: FILE_NAMES[f] }))} active={file} onPick={(f) => setFile(f as keyof WebFiles)} />
        <CodeEditor value={files[file]} onChange={edit} lang={file} label={`Edit ${file}`} testId="web-editor" onRun={() => run(false)} fill />
      </div>
      <div className="ide-split-pane">
        <div className="ide-etabs"><div className="ide-preview-url"><Icon name="globe" size={13} />preview · {DEVICES[device].w}px</div>
          <div className="ide-seg" role="group" aria-label="Screen size">{(Object.keys(DEVICES) as Device[]).map((d) => <button key={d} type="button" aria-pressed={device === d} title={`${DEVICES[d].label} (${DEVICES[d].w}px)`} onClick={() => { setDevice(d); setResults(null); setShown((v) => ({ ...v, store: storage[id] ?? {} })); setRunId((r) => r + 1); }} data-testid={`device-${d}`}><Icon name={DEVICES[d].icon} size={14} />{DEVICES[d].label}</button>)}</div></div>
        <div className="dev-frame-wrap" ref={wrap}>
          <iframe key={tag} ref={frame} title="Your page" sandbox="allow-scripts allow-modals" srcDoc={doc} data-testid="web-frame"
            style={{ width: DEVICES[device].w, height: DEVICES[device].h, transform: `scale(${scale})` }} className={device === "phone" ? "phone" : ""} />
        </div>
      </div>
    </div>
  </>;

  const bottom = <>
    <PanelTabs label="Results" value={ptab} onChange={setPtab} tabs={[{ id: "checks", label: "Checks", badge: results ? (failing ? failing : "✓") : "" }, { id: "console", label: "Console", badge: logs.length || "" }]}
      right={<span className="ide-muted">{passedCount}/{project.checks.length} checks passed</span>} />
    <div className="ide-bottom-body">
      {ptab === "checks" ? (results ? <div aria-live="polite" data-testid="web-results"><ul className="ide-results">
        {results.map((r) => { const c = project.checks.find((x) => x.name === r.name)!; const ok = r.pass || (r.skipped && passedAt[`${id}:${r.name}`]); return <li key={r.name} className={r.skipped && !ok ? "skip" : ok ? "pass" : "fail"}><Icon name={ok ? "check" : r.skipped ? "dot" : "x"} size={14} /><span className="sr-only">{ok ? "Passed:" : r.skipped ? "Not checked at this size:" : "Failed:"}</span><span>{r.name}</span>{r.skipped && !ok ? <code>switch screen size and check again</code> : !ok ? <code>hint: {c.hint}{r.error ? ` (${r.error})` : ""}</code> : null}</li>; })}
      </ul>{passedCount === project.checks.length ? <p className="ide-ok" data-testid="web-passed">Every check passed.</p> : null}</div>
        : <p className="ide-muted">{checking ? "Checking…" : "Press Check page to test your page the way an end-to-end test checks a real website."}</p>)
        : logs.length ? <pre className="ide-out" data-testid="web-console">{logs.join("\n")}</pre> : <p className="ide-muted">console.log output and errors from your page appear here.</p>}
    </div>
  </>;

  return <div className="ide-panel" data-testid="web-panel"><IdeLayout title="Explorer" explorer={explorer} main={main} bottom={bottom} bottomHeight={28} /></div>;
}
