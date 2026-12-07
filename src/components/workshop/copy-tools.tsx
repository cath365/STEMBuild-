"use client";

// Copies of the selected part, as in AutoCAD's ARRAY and MIRROR: a row at a fixed step, a ring round
// a centre, or a mirror copy on the other side of a line.

import { useState } from "react";
import { arrayLinear, arrayPolar, mirrorCopy } from "@/lib/workshop/copies";
import type { Vec } from "@/lib/workshop/fit";
import { PROJECT_LIMITS, type Body, type WorkshopProject } from "@/lib/workshop/project";

type Props = { project: WorkshopProject; body: Body; size: Vec | null; onProject: (next: WorkshopProject, msg: string) => void };

export function CopyTools({ project, body, size, onProject }: Props) {
  const [count, setCount] = useState(3);
  const [step, setStep] = useState<Vec>([size ? Math.ceil(size[0]) + 2 : 30, 0, 0]);
  const [ring, setRing] = useState({ total: 6, cx: 0, cy: 0, angle: 360 });
  const [mirror, setMirror] = useState<{ axis: "x" | "y"; at: number }>({ axis: "x", at: 0 });
  const room = PROJECT_LIMITS.bodies - project.bodies.length;
  const done = (next: WorkshopProject | null, msg: string) => onProject(next ?? project, next ? msg : `Not enough room: a project holds up to ${PROJECT_LIMITS.bodies} placed parts (${room} left).`);
  const num = (v: string) => Number(v) || 0;

  return <details className="ws-copies" data-testid="copy-tools">
    <summary>Copy this part (array, mirror)</summary>
    <div className="ws-row">
      <label className="pcb-field"><span>Copies in a row</span><input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, num(e.target.value))))} data-testid="array-count" /></label>
      {(["X", "Y", "Z"] as const).map((a, i) => <label key={a} className="pcb-field"><span>Step {a} (mm)</span><input type="number" step={1} value={step[i]} onChange={(e) => setStep((s) => s.map((v, j) => (j === i ? num(e.target.value) : v)) as Vec)} data-testid={`array-step-${a.toLowerCase()}`} /></label>)}
      <button type="button" className="btn" onClick={() => done(arrayLinear(project, body.id, count, step), `${count} copies of ${body.name} in a row, ${Math.hypot(...step).toFixed(1)} mm apart.`)} data-testid="array-row">Make the row</button>
    </div>
    <div className="ws-row">
      <label className="pcb-field"><span>Parts in the ring</span><input type="number" min={2} max={36} value={ring.total} onChange={(e) => setRing((r) => ({ ...r, total: Math.max(2, Math.min(36, num(e.target.value))) }))} data-testid="ring-total" /></label>
      <label className="pcb-field"><span>Centre X</span><input type="number" value={ring.cx} onChange={(e) => setRing((r) => ({ ...r, cx: num(e.target.value) }))} /></label>
      <label className="pcb-field"><span>Centre Y</span><input type="number" value={ring.cy} onChange={(e) => setRing((r) => ({ ...r, cy: num(e.target.value) }))} /></label>
      <label className="pcb-field"><span>Over (°)</span><input type="number" min={1} max={360} value={ring.angle} onChange={(e) => setRing((r) => ({ ...r, angle: Math.max(1, Math.min(360, num(e.target.value))) }))} /></label>
      <button type="button" className="btn" onClick={() => done(arrayPolar(project, body.id, ring.total, [ring.cx, ring.cy], ring.angle), `${ring.total} × ${body.name} round (${ring.cx}, ${ring.cy}).`)} data-testid="array-ring">Make the ring</button>
    </div>
    <div className="ws-row">
      <label className="pcb-field"><span>Mirror across</span><select value={mirror.axis} onChange={(e) => setMirror((m) => ({ ...m, axis: e.target.value as "x" | "y" }))} data-testid="mirror-axis"><option value="x">X = …</option><option value="y">Y = …</option></select></label>
      <label className="pcb-field"><span>at (mm)</span><input type="number" value={mirror.at} onChange={(e) => setMirror((m) => ({ ...m, at: num(e.target.value) }))} data-testid="mirror-at" /></label>
      <button type="button" className="btn" disabled={!size} onClick={() => done(size ? mirrorCopy(project, body.id, mirror.axis, mirror.at, size) : null, `Mirror copy of ${body.name} across ${mirror.axis.toUpperCase()} = ${mirror.at} mm.`)} data-testid="mirror">Mirror copy</button>
    </div>
    <p className="pcb-muted small">Copies use the same part: change its design once and every copy changes. They are not joined: fit or glue them where they go.</p>
  </details>;
}
