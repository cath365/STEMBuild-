import { headers } from "next/headers";
import { db } from "@/lib/db";
import { bucketKey, clientIpFrom, waitMessage, type RateLimitPolicy } from "@/lib/rate-limit-policy";

export { POLICIES } from "@/lib/rate-limit-policy";

export type RateLimitResult = { allowed: boolean; count: number; resetAt: Date | null; message: string };

/** The requesting client's IP address, for per-network limits. */
export async function requestIp() {
  const h = await headers();
  return clientIpFrom((name) => h.get(name));
}

function report(error: unknown) {
  // Fail open: a counter problem must not lock every learner out of the platform.
  // Per-account lockout, authorization and upload validation still apply.
  console.error("[rate-limit] counter unavailable", error);
}

function maybeSweep() {
  if (Math.random() > 0.01) return;
  db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "resetAt" < (now() AT TIME ZONE 'UTC') - interval '1 hour'`.catch(() => undefined);
}

/**
 * Count one event for `subject` and say whether it is still within the policy.
 * The increment is a single atomic upsert, so concurrent requests on different
 * server instances cannot both slip past the limit. Times come from the database clock.
 */
export async function hitRateLimit(policy: RateLimitPolicy, subject: string): Promise<RateLimitResult> {
  const key = bucketKey(policy, subject);
  try {
    const rows = await db.$queryRaw<{ count: number; resetAt: Date }[]>`
      INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
      VALUES (${key}, 1, (now() AT TIME ZONE 'UTC') + make_interval(secs => ${policy.windowSeconds}::int))
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimitBucket"."resetAt" <= (now() AT TIME ZONE 'UTC') THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= (now() AT TIME ZONE 'UTC') THEN EXCLUDED."resetAt" ELSE "RateLimitBucket"."resetAt" END
      RETURNING "count", "resetAt"`;
    maybeSweep();
    const row = rows[0];
    const count = Number(row?.count ?? 1);
    const resetAt = row?.resetAt ? new Date(row.resetAt) : null;
    const allowed = count <= policy.limit;
    return { allowed, count, resetAt, message: allowed ? "" : waitMessage(policy, resetAt) };
  } catch (error) {
    report(error);
    return { allowed: true, count: 0, resetAt: null, message: "" };
  }
}

/** Check without counting: used where only failures are counted (for example wrong passwords). */
export async function peekRateLimit(policy: RateLimitPolicy, subject: string): Promise<RateLimitResult> {
  const key = bucketKey(policy, subject);
  try {
    const rows = await db.$queryRaw<{ count: number; resetAt: Date }[]>`
      SELECT "count", "resetAt" FROM "RateLimitBucket"
      WHERE "key" = ${key} AND "resetAt" > (now() AT TIME ZONE 'UTC')`;
    const row = rows[0];
    if (!row) return { allowed: true, count: 0, resetAt: null, message: "" };
    const count = Number(row.count);
    const resetAt = new Date(row.resetAt);
    const allowed = count < policy.limit;
    return { allowed, count, resetAt, message: allowed ? "" : waitMessage(policy, resetAt) };
  } catch (error) {
    report(error);
    return { allowed: true, count: 0, resetAt: null, message: "" };
  }
}

/** Throw a readable error when over the limit; for server actions that report errors by throwing. */
export async function enforceRateLimit(policy: RateLimitPolicy, subject: string) {
  const result = await hitRateLimit(policy, subject);
  if (!result.allowed) throw new Error(result.message);
}
