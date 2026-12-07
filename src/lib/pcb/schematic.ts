// Schematic connectivity, electrical rules check (ERC) and forward annotation to the board.
// Schematic coordinates are grid units (1 = 2.54 mm). Wires join where their ends meet a pin,
// another wire end, or land on a wire; labels with the same name join their nets.

import { LIB_BY_ID, type PinType, type SymPin } from "./library";
import { allPads, bbox, flatten, rotPt, type PcbDoc, type Pt } from "./model";

export type SchPin = SymPin & { partId: string; ref: string; at: Pt };
export type ErcIssue = { severity: "error" | "warning"; code: string; message: string; at: Pt; partId?: string };
export type Netlist = { nets: Map<string, SchPin[]>; pinNet: Map<string, string>; issues: ErcIssue[]; wireNet: Map<string, string> };

const key = (p: Pt) => `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`;
const onSeg = (p: Pt, a: Pt, b: Pt) => {
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) > 1e-6) return false;
  return p.x >= Math.min(a.x, b.x) - 1e-6 && p.x <= Math.max(a.x, b.x) + 1e-6 && p.y >= Math.min(a.y, b.y) - 1e-6 && p.y <= Math.max(a.y, b.y) + 1e-6;
};

export function schPins(doc: Pick<PcbDoc, "parts">): SchPin[] {
  return doc.parts.flatMap((part) => {
    const lib = LIB_BY_ID[part.libId];
    if (!lib) return [];
    return lib.symbol.pins.map((pin) => {
      const r = rotPt(pin.x, pin.y, part.sch.rot);
      return { ...pin, partId: part.id, ref: part.ref, at: { x: part.sch.x + r.x, y: part.sch.y + r.y } };
    });
  });
}

class UF {
  private p = new Map<string, string>();
  find(a: string): string { let r = a; while (this.p.has(r) && this.p.get(r) !== r) r = this.p.get(r)!; this.p.set(a, r); return r; }
  union(a: string, b: string) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p.set(ra, rb); }
  add(a: string) { if (!this.p.has(a)) this.p.set(a, a); }
}

export function buildNetlist(doc: Pick<PcbDoc, "parts" | "wires" | "labels">): Netlist {
  const uf = new UF();
  const pins = schPins(doc);
  const labels = doc.labels.filter((l) => !l.nc);
  const ncAt = new Set(doc.labels.filter((l) => l.nc).map((l) => key(l)));
  const points: Pt[] = [...pins.map((p) => p.at), ...labels, ...doc.wires.flatMap((w) => [w.a, w.b])];
  for (const p of points) uf.add(key(p));
  for (const w of doc.wires) {
    uf.union(key(w.a), key(w.b));
    for (const p of points) if (onSeg(p, w.a, w.b)) uf.union(key(p), key(w.a));
  }
  const byName = new Map<string, string>();
  for (const l of labels) { const k = key(l); const prev = byName.get(l.name); if (prev) uf.union(prev, k); else byName.set(l.name, k); }

  const groups = new Map<string, { pins: SchPin[]; names: Set<string>; power: boolean }>();
  const g = (k: string) => { const r = uf.find(k); if (!groups.has(r)) groups.set(r, { pins: [], names: new Set(), power: false }); return groups.get(r)!; };
  for (const p of pins) g(key(p.at)).pins.push(p);
  for (const l of labels) { const gg = g(key(l)); gg.names.add(l.name); if (l.power) gg.power = true; }
  for (const w of doc.wires) g(key(w.a));

  const issues: ErcIssue[] = [];
  const nets = new Map<string, SchPin[]>();
  const pinNet = new Map<string, string>();
  const rootName = new Map<string, string>();
  for (const [root, grp] of groups) {
    const names = [...grp.names].sort();
    const sorted = [...grp.pins].sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }) || a.num.localeCompare(b.num, undefined, { numeric: true }));
    let name = names[0];
    if (!name) { if (!sorted.length) continue; name = `Net-(${sorted[0].ref}-${sorted[0].name === sorted[0].num ? `Pad${sorted[0].num}` : sorted[0].name})`; }
    if (names.length > 1) issues.push({ severity: "warning", code: "multiple-names", message: `One net has several labels (${names.join(", ")}). It will be called ${name}.`, at: sorted[0]?.at ?? labels.find((l) => l.name === name)! });
    rootName.set(root, name);
    if (!sorted.length) continue;
    nets.set(name, [...(nets.get(name) ?? []), ...sorted]);
    for (const p of sorted) pinNet.set(`${p.ref}:${p.num}`, name);

    const types = (t: PinType) => sorted.filter((p) => p.type === t);
    if (types("output").length > 1) issues.push({ severity: "error", code: "output-conflict", message: `${types("output").map((p) => `${p.ref} ${p.name}`).join(" and ")} are outputs driving the same net ${name}: they would fight each other.`, at: types("output")[1].at, partId: types("output")[1].partId });
    if (types("power_out").length > 1) issues.push({ severity: "error", code: "power-conflict", message: `Two power outputs (${types("power_out").map((p) => `${p.ref} ${p.name}`).join(", ")}) are joined on ${name}.`, at: types("power_out")[1].at, partId: types("power_out")[1].partId });
    const powerIn = types("power_in");
    if (powerIn.length && (sorted.length > 1 || grp.names.size > 0) && !types("power_out").length && !grp.power && !sorted.some((p) => p.type === "passive" && LIB_BY_ID[doc.parts.find((x) => x.id === p.partId)?.libId ?? ""]?.category === "Connectors"))
      issues.push({ severity: "error", code: "power-undriven", message: `${powerIn[0].ref} ${powerIn[0].name} is a power input but nothing supplies net ${name}. Connect a regulator output, a power connector or a power label (e.g. +5V, GND).`, at: powerIn[0].at, partId: powerIn[0].partId });
    if (sorted.length === 1 && grp.names.size === 0 && doc.wires.some((w) => uf.find(key(w.a)) === root))
      issues.push({ severity: "warning", code: "single-pin-net", message: `${sorted[0].ref} pin ${sorted[0].num} (${sorted[0].name}) has a wire that goes nowhere.`, at: sorted[0].at, partId: sorted[0].partId });
  }

  // Unconnected pins: not on any wire, label or other pin.
  const counts = new Map<string, number>();
  for (const p of points) counts.set(key(p), (counts.get(key(p)) ?? 0) + 1);
  for (const p of pins) {
    if (p.type === "nc" || ncAt.has(key(p.at))) continue;
    const k = key(p.at);
    const touched = (counts.get(k) ?? 0) > 1 || doc.wires.some((w) => onSeg(p.at, w.a, w.b));
    if (!touched) issues.push({ severity: "warning", code: "pin-unconnected", message: `${p.ref} pin ${p.num} (${p.name}) is not connected.`, at: p.at, partId: p.partId });
  }
  // Dangling wire ends.
  for (const w of doc.wires) for (const end of [w.a, w.b]) {
    const k = key(end);
    if ((counts.get(k) ?? 0) <= 1 && !doc.wires.some((o) => o !== w && onSeg(end, o.a, o.b))) issues.push({ severity: "warning", code: "dangling-wire", message: "A wire end is not connected to anything.", at: end });
  }

  const wireNet = new Map<string, string>();
  for (const w of doc.wires) { const n = rootName.get(uf.find(key(w.a))); if (n) wireNet.set(w.id, n); }
  return { nets, pinNet, issues, wireNet };
}

/** Pad-level netlist ("REF.pad" → net). A symbol pin maps to every footprint pad with the same number. */
export function padNetlist(doc: Pick<PcbDoc, "parts" | "wires" | "labels">, nl = buildNetlist(doc)): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of doc.parts) {
    const lib = LIB_BY_ID[part.libId];
    if (!lib) continue;
    for (const pad of lib.footprint.pads) { const n = nl.pinNet.get(`${part.ref}:${pad.num}`); if (n) out[`${part.ref}.${pad.num}`] = n; }
  }
  return out;
}

export type SyncChange = { kind: "add" | "net" | "remove-net"; text: string };
/** Differences between the schematic and what the board currently uses. */
export function pendingChanges(doc: PcbDoc): SyncChange[] {
  const next = padNetlist(doc);
  const changes: SyncChange[] = [];
  for (const p of doc.parts) if (!p.pcb) changes.push({ kind: "add", text: `Add ${p.ref} (${p.value}) to the board` });
  for (const [k, n] of Object.entries(next)) if (doc.netlist[k] !== n) changes.push({ kind: "net", text: doc.netlist[k] ? `${k}: ${doc.netlist[k]} → ${n}` : `${k} joins ${n}` });
  for (const k of Object.keys(doc.netlist)) if (!(k in next)) changes.push({ kind: "remove-net", text: `${k} is no longer connected` });
  return changes;
}

/**
 * Update the board from the schematic. Placement, tracks, vias and zones are kept: only the netlist
 * changes, and parts that are new on the schematic are placed beside the board for you to position.
 */
export function syncToPcb(doc: PcbDoc): { doc: PcbDoc; changes: SyncChange[] } {
  const changes = pendingChanges(doc);
  const netlist = padNetlist(doc);
  const b = bbox(flatten(doc.board.outline));
  let y = b.minY, col = 0;
  const parts = doc.parts.map((p) => {
    if (p.pcb) return p;
    const lib = LIB_BY_ID[p.libId];
    const h = lib ? lib.footprint.courtyard.h : 5, w = lib ? lib.footprint.courtyard.w : 5;
    if (y + h > b.maxY + 40) { y = b.minY; col += 1; }
    const at = { x: b.maxX + 8 + w / 2 + col * 24, y: y + h / 2, rot: 0, side: "top" as const };
    y += h + 2;
    return { ...p, pcb: at };
  });
  return { doc: { ...doc, parts, netlist }, changes };
}

/** Pads on the board for a part, and nets they carry: used for cross-highlighting both views. */
export function netsOfPart(doc: PcbDoc, partId: string) {
  return new Set(allPads(doc).filter((p) => p.partId === partId && p.net).map((p) => p.net!));
}
