// Education levels, from a first LED in primary school to postgraduate research. These mirror the
// `EducationLevel` enum in prisma/schema.prisma, but live here as plain data so client components
// and unit tests can use them without importing the Prisma client.

export const EDUCATION_LEVELS = [
  "PRIMARY",
  "SECONDARY",
  "TVET",
  "UNDERGRAD_LOWER",
  "UNDERGRAD_UPPER",
  "POSTGRAD",
] as const;

export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const LEVEL_INFO: Record<EducationLevel, { label: string; short: string; who: string }> = {
  PRIMARY: { label: "Primary", short: "Primary", who: "About ages 8–12. Pictures first, short steps, block coding." },
  SECONDARY: { label: "Secondary school", short: "Secondary", who: "About ages 12–18. Build-and-test projects linked to physics and maths." },
  TVET: { label: "TVET / diploma", short: "TVET", who: "Technical and vocational training. Datasheets, protocols and bench skills." },
  UNDERGRAD_LOWER: { label: "University years 1–2", short: "Uni 1–2", who: "Circuit analysis, embedded programming and lab reports." },
  UNDERGRAD_UPPER: { label: "University years 3–4", short: "Uni 3–4", who: "Control, signals, RTOS, PCB design and capstone projects." },
  POSTGRAD: { label: "Master's / PhD", short: "Postgrad", who: "Research: experiments, data acquisition, learning analytics." },
};

export const DEFAULT_LEVEL: EducationLevel = "SECONDARY";

export function isEducationLevel(value: unknown): value is EducationLevel {
  return typeof value === "string" && (EDUCATION_LEVELS as readonly string[]).includes(value);
}

/** Reads a level from untrusted input (a form field, a query string). Unknown values return null. */
export function parseEducationLevel(value: unknown): EducationLevel | null {
  return isEducationLevel(value) ? value : null;
}

/** 0 for PRIMARY up to 5 for POSTGRAD, for sorting and "at or below my level" filters. */
export function levelRank(level: EducationLevel) {
  return EDUCATION_LEVELS.indexOf(level);
}

/** True when content marked `contentLevel` suits a learner working at `learnerLevel` or above. */
export function suitsLevel(contentLevel: EducationLevel, learnerLevel: EducationLevel) {
  return levelRank(contentLevel) <= levelRank(learnerLevel);
}
