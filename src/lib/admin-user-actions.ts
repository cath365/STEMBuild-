"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { joinCodeCandidates, newToken, validateDisplayName } from "@/lib/account-tokens";
import { audit, canManageUser, requireAdmin } from "@/lib/admin-scope";
import { parseImport } from "@/lib/csv-import";
import { findActivity, type ActivityKind } from "@/lib/activities";
import type { FormState } from "@/lib/account-actions";

const WELCOME_TTL_MS = 14 * 24 * 60 * 60 * 1000;   // imported people have two weeks to set a password

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https")}://${host}`;
}

export type ImportResult = { name: string; email: string; role: string; status: "created" | "exists" | "error"; detail: string; link?: string };
export type ImportState = { error?: string; results?: ImportResult[]; skipped?: { line: number; message: string }[] };

/**
 * Creates accounts from a class list. Each new person gets a single-use "set your password" link
 * (valid for 14 days) instead of a shared password; their account cannot be signed into until then.
 */
export async function importUsers(_: ImportState, formData: FormData): Promise<ImportState> {
  const scope = await requireAdmin();
  const { rows, errors } = parseImport(String(formData.get("list") ?? ""));
  if (!rows.length) return { error: errors[0]?.message ?? "No people found in the list.", skipped: errors };
  const schoolId = scope.platform ? String(formData.get("schoolId") ?? "") || null : scope.schoolId;
  if (schoolId && !(await db.school.findUnique({ where: { id: schoolId } }))) return { error: "That school no longer exists." };
  const defaultClassId = String(formData.get("classroomId") ?? "") || null;
  const classes = await db.classroom.findMany({ where: scope.platform ? {} : { schoolId: scope.schoolId }, select: { id: true, joinCode: true, schoolId: true, name: true } });
  const classFor = (code: string | null) => {
    if (!code) return classes.find((c) => c.id === defaultClassId) ?? null;
    const candidates = joinCodeCandidates(code);
    return classes.find((c) => candidates.includes(c.joinCode)) ?? null;
  };
  const base = await origin();
  const existing = new Set((await db.user.findMany({ where: { email: { in: rows.map((r) => r.email) } }, select: { email: true } })).map((u) => u.email));
  const results: ImportResult[] = [];
  for (const row of rows) {
    if (existing.has(row.email)) { results.push({ name: row.name, email: row.email, role: row.role, status: "exists", detail: "Already has an account: not changed." }); continue; }
    const classroom = classFor(row.classCode);
    if (row.classCode && !classroom) { results.push({ name: row.name, email: row.email, role: row.role, status: "error", detail: `Class code ${row.classCode} not found${scope.platform ? "" : " in your school"}.` }); continue; }
    const { token, hash } = newToken();
    try {
      await db.$transaction(async (tx) => {
        // "unset$…" is not a password hash, so nobody can sign in until the link is used.
        const user = await tx.user.create({ data: { displayName: row.name, email: row.email, role: row.role, schoolId, passwordHash: `unset$${randomBytes(16).toString("hex")}` } });
        await tx.accountToken.create({ data: { kind: "PASSWORD_RESET", tokenHash: hash, userId: user.id, createdById: scope.user.id, expiresAt: new Date(Date.now() + WELCOME_TTL_MS) } });
        if (classroom && row.role === "STUDENT") await tx.classEnrollment.create({ data: { classroomId: classroom.id, studentId: user.id, status: "ACTIVE" } });
      });
      results.push({ name: row.name, email: row.email, role: row.role, status: "created", detail: classroom && row.role === "STUDENT" ? `Added to ${classroom.name}.` : "Created.", link: `${base}/reset/${token}` });
    } catch {
      results.push({ name: row.name, email: row.email, role: row.role, status: "error", detail: "Could not be created (the email may have just been used)." });
    }
  }
  const created = results.filter((r) => r.status === "created").length;
  await audit(scope.user.id, "user.import", { schoolId, targetLabel: `${created} account${created === 1 ? "" : "s"}`, details: { created, existing: results.filter((r) => r.status === "exists").length, failed: results.filter((r) => r.status === "error").length + errors.length } });
  revalidatePath("/dashboard/admin/users");
  return { results, skipped: errors };
}

async function managedUser(userId: string) {
  const scope = await requireAdmin();
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || !canManageUser(scope, user)) throw new Error("User not found.");
  return { scope, user };
}

/** Change a person's name, role or (whole-site administrators only) school. */
export async function updateUser(userId: string, _: FormState, formData: FormData): Promise<FormState> {
  const { scope, user } = await managedUser(userId);
  const name = validateDisplayName(String(formData.get("displayName") ?? ""));
  if ("error" in name) return { error: name.error };
  const role = String(formData.get("role") ?? user.role) as "STUDENT" | "TEACHER" | "ADMIN";
  if (!["STUDENT", "TEACHER", "ADMIN"].includes(role)) return { error: "Choose a role." };
  const schoolId = scope.platform ? String(formData.get("schoolId") ?? "") || null : user.schoolId;
  if (user.id === scope.user.id && (role !== user.role || schoolId !== user.schoolId)) return { error: "You cannot change your own role or school. Ask another whole-site administrator." };
  if (schoolId && !(await db.school.findUnique({ where: { id: schoolId } }))) return { error: "That school no longer exists." };
  if (user.role === "TEACHER" && role !== "TEACHER" && (await db.classroom.count({ where: { teacherId: user.id } }))) return { error: "This teacher still has classes. Move the classes to another teacher first (below)." };
  const changes: Record<string, string | null> = {};
  if (name.value !== user.displayName) changes.name = name.value;
  if (role !== user.role) changes.role = role;
  if (schoolId !== user.schoolId) changes.school = schoolId;
  await db.user.update({ where: { id: user.id }, data: { displayName: name.value, role, schoolId } });
  if (changes.role || changes.school) await db.session.deleteMany({ where: { userId: user.id } });   // new permissions apply at next sign-in
  await audit(scope.user.id, "user.update", { targetUserId: user.id, targetLabel: `${name.value} <${user.email}>`, schoolId: schoolId ?? user.schoolId, details: changes });
  revalidatePath(`/dashboard/admin/users/${user.id}`);
  revalidatePath("/dashboard/admin/users");
  return { message: Object.keys(changes).length ? "Saved." : "Nothing changed." };
}

/** Move all of a teacher's classes to another teacher (needed before a teacher can be deleted). */
export async function transferClasses(userId: string, _: FormState, formData: FormData): Promise<FormState> {
  const { scope, user } = await managedUser(userId);
  const target = await db.user.findUnique({ where: { id: String(formData.get("toTeacherId") ?? "") } });
  if (!target || target.role !== "TEACHER" || target.id === user.id || !canManageUser(scope, target)) return { error: "Choose another teacher." };
  const moved = await db.classroom.updateMany({ where: { teacherId: user.id }, data: { teacherId: target.id } });
  await audit(scope.user.id, "classes.transfer", { targetUserId: user.id, targetLabel: `${moved.count} class${moved.count === 1 ? "" : "es"} to ${target.displayName}`, schoolId: user.schoolId });
  revalidatePath(`/dashboard/admin/users/${user.id}`);
  return { message: `${moved.count} class${moved.count === 1 ? "" : "es"} moved to ${target.displayName}.` };
}

/**
 * Permanently deletes an account and everything personal attached to it (progress, submissions,
 * sessions). Accounts that carry records others rely on (classes, marked work, assignments) must be
 * disabled instead, or have their classes moved first.
 */
export async function deleteUser(userId: string, _: FormState, formData: FormData): Promise<FormState> {
  const { scope, user } = await managedUser(userId);
  if (String(formData.get("confirm") ?? "").trim() !== "DELETE") return { error: 'Type DELETE in capitals to confirm.' };
  if (user.id === scope.user.id) return { error: "You cannot delete your own account." };
  if (user.role === "ADMIN" && !user.schoolId && (await db.user.count({ where: { role: "ADMIN", schoolId: null, isActive: true } })) <= 1) return { error: "This is the last whole-site administrator; it cannot be deleted." };
  if (await db.classroom.count({ where: { teacherId: user.id } })) return { error: "This teacher still has classes. Move them to another teacher first." };
  try {
    await db.user.delete({ where: { id: user.id } });
  } catch {
    return { error: "This account is linked to records that must be kept (for example work it marked or assigned). Disable the account instead." };
  }
  await audit(scope.user.id, "user.delete", { targetLabel: `${user.displayName} <${user.email}>`, schoolId: user.schoolId, details: { role: user.role } });
  revalidatePath("/dashboard/admin/users");
  redirect("/dashboard/admin/users?deleted=1");
}

/** Cancel a teacher invitation that has not been used yet. */
export async function revokeInvite(tokenId: string) {
  const scope = await requireAdmin();
  const invite = await db.accountToken.findUnique({ where: { id: tokenId } });
  if (!invite || invite.kind !== "TEACHER_INVITE" || invite.usedAt || (!scope.platform && invite.schoolId !== scope.schoolId)) throw new Error("Invitation not found.");
  await db.accountToken.delete({ where: { id: invite.id } });
  await audit(scope.user.id, "invite.revoke", { targetLabel: invite.email ?? "open invitation", schoolId: invite.schoolId });
  revalidatePath("/dashboard/admin/users");
}

/** Hide or show an activity in teachers' assignment lists: for this school, or (whole-site) everywhere. */
export async function setActivityHidden(kind: ActivityKind, ref: string, hidden: boolean) {
  const scope = await requireAdmin();
  if (!findActivity(kind, ref)) throw new Error("Unknown activity.");
  const schoolId = scope.platform ? null : scope.schoolId;
  const existing = await db.hiddenActivity.findFirst({ where: { schoolId, kind, ref } });
  if (hidden && !existing) await db.hiddenActivity.create({ data: { schoolId, kind, ref } });
  if (!hidden && existing) await db.hiddenActivity.delete({ where: { id: existing.id } });
  await audit(scope.user.id, hidden ? "content.hide" : "content.show", { targetLabel: findActivity(kind, ref)!.title, schoolId });
  revalidatePath("/dashboard/admin/content");
}
