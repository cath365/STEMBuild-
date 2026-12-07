"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { dist, v, type Symmetry, type Vec2 } from "@/lib/design/geometry";
import { completeSymmetric } from "@/lib/design/geometry";
import { moveShape, newId, shapeLoop, type Profile, type Shape } from "@/lib/design/sketch";
import { footprint, partById, type PlacedPart } from "@/lib/design/engineering";

export type SketchTool = "select" | "line" | "spline" | "rect" | "circle" | "polygon";

type Props = {
  layer: "sketch" | "parts";
  shapes: Shape[];
  profiles: Profile[];
  parts: PlacedPart[];
  tool: SketchTool;
  symmetry: Symmetry;
  snap: boolean;
  polygonSides: number;
  selectedShape: string | null;
  selectedPart: string | null;
  problemShapes: Set<string>;
  centreOfMass?: Vec2 | null;
  onShapes: (shapes: Shape[], commit: boolean) => void;
  onParts: (parts: PlacedPart[], commit: boolean) => void;
  onSelectShape: (id: string | null) => void;
  onSelectPart: (id: string | null) => void;
  onToolDone: () => void;
};

type Drag =
  | { kind: "pan"; sx: number; sy: number; cx: number; cy: number }
  | { kind: "shape"; id: string; last: Vec2 }
  | { kind: "point"; id: string; index: number }
  | { kind: "radius"; id: string }
  | { kind: "corner"; id: string; which: "a" | "b" }
  | { kind: "part"; uid: string; offset: Vec2 };

type Creating = { tool: "rect" | "circle" | "polygon"; start: Vec2; current: Vec2 };

const poly = (pts: Vec2[]) => pts.map((p) => `${p.x.toFixed(2)},${(-p.y).toFixed(2)}`).join(" ");

export function SketchCanvas(props: Props) {
  const { layer, shapes, profiles, parts, tool, symmetry, snap, selectedShape, selectedPart } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ cx: 0, cy: 0, span: 320 });
  const [aspect, setAspect] = useState(1.5);
  // A half-drawn path belongs to the tool it was started with; switching tool abandons it.
  const [draft, setDraft] = useState<{ key: string; points: Vec2[] }>({ key: "", points: [] });
  const draftKey = `${layer}:${tool}:${symmetry}`;
  const drawing = draft.key === draftKey ? draft.points : [];
  const setDrawing = (points: Vec2[]) => setDraft({ key: draftKey, points });
  const [cursor, setCursor] = useState<Vec2 | null>(null);
  const [creating, setCreating] = useState<Creating | null>(null);
  const drag = useRef<Drag | null>(null);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.height > 0) setAspect(r.width / r.height); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const width = view.span * Math.max(1, aspect), height = view.span * Math.max(1, 1 / aspect);
  const viewBox = `${view.cx - width / 2} ${-view.cy - height / 2} ${width} ${height}`;
  const px = view.span / 600; // roughly one screen pixel in mm
  const gridStep = view.span > 600 ? 20 : view.span > 200 ? 10 : 5;

  function toWorld(e: { clientX: number; clientY: number }): Vec2 {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM();
    const p = m ? pt.matrixTransform(m.inverse()) : pt;
    return v(p.x, -p.y);
  }
  const snapped = (p: Vec2) => (snap ? v(Math.round(p.x), Math.round(p.y)) : v(Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10));

  const updateShape = (id: string, f: (s: Shape) => Shape) => props.onShapes(shapes.map((s) => (s.id === id ? f(s) : s)), false);

  function finishPath(points: Vec2[]) {
    const minPoints = symmetry === "none" ? 3 : 2;
    if (points.length >= minPoints) {
      const shape: Shape = { id: newId(), kind: "path", points: completeSymmetric(points, symmetry), smooth: tool === "spline" };
      props.onShapes([...shapes, shape], true);
      props.onSelectShape(shape.id);
    }
    setDrawing([]);
    props.onToolDone();
  }

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.button !== 1) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const raw = toWorld(e), p = snapped(raw);
    const target = (e.target as Element).closest("[data-kind]") as HTMLElement | null;
    const kind = target?.dataset.kind, id = target?.dataset.id ?? "";

    const pan = (): Drag => ({ kind: "pan", sx: e.clientX, sy: e.clientY, cx: view.cx, cy: view.cy });
    if (e.button === 1) { drag.current = pan(); return; }

    if (layer === "parts") {
      if (kind === "part") {
        const part = parts.find((pp) => pp.uid === id)!;
        props.onSelectPart(id);
        drag.current = { kind: "part", uid: id, offset: v(raw.x - part.x, raw.y - part.y) };
      } else { props.onSelectPart(null); drag.current = pan(); }
      return;
    }

    if (tool === "line" || tool === "spline") {
      if (drawing.length >= 3 && symmetry === "none" && dist(p, drawing[0]) < 8 * px) { finishPath(drawing); return; }
      setDrawing([...drawing, p]);
      return;
    }
    if (tool === "rect" || tool === "circle" || tool === "polygon") { setCreating({ tool, start: p, current: p }); return; }

    // Select tool
    if (kind === "point") { drag.current = { kind: "point", id, index: Number(target!.dataset.index) }; return; }
    if (kind === "radius") { drag.current = { kind: "radius", id }; return; }
    if (kind === "corner") { drag.current = { kind: "corner", id, which: target!.dataset.which as "a" | "b" }; return; }
    if (kind === "shape") { props.onSelectShape(id); drag.current = { kind: "shape", id, last: p }; return; }
    props.onSelectShape(null);
    drag.current = pan();
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const raw = toWorld(e), p = snapped(raw);
    setCursor(p);
    if (creating) { setCreating({ ...creating, current: p }); return; }
    const d = drag.current;
    if (!d) return;
    switch (d.kind) {
      case "pan": {
        const rect = svgRef.current!.getBoundingClientRect();
        const k = width / Math.max(1, rect.width);
        setView((vw) => ({ ...vw, cx: d.cx - (e.clientX - d.sx) * k, cy: d.cy + (e.clientY - d.sy) * k }));
        break;
      }
      case "shape": { const dx = p.x - d.last.x, dy = p.y - d.last.y; if (dx || dy) { updateShape(d.id, (s) => moveShape(s, dx, dy)); drag.current = { ...d, last: p }; } break; }
      case "point": updateShape(d.id, (s) => (s.kind === "path" ? { ...s, points: s.points.map((q, i) => (i === d.index ? p : q)) } : s)); break;
      case "radius": updateShape(d.id, (s) => (s.kind === "circle" || s.kind === "ngon" ? { ...s, radius: Math.max(0.5, dist(s.center, p)) } : s)); break;
      case "corner": updateShape(d.id, (s) => (s.kind === "rect" ? { ...s, [d.which]: p } : s)); break;
      case "part": {
        let x = Math.round((raw.x - d.offset.x) * (snap ? 1 : 10)) / (snap ? 1 : 10), y = Math.round((raw.y - d.offset.y) * (snap ? 1 : 10)) / (snap ? 1 : 10);
        const moving = parts.find((pp) => pp.uid === d.uid);
        if (moving && partById(moving.partId)?.category === "prop") {
          const motor = parts.find((pp) => partById(pp.partId)?.category === "motor" && dist(v(pp.x, pp.y), v(x, y)) < 10);
          if (motor) { x = motor.x; y = motor.y; }
        }
        props.onParts(parts.map((pp) => (pp.uid === d.uid ? { ...pp, x, y } : pp)), false);
        break;
      }
    }
  }

  function onPointerUp() {
    if (creating) {
      const d = creating;
      setCreating(null);
      const r = dist(d.start, d.current);
      let shape: Shape | null = null;
      if (d.tool === "rect" && Math.abs(d.current.x - d.start.x) > 0.5 && Math.abs(d.current.y - d.start.y) > 0.5) shape = { id: newId(), kind: "rect", a: d.start, b: d.current, radius: 0 };
      if (d.tool === "circle" && r > 0.5) shape = { id: newId(), kind: "circle", center: d.start, radius: r };
      if (d.tool === "polygon" && r > 0.5) shape = { id: newId(), kind: "ngon", center: d.start, radius: r, sides: props.polygonSides };
      if (shape) { props.onShapes([...shapes, shape], true); props.onSelectShape(shape.id); props.onToolDone(); }
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "shape" || d.kind === "point" || d.kind === "radius" || d.kind === "corner") props.onShapes(shapes, true);
    if (d.kind === "part") props.onParts(parts, true);
  }

  function onWheel(e: React.WheelEvent<SVGSVGElement>) {
    const at = toWorld(e);
    const k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    setView((vw) => {
      const span = Math.min(3000, Math.max(20, vw.span * k));
      const f = span / vw.span;
      return { span, cx: at.x - (at.x - vw.cx) * f, cy: at.y - (at.y - vw.cy) * f };
    });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (e.key === "Escape") { setDrawing([]); setCreating(null); drag.current = null; }
      if (e.key === "Enter" && drawing.length) finishPath(drawing);
      if (e.key === "Backspace" && drawing.length) { e.preventDefault(); setDrawing(drawing.slice(0, -1)); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ----- rendering -----
  const preview = useMemo(() => {
    if (!drawing.length || !cursor) return null;
    const pts = [...drawing, cursor];
    if (symmetry === "none") return { open: pts, closed: null as Vec2[] | null };
    const loop = completeSymmetric(pts, symmetry);
    const shape: Shape = { id: "preview", kind: "path", points: loop, smooth: tool === "spline" };
    return { open: pts, closed: shapeLoop(shape) };
  }, [drawing, cursor, symmetry, tool]);

  const createPreview = creating ? (() => {
    const r = dist(creating.start, creating.current);
    if (creating.tool === "rect") return shapeLoop({ id: "c", kind: "rect", a: creating.start, b: creating.current, radius: 0 });
    if (creating.tool === "circle") return shapeLoop({ id: "c", kind: "circle", center: creating.start, radius: Math.max(0.1, r) });
    return shapeLoop({ id: "c", kind: "ngon", center: creating.start, radius: Math.max(0.1, r), sides: props.polygonSides });
  })() : null;

  const grid = useMemo(() => {
    const lines: React.ReactElement[] = [];
    const x0 = Math.floor((view.cx - width / 2) / gridStep) * gridStep, x1 = view.cx + width / 2;
    const y0 = Math.floor((view.cy - height / 2) / gridStep) * gridStep, y1 = view.cy + height / 2;
    for (let x = x0; x <= x1; x += gridStep) lines.push(<line key={`x${x}`} x1={x} x2={x} y1={-(view.cy + height / 2)} y2={-(view.cy - height / 2)} className={x % (gridStep * 5) === 0 ? "ds-grid-major" : "ds-grid"} />);
    for (let y = y0; y <= y1; y += gridStep) lines.push(<line key={`y${y}`} y1={-y} y2={-y} x1={view.cx - width / 2} x2={view.cx + width / 2} className={y % (gridStep * 5) === 0 ? "ds-grid-major" : "ds-grid"} />);
    return lines;
  }, [view, width, height, gridStep]);

  const selected = shapes.find((s) => s.id === selectedShape);
  const sw = 1.6 * px;

  return <div className="ds-canvas-wrap">
    <svg
      ref={svgRef}
      className={`ds-canvas ds-tool-${layer === "parts" ? "parts" : tool}`}
      viewBox={viewBox}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setCursor(null)}
      onWheel={onWheel}
      onDoubleClick={() => { if (drawing.length) finishPath(drawing); }}
      role="application"
      aria-label={layer === "parts" ? "Top view: drag parts onto the frame" : "Sketch area: draw closed shapes in millimetres"}
    >
      <g>{grid}</g>
      <line x1={view.cx - width} x2={view.cx + width} y1={0} y2={0} className={symmetry !== "none" && layer === "sketch" ? "ds-axis ds-axis-active" : "ds-axis"} strokeWidth={sw} />
      <line y1={-(view.cy + height)} y2={-(view.cy - height)} x1={0} x2={0} className={symmetry !== "none" && layer === "sketch" ? "ds-axis ds-axis-active" : "ds-axis"} strokeWidth={sw} />

      {profiles.map((pr) => <path key={`m${pr.shapeId}`} className="ds-material" fillRule="evenodd" d={[pr.outer, ...pr.holes].map((loop) => `M${poly(loop)}Z`).join(" ")} />)}

      {shapes.map((s) => {
        const loop = shapeLoop(s);
        const bad = props.problemShapes.has(s.id);
        return <polygon key={s.id} data-kind={layer === "sketch" ? "shape" : undefined} data-id={s.id} points={poly(loop)} className={`ds-shape${s.id === selectedShape ? " is-selected" : ""}${bad ? " is-bad" : ""}`} strokeWidth={(s.id === selectedShape ? 2.4 : 1.4) * px} />;
      })}

      {layer === "sketch" && selected && tool === "select" && <g>
        {selected.kind === "path" && selected.points.map((p, i) => <circle key={i} data-kind="point" data-id={selected.id} data-index={i} cx={p.x} cy={-p.y} r={5 * px} className="ds-handle" strokeWidth={sw} />)}
        {selected.kind === "path" && selected.smooth && <polyline points={poly([...selected.points, selected.points[0]])} className="ds-control-line" strokeWidth={px} />}
        {(selected.kind === "circle" || selected.kind === "ngon") && <circle data-kind="radius" data-id={selected.id} cx={selected.center.x + selected.radius} cy={-selected.center.y} r={5 * px} className="ds-handle" strokeWidth={sw} />}
        {selected.kind === "rect" && (["a", "b"] as const).map((w) => <rect key={w} data-kind="corner" data-id={selected.id} data-which={w} x={selected[w].x - 4 * px} y={-selected[w].y - 4 * px} width={8 * px} height={8 * px} className="ds-handle" strokeWidth={sw} />)}
      </g>}

      {layer === "parts" && parts.map((placed, index) => {
        const spec = partById(placed.partId);
        if (!spec) return null;
        // Stacked parts (flight controller on ESC on battery) share one label: the top part's, plus a count.
        const near = (o: PlacedPart) => partById(o.partId)?.category !== "prop" && Math.hypot(o.x - placed.x, o.y - placed.y) < 8;
        const covered = parts.slice(index + 1).some(near);
        const under = parts.slice(0, index).filter(near).length;
        const outline = footprint(placed, spec);
        const isProp = spec.category === "prop";
        return <g key={placed.uid} data-kind="part" data-id={placed.uid} className={`ds-part${placed.uid === selectedPart ? " is-selected" : ""}${isProp ? " is-prop" : ""}`}>
          <polygon points={poly(outline)} fill={spec.color} strokeWidth={(placed.uid === selectedPart ? 2.4 : 1.2) * px} />
          {!isProp && !covered && <text x={placed.x} y={-placed.y} fontSize={Math.max(3, 11 * px)} textAnchor="middle" dominantBaseline="middle">{spec.name.split(" (")[0].split(" ").slice(0, 2).join(" ")}{under > 0 ? ` +${under}` : ""}</text>}
        </g>;
      })}
      {layer === "parts" && props.centreOfMass && <g className="ds-com" transform={`translate(${props.centreOfMass.x} ${-props.centreOfMass.y})`}>
        <circle r={6 * px} strokeWidth={sw} /><path d={`M${-9 * px} 0H${9 * px}M0 ${-9 * px}V${9 * px}`} strokeWidth={sw} />
      </g>}

      {preview && <>
        {preview.closed && <polygon points={poly(preview.closed)} className="ds-preview-fill" strokeWidth={px} />}
        <polyline points={poly(preview.open)} className="ds-preview" strokeWidth={1.6 * px} />
        {drawing.map((p, i) => <circle key={i} cx={p.x} cy={-p.y} r={3.5 * px} className="ds-preview-point" />)}
      </>}
      {createPreview && <polygon points={poly(createPreview)} className="ds-preview-fill" strokeWidth={1.4 * px} />}
      {cursor && layer === "sketch" && tool !== "select" && <circle cx={cursor.x} cy={-cursor.y} r={2.5 * px} className="ds-cursor" />}
    </svg>
    <div className="ds-canvas-status" aria-live="polite">
      {cursor ? `x ${cursor.x.toFixed(1)}  y ${cursor.y.toFixed(1)} mm` : "Scroll to zoom · drag empty space to move the view"}
      {drawing.length > 0 && ` · ${drawing.length} point${drawing.length === 1 ? "" : "s"}: ${symmetry === "none" ? "click the first point, double-click or press Enter to close" : "double-click or press Enter to finish"} · Backspace undoes a point`}
    </div>
    <div className="ds-zoom">
      <button type="button" className="btn btn-sm" onClick={() => setView((vw) => ({ ...vw, span: Math.max(20, vw.span / 1.4) }))} aria-label="Zoom in">+</button>
      <button type="button" className="btn btn-sm" onClick={() => setView((vw) => ({ ...vw, span: Math.min(3000, vw.span * 1.4) }))} aria-label="Zoom out">−</button>
      <button type="button" className="btn btn-sm" onClick={() => {
        const pts = [...shapes.flatMap(shapeLoop), ...parts.flatMap((pp) => { const s = partById(pp.partId); return s ? footprint(pp, s) : []; })];
        if (!pts.length) { setView({ cx: 0, cy: 0, span: 320 }); return; }
        const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
        const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
        setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, span: Math.max(40, Math.max(w / Math.max(1, aspect), h) * 1.2, w * 1.2 / Math.max(1, aspect)) });
      }}>Fit</button>
    </div>
  </div>;
}
