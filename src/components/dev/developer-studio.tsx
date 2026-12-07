"use client";

// Developer Studio: real software-development tools in the browser, laid out like a desktop IDE —
// activity bar, explorer, editor, bottom panel, status bar. Code in JavaScript, TypeScript, Python
// and C++ checked by tests; web pages with a live preview; SQL on SQLite; a terminal with Git, a
// practice Git host with pull requests and CI; an HTTP client and tools; a Python debugger; and
// learning paths that tie them together.

import { useState } from "react";
import { ALL_KEYS, type Tab } from "@/lib/dev/careers";
import { CodePanel } from "./code-panel";
import { WebPanel } from "./web-panel";
import { SqlPanel } from "./sql-panel";
import { TerminalPanel } from "./terminal-panel";
import { ApiPanel } from "./api-panel";
import { DebugPanel } from "./debug-panel";
import { CareersPanel } from "./careers-panel";
import { Icon, type IconName } from "./ide";
import { useProgress } from "./progress";

const TABS: { id: Tab; label: string; icon: IconName; hint: string }[] = [
  { id: "careers", label: "Paths", icon: "home", hint: "Learning paths" },
  { id: "code", label: "Code", icon: "code", hint: "Code: JavaScript, TypeScript, Python, C++" },
  { id: "web", label: "Web", icon: "globe", hint: "Web: HTML, CSS, JavaScript" },
  { id: "sql", label: "Data", icon: "database", hint: "Database: SQL on SQLite" },
  { id: "terminal", label: "Git", icon: "terminal", hint: "Terminal, Git and pull requests" },
  { id: "api", label: "API", icon: "api", hint: "API client and developer tools" },
  { id: "debug", label: "Debug", icon: "bug", hint: "Python debugger" },
];

export function DeveloperStudio() {
  const [tab, setTab] = useState<Tab>("careers");
  const [open, setOpen] = useState<{ value?: string; n: number }>({ n: 0 });
  const progress = useProgress();
  const go = (t: Tab, value?: string) => { setTab(t); setOpen((o) => ({ value, n: o.n + 1 })); };
  // Panels are re-created when a learning-path step opens a specific exercise, so they start on it.
  const k = `${tab}-${open.n}`;
  const done = ALL_KEYS.filter((key) => progress.has(key)).length;
  const current = TABS.find((t) => t.id === tab)!;
  return <div className="ide" data-testid="developer-studio">
    <nav className="ide-activity" role="tablist" aria-label="Developer Studio" aria-orientation="vertical">
      {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} aria-label={t.hint} title={t.hint} onClick={() => go(t.id)} data-testid={`devtab-${t.id}`}>
        <Icon name={t.icon} size={22} /><span>{t.label}</span>
      </button>)}
    </nav>
    <div className="ide-workspace" role="tabpanel" aria-label={current.hint}>
      {tab === "careers" ? <CareersPanel key={k} onOpen={go} /> : null}
      {tab === "code" ? <CodePanel key={k} open={open.value} /> : null}
      {tab === "web" ? <WebPanel key={k} open={open.value} /> : null}
      {tab === "sql" ? <SqlPanel key={k} open={open.value} /> : null}
      {tab === "terminal" ? <TerminalPanel key={k} /> : null}
      {tab === "api" ? <ApiPanel key={k} /> : null}
      {tab === "debug" ? <DebugPanel key={k} /> : null}
    </div>
    <footer className="ide-status">
      <span><Icon name={current.icon} size={13} />{current.hint}</span>
      <span className="ide-status-right"><span>Runs locally in your browser</span><span data-testid="status-progress">{done}/{ALL_KEYS.length} path tasks done</span></span>
    </footer>
  </div>;
}
