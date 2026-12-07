// Groups, as in AutoCAD's GROUP or a CAD sub-assembly: ticked parts are glued to the first one so they
// move as one; ungrouping removes the glue between them. Parts already on a joint (a hinge, or glued
// elsewhere) keep that joint and are reported, because a part can only hang from one parent.

import { wid, type Joint, type WorkshopProject } from "./project";

export function groupBodies(p: WorkshopProject, ids: string[]): { project: WorkshopProject; grouped: string[]; skipped: string[] } {
  const [lead, ...rest] = ids.filter((id) => p.bodies.some((b) => b.id === id));
  if (!lead || !rest.length) return { project: p, grouped: [], skipped: [] };
  const name = (id: string) => p.bodies.find((b) => b.id === id)!.name;
  const isChild = new Set(p.joints.map((j) => j.child));
  // Gluing must not make a loop (the lead hanging, through other joints, from a part being glued to it).
  const ancestors = new Set<string>();
  for (let cur: string | undefined = lead; cur; cur = p.joints.find((j) => j.child === cur)?.parent) ancestors.add(cur);
  const grouped: string[] = [], skipped: string[] = [], joints: Joint[] = [];
  for (const id of rest) {
    if (isChild.has(id) || ancestors.has(id)) { skipped.push(name(id)); continue; }
    joints.push({ id: wid("j"), type: "fixed", name: `${name(id)} grouped with ${name(lead)}`, parent: lead, child: id, origin: [0, 0, 0], axis: "z", min: 0, max: 0, value: 0 });
    grouped.push(name(id));
  }
  return { project: { ...p, joints: [...p.joints, ...joints] }, grouped, skipped };
}

export function ungroupBodies(p: WorkshopProject, ids: string[]): { project: WorkshopProject; removed: number } {
  const set = new Set(ids);
  const joints = p.joints.filter((j) => !(j.type === "fixed" && set.has(j.parent) && set.has(j.child)));
  return { project: { ...p, joints }, removed: p.joints.length - joints.length };
}
