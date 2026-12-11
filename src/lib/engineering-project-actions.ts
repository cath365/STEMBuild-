"use server";

// Engineering projects saved to an account (Workshop projects for now). Every query is scoped to the
// signed-in owner: one learner can never list, read, overwrite or delete another learner's project,
// even by guessing an id.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { ACCOUNT_KIND, ACCOUNT_LIMITS, decideSave, prepareWorkshopSave } from "@/lib/workshop/account-save";
import { parseProject, type WorkshopProject } from "@/lib/workshop/project";

export type AccountProjectSummary = { id: string; docId: string; name: string; updatedAt: string; revision: number; parts: number; bodies: number };
export type AccountSaveResult =
  | { ok: true; id: string; revision: number; savedAt: string }
  | { ok: false; reason: "signed-out" | "invalid" | "too-large" | "conflict" | "limit"; message: string };

const idOk = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 48;
const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);

export async function listWorkshopProjects(): Promise<{ signedIn: boolean; projects: AccountProjectSummary[] }> {
  const user = await getCurrentUser();
  if (!user) return { signedIn: false, projects: [] };
  const rows = await db.engineeringProject.findMany({
    where: { ownerId: user.id, kind: ACCOUNT_KIND }, orderBy: { updatedAt: "desc" }, take: ACCOUNT_LIMITS.projects,
    select: { id: true, docId: true, name: true, updatedAt: true, revision: true, doc: true },
  });
  return {
    signedIn: true,
    projects: rows.map((r) => {
      const d = r.doc as { parts?: unknown; bodies?: unknown };
      return { id: r.id, docId: r.docId, name: r.name, updatedAt: r.updatedAt.toISOString(), revision: r.revision, parts: count(d?.parts), bodies: count(d?.bodies) };
    }),
  };
}

export async function loadWorkshopProject(id: string): Promise<{ ok: true; id: string; revision: number; project: WorkshopProject } | { ok: false; reason: "signed-out" | "not-found" }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out" };
  if (!idOk(id)) return { ok: false, reason: "not-found" };
  const row = await db.engineeringProject.findFirst({ where: { id, ownerId: user.id, kind: ACCOUNT_KIND } });
  const project = row ? parseProject(row.doc) : null;
  if (!row || !project) return { ok: false, reason: "not-found" };
  return { ok: true, id: row.id, revision: row.revision, project };
}

/**
 * Save a Workshop project to the account. The row is found by the project's own id, so one browser
 * project is one account project. `baseRevision` is the revision this browser last saw: a save never
 * overwrites changes made elsewhere since (see decideSave).
 */
export async function saveWorkshopProject(raw: string, baseRevision?: number): Promise<AccountSaveResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out", message: "Sign in to save projects to your account." };
  const prepared = prepareWorkshopSave(raw);
  if (!prepared.ok) return prepared;
  const { project } = prepared;
  const data = { name: project.name, doc: project as unknown as Prisma.InputJsonValue };
  const where = { ownerId_kind_docId: { ownerId: user.id, kind: ACCOUNT_KIND, docId: project.id } };

  const stored = await db.engineeringProject.findUnique({ where, select: { id: true, revision: true } });
  const decision = decideSave(stored, typeof baseRevision === "number" ? baseRevision : undefined);
  if (decision.action === "conflict") return { ok: false, reason: "conflict", message: decision.message };

  if (decision.action === "create") {
    if (await db.engineeringProject.count({ where: { ownerId: user.id, kind: ACCOUNT_KIND } }) >= ACCOUNT_LIMITS.projects) {
      return { ok: false, reason: "limit", message: `You can keep up to ${ACCOUNT_LIMITS.projects} Workshop projects in your account. Delete some first.` };
    }
    try {
      const created = await db.engineeringProject.create({ data: { ...data, ownerId: user.id, kind: ACCOUNT_KIND, docId: project.id } });
      return { ok: true, id: created.id, revision: created.revision, savedAt: created.updatedAt.toISOString() };
    } catch {
      // Another tab created it a moment ago (unique owner + kind + project id).
      return { ok: false, reason: "conflict", message: "This project was just saved from another tab. Open the account copy, or use Save a copy." };
    }
  }

  // Only the revision this browser saw is updated, so two tabs saving at once cannot both win.
  const result = await db.engineeringProject.updateMany({ where: { id: stored!.id, ownerId: user.id, revision: decision.revision }, data: { ...data, revision: { increment: 1 } } });
  if (result.count !== 1) return { ok: false, reason: "conflict", message: "This project was changed in another tab or device. Open the account copy, or use Save a copy to keep both." };
  const row = await db.engineeringProject.findFirst({ where: { id: stored!.id, ownerId: user.id }, select: { revision: true, updatedAt: true } });
  return { ok: true, id: stored!.id, revision: row!.revision, savedAt: row!.updatedAt.toISOString() };
}

export async function deleteWorkshopProject(id: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user || !idOk(id)) return { ok: false };
  const result = await db.engineeringProject.deleteMany({ where: { id, ownerId: user.id, kind: ACCOUNT_KIND } });
  return { ok: result.count === 1 };
}
