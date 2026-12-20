// Server-side helpers for school requests that must not be callable from the browser (not server actions).
import { db } from "@/lib/db";
import { KEEP_DECIDED_DAYS } from "@/lib/school-requests";

/** For the sign-in page: what to tell someone whose email belongs to a request, not an account. Needs their password. */
export async function requestStatusFor(email: string, verify: (hash: string) => Promise<boolean>): Promise<string | null> {
  const r = await db.schoolRequest.findFirst({ where: { email, status: { in: ["PENDING", "DECLINED"] }, passwordHash: { not: null } }, orderBy: { createdAt: "desc" } });
  if (!r || !(await verify(r.passwordHash!))) return null;
  if (r.status === "PENDING") return `Your request to register ${r.schoolName} is waiting for approval. We will contact you on ${r.phone} when it is approved. You can then sign in here with this email and password.`;
  return `Your request to register ${r.schoolName} was not approved${r.decisionNote ? `: ${r.decisionNote}` : "."} If you think this is a mistake, ask the person who told you about STEMBuild to get in touch with us.`;
}

/** Deletes decided requests after the keeping period. Called when the requests page opens. */
export async function sweepDecidedRequests() {
  await db.schoolRequest.deleteMany({ where: { status: { not: "PENDING" }, decidedAt: { lt: new Date(Date.now() - KEEP_DECIDED_DAYS * 86_400_000) } } });
}
