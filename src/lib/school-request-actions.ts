"use server";
import { localizeError } from "@/lib/i18n/form-errors";
import { actionLocale } from "@/lib/i18n/server";

// Schools register themselves; the whole-site administrator approves or turns down each request.
// Nothing (no school, no account) is created until approval, so a waiting request cannot reach any data.
// Decisions do not refresh the page: the card stays with its message (who to contact, on which number).
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { POLICIES, hitRateLimit, requestIp } from "@/lib/rate-limit";
import { audit, requirePlatformAdmin } from "@/lib/admin-scope";
import { validateNewPassword } from "@/lib/account-tokens";
import { readSchoolRequest } from "@/lib/school-requests";
import type { FormState } from "@/lib/account-actions";

const TAKEN = "This email already has a STEMBuild account. Sign in with it, or use a different email for this school.";

async function registerSchoolInEnglish(_: FormState, formData: FormData): Promise<FormState> {
  // A hidden field that people never see: bots that fill every box are thanked and ignored.
  if (String(formData.get("website") ?? "") !== "") redirect("/register-school?sent=1");
  const read = readSchoolRequest((k) => formData.get(k));
  if ("error" in read) return { error: read.error };
  const d = read.data;
  const problem = validateNewPassword(String(formData.get("password") ?? ""), String(formData.get("confirm") ?? ""), d.email);
  if (problem) return { error: problem };
  if (formData.get("authorised") !== "on") return { error: "Tick the box to confirm that the school has agreed to you registering it." };
  if (formData.get("privacy") !== "on") return { error: "Tick the box to confirm that you have read the Privacy page." };
  const limit = await hitRateLimit(POLICIES.schoolRequestsPerIp, await requestIp());
  if (!limit.allowed) return { error: limit.message };
  if (await db.user.findUnique({ where: { email: d.email } })) return { error: TAKEN };
  if (await db.schoolRequest.findFirst({ where: { email: d.email, status: "PENDING" } })) return { error: "A request with this email is already waiting. Sign in with this email and password to see where it stands." };
  const passwordHash = await hashPassword(String(formData.get("password")));
  const request = await db.schoolRequest.create({ data: { ...d, passwordHash } });
  await audit(null, "school.request", { targetLabel: `${d.schoolName}, ${d.town} (${d.country})`, details: { requestId: request.id } });
  redirect("/register-school?sent=1");
}

async function pending(id: string) {
  const r = await db.schoolRequest.findUnique({ where: { id } });
  return r && r.status === "PENDING" ? r : null;
}

/** Approve: create the school (or use an existing one) and the person's school-administrator account. */
export async function approveSchoolRequest(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const r = await pending(id);
  if (!r) return { error: "This request has already been decided. Refresh the page." };
  const into = String(formData.get("schoolId") ?? "");
  const result = await db.$transaction(async (tx) => {
    if (await tx.user.findUnique({ where: { email: r.email } })) return "taken" as const;
    const school = into
      ? await tx.school.findUnique({ where: { id: into } })
      : await tx.school.create({ data: { name: r.schoolName, slug: `${r.schoolName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "school"}-${Date.now().toString(36)}`, country: r.country, town: r.town, language: r.language, timeZone: r.timeZone } });
    if (!school) return "gone" as const;
    const admin = await tx.user.create({ data: { displayName: r.contactName, email: r.email, passwordHash: r.passwordHash!, role: "ADMIN", schoolId: school.id } });
    // Only one decision can win: the update fails if someone else decided first.
    const done = await tx.schoolRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: "APPROVED", passwordHash: null, decidedById: user.id, decidedAt: new Date(), schoolId: school.id } });
    if (done.count !== 1) throw new Error("already decided");
    return { school, admin };
  }).catch((e: unknown) => (e instanceof Error && e.message === "already decided" ? "decided" as const : Promise.reject(e)));
  if (result === "taken") return { error: `${r.email} already has an account, so a new one cannot be made. Turn the request down, or give that account the administrator role from the Users page.` };
  if (result === "gone") return { error: "That school no longer exists. Refresh the page and choose again." };
  if (result === "decided") return { error: "This request has already been decided. Refresh the page." };
  await audit(user.id, "school.approve", { targetUserId: result.admin.id, targetLabel: `${r.contactName} <${r.email}>, ${result.school.name}`, schoolId: result.school.id });
  return { message: `Approved. ${r.contactName} can now sign in as the administrator of ${result.school.name}. Let them know on ${r.phone}.` };
}

export async function declineSchoolRequest(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const note = String(formData.get("note") ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  if (note.length < 3) return { error: "Write a short reason. The person sees it when they try to sign in." };
  const r = await pending(id);
  if (!r) return { error: "This request has already been decided. Refresh the page." };
  // The password hash stays until the request is deleted, so only the person can read the reason.
  const done = await db.schoolRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: "DECLINED", decisionNote: note, decidedById: user.id, decidedAt: new Date() } });
  if (done.count !== 1) return { error: "This request has already been decided. Refresh the page." };
  await audit(user.id, "school.decline", { targetLabel: `${r.schoolName}, ${r.town} (${r.country}): ${note}` });
  return { message: `Turned down. ${r.contactName} will see your reason when they try to sign in.` };
}


/** The same action, with its message in the visitor's language. */
export async function registerSchool(state: FormState, formData: FormData): Promise<FormState> {
  const result = await registerSchoolInEnglish(state, formData);
  return result.error ? { ...result, error: localizeError(result.error, await actionLocale()) } : result;
}
