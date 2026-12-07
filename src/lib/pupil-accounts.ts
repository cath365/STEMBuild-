// Pupil accounts that a teacher creates from a class list: no email needed. Each pupil gets a short
// username and an easy-to-type password of three words and a number (at least 12 characters, as every
// STEMBuild password must be). Their stored email is a placeholder on the reserved ".invalid" domain,
// so it can never receive mail.

import { randomInt } from "node:crypto";

export const PUPIL_EMAIL_DOMAIN = "pupils.stembuild.invalid";
export const MAX_PUPILS_PER_BATCH = 60;

const WORDS = ["apple", "amber", "bird", "blue", "brave", "bright", "cloud", "coral", "delta", "eagle", "earth", "field", "flame", "forest", "garden", "gold", "green", "happy", "hill", "honey", "island", "jolly", "kite", "lake", "leaf", "lemon", "lion", "lucky", "maple", "mango", "moon", "noble", "ocean", "olive", "orbit", "panda", "pearl", "pilot", "planet", "plum", "quick", "rain", "river", "robot", "rocket", "ruby", "silver", "sky", "smart", "solar", "spark", "star", "stone", "storm", "sun", "swift", "tiger", "tulip", "valley", "water", "wave", "wind", "zebra"];

/** Three words and a two-digit number, e.g. "river-tiger-moon-42". */
export function pupilPassword(): string {
  const w = () => WORDS[randomInt(WORDS.length)];
  return `${w()}-${w()}-${w()}-${randomInt(10, 100)}`;
}

/** A username from a pupil's name: first name plus the first letter of the last name, lower case, letters only. */
export function usernameBase(name: string): string {
  const parts = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  const base = (parts[0] ?? "pupil").slice(0, 16) + (parts.length > 1 ? parts[parts.length - 1][0] : "");
  return base.length >= 2 ? base : "pupil";
}

/** A free username: the base, then base2, base3 … (checked against `taken`, which is updated). */
export function uniqueUsername(name: string, taken: Set<string>): string {
  const base = usernameBase(name);
  let u = base, n = 2;
  while (taken.has(u)) u = `${base}${n++}`;
  taken.add(u);
  return u;
}

export const pupilEmail = (username: string) => `${username}@${PUPIL_EMAIL_DOMAIN}`;
export const isPupilEmail = (email: string) => email.endsWith(`@${PUPIL_EMAIL_DOMAIN}`);

/** The pupils' names from a pasted class list: one per line (or comma-separated); blanks and repeats dropped. */
export function parseClassList(text: string): { names: string[]; error?: string } {
  const names = [...new Set(text.split(/[\n,;]+/).map((s) => s.trim().replace(/\s+/g, " ")).filter((s) => s.length > 0))];
  const bad = names.find((n) => n.length < 2 || n.length > 80);
  if (bad) return { names: [], error: `"${bad.slice(0, 40)}" is not a usable name (2 to 80 characters).` };
  if (!names.length) return { names: [], error: "Type or paste the pupils' names, one per line." };
  if (names.length > MAX_PUPILS_PER_BATCH) return { names: [], error: `Add at most ${MAX_PUPILS_PER_BATCH} pupils at a time.` };
  return { names };
}

/** A username typed at sign-in: lower case, letters and digits only. */
export const cleanUsername = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
