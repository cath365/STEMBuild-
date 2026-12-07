"use server";

// Saved Maker Studio projects. Every query is scoped to the signed-in owner: one learner can
// never read, overwrite or delete another learner's circuits, even by guessing an id.

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { DOC_LIMITS, parseDoc } from "@/lib/studio/doc";
import type { StudioDoc } from "@/lib/studio/circuit";

export type ProjectSummary = { id: string; name: string; updatedAt: string; parts: number; wires: number };
export type SaveResult =
  | { ok: true; id: string; revision: number; savedAt: string }
  | { ok: false; reason: "signed-out" | "invalid" | "too-large" | "not-found" | "conflict" | "limit"; message: string };

const MAX_PROJECTS = 200;

function cleanName(name: unknown) {
  const n = typeof name === "string" ? name.trim().replace(/\s+/g, " ").slice(0, DOC_LIMITS.name) : "";
  return n || "Untitled circuit";
}

export async function listStudioProjects(): Promise<{ signedIn: boolean; projects: ProjectSummary[] }> {
  const user = await getCurrentUser();
  if (!user) return { signedIn: false, projects: [] };
  const rows = await db.studioProject.findMany({ where: { ownerId: user.id }, orderBy: { updatedAt: "desc" }, take: MAX_PROJECTS, select: { id: true, name: true, updatedAt: true, doc: true } });
  return {
    signedIn: true,
    projects: rows.map((r) => {
      const doc = r.doc as { parts?: unknown[]; wires?: unknown[] };
      return { id: r.id, name: r.name, updatedAt: r.updatedAt.toISOString(), parts: Array.isArray(doc?.parts) ? doc.parts.length : 0, wires: Array.isArray(doc?.wires) ? doc.wires.length : 0 };
    }),
  };
}

export async function loadStudioProject(id: string): Promise<{ ok: true; id: string; name: string; revision: number; doc: StudioDoc } | { ok: false; reason: "signed-out" | "not-found" }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out" };
  if (typeof id !== "string" || id.length > 40) return { ok: false, reason: "not-found" };
  const row = await db.studioProject.findFirst({ where: { id, ownerId: user.id } });
  const doc = row ? parseDoc(row.doc) : null;
  if (!row || !doc) return { ok: false, reason: "not-found" };
  return { ok: true, id: row.id, name: row.name, revision: row.revision, doc };
}

/**
 * Create (id = null) or update a project. `baseRevision` guards against two tabs overwriting each
 * other: if the stored revision moved on, the save is refused with "conflict".
 */
export async function saveStudioProject(id: string | null, name: string, rawDoc: unknown, baseRevision?: number): Promise<SaveResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out", message: "Sign in to save projects to your account." };
  const serialized = typeof rawDoc === "string" ? rawDoc : JSON.stringify(rawDoc ?? null);
  if (serialized.length > DOC_LIMITS.bytes) return { ok: false, reason: "too-large", message: "This project is too large to save." };
  const doc = parseDoc(serialized);
  if (!doc) return { ok: false, reason: "invalid", message: "That is not a valid Maker Studio project." };
  const title = cleanName(name);
  const data = { name: title, doc: { ...doc, name: title } };

  if (!id) {
    if (await db.studioProject.count({ where: { ownerId: user.id } }) >= MAX_PROJECTS) return { ok: false, reason: "limit", message: `You can keep up to ${MAX_PROJECTS} projects. Delete some first.` };
    const created = await db.studioProject.create({ data: { ...data, ownerId: user.id } });
    return { ok: true, id: created.id, revision: created.revision, savedAt: created.updatedAt.toISOString() };
  }
  // updateMany with the owner in the filter: updates nothing (instead of someone else's row) if the id is not yours.
  const where = { id, ownerId: user.id, ...(baseRevision ? { revision: baseRevision } : {}) };
  const result = await db.studioProject.updateMany({ where, data: { ...data, revision: { increment: 1 } } });
  if (result.count === 1) {
    const row = await db.studioProject.findFirst({ where: { id, ownerId: user.id }, select: { revision: true, updatedAt: true } });
    return { ok: true, id, revision: row!.revision, savedAt: row!.updatedAt.toISOString() };
  }
  const exists = await db.studioProject.findFirst({ where: { id, ownerId: user.id }, select: { id: true } });
  return exists
    ? { ok: false, reason: "conflict", message: "This project was changed in another tab or device. Reload it before saving, or save a copy." }
    : { ok: false, reason: "not-found", message: "Project not found." };
}

export async function deleteStudioProject(id: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user || typeof id !== "string") return { ok: false };
  const result = await db.studioProject.deleteMany({ where: { id, ownerId: user.id } });
  return { ok: result.count === 1 };
}
