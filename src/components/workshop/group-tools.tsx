"use client";

// Groups and visibility, as in AutoCAD's GROUP, HIDE and ISOLATE: tick parts, then group them (they
// move together), ungroup them, hide them, or show only them.

import { useState } from "react";
import { groupBodies, ungroupBodies } from "@/lib/workshop/groups";
import type { WorkshopProject } from "@/lib/workshop/project";

type Props = { project: WorkshopProject; hidden: Set<string>; onHidden: (ids: Set<string>) => void; onProject: (next: WorkshopProject, msg: string) => void };

export function GroupTools({ project, hidden, onHidden, onProject }: Props) {
  const [ticked, setTicked] = useState<string[]>([]);
  const ids = ticked.filter((id) => project.bodies.some((b) => b.id === id));
  const toggle = (id: string) => setTicked((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  const group = () => {
    const r = groupBodies(project, ids);
    const lead = project.bodies.find((b) => b.id === ids[0])?.name ?? "";
    onProject(r.project, r.grouped.length
      ? `Grouped ${r.grouped.join(", ")} with ${lead}: they now move with it.${r.skipped.length ? ` ${r.skipped.join(", ")} already ${r.skipped.length === 1 ? "has" : "have"} a joint, so ${r.skipped.length === 1 ? "it was" : "they were"} left as ${r.skipped.length === 1 ? "it was" : "they were"}.` : ""}`
      : `Nothing to group: ${r.skipped.length ? `${r.skipped.join(", ")} already ${r.skipped.length === 1 ? "has" : "have"} a joint.` : "tick at least two parts."}`);
  };
  const ungroup = () => { const r = ungroupBodies(project, ids); onProject(r.project, r.removed ? `Ungrouped: ${r.removed} glue joint${r.removed === 1 ? "" : "s"} between the ticked parts removed. Each part now moves on its own.` : "The ticked parts were not glued to each other."); };

  return <details className="ws-fit" data-testid="group-tools">
    <summary>Groups, hide and show</summary>
    <p className="pcb-muted small">Tick parts. The first one ticked leads the group; the others are glued to it.</p>
    <ul className="ws-group-list" style={{ listStyle: "none", padding: 0, maxHeight: 180, overflowY: "auto" }}>
      {project.bodies.map((b) => <li key={b.id}><label className="pcb-check">
        <input type="checkbox" checked={ids.includes(b.id)} onChange={() => toggle(b.id)} data-testid={`tick-${b.name}`} /> {b.name}{ids[0] === b.id && ids.length > 1 ? " (leads)" : ""}{hidden.has(b.id) ? " · hidden" : ""}
      </label></li>)}
    </ul>
    <div className="ws-row">
      <button type="button" className="btn" disabled={ids.length < 2} onClick={group} data-testid="group">Group</button>
      <button type="button" className="btn" disabled={ids.length < 2} onClick={ungroup} data-testid="ungroup">Ungroup</button>
    </div>
    <div className="ws-row">
      <button type="button" className="btn" disabled={!ids.length} onClick={() => onHidden(new Set([...hidden, ...ids]))} data-testid="hide">Hide</button>
      <button type="button" className="btn" disabled={!ids.length} onClick={() => onHidden(new Set(project.bodies.map((b) => b.id).filter((id) => !ids.includes(id))))} data-testid="isolate">Show only these</button>
      <button type="button" className="btn" disabled={!hidden.size} onClick={() => onHidden(new Set())} data-testid="show-all">Show all</button>
      <button type="button" className="btn" disabled={!ids.length} onClick={() => setTicked([])}>Untick</button>
    </div>
  </details>;
}
