// Two kinds of administrator: a whole-site administrator (no school) manages everything; a school
// administrator (an ADMIN account linked to a school) manages only that school's people and classes.
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";

export type AdminScope = { user: Awaited<ReturnType<typeof requireRole>>; platform: boolean; schoolId: string | null };

export async function requireAdmin(): Promise<AdminScope> {
  const user = await requireRole("ADMIN");
  return { user, platform: !user.schoolId, schoolId: user.schoolId };
}

/** Shared curriculum, hardware and assessment content: whole-site administrators only. */
export async function requirePlatformAdmin(): Promise<AdminScope> {
  const scope = await requireAdmin();
  if (!scope.platform) redirect("/dashboard/admin?only=platform");
  return scope;
}

/** Users an administrator may see and manage. */
export function userWhere(scope: AdminScope): Prisma.UserWhereInput {
  return scope.platform ? {} : { schoolId: scope.schoolId };
}

export function canManageUser(scope: AdminScope, target: { schoolId: string | null }) {
  return scope.platform || (target.schoolId !== null && target.schoolId === scope.schoolId);
}

/** Records an account action. Never throws: logging must not block the action itself. */
export async function audit(actorId: string | null, action: string, opts: { targetUserId?: string | null; targetLabel?: string | null; schoolId?: string | null; details?: Prisma.InputJsonValue } = {}) {
  try {
    await db.auditLog.create({ data: { actorId, action, targetUserId: opts.targetUserId ?? null, targetLabel: opts.targetLabel ?? null, schoolId: opts.schoolId ?? null, details: opts.details } });
  } catch { /* the action has already happened; a missing log line must not undo it */ }
}

export const AUDIT_LABEL: Record<string, string> = {
  "user.create": "created an account",
  "user.import": "imported accounts",
  "user.update": "edited an account",
  "user.delete": "deleted an account",
  "user.disable": "disabled an account",
  "user.enable": "re-enabled an account",
  "user.export": "exported an account's data",
  "pupils.create": "made pupil accounts from a class list",
  "pupil.password": "gave a pupil a new password",
  "self.export": "downloaded their own data",
  "self.delete": "deleted their own account",
  "invite.create": "created a teacher invitation",
  "invite.revoke": "cancelled a teacher invitation",
  "reset.create": "created a password reset link",
  "school.create": "added a school",
  "school.request": "asked to register a school",
  "school.approve": "approved a school",
  "school.decline": "turned down a school request",
  "content.hide": "hid an activity",
  "content.show": "made an activity available again",
  "classes.transfer": "moved classes to another teacher",
  "article.create": "started an article",
  "article.edit": "edited an article",
  "article.correct": "corrected a published article",
  "article.submit": "sent an article to review",
  "article.return": "returned an article to draft",
  "article.approve": "checked the facts of an article and approved it",
  "article.publish": "published an article",
  "article.unpublish": "took an article down",
  "article.archive": "archived an article",
  "article.restore": "restored an article as a draft",
  "article.feature": "featured an article",
  "article.unfeature": "stopped featuring an article",
  "article.delete": "deleted an article",
};
