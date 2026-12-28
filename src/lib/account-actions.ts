"use server";
import { localizeError } from "@/lib/i18n/form-errors";
import { actionLocale } from "@/lib/i18n/server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { createSession, getCurrentUser, requireRole } from "@/lib/session";
import { setupIsOpen } from "@/lib/setup";
import { POLICIES, hitRateLimit, peekRateLimit, requestIp } from "@/lib/rate-limit";
import { audit, canManageUser, requireAdmin } from "@/lib/admin-scope";
import { parseClassList, pupilEmail, pupilPassword, uniqueUsername, usernameBase } from "@/lib/pupil-accounts";
import { INVITE_TTL_MS, RESET_TTL_MS, hashToken, joinCodeCandidates, newJoinCode, newToken, tokenStatus, validateDisplayName, validateEmail, validateNewPassword } from "@/lib/account-tokens";

export type FormState = { error?: string; link?: string; message?: string };

const BAD_CODE = "That class code is not valid, or the class is not accepting new learners. Check the code with your teacher.";

async function siteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

// ---------- Students: join a class with its code ----------

async function joinWithCodeInEnglish(_: FormState, formData: FormData): Promise<FormState> {
  const ip = await requestIp();
  const guesses = await peekRateLimit(POLICIES.joinCodeFailuresPerIp, ip);
  if (!guesses.allowed) return { error: guesses.message };
  const candidates = joinCodeCandidates(String(formData.get("code") ?? ""));
  const classroom = candidates.length ? await db.classroom.findFirst({ where: { joinCode: { in: candidates } } }) : null;
  if (!classroom || !classroom.joinOpen) {
    await hitRateLimit(POLICIES.joinCodeFailuresPerIp, ip);
    return { error: BAD_CODE };
  }

  const current = await getCurrentUser();
  if (current) {
    if (current.role !== "STUDENT") return { error: "Only student accounts can join a class with a code." };
    if (classroom.schoolId && current.schoolId && classroom.schoolId !== current.schoolId) return { error: "This class belongs to a different school from your account. Ask your teacher to check the code." };
    await db.classEnrollment.upsert({
      where: { classroomId_studentId: { classroomId: classroom.id, studentId: current.id } },
      create: { classroomId: classroom.id, studentId: current.id, status: "ACTIVE" },
      update: { status: "ACTIVE" },
    });
    revalidatePath("/dashboard/student");
    redirect("/dashboard/student");
  }

  const name = validateDisplayName(String(formData.get("displayName") ?? ""));
  if ("error" in name) return { error: name.error };
  const email = validateEmail(String(formData.get("email") ?? ""));
  if ("error" in email) return { error: email.error };
  const password = String(formData.get("password") ?? "");
  const problem = validateNewPassword(password, String(formData.get("confirm") ?? ""), email.value);
  if (problem) return { error: problem };
  if (await db.user.findUnique({ where: { email: email.value } })) return { error: "An account already uses this email. Sign in first, then join the class from your dashboard." };
  const signups = await hitRateLimit(POLICIES.signupsPerIp, ip);
  if (!signups.allowed) return { error: signups.message };

  const passwordHash = await hashPassword(password);
  const student = await db.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { displayName: name.value, email: email.value, passwordHash, role: "STUDENT", schoolId: classroom.schoolId } });
    await tx.classEnrollment.create({ data: { classroomId: classroom.id, studentId: user.id, status: "ACTIVE" } });
    return user;
  });
  await createSession(student.id);
  redirect("/dashboard/student");
}

// ---------- Teachers: manage their class code and student resets ----------

async function ownClass(classroomId: string) {
  const teacher = await requireRole("TEACHER");
  const classroom = await db.classroom.findUnique({ where: { id: classroomId } });
  if (!classroom || classroom.teacherId !== teacher.id) throw new Error("Class not found.");
  return { teacher, classroom };
}

export async function regenerateJoinCode(classroomId: string) {
  await ownClass(classroomId);
  for (let attempt = 0; attempt < 5; attempt++) {
    try { await db.classroom.update({ where: { id: classroomId }, data: { joinCode: newJoinCode() } }); break; } catch (error) { if (attempt === 4) throw error; }
  }
  revalidatePath(`/dashboard/teacher/classes/${classroomId}`);
}

export async function setJoinOpen(classroomId: string, open: boolean) {
  await ownClass(classroomId);
  await db.classroom.update({ where: { id: classroomId }, data: { joinOpen: open } });
  revalidatePath(`/dashboard/teacher/classes/${classroomId}`);
}

async function issueResetLink(userId: string, createdById: string) {
  const { token, hash } = newToken();
  await db.$transaction([
    db.accountToken.deleteMany({ where: { userId, kind: "PASSWORD_RESET", usedAt: null } }),
    db.accountToken.create({ data: { kind: "PASSWORD_RESET", tokenHash: hash, userId, createdById, expiresAt: new Date(Date.now() + RESET_TTL_MS) } }),
  ]);
  return `${await siteOrigin()}/reset/${token}`;
}

export async function createStudentResetLink(classroomId: string, studentId: string, _: FormState): Promise<FormState> {
  const { teacher } = await ownClass(classroomId);
  const enrolled = await db.classEnrollment.findFirst({ where: { classroomId, studentId, status: "ACTIVE" }, include: { student: true } });
  if (!enrolled || enrolled.student.role !== "STUDENT") return { error: "That learner is not in this class." };
  return { link: await issueResetLink(studentId, teacher.id), message: `Give this link to ${enrolled.student.displayName}. It works once and expires in 24 hours.` };
}

// ---------- Admins: invite teachers and reset any account ----------

export async function createTeacherInvite(_: FormState, formData: FormData): Promise<FormState> {
  const scope = await requireAdmin();
  const admin = scope.user;
  const rawEmail = String(formData.get("email") ?? "").trim();
  let email: string | null = null;
  if (rawEmail) {
    const checked = validateEmail(rawEmail);
    if ("error" in checked) return { error: checked.error };
    if (await db.user.findUnique({ where: { email: checked.value } })) return { error: "An account already uses this email." };
    email = checked.value;
  }
  // School administrators invite teachers into their own school only.
  const schoolId = scope.platform ? String(formData.get("schoolId") ?? "") || null : scope.schoolId;
  if (schoolId && !(await db.school.findUnique({ where: { id: schoolId } }))) return { error: "School not found." };
  const { token, hash } = newToken();
  await db.accountToken.create({ data: { kind: "TEACHER_INVITE", tokenHash: hash, email, schoolId, createdById: admin.id, expiresAt: new Date(Date.now() + INVITE_TTL_MS) } });
  await audit(admin.id, "invite.create", { targetLabel: email ?? "open invitation", schoolId });
  return { link: `${await siteOrigin()}/invite/${token}`, message: "Send this link to the teacher. It works once and expires in 7 days." };
}

export async function createAdminResetLink(userId: string, _: FormState): Promise<FormState> {
  const scope = await requireAdmin();
  const admin = scope.user;
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || !canManageUser(scope, user)) return { error: "User not found." };
  await audit(admin.id, "reset.create", { targetUserId: user.id, targetLabel: `${user.displayName} <${user.email}>`, schoolId: user.schoolId });
  return { link: await issueResetLink(user.id, admin.id), message: `Reset link for ${user.displayName}. It works once and expires in 24 hours.` };
}

// ---------- First run: the very first administrator ----------

export async function createFirstAdmin(_: FormState, formData: FormData): Promise<FormState> {
  const attempts = await hitRateLimit(POLICIES.setupPerIp, await requestIp());
  if (!attempts.allowed) return { error: attempts.message };
  const name = validateDisplayName(String(formData.get("displayName") ?? ""));
  if ("error" in name) return { error: name.error };
  const email = validateEmail(String(formData.get("email") ?? ""));
  if ("error" in email) return { error: email.error };
  const password = String(formData.get("password") ?? "");
  const problem = validateNewPassword(password, String(formData.get("confirm") ?? ""), email.value);
  if (problem) return { error: problem };
  const passwordHash = await hashPassword(password);
  let admin: { id: string } | "closed" | "taken";
  try {
    // Serializable: if two people submit at the same moment, only one can become the first admin.
    admin = await db.$transaction(async (tx) => {
      if ((await tx.user.count({ where: { role: "ADMIN" } })) > 0) return "closed" as const;
      if (await tx.user.findUnique({ where: { email: email.value } })) return "taken" as const;
      return tx.user.create({ data: { displayName: name.value, email: email.value, passwordHash, role: "ADMIN" }, select: { id: true } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    // A serialization conflict means someone else finished first; anything else is a real failure.
    if (await setupIsOpen()) throw error;
    admin = "closed";
  }
  if (admin === "closed") return { error: "An administrator already exists, so setup is closed. Sign in instead." };
  if (admin === "taken") return { error: "An account already uses this email. Use a different email for the administrator." };
  await createSession(admin.id);
  redirect("/dashboard/admin");
}

// ---------- Public: accept an invitation, reset a password ----------

export async function acceptTeacherInvite(token: string, _: FormState, formData: FormData): Promise<FormState> {
  const ip = await requestIp();
  const guesses = await peekRateLimit(POLICIES.tokenFailuresPerIp, ip);
  if (!guesses.allowed) return { error: guesses.message };
  const invite = await db.accountToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!invite || invite.kind !== "TEACHER_INVITE" || tokenStatus(invite) !== "valid") {
    await hitRateLimit(POLICIES.tokenFailuresPerIp, ip);
    return { error: "This invitation is no longer valid. Ask your administrator for a new link." };
  }
  const name = validateDisplayName(String(formData.get("displayName") ?? ""));
  if ("error" in name) return { error: name.error };
  const email = validateEmail(invite.email ?? String(formData.get("email") ?? ""));
  if ("error" in email) return { error: email.error };
  const password = String(formData.get("password") ?? "");
  const problem = validateNewPassword(password, String(formData.get("confirm") ?? ""), email.value);
  if (problem) return { error: problem };
  if (await db.user.findUnique({ where: { email: email.value } })) return { error: "An account already uses this email. Sign in instead." };
  const passwordHash = await hashPassword(password);
  const teacher = await db.$transaction(async (tx) => {
    // Claim the invitation first so two simultaneous submissions cannot both succeed.
    const claimed = await tx.accountToken.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) return null;
    return tx.user.create({ data: { displayName: name.value, email: email.value, passwordHash, role: "TEACHER", schoolId: invite.schoolId } });
  });
  if (!teacher) return { error: "This invitation has already been used." };
  await createSession(teacher.id);
  redirect("/dashboard/teacher");
}

export async function resetPasswordWithToken(token: string, _: FormState, formData: FormData): Promise<FormState> {
  const ip = await requestIp();
  const guesses = await peekRateLimit(POLICIES.tokenFailuresPerIp, ip);
  if (!guesses.allowed) return { error: guesses.message };
  const reset = await db.accountToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!reset || reset.kind !== "PASSWORD_RESET" || !reset.user || tokenStatus(reset) !== "valid") {
    await hitRateLimit(POLICIES.tokenFailuresPerIp, ip);
    return { error: "This reset link is no longer valid. Ask your teacher or administrator for a new one." };
  }
  if (!reset.user.isActive) return { error: "This account is not active. Contact your administrator." };
  const password = String(formData.get("password") ?? "");
  const problem = validateNewPassword(password, String(formData.get("confirm") ?? ""), reset.user.email);
  if (problem) return { error: problem };
  const passwordHash = await hashPassword(password);
  const done = await db.$transaction(async (tx) => {
    const claimed = await tx.accountToken.updateMany({ where: { id: reset.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) return false;
    await tx.user.update({ where: { id: reset.user!.id }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null } });
    await tx.session.deleteMany({ where: { userId: reset.user!.id } }); // sign out everywhere
    return true;
  });
  if (!done) return { error: "This reset link has already been used." };
  redirect("/login?reset=1");
}

// ---------- Teachers: pupil accounts without email (username + password, printed on login cards) ----------

export type PupilCard = { name: string; username: string; password: string };
export type PupilState = { error?: string; cards?: PupilCard[]; message?: string };

/** Make an account for each name on the class list and enrol it. Passwords are shown once, for printing. */
export async function addPupils(classroomId: string, _: PupilState, formData: FormData): Promise<PupilState> {
  const { teacher, classroom } = await ownClass(classroomId);
  const list = parseClassList(String(formData.get("names") ?? ""));
  if (list.error) return { error: list.error };
  const bases = [...new Set(list.names.map(usernameBase))];
  const existing = await db.user.findMany({ where: { OR: bases.map((b) => ({ username: { startsWith: b } })) }, select: { username: true } });
  const taken = new Set(existing.map((u) => u.username!).filter(Boolean));
  const cards: PupilCard[] = list.names.map((name) => ({ name, username: uniqueUsername(name, taken), password: pupilPassword() }));
  const hashes = await Promise.all(cards.map((c) => hashPassword(c.password)));
  try {
    await db.$transaction(async (tx) => {
      for (const [i, c] of cards.entries()) {
        const user = await tx.user.create({ data: { displayName: c.name, username: c.username, email: pupilEmail(c.username), passwordHash: hashes[i], role: "STUDENT", schoolId: classroom.schoolId } });
        await tx.classEnrollment.create({ data: { classroomId: classroom.id, studentId: user.id, status: "ACTIVE" } });
      }
    });
  } catch {
    return { error: "Some of those usernames were taken at the same moment. Press Add pupils again." };
  }
  await audit(teacher.id, "pupils.create", { targetLabel: `${cards.length} pupil account${cards.length === 1 ? "" : "s"} in ${classroom.name}`, schoolId: classroom.schoolId, details: { usernames: cards.map((c) => c.username) } });
  revalidatePath(`/dashboard/teacher/classes/${classroomId}`);
  return { cards, message: `${cards.length} pupil account${cards.length === 1 ? "" : "s"} made. Print the login cards now: the passwords are not shown again.` };
}

/** A new password for a pupil in this class (for a forgotten password; pupils have no email for a reset link). */
export async function newPupilPassword(classroomId: string, studentId: string, _: PupilState): Promise<PupilState> {
  const { teacher, classroom } = await ownClass(classroomId);
  const enrolled = await db.classEnrollment.findFirst({ where: { classroomId, studentId, status: "ACTIVE" }, include: { student: true } });
  if (!enrolled || enrolled.student.role !== "STUDENT" || !enrolled.student.username) return { error: "That pupil is not in this class." };
  const password = pupilPassword();
  await db.user.update({ where: { id: studentId }, data: { passwordHash: await hashPassword(password), failedLoginCount: 0, lockedUntil: null } });
  await db.session.deleteMany({ where: { userId: studentId } });
  await audit(teacher.id, "pupil.password", { targetUserId: studentId, targetLabel: enrolled.student.displayName, schoolId: classroom.schoolId });
  return { cards: [{ name: enrolled.student.displayName, username: enrolled.student.username, password }], message: "New password made. The old one no longer works." };
}

/** The same action, with its message in the visitor's language. */
export async function joinWithCode(state: FormState, formData: FormData): Promise<FormState> {
  const result = await joinWithCodeInEnglish(state, formData);
  return result.error ? { ...result, error: localizeError(result.error, await actionLocale()) } : result;
}
