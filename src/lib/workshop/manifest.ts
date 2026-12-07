// Assembly manifest: what a project needs before it can be built, worked out from the project itself.
// Custom parts are printed (or still to print, or changed since they were printed); electronics and
// fasteners come from the stock library (they are bought, not printed); dependencies come from the
// joints that attach one body to another.

import { STOCK_BY_ID, type StockBody } from "./catalog";
import type { PartDef } from "./cad";
import type { PrintRecord, WorkshopProject } from "./project";

export type Manifest = {
  printed: { part: PartDef; record: PrintRecord; placed: number }[];
  awaiting: { part: PartDef; reason: string; placed: number }[];
  bought: { stock: StockBody; count: number; kind: "electronics" | "fastener" }[];
  dependencies: string[];
  ready: boolean;
};

export function manifest(p: WorkshopProject): Manifest {
  const placed = (partId: string) => p.bodies.filter((b) => b.kind === "custom" && b.partId === partId).length;
  const printed: Manifest["printed"] = [], awaiting: Manifest["awaiting"] = [];
  for (const part of p.parts) {
    const prints = p.prints.filter((x) => x.partId === part.id).sort((a, b) => b.record.at - a.record.at);
    const current = prints.find((x) => x.revision === part.revision);
    if (current) printed.push({ part, record: current.record, placed: placed(part.id) });
    else awaiting.push({ part, reason: prints.length ? `changed since it was printed (printed revision ${prints[0].revision}, now revision ${part.revision})` : "not printed yet", placed: placed(part.id) });
  }
  const counts = new Map<string, number>();
  // Test objects are simulation props, not parts of the machine.
  for (const b of p.bodies) if (b.kind === "stock" && STOCK_BY_ID[b.stockId].category !== "Test objects") counts.set(b.stockId, (counts.get(b.stockId) ?? 0) + 1);
  const bought = [...counts].map(([id, count]) => ({ stock: STOCK_BY_ID[id], count, kind: STOCK_BY_ID[id].category === "Mechanical" ? "fastener" as const : "electronics" as const }));
  const name = (id: string) => p.bodies.find((b) => b.id === id)?.name ?? id;
  const dependencies = p.joints.map((j) => j.type === "fixed" ? `${name(j.child)} is fixed to ${name(j.parent)}` : `${name(j.child)} ${j.type === "revolute" ? "turns on" : "slides on"} ${name(j.parent)} (${j.name})`);
  return { printed, awaiting, bought, dependencies, ready: awaiting.length === 0 && p.parts.length > 0 };
}
