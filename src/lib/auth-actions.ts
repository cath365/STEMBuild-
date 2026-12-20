"use server";
import { localizeError } from "@/lib/i18n/form-errors";
import { actionLocale } from "@/lib/i18n/server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { cleanUsername } from "@/lib/pupil-accounts";
import { POLICIES, hitRateLimit, peekRateLimit, requestIp } from "@/lib/rate-limit";
import { createSession, destroySession } from "@/lib/session";
import { requestStatusFor } from "@/lib/school-request-status";
import { MESSAGES } from "@/lib/i18n/messages";

export type LoginState = { error?: string };

async function loginInEnglish(_: LoginState, formData: FormData): Promise<LoginState> {
  // Pupils sign in with the username their teacher gave them; everyone else with their email.
  const login = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const genericError = { error: "Invalid email, username or password." };
  const username = login.includes("@") ? "" : cleanUsername(login);

  if ((!login.includes("@") && username.length < 2) || password.length < 1) return genericError;

  // Only failed attempts count, so a whole class can sign in from one school network.
  const ip = await requestIp();
  const network = await peekRateLimit(POLICIES.loginFailuresPerIp, ip);
  if (!network.allowed) return { error: network.message };
  const failed = async () => { await hitRateLimit(POLICIES.loginFailuresPerIp, ip); return genericError; };

  const user = username ? await db.user.findUnique({ where: { username } }) : await db.user.findUnique({ where: { email: login } });
  if (!user && !username) {
    // A school that registered but is not approved yet: say so, but only to someone who knows the password.
    const status = await requestStatusFor(login, (hash) => verifyPassword(password, hash), MESSAGES[await actionLocale()].account);
    if (status) return { error: status };
  }
  if (!user || !user.isActive) return failed();

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    return { error: "Sign-in is temporarily locked after repeated attempts. Try again later." };
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    const nextCount = user.failedLoginCount + 1;
    await db.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: nextCount >= 5 ? 0 : nextCount,
        lockedUntil: nextCount >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
      },
    });
    return failed();
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null },
  });
  await createSession(user.id);
  redirect(`/dashboard/${user.role.toLowerCase()}`);
  return {};
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

/** The same action, with its message in the visitor's language. */
export async function login(state: LoginState, formData: FormData): Promise<LoginState> {
  const result = await loginInEnglish(state, formData);
  return result.error ? { ...result, error: localizeError(result.error, await actionLocale()) } : result;
}
