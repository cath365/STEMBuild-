"use client";

// The Developer Studio's IDE shell pieces: line icons, the explorer/editor/panel layout, explorer
// trees, panel tabs and toolbar buttons. Styled in developer.css (.ide-*).

import { useState, type ReactNode } from "react";

const PATHS: Record<string, string> = {
  home: "M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  code: "M9 7 4 12l5 5M15 7l5 5-5 5",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 0c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9m0-18C9.5 5.5 8.5 8.5 8.5 12s1 6.5 3.5 9M3.5 9h17M3.5 15h17",
  database: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  terminal: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm3 4 3 3-3 3m5 0h5",
  api: "M7 8 3 12l4 4M17 8l4 4-4 4M14 5l-4 14",
  bug: "M8 8V6a4 4 0 0 1 8 0v2M6 10h12v4a6 6 0 0 1-12 0zm-3 1h3m12 0h3M3 17h3.5m11 0H21M12 10v10M5 6l2 2m12-2-2 2",
  play: "M7 5v14l11-7z",
  stop: "M7 7h10v10H7z",
  check: "M5 12.5 10 17l9-10",
  x: "M6 6l12 12M18 6 6 18",
  dot: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  chevron: "M9 6l6 6-6 6",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  folder: "M3 6h6l2 2h10v11H3z",
  branch: "M6 4v10m0 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 6a2 2 0 1 0 0 .01M18 8c0 5-6 4-11 8",
  pr: "M6 4a2 2 0 1 0 0 .01M6 6v12m0 0a2 2 0 1 0 0 .01M18 18a2 2 0 1 0 0 .01M18 16V9a3 3 0 0 0-3-3h-4m0 0 2-2m-2 2 2 2",
  reset: "M4 4v6h6M5 10a8 8 0 1 1 1.5 6.5",
  download: "M12 4v11m0 0-4-4m4 4 4-4M5 20h14",
  step: "M5 5v14M9 12h10m0 0-4-4m4 4-4 4",
  back: "M19 5v14M15 12H5m0 0 4-4m-4 4 4 4",
  first: "M6 5v14M18 6l-8 6 8 6",
  last: "M18 5v14M6 6l8 6-8 6",
  phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm3 15h2",
  tablet: "M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm5 15h2",
  desktop: "M3 5h18v11H3zm6 15h6m-3-4v4",
  shield: "M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z",
  layers: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
  chart: "M4 20V10m6 10V4m6 16v-7m4 7H3",
  gamepad: "M6 9h12a3 3 0 0 1 3 3v3a2 2 0 0 1-3.5 1.3L15.5 15h-7l-2 1.3A2 2 0 0 1 3 15v-3a3 3 0 0 1 3-3zm2 1.5v3M6.5 12h3M15 12h.01M17 13.5h.01",
  cloud: "M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z",
  chip: "M8 8h8v8H8zM10 3v3m4-3v3m-4 12v3m4-3v3M3 10h3m-3 4h3m12-4h3m-3 4h3M6 6h12v12H6z",
  mobile: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm3 15h2",
  key: "M14 10a4 4 0 1 0-3.5 4L12 15.5V18h2.5v2.5H17V18l-3-3",
  hash: "M9 4 7 20M17 4l-2 16M4 9h16M3 15h16",
  regex: "M17 3v8m-3.5-6 7 4m0-4-7 4M4 17a3 3 0 1 0 6 0 3 3 0 0 0-6 0z",
  braces: "M8 4a2 2 0 0 0-2 2v3a2 2 0 0 1-2 2 2 2 0 0 1 2 2v3a2 2 0 0 0 2 2m8-14a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2 2 2 0 0 0-2 2v3a2 2 0 0 1-2 2",
  send: "M4 12 20 4l-6 16-3-7z",
  plus: "M12 5v14M5 12h14",
  comment: "M4 5h16v11H9l-5 4z",
};
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return <svg className={`ide-icon${className ? ` ${className}` : ""}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

/** Explorer on the left, the editor area, and an optional bottom panel. */
export function IdeLayout({ title, explorer, main, bottom, bottomHeight = 34 }: { title: string; explorer: ReactNode; main: ReactNode; bottom?: ReactNode; bottomHeight?: number }) {
  return <div className="ide-body">
    <aside className="ide-explorer" aria-label={title}><div className="ide-explorer-title">{title}</div><div className="ide-explorer-scroll">{explorer}</div></aside>
    <div className="ide-center" style={bottom ? { gridTemplateRows: `minmax(0, 1fr) minmax(120px, ${bottomHeight}%)` } : undefined}>
      <section className="ide-main">{main}</section>
      {bottom ? <section className="ide-bottom">{bottom}</section> : null}
    </div>
  </div>;
}

/** A collapsible explorer section (like VS Code's OPEN EDITORS / OUTLINE). */
export function Section({ title, children, defaultOpen = true, actions }: { title: string; children: ReactNode; defaultOpen?: boolean; actions?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return <div className="ide-section">
    <div className="ide-section-head"><button type="button" onClick={() => setOpen(!open)} aria-expanded={open}><Icon name="chevron" size={12} className={open ? "rot" : ""} />{title}</button>{actions}</div>
    {open ? <div className="ide-section-body">{children}</div> : null}
  </div>;
}

export type TreeItem = { id: string; label: string; icon?: IconName; status?: "done" | "fail" | null; hint?: string; testId?: string; depth?: number };
export function Tree({ items, active, onPick, label }: { items: TreeItem[]; active?: string; onPick: (id: string) => void; label: string }) {
  return <ul className="ide-tree" role="listbox" aria-label={label}>{items.map((it) => <li key={it.id}>
    <button type="button" role="option" aria-selected={it.id === active} className={it.id === active ? "on" : ""} style={{ paddingLeft: 12 + (it.depth ?? 0) * 12 }} onClick={() => onPick(it.id)} data-testid={it.testId} title={it.hint}>
      {it.icon ? <Icon name={it.icon} size={14} /> : null}<span className="ide-tree-label">{it.label}</span>
      {it.status === "done" ? <Icon name="check" size={14} className="ok" /> : it.status === "fail" ? <Icon name="x" size={14} className="bad" /> : null}
    </button></li>)}</ul>;
}

/** Tabs across the top of a panel (TESTS · OUTPUT · TERMINAL). */
export function PanelTabs<T extends string>({ tabs, value, onChange, right, label }: { tabs: { id: T; label: string; badge?: string | number; testId?: string }[]; value: T; onChange: (t: T) => void; right?: ReactNode; label: string }) {
  return <div className="ide-ptabs"><div role="tablist" aria-label={label}>{tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} data-testid={t.testId}>{t.label}{t.badge !== undefined && t.badge !== "" ? <span className="ide-badge">{t.badge}</span> : null}</button>)}</div>{right ? <div className="ide-ptabs-right">{right}</div> : null}</div>;
}

/** Editor tab strip with the open file name. */
export function EditorTabs({ files, active, onPick, right }: { files: { id: string; label: string; testId?: string }[]; active: string; onPick?: (id: string) => void; right?: ReactNode }) {
  return <div className="ide-etabs"><div role="tablist" aria-label="Open files">{files.map((f) => <button key={f.id} type="button" role="tab" aria-selected={f.id === active} onClick={() => onPick?.(f.id)} data-testid={f.testId}><Icon name="file" size={13} />{f.label}</button>)}</div>{right ? <div className="ide-etabs-right">{right}</div> : null}</div>;
}

export function Btn({ icon, children, primary, onClick, disabled, testId, title, type = "button" }: { icon?: IconName; children?: ReactNode; primary?: boolean; onClick?: () => void; disabled?: boolean; testId?: string; title?: string; type?: "button" | "submit" }) {
  return <button type={type} className={`ide-btn${primary ? " primary" : ""}${children ? "" : " icon-only"}`} onClick={onClick} disabled={disabled} data-testid={testId} title={title} aria-label={children ? undefined : title}>{icon ? <Icon name={icon} size={14} /> : null}{children}</button>;
}

/** A thin header above the editor: breadcrumb, metadata and actions. */
export function DocHead({ crumbs, meta, children }: { crumbs: string[]; meta?: string[]; children?: ReactNode }) {
  return <div className="ide-dochead"><div className="ide-crumbs">{crumbs.map((c, i) => <span key={i}>{i ? <Icon name="chevron" size={11} /> : null}{c}</span>)}{meta?.length ? <span className="ide-meta">{meta.join(" · ")}</span> : null}</div>{children ? <div className="ide-doc-actions">{children}</div> : null}</div>;
}
