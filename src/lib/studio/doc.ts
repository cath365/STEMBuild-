// Validation for Maker Studio documents from untrusted sources: browser storage, imported files,
// share links and the server. Used on both the client and the server.

import { PART_BY_TYPE, UNO_PINS } from "@/lib/studio/parts";
import type { PlacedPart, StudioDoc, StudioWire, WireRoute } from "@/lib/studio/circuit";

export const DOC_LIMITS = { parts: 200, wires: 600, points: 40, code: 100_000, name: 120, bytes: 400_000 };
const ROUTES: WireRoute[] = ["curve", "straight", "orthogonal"];
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const COLOUR = /^(#[0-9a-fA-F]{6}|[a-z]{3,12})$/;
const finite = (n: unknown, lim = 20_000): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= lim;

function validEndpoint(endpoint: unknown, parts: Map<string, PlacedPart>): endpoint is string {
  if (typeof endpoint !== "string") return false;
  const [owner, pin, extra] = endpoint.split(":");
  if (extra !== undefined || !owner || !pin) return false;
  if (owner === "uno") return UNO_PINS.some((p) => p.id === pin);
  const part = parts.get(owner);
  return Boolean(part && PART_BY_TYPE[part.type].pins.some((p) => p.id === pin));
}

/** Returns a clean document, or null if the input is not a Maker Studio project at all. */
export function parseDoc(input: unknown): StudioDoc | null {
  let data: unknown = input;
  if (typeof input === "string") {
    if (input.length > DOC_LIMITS.bytes) return null;
    try { data = JSON.parse(input); } catch { return null; }
  }
  const d = data as { version?: unknown; parts?: unknown; wires?: unknown; code?: unknown; name?: unknown };
  if (!d || d.version !== 1 || !Array.isArray(d.parts) || !Array.isArray(d.wires) || typeof d.code !== "string" || d.code.length > DOC_LIMITS.code) return null;

  const parts: PlacedPart[] = [];
  for (const raw of d.parts.slice(0, DOC_LIMITS.parts) as Partial<PlacedPart>[]) {
    if (!raw || typeof raw.id !== "string" || !ID.test(raw.id) || typeof raw.type !== "string" || !(raw.type in PART_BY_TYPE) || !finite(raw.x) || !finite(raw.y)) continue;
    if (parts.some((p) => p.id === raw.id)) continue;
    const props: PlacedPart["props"] = {};
    for (const [k, v] of Object.entries(raw.props ?? {}).slice(0, 20)) if (/^[A-Za-z0-9]{1,20}$/.test(k) && (typeof v === "boolean" || finite(v, 1e9) || (typeof v === "string" && v.length <= 40))) props[k] = v;
    const rot = raw.rot === 90 || raw.rot === 180 || raw.rot === 270 ? raw.rot : undefined;
    parts.push({ id: raw.id, type: raw.type, x: raw.x, y: raw.y, ...(rot ? { rot } : {}), props });
  }
  const byId = new Map(parts.map((p) => [p.id, p]));

  const wires: StudioWire[] = [];
  const pairs = new Set<string>();
  for (const raw of d.wires.slice(0, DOC_LIMITS.wires) as Partial<StudioWire>[]) {
    // Wires must join two real, different pins; anything else would dangle.
    if (!raw || typeof raw.id !== "string" || !ID.test(raw.id) || !validEndpoint(raw.a, byId) || !validEndpoint(raw.b, byId) || raw.a === raw.b) continue;
    const key = [raw.a, raw.b].sort().join("|");
    if (pairs.has(key)) continue;
    pairs.add(key);
    const points = Array.isArray(raw.points) ? raw.points.slice(0, DOC_LIMITS.points).filter((p) => p && finite(p.x) && finite(p.y)).map((p) => ({ x: p.x, y: p.y })) : [];
    wires.push({
      id: raw.id, a: raw.a, b: raw.b,
      colour: typeof raw.colour === "string" && COLOUR.test(raw.colour) ? raw.colour : "blue",
      ...(raw.route && ROUTES.includes(raw.route) ? { route: raw.route } : {}),
      ...(points.length ? { points } : {}),
    });
  }
  const name = typeof d.name === "string" ? d.name.trim().slice(0, DOC_LIMITS.name) : "";
  return { version: 1, parts, wires, code: d.code, ...(name ? { name } : {}) };
}
