"use client";

// What the learner has really done in the Developer Studio, kept on this device.

import { useSyncExternalStore } from "react";

const KEY = "stembuild-dev-progress-v1";
const EMPTY: ReadonlySet<string> = new Set();
let current: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function read(): ReadonlySet<string> {
  if (current) return current;
  try { current = new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]); } catch { current = new Set(); }
  return current;
}
export function earn(...keys: string[]) {
  const now = read();
  if (keys.every((k) => now.has(k))) return;
  current = new Set([...now, ...keys]);
  try { localStorage.setItem(KEY, JSON.stringify([...current])); } catch { /* storage full or blocked: keep in memory */ }
  for (const l of listeners) l();
}
export function resetProgress() {
  current = new Set();
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useProgress(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
