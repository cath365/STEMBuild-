"use server";

// Saved 3D Hardware Lab assemblies. Every query is scoped to the signed-in owner: nobody can read,
// overwrite or delete another user's assembly, even by guessing its id.

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { HW_LIMITS, parseHwDoc, type HwDoc } from "@/lib/hwlab/doc";
import { BOARD_BY_ID } from "@/lib/hwlab/boards";

export type HwProjectSummary = { id: string; name: string; boardId: string; board: string; updatedAt: string; parts: number };
export type HwSaveResult =
  | { ok: true; id: string; revision: number; savedAt: string }
  | { ok: false; reason: "signed-out" | "invalid" | "too-large" | "not-found" | "conflict" | "limit"; message: string };

const MAX_ASSEMBLIES = 200;

export async function listHwProjects(): Promise<{ signedIn: boolean; projects: HwProjectSummary[] }> {
  const user = await getCurrentUser();
  if (!user) return { signedIn: false, projects: [] };
  const rows = await db.hardwareAssembly.findMany({ where: { ownerId: user.id }, orderBy: { updatedAt: "desc" }, take: MAX_ASSEMBLIES, select: { id: true, name: true, boardId: true, updatedAt: true, doc: true } });
  return {
    signedIn: true,
    projects: rows.map((r) => {
      const doc = r.doc as { placements?: unknown[] };
      return { id: r.id, name: r.name, boardId: r.boardId, board: BOARD_BY_ID[r.boardId]?.short ?? r.boardId, updatedAt: r.updatedAt.toISOString(), parts: Array.isArray(doc?.placements) ? doc.placements.length : 0 };
    }),
  };
}

export async function loadHwProject(id: string): Promise<{ ok: true; id: string; revision: number; doc: HwDoc } | { ok: false; reason: "signed-out" | "not-found" }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out" };
  if (typeof id !== "string" || id.length > 40) return { ok: false, reason: "not-found" };
  const row = await db.hardwareAssembly.findFirst({ where: { id, ownerId: user.id } });
  const doc = row ? parseHwDoc(row.doc) : null;
  if (!row || !doc) return { ok: false, reason: "not-found" };
  return { ok: true, id: row.id, revision: row.revision, doc: { ...doc, name: row.name } };
}

/** Create (id = null) or update. `baseRevision` stops two tabs silently overwriting each other. */
export async function saveHwProject(id: string | null, rawDoc: unknown, baseRevision?: number): Promise<HwSaveResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out", message: "Sign in to save assemblies to your account. Your work is kept in this browser meanwhile." };
  const serialized = typeof rawDoc === "string" ? rawDoc : JSON.stringify(rawDoc ?? null);
  if (serialized.length > HW_LIMITS.bytes) return { ok: false, reason: "too-large", message: "This assembly is too large to save." };
  const doc = parseHwDoc(serialized);
  if (!doc) return { ok: false, reason: "invalid", message: "That is not a valid 3D Hardware Lab assembly." };
  const data = { name: doc.name, boardId: doc.boardId, doc: { ...doc, inputs: { ...doc.inputs, button: false } } };

  if (!id) {
    if (await db.hardwareAssembly.count({ where: { ownerId: user.id } }) >= MAX_ASSEMBLIES) return { ok: false, reason: "limit", message: `You can keep up to ${MAX_ASSEMBLIES} assemblies. Delete some first.` };
    const created = await db.hardwareAssembly.create({ data: { ...data, ownerId: user.id } });
    return { ok: true, id: created.id, revision: created.revision, savedAt: created.updatedAt.toISOString() };
  }
  if (typeof id !== "string" || id.length > 40) return { ok: false, reason: "not-found", message: "Assembly not found." };
  // The owner is part of the filter: an id that is not yours updates nothing.
  const result = await db.hardwareAssembly.updateMany({ where: { id, ownerId: user.id, ...(baseRevision ? { revision: baseRevision } : {}) }, data: { ...data, revision: { increment: 1 } } });
  if (result.count === 1) {
    const row = await db.hardwareAssembly.findFirst({ where: { id, ownerId: user.id }, select: { revision: true, updatedAt: true } });
    return { ok: true, id, revision: row!.revision, savedAt: row!.updatedAt.toISOString() };
  }
  const exists = await db.hardwareAssembly.findFirst({ where: { id, ownerId: user.id }, select: { id: true } });
  return exists
    ? { ok: false, reason: "conflict", message: "This assembly was changed in another tab or device. Reopen it before saving, or save a copy." }
    : { ok: false, reason: "not-found", message: "Assembly not found." };
}

export async function deleteHwProject(id: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user || typeof id !== "string" || id.length > 40) return { ok: false };
  const result = await db.hardwareAssembly.deleteMany({ where: { id, ownerId: user.id } });
  return { ok: result.count === 1 };
}
