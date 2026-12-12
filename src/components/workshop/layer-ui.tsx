"use client";

// Small pieces shared by the resin and powder printing labs.

import type { PartDef } from "@/lib/workshop/cad";
import type { Pt } from "@/lib/workshop/slicer";

export const fmtSeconds = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
/** Playback speeds, times real time. */
export const PLAYBACK = [1, 10, 60, 600];
/** A part and its revision, to notice when a plan is out of date. */
export const keyOf = (p: PartDef) => `${p.id}@${p.revision}`;

export function Num({ label, value, min, max, step, onChange, testid }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; testid?: string }) {
  return <label className="pcb-field"><span>{label}</span><input type="number" min={min} max={max} step={step} value={value} data-testid={testid} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= min && v <= max) onChange(v); }} /></label>;
}

/** The x-extents of a layer's outer outlines, for a view from the side. */
export const outlineSpans = (polys: Pt[][]) => polys.flatMap((p): [number, number][] => {
  let a = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; lo = Math.min(lo, x1); hi = Math.max(hi, x1); }
  return a > 0 ? [[lo, hi]] : [];
});
