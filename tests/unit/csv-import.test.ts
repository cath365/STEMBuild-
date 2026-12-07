import test from "node:test";
import assert from "node:assert/strict";
import { MAX_IMPORT_ROWS, parseCsv, parseImport } from "../../src/lib/csv-import";

test("CSV cells: quotes, escaped quotes, tabs from spreadsheets, BOM", () => {
  assert.deepEqual(parseCsv('"Banda, Mwila",mwila@x.zm\n'), [["Banda, Mwila", "mwila@x.zm"], []]);
  assert.deepEqual(parseCsv('"He said ""hi""",a@b.zm'), [['He said "hi"', "a@b.zm"]]);
  assert.deepEqual(parseCsv("Chanda Phiri\tchanda@x.zm\tteacher"), [["Chanda Phiri", "chanda@x.zm", "teacher"]]);
  assert.deepEqual(parseCsv("﻿Name,Email"), [["Name", "Email"]]);
});

test("a header row can be in any order; roles and class codes are read", () => {
  const { rows, errors } = parseImport("Email,Class,Name,Role\nmwila@x.zm,STEM-1A2B3C,Mwila Banda,student\nTEMBO@X.ZM,,Mrs Tembo,Teacher");
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map((r) => [r.name, r.email, r.role, r.classCode]), [["Mwila Banda", "mwila@x.zm", "STUDENT", "STEM-1A2B3C"], ["Mrs Tembo", "tembo@x.zm", "TEACHER", null]]);
});

test("without a header, columns are name, email, role, class; role defaults to student", () => {
  const { rows } = parseImport("Mwila Banda,mwila@x.zm\n\nChanda Phiri,chanda@x.zm,admin");
  assert.deepEqual(rows.map((r) => [r.line, r.role]), [[1, "STUDENT"], [3, "ADMIN"]]);
});

test("bad rows are reported by line and skipped; good rows still import", () => {
  const { rows, errors } = parseImport("Name,Email,Role\nMwila Banda,not-an-email\nChanda,chanda@x.zm,headteacher\nA,a@x.zm\nDup One,dup@x.zm\nDup Two,DUP@x.zm\nGood Person,good@x.zm");
  assert.deepEqual(rows.map((r) => r.email), ["dup@x.zm", "good@x.zm"]);
  assert.deepEqual(errors.map((e) => e.line), [2, 3, 4, 6]);
  assert.match(errors[1].message, /Unknown role "headteacher"/);
  assert.match(errors[3].message, /appears twice/);
});

test("very large lists are refused as a whole", () => {
  const list = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `Learner ${i},l${i}@x.zm`).join("\n");
  const { rows, errors } = parseImport(list);
  assert.equal(rows.length, 0);
  assert.match(errors[0].message, /up to 300/);
  assert.match(parseImport("   \n").errors[0].message, /empty/);
});
