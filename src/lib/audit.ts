import { headers } from "next/headers";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { clientIpFrom, hashIp } from "@/lib/rate-limit-policy";

type Role = "STUDENT" | "TEACHER" | "ADMIN";

export type AuditEntry = {
  /** Who made the change; null for anonymous events such as a failed sign-in lockout. */
  actor: { id: string; role: Role } | null;
  /** Dotted verb, for example "user.create" or "assessment.practical". */
  action: string;
  targetType: string;
  targetId?: string | null;
  /** One readable sentence. Never include passwords, tokens or evidence content. */
  summary: string;
  metadata?: Prisma.InputJsonValue;
};

type AuditWriter = { auditLog: { create: (args: { data: Prisma.AuditLogUncheckedCreateInput }) => Promise<unknown> } };

async function ipHash() {
  try {
    const h = await headers();
    return hashIp(clientIpFrom((name) => h.get(name)));
  } catch {
    return null; // outside a request (scripts, tests)
  }
}

/**
 * Write one audit entry. Pass the transaction client so the entry commits or rolls back
 * together with the change it describes; an audit failure then aborts the change too.
 */
export async function recordAudit(entry: AuditEntry, client: AuditWriter = db) {
  await client.auditLog.create({
    data: {
      actorId: entry.actor?.id ?? null,
      actorRole: entry.actor?.role ?? null,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      summary: entry.summary.slice(0, 500),
      metadata: entry.metadata,
      ipHash: await ipHash(),
    },
  });
}
