import { createHash, createHmac } from "node:crypto";

/** A fixed window: at most `limit` counted events per `windowSeconds` for one subject. */
export type RateLimitPolicy = { name: string; limit: number; windowSeconds: number; message: string };

const MINUTE = 60;

/**
 * Limits are sized for schools, where a whole class often shares one public IP address.
 * Per-IP policies therefore count failures only (a wrong password, a bad class code), never
 * successful sign-ins, so 30 learners logging in at the start of a lesson are never blocked.
 */
export const POLICIES = {
  loginFailuresPerIp: { name: "login-fail-ip", limit: 30, windowSeconds: 15 * MINUTE, message: "Too many unsuccessful sign-in attempts from this network. Wait a few minutes and try again." },
  joinCodeFailuresPerIp: { name: "join-fail-ip", limit: 20, windowSeconds: 15 * MINUTE, message: "Too many incorrect class codes from this network. Wait a few minutes, then check the code with your teacher." },
  signupsPerIp: { name: "signup-ip", limit: 80, windowSeconds: 60 * MINUTE, message: "Too many new accounts were created from this network recently. Ask your teacher for help or try again later." },
  tokenFailuresPerIp: { name: "token-fail-ip", limit: 20, windowSeconds: 15 * MINUTE, message: "Too many invalid links were opened from this network. Wait a few minutes and try again." },
  schoolRequestsPerIp: { name: "school-request-ip", limit: 5, windowSeconds: 60 * MINUTE, message: "Several schools were registered from this network in the last hour. Wait an hour and try again." },
  setupPerIp: { name: "setup-ip", limit: 10, windowSeconds: 60 * MINUTE, message: "Too many setup attempts. Wait and try again later." },
  evidenceUploadsPerUser: { name: "evidence-user", limit: 30, windowSeconds: 60 * MINUTE, message: "You have uploaded a lot of evidence in the last hour. Wait a while before uploading again." },
  mediaUploadsPerUser: { name: "media-user", limit: 60, windowSeconds: 60 * MINUTE, message: "Upload limit reached for this hour. Try again later." },
  aiCoachPerUser: { name: "ai-coach-user", limit: 20, windowSeconds: 60 * MINUTE, message: "You have asked the Lab Coach for many plans this hour. Work through your current steps, then try again later." },
  offlineSyncPerUser: { name: "sync-user", limit: 60, windowSeconds: 5 * MINUTE, message: "Too many sync requests. The app will retry automatically." },
} as const satisfies Record<string, RateLimitPolicy>;

/**
 * The client address as reported by the platform proxy. On Vercel, x-forwarded-for and x-real-ip
 * are set by the edge network and cannot be forged by the browser. Self-hosted deployments must
 * run behind a proxy that overwrites these headers, otherwise per-IP limits can be sidestepped
 * (per-account lockout and per-user limits still apply).
 */
export function clientIpFrom(get: (name: string) => string | null | undefined): string {
  const forwarded = get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = forwarded || get("x-real-ip")?.trim() || "";
  // Keep only characters valid in IPv4/IPv6 text so the value is safe to hash and compare.
  const cleaned = candidate.replace(/[^0-9a-fA-F:.]/g, "").slice(0, 45).toLowerCase();
  return cleaned || "unknown";
}

function secret() {
  return process.env.IP_HASH_SECRET || "stembuild-ip-hash-v1";
}

/** One-way hash of an IP address. Raw IP addresses are never stored. */
export function hashIp(ip: string) {
  return createHmac("sha256", secret()).update(`ip:${ip}`).digest("hex").slice(0, 32);
}

/** Bucket key: the policy name plus a hash of the subject, so emails/IPs never appear in the table. */
export function bucketKey(policy: RateLimitPolicy, subject: string) {
  return `${policy.name}:${createHash("sha256").update(`${secret()}|${subject}`).digest("hex").slice(0, 40)}`;
}

/** Plain-language wait time for an error message. */
export function waitMessage(policy: RateLimitPolicy, resetAt: Date | null, now = new Date()) {
  if (!resetAt) return policy.message;
  const minutes = Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 60_000));
  return `${policy.message} (about ${minutes} minute${minutes === 1 ? "" : "s"})`;
}
