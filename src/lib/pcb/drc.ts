// Design-rule check. Every rule comes from doc.rules (a fab preset the learner can edit), and every
// issue carries a location for the canvas plus a plain explanation of why it matters.

import { LIB_BY_ID } from "./library";
import { connectivity, gap, ratsnest, shapeBox, type Connectivity, type Shape } from "./copper";
import { dist, flatten, partRect, pointInPolygon, polyEdgeDist, segPointDist, type PcbDoc, type Pt } from "./model";
import { pendingChanges } from "./schematic";
import { textWidth } from "./font";

export type DrcIssue = { severity: "error" | "warning"; code: string; message: string; why: string; at: Pt; at2?: Pt };

const WHY: Record<string, string> = {
  clearance: "Copper of two different nets closer than the fab can reliably etch apart can short in manufacture, or arc at higher voltages.",
  short: "Two different nets touch through copper. The circuit will not work and may damage parts or the supply.",
  "track-width": "Tracks thinner than the fab minimum may be etched away (open circuit) or not be made at all.",
  "via-drill": "The drill is smaller than the fab can drill and plate.",
  "via-size": "The via pad is smaller than the fab minimum.",
  annular: "The copper ring around a hole is too thin: drill wander can break it and leave the hole unconnected.",
  hole: "The hole is smaller than the fab's minimum drill.",
  "hole-to-hole": "Holes this close crack the board between them or break the drill.",
  edge: "Copper too close to the edge can be exposed or cut when the board is routed out of the panel.",
  "off-board": "Something is outside the board outline: it will be cut off.",
  unrouted: "This connection exists in the schematic but no copper joins the pads yet.",
  courtyard: "Two parts overlap. They cannot both be soldered in place.",
  "silk-size": "Silkscreen text below about 0.8 mm high is usually unreadable once printed.",
  island: "A piece of copper pour connects to nothing. It acts as an antenna and does nothing useful.",
  "zone-net": "The zone is assigned to a net that no pad uses, so it connects nothing.",
  "zone-outside": "Part of the zone lies outside the board outline.",
  dangling: "A track end touches nothing: it is either unfinished or left over.",
  "out-of-sync": "The board uses an older netlist than the schematic. Update the PCB from the schematic.",
  "outline": "The board outline crosses itself or is too small to manufacture.",
};

function quadOverlap(a: Pt[], b: Pt[]) {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const nx = q.y - p.y, ny = p.x - q.x;
    const proj = (pts: Pt[]) => pts.map((r) => r.x * nx + r.y * ny);
    const pa = proj(a), pb = proj(b);
    if (Math.max(...pa) <= Math.min(...pb) + 1e-6 || Math.max(...pb) <= Math.min(...pa) + 1e-6) return false;
  }
  return true;
}
function shapeEdgeDist(s: Shape, edge: Pt[]) {
  if (s.kind === "cap") {
    let m = Infinity;
    for (let i = 0; i < edge.length; i++) { const p = edge[i], q = edge[(i + 1) % edge.length]; m = Math.min(m, segPointDist(p, s.a, s.b), segPointDist(q, s.a, s.b), segPointDist(s.a, p, q), segPointDist(s.b, p, q)); }
    return m - s.r;
  }
  const c = [{ x: s.x0, y: s.y0 }, { x: s.x1, y: s.y0 }, { x: s.x1, y: s.y1 }, { x: s.x0, y: s.y1 }];
  return Math.min(...c.map((p) => polyEdgeDist(p, edge)));
}
const shapeCentre = (s: Shape): Pt => (s.kind === "rect" ? { x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2 } : { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 });
function selfIntersects(poly: Pt[]) {
  const n = poly.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = poly[i], b = poly[(i + 1) % n], c = poly[j], d = poly[(j + 1) % n];
    const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
  }
  return false;
}

export function runDrc(doc: PcbDoc, conn: Connectivity = connectivity(doc)): DrcIssue[] {
  const R = doc.rules;
  const out: DrcIssue[] = [];
  const add = (severity: DrcIssue["severity"], code: string, message: string, at: Pt, at2?: Pt) => out.push({ severity, code, message, why: WHY[code] ?? "", at, ...(at2 ? { at2 } : {}) });
  const edge = flatten(doc.board.outline);
  const cutouts = doc.board.cutouts.map((c) => flatten(c));
  const { items, itemNet } = conn;

  if (edge.length < 3 || selfIntersects(edge)) add("error", "outline", "The board outline crosses itself.", edge[0] ?? { x: 0, y: 0 });

  // Shorts first; clearance is then only checked between items that do not touch.
  for (const s of conn.shorts) add("error", "short", `Short circuit: net ${s.a} touches net ${s.b}.`, s.at);

  // Clearance between different nets, per layer, using a coarse bucket grid.
  const cell = 4, grid = new Map<string, number[]>();
  const seen = new Set<string>();
  const reported = new Set<string>();
  items.forEach((it, i) => {
    const b = shapeBox(it.shape);
    for (let gx = Math.floor((b.x0 - R.clearance) / cell); gx <= Math.floor((b.x1 + R.clearance) / cell); gx++)
      for (let gy = Math.floor((b.y0 - R.clearance) / cell); gy <= Math.floor((b.y1 + R.clearance) / cell); gy++) {
        const k = `${gx},${gy}`, list = grid.get(k) ?? [];
        for (const j of list) {
          const pk = `${j}|${i}`;
          if (seen.has(pk)) continue;
          seen.add(pk);
          const a = items[j];
          if (!a.layers.some((l) => it.layers.includes(l))) continue;
          const na = itemNet[j] ?? `#${conn.cluster[j]}`, nb = itemNet[i] ?? `#${conn.cluster[i]}`;
          if (na === nb || conn.cluster[i] === conn.cluster[j]) continue;
          const g = gap(a.shape, it.shape);
          if (g > 1e-6 && g < R.clearance - 1e-6) {
            const rk = `${a.label}|${it.label}`;
            if (reported.has(rk)) continue;
            reported.add(rk);
            add("error", "clearance", `${a.label} (${itemNet[j] ?? "no net"}) is ${g.toFixed(2)} mm from ${it.label} (${itemNet[i] ?? "no net"}); the rule is ${R.clearance} mm.`, shapeCentre(a.shape), shapeCentre(it.shape));
          }
        }
        list.push(i);
        grid.set(k, list);
      }
  });

  for (const t of doc.tracks) if (t.width < R.track - 1e-6) add("error", "track-width", `Track ${t.width} mm wide; the minimum is ${R.track} mm.`, t.pts[0]);
  for (const v of doc.vias) {
    if (v.drill < R.viaDrill - 1e-6) add("error", "via-drill", `Via drill ${v.drill} mm; the minimum is ${R.viaDrill} mm.`, v);
    if (v.d < R.viaDia - 1e-6) add("error", "via-size", `Via diameter ${v.d} mm; the minimum is ${R.viaDia} mm.`, v);
    if ((v.d - v.drill) / 2 < R.annular - 1e-6) add("error", "annular", `Via annular ring ${((v.d - v.drill) / 2).toFixed(2)} mm; the minimum is ${R.annular} mm.`, v);
  }
  const holes: { at: Pt; d: number; what: string }[] = [];
  for (const it of items) if (it.kind === "pad" && it.pad?.drill) {
    const p = it.pad, ring = (Math.min(p.w, p.h) - p.drill!) / 2;
    holes.push({ at: p, d: p.drill!, what: `${p.ref} pad ${p.num}` });
    if (p.drill! < R.hole - 1e-6) add("error", "hole", `${p.ref} pad ${p.num}: drill ${p.drill} mm is below the ${R.hole} mm minimum.`, p);
    if (ring < R.annular - 1e-6) add("error", "annular", `${p.ref} pad ${p.num}: annular ring ${ring.toFixed(2)} mm is below ${R.annular} mm. Use a fab with finer rules or a larger pad.`, p);
  }
  for (const v of doc.vias) holes.push({ at: v, d: v.drill, what: "via" });
  for (const h of doc.holes) { holes.push({ at: h, d: h.drill, what: h.plated ? "plated hole" : "mounting hole" }); if (h.drill < R.hole - 1e-6) add("error", "hole", `Hole ${h.drill} mm is below the ${R.hole} mm minimum.`, h); }
  for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
    const a = holes[i], b = holes[j], g = dist(a.at, b.at) - a.d / 2 - b.d / 2;
    if (g < R.holeToHole - 1e-6) add("error", "hole-to-hole", `${a.what} and ${b.what} holes are ${Math.max(0, g).toFixed(2)} mm apart; the rule is ${R.holeToHole} mm.`, a.at, b.at);
  }

  // Copper versus the board edge, cutouts and unplated holes.
  for (const it of items) {
    const c = shapeCentre(it.shape);
    if (!pointInPolygon(c, edge) || cutouts.some((cu) => pointInPolygon(c, cu))) { add("error", "off-board", `${it.label} is outside the board.`, c); continue; }
    const d = Math.min(shapeEdgeDist(it.shape, edge), ...cutouts.map((cu) => shapeEdgeDist(it.shape, cu)));
    if (d < R.edge - 1e-6) add("error", "edge", `${it.label} is ${Math.max(0, d).toFixed(2)} mm from the board edge; the rule is ${R.edge} mm.`, c);
    for (const h of doc.holes) if (!h.plated) {
      const g = gap(it.shape, { kind: "cap", a: h, b: h, r: h.drill / 2 });
      if (g < R.clearance - 1e-6) add("error", "clearance", `${it.label} is ${Math.max(0, g).toFixed(2)} mm from a mounting hole; the rule is ${R.clearance} mm.`, c, h);
    }
  }
  for (const h of doc.holes) if (!pointInPolygon(h, edge) || polyEdgeDist(h, edge) < h.drill / 2 + R.edge) add("error", "edge", "Mounting hole is too close to (or outside) the board edge.", h);

  // Parts: outside the board, overlapping courtyards.
  const placed = doc.parts.filter((p) => p.pcb);
  const rects = placed.map((p) => partRect(p, "courtyard"));
  placed.forEach((p, i) => {
    if (!rects[i].every((c) => pointInPolygon(c, edge))) add("error", "off-board", `${p.ref} is not fully on the board.`, p.pcb!);
    for (let j = i + 1; j < placed.length; j++) {
      const q = placed[j];
      const bothTht = !LIB_BY_ID[p.libId]?.footprint.smd && !LIB_BY_ID[q.libId]?.footprint.smd;
      if (p.pcb!.side !== q.pcb!.side && !bothTht) continue;
      if (quadOverlap(rects[i], rects[j])) add("error", "courtyard", `${p.ref} and ${q.ref} overlap.`, p.pcb!, q.pcb!);
    }
  });

  // Unrouted connections.
  const rats = ratsnest(doc, conn);
  const byNet = new Map<string, number>();
  for (const r of rats) byNet.set(r.net, (byNet.get(r.net) ?? 0) + 1);
  for (const [net, n] of byNet) { const r = rats.find((x) => x.net === net)!; add("error", "unrouted", `Net ${net}: ${n} connection${n > 1 ? "s" : ""} not routed.`, r.a, r.b); }

  // Dangling track ends.
  items.forEach((it, i) => {
    if (it.kind !== "track" || it.shape.kind !== "cap") return;
    for (const end of [it.shape.a, it.shape.b]) {
      const touches = items.some((o, j) => j !== i && o.layers.some((l) => it.layers.includes(l)) && gap(o.shape, { kind: "cap", a: end, b: end, r: (it.shape as Extract<Shape, { kind: "cap" }>).r }) <= 1e-6);
      if (!touches) add("warning", "dangling", "Track end is not connected.", end);
    }
  });

  // Zones.
  const usedNets = new Set(Object.values(doc.netlist));
  for (const zf of conn.zones) {
    if (!usedNets.has(zf.zone.net)) add("error", "zone-net", `Zone on ${zf.zone.layer} uses net ${zf.zone.net}, which no pad has.`, zf.zone.pts[0]);
    if (zf.zone.pts.some((p) => !pointInPolygon(p, edge) && polyEdgeDist(p, edge) > 0.01)) add("warning", "zone-outside", `Zone ${zf.zone.net} on ${zf.zone.layer} extends past the board edge; the fill is clipped to the board.`, zf.zone.pts[0]);
    for (const isl of zf.islands) add("warning", "island", `Isolated ${zf.zone.net} copper island (${isl.areaMm2.toFixed(1)} mm²) on ${zf.zone.layer}. Add a via to join it, or reshape the zone.`, isl.at);
  }

  for (const t of doc.texts) if (t.size < 0.8) add("warning", "silk-size", `Text "${t.text}" is ${t.size} mm high.`, t);
  for (const t of doc.texts) { const w = textWidth(t.text, t.size); if (!pointInPolygon({ x: t.x - w / 2, y: t.y }, edge) || !pointInPolygon({ x: t.x + w / 2, y: t.y }, edge)) add("warning", "off-board", `Text "${t.text}" runs off the board.`, t); }

  if (pendingChanges(doc).length) add("warning", "out-of-sync", "The schematic has changes that are not on the board yet.", edge[0] ?? { x: 0, y: 0 });
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
}
