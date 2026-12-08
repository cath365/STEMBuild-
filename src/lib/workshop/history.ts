// Undo and redo: one command = one step. A history keeps what things were before each command
// (`past`) and what was undone (`future`). Changes that belong to one command are grouped: typing
// "120" into a field, or dragging a part, arrives as many small changes to the same thing, close
// together in time; they share a group key and become one step.

export type History<T> = { past: T[]; future: T[]; group?: { key: string; at: number } };

/** Changes to the same thing this close together (ms) are one step. */
export const GROUP_MS = 1000;
export const HISTORY_LIMIT = 100;

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });

/**
 * A command is about to change things: `before` is how they are now. With a `group` key equal to the
 * last change's, and soon after it, the change joins that step (nothing new to undo to).
 */
export function record<T>(h: History<T>, before: T, group?: string, at = Date.now()): History<T> {
  if (group && h.group && h.group.key === group && at - h.group.at <= GROUP_MS && h.past.length) return { ...h, future: [], group: { key: group, at } };
  return { past: [...h.past.slice(-(HISTORY_LIMIT - 1)), before], future: [], ...(group ? { group: { key: group, at } } : {}) };
}

/** Step back: `now` is how things are; returns what to restore, or null with nothing to undo. */
export function undo<T>(h: History<T>, now: T): { history: History<T>; restore: T } | null {
  if (!h.past.length) return null;
  return { history: { past: h.past.slice(0, -1), future: [now, ...h.future] }, restore: h.past[h.past.length - 1] };
}

/** Step forward again after an undo. */
export function redo<T>(h: History<T>, now: T): { history: History<T>; restore: T } | null {
  if (!h.future.length) return null;
  return { history: { past: [...h.past, now], future: h.future.slice(1) }, restore: h.future[0] };
}

/**
 * A group key from a changed path, cut to the thing being changed: dragging a part changes
 * "bodies.3.t.pos.0" and then "bodies.3.t.pos.1"; both are "bodies.3.t", one step.
 */
export const groupKey = (path: string) => path.split(".").slice(0, 3).join(".");

/**
 * Where two values first differ, as a path ("features.2.d"), or "" when they are the same. Used as the
 * group key for edits made through a form: each keystroke in one field gives the same path.
 */
export function changedPath(a: unknown, b: unknown, path = ""): string {
  if (Object.is(a, b)) return "";
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return path || ".";
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return path || ".";
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const p = changedPath((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
    if (p) return p;
  }
  return "";
}
