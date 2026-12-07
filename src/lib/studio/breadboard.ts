// Half-size solderless breadboard (400 tie points): 30 columns × rows a–j, plus two power rails on
// each long edge. Geometry is in the part's own coordinates; electrical groups are what the metal
// clips inside a real breadboard connect.
//
//   • Each column's a–e holes are one strip; f–j is a separate strip. The centre gap isolates them.
//   • Each rail (top +, top −, bottom +, bottom −) is one long strip of 25 holes in groups of five.
//   • Optional "split rails": many full-size boards break each rail in the middle (the coloured
//     line has a gap). Then the left and right halves are NOT connected until you bridge them.

import type { PartPin } from "@/lib/studio/parts";

export const BB_PITCH = 16;
export const BB_COLUMNS = 30;
export const BB_ROWS_TOP = ["a", "b", "c", "d", "e"] as const;
export const BB_ROWS_BOTTOM = ["f", "g", "h", "i", "j"] as const;
export const BB_RAILS = [
  { id: "tp", label: "+", y: 14, polarity: "+" },
  { id: "tn", label: "−", y: 30, polarity: "−" },
  { id: "bn", label: "−", y: 248, polarity: "−" },
  { id: "bp", label: "+", y: 264, polarity: "+" },
] as const;
export const BREADBOARD_SIZE = { width: 24 * 2 + (BB_COLUMNS - 1) * BB_PITCH, height: 280 };
/** Rail hole index after which a split rail is broken (holes 1–15 | 16–25). */
export const RAIL_SPLIT_AFTER = 15;

export const columnX = (col: number) => 24 + (col - 1) * BB_PITCH;
export const rowY = (row: string) => {
  const top = BB_ROWS_TOP.indexOf(row as (typeof BB_ROWS_TOP)[number]);
  if (top >= 0) return 58 + top * BB_PITCH;
  return 154 + BB_ROWS_BOTTOM.indexOf(row as (typeof BB_ROWS_BOTTOM)[number]) * BB_PITCH;
};
/** Rail holes sit under columns 2–6, 8–12, … 26–30 (five groups of five). */
export const railColumn = (hole: number) => { const g = Math.floor((hole - 1) / 5), k = (hole - 1) % 5; return 2 + g * 6 + k; };

export const BREADBOARD_PINS: PartPin[] = [
  ...BB_RAILS.flatMap((rail) => Array.from({ length: 25 }, (_, i) => ({ id: `${rail.id}${i + 1}`, label: rail.label, x: columnX(railColumn(i + 1)), y: rail.y, role: "passive" as const }))),
  ...[...BB_ROWS_TOP, ...BB_ROWS_BOTTOM].flatMap((row) => Array.from({ length: BB_COLUMNS }, (_, c) => ({ id: `${row}${c + 1}`, label: `${row}${c + 1}`, x: columnX(c + 1), y: rowY(row), role: "passive" as const }))),
];

/** The groups of holes the breadboard's internal clips join together. */
export function breadboardGroups(splitRails = false): string[][] {
  const groups: string[][] = [];
  for (let c = 1; c <= BB_COLUMNS; c++) {
    groups.push(BB_ROWS_TOP.map((r) => `${r}${c}`));
    groups.push(BB_ROWS_BOTTOM.map((r) => `${r}${c}`));
  }
  for (const rail of BB_RAILS) {
    const holes = Array.from({ length: 25 }, (_, i) => `${rail.id}${i + 1}`);
    if (splitRails) groups.push(holes.slice(0, RAIL_SPLIT_AFTER), holes.slice(RAIL_SPLIT_AFTER));
    else groups.push(holes);
  }
  return groups;
}

/** Human description of a hole: "column 12, row c" or "top + rail, hole 7". */
export function describeHole(id: string) {
  const rail = BB_RAILS.find((r) => id.startsWith(r.id) && /^\d+$/.test(id.slice(2)));
  if (rail) return `${rail.id.startsWith("t") ? "top" : "bottom"} ${rail.polarity} rail, hole ${id.slice(2)}`;
  return `column ${id.slice(1)}, row ${id[0]}`;
}

/** Ids of every hole electrically joined to `id` (including itself). */
export function holeGroup(id: string, splitRails = false) {
  return breadboardGroups(splitRails).find((g) => g.includes(id)) ?? [id];
}
