"use client";

// "Build the real robot": the wiring list, the program, and a checklist that starts with the battery off and
// the wheels off the ground. Sending the program to a real Uno is a separate step. It stays locked until
// the first checks are ticked, has to be opened, and then needs its own click and the browser's
// own question about which board to use. No test and no virtual run ever leads to it.

import { useMemo, useState } from "react";
import { UploadToUno } from "@/components/studio/upload-to-uno";
import { handover, handoverText, readyToUpload, STAGES, type Stage } from "@/lib/robotics/handover";
import type { WorkshopProject } from "@/lib/workshop/project";
import { designRev, firmwareRev } from "@/lib/workshop/scenarios";

const save = (text: string, name: string, type: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000); };

export function HandoverPanel({ project }: { project: WorkshopProject }) {
  const [open, setOpen] = useState(false);
  return <section data-testid="handover"><h4>Build the real robot</h4>
    <p className="pcb-muted">When the tests pass here: the wiring list, your program, and a safe way to start the real robot.</p>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="open-handover">{open ? "Close" : "Show the steps for the real robot"}</button>
    {/* Ticks belong to one design and one program: change either and the checks start again. */}
    {open ? <Steps key={`${designRev(project)}-${firmwareRev(project)}`} project={project} /> : null}
  </section>;
}

function Steps({ project }: { project: WorkshopProject }) {
  const h = useMemo(() => handover(project), [project]);
  const store = `stembuild-handover-${project.id}`, rev = `${designRev(project)}-${firmwareRev(project)}`;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => { try { const v = JSON.parse(localStorage.getItem(store) ?? "null") as { rev?: unknown; ids?: unknown } | null; return new Set(v?.rev === rev && Array.isArray(v.ids) ? v.ids.filter((x): x is string => typeof x === "string") : []); } catch { return new Set(); } });
  const [uploading, setUploading] = useState(false);
  const tick = (id: string, on: boolean) => {
    const next = new Set(ticked); if (on) next.add(id); else next.delete(id);
    setTicked(next);
    try { localStorage.setItem(store, JSON.stringify({ rev, ids: [...next] })); } catch { /* private window: the ticks last until the page closes */ }
  };
  const ready = readyToUpload(h, ticked, project), file = project.name.replace(/[^\w-]+/g, "_") || "robot";
  const isUno = project.bodies.some((b) => b.kind === "stock" && b.studioPartId === "uno" && b.stockId !== "arduino-nano");
  const list = (stage: Stage) => <><h5>{STAGES[stage]}</h5>
    <ul className="ws-checks">{h.checks.filter((c) => c.stage === stage).map((c) => <li key={c.id}><label className="pcb-check"><input type="checkbox" checked={ticked.has(c.id)} onChange={(e) => tick(c.id, e.target.checked)} data-testid={`check-${c.id}`} /> <span>{c.text}</span></label></li>)}</ul></>;
  return <div className="ws-report-body" data-testid="handover-steps">
    <p className="pcb-warn">This robot has only been simulated. A real one can behave differently: start with its wheels off the ground.</p>
    {h.tests.length ? <ul className="ws-checks" data-testid="handover-tests">{h.tests.map((r) => <li key={r.id} className={r.status === "pass" ? "pcb-ok" : "pcb-warn"}>{r.status === "pass" ? "✓ Passed" : "! Not passed"} in the simulation: {r.scenarioName}</li>)}</ul>
      : <p className="pcb-warn" data-testid="handover-tests">No driving test has been run on this version of the robot. Run one first (Test scenarios).</p>}
    {ready.faults.map((f) => <p key={f} className="pcb-bad">✗ Fix the wiring first: {f}</p>)}
    <div className="ws-chips">
      <button type="button" className="pcb-primary" onClick={() => save(handoverText(project, h), `${file}-real-robot.md`, "text/markdown")} data-testid="save-handover">Save it all as one document</button>
      <button type="button" onClick={() => save(project.circuit.code, `${file}.ino`, "text/plain")} data-testid="save-sketch">Save the program (.ino)</button>
    </div>
    <h5>Wiring list ({h.wires.length} wires)</h5>
    <table className="ws-table" data-testid="handover-wires"><thead><tr><th>From</th><th>To</th><th>Colour</th></tr></thead>
      <tbody>{h.wires.map((w, i) => <tr key={i}><td>{w.from}<small>{w.fromEnd}</small></td><td>{w.to}<small>{w.toEnd}</small></td><td>{w.colour}</td></tr>)}</tbody></table>
    <p className="pcb-muted">The small text says how each end is joined on the usual version of these modules. Compare with yours.</p>
    {h.wireNotes.length ? <ul className="pcb-muted">{h.wireNotes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
    {list("bench")}
    {list("stand")}
    <div data-testid="real-upload">
      <h5>Send the program to a real board</h5>
      {!isUno ? <p className="pcb-muted">Save the program and upload it with the Arduino IDE: uploading from here is for the Uno.</p>
        : !ready.ok ? <p className="pcb-muted" data-testid="upload-locked">Locked. {ready.faults.length ? "Fix the wiring faults above first." : `Tick the checks under step 1 and “The robot stands on a box” first: ${ready.left} left.`} The program starts the moment it is on the board.</p>
          : uploading ? <><UploadToUno code={project.circuit.code} /><button type="button" onClick={() => setUploading(false)}>Close</button></>
            : <button type="button" onClick={() => setUploading(true)} data-testid="open-upload">I have a real Uno here: show the upload</button>}
    </div>
    {list("floor")}
    {h.tune.length ? <><h5>Numbers to adjust on your floor</h5><table className="ws-table" data-testid="handover-tune"><tbody>{h.tune.map((t) => <tr key={t.name}><td><code>{t.name}</code></td><td>{t.value}</td><td>{t.note}</td></tr>)}</tbody></table></> : null}
  </div>;
}
