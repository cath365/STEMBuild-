// Enclose boards placed in a Workshop project: they stay where they are; a base is built round them,
// the boards are fastened to it, and the lid is placed beside it (lip up, as it prints).

import type { PartDef } from "./cad";
import { ENCLOSABLE } from "./component-data";
import { makeEnclosure, type Enclosure, type EnclosureOptions, type PlacedComponent } from "./enclosure";
import { wid, type Body, type Joint, type WorkshopProject } from "./project";

export type EncloseResult = { project: WorkshopProject; enclosure: Enclosure; baseId: string; lidId: string } | { error: string };

export function encloseBodies(p: WorkshopProject, bodyIds: string[], options: Partial<EnclosureOptions> = {}): EncloseResult {
  const bodies = p.bodies.filter((b) => bodyIds.includes(b.id));
  if (!bodies.length) return { error: "Tick at least one board to enclose." };
  const placed: PlacedComponent[] = [];
  let z = Infinity;
  for (const b of bodies) {
    const c = b.kind === "stock" ? ENCLOSABLE[b.stockId] : undefined;
    if (!c) return { error: `${b.name} has no port data yet, so an enclosure cannot be made for it.` };
    const [rx, ry, rz] = b.t.rot;
    const turn = ((Math.round(rz) % 360) + 360) % 360;
    if (Math.abs(rx) > 0.01 || Math.abs(ry) > 0.01 || ![0, 90, 180, 270].includes(turn) || Math.abs(rz - Math.round(rz)) > 0.01) return { error: `${b.name} must lie flat and be turned by 0, 90, 180 or 270° about Z.` };
    // The body turns about its own corner; the generator wants the footprint's lowest corner.
    const [x, y] = b.t.pos, L = c.length, W = c.width;
    const corner = turn === 0 ? [x, y] : turn === 90 ? [x - W, y] : turn === 180 ? [x - L, y - W] : [x, y - L];
    placed.push({ c, x: corner[0], y: corner[1], rotZ: turn as PlacedComponent["rotZ"] });
    z = Math.min(z, b.t.pos[2]);
  }
  if (bodies.some((b) => Math.abs(b.t.pos[2] - z) > 0.01)) return { error: "All the boards must sit at the same height to share one enclosure." };
  const enclosure = makeEnclosure(placed, options, "Enclosure");
  const base: PartDef = { ...enclosure.base, id: wid("p") }, lid: PartDef = { ...enclosure.lid, id: wid("p") };
  // The base goes under the first board; every board then sits at the height its mount gives it
  // (standoffs, a cradle or a header socket), so boards held differently are raised or lowered to fit.
  const zBase = z - enclosure.boardBottoms[0];
  const raised = new Map(bodies.map((b, i) => [b.id, zBase + enclosure.boardBottoms[i]]));
  const outerX = (base.features[0] as { size: [number, number, number] }).size[0];
  const baseBody: Body = { id: wid("b"), kind: "custom", partId: base.id, name: "Enclosure base", t: { pos: [enclosure.baseAt[0], enclosure.baseAt[1], zBase], rot: [0, 0, 0] }, colour: "#5b8def" };
  const lidBody: Body = { id: wid("b"), kind: "custom", partId: lid.id, name: "Enclosure lid", t: { pos: [enclosure.baseAt[0] + outerX + 20, enclosure.baseAt[1], zBase], rot: [0, 0, 0] }, colour: "#9db8f5" };
  const children = new Set(p.joints.map((j) => j.child));
  const joints: Joint[] = bodies.filter((b) => !children.has(b.id)).map((b) => ({ id: wid("j"), type: "fixed", name: `${b.name} held in Enclosure base`, parent: baseBody.id, child: b.id, origin: [0, 0, 0], axis: "z", min: 0, max: 0, value: 0 }));
  return {
    project: { ...p, parts: [...p.parts, base, lid], bodies: [...p.bodies.map((b) => (raised.has(b.id) ? { ...b, t: { ...b.t, pos: [b.t.pos[0], b.t.pos[1], raised.get(b.id)!] as [number, number, number] } } : b)), baseBody, lidBody], joints: [...p.joints, ...joints], revisions: [...p.revisions, { at: Date.now(), note: `Enclosure made for ${bodies.map((b) => b.name).join(", ")}` }] },
    enclosure, baseId: baseBody.id, lidId: lidBody.id,
  };
}
