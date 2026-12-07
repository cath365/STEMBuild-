// Parses a class list pasted or uploaded by an administrator: name, email, optional role and class code.
// Accepts a header row in any order ("Name, Email, Role, Class") or plain rows in that order.
import { validateDisplayName, validateEmail } from "@/lib/account-tokens";

export type ImportRole = "STUDENT" | "TEACHER" | "ADMIN";
export type ImportRow = { line: number; name: string; email: string; role: ImportRole; classCode: string | null };
export const MAX_IMPORT_ROWS = 300;

/** Splits CSV text into rows of cells, honouring double quotes ("Banda, Mwila"). Tabs work too (pasted from a spreadsheet). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    if (!raw.trim()) { rows.push([]); continue; }
    const separator = raw.includes("\t") && !raw.includes(",") ? "\t" : ",";
    const cells: string[] = [];
    let cell = "", quoted = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (quoted) {
        if (ch === '"' && raw[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && !cell.trim()) quoted = true;
      else if (ch === separator) { cells.push(cell.trim()); cell = ""; }
      else cell += ch;
    }
    cells.push(cell.trim());
    rows.push(cells);
  }
  return rows;
}

const HEADERS: Record<string, "name" | "email" | "role" | "class"> = {
  name: "name", "full name": "name", "display name": "name", learner: "name", student: "name", teacher: "name",
  email: "email", "e-mail": "email", "email address": "email",
  role: "role", type: "role",
  class: "class", "class code": "class", "join code": "class", code: "class",
};

function role(value: string): ImportRole | null {
  const v = value.trim().toLowerCase();
  if (!v || v === "student" || v === "learner" || v === "pupil") return "STUDENT";
  if (v === "teacher") return "TEACHER";
  if (v === "admin" || v === "administrator") return "ADMIN";
  return null;
}

export function parseImport(text: string): { rows: ImportRow[]; errors: { line: number; message: string }[] } {
  const table = parseCsv(text);
  const errors: { line: number; message: string }[] = [];
  const rows: ImportRow[] = [];
  const first = table.findIndex((r) => r.some((c) => c));
  if (first < 0) return { rows, errors: [{ line: 1, message: "The list is empty." }] };
  const header = table[first].map((c) => HEADERS[c.toLowerCase()]);
  const hasHeader = header.includes("email");
  const col = (name: "name" | "email" | "role" | "class", fallback: number) => (hasHeader ? header.indexOf(name) : fallback);
  const idx = { name: col("name", 0), email: col("email", 1), role: col("role", 2), class: col("class", 3) };
  if (hasHeader && idx.name < 0) return { rows, errors: [{ line: first + 1, message: 'Add a "Name" column.' }] };
  const seen = new Set<string>();
  for (let i = hasHeader ? first + 1 : first; i < table.length; i++) {
    const cells = table[i];
    if (!cells.some((c) => c)) continue;
    const line = i + 1;
    const name = validateDisplayName(cells[idx.name] ?? "");
    const email = validateEmail(cells[idx.email] ?? "");
    const r = role(idx.role >= 0 ? cells[idx.role] ?? "" : "");
    if ("error" in name) { errors.push({ line, message: name.error ?? "Enter a name." }); continue; }
    if ("error" in email) { errors.push({ line, message: `${email.error} (${cells[idx.email] || "blank"})` }); continue; }
    if (!r) { errors.push({ line, message: `Unknown role "${cells[idx.role]}". Use student, teacher or admin.` }); continue; }
    if (seen.has(email.value)) { errors.push({ line, message: `${email.value} appears twice in the list.` }); continue; }
    seen.add(email.value);
    rows.push({ line, name: name.value, email: email.value, role: r, classCode: idx.class >= 0 ? (cells[idx.class] || "").trim() || null : null });
  }
  if (rows.length > MAX_IMPORT_ROWS) return { rows: [], errors: [{ line: 1, message: `Import up to ${MAX_IMPORT_ROWS} people at a time; this list has ${rows.length}. Split it into smaller lists.` }] };
  return { rows, errors };
}
