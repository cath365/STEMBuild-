// Saved 3D Hardware Lab assemblies. Everything loaded (from storage, a file or the database) is
// re-validated: unknown boards, parts or slots are dropped, never trusted.
import { BOARD_BY_ID } from "@/lib/hwlab/boards";
import { HW_PART_BY_TYPE } from "@/lib/hwlab/parts";
import type { HwInputs, Placement } from "@/lib/hwlab/types";

export type HwMode = "learn" | "free";
export type HwDoc = { v: 1; name: string; boardId: string; mode: HwMode; lessonId: string; placements: Placement[]; inputs: HwInputs; /** MicroPython program for the ESP32 board. */ code?: string };

export const HW_LIMITS = { name: 80, placements: 60, code: 20_000, bytes: 60_000 };
export const DEFAULT_INPUTS: HwInputs = { celsius: 24, humidity: 55, distanceCm: 40, light: 0.6, button: false };

export function emptyHwDoc(boardId = "uno", mode: HwMode = "learn"): HwDoc {
  const board = BOARD_BY_ID[boardId] ?? BOARD_BY_ID.uno;
  return { v: 1, name: `${board.short} assembly`, boardId: board.id, mode, lessonId: board.lessons[0]?.id ?? "", placements: [], inputs: { ...DEFAULT_INPUTS } };
}

const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

export function parseHwDoc(raw: unknown): HwDoc | null {
  let data = raw;
  if (typeof raw === "string") {
    if (raw.length > HW_LIMITS.bytes) return null;
    try { data = JSON.parse(raw); } catch { return null; }
  }
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const board = typeof d.boardId === "string" ? BOARD_BY_ID[d.boardId] : undefined;
  if (!board || !Array.isArray(d.placements)) return null;
  const slots = new Set(board.slots.map((s) => s.id));
  const usedSlots = new Set<string>();
  const usedIds = new Set<string>();
  const placements: Placement[] = [];
  for (const item of d.placements.slice(0, HW_LIMITS.placements)) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    if (typeof p.id !== "string" || p.id.length > 40 || usedIds.has(p.id)) continue;
    if (typeof p.part !== "string" || !HW_PART_BY_TYPE[p.part]) continue;
    if (typeof p.slot !== "string" || !slots.has(p.slot) || usedSlots.has(p.slot)) continue;
    usedIds.add(p.id); usedSlots.add(p.slot);
    placements.push({ id: p.id, part: p.part, slot: p.slot, rot: p.rot === 180 ? 180 : 0 });
  }
  const i = (d.inputs && typeof d.inputs === "object" ? d.inputs : {}) as Record<string, unknown>;
  const name = typeof d.name === "string" ? d.name.trim().replace(/\s+/g, " ").slice(0, HW_LIMITS.name) : "";
  const lessonId = typeof d.lessonId === "string" && board.lessons.some((l) => l.id === d.lessonId) ? d.lessonId : board.lessons[0]?.id ?? "";
  return {
    v: 1,
    name: name || `${board.short} assembly`,
    boardId: board.id,
    mode: d.mode === "free" ? "free" : "learn",
    ...(typeof d.code === "string" ? { code: d.code.slice(0, HW_LIMITS.code) } : {}),
    lessonId,
    placements,
    inputs: {
      celsius: num(i.celsius, -40, 80, DEFAULT_INPUTS.celsius),
      humidity: num(i.humidity, 0, 100, DEFAULT_INPUTS.humidity),
      distanceCm: num(i.distanceCm, 2, 400, DEFAULT_INPUTS.distanceCm),
      light: num(i.light, 0, 1, DEFAULT_INPUTS.light),
      button: false,
    },
  };
}
