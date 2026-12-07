// Exploded views and the step-by-step assembly guide, worked out from where the parts are.
// - Layers: a part that stands on nothing is in the bottom layer; a part that stands on others is one
//   layer above the highest of them (floor → walls → roof). A part set into a bigger one (a window in a
//   wall, a nut in a block) belongs to that part's layer and is "fitted into" it.
// - Exploded view: every layer lifts off the one below, so the model opens up like a layered drawing;
//   fitted parts also slide out of their host, sideways through its thinnest side.
// - Steps: bottom layer first; in a layer the big parts first, then what is fitted into them, printed
//   parts before electronics before screws; a part never comes before the part it is joined to.
//   Identical parts in the same place in the order are one step ("Fit Left wall and Right wall").

import type { LocalBox } from "./kinematics";

type Vec = [number, number, number];
export type GuideItem = {
  id: string; name: string;
  /** World bounding box (mm). */
  box: LocalBox;
  kind: "printed" | "electronics" | "fastener";
  /** Same key = the same design (part or stock id): such parts are grouped in one step. */
  key: string;
};
export type GuideJoint = { parent: string; child: string; type: "fixed" | "revolute" | "prismatic"; name: string };
export type Layering = {
  layer: Map<string, number>;
  /** Part → the bigger part it is set into. */
  host: Map<string, string>;
  /** Part → the parts it stands on. */
  support: Map<string, string[]>;
  count: number;
};
export type GuideStep = { n: number; title: string; text: string; ids: string[]; layer: number; notes: string[] };

const TOL = 0.5;
const vol = (b: LocalBox) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
const empty = (b: LocalBox) => !(b.max[0] - b.min[0] > 1e-6 || b.max[1] - b.min[1] > 1e-6 || b.max[2] - b.min[2] > 1e-6);
/** How much of box b lies inside box a (0…1). */
const insideShare = (b: LocalBox, a: LocalBox) => {
  let v = 1;
  for (let i = 0; i < 3; i++) { const d = Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]); if (d <= 0) return 0; v *= d; }
  return v / Math.max(1e-9, vol(b));
};
/** Sizes within 1 % count as the same (two copies of a part turned round). */
const bigger = (a: LocalBox, b: LocalBox) => { const d = vol(a) - vol(b); return Math.abs(d) <= 0.01 * Math.max(vol(a), vol(b)) ? 0 : d; };
const overlapXY = (a: LocalBox, b: LocalBox) => [0, 1].every((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]) > TOL);
const centre = (b: LocalBox): Vec => [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as Vec;

export function layersOf(items: GuideItem[]): Layering {
  const host = new Map<string, string>(), support = new Map<string, string[]>(), layer = new Map<string, number>();
  const real = items.filter((it) => !empty(it.box));
  for (const b of real) {
    // Set into a part at least twice its size, with at least half of it inside (a window frame
    // is a little thicker than its wall).
    let best: GuideItem | null = null, share = 0;
    for (const a of real) {
      if (a === b || vol(a.box) < 2 * vol(b.box)) continue;
      const s = insideShare(b.box, a.box);
      if (s >= 0.5 && s > share + 1e-9) { best = a; share = s; }
    }
    if (best) host.set(b.id, best.id);
  }
  const free = real.filter((it) => !host.has(it.id)).sort((p, q) => p.box.min[2] - q.box.min[2]);
  for (const b of free) {
    const under = free.filter((a) => a !== b && layer.has(a.id) && a.box.max[2] <= b.box.min[2] + TOL && overlapXY(a.box, b.box));
    // Only what it really stands on (the tops right under it), for the words of the step.
    const top = under.length ? Math.max(...under.map((a) => a.box.max[2])) : -Infinity;
    support.set(b.id, under.filter((a) => a.box.max[2] >= top - TOL && a.box.max[2] >= b.box.min[2] - TOL).map((a) => a.id));
    layer.set(b.id, under.length ? 1 + Math.max(...under.map((a) => layer.get(a.id)!)) : 0);
  }
  const hostLayer = (id: string, depth = 0): number => { const h = host.get(id); return h && depth < 20 ? (layer.get(h) ?? hostLayer(h, depth + 1)) : 0; };
  for (const b of real) if (host.has(b.id)) layer.set(b.id, hostLayer(b.id));
  for (const it of items) if (!layer.has(it.id)) layer.set(it.id, 0);
  return { layer, host, support, count: items.length ? Math.max(...layer.values()) + 1 : 0 };
}

/**
 * How far each part moves in the exploded view at amount `f` (0 = assembled, 1 = fully apart).
 * "layers": each layer lifts off the one below; "apart": every part moves away from the middle.
 */
export function explodeOffsets(items: GuideItem[], lay: Layering, f: number, style: "layers" | "apart" = "layers"): Map<string, Vec> {
  const out = new Map<string, Vec>();
  const real = items.filter((it) => !empty(it.box));
  if (!real.length || f === 0) { for (const it of items) out.set(it.id, [0, 0, 0]); return out; }
  const all: LocalBox = { min: [0, 1, 2].map((i) => Math.min(...real.map((it) => it.box.min[i]))) as Vec, max: [0, 1, 2].map((i) => Math.max(...real.map((it) => it.box.max[i]))) as Vec };
  const c = centre(all), size = [0, 1, 2].map((i) => all.max[i] - all.min[i]);
  const byId = new Map(items.map((it) => [it.id, it]));
  if (style === "apart") {
    for (const it of items) { const m = centre(it.box); out.set(it.id, [0, 1, 2].map((i) => (m[i] - c[i]) * f + (i === 2 ? f * 10 * (lay.layer.get(it.id) ?? 0) : 0)) as Vec); }
    return out;
  }
  const gap = Math.max(15, size[2] * (lay.count <= 3 ? 0.6 : 1.8 / lay.count));
  for (const it of items) {
    const L = lay.layer.get(it.id) ?? 0;
    const o: Vec = [0, 0, L * gap * f];
    // One layer only (parts side by side): spread them apart a little instead.
    if (lay.count === 1 && !lay.host.has(it.id)) { const m = centre(it.box); o[0] += (m[0] - c[0]) * 0.6 * f; o[1] += (m[1] - c[1]) * 0.6 * f; }
    const h = lay.host.get(it.id), hb = h ? byId.get(h) : undefined;
    if (hb) {
      // Out through the host's thinnest side, on the side facing away from the middle of the model.
      const hs = [0, 1].map((i) => hb.box.max[i] - hb.box.min[i]);
      const ax = hs[0] <= hs[1] ? 0 : 1, m = centre(it.box), hm = centre(hb.box);
      const sign = (m[ax] - c[ax] || hm[ax] - c[ax] || 1) > 0 ? 1 : -1;
      const ho = out.get(hb.id) ?? [0, 0, (lay.layer.get(hb.id) ?? 0) * gap * f];
      o[0] = ho[0]; o[1] = ho[1]; o[2] = ho[2];
      o[ax] += sign * f * Math.max(15, 0.25 * Math.max(size[0], size[1]));
    }
    out.set(it.id, o);
  }
  return out;
}

const KIND_RANK = { printed: 0, electronics: 1, fastener: 2 } as const;
const list = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The assembly steps, in the order to build the model. */
export function assemblySteps(items: GuideItem[], joints: GuideJoint[], lay: Layering = layersOf(items)): GuideStep[] {
  const idx = new Map(items.map((it, i) => [it.id, i]));
  const byId = new Map(items.map((it) => [it.id, it]));
  // Free parts: biggest first. Fitted parts follow the order of the parts they fit into.
  const freeRank = new Map([...items].filter((it) => !lay.host.has(it.id)).sort((a, b) => bigger(b.box, a.box) || idx.get(a.id)! - idx.get(b.id)!).map((it, i) => [it.id, i]));
  const rootHost = (id: string) => { let h = id; for (let d = 0; d < 20 && lay.host.has(h); d++) h = lay.host.get(h)!; return h; };
  const order = [...items].sort((a, b) =>
    (lay.layer.get(a.id)! - lay.layer.get(b.id)!)
    || (Number(lay.host.has(a.id)) - Number(lay.host.has(b.id)))
    || (KIND_RANK[a.kind] - KIND_RANK[b.kind])
    || ((freeRank.get(rootHost(a.id)) ?? 0) - (freeRank.get(rootHost(b.id)) ?? 0))
    || (a.box.min[2] - b.box.min[2])
    || (idx.get(a.id)! - idx.get(b.id)!));
  // A part never before the part it is joined to (or set into).
  const parentsOf = (id: string) => [...joints.filter((j) => j.child === id).map((j) => j.parent), ...(lay.host.has(id) ? [lay.host.get(id)!] : [])].filter((p) => byId.has(p));
  for (let pass = 0; pass < items.length; pass++) {
    let moved = false;
    for (let i = 0; i < order.length; i++) {
      const last = Math.max(-1, ...parentsOf(order[i].id).map((p) => order.findIndex((x) => x.id === p)));
      if (last > i) { const [x] = order.splice(i, 1); order.splice(last, 0, x); moved = true; break; }
    }
    if (!moved) break;
  }
  // Group neighbours that are the same design, in the same layer, placed the same way.
  const groups: GuideItem[][] = [];
  const how = (it: GuideItem) => `${lay.layer.get(it.id)}|${lay.host.has(it.id) ? `in:${byId.get(lay.host.get(it.id)!)?.key}` : "free"}|${it.key}`;
  for (const it of order) { const g = groups.at(-1); if (g && how(g[0]) === how(it)) g.push(it); else groups.push([it]); }

  const placed = new Set<string>();
  return groups.map((g, i): GuideStep => {
    const names = g.map((x) => x.name), first = g[0], L = lay.layer.get(first.id) ?? 0;
    const what = g.length > 1 && new Set(names).size === 1 ? `${g.length} × ${names[0]}` : list(names);
    const notes: string[] = [];
    let title: string, text: string;
    const hostId = lay.host.get(first.id);
    const sup = [...new Set(g.flatMap((x) => lay.support.get(x.id) ?? []))].filter((s) => placed.has(s)).map((s) => byId.get(s)!.name);
    if (first.kind === "fastener") { title = `Screw in ${what}`; text = hostId ? `Put ${what} into ${byId.get(hostId)?.name} and tighten gently: plastic threads strip easily.` : `Fix the parts together with ${what}. Tighten gently.`; }
    else if (hostId) { title = `Fit ${what}`; text = `Push ${what} into ${byId.get(hostId)?.name}.`; }
    else if (i === 0) { title = `Start with ${what}`; text = `Lay ${what} flat on the table: everything else is built on ${g.length > 1 ? "them" : "it"}.`; }
    else if (sup.length) { title = `${first.kind === "electronics" ? "Mount" : "Add"} ${what}`; text = sup.length > 2 ? `Put ${what} on top of the ${sup.length} parts below it (${list(sup)}).` : `Put ${what} on top of ${list(sup)}.`; }
    else { title = `${first.kind === "electronics" ? "Mount" : "Add"} ${what}`; text = L === 0 ? `Place ${what} beside the parts already on the table.` : `Hold ${what} in place.`; }
    for (const x of g) for (const j of joints.filter((q) => q.child === x.id && byId.has(q.parent))) {
      const p = byId.get(j.parent)!.name;
      notes.push(j.type === "revolute" ? `${x.name} must turn on ${p} (${j.name}): check it moves freely.` : j.type === "prismatic" ? `${x.name} slides on ${p} (${j.name}): check it slides freely.` : (j.name ? `${j.name[0].toUpperCase()}${j.name.slice(1)}.` : `${x.name} is fixed to ${p}.`));
    }
    if (first.kind === "printed") notes.push(`Printed part${g.length > 1 ? "s" : ""}.`);
    else if (first.kind === "electronics") notes.push("Bought part: handle boards by the edges.");
    for (const x of g) placed.add(x.id);
    return { n: i + 1, title, text, ids: g.map((x) => x.id), layer: L, notes };
  });
}
