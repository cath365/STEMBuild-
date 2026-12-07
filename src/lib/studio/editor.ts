// Editor state helpers: undo history and canvas viewport maths. Pure and unit-tested.

export type History<T> = { past: T[]; present: T; future: T[] };
export const HISTORY_LIMIT = 100;

export const createHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** Record a new state. Identical states are ignored so no-op edits do not fill the stack. */
export function record<T>(h: History<T>, next: T, limit = HISTORY_LIMIT): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-limit), present: next, future: [] };
}
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

/** The canvas viewBox: which world rectangle is visible. */
export type View = { x: number; y: number; w: number; h: number };
export const VIEW_LIMITS = { minW: 160, maxW: 8000 };

/** Zoom by `factor` (>1 zooms in) keeping world point (px, py) fixed under the cursor. */
export function zoomAt(view: View, factor: number, px: number, py: number): View {
  const w = Math.min(VIEW_LIMITS.maxW, Math.max(VIEW_LIMITS.minW, view.w / factor));
  const k = w / view.w;
  return { x: px - (px - view.x) * k, y: py - (py - view.y) * k, w, h: view.h * k };
}

export function pan(view: View, dx: number, dy: number): View {
  return { ...view, x: view.x - dx, y: view.y - dy };
}

/** View that shows `bounds` with a margin, at the given width/height aspect ratio. */
export function fitView(bounds: { minX: number; minY: number; maxX: number; maxY: number }, aspect: number, margin = 40): View {
  const bw = bounds.maxX - bounds.minX + 2 * margin, bh = bounds.maxY - bounds.minY + 2 * margin;
  const w = Math.min(VIEW_LIMITS.maxW, Math.max(VIEW_LIMITS.minW, Math.max(bw, bh * aspect)));
  const h = w / aspect;
  return { x: (bounds.minX + bounds.maxX) / 2 - w / 2, y: (bounds.minY + bounds.maxY) / 2 - h / 2, w, h };
}

export const snapTo = (v: number, grid: number) => (grid > 0 ? Math.round(v / grid) * grid : Math.round(v));
