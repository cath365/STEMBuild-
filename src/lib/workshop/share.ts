// Share links for parts: the part's editable CAD definition travels in the link itself (after #, so
// it is never sent to the server). Opening the link loads the part into the virtual printer.

import type { PartDef } from "./cad";
import { cleanPart } from "./project";

const MAX = 40_000;

function toBase64Url(text: string) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64Url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** The link payload for a part (null if the part is too big to share in a link, such as a large imported mesh). */
export function encodePart(def: PartDef): string | null {
  const { id: _id, revision: _rev, ...rest } = def;
  void _id; void _rev;
  const s = toBase64Url(JSON.stringify({ ...rest, id: "shared", revision: 1 }));
  return s.length <= MAX ? s : null;
}
/** A part from a link payload, validated like any untrusted project data (null if invalid). */
export function decodePart(payload: string): PartDef | null {
  try {
    if (!payload || payload.length > MAX) return null;
    return cleanPart(JSON.parse(fromBase64Url(payload)));
  } catch { return null; }
}
export const shareUrl = (origin: string, payload: string) => `${origin}/workshop#print=${payload}`;
