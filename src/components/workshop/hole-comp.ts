"use client";

// FDM hole compensation: a printed hole comes out smaller than drawn, so print files widen holes drawn
// on the drawing board by this much (mm, on the diameter / width). The drawing itself stays exact.
// On by default for printing (+0.2 mm, as the vision says); 0 gives files at the exact drawn size.

import { readStoredValue, useStoredValue, writeStoredValue } from "@/lib/use-stored-value";

export const HOLE_COMP_KEY = "stembuild-workshop-hole-comp";
export const HOLE_COMP_CHOICES = [0, 0.1, 0.2, 0.3, 0.4] as const;
export const HOLE_COMP_DEFAULT = 0.2;

const parse = (v: string | null) => { const n = v === null ? NaN : Number(v); return (HOLE_COMP_CHOICES as readonly number[]).includes(n) ? n : HOLE_COMP_DEFAULT; };

/** The setting, for code outside React (the printer rig). */
export const readHoleComp = () => parse(readStoredValue(HOLE_COMP_KEY));

export function useHoleComp(): [number, (v: number) => void] {
  const [raw] = useStoredValue(HOLE_COMP_KEY);
  return [parse(raw), (v: number) => writeStoredValue(HOLE_COMP_KEY, String(v))];
}
