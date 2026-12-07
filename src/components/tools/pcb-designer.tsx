"use client";

import { useRef, useState } from "react";
import { FAB_RULES, FOOTPRINTS, PCB_PROJECTS, bom, ipc2221Width, padAt, placedPads, ratsnest, runDrc, segSegDist, type DrcIssue, type FabMethod, type Layer, type Layout, type Part } from "@/lib/equipment/pcb";
import { fabricationFiles } from "@/lib/equipment/gerber";
import { TrainingPanel, downloadText } from "@/components/tools/training-panel";

type Tool = "move" | "route" | "via" | "delete";
type Pt = { x: number; y: number };
const GRID = 0.5;
const snap = (v: number) => Math.round(v / GRID) * GRID;
const LAYER_COLOUR: Record<Layer, string> = { "F.Cu": "#d9534f", "B.Cu": "#4f8fd9" };

type St = {
  projectId: string;
  layouts: Record<string, Layout>;
  method: FabMethod;
  issues: DrcIssue[] | null;
  done: ReadonlySet<string>;
  nextId: number;
};

const initial = (): St => ({ projectId: "led", layouts: Object.fromEntries(PCB_PROJECTS.map((p) => [p.id, structuredClone(p.layout)])), method: "fab", issues: null, done: new Set(), nextId: 1 });

export function PcbDesigner() {
  const [st, setSt] = useState<St>(initial);
  const [tool, setTool] = useState<Tool>("route");
  const [layer, setLayer] = useState<Layer>("B.Cu");
  const [width, setWidth] = useState(0.5);
  const [route, setRoute] = useState<Pt[] | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [drag, setDrag] = useState<{ ref: string; dx: number; dy: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const project = PCB_PROJECTS.find((p) => p.id === st.projectId)!;
  const layout = st.layouts[st.projectId];
  const pads = placedPads(layout);
  const rats = ratsnest(layout, project.nets);
  const rules = FAB_RULES[st.method];
  const mark = (...ids: string[]) => setSt((s) => (ids.every((i) => s.done.has(i)) ? s : { ...s, done: new Set([...s.done, ...ids]) }));
  const setLayout = (fn: (l: Layout) => Layout) => setSt((s) => ({ ...s, layouts: { ...s.layouts, [s.projectId]: fn(s.layouts[s.projectId]) }, issues: null }));
  const netOfPad = new Map(project.nets.flatMap((n) => n.pads.map((p) => [p, n] as const)));

  function toMm(e: React.PointerEvent): Pt {
    const el = svg.current!;
    const m = el.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  function finishRoute(points: Pt[]) {
    if (points.length >= 2) {
      setSt((s) => ({ ...s, nextId: s.nextId + 1, issues: null, layouts: { ...s.layouts, [s.projectId]: { ...s.layouts[s.projectId], tracks: [...s.layouts[s.projectId].tracks, { id: `t${s.nextId}`, layer, width, points }] } } }));
      mark("route");
    }
    setRoute(null);
  }

  function onDown(e: React.PointerEvent) {
    const p = toMm(e);
    const pad = padAt(layout, p.x, p.y, layer);
    if (tool === "move") {
      const part = [...layout.parts].reverse().find((q) => { const fp = FOOTPRINTS[q.footprint]; const swap = q.rot % 180 !== 0; return Math.abs(p.x - q.x) <= (swap ? fp.body.h : fp.body.w) / 2 && Math.abs(p.y - q.y) <= (swap ? fp.body.w : fp.body.h) / 2; });
      setSelected(part?.ref ?? null);
      if (part) { setDrag({ ref: part.ref, dx: p.x - part.x, dy: p.y - part.y }); svg.current?.setPointerCapture?.(e.pointerId); }
    } else if (tool === "route") {
      const at = pad ? { x: pad.x, y: pad.y } : { x: snap(p.x), y: snap(p.y) };
      if (!route) { if (pad) setRoute([at]); }
      else {
        const next = [...route, at];
        if (pad && route.length >= 1) finishRoute(next); else setRoute(next);
      }
    } else if (tool === "via") {
      if (route) {
        const at = { x: snap(p.x), y: snap(p.y) };
        const points = [...route, at];
        setSt((s) => ({ ...s, nextId: s.nextId + 2, issues: null, layouts: { ...s.layouts, [s.projectId]: { ...s.layouts[s.projectId], vias: [...s.layouts[s.projectId].vias, { id: `v${s.nextId}`, x: at.x, y: at.y, diameter: 0.8, drill: 0.4 }], tracks: [...s.layouts[s.projectId].tracks, { id: `t${s.nextId + 1}`, layer, width, points }] } } }));
        setLayer(layer === "F.Cu" ? "B.Cu" : "F.Cu");
        setRoute([at]);
        setTool("route");
      } else setLayout((l) => ({ ...l, vias: [...l.vias, { id: `v${Date.now().toString(36)}`, x: snap(p.x), y: snap(p.y), diameter: 0.8, drill: 0.4 }] }));
    } else {
      const hitTrack = layout.tracks.find((t) => t.points.some((a, i) => i > 0 && segSegDist(t.points[i - 1], a, p, p) <= t.width / 2 + 0.3));
      const hitVia = layout.vias.find((v) => Math.hypot(v.x - p.x, v.y - p.y) <= v.diameter / 2 + 0.3);
      if (hitTrack) setLayout((l) => ({ ...l, tracks: l.tracks.filter((t) => t !== hitTrack) }));
      else if (hitVia) setLayout((l) => ({ ...l, vias: l.vias.filter((v) => v !== hitVia) }));
    }
  }

  function onMove(e: React.PointerEvent) {
    const p = toMm(e);
    setCursor({ x: snap(p.x), y: snap(p.y) });
    if (drag) setLayout((l) => ({ ...l, parts: l.parts.map((q) => (q.ref === drag.ref ? { ...q, x: snap(p.x - drag.dx), y: snap(p.y - drag.dy) } : q)) }));
  }

  function onUp() {
    if (drag) mark("place");
    setDrag(null);
  }

  const rotate = () => selected && setLayout((l) => ({ ...l, parts: l.parts.map((q) => (q.ref === selected ? { ...q, rot: ((q.rot + 90) % 360) as Part["rot"] } : q)) }));
  const runCheck = () => setSt((s) => {
    const p = PCB_PROJECTS.find((x) => x.id === s.projectId)!;
    const issues = runDrc(p, s.layouts[s.projectId], s.method);
    const clean = issues.every((i) => i.severity !== "error");
    const ids = clean ? [`clean-${s.projectId}`, ...(s.method !== "fab" ? ["single"] : [])] : [];
    return { ...s, issues, done: ids.length ? new Set([...s.done, ...ids]) : s.done };
  });
  const files = fabricationFiles({ ...project, layout });
  const errors = st.issues?.filter((i) => i.severity === "error").length ?? 0;

  const steps = [
    { id: "place", title: "Read the schematic and place parts", task: "Use Move to drag parts into sensible positions (short connections, connector at the edge). Select a part and press Rotate if needed.", realLife: "Placement decides 80 % of routing quality: put connectors on edges and keep related parts together.", done: st.done.has("place") },
    { id: "route", title: "Route your first track", task: "Route tool: click a pad, click corners, then click the destination pad. Follow a thin ratsnest line.", realLife: "Ratsnest lines show what must be connected; you decide the path, layer and width.", done: st.done.has("route") },
    { id: "clean-led", title: "Get a clean DRC on the LED board", task: "Route every connection on the LED indicator, choose 'Order from a PCB fab', and run DRC with zero errors.", realLife: "Fabs reject or mis-make boards that break their rules. Always run DRC before exporting.", done: st.done.has("clean-led") },
    { id: "export", title: "Export manufacturing files", task: "Download the Gerber and drill files (or all at once).", realLife: "Gerbers (one per layer) plus the Excellon drill file are what you upload to a fab or load into CAM software.", done: st.done.has("export") },
    { id: "single", title: "Design for home prototyping", task: "Switch to CNC milling or toner etching (single-sided, B.Cu, no vias) and pass DRC.", realLife: "Home-made boards need wider tracks and gaps and only one copper layer; jumper wires replace vias.", done: st.done.has("single") },
    { id: "clean-motor", title: "Size tracks for current", task: "Motor driver: the motor nets carry 2 A. Route them wide enough for IPC-2221 (see the calculator) and pass DRC.", realLife: "Thin tracks overheat and can burn open. Power tracks are sized from current, copper weight and allowed temperature rise.", done: st.done.has("clean-motor") },
    { id: "clean-blinker", title: "Route a real IC circuit", task: "555 blinker: route all six nets (vias allowed with the fab method) and pass DRC.", realLife: "Plan the order: power and ground first, then signals. Use the second layer to cross tracks.", done: st.done.has("clean-blinker") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="card stack">
        <div className="calc-head"><h2>Project</h2><div className="project-area-chips" role="group" aria-label="Project">{PCB_PROJECTS.map((p) => <button key={p.id} type="button" className={st.projectId === p.id ? "chip active" : "chip"} aria-pressed={st.projectId === p.id} onClick={() => { setSt((s) => ({ ...s, projectId: p.id, issues: null })); setRoute(null); setSelected(null); }}>{p.name}</button>)}</div></div>
        <p>{project.summary}</p>
        <details open><summary><strong>Schematic (netlist)</strong></summary><ul className="small">{project.schematic.map((line) => <li key={line}>{line}</li>)}</ul>
          <div className="table-wrap"><table className="logic-table" style={{ minWidth: 0 }}><thead><tr><th>Net</th><th>Pads</th><th>Current</th><th>Min width (IPC-2221)</th></tr></thead><tbody>{project.nets.map((n) => <tr key={n.name}><td><code>{n.name}</code></td><td className="small">{n.pads.join(", ")}</td><td>{n.current} A</td><td>{Math.max(rules.minTrack, ipc2221Width(n.current)).toFixed(2)} mm</td></tr>)}</tbody></table></div>
        </details>
      </section>

      <section className="eq-instrument" aria-label="PCB layout editor">
        <div className="eq-controls">
          <div role="group" aria-label="Tool" className="eq-controls">{(["move", "route", "via", "delete"] as Tool[]).map((t) => <button key={t} type="button" className="eq-key" aria-pressed={tool === t} onClick={() => { setTool(t); if (t !== "route" && t !== "via") setRoute(null); }}>{t === "move" ? "Move" : t === "route" ? "Route" : t === "via" ? "Via" : "Delete"}</button>)}</div>
          <div role="group" aria-label="Copper layer" className="eq-controls">{(["F.Cu", "B.Cu"] as Layer[]).map((l) => <button key={l} type="button" className="eq-key" aria-pressed={layer === l} style={layer === l ? { background: LAYER_COLOUR[l], borderColor: LAYER_COLOUR[l] } : undefined} onClick={() => setLayer(l)}>{l === "F.Cu" ? "Top (F.Cu)" : "Bottom (B.Cu)"}</button>)}</div>
          <label className="field">Track width (mm)<select className="select" value={width} onChange={(e) => setWidth(Number(e.target.value))}>{[0.25, 0.3, 0.4, 0.5, 0.8, 1.0, 1.5, 2.0].map((w) => <option key={w} value={w}>{w}</option>)}</select></label>
          <button type="button" className="eq-key" disabled={!selected} onClick={rotate}>Rotate {selected ?? ""}</button>
          {route ? <><button type="button" className="eq-key on" onClick={() => finishRoute(route)}>Finish track</button><button type="button" className="eq-key" onClick={() => setRoute(null)}>Cancel</button></> : null}
        </div>
        <p className="small">{tool === "route" ? (route ? "Click to add corners; click a pad to finish. Use Via to change layer mid-track." : "Click a pad to start a track.") : tool === "via" ? (route ? "Click to drop a via here and continue on the other layer." : "Click to place a via (or start a track first).") : tool === "move" ? "Drag parts. Select one, then Rotate." : "Click a track or via to delete it."} {cursor ? `Cursor ${cursor.x.toFixed(1)}, ${cursor.y.toFixed(1)} mm.` : ""}</p>
        <svg ref={svg} viewBox={`-3 -3 ${layout.board.w + 6} ${layout.board.h + 6}`} className="eq-svg" style={{ background: "#0b2a14", cursor: tool === "move" ? "move" : "crosshair" }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
          role="application" aria-label={`PCB ${layout.board.w} by ${layout.board.h} mm. ${rats.length} connections left to route.`} onKeyDown={(e) => { if (e.key === "Escape") setRoute(null); if (e.key.toLowerCase() === "r") rotate(); }} tabIndex={0}>
          <rect x={0} y={0} width={layout.board.w} height={layout.board.h} fill="#11592b" stroke="#e8d27a" strokeWidth={0.15} />
          {layout.parts.map((p) => { const fp = FOOTPRINTS[p.footprint]; const swap = p.rot % 180 !== 0; const w = swap ? fp.body.h : fp.body.w, h = swap ? fp.body.w : fp.body.h;
            return <g key={p.ref}><rect x={p.x - w / 2} y={p.y - h / 2} width={w} height={h} fill="none" stroke={selected === p.ref ? "#ffd60a" : "#f2f2f2"} strokeWidth={0.15} strokeDasharray={selected === p.ref ? undefined : "0.6 0.3"} /><text x={p.x - w / 2} y={p.y - h / 2 - 0.4} fontSize={1.4} fill="#f2f2f2">{p.ref} {p.value}</text></g>; })}
          {layout.tracks.filter((t) => t.layer === "B.Cu").map((t) => <polyline key={t.id} points={t.points.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke={LAYER_COLOUR["B.Cu"]} strokeWidth={t.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />)}
          {pads.map((p) => { const fill = p.layers.length === 2 ? "#c9a227" : LAYER_COLOUR["F.Cu"]; return <g key={p.id}>
            {p.shape === "rect" ? <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} fill={fill} /> : <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx={Math.min(p.w, p.h) / 2} fill={fill} />}
            {p.drill ? <circle cx={p.x} cy={p.y} r={p.drill / 2} fill="#0b2a14" /> : null}
            <title>{`${p.id} · ${netOfPad.get(p.id)?.name ?? "no net"}`}</title></g>; })}
          {layout.tracks.filter((t) => t.layer === "F.Cu").map((t) => <polyline key={t.id} points={t.points.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke={LAYER_COLOUR["F.Cu"]} strokeWidth={t.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />)}
          {layout.vias.map((v) => <g key={v.id}><circle cx={v.x} cy={v.y} r={v.diameter / 2} fill="#c9a227" /><circle cx={v.x} cy={v.y} r={v.drill / 2} fill="#0b2a14" /></g>)}
          {rats.map((r, i) => <line key={i} x1={r.a.x} y1={r.a.y} x2={r.b.x} y2={r.b.y} stroke="#ffffff" strokeWidth={0.08} opacity={0.8} />)}
          {route && cursor ? <polyline points={[...route, cursor].map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke={LAYER_COLOUR[layer]} strokeWidth={width} strokeLinecap="round" opacity={0.6} /> : null}
          {st.issues?.map((i, k) => <circle key={k} cx={i.at.x} cy={i.at.y} r={1.2} fill="none" stroke={i.severity === "error" ? "#ff3b30" : "#ffb340"} strokeWidth={0.25} />)}
        </svg>
        <p className="small">Gold = through-hole pads and vias (both layers) · <span style={{ color: LAYER_COLOUR["F.Cu"] }}>red = top copper</span> · <span style={{ color: LAYER_COLOUR["B.Cu"] }}>blue = bottom copper</span> · white lines = connections still to route ({rats.length}).</p>
      </section>

      <section className="card stack" aria-labelledby="drc-title">
        <div className="calc-head"><h2 id="drc-title">Design-rule check</h2>
          <div className="inline"><label className="field" style={{ margin: 0 }}>Manufacturing method<select className="select" value={st.method} onChange={(e) => setSt((s) => ({ ...s, method: e.target.value as FabMethod, issues: null }))}>{(Object.keys(FAB_RULES) as FabMethod[]).map((m) => <option key={m} value={m}>{FAB_RULES[m].label}</option>)}</select></label>
            <button type="button" className="btn btn-primary" onClick={runCheck}>Run DRC</button></div></div>
        <p className="small muted">Rules: track ≥ {rules.minTrack} mm · gap ≥ {rules.minClearance} mm · drill ≥ {rules.minDrill} mm · annular ring ≥ {rules.minAnnular} mm · edge ≥ {rules.edgeClearance} mm · layers: {rules.layers.join(", ")} · vias: {rules.vias ? "yes" : "no"}</p>
        {st.issues ? (st.issues.length ? <ul className="eq-issues" aria-live="polite">{st.issues.map((i, k) => <li key={k} className={i.severity}><strong>{i.severity === "error" ? "Error" : "Warning"}:</strong> {i.message}</li>)}</ul> : <p className="eq-issues"><span className="badge badge-green">DRC passed: no errors or warnings</span></p>) : <p className="small">Run DRC to check the board against the chosen method&apos;s rules.</p>}
        {st.issues && !errors ? <p className="small"><span className="badge badge-green">Ready to manufacture</span> {st.issues.length ? "(review the warnings)" : ""}</p> : null}
      </section>

      <section className="card stack" aria-labelledby="fab-title">
        <h2 id="fab-title">Manufacture: {rules.label}</h2>
        <p className="small muted">Cost: {rules.cost}. Time: {rules.time}.</p>
        <ol className="small">{rules.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <div className="eq-files">
          {files.map((f) => <button key={f.name} type="button" className="btn" onClick={() => { downloadText(f.name, f.content); mark("export"); }}>⬇ {f.name} <span className="small muted">({f.what})</span></button>)}
          <button type="button" className="btn" onClick={() => downloadText(`${project.id}-bom.csv`, bom(layout), "text/csv")}>⬇ {project.id}-bom.csv <span className="small muted">(bill of materials)</span></button>
          <button type="button" className="btn btn-primary" onClick={() => { files.forEach((f, i) => setTimeout(() => downloadText(f.name, f.content), i * 250)); mark("export"); }}>Download all fabrication files</button>
        </div>
        {errors ? <p className="eq-note small">DRC has {errors} error{errors === 1 ? "" : "s"}: a fab would build exactly what you exported, mistakes included.</p> : null}
        <details><summary className="small">Preview the bottom-copper Gerber</summary><pre className="eq-code">{files.find((f) => f.name.endsWith("B_Cu.gbr"))!.content}</pre></details>
      </section>
    </div>
    <TrainingPanel title="Design a printed circuit board" intro="Go from schematic to manufacturing files, the same workflow as professional PCB tools, and learn the rules that make a board buildable." steps={steps}
      safety={["Etching chemicals (ferric chloride, persulfate) stain and burn: gloves, goggles, ventilation, and never pour waste down the drain.", "FR4 dust from milling or drilling is harmful: use extraction or wet methods and a mask.", "Mains-voltage boards need creepage and clearance distances far larger than these rules. Get expert review."]} />
  </div>;
}
