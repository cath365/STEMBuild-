"use client";

// Reusable full-viewport engineering workspace: top toolbar, collapsible + resizable left/right
// panels, optional resizable bottom panel, and a real fullscreen mode. Panel state is remembered
// per workspace in this browser. Each editor keeps its own specialised canvas and tools.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useStoredValue } from "@/lib/use-stored-value";

type PanelState = { open: boolean; size: number };
type Layout = { left: PanelState; right: PanelState; bottom: PanelState };
type PanelDef = { title: string; content: React.ReactNode; defaultSize?: number; min?: number; max?: number; /** Open on first visit (wide screens only). */ defaultOpen?: boolean };

const NARROW = "(max-width: 900px)";
function subscribeNarrow(cb: () => void) {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** True on phones and small tablets, where side panels become overlay drawers. */
export function useNarrow() {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches, () => false);
}

/**
 * Real fullscreen for a workspace element, with a fallback that fills the browser window where the
 * Fullscreen API is missing (iPhone Safari). Esc leaves either mode.
 */
export function useFullscreen(ref: React.RefObject<HTMLElement | null>) {
  const [fullscreen, setFullscreen] = useState(false);
  const [maximised, setMaximised] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [ref]);
  useEffect(() => {
    if (!maximised) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMaximised(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [maximised]);
  const toggle = async () => {
    const el = ref.current;
    if (!el) return;
    if (fullscreen) { await document.exitFullscreen().catch(() => undefined); return; }
    if (maximised) { setMaximised(false); return; }
    if (el.requestFullscreen && document.fullscreenEnabled) await el.requestFullscreen().catch(() => setMaximised(true));
    else setMaximised(true);
  };
  return { isFull: fullscreen || maximised, maximised, toggle };
}

/**
 * A lighter frame for editors that keep their own internal layout: a slim title bar with a real
 * fullscreen button, edge-to-edge width, and scrolling inside the frame when fullscreen.
 */
export function WorkspaceFrame({ title, label, children, tools }: { title: string; label: string; children: React.ReactNode; tools?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { isFull, maximised, toggle } = useFullscreen(ref);
  return <div ref={ref} className={`ws-frame${isFull ? " is-full" : ""}${maximised ? " is-max" : ""}`} role="region" aria-label={label}>
    <div className="ws-toolbar">
      <div className="ws-title"><strong>{title}</strong></div>
      <div className="ws-tools">{tools}</div>
      <div className="ws-toggles"><button type="button" className="ws-icon-btn" aria-pressed={isFull} aria-label={isFull ? "Exit fullscreen" : "Fullscreen workspace"} title={isFull ? "Exit fullscreen (Esc)" : "Fullscreen workspace"} onClick={() => void toggle()}>{isFull ? "⤡" : "⤢"}</button></div>
    </div>
    <div className="ws-frame-body">{children}</div>
  </div>;
}

function parseLayout(raw: string | null, fallback: Layout): Layout {
  if (!raw) return fallback;
  try {
    const v = JSON.parse(raw) as Partial<Layout>;
    const p = (x: unknown, d: PanelState): PanelState => (x && typeof x === "object" && typeof (x as PanelState).open === "boolean" && Number.isFinite((x as PanelState).size) ? (x as PanelState) : d);
    return { left: p(v.left, fallback.left), right: p(v.right, fallback.right), bottom: p(v.bottom, fallback.bottom) };
  } catch { return fallback; }
}

function Resizer({ orientation, value, min, max, onChange, label, invert = false }: { orientation: "vertical" | "horizontal"; value: number; min: number; max: number; onChange: (v: number) => void; label: string; invert?: boolean }) {
  const start = useRef<{ pos: number; size: number } | null>(null);
  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  return <div
    className={`ws-resizer ${orientation}`}
    role="separator" aria-orientation={orientation} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value)} tabIndex={0}
    onPointerDown={(e) => { start.current = { pos: orientation === "vertical" ? e.clientX : e.clientY, size: value }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={(e) => { if (!start.current) return; const d = (orientation === "vertical" ? e.clientX : e.clientY) - start.current.pos; onChange(clamp(start.current.size + (invert ? -d : d))); }}
    onPointerUp={() => { start.current = null; }}
    onPointerCancel={() => { start.current = null; }}
    onKeyDown={(e) => {
      const step = e.shiftKey ? 40 : 10;
      const grow = orientation === "vertical" ? (invert ? "ArrowLeft" : "ArrowRight") : (invert ? "ArrowUp" : "ArrowDown");
      const shrink = orientation === "vertical" ? (invert ? "ArrowRight" : "ArrowLeft") : (invert ? "ArrowDown" : "ArrowUp");
      if (e.key === grow) { e.preventDefault(); onChange(clamp(value + step)); }
      if (e.key === shrink) { e.preventDefault(); onChange(clamp(value - step)); }
    }}
  />;
}

export function WorkspaceShell({ id, title, toolbar, left, right, bottom, children, label }: {
  id: string;
  title: React.ReactNode;
  toolbar?: React.ReactNode;
  left?: PanelDef;
  right?: PanelDef;
  bottom?: PanelDef;
  children: React.ReactNode;
  label: string;
}) {
  const narrow = useNarrow();
  const fallback: Layout = {
    left: { open: !narrow, size: left?.defaultSize ?? 240 },
    right: { open: !narrow, size: right?.defaultSize ?? 340 },
    bottom: { open: Boolean(bottom?.defaultOpen) && !narrow, size: bottom?.defaultSize ?? 240 },
  };
  const [raw, setRaw] = useStoredValue(`stembuild-workspace-${id}`);
  const layout = parseLayout(raw, fallback);
  const update = (patch: Partial<Layout>) => setRaw(JSON.stringify({ ...layout, ...patch }));
  const root = useRef<HTMLDivElement>(null);
  const { isFull, maximised, toggle: toggleFullscreen } = useFullscreen(root);

  // Fill the viewport below wherever the workspace starts (under the site header).
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const place = () => { const top = el.getBoundingClientRect().top + window.scrollY; el.style.setProperty("--ws-offset", `${Math.max(0, Math.round(top))}px`); };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);

  const toggle = (k: keyof Layout) => update({ [k]: { ...layout[k], open: !layout[k].open } });
  const panelStyle = (k: "left" | "right") => ({ width: narrow ? `min(88vw, ${layout[k].size}px)` : layout[k].size });

  return <div ref={root} className={`ws-root${isFull ? " is-full" : ""}${maximised ? " is-max" : ""}${narrow ? " is-narrow" : ""}`} role="region" aria-label={label} data-testid={`workspace-${id}`}>
    <div className="ws-toolbar">
      {left ? <button type="button" className="ws-icon-btn" aria-pressed={layout.left.open} aria-label={`${layout.left.open ? "Hide" : "Show"} ${left.title}`} title={`${left.title} panel`} onClick={() => toggle("left")}>☰</button> : null}
      <div className="ws-title">{title}</div>
      <div className="ws-tools">{toolbar}</div>
      <div className="ws-toggles">
        {bottom ? <button type="button" className="ws-icon-btn" aria-pressed={layout.bottom.open} aria-label={`${layout.bottom.open ? "Hide" : "Show"} ${bottom.title}`} title={`${bottom.title} panel`} onClick={() => toggle("bottom")}>▁</button> : null}
        {right ? <button type="button" className="ws-icon-btn" aria-pressed={layout.right.open} aria-label={`${layout.right.open ? "Hide" : "Show"} ${right.title}`} title={`${right.title} panel`} onClick={() => toggle("right")}>◨</button> : null}
        <button type="button" className="ws-icon-btn" aria-pressed={isFull} aria-label={isFull ? "Exit fullscreen" : "Fullscreen workspace"} title={isFull ? "Exit fullscreen (Esc)" : "Fullscreen workspace"} onClick={() => void toggleFullscreen()}>{isFull ? "⤡" : "⤢"}</button>
      </div>
    </div>
    <div className="ws-body">
      {left && layout.left.open ? <>
        <aside className="ws-side ws-left" style={panelStyle("left")} aria-label={left.title}>
          <div className="ws-side-head"><strong>{left.title}</strong>{narrow ? <button type="button" className="ws-icon-btn" aria-label={`Close ${left.title}`} onClick={() => toggle("left")}>✕</button> : null}</div>
          <div className="ws-side-content">{left.content}</div>
        </aside>
        {!narrow ? <Resizer orientation="vertical" value={layout.left.size} min={left.min ?? 180} max={left.max ?? 480} label={`Resize ${left.title}`} onChange={(size) => update({ left: { open: true, size } })} /> : null}
      </> : null}
      <div className="ws-center">
        <div className="ws-canvas">{children}</div>
        {bottom && layout.bottom.open ? <>
          <Resizer orientation="horizontal" value={layout.bottom.size} min={bottom.min ?? 120} max={bottom.max ?? 560} invert label={`Resize ${bottom.title}`} onChange={(size) => update({ bottom: { open: true, size } })} />
          <div className="ws-bottom" style={{ height: layout.bottom.size }} aria-label={bottom.title} role="region">{bottom.content}</div>
        </> : null}
      </div>
      {right && layout.right.open ? <>
        {!narrow ? <Resizer orientation="vertical" value={layout.right.size} min={right.min ?? 260} max={right.max ?? 640} invert label={`Resize ${right.title}`} onChange={(size) => update({ right: { open: true, size } })} /> : null}
        <aside className="ws-side ws-right" style={panelStyle("right")} aria-label={right.title}>
          <div className="ws-side-head"><strong>{right.title}</strong>{narrow ? <button type="button" className="ws-icon-btn" aria-label={`Close ${right.title}`} onClick={() => toggle("right")}>✕</button> : null}</div>
          <div className="ws-side-content">{right.content}</div>
        </aside>
      </> : null}
    </div>
  </div>;
}

/** Consistent loading / error / empty state for any workspace. */
export function WorkspaceMessage({ kind, title, children, action }: { kind: "loading" | "error" | "empty"; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return <div className={`ws-message ${kind}`} role={kind === "error" ? "alert" : "status"}>
    {kind === "loading" ? <span className="ws-spinner" aria-hidden="true" /> : null}
    <strong>{title}</strong>
    {children ? <div className="small muted">{children}</div> : null}
    {action}
  </div>;
}
