// Server-side helpers for school requests that must not be callable from the browser (not server actions).
import { db } from "@/lib/db";
import { KEEP_DECIDED_DAYS } from "@/lib/school-requests";
import { fill } from "@/lib/i18n/locales";
import { learnEn } from "@/lib/i18n/messages/learn/en";

/** For the sign-in page: what to tell someone whose email belongs to a request, not an account. Needs their password. */
export async function requestStatusFor(email: string, verify: (hash: string) => Promise<boolean>, t: { requestWaiting: string; requestDeclined: string } = learnEn.account): Promise<string | null> {
  const r = await db.schoolRequest.findFirst({ where: { email, status: { in: ["PENDING", "DECLINED"] }, passwordHash: { not: null } }, orderBy: { createdAt: "desc" } });
  if (!r || !(await verify(r.passwordHash!))) return null;
  if (r.status === "PENDING") return fill(t.requestWaiting, { school: r.schoolName, phone: r.phone });
  // The owner's note is shown as written, with a full stop added if it has none.
  const note = r.decisionNote?.trim();
  return fill(t.requestDeclined, { school: r.schoolName, reason: note ? `: ${/[.!?]$/.test(note) ? note : `${note}.`}` : "." });
}

/** Deletes decided requests after the keeping period. Called when the requests page opens. */
export async function sweepDecidedRequests() {
  await db.schoolRequest.deleteMany({ where: { status: { not: "PENDING" }, decidedAt: { lt: new Date(Date.now() - KEEP_DECIDED_DAYS * 86_400_000) } } });
}
