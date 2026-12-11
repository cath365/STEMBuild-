"use server";

// Engineering projects saved to an account: one table for every lab, by `kind` (see engineering-kinds).
// Every query is scoped to the signed-in owner: one learner can never list, read, overwrite or delete
// another learner's project, even by guessing an id. Teachers' read-only access to their students'
// projects goes through the one rule in engineering-access.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { VERSION_LIMIT, decideSave, versionsToPrune, type VersionSummary } from "@/lib/workshop/account-save";
import { KINDS, isKind, prepareDoc } from "@/lib/engineering-kinds";
import { reviewableByTeacher } from "@/lib/engineering-access";

export type AccountProjectSummary = { id: string; docId: string; name: string; updatedAt: string; revision: number; summary: VersionSummary };
export type AccountSaveResult =
  | { ok: true; id: string; revision: number; savedAt: string }
  | { ok: false; reason: "signed-out" | "invalid" | "too-large" | "conflict" | "limit"; message: string };
export type AccountVersion = { id: string; revision: number; note: string; createdAt: string; summary: VersionSummary };
/** A stored document, checked again by its kind's validator on the way out. */
export type AccountDoc = { ok: true; id: string; docId: string; revision: number; doc: object } | { ok: false; reason: "signed-out" | "not-found" };

const idOk = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 48;
const CONFLICT = "This project was changed in another tab or device. Open the account copy, or use Save a copy to keep both.";

export async function listAccountProjects(kind: string): Promise<{ signedIn: boolean; projects: AccountProjectSummary[] }> {
  const user = await getCurrentUser();
  if (!user) return { signedIn: false, projects: [] };
  if (!isKind(kind)) return { signedIn: true, projects: [] };
  const rows = await db.engineeringProject.findMany({
    where: { ownerId: user.id, kind }, orderBy: { updatedAt: "desc" }, take: KINDS[kind].limit,
    select: { id: true, docId: true, name: true, updatedAt: true, revision: true, doc: true },
  });
  return { signedIn: true, projects: rows.map((r) => ({ id: r.id, docId: r.docId, name: r.name, updatedAt: r.updatedAt.toISOString(), revision: r.revision, summary: KINDS[kind].summarize(r.doc) })) };
}

export async function loadAccountProject(kind: string, id: string): Promise<AccountDoc> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out" };
  if (!isKind(kind) || !idOk(id)) return { ok: false, reason: "not-found" };
  const row = await db.engineeringProject.findFirst({ where: { id, ownerId: user.id, kind } });
  const parsed = row ? KINDS[kind].parse(row.doc) : null;
  if (!row || !parsed) return { ok: false, reason: "not-found" };
  return { ok: true, id: row.id, docId: parsed.docId, revision: row.revision, doc: parsed.doc };
}

/**
 * Save a document to the account. The row is found by the document's own id, so one browser project
 * is one account project. `baseRevision` is the revision this browser last saw: a save never
 * overwrites changes made elsewhere since (see decideSave). `snapshotNote` (a manual save) keeps a version.
 */
export async function saveAccountProject(kind: string, raw: string, baseRevision?: number, snapshotNote?: string): Promise<AccountSaveResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out", message: "Sign in to save projects to your account." };
  if (!isKind(kind)) return { ok: false, reason: "invalid", message: "This kind of project cannot be saved to an account yet." };
  const prepared = prepareDoc(kind, raw);
  if (!prepared.ok) return prepared;
  const { docId, name, doc: parsed } = prepared.parsed;
  const doc = parsed as Prisma.InputJsonValue;
  const where = { ownerId_kind_docId: { ownerId: user.id, kind, docId } };

  const stored = await db.engineeringProject.findUnique({ where, select: { id: true, revision: true } });
  const decision = decideSave(stored, typeof baseRevision === "number" ? baseRevision : undefined);
  if (decision.action === "conflict") return { ok: false, reason: "conflict", message: decision.message };

  if (decision.action === "create") {
    const limit = KINDS[kind].limit;
    if (await db.engineeringProject.count({ where: { ownerId: user.id, kind } }) >= limit) {
      return { ok: false, reason: "limit", message: `You can keep up to ${limit} ${KINDS[kind].label} projects in your account. Delete some first.` };
    }
    try {
      const created = await db.engineeringProject.create({ data: { name, doc, ownerId: user.id, kind, docId } });
      await takeSnapshot(created.id, created.revision, name, doc, "First saved to the account");
      return { ok: true, id: created.id, revision: created.revision, savedAt: created.updatedAt.toISOString() };
    } catch {
      // Another tab created it a moment ago (unique owner + kind + document id).
      return { ok: false, reason: "conflict", message: "This project was just saved from another tab. Open the account copy, or use Save a copy." };
    }
  }

  // Only the revision this browser saw is updated, so two tabs saving at once cannot both win.
  const result = await db.engineeringProject.updateMany({ where: { id: stored!.id, ownerId: user.id, revision: decision.revision }, data: { name, doc, revision: { increment: 1 } } });
  if (result.count !== 1) return { ok: false, reason: "conflict", message: CONFLICT };
  const row = await db.engineeringProject.findFirst({ where: { id: stored!.id, ownerId: user.id }, select: { revision: true, updatedAt: true } });
  // A manual save keeps a version; autosaves do not (they would push older versions out within minutes).
  if (snapshotNote) await takeSnapshot(stored!.id, row!.revision, name, doc, snapshotNote.slice(0, 120));
  return { ok: true, id: stored!.id, revision: row!.revision, savedAt: row!.updatedAt.toISOString() };
}

export async function deleteAccountProject(kind: string, id: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user || !isKind(kind) || !idOk(id)) return { ok: false };
  const result = await db.engineeringProject.deleteMany({ where: { id, ownerId: user.id, kind } });
  return { ok: result.count === 1 };
}

/** Store a version of a project, then delete the oldest beyond the limit. Callers have checked ownership. */
async function takeSnapshot(projectId: string, revision: number, name: string, doc: Prisma.InputJsonValue, note: string) {
  await db.engineeringProjectVersion.create({ data: { projectId, revision, name, doc, note } });
  const all = await db.engineeringProjectVersion.findMany({ where: { projectId }, select: { id: true, createdAt: true } });
  const old = versionsToPrune(all);
  if (old.length) await db.engineeringProjectVersion.deleteMany({ where: { id: { in: old }, projectId } });
}

/** The saved versions of one of the signed-in user's projects, newest first. */
export async function listAccountVersions(kind: string, projectId: string): Promise<{ ok: true; versions: AccountVersion[] } | { ok: false; reason: "signed-out" | "not-found" }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out" };
  if (!isKind(kind) || !idOk(projectId)) return { ok: false, reason: "not-found" };
  const owned = await db.engineeringProject.findFirst({ where: { id: projectId, ownerId: user.id, kind }, select: { id: true } });
  if (!owned) return { ok: false, reason: "not-found" };
  const rows = await db.engineeringProjectVersion.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: VERSION_LIMIT });
  return { ok: true, versions: rows.map((v) => ({ id: v.id, revision: v.revision, note: v.note, createdAt: v.createdAt.toISOString(), summary: KINDS[kind].summarize(v.doc) })) };
}

/**
 * Make a saved version the current project. The current state is kept as a version first, so a
 * restore can always be undone. Like a save, it never overwrites changes this browser has not seen.
 */
export async function restoreAccountVersion(kind: string, projectId: string, versionId: string, baseRevision: number): Promise<{ ok: true; id: string; revision: number; doc: object } | { ok: false; reason: "signed-out" | "not-found" | "conflict"; message: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out", message: "Sign in to restore versions." };
  const gone = { ok: false as const, reason: "not-found" as const, message: "That version is no longer available." };
  if (!isKind(kind) || !idOk(projectId) || !idOk(versionId)) return gone;
  const current = await db.engineeringProject.findFirst({ where: { id: projectId, ownerId: user.id, kind } });
  const version = current ? await db.engineeringProjectVersion.findFirst({ where: { id: versionId, projectId } }) : null;
  const restored = version ? KINDS[kind].parse(version.doc) : null;
  // The version must be of the same document (a restore never swaps in another project).
  if (!current || !version || !restored || restored.docId !== current.docId) return gone;
  const conflict = { ok: false as const, reason: "conflict" as const, message: "This project was changed in another tab or device. Open the account copy first, then restore." };
  if (current.revision !== baseRevision) return conflict;

  await takeSnapshot(current.id, current.revision, current.name, current.doc as Prisma.InputJsonValue, `Before restoring the version from ${version.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC`);
  const result = await db.engineeringProject.updateMany({ where: { id: current.id, ownerId: user.id, revision: baseRevision }, data: { name: restored.name, doc: restored.doc as Prisma.InputJsonValue, revision: { increment: 1 } } });
  if (result.count !== 1) return conflict;
  return { ok: true, id: current.id, revision: baseRevision + 1, doc: restored.doc };
}

/**
 * A student's Workshop project, for their teacher to view read-only (see reviewableByTeacher). Nothing
 * is written: the Workshop keeps the copy in memory and offers no account save while reviewing.
 */
export async function loadWorkshopProjectForReview(id: string): Promise<{ ok: true; doc: object; student: string; updatedAt: string; revision: number } | { ok: false; message: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Sign in to view your students' projects." };
  if (user.role !== "TEACHER" || !idOk(id)) return { ok: false, message: "You cannot view this project." };
  const row = await db.engineeringProject.findFirst({
    where: { id, kind: "workshop", ...reviewableByTeacher(user.id) },
    select: { doc: true, revision: true, updatedAt: true, owner: { select: { displayName: true } } },
  });
  const parsed = row ? KINDS.workshop.parse(row.doc) : null;
  if (!row || !parsed) return { ok: false, message: "You cannot view this project. It may have been deleted, or the student is no longer in one of your classes." };
  return { ok: true, doc: parsed.doc, student: row.owner.displayName, updatedAt: row.updatedAt.toISOString(), revision: row.revision };
}
