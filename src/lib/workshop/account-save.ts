// Saving engineering projects (Workshop, PCB Studio, …) to the signed-in account: the rules shared by
// the server actions and the browser, kept free of the database and React so they can be unit-tested.
//
// The browser copy (localStorage) stays the working copy and the offline fallback. A project that has
// been saved to the account once is "linked": its later changes autosave to the server.


/** Wait this long after the last change before autosaving (ms). */
export const AUTOSAVE_DELAY_MS = 4000;

/**
 * Which account row a browser project is linked to, and the revision this browser last saw.
 * `pending`: this browser has changes not yet in the account (made offline, or before a failed save).
 * It is kept in storage so a reload or a closed tab still sends them when the connection returns.
 */
export type AccountLink = { id: string; revision: number; pending?: true };
export type AccountLinks = Record<string, AccountLink>;
/** Browser storage key of the links map for one kind of project ("workshop" keeps its original key). */
export const linksKey = (kind: string) => `stembuild-${kind}-account-v1`;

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
    if (idOk(docId) && l && idOk(l.id) && Number.isInteger(l.revision) && (l.revision as number) >= 1) out[docId] = { id: l.id, revision: l.revision as number, ...(l.pending === true ? { pending: true as const } : {}) };
  }
  return out;
}

/** Wait before retrying a save that could not reach the server: 5 s, 10 s, 20 s, 40 s, then every minute. */
export function retryDelayMs(failures: number): number {
  return Math.min(60_000, 5_000 * 2 ** Math.max(0, failures - 1));
}

/** Snapshots kept per project; older ones are deleted when a new one is taken. */
export const VERSION_LIMIT = 30;

/** Ids of the versions to delete so that only the newest `keep` remain (input in any order). */
export function versionsToPrune(versions: { id: string; createdAt: Date }[], keep = VERSION_LIMIT): string[] {
  return [...versions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(keep).map((v) => v.id);
}

/** What a saved document holds: its name and labelled counts ("designed parts": 3), in a fixed order per kind. */
export type VersionSummary = { name: string; counts: [label: string, n: number][] };
const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
const rec = (doc: unknown) => (doc && typeof doc === "object" ? doc : {}) as Record<string, unknown>;
const nameOf = (d: Record<string, unknown>, fallback: string) => (typeof d.name === "string" && d.name ? d.name : fallback);

/** A Workshop document, for listing versions and comparing one with the open project. */
export function summarizeWorkshopDoc(doc: unknown): VersionSummary {
  const d = rec(doc);
  return { name: nameOf(d, "Untitled"), counts: [["designed parts", n(d.parts)], ["parts in the assembly", n(d.bodies)], ["joints", n(d.joints)], ["recorded prints", n(d.prints)]] };
}
/** A PCB Studio document (schematic and board). */
export function summarizePcbDoc(doc: unknown): VersionSummary {
  const d = rec(doc);
  return { name: nameOf(d, "Untitled board"), counts: [["components", n(d.parts)], ["schematic wires", n(d.wires)], ["tracks", n(d.tracks)], ["vias", n(d.vias)], ["copper zones", n(d.zones)]] };
}

/** Plain-language differences between a version and the open document ("2 more parts in the assembly"). */
export function compareSummaries(version: VersionSummary, current: VersionSummary): string[] {
  const out: string[] = [];
  if (version.name !== current.name) out.push(`named “${version.name}” (now “${current.name}”)`);
  const now = new Map(current.counts);
  for (const [label, count] of version.counts) {
    const d = count - (now.get(label) ?? 0);
    if (d) out.push(`${Math.abs(d)} ${d > 0 ? "more" : "fewer"} ${label}`);
  }
  return out.length ? out : ["same contents as now (details may differ)"];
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
