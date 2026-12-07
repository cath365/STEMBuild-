"use server";

// Robot Builder progress saved to the signed-in learner's account, one record per robot. Every query
// is scoped to the owner, documents are validated and size-limited, and only known robots are accepted.

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { parseSavedRobotProject } from "@/lib/robot-save";

const ROBOTS = new Set(["obstacle", "line-follower", "pid-line-follower", "light-seeker", "bluetooth-car", "sumo", "robot-arm"]);
const MAX_BYTES = 40_000;

export type RobotBuildDoc = unknown;
export type RobotBuildLoad = { signedIn: false } | { signedIn: true; doc: RobotBuildDoc | null; revision: number; savedAt: string | null };
export type RobotBuildSave = { ok: true; revision: number; savedAt: string } | { ok: false; reason: "signed-out" | "invalid" | "too-large" | "conflict"; message: string };

/** A kit build: which parts are fitted and which wires are made. */
function cleanKitDoc(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const v = value as { placed?: unknown; wires?: unknown };
  const id = (s: unknown) => typeof s === "string" && /^[A-Za-z0-9]{1,24}$/.test(s);
  const pin = (s: unknown) => typeof s === "string" && s.length <= 40 && /^[A-Za-z0-9]+:[^\s]{1,16}$/.test(s);
  if (!Array.isArray(v.placed) || v.placed.length > 40 || !v.placed.every(id)) return null;
  if (!Array.isArray(v.wires) || v.wires.length > 120 || !v.wires.every((w) => w && typeof w === "object" && pin((w as { a?: unknown }).a) && pin((w as { b?: unknown }).b))) return null;
  return { placed: v.placed as string[], wires: (v.wires as { a: string; b: string }[]).map((w) => ({ a: w.a, b: w.b })) };
}
function cleanDoc(robotId: string, value: unknown) {
  if (robotId === "obstacle") { try { return parseSavedRobotProject(value); } catch { return null; } }
  return cleanKitDoc(value);
}

export async function loadRobotBuild(robotId: string): Promise<RobotBuildLoad> {
  const user = await getCurrentUser();
  if (!user) return { signedIn: false };
  if (!ROBOTS.has(robotId)) return { signedIn: true, doc: null, revision: 0, savedAt: null };
  const row = await db.robotBuild.findUnique({ where: { ownerId_robotId: { ownerId: user.id, robotId } } });
  const doc = row ? cleanDoc(robotId, row.doc) : null;
  return { signedIn: true, doc, revision: row?.revision ?? 0, savedAt: row?.updatedAt.toISOString() ?? null };
}

/** Save (create or replace) this robot's build. `revision` is the one the caller last loaded or saved. */
export async function saveRobotBuild(robotId: string, value: unknown, revision: number): Promise<RobotBuildSave> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: "signed-out", message: "Sign in to save your robot to your account." };
  if (!ROBOTS.has(robotId)) return { ok: false, reason: "invalid", message: "Unknown robot." };
  if (JSON.stringify(value ?? null).length > MAX_BYTES) return { ok: false, reason: "too-large", message: "This build is too large to save." };
  const doc = cleanDoc(robotId, value);
  if (!doc) return { ok: false, reason: "invalid", message: "The build could not be saved: it is not a valid robot build." };
  const conflict = { ok: false as const, reason: "conflict" as const, message: "This robot was changed on another device. Reload to get the newest version." };
  if (revision === 0) {
    // First save: create it, unless another device already did.
    try {
      const row = await db.robotBuild.create({ data: { ownerId: user.id, robotId, doc: doc as object } });
      return { ok: true, revision: row.revision, savedAt: row.updatedAt.toISOString() };
    } catch { return conflict; }
  }
  // Update only if nobody saved in between (the revision check and the write are one statement).
  const done = await db.robotBuild.updateMany({ where: { ownerId: user.id, robotId, revision }, data: { doc: doc as object, revision: { increment: 1 } } });
  if (done.count !== 1) return conflict;
  const row = await db.robotBuild.findUniqueOrThrow({ where: { ownerId_robotId: { ownerId: user.id, robotId } }, select: { revision: true, updatedAt: true } });
  return { ok: true, revision: row.revision, savedAt: row.updatedAt.toISOString() };
}
