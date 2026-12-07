"use client";

// "My Engineering Parts": parts a learner designs or prints, kept for every project on this device.
// (Account storage follows once its database table is approved.) Each entry keeps the editable CAD
// definition, its revision, how it was printed, and a small preview.

import type { PartDef } from "@/lib/workshop/cad";
import { cleanPart, cleanPrintRecord, type PrintRecord } from "@/lib/workshop/project";
import { readStoredValue, writeStoredValue } from "@/lib/use-stored-value";

export type { PrintRecord };
export type MyPart = { def: PartDef; savedAt: number; revisions: { revision: number; at: number }[]; printed?: PrintRecord; preview?: string };
const KEY = "stembuild-workshop-myparts-v1";
const MAX = 200;

export function loadMyParts(): MyPart[] {
  try {
    const list = JSON.parse(readStoredValue(KEY) ?? "[]") as unknown[];
    return (Array.isArray(list) ? list : []).flatMap((x) => {
      const m = x as Partial<MyPart>;
      const def = cleanPart(m.def);
      if (!def) return [];
      return [{ def, savedAt: Number(m.savedAt) || 0, revisions: Array.isArray(m.revisions) ? m.revisions.slice(-50).filter((r) => Number.isFinite(r?.revision)) : [], ...(cleanPrintRecord(m.printed) ? { printed: cleanPrintRecord(m.printed)! } : {}), ...(typeof m.preview === "string" && m.preview.startsWith("data:image/jpeg") && m.preview.length < 60_000 ? { preview: m.preview } : {}) }];
    }).slice(0, MAX);
  } catch { return []; }
}

export function saveMyPart(def: PartDef, extra: { printed?: PrintRecord; preview?: string } = {}): MyPart[] {
  const list = loadMyParts();
  const prev = list.find((m) => m.def.id === def.id);
  const entry: MyPart = {
    def: structuredClone(def), savedAt: Date.now(),
    revisions: [...(prev?.revisions ?? []), { revision: def.revision, at: Date.now() }].slice(-50),
    ...(extra.printed ?? prev?.printed ? { printed: extra.printed ?? prev!.printed } : {}),
    ...(extra.preview ?? prev?.preview ? { preview: extra.preview ?? prev!.preview } : {}),
  };
  const next = [entry, ...list.filter((m) => m.def.id !== def.id)].slice(0, MAX);
  writeStoredValue(KEY, JSON.stringify(next));
  return next;
}
