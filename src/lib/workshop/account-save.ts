// Saving Workshop projects to the signed-in account: the rules shared by the server actions and the
// browser, kept free of the database and React so they can be unit-tested.
//
// The browser copy (localStorage) stays the working copy and the offline fallback. A project that has
// been saved to the account once is "linked": its later changes autosave to the server.

import { parseProject, PROJECT_LIMITS, type WorkshopProject } from "./project";

export const ACCOUNT_KIND = "workshop";
export const ACCOUNT_LIMITS = { projects: 100, bytes: PROJECT_LIMITS.bytes };
/** Wait this long after the last change before autosaving (ms). */
export const AUTOSAVE_DELAY_MS = 4000;

export type PreparedSave =
  | { ok: true; project: WorkshopProject }
  | { ok: false; reason: "invalid" | "too-large"; message: string };

/** Check an untrusted project before it is stored: size first, then the same validation as opening a file. */
export function prepareWorkshopSave(raw: unknown): PreparedSave {
  const text = typeof raw === "string" ? raw : JSON.stringify(raw ?? null);
  if (typeof text !== "string" || text.length > ACCOUNT_LIMITS.bytes) {
    return { ok: false, reason: "too-large", message: `This project is larger than ${Math.round(ACCOUNT_LIMITS.bytes / 1e6)} MB and cannot be saved to your account. Save it as a file instead.` };
  }
  const project = parseProject(text);
  if (!project) return { ok: false, reason: "invalid", message: "That is not a valid Workshop project." };
  return { ok: true, project };
}

/** Which account row a browser project is linked to, and the revision this browser last saw. */
export type AccountLink = { id: string; revision: number };
export type AccountLinks = Record<string, AccountLink>;
export const LINKS_KEY = "stembuild-workshop-account-v1";

const idOk = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,48}$/.test(v);

/** Read the links map from storage (untrusted text): anything malformed is dropped. */
export function parseAccountLinks(raw: string | null | undefined): AccountLinks {
  if (!raw) return {};
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return {}; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const out: AccountLinks = {};
  for (const [docId, v] of Object.entries(data as Record<string, unknown>).slice(0, 500)) {
    const l = v as Record<string, unknown>;
    if (idOk(docId) && l && idOk(l.id) && Number.isInteger(l.revision) && (l.revision as number) >= 1) out[docId] = { id: l.id, revision: l.revision as number };
  }
  return out;
}

export type SaveDecision =
  | { action: "create" }
  | { action: "update"; revision: number }
  | { action: "conflict"; message: string };

/**
 * What a save should do, given the stored row (if any) and the revision this browser last saw.
 * A save never overwrites changes it has not seen: a row saved from another tab or device since,
 * or a row this browser was never linked to, is a conflict.
 */
export function decideSave(stored: { revision: number } | null, baseRevision: number | undefined): SaveDecision {
  if (!stored) return { action: "create" };
  if (baseRevision === undefined) return { action: "conflict", message: "This project is already saved in your account from another browser. Open it from your account, or use Save a copy." };
  if (baseRevision !== stored.revision) return { action: "conflict", message: "This project was changed in another tab or device. Open the account copy, or use Save a copy to keep both." };
  return { action: "update", revision: stored.revision };
}
