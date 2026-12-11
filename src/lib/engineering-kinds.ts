// The kinds of engineering project that can be saved to an account, in one table (EngineeringProject).
// Each kind says how an untrusted document is checked before it is stored, how large it may be and
// how it is summarised. A new lab joins by adding an entry here; the save, list, version and delete
// actions are shared. Server-side: it imports every lab's validator.

import { parseProject, PROJECT_LIMITS } from "@/lib/workshop/project";
import { DOC_LIMITS, parseDoc } from "@/lib/pcb/model";
import { summarizePcbDoc, summarizeWorkshopDoc, type VersionSummary } from "@/lib/workshop/account-save";

type Parsed = { docId: string; name: string; doc: object };
type KindSpec = {
  /** Shown to learners ("3D Workshop"). */
  label: string;
  /** Most projects of this kind one account keeps. */
  limit: number;
  /** Largest document stored, in characters of JSON. */
  bytes: number;
  /** Validate an untrusted document (text or parsed JSON). Null: not a document of this kind. */
  parse: (raw: unknown) => Parsed | null;
  summarize: (doc: unknown) => VersionSummary;
};

const json = (raw: unknown): unknown => {
  if (typeof raw !== "string") return raw;
  try { return JSON.parse(raw); } catch { return null; }
};

export const KINDS = {
  workshop: {
    label: "3D Workshop", limit: 100, bytes: PROJECT_LIMITS.bytes,
    parse: (raw) => { const p = parseProject(typeof raw === "string" ? raw : JSON.stringify(raw ?? null)); return p ? { docId: p.id, name: p.name, doc: p } : null; },
    summarize: summarizeWorkshopDoc,
  },
  pcb: {
    label: "PCB Studio", limit: 100, bytes: DOC_LIMITS.bytes,
    // A board needs its own id to be one account project (PCB Studio gives every board one).
    parse: (raw) => { const d = parseDoc(json(raw)); return d?.id ? { docId: d.id, name: d.name, doc: d } : null; },
    summarize: summarizePcbDoc,
  },
} satisfies Record<string, KindSpec>;

export type EngineeringKind = keyof typeof KINDS;
export const isKind = (k: unknown): k is EngineeringKind => typeof k === "string" && Object.hasOwn(KINDS, k);

export type PreparedDoc = { ok: true; parsed: Parsed } | { ok: false; reason: "invalid" | "too-large"; message: string };

/** Check an untrusted document before it is stored: size first, then the kind's own validation. */
export function prepareDoc(kind: EngineeringKind, raw: unknown): PreparedDoc {
  const spec = KINDS[kind];
  const text = typeof raw === "string" ? raw : JSON.stringify(raw ?? null);
  if (typeof text !== "string" || text.length > spec.bytes) {
    return { ok: false, reason: "too-large", message: `This project is larger than ${Math.round(spec.bytes / 1e6)} MB and cannot be saved to your account. Save it as a file instead.` };
  }
  const parsed = spec.parse(text);
  if (!parsed) return { ok: false, reason: "invalid", message: `That is not a valid ${spec.label} project.` };
  return { ok: true, parsed };
}
