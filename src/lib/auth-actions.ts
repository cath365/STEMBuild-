"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { createSession, destroySession } from "@/lib/session";
import { POLICIES, hitRateLimit, peekRateLimit, requestIp } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";

export type LoginState = { error?: string };

export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const genericError = { error: "Invalid email or password." };

  if (!email.includes("@") || password.length < 1) return genericError;

  // Only failures count against the network, so a whole class can sign in from one school IP.
  const ip = await requestIp();
  const network = await peekRateLimit(POLICIES.loginFailuresPerIp, ip);
  if (!network.allowed) return { error: network.message };
  const failed = async () => { await hitRateLimit(POLICIES.loginFailuresPerIp, ip); return genericError; };

  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.isActive) return failed();

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    return { error: "Sign-in is temporarily locked after repeated attempts. Try again later." };
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    const nextCount = user.failedLoginCount + 1;
    const locking = nextCount >= 5;
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: locking ? 0 : nextCount,
          lockedUntil: locking ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      if (locking) await recordAudit({ actor: null, action: "auth.lockout", targetType: "User", targetId: user.id, summary: `Sign-in locked for 15 minutes after 5 wrong passwords for ${user.email}.` }, tx);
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
