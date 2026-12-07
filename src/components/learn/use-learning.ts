"use client";

import { useCallback, useMemo } from "react";
import { BOARD_STORAGE_KEY, DEFAULT_BOARD, isBoardId, type BoardId } from "@/lib/learn/boards";
import { LEARNED_STORAGE_KEY, parseLearned } from "@/lib/learn/progress";
import { LEVEL_STORAGE_KEY, parseStoredLevel } from "@/lib/learn/placement";
import type { EducationLevel } from "@/lib/learn/levels";
import { useStoredValue } from "@/lib/use-stored-value";

/** The learner's education level, or null if they have not chosen one. Kept on this device only. */
export function useLevel() {
  const [raw, setRaw] = useStoredValue(LEVEL_STORAGE_KEY);
  return [parseStoredLevel(raw), setRaw as (level: EducationLevel) => void] as const;
}

/** The learner's chosen board, shared by every guide and the roadmap. */
export function useBoard() {
  const [raw, setRaw] = useStoredValue(BOARD_STORAGE_KEY);
  const board: BoardId = isBoardId(raw) ? raw : DEFAULT_BOARD;
  return [board, setRaw as (id: BoardId) => void, raw !== null] as const;
}

/** Components the learner has marked as learned by answering the check question. */
export function useLearned() {
  const [raw, setRaw] = useStoredValue(LEARNED_STORAGE_KEY);
  const learned = useMemo(() => new Set(parseLearned(raw)), [raw]);
  const markLearned = useCallback((slug: string) => {
    const next = new Set(parseLearned(raw));
    next.add(slug);
    setRaw(JSON.stringify([...next]));
  }, [raw, setRaw]);
  return [learned, markLearned] as const;
}

/** Adds several components in one write, so none are lost (used by placement). */
export function useMarkManyLearned() {
  const [raw, setRaw] = useStoredValue(LEARNED_STORAGE_KEY);
  return useCallback((slugs: readonly string[]) => {
    setRaw(JSON.stringify([...new Set([...parseLearned(raw), ...slugs])]));
  }, [raw, setRaw]);
}
