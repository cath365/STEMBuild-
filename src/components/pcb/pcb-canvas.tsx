"use client";

// Board editor: vector SVG in millimetres. Select / move, 45° routing with live clearance warnings,
// vias, copper zones, silkscreen text, mounting holes, outline editing and measuring.

import { useMemo, useRef, useState } from "react";
import { gap, padShape, type Connectivity, type Prim, type Shape } from "@/lib/pcb/copper";
import type { DrcIssue } from "@/lib/pcb/drc";
import { LIB_BY_ID } from "@/lib/pcb/library";
import { allPads, bbox, dist, flatten, partRect, pointInPolygon, segPointDist, uid, type CuLayer, type PcbDoc, type PlacedPad, type Pt } from "@/lib/pcb/model";
import { silkArt } from "@/lib/pcb/silk";
import { LAYER_COLOURS, r4, route45, snapPt, usePanZoom, type Apply, type LayerVis, type PcbTool, type Sel } from "./view";

type Props = {
  doc: PcbDoc; apply: Apply; conn: Connectivity; rats: { net: string; a: Pt; b: Pt }[]; drc: DrcIssue[] | null;
  sel: Sel; setSel: (s: Sel) => void; tool: PcbTool; setTool: (t: PcbTool) => void;
  layer: CuLayer; setLayer: (l: CuLayer) => void; width: number; grid: number; vis: LayerVis;
  net: string | null; setNet: (n: string | null) => void; zoneNet: string; focus: Pt | null;
  onStatus: (s: string) => void;
};

const padD = (p: { x: number; y: number; w: number; h: number; shape: string }) => {
  if (p.shape === "rect") return <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} />;
  const r = p.shape === "roundrect" ? Math.min(p.w, p.h) * 0.25 : Math.min(p.w, p.h) / 2;
  return <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx={r} ry={r} />;
};
const poly = (pts: Pt[]) => pts.map((p) => `${p.x},${p.y}`).join(" ");
function PrimEl({ p, fill }: { p: Prim; fill: string }) {
  if (p.t === "circle") return <circle cx={p.c.x} cy={p.c.y} r={p.d / 2} fill={fill} />;
  if (p.t === "rect") return <rect x={p.c.x - p.w / 2} y={p.c.y - p.h / 2} width={p.w} height={p.h} fill={fill} />;
  if (p.t === "obround") { const r = Math.min(p.w, p.h) / 2; return <rect x={p.c.x - p.w / 2} y={p.c.y - p.h / 2} width={p.w} height={p.h} rx={r} ry={r} fill={fill} />; }
  if (p.t === "poly") return <polygon points={poly(p.pts)} fill={fill} />;
  return p.closed ? <polygon points={poly(p.pts)} fill="none" stroke={fill} strokeWidth={p.w} strokeLinejoin="round" /> : <polyline points={poly(p.pts)} fill="none" stroke={fill} strokeWidth={p.w} strokeLinecap="round" strokeLinejoin="round" />;
}

export function PcbCanvas(p: Props) {
  const { doc, apply, conn, sel, setSel, tool, layer, width, grid, vis, net } = p;
  const outline = useMemo(() => flatten(doc.board.outline), [doc.board.outline]);
  const box = useMemo(() => { const b = bbox(outline); const ext = doc.parts.filter((q) => q.pcb).map((q) => ({ x: q.pcb!.x, y: q.pcb!.y })); return bbox([...outline, ...ext]); }, [outline, doc.parts]);
  const { ref: hostRef, ...pz } = usePanZoom({ minX: box.minX - 3, minY: box.minY - 3, maxX: box.maxX + 3, maxY: box.maxY + 3 }, 0.5, 200);
  const pads = useMemo(() => allPads(doc), [doc]);
  const silkTop = useMemo(() => (vis["F.Silk"] ? silkArt(doc, "top") : []), [doc, vis]);
  const silkBot = useMemo(() => (vis["B.Silk"] ? silkArt(doc, "bottom") : []), [doc, vis]);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [routePts, setRoutePts] = useState<Pt[] | null>(null);
  const [diagFirst, setDiagFirst] = useState(false);
  const [zonePts, setZonePts] = useState<Pt[] | null>(null);
  const [measure, setMeasure] = useState<Pt[]>([]);
  const drag = useRef<null | { kind: "pan"; x: number; y: number; cx: number; cy: number } | { kind: "move"; sel: NonNullable<Sel>; from: Pt; orig: Pt; started: boolean } | { kind: "vertex"; index: number; cutout?: number }>(null);

  const itemNetOf = (i: number) => conn.itemNet[i];
  const netAt = (pt: Pt, l: CuLayer): string | null => {
    for (let i = 0; i < conn.items.length; i++) { const it = conn.items[i]; if (it.layers.includes(l) && gap(it.shape, { kind: "cap", a: pt, b: pt, r: 0 }) <= 0) return itemNetOf(i); }
    return null;
  };
  const padAt = (pt: Pt, l?: CuLayer): PlacedPad | null => pads.find((q) => (!l || q.layers.includes(l)) && gap(padShape(q), { kind: "cap", a: pt, b: pt, r: 0 }) <= 0) ?? null;
  /** Snap to a pad centre, a track end / corner, a via, or the grid. */
  const snapTo = (pt: Pt, l?: CuLayer): Pt => {
    const pad = padAt(pt, l);
    if (pad) return { x: pad.x, y: pad.y };
    const tol = 8 / pz.view.s;
    for (const v of doc.vias) if (dist(v, pt) < Math.max(tol, v.d / 2)) return { x: v.x, y: v.y };
    for (const t of doc.tracks) if (!l || t.layer === l) for (const q of t.pts) if (dist(q, pt) < Math.max(tol, t.width / 2)) return q;
    return snapPt(pt, grid);
  };

  /** Copper of other nets that the route preview would come too close to: live conflict warning. */
  const routeConflict = (pts: Pt[], routeNet: string | null) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const seg: Shape = { kind: "cap", a: pts[k], b: pts[k + 1], r: width / 2 };
      for (let i = 0; i < conn.items.length; i++) {
        const it = conn.items[i];
        if (!it.layers.includes(layer)) continue;
        const n = itemNetOf(i);
        if (routeNet && n === routeNet) continue;
        if (!routeNet && n === null) continue;
        if (gap(seg, it.shape) < doc.rules.clearance - 1e-6) return it.label + (n ? ` (${n})` : "");
      }
    }
    return null;
  };

  function hit(pt: Pt): Sel {
    const tol = 6 / pz.view.s;
    const order: CuLayer[] = layer === "F.Cu" ? ["F.Cu", "B.Cu"] : ["B.Cu", "F.Cu"];
    for (const v of doc.vias) if (dist(v, pt) <= v.d / 2 + tol * 0.3) return { kind: "via", id: v.id };
    for (const l of order) {
      if (!vis[l]) continue;
      for (const t of doc.tracks) if (t.layer === l) for (let k = 0; k < t.pts.length - 1; k++) if (segPointDist(pt, t.pts[k], t.pts[k + 1]) <= t.width / 2 + tol * 0.3) return { kind: "track", id: t.id };
    }
    for (const t of doc.texts) if (Math.abs(pt.x - t.x) < (t.text.length * t.size) / 2 && Math.abs(pt.y - t.y) < t.size) return { kind: "text", id: t.id };
    for (const h of doc.holes) if (dist(h, pt) <= h.drill / 2 + tol * 0.3) return { kind: "hole", id: h.id };
    const pad = padAt(pt);
    if (pad) return { kind: "part", id: pad.partId };
    for (const part of [...doc.parts].reverse()) if (part.pcb) { const r = partRect(part, "courtyard"); if (pointInPolygon(pt, r)) return { kind: "part", id: part.id }; }
    for (const z of doc.zones) if (vis.zones && pointInPolygon(pt, z.pts)) return { kind: "zone", id: z.id };
    return null;
  }

  function finishRoute(pts: Pt[]) {
    const clean = pts.filter((q, i) => i === 0 || dist(q, pts[i - 1]) > 1e-6);
    if (clean.length >= 2) apply((d) => ({ ...d, tracks: [...d.tracks, { id: uid("t"), layer, width, pts: clean.map(r4) }] }));
    setRoutePts(null);
  }
  function addVia(at: Pt) {
    apply((d) => ({ ...d, vias: [...d.vias, { id: uid("v"), x: at.x, y: at.y, d: Math.max(d.rules.viaDia, 0.6), drill: Math.max(d.rules.viaDrill, 0.3) }] }));
  }

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const w = pz.toWorld(e.clientX, e.clientY);
    if (e.button === 1 || e.button === 2) { drag.current = { kind: "pan", x: e.clientX, y: e.clientY, cx: pz.view.cx, cy: pz.view.cy }; return; }
    if (tool === "route") {
      const at = snapTo(w, layer);
      if (!routePts) { setRoutePts([at]); const n = netAt(at, layer); p.setNet(n); p.onStatus(n ? `Routing net ${n} on ${layer}. Click to add corners, click a pad or double-click to finish. V: via. /: change 45° corner. Esc: cancel.` : `Routing on ${layer}.`); return; }
      const last = routePts[routePts.length - 1];
      const next = [...routePts, ...route45(last, at, diagFirst)];
      if (padAt(at, layer) && routePts.length >= 1 && dist(at, routePts[0]) > 1e-6) finishRoute(next);
      else setRoutePts(next);
      return;
    }
    if (tool === "via") { addVia(snapTo(w)); return; }
    if (tool === "zone") {
      const at = snapPt(w, grid);
      if (zonePts && zonePts.length >= 3 && dist(at, zonePts[0]) < 8 / pz.view.s) { closeZone(zonePts); return; }
      setZonePts([...(zonePts ?? []), at]);
      return;
    }
    if (tool === "text") { const at = snapPt(w, grid); const id = uid("s"); apply((d) => ({ ...d, texts: [...d.texts, { id, text: "TEXT", x: at.x, y: at.y, size: 1.2, rot: 0, side: layer === "F.Cu" ? "top" : "bottom" }] })); setSel({ kind: "text", id }); p.setTool("select"); return; }
    if (tool === "hole") { const at = snapPt(w, grid); const id = uid("h"); apply((d) => ({ ...d, holes: [...d.holes, { id, x: at.x, y: at.y, drill: 3.2, plated: false }] })); setSel({ kind: "hole", id }); return; }
    if (tool === "measure") { const at = snapTo(w); setMeasure(measure.length >= 2 ? [at] : [...measure, at]); return; }
    if (tool === "outline") {
      const idx = doc.board.outline.findIndex((v) => dist(v, w) < 8 / pz.view.s);
      if (idx >= 0) { apply((d) => ({ ...d }), {}); drag.current = { kind: "vertex", index: idx }; setSel({ kind: "vertex", index: idx }); return; }
      // Click near an edge midpoint: insert a vertex there.
      const vs = doc.board.outline;
      for (let i = 0; i < vs.length; i++) {
        const a = vs[i], b = vs[(i + 1) % vs.length], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (dist(m, w) < 8 / pz.view.s) { apply((d) => ({ ...d, board: { ...d.board, outline: [...vs.slice(0, i + 1), { x: r4(m).x, y: r4(m).y }, ...vs.slice(i + 1)] } })); setSel({ kind: "vertex", index: i + 1 }); drag.current = { kind: "vertex", index: i + 1 }; return; }
      }
      drag.current = { kind: "pan", x: e.clientX, y: e.clientY, cx: pz.view.cx, cy: pz.view.cy };
      return;
    }
    // select
    const h = hit(w);
    setSel(h);
    if (h?.kind === "part" || h?.kind === "track" || h?.kind === "via") {
      const n = h.kind === "part" ? null : netAt(w, h.kind === "track" ? doc.tracks.find((t) => t.id === h.id)!.layer : layer);
      p.setNet(n);
    } else p.setNet(null);
    if (h && (h.kind === "part" || h.kind === "text" || h.kind === "hole" || h.kind === "via")) {
      const orig = h.kind === "part" ? { x: doc.parts.find((q) => q.id === h.id)!.pcb!.x, y: doc.parts.find((q) => q.id === h.id)!.pcb!.y } : h.kind === "text" ? doc.texts.find((q) => q.id === h.id)! : h.kind === "hole" ? doc.holes.find((q) => q.id === h.id)! : doc.vias.find((q) => q.id === h.id)!;
      if (h.kind === "part" && doc.parts.find((q) => q.id === h.id)?.pcb?.locked) return;
      drag.current = { kind: "move", sel: h, from: w, orig: { x: orig.x, y: orig.y }, started: false };
      return;
    }
    if (!h) drag.current = { kind: "pan", x: e.clientX, y: e.clientY, cx: pz.view.cx, cy: pz.view.cy };
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const w = pz.toWorld(e.clientX, e.clientY);
    setCursor(tool === "route" ? snapTo(w, layer) : snapPt(w, grid));
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") { pz.setView({ ...pz.view, cx: d.cx - (e.clientX - d.x) / pz.view.s, cy: d.cy - (e.clientY - d.y) / pz.view.s }); return; }
    if (d.kind === "vertex") {
      const at = r4(snapPt(w, grid));
      apply((doc0) => ({ ...doc0, board: { ...doc0.board, outline: doc0.board.outline.map((v, i) => (i === d.index ? { ...v, x: at.x, y: at.y } : v)) } }), { merge: true });
      return;
    }
    const at = snapPt({ x: d.orig.x + (w.x - d.from.x), y: d.orig.y + (w.y - d.from.y) }, grid);
    if (!d.started) { if (dist(w, d.from) * pz.view.s < 3) return; d.started = true; apply((x) => ({ ...x })); }
    const s = d.sel;
    apply((x) => {
      if (s.kind === "part") return { ...x, parts: x.parts.map((q) => (q.id === s.id && q.pcb ? { ...q, pcb: { ...q.pcb, x: at.x, y: at.y } } : q)) };
      if (s.kind === "text") return { ...x, texts: x.texts.map((q) => (q.id === s.id ? { ...q, x: at.x, y: at.y } : q)) };
      if (s.kind === "hole") return { ...x, holes: x.holes.map((q) => (q.id === s.id ? { ...q, x: at.x, y: at.y } : q)) };
      if (s.kind === "via") return { ...x, vias: x.vias.map((q) => (q.id === s.id ? { ...q, x: at.x, y: at.y } : q)) };
      return x;
    }, { merge: true });
  };
  const onPointerUp = () => { drag.current = null; };

  function closeZone(pts: Pt[]) {
    if (pts.length >= 3) { const id = uid("z"); apply((d) => ({ ...d, zones: [...d.zones, { id, layer, net: p.zoneNet, pts: pts.map(r4), clearance: Math.max(0.3, d.rules.clearance), thermal: true }] })); setSel({ kind: "zone", id }); }
    setZonePts(null);
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { if (routePts) setRoutePts(null); else if (zonePts) setZonePts(null); else { setSel(null); p.setNet(null); setMeasure([]); } e.stopPropagation(); return; }
    if (tool === "route" && routePts) {
      if (e.key === "/") { setDiagFirst(!diagFirst); e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === "Enter") { finishRoute(cursor ? [...routePts, ...route45(routePts[routePts.length - 1], cursor, diagFirst)] : routePts); e.stopPropagation(); return; }
      if (e.key === "Backspace") { setRoutePts(routePts.length > 1 ? routePts.slice(0, -1) : null); e.preventDefault(); e.stopPropagation(); return; }
      if (e.key.toLowerCase() === "v" && cursor) {
        // Drop a via at the cursor, finish this layer's segment and carry on from the via on the other layer.
        const pts = [...routePts, ...route45(routePts[routePts.length - 1], cursor, diagFirst)];
        const end = pts[pts.length - 1];
        finishRoute(pts); addVia(end);
        const other: CuLayer = layer === "F.Cu" ? "B.Cu" : "F.Cu";
        p.setLayer(other); setRoutePts([end]);
        e.preventDefault(); e.stopPropagation(); return;
      }
    }
    if (tool === "zone" && zonePts && e.key === "Enter") { closeZone(zonePts); e.stopPropagation(); }
  };

  const routeNet = net;
  const preview = routePts && cursor ? [...routePts, ...route45(routePts[routePts.length - 1], cursor, diagFirst)] : null;
  const conflict = preview ? routeConflict(preview.slice(Math.max(0, routePts!.length - 1)), routeNet) : null;
  const hiOf = (n: string | null | undefined) => (net ? (n === net ? 1 : 0.35) : 1);
  const s = pz.view.s;
  const layers: CuLayer[] = layer === "F.Cu" ? ["B.Cu", "F.Cu"] : ["F.Cu", "B.Cu"];
  const selPart = sel?.kind === "part" ? doc.parts.find((q) => q.id === sel.id) : null;
  const gridStep = grid * Math.max(1, Math.ceil(6 / (grid * s)));

  return <div ref={hostRef} className="pcb-canvas" data-testid="pcb-canvas" data-scale={s.toFixed(4)} data-cx={pz.view.cx.toFixed(4)} data-cy={pz.view.cy.toFixed(4)}>
    <svg
      role="application" aria-label={`Board editor, tool ${tool}, active layer ${layer}`} tabIndex={0}
      width={pz.size.w} height={pz.size.h}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onPointerLeave={() => setCursor(null)}
      onDoubleClick={() => { if (tool === "route" && routePts && cursor) finishRoute([...routePts, ...route45(routePts[routePts.length - 1], cursor, diagFirst)]); if (tool === "zone" && zonePts) closeZone(zonePts); }}
      onWheel={(e) => pz.zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, pz.toWorld(e.clientX, e.clientY))}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
      style={{ cursor: tool === "select" ? "default" : "crosshair" }}
    >
      <defs>
        <pattern id="pcb-grid" width={gridStep} height={gridStep} patternUnits="userSpaceOnUse"><circle cx={0} cy={0} r={0.6 / s} fill="#5b6470" /></pattern>
        <clipPath id="pcb-board-clip"><polygon points={poly(outline)} /></clipPath>
        {conn.zones.map((zf) => <mask id={`zm-${zf.zone.id}`} key={zf.zone.id} maskUnits="userSpaceOnUse" x={-1e4} y={-1e4} width={2e4} height={2e4}>
          <polygon points={poly(zf.art.region)} fill="#fff" />
          {zf.art.clear.map((c, i) => <PrimEl key={`c${i}`} p={c} fill="#000" />)}
          {zf.art.spokes.map((c, i) => <PrimEl key={`s${i}`} p={c} fill="#fff" />)}
          {zf.art.spokes.length ? zf.art.clear.filter((c) => c.t === "stroke" || c.t === "poly").map((c, i) => <PrimEl key={`e${i}`} p={c} fill="#000" />) : null}
        </mask>)}
      </defs>
      <rect width="100%" height="100%" fill="#1b1f24" />
      <g transform={pz.transform}>
        <rect x={pz.view.cx - pz.size.w / s} y={pz.view.cy - pz.size.h / s} width={(2 * pz.size.w) / s} height={(2 * pz.size.h) / s} fill="url(#pcb-grid)" />
        <polygon points={poly(outline)} fill="#123524" fillOpacity={0.55} />
        {doc.board.cutouts.map((c, i) => <polygon key={i} points={poly(flatten(c))} fill="#1b1f24" />)}
        {layers.map((l) => vis[l] ? <g key={l} data-layer={l} opacity={l === layer ? 1 : 0.55}>
          {vis.zones ? conn.zones.filter((z) => z.zone.layer === l).map((zf) => <g key={zf.zone.id} clipPath="url(#pcb-board-clip)" opacity={hiOf(zf.zone.net) * (sel?.kind === "zone" && sel.id === zf.zone.id ? 0.75 : 0.5)}>
            <rect x={-1e3} y={-1e3} width={2e3} height={2e3} fill={LAYER_COLOURS[l]} mask={`url(#zm-${zf.zone.id})`} />
            <polygon points={poly(zf.zone.pts)} fill="none" stroke={LAYER_COLOURS[l]} strokeWidth={1.5 / s} strokeDasharray={`${4 / s} ${3 / s}`} />
          </g>) : null}
          {doc.tracks.filter((t) => t.layer === l).map((t) => {
            const i = conn.items.findIndex((it) => it.id === `trk:${t.id}:0`);
            const selected = sel?.kind === "track" && sel.id === t.id;
            return <polyline key={t.id} data-track={t.id} points={poly(t.pts)} fill="none" stroke={selected ? "#ffd166" : LAYER_COLOURS[l]} strokeWidth={t.width} strokeLinecap="round" strokeLinejoin="round" opacity={hiOf(i >= 0 ? conn.itemNet[i] : null)} />;
          })}
          <g fill={LAYER_COLOURS[l]}>{pads.filter((q) => q.layers.includes(l) && !(q.drill && l !== layer)).map((q, i) => <g key={i} opacity={hiOf(q.net)}>{padD(q)}</g>)}</g>
        </g> : null)}
        {/* Through-hole pads draw once in a neutral copper colour, as in most CAD tools. */}
        <g fill="#c9a24a">{pads.filter((q) => q.drill).map((q, i) => <g key={i} opacity={hiOf(q.net)} data-pad={q.key}>{padD(q)}</g>)}</g>
        {doc.vias.map((v) => <g key={v.id} data-via={v.id} opacity={hiOf(conn.itemNet[conn.items.findIndex((it) => it.id === `via:${v.id}`)])}><circle cx={v.x} cy={v.y} r={v.d / 2} fill={sel?.kind === "via" && sel.id === v.id ? "#ffd166" : "#b8bec6"} /><circle cx={v.x} cy={v.y} r={v.drill / 2} fill="#1b1f24" /></g>)}
        {pads.filter((q) => q.drill).map((q, i) => <circle key={`d${i}`} cx={q.x} cy={q.y} r={q.drill! / 2} fill="#1b1f24" />)}
        {doc.holes.map((h) => <g key={h.id} data-hole={h.id}>{h.plated && h.pad ? <circle cx={h.x} cy={h.y} r={h.pad / 2} fill="#c9a24a" /> : null}<circle cx={h.x} cy={h.y} r={h.drill / 2} fill="#0d0f12" stroke={sel?.kind === "hole" && sel.id === h.id ? "#ffd166" : "#8a93a0"} strokeWidth={1.2 / s} /></g>)}
        {[...silkBot.map((g) => ({ ...g, c: "#d39a8f", o: 0.7 })), ...silkTop.map((g) => ({ ...g, c: "#f0ecc0", o: 0.95 }))].map((g, i) => <path key={i} d={g.lines.map((l) => `M${l.map((q) => `${q.x},${q.y}`).join("L")}`).join("")} fill="none" stroke={g.c} strokeOpacity={g.o} strokeWidth={g.width} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />)}
        {doc.texts.filter((t) => sel?.kind === "text" && sel.id === t.id).map((t) => <rect key={t.id} x={t.x - (t.text.length * t.size) / 2 - 0.3} y={t.y - t.size / 2 - 0.3} width={t.text.length * t.size + 0.6} height={t.size + 0.6} fill="none" stroke="#ffd166" strokeWidth={1 / s} />)}
        {doc.parts.filter((q) => q.pcb && (vis.courtyard || q.id === selPart?.id)).map((q) => <polygon key={q.id} points={poly(partRect(q, "courtyard"))} fill={q.id === selPart?.id ? "rgba(255,209,102,0.08)" : "none"} stroke={q.id === selPart?.id ? "#ffd166" : "#c43ad6"} strokeWidth={1.2 / s} pointerEvents="none" />)}
        <polygon points={poly(outline)} fill="none" stroke="#e3d94f" strokeWidth={Math.max(0.1, 1.5 / s)} />
        {doc.board.cutouts.map((c, i) => <polygon key={i} points={poly(flatten(c))} fill="none" stroke="#e3d94f" strokeWidth={Math.max(0.1, 1.5 / s)} />)}
        {tool === "outline" ? doc.board.outline.map((v, i) => { const nx = doc.board.outline[(i + 1) % doc.board.outline.length]; return <g key={i}>
          <rect x={v.x - 4 / s} y={v.y - 4 / s} width={8 / s} height={8 / s} fill={sel?.kind === "vertex" && sel.index === i ? "#ffd166" : "#e3d94f"} data-vertex={i} />
          <circle cx={(v.x + nx.x) / 2} cy={(v.y + nx.y) / 2} r={3 / s} fill="none" stroke="#e3d94f" strokeWidth={1 / s} />
        </g>; }) : null}
        {vis.ratsnest ? p.rats.map((r, i) => <line key={i} x1={r.a.x} y1={r.a.y} x2={r.b.x} y2={r.b.y} stroke="#e8edf3" strokeWidth={1 / s} strokeDasharray={`${3 / s} ${2 / s}`} opacity={hiOf(r.net) * 0.9} data-rat={r.net} pointerEvents="none" />) : null}
        {vis.drc && p.drc ? p.drc.map((d, i) => <g key={i} pointerEvents="none" data-drc={d.code}>
          <circle cx={d.at.x} cy={d.at.y} r={Math.max(0.6, 7 / s)} fill="none" stroke={d.severity === "error" ? "#ff4d4f" : "#f5a623"} strokeWidth={2 / s} />
          {d.at2 ? <line x1={d.at.x} y1={d.at.y} x2={d.at2.x} y2={d.at2.y} stroke={d.severity === "error" ? "#ff4d4f" : "#f5a623"} strokeWidth={1 / s} strokeDasharray={`${2 / s} ${2 / s}`} /> : null}
        </g>) : null}
        {p.focus ? <circle cx={p.focus.x} cy={p.focus.y} r={14 / s} fill="none" stroke="#ffd166" strokeWidth={3 / s} pointerEvents="none" /> : null}
        {preview ? <polyline points={poly(preview)} fill="none" stroke={conflict ? "#ff4d4f" : LAYER_COLOURS[layer]} strokeOpacity={0.85} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" /> : null}
        {zonePts ? <polyline points={poly([...zonePts, ...(cursor ? [cursor] : [])])} fill={LAYER_COLOURS[layer]} fillOpacity={0.2} stroke={LAYER_COLOURS[layer]} strokeWidth={1.5 / s} pointerEvents="none" /> : null}
        {measure.length ? <g pointerEvents="none"><polyline points={poly([...measure, ...(measure.length === 1 && cursor ? [cursor] : [])])} stroke="#7ee0ff" strokeWidth={1.5 / s} fill="none" />
          {(() => { const b = measure.length === 2 ? measure[1] : cursor; if (!b) return null; const a = measure[0]; return <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6 / s} fontSize={12 / s} fill="#7ee0ff" textAnchor="middle">{dist(a, b).toFixed(2)} mm (Δx {Math.abs(b.x - a.x).toFixed(2)}, Δy {Math.abs(b.y - a.y).toFixed(2)})</text>; })()}
        </g> : null}
        {doc.parts.filter((q) => q.pcb && s > 6).map((q) => <text key={q.id} x={q.pcb!.x} y={q.pcb!.y} fontSize={Math.min(1.2, LIB_BY_ID[q.libId]?.footprint.body.h ?? 1)} fill="#ffffff" fillOpacity={0.55} textAnchor="middle" dominantBaseline="middle" pointerEvents="none">{q.ref}</text>)}
      </g>
    </svg>
    <div className="pcb-hud" aria-live="polite">
      {cursor ? <span data-testid="pcb-cursor">X {cursor.x.toFixed(2)} Y {cursor.y.toFixed(2)} mm</span> : <span>&nbsp;</span>}
      <span>Layer <b style={{ color: LAYER_COLOURS[layer] }}>{layer}</b></span>
      {net ? <span>Net <b>{net}</b></span> : null}
      {conflict ? <span className="pcb-conflict" role="alert">Too close to {conflict} (rule {doc.rules.clearance} mm)</span> : null}
    </div>
  </div>;
}

