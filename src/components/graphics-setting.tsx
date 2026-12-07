"use client";

import { useSyncExternalStore } from "react";
import { graphicsMode, setGraphicsMode, type GraphicsMode } from "@/lib/graphics-setting";

const CHANGED = "stembuild-graphics-changed";
function subscribe(on: () => void) {
  window.addEventListener(CHANGED, on); window.addEventListener("storage", on);
  return () => { window.removeEventListener(CHANGED, on); window.removeEventListener("storage", on); };
}

/** Choose light graphics for old or shared computers. Applies to 3D views opened after the change. */
export function GraphicsSetting({ compact = false }: { compact?: boolean }) {
  const mode = useSyncExternalStore(subscribe, graphicsMode, () => "auto" as GraphicsMode);
  const change = (m: GraphicsMode) => { setGraphicsMode(m); window.dispatchEvent(new Event(CHANGED)); };
  return <label className={compact ? "small" : "field"} style={compact ? { display: "inline-flex", gap: 6, alignItems: "center" } : undefined}>
    <span>3D graphics</span>
    <select className="select" value={mode} onChange={(e) => change(e.target.value as GraphicsMode)} data-testid="graphics-mode" style={compact ? { width: "auto", padding: "2px 6px" } : undefined}>
      <option value="auto">Automatic</option>
      <option value="light">Light (old or slow computers)</option>
      <option value="full">Full quality</option>
    </select>
    {compact ? null : <span className="small muted">Light turns off shadows, reflections and smoothing so 3D views run on older school computers. It applies to 3D views you open next, on this computer only.</span>}
  </label>;
}
