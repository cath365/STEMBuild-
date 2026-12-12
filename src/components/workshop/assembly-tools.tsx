"use client";

// Mechanical assembly tools for the selected body: snap one of its mounting points onto another
// part's, fasten aligned holes (screw = fixed joint, pin = hinge, rail = slide), drive and check its
// joint through the whole range, and measure the gap to another part. Everything is measured on the
// parts' real geometry in their real poses; nothing is shown as fitted unless it is.

import { useState } from "react";
import type { EvalResult } from "@/lib/workshop/cad";
import { STOCK_BY_ID } from "@/lib/workshop/catalog";
import type { Transform } from "@/lib/workshop/fit";
import { measureClearance, sweepJointMotion, type SolidSpec } from "@/lib/workshop/kernel-client";
import { apply, axisAngle, axisVec, mul, poseOf, rotateVec, snapTo, toTransform, type Pose } from "@/lib/workshop/kinematics";
import { alignedMounts, mountsOf, type BodyMount } from "@/lib/workshop/mounts";
import { wid, type Body, type Joint, type JointType, type WorkshopProject } from "@/lib/workshop/project";

type Meshes = Record<string, { result?: EvalResult } | undefined>;
type Props = {
  project: WorkshopProject; body: Body; meshes: Meshes; poses: Map<string, Pose>;
  onMove: (t: Transform) => void;
  onProject: (next: WorkshopProject, note: string) => void;
};

/** What the geometry checks need for each body: its CAD mesh, or a stock part's outline box. */
export function solidSpecs(project: WorkshopProject, meshes: Meshes): SolidSpec[] {
  return project.bodies.flatMap((b): SolidSpec[] => {
    if (b.kind === "stock") return [{ id: b.id, name: b.name, size: STOCK_BY_ID[b.stockId].size }];
    const mesh = meshes[b.partId]?.result?.mesh;
    return mesh ? [{ id: b.id, name: b.name, mesh }] : [];
  });
}

export function AssemblyTools({ project, body, meshes, poses, onMove, onProject }: Props) {
  const [target, setTarget] = useState("");
  const [mine, setMine] = useState("");
  const [snapNote, setSnapNote] = useState("");
  const [gapWith, setGapWith] = useState("");
  const [gap, setGap] = useState<string>("");
  const [motion, setMotion] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [glueTo, setGlueTo] = useState("");
  const others = project.bodies.filter((b) => b.id !== body.id);
  const myMounts = mountsOf(body, meshes);
  const pose = poses.get(body.id)!;
  const joint = project.joints.find((j) => j.child === body.id) ?? null;
  const parentName = (id: string) => project.bodies.find((b) => b.id === id)?.name ?? id;

  // Every other body's mounting points, for snapping.
  const targets = others.flatMap((o) => mountsOf(o, meshes).map((m) => ({ key: `${o.id}::${m.id}`, body: o, m })));
  const snap = () => {
    const mm = myMounts.find((m) => m.id === mine), tg = targets.find((t) => t.key === target);
    if (!mm || !tg) return;
    const world = apply(poses.get(tg.body.id)!, tg.m.at);
    if (joint) { setSnapNote("This part is moved by its joint: remove the joint to reposition it."); return; }
    const t = snapTo(body.t, mm.at, world);
    onMove(t);
    const angle = axisAngle(rotateVec(pose, axisVec(mm.axis)), rotateVec(poses.get(tg.body.id)!, axisVec(tg.m.axis)));
    setSnapNote(`“${mm.name}” is now on ${tg.body.name} “${tg.m.name}” (0.00 mm). ${angle < 2 ? "Their axes are parallel." : `Their axes differ by ${angle.toFixed(0)}°: turn the part so they line up before fastening.`}${mm.d && tg.m.d && Math.abs(mm.d - tg.m.d) > 0.3 ? ` Hole sizes differ: Ø${mm.d} and Ø${tg.m.d} mm.` : ""}`);
  };

  // Aligned mounting points with every other body (measured in the current poses).
  const pairs = others.flatMap((o) => alignedMounts(myMounts, pose, mountsOf(o, meshes), poses.get(o.id)!).map((p) => ({ other: o, ...p })));

  const fasten = (other: Body, mine: BodyMount, theirs: BodyMount, type: JointType, screw: boolean) => {
    if (joint) return;
    // Pivot and axis in the parent's own coordinates: the parent's mounting point.
    const j: Joint = {
      id: wid("j"), type, name: type === "fixed" ? `${body.name} fixed to ${other.name}` : type === "revolute" ? `${body.name} hinge` : `${body.name} slide`,
      parent: other.id, child: body.id, origin: theirs.at, axis: theirs.axis,
      min: type === "revolute" ? -90 : type === "prismatic" ? 0 : 0, max: type === "revolute" ? 90 : type === "prismatic" ? 20 : 0, value: 0,
    };
    const bodies = [...project.bodies];
    if (screw) {
      // An M3 screw on the shared hole's axis, its head on the outer face.
      const s = STOCK_BY_ID["m3-screw-10"];
      const id = wid("b");
      const parentPose = poses.get(other.id)!;
      const world = apply(parentPose, theirs.at);
      // Turn the screw so its axis (Z) runs along the hole: the parent's rotation, then Z onto the hole axis.
      const align: Transform = { pos: [0, 0, 0], rot: theirs.axis === "y" ? [-90, 0, 0] : theirs.axis === "x" ? [0, 90, 0] : [0, 0, 0] };
      const rot = toTransform(mul({ r: parentPose.r, t: [0, 0, 0] }, poseOf(align))).rot;
      const t = snapTo({ pos: [0, 0, 0], rot }, s.shaft!.at, world);
      bodies.push({ id, kind: "stock", stockId: s.id, name: `M3 screw (${mine.name})`, t });
      const sj: Joint = { id: wid("j"), type: "fixed", name: `Screw in ${theirs.name}`, parent: other.id, child: id, origin: theirs.at, axis: theirs.axis, min: 0, max: 0, value: 0 };
      onProject({ ...project, bodies, joints: [...project.joints, j, sj] }, `${body.name} screwed to ${other.name} through “${mine.name}” / “${theirs.name}”.`);
      return;
    }
    onProject({ ...project, joints: [...project.joints, j] }, type === "revolute" ? `${body.name} now turns on ${other.name} about “${theirs.name}”.` : type === "prismatic" ? `${body.name} now slides on ${other.name} along “${theirs.name}”.` : `${body.name} fixed to ${other.name}.`);
  };

  const setJoint = (patch: Partial<Joint>) => joint && onProject({ ...project, joints: project.joints.map((x) => (x.id === joint.id ? { ...x, ...patch } : x)) }, "");
  const checkMotion = async () => {
    if (!joint) return;
    setBusy(true); setMotion("Checking every position…");
    try {
      const r = await sweepJointMotion(project, solidSpecs(project, meshes), joint.id);
      const unit = joint.type === "revolute" ? "°" : " mm";
      if (!r.blocked.length) setMotion(`✓ Moves freely through its whole range (${joint.min}${unit} to ${joint.max}${unit}): no part is in the way.`);
      else {
        const vals = [...new Set(r.blocked.map((b) => b.value))].sort((a, b) => a - b);
        const names = [...new Set(r.blocked.map((b) => parentName(b.with)))];
        setMotion(`✗ Blocked from ${vals[0].toFixed(0)}${unit} to ${vals[vals.length - 1].toFixed(0)}${unit} by ${names.join(", ")} (up to ${Math.max(...r.blocked.map((b) => b.volume)).toFixed(0)} mm³ of overlap). Limit the joint, move the obstacle, or change the part in CAD.`);
      }
    } catch (e) { setMotion((e as Error).message); }
    finally { setBusy(false); }
  };
  const measure = async (other: string) => {
    setGapWith(other); setGap("");
    if (!other) return;
    const g = await measureClearance(project, solidSpecs(project, meshes), body.id, other);
    setGap(g === null ? "Cannot measure (its shape is still being built)." : g <= 1e-6 ? "0 mm: touching or overlapping." : g >= 100 ? "More than 100 mm apart." : `${g.toFixed(2)} mm gap.`);
  };

  return <div className="ws-assembly" data-testid="assembly-tools">
    {joint ? <fieldset data-testid="joint-panel"><legend>Joint: {joint.name}</legend>
      <p className="pcb-muted">{joint.type === "fixed" ? `Fixed to ${parentName(joint.parent)}.` : `${joint.type === "revolute" ? "Turns" : "Slides"} on ${parentName(joint.parent)} about its ${joint.axis.toUpperCase()} axis at (${joint.origin.map((v) => v.toFixed(1)).join(", ")}) mm in ${parentName(joint.parent)}'s coordinates.`}</p>
      {joint.type !== "fixed" ? <>
        <label className="pcb-field"><span>Position: {joint.value.toFixed(0)}{joint.type === "revolute" ? "°" : " mm"}</span><input type="range" min={joint.min} max={joint.max} step={1} value={joint.value} onChange={(e) => setJoint({ value: Number(e.target.value) })} data-testid="joint-value" /></label>
        <div className="ws-row">
          <label className="pcb-field"><span>Min</span><input type="number" value={joint.min} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v < joint.max) setJoint({ min: v, value: Math.max(v, joint.value) }); }} data-testid="joint-min" /></label>
          <label className="pcb-field"><span>Max</span><input type="number" value={joint.max} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > joint.min) setJoint({ max: v, value: Math.min(v, joint.value) }); }} data-testid="joint-max" /></label>
        </div>
        <fieldset className="ws-drive"><legend>Driven by</legend>
          <label className="pcb-field"><span>Actuator</span><select value={joint.drive?.studioPartId ?? ""} data-testid="joint-drive" onChange={(e) => {
            const part = project.circuit.parts.find((p) => p.id === e.target.value), sign = joint.drive?.sign ?? 1;
            // A motor turns its wheel round and round: the joint needs a full turn.
            if (part?.type === "dc-motor") setJoint({ min: -180, max: 180, value: Math.max(-180, Math.min(180, joint.value)), drive: { studioPartId: part.id, kind: "motor-speed", sign } });
            else setJoint({ drive: part ? { studioPartId: part.id, kind: "servo-angle", servoAt0: joint.drive?.servoAt0 ?? 0, sign } : undefined });
          }}>
            <option value="">Nothing (moved by hand)</option>
            {project.circuit.parts.filter((p) => p.type === "servo" || (p.type === "dc-motor" && joint.type === "revolute")).map((p) => <option key={p.id} value={p.id}>{project.bodies.find((b) => b.kind === "stock" && b.studioPartId === p.id)?.name ?? (p.type === "servo" ? "Servo" : "DC motor")}</option>)}
          </select></label>
          {joint.drive?.kind === "motor-speed" ? <>
            <label className="pcb-field"><span>Direction</span><select value={joint.drive.sign ?? 1} onChange={(e) => setJoint({ drive: { ...joint.drive!, sign: Number(e.target.value) === -1 ? -1 : 1 } })} data-testid="joint-motor-sign"><option value={1}>Current into + turns it forwards (+)</option><option value={-1}>Current into + turns it backwards (−)</option></select></label>
            <p className="pcb-muted">When the code runs, the motor turns this joint at the speed its battery, driver and code give it. {joint.max - joint.min >= 360 ? "It turns round and round, like a wheel." : `It stops at ${joint.min}° and ${joint.max}°, and there the motor stalls.`}</p>
          </> : null}
          {joint.drive?.kind === "servo-angle" ? <div className="ws-row">
            <label className="pcb-field"><span>Servo angle at {joint.min}°</span><input type="number" min={0} max={180} value={joint.drive.servoAt0 ?? 0} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0 && v <= 180) setJoint({ drive: { ...joint.drive!, servoAt0: v } }); }} data-testid="joint-servo-zero" /></label>
            <label className="pcb-field"><span>As the angle grows</span><select value={joint.drive.sign ?? 1} onChange={(e) => setJoint({ drive: { ...joint.drive!, sign: Number(e.target.value) === -1 ? -1 : 1 } })} data-testid="joint-servo-sign"><option value={1}>the joint angle grows (+)</option><option value={-1}>the joint angle shrinks (−)</option></select></label>
          </div> : null}
          {joint.drive?.kind === "servo-angle" ? <p className="pcb-muted">The joint follows the servo when the code runs: joint = {joint.drive.sign === -1 ? "−" : ""}(servo angle − {joint.drive.servoAt0 ?? 0}°), within {joint.min}° to {joint.max}°.</p> : null}
        </fieldset>
        <button type="button" onClick={() => void checkMotion()} disabled={busy} data-testid="check-motion">Check the motion</button>
        {motion ? <p className={motion.startsWith("✓") ? "pcb-ok" : motion.startsWith("✗") ? "pcb-bad" : "pcb-muted"} data-testid="motion-report">{motion}</p> : null}
      </> : null}
      <button type="button" className="kit-clear" onClick={() => onProject({ ...project, joints: project.joints.filter((x) => x.id !== joint.id) }, `Joint “${joint.name}” removed.`)}>Remove this joint</button>
    </fieldset> : null}

    {!joint ? <fieldset><legend>Snap a mounting point</legend>
      {myMounts.length ? <>
        <label className="pcb-field"><span>This part&apos;s point</span><select value={mine} onChange={(e) => setMine(e.target.value)} data-testid="snap-mine"><option value="">Choose…</option>{myMounts.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label className="pcb-field"><span>Onto</span><select value={target} onChange={(e) => setTarget(e.target.value)} data-testid="snap-target"><option value="">Choose…</option>{others.map((o) => <optgroup key={o.id} label={o.name}>{targets.filter((t) => t.body.id === o.id).map((t) => <option key={t.key} value={t.key}>{t.m.name}</option>)}</optgroup>)}</select></label>
        <button type="button" onClick={snap} disabled={!mine || !target} data-testid="snap">Snap</button>
        {snapNote ? <p className="pcb-muted" data-testid="snap-note">{snapNote}</p> : null}
      </> : <p className="pcb-muted">This part has no mounting points. Add them in Design part (Mounting points: screw holes, shafts, hinge axes).</p>}
    </fieldset> : null}

    {!joint ? <fieldset data-testid="fasten"><legend>Fasten</legend>
      {pairs.length ? pairs.slice(0, 6).map(({ other, a, b, gap: g }) => <div key={`${other.id}${a.id}${b.id}`} className="ws-pair">
        <p>“{a.name}” lines up with {other.name} “{b.name}” <small>({g.toFixed(2)} mm off-axis)</small></p>
        <div className="ws-chips">
          <button type="button" onClick={() => fasten(other, a, b, "fixed", true)} data-testid="fasten-screw">Screw (fixed)</button>
          <button type="button" onClick={() => fasten(other, a, b, "revolute", false)} data-testid="fasten-hinge">Pin: hinge</button>
          <button type="button" onClick={() => fasten(other, a, b, "prismatic", false)}>Slide along it</button>
          <button type="button" onClick={() => fasten(other, a, b, "fixed", false)}>Glue / clip (fixed)</button>
        </div></div>)
        : <p className="pcb-muted">No mounting point of this part lines up with another part&apos;s (within 0.5 mm, axes parallel). Snap one first, or glue it where it is below.</p>}
      <div className="ws-row ws-glue">
        <label className="pcb-field"><span>Glue it where it is, to</span><select value={glueTo} onChange={(e) => setGlueTo(e.target.value)} data-testid="glue-to"><option value="">Choose a part…</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        <button type="button" disabled={!glueTo} onClick={() => {
          const other = others.find((o) => o.id === glueTo); if (!other) return;
          const j: Joint = { id: wid("j"), type: "fixed", name: `${body.name} glued to ${other.name}`, parent: other.id, child: body.id, origin: [0, 0, 0], axis: "z", min: 0, max: 0, value: 0 };
          onProject({ ...project, joints: [...project.joints, j] }, `${body.name} is glued to ${other.name} where it is now: it moves with it. Check they touch with Measure the gap.`);
          setGlueTo("");
        }} data-testid="glue">Glue</button>
      </div>
    </fieldset> : null}

    <fieldset><legend>Measure the gap</legend>
      <label className="pcb-field"><span>To</span><select value={gapWith} onChange={(e) => void measure(e.target.value)} data-testid="gap-to"><option value="">Choose a part…</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      {gap ? <p data-testid="gap-result">{gap}</p> : null}
      <p className="pcb-muted">Measured between the real shapes (stock parts: their outline boxes).</p>
    </fieldset>
  </div>;
}

