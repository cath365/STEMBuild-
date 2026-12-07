"use client";

// The drawing board: draw a plan in 2D (outlines, rectangles, circles, walls) and the 3D model rises
// from it. Works like a CAD program: click points, the sizes show on every edge while you draw, type a
// number and press Enter for an exact length (AutoCAD style "120" or "120<90"), snap to the grid, to
// right angles and to other corners. The 3D view shows the real solid from the CAD kernel, standing on
// the plan it came from. "Done" puts the solid in the part; the sketch stays on the part to change later.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_COLOUR, type EvalResult, type PartDef } from "@/lib/workshop/cad";
import { buildPart } from "@/lib/workshop/kernel-client";
import { wid } from "@/lib/workshop/project";
import { angleOf, applySketch, dist, edgeLengths, pointAt, shapePolys, shapeProblem, snap, type Sketch, type SkKind, type SkPt, type SkShape } from "@/lib/workshop/sketch";
import { SketchPreview } from "./sketch-3d";

type Tool = "select" | SkKind;
type SnapMode = "free" | "ortho" | "angle";
type Draft = { kind: SkKind; pts: SkPt[] } | null;
type Drag = { id: string; vertex: number; start: SkPt; orig: SkShape } | null;

const TOOLS: { id: Tool; key: string; label: string; hint: string }[] = [
  { id: "select", key: "V", label: "Select", hint: "Click a shape to choose it. Drag a corner to move that corner, drag inside a shape to move all of it. Delete removes it. Its height and add/cut are in the list on the right." },
  { id: "poly", key: "L", label: "Outline", hint: "Click to place corners. For an exact edge type its length and press Enter (120), or length and angle (120<90). Click the first corner to close the outline." },
  { id: "rect", key: "R", label: "Rectangle", hint: "Click one corner, then the opposite corner. Or type width,height (80,40) and press Enter after the first click." },
  { id: "circle", key: "C", label: "Circle", hint: "Click the centre, then a point on the edge. Or type the radius and press Enter after the first click." },
  { id: "wall", key: "W", label: "Wall", hint: "Draw walls like a floor plan: click along the middle of the wall. Type lengths for exact walls. Click the first point to close the room; double-click or press Enter to end an open wall." },
];
const KIND_NAME: Record<SkKind, string> = { poly: "Outline", rect: "Rectangle", circle: "Circle", wall: "Wall" };
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

type Props = {
  part: PartDef;
  onDone: (part: PartDef) => void;
  onClose: () => void;
};

export function SketchBoard({ part, onDone, onClose }: Props) {
  const [sk, setSk] = useState<Sketch>(() => structuredClone(part.sketch ?? { shapes: [], grid: 5 }));
  const [history, setHistory] = useState<Sketch[]>([]);
  const [tool, setTool] = useState<Tool>(part.sketch?.shapes.length ? "select" : "rect");
  const [mode, setMode] = useState<SnapMode>("angle");
  const [draft, setDraft] = useState<Draft>(null);
  const [cursor, setCursor] = useState<SkPt | null>(null);
  const [typed, setTyped] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [pan, setPan] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [size, setSize] = useState({ w: 600, h: 500 });
  const [view, setView] = useState<{ cx: number; cy: number; k: number } | null>(null);
  const [next, setNext] = useState({ h: 10, wallH: 60, thick: 4, op: "add" as "add" | "cut" });
  const [result, setResult] = useState<{ key: string; r?: EvalResult; error?: string } | null>(null);
  const [shift, setShift] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const host3d = useRef<HTMLDivElement>(null);
  const preview = useRef<SketchPreview | null>(null);
  const grown = useRef(0);

  // ---- the plan view: millimetres (Y up) ↔ screen pixels
  const k = view?.k ?? Math.min(size.w / 260, size.h / 200);
  const cx = view?.cx ?? 100, cy = view?.cy ?? 60;
  const toS = useCallback((p: SkPt): [number, number] => [size.w / 2 + (p[0] - cx) * k, size.h / 2 - (p[1] - cy) * k], [size, cx, cy, k]);
  const toMm = (e: { clientX: number; clientY: number }): SkPt => {
    const r = svgRef.current!.getBoundingClientRect();
    return [cx + (e.clientX - r.left - size.w / 2) / k, cy - (e.clientY - r.top - size.h / 2) / k];
  };
  useEffect(() => {
    const el = svgRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(100, el.clientWidth), h: Math.max(100, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const commit = (nextSk: Sketch) => { setHistory((h) => [...h.slice(-49), sk]); setSk(nextSk); };
  const undo = () => { if (draft?.pts.length) { setDraft(draft.pts.length > 1 ? { ...draft, pts: draft.pts.slice(0, -1) } : null); return; } const h = history.at(-1); if (h) { setSk(h); setHistory(history.slice(0, -1)); } };
  const addShape = (kind: SkKind, pts: SkPt[], closed = false) => {
    const s: SkShape = { id: wid("s"), kind, pts, h: kind === "wall" ? next.wallH : next.h, op: next.op, ...(kind === "wall" ? { thick: next.thick, ...(closed ? { closed: true } : {}) } : {}) };
    if (shapeProblem(s)) { setDraft(null); return; }
    commit({ ...sk, shapes: [...sk.shapes, s] });
    setSel(s.id); setDraft(null); setTyped("");
  };

  // ---- snapping: other corners first (8 px), then the grid / angle steps
  const corners = useMemo(() => sk.shapes.flatMap((s) => (s.kind === "rect" ? shapePolys(s)[0] : s.kind === "circle" ? [s.pts[0]] : s.pts)), [sk]);
  const snapPt = (raw: SkPt, from: SkPt | null): SkPt => {
    const near = [...corners, ...(draft?.pts ?? [])].find((c) => dist(c, raw) * k < 8);
    if (near) return near;
    const m: SnapMode = shift ? "ortho" : mode;
    return snap(raw, sk.grid, draft && (draft.kind === "poly" || draft.kind === "wall") ? from : null, m);
  };

  const finish = (closeIt = false) => {
    if (!draft) return;
    if (draft.kind === "poly" && draft.pts.length >= 3) addShape("poly", draft.pts);
    else if (draft.kind === "wall" && draft.pts.length >= 2) addShape("wall", draft.pts, closeIt && draft.pts.length >= 3);
    else setDraft(null);
  };

  // A typed value: a length (and angle) from the last point, x,y for an exact point, w,h, or a radius.
  const applyTyped = () => {
    const t = typed.trim(); if (!t) return false;
    setTyped("");
    const nums = t.split(/[,<\s]+/).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) return true;
    const last = draft?.pts.at(-1);
    if (!draft || !last) {
      if (tool !== "select" && nums.length === 2) setDraft({ kind: tool as SkKind, pts: [[nums[0], nums[1]]] });
      return true;
    }
    if (draft.kind === "rect") {
      const [w, h] = nums.length >= 2 ? nums : [nums[0], nums[0]];
      const sx = cursor && cursor[0] < last[0] ? -1 : 1, sy = cursor && cursor[1] < last[1] ? -1 : 1;
      addShape("rect", [last, [last[0] + sx * Math.abs(w), last[1] + sy * Math.abs(h)]]);
    } else if (draft.kind === "circle") addShape("circle", [last, [last[0] + Math.abs(nums[0]), last[1]]]);
    else {
      let p: SkPt;
      if (t.includes("<")) { const a = (nums[1] * Math.PI) / 180; p = [Math.round((last[0] + nums[0] * Math.cos(a)) * 1000) / 1000, Math.round((last[1] + nums[0] * Math.sin(a)) * 1000) / 1000]; }
      else if (nums.length === 2) p = [nums[0], nums[1]];
      else p = pointAt(last, cursor && dist(cursor, last) > 1e-6 ? cursor : [last[0] + 1, last[1]], nums[0]);
      setDraft({ ...draft, pts: [...draft.pts, p] });
    }
    return true;
  };

  // ---- keyboard: tools, typing numbers, Enter, Esc, Delete, Ctrl+Z
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShift(true);
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
      if (/^[\d.,<-]$/.test(e.key) && (draft || tool !== "select")) { setTyped((t) => (t + e.key).slice(0, 24)); e.preventDefault(); return; }
      if (e.key === "Backspace" && typed) { setTyped((t) => t.slice(0, -1)); e.preventDefault(); return; }
      if (e.key === "Enter") { e.preventDefault(); if (!applyTyped()) finish(); return; }
      if (e.key === "Escape") { e.preventDefault(); if (typed) setTyped(""); else if (draft) setDraft(null); else setSel(null); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && sel) { commit({ ...sk, shapes: sk.shapes.filter((s) => s.id !== sel) }); setSel(null); return; }
      const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (t && !e.ctrlKey && !e.metaKey && !e.altKey) { setTool(t.id); setDraft(null); setTyped(""); }
      if (e.key === "F8") { e.preventDefault(); setMode((m) => (m === "ortho" ? "angle" : "ortho")); }
    };
    const up = (e: KeyboardEvent) => { if (e.key === "Shift") setShift(false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });

  // ---- pointer on the plan
  const hitShape = (p: SkPt): SkShape | undefined => [...sk.shapes].reverse().find((s) => {
    if (s.kind === "circle") return dist(p, s.pts[0]) <= dist(s.pts[0], s.pts[1]);
    let inside = false;
    for (const poly of shapePolys(s)) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    svgRef.current?.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2) { setPan({ x: e.clientX, y: e.clientY, cx, cy }); return; }
    const raw = toMm(e);
    if (tool === "select") {
      const s = sel ? sk.shapes.find((x) => x.id === sel) : undefined;
      const vi = s ? s.pts.findIndex((q) => dist(q, raw) * k < 8) : -1;
      if (s && vi >= 0) { setHistory((h) => [...h.slice(-49), sk]); setDrag({ id: s.id, vertex: vi, start: raw, orig: s }); return; }
      const hit = hitShape(raw);
      setSel(hit?.id ?? null);
      if (hit) { setHistory((h) => [...h.slice(-49), sk]); setDrag({ id: hit.id, vertex: -1, start: raw, orig: hit }); }
      return;
    }
    const p = snapPt(raw, draft?.pts.at(-1) ?? null);
    if (!draft) { setDraft({ kind: tool, pts: [p] }); setTyped(""); return; }
    if (draft.kind === "rect") { addShape("rect", [draft.pts[0], p]); return; }
    if (draft.kind === "circle") { addShape("circle", [draft.pts[0], p]); return; }
    if (draft.pts.length >= 3 && dist(p, draft.pts[0]) * k < 10) { finish(true); return; }
    if (dist(p, draft.pts.at(-1)!) < 1e-6) return;
    setDraft({ ...draft, pts: [...draft.pts, p] });
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pan) { setView({ k, cx: pan.cx - (e.clientX - pan.x) / k, cy: pan.cy + (e.clientY - pan.y) / k }); return; }
    const raw = toMm(e);
    if (drag) {
      const g = sk.grid > 0 ? sk.grid : 0.1;
      const d: SkPt = [Math.round((raw[0] - drag.start[0]) / g) * g, Math.round((raw[1] - drag.start[1]) / g) * g];
      const pts = drag.orig.pts.map((q, i): SkPt => (drag.vertex < 0 || drag.vertex === i ? [Math.round((q[0] + d[0]) * 1000) / 1000, Math.round((q[1] + d[1]) * 1000) / 1000] : q));
      setSk({ ...sk, shapes: sk.shapes.map((s) => (s.id === drag.id ? { ...s, pts } : s)) });
      return;
    }
    setCursor(tool === "select" ? raw : snapPt(raw, draft?.pts.at(-1) ?? null));
  };
  const onUp = () => { setPan(null); setDrag(null); };
  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const at = toMm(e), f = e.deltaY < 0 ? 1.2 : 1 / 1.2, nk = Math.min(80, Math.max(0.02, k * f));
    setView({ k: nk, cx: at[0] - (at[0] - cx) * (k / nk), cy: at[1] - (at[1] - cy) * (k / nk) });
  };
  const fitPlan = () => {
    const pts = sk.shapes.flatMap((s) => shapePolys(s).flat());
    if (!pts.length) { setView(null); return; }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, k: Math.min(size.w / (w * 1.3 + 20), size.h / (h * 1.3 + 20)) });
  };

  // ---- the 3D solid, made by the CAD kernel a moment after the sketch changes
  const made = useMemo(() => applySketch(part, sk), [part, sk]);
  const valid = sk.shapes.filter((s) => !shapeProblem(s));
  const buildKey = JSON.stringify(made.features);
  useEffect(() => {
    if (!made.features.length) return;
    const t = window.setTimeout(() => {
      buildPart(made).then((r) => setResult({ key: buildKey, r }), (e: Error) => setResult({ key: buildKey, error: e.message }));
    }, 250);
    return () => window.clearTimeout(t);
  }, [buildKey, made]);
  const cur = made.features.length ? (result?.key === buildKey ? result : null) : null;
  const shown = made.features.length ? (cur?.r ?? result?.r) : undefined;
  useEffect(() => {
    if (!host3d.current) return;
    const p = new SketchPreview(host3d.current);
    preview.current = p;
    return () => { p.destroy(); preview.current = null; };
  }, []);
  useEffect(() => {
    const grow = valid.length > grown.current;
    grown.current = valid.length;
    preview.current?.setSolid(shown?.mesh ?? null, part.colour ?? DEFAULT_COLOUR, grow);
  }, [shown, part.colour, valid.length]);
  useEffect(() => { preview.current?.setPlan(sk.shapes.map((s) => ({ polys: shapePolys(s), cut: s.op === "cut" })), sk.grid); }, [sk]);

  const done = () => { onDone(made); };
  const setShape = (id: string, patch: Partial<SkShape>) => commit({ ...sk, shapes: sk.shapes.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  // ---- drawing the plan
  const grid = (() => {
    const out: React.ReactElement[] = [];
    let g = sk.grid > 0 ? sk.grid : 10;
    while (g * k < 7) g *= 2;
    const major = g * 10;
    const x0 = cx - size.w / 2 / k, x1 = cx + size.w / 2 / k, y0 = cy - size.h / 2 / k, y1 = cy + size.h / 2 / k;
    if ((x1 - x0) / g > 400) return out;
    for (let x = Math.ceil(x0 / g) * g; x <= x1; x += g) { const sx = toS([x, 0])[0]; out.push(<line key={`x${x}`} x1={sx} x2={sx} y1={0} y2={size.h} className={Math.abs(x) < 1e-6 ? "axis" : Math.abs(x / major - Math.round(x / major)) < 1e-6 ? "major" : "minor"} />); }
    for (let y = Math.ceil(y0 / g) * g; y <= y1; y += g) { const sy = toS([0, y])[1]; out.push(<line key={`y${y}`} y1={sy} y2={sy} x1={0} x2={size.w} className={Math.abs(y) < 1e-6 ? "axis" : Math.abs(y / major - Math.round(y / major)) < 1e-6 ? "major" : "minor"} />); }
    return out;
  })();
  const path = (polys: SkPt[][]) => polys.map((p) => `M${p.map((q) => toS(q).map((v) => v.toFixed(1)).join(" ")).join("L")}Z`).join("");
  // Labels already on the plan this render: a label that would sit on top of another is left out
  // (a floor and the wall drawn along its edge share the same length).
  const placed: [number, number][] = [];
  const dimLabel = (a: SkPt, b: SkPt, text: string, key: string, off = 12) => {
    const [ax, ay] = toS(a), [bx, by] = toS(b);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 26) return null;
    let ang = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
    if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    const mx = (ax + bx) / 2 - nx * off, my = (ay + by) / 2 - ny * off;
    if (placed.some(([x, y]) => Math.hypot(x - mx, y - my) < 16)) return null;
    placed.push([mx, my]);
    return <text key={key} x={mx} y={my} transform={`rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})`} className="ws-sk-dim">{text}</text>;
  };
  const shapeEl = (s: SkShape) => {
    const isSel = s.id === sel;
    const cls = `ws-sk-shape ${s.op === "cut" ? "cut" : s.kind === "wall" ? "wall" : "add"}${isSel ? " sel" : ""}`;
    const dims = s.kind === "circle"
      ? [(() => { const [x, y] = toS(s.pts[0]); return <text key="d" x={x} y={y + 4} className="ws-sk-dim">Ø{f1(dist(s.pts[0], s.pts[1]) * 2)}</text>; })()]
      : edgeLengths(s).map((e, i) => dimLabel(e.a, e.b, f1(e.len), `e${i}`, s.kind === "wall" ? (s.thick ?? 4) * k / 2 + 10 : 12));
    return <g key={s.id} data-shape={s.id}>
      <path d={path(shapePolys(s))} className={cls} fillRule="evenodd" />
      {s.kind === "wall" ? <polyline points={[...s.pts, ...(s.closed ? [s.pts[0]] : [])].map((q) => toS(q).join(",")).join(" ")} className="ws-sk-centre" /> : null}
      {dims}
      {isSel && tool === "select" ? s.pts.map((q, i) => { const [x, y] = toS(q); return <rect key={i} x={x - 4} y={y - 4} width={8} height={8} className="ws-sk-grip" />; }) : null}
    </g>;
  };
  const draftEl = (() => {
    if (!draft) return null;
    const last = draft.pts.at(-1)!, c = cursor ?? last;
    if (draft.kind === "rect") {
      const s: SkShape = { id: "draft", kind: "rect", pts: [draft.pts[0], c], h: 1, op: "add" };
      const w = Math.abs(c[0] - draft.pts[0][0]), h = Math.abs(c[1] - draft.pts[0][1]);
      const [sx, sy] = toS(c);
      return <g><path d={path(shapePolys(s))} className="ws-sk-draft" />{edgeLengths(s).slice(0, 2).map((e, i) => dimLabel(e.a, e.b, f1(e.len), `r${i}`))}<text x={sx + 12} y={sy - 10} className="ws-sk-live">{f1(w)} × {f1(h)} mm</text></g>;
    }
    if (draft.kind === "circle") {
      const r = dist(draft.pts[0], c), [x, y] = toS(draft.pts[0]), [sx, sy] = toS(c);
      return <g><circle cx={x} cy={y} r={r * k} className="ws-sk-draft" /><line x1={x} y1={y} x2={sx} y2={sy} className="ws-sk-rubber" /><text x={sx + 12} y={sy - 10} className="ws-sk-live">R {f1(r)} · Ø {f1(r * 2)} mm</text></g>;
    }
    const pts = [...draft.pts, c];
    const [sx, sy] = toS(c);
    const closing = draft.pts.length >= 3 && dist(c, draft.pts[0]) * k < 10;
    return <g>
      {draft.kind === "wall" && pts.length >= 2 ? <path d={path(shapePolys({ id: "d", kind: "wall", pts, h: 1, op: "add", thick: next.thick }))} className="ws-sk-draft" fillRule="evenodd" /> : null}
      <polyline points={draft.pts.map((q) => toS(q).join(",")).join(" ")} className="ws-sk-rubber solid" />
      <line x1={toS(last)[0]} y1={toS(last)[1]} x2={sx} y2={sy} className="ws-sk-rubber" />
      {draft.pts.slice(1).map((q, i) => dimLabel(draft.pts[i], q, f1(dist(draft.pts[i], q)), `d${i}`))}
      <text x={sx + 12} y={sy - 10} className="ws-sk-live">{f1(dist(last, c))} mm  ∠{f1(angleOf(last, c))}°</text>
      {closing ? <circle cx={toS(draft.pts[0])[0]} cy={toS(draft.pts[0])[1]} r={9} className="ws-sk-close" /> : null}
    </g>;
  })();

  const hint = TOOLS.find((t) => t.id === tool)!.hint;
  const r = shown;
  const solidSize = r ? r.bbox.max.map((v, i) => v - r.bbox.min[i]) : null;

  return createPortal(<div className="ws-bp-backdrop">
    <div className="ws-bp ws-sk" role="dialog" aria-modal="true" aria-label="Drawing board" data-testid="sketch-board">
      <div className="ws-bp-bar">
        <b>Drawing board</b>
        <span className="ws-sk-tools" role="toolbar" aria-label="Drawing tools">
          {TOOLS.map((t) => <button key={t.id} type="button" className={tool === t.id ? "active" : ""} aria-pressed={tool === t.id} onClick={() => { setTool(t.id); setDraft(null); setTyped(""); }} title={`${t.label} (${t.key})`} data-testid={`sk-tool-${t.id}`}>{t.label} <kbd>{t.key}</kbd></button>)}
        </span>
        <label>Grid <select value={sk.grid} onChange={(e) => setSk({ ...sk, grid: Number(e.target.value) })} aria-label="Grid">{[0, 0.5, 1, 2, 5, 10, 50, 100].map((g) => <option key={g} value={g}>{g ? `${g} mm` : "off"}</option>)}</select></label>
        <label>Snap <select value={mode} onChange={(e) => setMode(e.target.value as SnapMode)} aria-label="Snap angle" data-testid="sk-snap"><option value="angle">15° steps</option><option value="ortho">Ortho 90° (F8)</option><option value="free">Free</option></select></label>
        <label title="Height of the next shape">Height <input type="number" min={0.2} step={1} value={next.h} onChange={(e) => setNext({ ...next, h: Math.max(0.2, Number(e.target.value) || 0.2) })} data-testid="sk-next-h" /></label>
        <label title="Height and thickness of the next wall">Wall <input type="number" min={0.2} step={1} value={next.wallH} onChange={(e) => setNext({ ...next, wallH: Math.max(0.2, Number(e.target.value) || 0.2) })} aria-label="Wall height" /> × <input type="number" min={0.4} step={0.5} value={next.thick} onChange={(e) => setNext({ ...next, thick: Math.max(0.4, Number(e.target.value) || 0.4) })} aria-label="Wall thickness" data-testid="sk-next-thick" /></label>
        <select value={next.op} onChange={(e) => setNext({ ...next, op: e.target.value as "add" | "cut" })} aria-label="Next shape adds or cuts" data-testid="sk-next-op"><option value="add">Adds material</option><option value="cut">Cuts a hole</option></select>
        <button type="button" onClick={undo} disabled={!history.length && !draft} title="Undo (Ctrl+Z)">Undo</button>
        <button type="button" onClick={fitPlan} title="Show the whole plan">Fit</button>
        <button type="button" className="ws-sk-done" onClick={done} disabled={!valid.length} data-testid="sk-done">Done: make 3D</button>
        <button type="button" onClick={onClose} aria-label="Close without saving" className="ws-bp-close">✕</button>
      </div>
      <p className="ws-sk-hint" data-testid="sk-hint"><b>{TOOLS.find((t) => t.id === tool)!.label}:</b> {hint}{typed ? <> · typing <kbd data-testid="sk-typed">{typed}</kbd> (Enter)</> : null}</p>
      <div className="ws-sk-body">
        <div className="ws-sk-plan">
          <svg ref={svgRef} width="100%" height="100%" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => setCursor(null)} onWheel={onWheel}
            onDoubleClick={() => finish(false)} onContextMenu={(e) => e.preventDefault()} data-testid="sk-plan" style={{ cursor: tool === "select" ? "default" : "crosshair" }}>
            <g className="ws-sk-grid">{grid}</g>
            {[...sk.shapes].sort((a, b) => Number(b.id === sel) - Number(a.id === sel)).map(shapeEl)}
            {draftEl}
            {cursor && tool !== "select" ? (() => { const [x, y] = toS(cursor); return <g className="ws-sk-cursor"><line x1={x - 10} x2={x + 10} y1={y} y2={y} /><line x1={x} x2={x} y1={y - 10} y2={y + 10} /></g>; })() : null}
          </svg>
          <p className="ws-sk-status">{cursor ? `X ${f1(cursor[0])}  Y ${f1(cursor[1])} mm` : "Move over the plan"} · {shift ? "Ortho (Shift)" : mode === "ortho" ? "Ortho" : mode === "angle" ? "15° steps" : "free"} · grid {sk.grid || "off"} · scroll to zoom, right-drag to pan</p>
          {!sk.shapes.length && !draft ? <div className="ws-sk-welcome" data-testid="sk-welcome">
            <b>New here? Three steps:</b>
            <ol><li>Pick a tool above (Rectangle is a good start) and click two corners on the grid. The sizes show while you draw.</li>
              <li>Each shape rises into 3D on the right. Set its height in the list; choose <i>Cuts a hole</i> for windows, doors and holes.</li>
              <li>Press <b>Done: make 3D</b>. The part keeps the sketch, so you can open it again and change it.</li></ol>
            <small>For a house: draw the floor with Rectangle, then the walls with Wall and click back on the first point to close the room.</small>
          </div> : null}
        </div>
        <div className="ws-sk-side">
          <div className="ws-sk-3d" ref={host3d} data-testid="sk-3d"><button type="button" onClick={() => preview.current?.fit()} className="ws-sk-fit3d">Fit view</button></div>
          <p className="ws-sk-facts" data-testid="sk-facts" aria-live="polite">{!made.features.length ? "Nothing drawn yet." : cur?.error ? <span className="pcb-bad">{cur.error}</span> : r ? <>{solidSize!.map(f1).join(" × ")} mm · {(r.volume / 1000).toFixed(2)} cm³ · {r.watertight ? <span className="pcb-ok">watertight</span> : <span className="pcb-bad">not watertight</span>}{!cur ? " · updating…" : ""}</> : "Building the solid…"}</p>
          <ul className="ws-sk-list" aria-label="Shapes" data-testid="sk-list">
            {sk.shapes.map((s, i) => { const prob = shapeProblem(s); return <li key={s.id} className={s.id === sel ? "sel" : ""} onClick={() => setSel(s.id)}>
              <span className="ws-sk-name">{i + 1}. {s.name ?? KIND_NAME[s.kind]}{s.kind === "wall" ? (s.closed ? " (room)" : "") : ""}</span>
              <select value={s.op} onChange={(e) => setShape(s.id, { op: e.target.value as "add" | "cut" })} aria-label={`Shape ${i + 1} adds or cuts`}><option value="add">add</option><option value="cut">cut</option></select>
              <label>h <input type="number" min={0.2} step={1} value={s.h} onChange={(e) => setShape(s.id, { h: Math.max(0.2, Number(e.target.value) || 0.2) })} aria-label={`Shape ${i + 1} height`} data-testid={`sk-h-${i}`} /></label>
              <label title="Starts this high above the plan">z <input type="number" step={1} value={s.z ?? 0} onChange={(e) => setShape(s.id, { z: Number(e.target.value) || 0 })} aria-label={`Shape ${i + 1} start height`} /></label>
              {s.kind === "wall" ? <label>t <input type="number" min={0.4} step={0.5} value={s.thick ?? 4} onChange={(e) => setShape(s.id, { thick: Math.max(0.4, Number(e.target.value) || 0.4) })} aria-label={`Shape ${i + 1} wall thickness`} /></label> : null}
              <button type="button" className="kit-clear" onClick={(e) => { e.stopPropagation(); commit({ ...sk, shapes: sk.shapes.filter((x) => x.id !== s.id) }); }} aria-label={`Remove shape ${i + 1}`}>✕</button>
              {prob ? <small className="pcb-warn">{prob}</small> : null}
            </li>; })}
          </ul>
          <p className="pcb-muted ws-sk-note">Shapes are built in list order: a <i>cut</i> takes away from the shapes above it. Holes, fillets and other features added in the part editor stay after you change the sketch.</p>
        </div>
      </div>
    </div>
  </div>, document.body);
}
