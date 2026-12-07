"use client";

// Schematic editor: symbols from the library (pins exactly as the datasheet numbers them), wires,
// net labels, power ports and no-connect flags. Grid unit = 2.54 mm; everything snaps to 0.5 unit.

import { useMemo, useRef, useState } from "react";
import { LIB_BY_ID, type LibPart } from "@/lib/pcb/library";
import { dist, segPointDist, uid, type PcbDoc, type Pt } from "@/lib/pcb/model";
import { schPins, type ErcIssue, type Netlist } from "@/lib/pcb/schematic";
import { snapPt, usePanZoom, type Apply, type Sel, type SchTool } from "./view";

type Props = {
  doc: PcbDoc; apply: Apply; netlist: Netlist; erc: ErcIssue[] | null;
  sel: Sel; setSel: (s: Sel) => void; tool: SchTool; setTool: (t: SchTool) => void;
  net: string | null; setNet: (n: string | null) => void; labelName: string; powerName: string; focus: Pt | null;
  onStatus: (s: string) => void;
};

const SW = 0.12;
function Body({ lib }: { lib: LibPart }) {
  const k = lib.symbol.kind;
  const line = (x1: number, y1: number, x2: number, y2: number, key?: string) => <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} />;
  switch (k) {
    case "resistor": return <g>{line(-2, 0, -1, 0)}{line(1, 0, 2, 0)}<rect x={-1} y={-0.4} width={2} height={0.8} fill="#fffef6" /></g>;
    case "capacitor": return <g>{line(-2, 0, -0.15, 0)}{line(0.15, 0, 2, 0)}{line(-0.15, -0.8, -0.15, 0.8)}{line(0.15, -0.8, 0.15, 0.8)}</g>;
    case "cap-pol": return <g>{line(-2, 0, -0.15, 0)}{line(0.25, 0, 2, 0)}{line(-0.15, -0.8, -0.15, 0.8)}<path d="M0.45,-0.8 Q0.15,0 0.45,0.8" fill="none" /><text x={-0.7} y={-0.55} fontSize={0.6} stroke="none" fill="currentColor">+</text></g>;
    case "led": case "diode": return <g>{line(-2, 0, -0.5, 0)}{line(0.5, 0, 2, 0)}<polygon points="0.5,-0.6 0.5,0.6 -0.5,0" fill="#fffef6" />{line(-0.5, -0.6, -0.5, 0.6)}
      {k === "led" ? <g>{line(0.1, -0.8, 0.6, -1.3)}{line(0.5, -0.7, 1.0, -1.2)}<polygon points="0.6,-1.3 0.35,-1.2 0.5,-1.05" fill="currentColor" /><polygon points="1.0,-1.2 0.75,-1.1 0.9,-0.95" fill="currentColor" /></g> : null}</g>;
    case "npn": case "nmos": return <g><circle cx={0.3} cy={0} r={1.3} fill="#fffef6" />{line(-2, 0, -0.3, 0)}{line(-0.3, -0.8, -0.3, 0.8)}
      {k === "npn" ? <g>{line(-0.3, -0.35, 1, -1.1)}{line(1, -1.1, 1, -2)}{line(-0.3, 0.35, 1, 1.1)}{line(1, 1.1, 1, 2)}<polygon points="1,1.1 0.55,1.05 0.75,0.75" fill="currentColor" /></g>
        : <g>{line(-0.05, -0.8, -0.05, 0.8)}{line(-0.05, -0.6, 1, -0.6)}{line(1, -0.6, 1, -2)}{line(-0.05, 0.6, 1, 0.6)}{line(1, 0.6, 1, 2)}{line(-0.05, 0, 0.6, 0)}<polygon points="-0.05,0 0.3,-0.2 0.3,0.2" fill="currentColor" /></g>}</g>;
    case "crystal": return <g>{line(-2, 0, -0.6, 0)}{line(0.6, 0, 2, 0)}{line(-0.6, -0.7, -0.6, 0.7)}{line(0.6, -0.7, 0.6, 0.7)}<rect x={-0.35} y={-0.9} width={0.7} height={1.8} fill="#fffef6" /></g>;
    case "switch": return <g>{line(-2, 0, -0.8, 0)}{line(0.8, 0, 2, 0)}<circle cx={-0.7} cy={0} r={0.12} /><circle cx={0.7} cy={0} r={0.12} />{line(-0.7, -0.5, 0.7, -0.5)}{line(0, -0.5, 0, -1)}</g>;
    case "connector": return <g><rect x={-1} y={-lib.symbol.h / 2} width={2} height={lib.symbol.h} fill="#fffef6" />{lib.symbol.pins.map((p) => <g key={p.num}>{line(-2, p.y, -1, p.y)}<rect x={-0.85} y={p.y - 0.15} width={0.3} height={0.3} fill="currentColor" /></g>)}</g>;
    case "ic": {
      const { w, h } = lib.symbol;
      return <g><rect x={-w / 2} y={-h / 2} width={w} height={h} fill="#fffef6" />
        {lib.symbol.pins.map((p) => <g key={p.num}>{line(p.x, p.y, p.side === "L" ? -w / 2 : w / 2, p.y)}
          <text x={p.side === "L" ? -w / 2 + 0.25 : w / 2 - 0.25} y={p.y} fontSize={0.5} textAnchor={p.side === "L" ? "start" : "end"} dominantBaseline="middle" stroke="none" fill="currentColor">{p.name}</text></g>)}</g>;
    }
  }
}

function PowerGlyph({ name }: { name: string }) {
  const gnd = /gnd|vss|0v/i.test(name);
  return gnd ? <g><line x1={0} y1={0} x2={0} y2={0.6} /><line x1={-0.6} y1={0.6} x2={0.6} y2={0.6} /><line x1={-0.4} y1={0.8} x2={0.4} y2={0.8} /><line x1={-0.2} y1={1.0} x2={0.2} y2={1.0} /><text y={1.6} fontSize={0.55} textAnchor="middle" stroke="none" fill="currentColor">{name}</text></g>
    : <g><line x1={0} y1={0} x2={0} y2={-0.6} /><line x1={-0.5} y1={-0.6} x2={0.5} y2={-0.6} /><text y={-0.9} fontSize={0.55} textAnchor="middle" stroke="none" fill="currentColor">{name}</text></g>;
}

export function SchCanvas(p: Props) {
  const { doc, apply, sel, setSel, tool, net, netlist } = p;
  const pins = useMemo(() => schPins(doc), [doc]);
  const extent = useMemo(() => {
    const pts = [...pins.map((q) => q.at), ...doc.labels, ...doc.wires.flatMap((w) => [w.a, w.b])];
    if (!pts.length) return { minX: -15, minY: -10, maxX: 15, maxY: 10 };
    return { minX: Math.min(...pts.map((q) => q.x)) - 4, minY: Math.min(...pts.map((q) => q.y)) - 4, maxX: Math.max(...pts.map((q) => q.x)) + 4, maxY: Math.max(...pts.map((q) => q.y)) + 4 };
  }, [pins, doc.labels, doc.wires]);
  const { ref: hostRef, ...pz } = usePanZoom(extent, 4, 120);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [wirePts, setWirePts] = useState<Pt[] | null>(null);
  const [hFirst, setHFirst] = useState(true);
  const drag = useRef<null | { kind: "pan"; x: number; y: number; cx: number; cy: number } | { kind: "move"; sel: { kind: "part" | "label"; id: string }; from: Pt; orig: Pt; started: boolean }>(null);

  const pinAt = (q: Pt) => pins.find((x) => dist(x.at, q) < 0.26);
  const onWire = (q: Pt) => doc.wires.find((w) => segPointDist(q, w.a, w.b) < 0.2);
  const corner = (a: Pt, b: Pt): Pt[] => (Math.abs(a.x - b.x) < 1e-9 || Math.abs(a.y - b.y) < 1e-9 ? [b] : hFirst ? [{ x: b.x, y: a.y }, b] : [{ x: a.x, y: b.y }, b]);
  function finishWire(pts: Pt[]) {
    const clean = pts.filter((q, i) => i === 0 || dist(q, pts[i - 1]) > 1e-9);
    if (clean.length >= 2) apply((d) => ({ ...d, wires: [...d.wires, ...clean.slice(1).map((b, i) => ({ id: uid("w"), a: clean[i], b }))] }));
    setWirePts(null);
  }
  function hit(q: Pt): Sel {
    for (const l of doc.labels) {
      const onFlag = !l.power && !l.nc && q.x >= l.x - 0.2 && q.x <= l.x + l.name.length * 0.36 + 0.6 && Math.abs(q.y - l.y) <= 0.45;
      if (onFlag || dist(l, q) < 0.6) return { kind: "label", id: l.id };
    }
    for (const part of [...doc.parts].reverse()) {
      const lib = LIB_BY_ID[part.libId];
      if (!lib) continue;
      const rot = ((part.sch.rot % 180) + 180) % 180 === 90;
      const hw = (rot ? lib.symbol.h : lib.symbol.w) / 2 + 0.3, hh = (rot ? lib.symbol.w : lib.symbol.h) / 2 + 0.3;
      if (Math.abs(q.x - part.sch.x) <= hw && Math.abs(q.y - part.sch.y) <= hh) return { kind: "part", id: part.id };
    }
    const w = onWire(q);
    if (w) return { kind: "wire", id: w.id };
    return null;
  }

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const raw = pz.toWorld(e.clientX, e.clientY), at = snapPt(raw, 0.5);
    if (e.button === 1 || e.button === 2) { drag.current = { kind: "pan", x: e.clientX, y: e.clientY, cx: pz.view.cx, cy: pz.view.cy }; return; }
    if (tool === "wire") {
      if (!wirePts) { setWirePts([at]); p.onStatus("Wire: click to add corners; click a pin or another wire to finish, double-click to stop. /: change corner. Esc: cancel."); return; }
      const next = [...wirePts, ...corner(wirePts[wirePts.length - 1], at)];
      if ((pinAt(at) || onWire(at) || doc.labels.some((l) => dist(l, at) < 0.26)) && dist(at, wirePts[0]) > 1e-9) finishWire(next);
      else setWirePts(next);
      return;
    }
    if (tool === "label" || tool === "power") {
      const name = (tool === "label" ? p.labelName : p.powerName).trim();
      if (!name) { p.onStatus("Type a net name first."); return; }
      apply((d) => ({ ...d, labels: [...d.labels, { id: uid("l"), x: at.x, y: at.y, name, ...(tool === "power" ? { power: true } : {}) }] }));
      return;
    }
    if (tool === "nc") {
      const pin = pinAt(at);
      if (!pin) { p.onStatus("Click exactly on a pin end to mark it as not connected."); return; }
      apply((d) => ({ ...d, labels: [...d.labels, { id: uid("l"), x: pin.at.x, y: pin.at.y, name: "NC", nc: true }] }));
      return;
    }
    const h = hit(raw);
    setSel(h);
    if (h?.kind === "wire") p.setNet(netlist.wireNet.get(h.id) ?? null);
    else if (h?.kind === "label") p.setNet(doc.labels.find((l) => l.id === h.id)?.nc ? null : doc.labels.find((l) => l.id === h.id)?.name ?? null);
    else if (h?.kind === "part") p.setNet(null);
    else p.setNet(null);
    if (h?.kind === "part" || h?.kind === "label") {
      const orig = h.kind === "part" ? doc.parts.find((x) => x.id === h.id)!.sch : doc.labels.find((x) => x.id === h.id)!;
      drag.current = { kind: "move", sel: h, from: raw, orig: { x: orig.x, y: orig.y }, started: false };
      return;
    }
    if (!h) drag.current = { kind: "pan", x: e.clientX, y: e.clientY, cx: pz.view.cx, cy: pz.view.cy };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const raw = pz.toWorld(e.clientX, e.clientY);
    setCursor(snapPt(raw, 0.5));
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") { pz.setView({ ...pz.view, cx: d.cx - (e.clientX - d.x) / pz.view.s, cy: d.cy - (e.clientY - d.y) / pz.view.s }); return; }
    const at = snapPt({ x: d.orig.x + raw.x - d.from.x, y: d.orig.y + raw.y - d.from.y }, 0.5);
    if (!d.started) { if (dist(raw, d.from) * pz.view.s < 3) return; d.started = true; apply((x) => ({ ...x })); }
    const s = d.sel;
    apply((x) => {
      if (s.kind === "label") return { ...x, labels: x.labels.map((l) => (l.id === s.id ? { ...l, x: at.x, y: at.y } : l)) };
      // Moving a symbol drags the wire ends that sit on its pins.
      const part = x.parts.find((q) => q.id === s.id)!;
      const dx = at.x - part.sch.x, dy = at.y - part.sch.y;
      const ends = new Set(pins.filter((q) => q.partId === s.id).map((q) => `${q.at.x},${q.at.y}`));
      const moved = (q: Pt) => (ends.has(`${q.x},${q.y}`) ? { x: q.x + dx, y: q.y + dy } : q);
      return { ...x, parts: x.parts.map((q) => (q.id === s.id ? { ...q, sch: { ...q.sch, x: at.x, y: at.y } } : q)), wires: x.wires.map((w) => ({ ...w, a: moved(w.a), b: moved(w.b) })), labels: x.labels.map((l) => (l.nc && ends.has(`${l.x},${l.y}`) ? { ...l, ...moved(l) } : l)) };
    }, { merge: true });
  };
  const onPointerUp = () => { drag.current = null; };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { if (wirePts) setWirePts(null); else { setSel(null); p.setNet(null); } e.stopPropagation(); return; }
    if (wirePts && e.key === "/") { setHFirst(!hFirst); e.preventDefault(); e.stopPropagation(); return; }
    if (wirePts && e.key === "Enter") { finishWire(cursor ? [...wirePts, ...corner(wirePts[wirePts.length - 1], cursor)] : wirePts); e.stopPropagation(); }
  };

  // Junction dots where three or more wire ends / pins meet.
  const junctions = useMemo(() => {
    const count = new Map<string, number>();
    const bump = (q: Pt) => { const k = `${q.x},${q.y}`; count.set(k, (count.get(k) ?? 0) + 1); };
    for (const w of doc.wires) { bump(w.a); bump(w.b); }
    for (const w of doc.wires) for (const o of doc.wires) for (const q of [o.a, o.b]) if (o !== w && segPointDist(q, w.a, w.b) < 1e-6 && dist(q, w.a) > 1e-6 && dist(q, w.b) > 1e-6) bump(q);
    return [...count].filter(([, n]) => n >= 3).map(([k]) => { const [x, y] = k.split(",").map(Number); return { x, y }; });
  }, [doc.wires]);

  const s = pz.view.s;
  const selPartId = sel?.kind === "part" ? sel.id : null;
  const preview = wirePts && cursor ? [...wirePts, ...corner(wirePts[wirePts.length - 1], cursor)] : null;
  const pinNet = (ref: string, num: string) => netlist.pinNet.get(`${ref}:${num}`);
  const wireHi = (id: string) => (net ? netlist.wireNet.get(id) === net : false);

  return <div ref={hostRef} className="sch-canvas" data-testid="sch-canvas" data-scale={s.toFixed(4)} data-cx={pz.view.cx.toFixed(4)} data-cy={pz.view.cy.toFixed(4)}>
    <svg role="application" aria-label={`Schematic editor, tool ${tool}`} tabIndex={0} width={pz.size.w} height={pz.size.h}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onPointerLeave={() => setCursor(null)}
      onDoubleClick={() => { if (wirePts) finishWire(wirePts); }}
      onWheel={(e) => pz.zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, pz.toWorld(e.clientX, e.clientY))}
      onContextMenu={(e) => e.preventDefault()} onKeyDown={onKeyDown} style={{ cursor: tool === "select" ? "default" : "crosshair" }}>
      <defs><pattern id="sch-grid" width={1} height={1} patternUnits="userSpaceOnUse"><circle cx={0} cy={0} r={0.9 / s} fill="#c5ccd6" /></pattern></defs>
      <rect width="100%" height="100%" fill="#fbfaf4" />
      <g transform={pz.transform} strokeWidth={SW} stroke="currentColor" fill="none" color="#7a1d1d" strokeLinecap="round">
        {s > 8 ? <rect x={pz.view.cx - pz.size.w / s} y={pz.view.cy - pz.size.h / s} width={(2 * pz.size.w) / s} height={(2 * pz.size.h) / s} fill="url(#sch-grid)" stroke="none" /> : null}
        {doc.wires.map((w) => <line key={w.id} data-wire={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke={sel?.kind === "wire" && sel.id === w.id ? "#d97706" : wireHi(w.id) ? "#0ea5e9" : "#1f7a3a"} strokeWidth={wireHi(w.id) ? SW * 2 : SW} />)}
        {junctions.map((j, i) => <circle key={i} cx={j.x} cy={j.y} r={0.18} fill="#1f7a3a" stroke="none" />)}
        {doc.parts.map((part) => {
          const lib = LIB_BY_ID[part.libId];
          if (!lib) return null;
          const selected = part.id === selPartId;
          const hiPart = net ? lib.symbol.pins.some((q) => pinNet(part.ref, q.num) === net) : false;
          const upright = ((part.sch.rot % 360) + 360) % 360;
          return <g key={part.id} data-sym={part.ref} transform={`translate(${part.sch.x} ${part.sch.y}) rotate(${part.sch.rot})`} color={selected ? "#d97706" : hiPart ? "#0369a1" : "#7a1d1d"}>
            <Body lib={lib} />
            {lib.symbol.pins.map((q) => <g key={q.num}>
              <circle cx={q.x} cy={q.y} r={0.1} fill={pinNet(part.ref, q.num) === net && net ? "#0ea5e9" : "currentColor"} stroke="none" />
              <text x={q.x + (q.side === "L" ? 0.5 : q.side === "R" ? -0.5 : 0.25)} y={q.y + (q.side === "T" ? 0.6 : q.side === "B" ? -0.3 : -0.15)} fontSize={0.42} stroke="none" fill="#6b7280" textAnchor="middle" transform={`rotate(${-upright} ${q.x} ${q.y})`}>{q.num}</text>
            </g>)}
            <g transform={`rotate(${-upright})`}>
              <text x={0} y={-(lib.symbol.kind === "ic" ? lib.symbol.h / 2 + 0.4 : lib.symbol.kind === "connector" ? lib.symbol.h / 2 + 0.4 : 1.6)} fontSize={0.62} textAnchor="middle" stroke="none" fill={selected ? "#d97706" : "#0f4c81"} fontWeight={700}>{part.ref}</text>
              <text x={0} y={(lib.symbol.kind === "ic" || lib.symbol.kind === "connector" ? lib.symbol.h / 2 + 0.9 : 1.9)} fontSize={0.55} textAnchor="middle" stroke="none" fill="#374151">{part.value}</text>
            </g>
          </g>;
        })}
        {doc.labels.map((l) => {
          const selected = sel?.kind === "label" && sel.id === l.id;
          const colour = selected ? "#d97706" : net && l.name === net && !l.nc ? "#0369a1" : "#4b5563";
          if (l.nc) return <g key={l.id} data-nc={l.id} transform={`translate(${l.x} ${l.y})`} color={selected ? "#d97706" : "#2563eb"}><line x1={-0.3} y1={-0.3} x2={0.3} y2={0.3} /><line x1={-0.3} y1={0.3} x2={0.3} y2={-0.3} /></g>;
          if (l.power) return <g key={l.id} data-label={l.name} transform={`translate(${l.x} ${l.y})`} color={colour}><PowerGlyph name={l.name} /></g>;
          const w = l.name.length * 0.36 + 0.5;
          return <g key={l.id} data-label={l.name} transform={`translate(${l.x} ${l.y})`} color={colour}>
            <path d={`M0,0 L0.3,-0.35 L${w},-0.35 L${w},0.35 L0.3,0.35 Z`} fill="#fffef6" />
            <text x={0.4} y={0.02} fontSize={0.55} dominantBaseline="middle" stroke="none" fill="currentColor">{l.name}</text>
          </g>;
        })}
        {p.erc ? p.erc.map((x, i) => <circle key={i} data-erc={x.code} cx={x.at.x} cy={x.at.y} r={0.45} stroke={x.severity === "error" ? "#dc2626" : "#d97706"} strokeWidth={SW * 1.2} fill="none" />) : null}
        {p.focus ? <circle cx={p.focus.x} cy={p.focus.y} r={1.2} stroke="#d97706" strokeWidth={SW * 2} /> : null}
        {preview ? <polyline points={preview.map((q) => `${q.x},${q.y}`).join(" ")} stroke="#16a34a" strokeDasharray="0.3 0.2" /> : null}
        {cursor && tool !== "select" ? <g stroke="#9ca3af" strokeWidth={SW / 2}><line x1={cursor.x - 0.5} y1={cursor.y} x2={cursor.x + 0.5} y2={cursor.y} /><line x1={cursor.x} y1={cursor.y - 0.5} x2={cursor.x} y2={cursor.y + 0.5} /></g> : null}
      </g>
    </svg>
    {!doc.parts.length ? <div className="sch-empty">Blank schematic. Pick a part in the <b>Library</b> panel to place it here, then draw wires between pin ends (W).</div> : null}
  </div>;
}
