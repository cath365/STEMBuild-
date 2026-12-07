"use client";

// Fit parts face to face, as in AutoCAD's 3D align or a CAD mate: click a face on the part to move,
// then a face on the part it goes against. The first part turns and slides so the faces sit flush (or
// level), with an optional gap, centred if wanted, and glued there if wanted. Plus grid and angle snap
// for dragging.

import { useEffect, useState } from "react";
import { moveBody as moveWithChildren } from "@/lib/workshop/kinematics";
import { mateTransform, type FacePick, type MateMode } from "@/lib/workshop/mate";
import { wid, type Joint, type WorkshopProject } from "@/lib/workshop/project";
import type { WorkshopViewport } from "./viewport";

type Props = { project: WorkshopProject; getView: () => WorkshopViewport | null; onProject: (next: WorkshopProject, msg: string) => void };

export function FitFaces({ project, getView, onProject }: Props) {
  const [active, setActive] = useState(false);
  const [first, setFirst] = useState<FacePick | null>(null);
  const [mode, setMode] = useState<MateMode>("flush");
  const [gap, setGap] = useState(0);
  const [centre, setCentre] = useState(true);
  const [glue, setGlue] = useState(true);
  const [snap, setSnap] = useState({ mm: 1, deg: 15 });
  const name = (id: string) => project.bodies.find((b) => b.id === id)?.name ?? "part";

  useEffect(() => { getView()?.setSnap(snap.mm, snap.deg); }, [getView, snap]);
  useEffect(() => {
    const view = getView();
    if (!view) return;
    if (!active) { if (view.faceOwner === "fit") { view.faceMode = false; view.faceOwner = null; view.clearFaceMarks(); } return; }
    view.faceMode = true; view.faceOwner = "fit";
    view.onFace = (f) => {
      if (!first) { setFirst(f); return; }
      if (f.bodyId === first.bodyId) { view.clearFaceMarks(); setFirst(null); onProject(project, "Pick the second face on a different part. Start again: click a face on the part to move."); return; }
      const moving = project.bodies.find((b) => b.id === first.bodyId), target = project.bodies.find((b) => b.id === f.bodyId);
      if (!moving || !target) return;
      const t = mateTransform({ t: moving.t, face: first }, { t: target.t, face: f }, { mode, gap, centre });
      let next: WorkshopProject = { ...project, bodies: moveWithChildren(project, moving.id, t) };
      const already = project.joints.some((j) => j.child === moving.id);
      if (glue && !already) {
        const j: Joint = { id: wid("j"), type: "fixed", name: `${moving.name} fitted to ${target.name}`, parent: target.id, child: moving.id, origin: [0, 0, 0], axis: "z", min: 0, max: 0, value: 0 };
        next = { ...next, joints: [...next.joints, j] };
      }
      onProject(next, `${moving.name} fitted ${mode === "flush" ? "flush against" : "level with"} ${target.name}${gap ? ` with a ${gap} mm gap` : ""}${centre ? ", centred" : ""}${glue && !already ? ", and glued there" : already ? " (it was already joined, so it stays on its joint)" : ""}.`);
      setFirst(null); setActive(false);
    };
  }, [getView, active, first, mode, gap, centre, glue, project, onProject]);

  return <details className="ws-fit" open data-testid="fit-faces">
    <summary>Fit faces together</summary>
    <p className="pcb-muted small">Like AutoCAD&apos;s align: click a face on the part to move, then the face it goes against.</p>
    <div className="ws-row">
      <label className="pcb-field"><span>How</span><select value={mode} onChange={(e) => setMode(e.target.value as MateMode)} data-testid="fit-mode">
        <option value="flush">Flush: face to face</option><option value="align">Level: facing the same way</option></select></label>
      <label className="pcb-field"><span>Gap (mm)</span><input type="number" step={0.5} value={gap} onChange={(e) => setGap(Number(e.target.value) || 0)} data-testid="fit-gap" /></label>
    </div>
    <label className="pcb-check"><input type="checkbox" checked={centre} onChange={(e) => setCentre(e.target.checked)} data-testid="fit-centre" /> Centre it on that face (else it only slides straight onto it)</label>
    <label className="pcb-check"><input type="checkbox" checked={glue} onChange={(e) => setGlue(e.target.checked)} data-testid="fit-glue" /> Glue it there (it then moves with that part)</label>
    {active
      ? <p className="ws-fit-step" role="status" data-testid="fit-step">{first ? <>2. Now click the face of the part it goes against. (Moving: <b>{name(first.bodyId)}</b>)</> : "1. Click a face on the part to move."} <button type="button" onClick={() => { setActive(false); setFirst(null); }}>Cancel</button></p>
      : <button type="button" className="btn" onClick={() => { setFirst(null); setActive(true); }} data-testid="fit-start" disabled={project.bodies.length < 2}>Pick two faces</button>}
    <div className="ws-row">
      <label className="pcb-field"><span>Drag snap</span><select value={snap.mm} onChange={(e) => setSnap((s) => ({ ...s, mm: Number(e.target.value) }))} data-testid="snap-mm">
        {[0, 0.5, 1, 5, 10].map((m) => <option key={m} value={m}>{m ? `${m} mm` : "free"}</option>)}</select></label>
      <label className="pcb-field"><span>Turn snap</span><select value={snap.deg} onChange={(e) => setSnap((s) => ({ ...s, deg: Number(e.target.value) }))} data-testid="snap-deg">
        {[0, 5, 15, 45, 90].map((d) => <option key={d} value={d}>{d ? `${d}°` : "free"}</option>)}</select></label>
    </div>
  </details>;
}
