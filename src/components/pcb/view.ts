"use client";

// Shared editor plumbing for the schematic and board canvases: selection, tools, pan / zoom.

import { useEffect, useRef, useState } from "react";
import type { CuLayer, PcbDoc, Pt } from "@/lib/pcb/model";

export type Sel =
  | { kind: "part"; id: string }
  | { kind: "track"; id: string }
  | { kind: "via"; id: string }
  | { kind: "zone"; id: string }
  | { kind: "text"; id: string }
  | { kind: "hole"; id: string }
  | { kind: "wire"; id: string }
  | { kind: "label"; id: string }
  | { kind: "vertex"; index: number; cutout?: number }
  | null;

export type PcbTool = "select" | "route" | "via" | "zone" | "text" | "hole" | "outline" | "measure";
export type SchTool = "select" | "wire" | "label" | "power" | "nc";
export type Apply = (fn: (d: PcbDoc) => PcbDoc, opts?: { merge?: boolean }) => void;
export type LayerVis = { "F.Cu": boolean; "B.Cu": boolean; "F.Silk": boolean; "B.Silk": boolean; zones: boolean; ratsnest: boolean; courtyard: boolean; drc: boolean };
export const DEFAULT_VIS: LayerVis = { "F.Cu": true, "B.Cu": true, "F.Silk": true, "B.Silk": true, zones: true, ratsnest: true, courtyard: false, drc: true };
export const LAYER_COLOURS: Record<CuLayer, string> = { "F.Cu": "#c83434", "B.Cu": "#3f77c9" };

export type View = { cx: number; cy: number; s: number };

/** Element size (ResizeObserver) and a pan/zoom view that defaults to fitting `fit`. */
export function usePanZoom(fit: { minX: number; minY: number; maxX: number; maxY: number }, minScale: number, maxScale: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fitView = (): View => {
    const w = Math.max(1, fit.maxX - fit.minX), h = Math.max(1, fit.maxY - fit.minY);
    const s = Math.min(maxScale, Math.max(minScale, Math.min((size.w * 0.86) / w, (size.h * 0.86) / h)));
    return { cx: (fit.minX + fit.maxX) / 2, cy: (fit.minY + fit.maxY) / 2, s };
  };
  const v = view ?? fitView();
  const toWorld = (clientX: number, clientY: number): Pt => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (clientX - r.left - size.w / 2) / v.s + v.cx, y: (clientY - r.top - size.h / 2) / v.s + v.cy };
  };
  const zoomAt = (factor: number, at?: Pt) => {
    const s = Math.min(maxScale, Math.max(minScale, v.s * factor));
    const p = at ?? { x: v.cx, y: v.cy };
    setView({ s, cx: p.x - (p.x - v.cx) * (v.s / s), cy: p.y - (p.y - v.cy) * (v.s / s) });
  };
  const transform = `translate(${size.w / 2 - v.cx * v.s} ${size.h / 2 - v.cy * v.s}) scale(${v.s})`;
  return { ref, size, view: v, setView, fit: () => setView(fitView()), toWorld, zoomAt, transform };
}

export const snap = (v: number, g: number) => Math.round(v / g) * g;
export const snapPt = (p: Pt, g: number): Pt => ({ x: Math.round(snap(p.x, g) * 1e4) / 1e4, y: Math.round(snap(p.y, g) * 1e4) / 1e4 });

/** 45° routing: from `a` towards `b` as a diagonal then a straight run (or the reverse). */
export function route45(a: Pt, b: Pt, diagonalFirst: boolean): Pt[] {
  const dx = b.x - a.x, dy = b.y - a.y, ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax < 1e-9 || ay < 1e-9 || Math.abs(ax - ay) < 1e-9) return [b];
  const d = Math.min(ax, ay), sx = Math.sign(dx), sy = Math.sign(dy);
  const corner = diagonalFirst ? { x: a.x + sx * d, y: a.y + sy * d } : { x: b.x - sx * d, y: b.y - sy * d };
  return [corner, b];
}
export const r4 = (p: Pt): Pt => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 });
