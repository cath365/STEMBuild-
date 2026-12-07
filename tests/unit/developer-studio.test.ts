import test from "node:test";
import assert from "node:assert/strict";
import { runJsTests } from "../../src/lib/equipment/coding";
import { CPP_TESTS, cppHarness, DEV_EXERCISES, languagesOf, readCppResults, starterFor } from "../../src/lib/dev/exercises";
import { emptyRepo, git, writeFile, type Repo } from "../../src/lib/equipment/gitsim";
import { emptyHub, mergePull, openPull, pullDiff, runTestFiles, updatePull } from "../../src/lib/dev/hub";
import { newShell, resolvePath, runShell, split, NODE_WORKER_SOURCE } from "../../src/lib/dev/shell";
import { decodeJwt, newApiState, practiceApi, PRACTICE_HOST, PRACTICE_TOKEN } from "../../src/lib/dev/api";
import { sameRows, SQL_EXERCISES } from "../../src/lib/dev/sql";
import { WEB_PROJECTS, webDocument } from "../../src/lib/dev/web";
import { ALL_KEYS, TRACKS } from "../../src/lib/dev/careers";
import { CI_WORKER_SOURCE } from "../../src/lib/dev/hub";

test("every exercise's JavaScript and TypeScript-free solution passes its own tests, and every starter fails", () => {
  assert.ok(DEV_EXERCISES.length >= 25);
  for (const ex of DEV_EXERCISES) {
    const ok = runJsTests(ex.solution.js!, ex.tests);
    assert.ok(ok.results.every((r) => r.pass), `${ex.id}: ${JSON.stringify(ok.results.filter((r) => !r.pass))}`);
    const bad = runJsTests(ex.starter.js!, ex.tests);
    assert.ok(bad.results.some((r) => !r.pass), `${ex.id} starter should not pass`);
    assert.ok(ex.tests.some((t) => t.hidden), `${ex.id} has a hidden test`);
    assert.ok(languagesOf(ex).includes("py") && ex.solution.py, `${ex.id} has Python`);
  }
});

test("C++ exercises: harness prints each check and the reader scores it", () => {
  for (const id of Object.keys(CPP_TESTS)) {
    const ex = DEV_EXERCISES.find((e) => e.id === id)!;
    assert.ok(starterFor(ex, "cpp") && ex.solution.cpp, id);
    const sketch = cppHarness(ex.solution.cpp!, CPP_TESTS[id]);
    assert.match(sketch, /#line 1 "main.cpp"/);
    assert.match(sketch, /@@DONE/);
  }
  const r = readCppResults("hello\r\n@@3\tFizz\r\n@@10\tBuzz\r\n@@DONE\r\n", CPP_TESTS.fizzbuzz.slice(0, 3));
  assert.equal(r.done, true);
  assert.deepEqual(r.results.map((x) => x.pass), [true, true, false]);
  assert.deepEqual(r.logs, ["hello"]);
  assert.equal(starterFor(DEV_EXERCISES.find((e) => e.id === "palindrome")!, "cpp"), null);
});

test("git remote: push, rejected push after a teammate's commit, pull, then push", () => {
  let r: Repo = emptyRepo({ "a.txt": "one\n" });
  const run = (c: string) => { const x = git(r, c); r = x.repo; return x.out; };
  run("git init"); run("git add ."); run('git commit -m "first"');
  assert.match(run("git push origin main"), /No configured push destination/);
  run("git remote add origin https://git.example/x.git");
  assert.match(run("git remote -v"), /origin\thttps:\/\/git.example\/x.git \(push\)/);
  assert.match(run("git push -u origin main"), /\[new branch\]\s+main -> main/);
  assert.equal(run("git push origin main"), "Everything up-to-date");
  // A teammate's commit lands on the host.
  const base = r.remote!.branches.main!;
  r = structuredClone(r);
  r.commits.t1 = { id: "t1", parents: [base], message: "teammate", tree: { "a.txt": "one\n", "b.txt": "two\n" } };
  r.remote!.branches.main = "t1";
  r = writeFile(r, "a.txt", "one\nmine\n"); run("git add ."); run('git commit -m "mine"');
  assert.match(run("git push origin main"), /rejected/);
  const pulled = run("git pull origin main");
  assert.match(pulled, /Merge made by the 'ort' strategy/);
  assert.equal(r.work["b.txt"], "two\n");
  assert.match(run("git push origin main"), /main -> main/);
  assert.match(git(writeFile(r, "a.txt", "changed\n"), "git diff").out, /-one\n-mine\n\+changed/);
});

test("pull request: diff, CI really runs the tests, protection blocks, merge creates a merge commit", () => {
  let r: Repo = emptyRepo({ "src/m.js": "module.exports = (a, b) => a + b;\n", "tests/m.test.js": "const assert = require('assert');\nconst add = require('../src/m');\nassert.strictEqual(add(2, 2), 4);\n" });
  const run = (c: string) => { const x = git(r, c); r = x.repo; return x.out; };
  run("git init"); run("git add ."); run('git commit -m "first"'); run("git remote add origin https://h/x.git"); run("git push -u origin main");
  run("git switch -c feature");
  r = writeFile(r, "src/m.js", "module.exports = (a, b) => a - b;\n");
  run("git add ."); run('git commit -m "oops"'); run("git push -u origin feature");
  let hub = emptyHub();
  assert.match(openPull(r, hub, { head: "nope", base: "main", title: "x" }).error!, /not on the host/);
  hub = openPull(r, hub, { head: "feature", base: "main", title: "Change add" }).hub;
  const pr = hub.pulls[0];
  const diff = pullDiff(r, pr);
  assert.deepEqual(diff.map((d) => d.file), ["src/m.js"]);
  assert.ok(diff[0].lines.some((l) => l.op === "+" && l.text.includes("a - b")));
  const ci = runTestFiles(r.commits[r.remote!.branches.feature!].tree);
  assert.equal(ci[0].pass, false);
  assert.match(ci[0].output, /AssertionError: Expected 4, got 0/);
  hub = updatePull(hub, 1, { checks: { status: "failed", commit: r.remote!.branches.feature!, files: ci } });
  assert.match(mergePull(r, hub, 1, { requireChecks: true, requireReview: true }).error!, /checks must pass/);
  // Fix, push, CI passes, approve, merge.
  r = writeFile(r, "src/m.js", "module.exports = (a, b) => a + b; // fixed\n");
  run("git add ."); run('git commit -m "fix"'); run("git push origin feature");
  const ci2 = runTestFiles(r.commits[r.remote!.branches.feature!].tree);
  assert.equal(ci2[0].pass, true);
  hub = updatePull(hub, 1, { checks: { status: "passed", commit: r.remote!.branches.feature!, files: ci2 } });
  assert.match(mergePull(r, hub, 1, { requireChecks: true, requireReview: true }).error!, /review is required/);
  hub = updatePull(hub, 1, { approved: true });
  const m = mergePull(r, hub, 1, { requireChecks: true, requireReview: true });
  assert.equal(m.error, undefined);
  assert.equal(m.hub.pulls[0].state, "merged");
  const mergeCommit = m.repo.commits[m.repo.remote!.branches.main!];
  assert.equal(mergeCommit.parents.length, 2);
  assert.match(mergeCommit.tree["src/m.js"], /fixed/);
  r = m.repo;
  run("git switch main");
  assert.match(run("git pull origin main"), /Fast-forward/);
  assert.match(r.work["src/m.js"], /fixed/);
});

test("CI worker source is self-contained and runs in a fresh scope", () => {
  const results: unknown[] = [];
  const self = { postMessage: (m: unknown) => results.push(m), onmessage: null as null | ((e: { data: unknown }) => void) };
  new Function("self", CI_WORKER_SOURCE)(self);
  self.onmessage!({ data: { tree: { "a.test.js": "require('assert').equal(1, 1); console.log('hi');" } } });
  assert.deepEqual(results, [[{ file: "a.test.js", pass: true, output: "hi\n✓ all assertions passed" }]]);
  const out: unknown[] = [];
  const self2 = { postMessage: (m: unknown) => out.push(m), onmessage: null as null | ((e: { data: unknown }) => void) };
  new Function("self", NODE_WORKER_SOURCE)(self2);
  self2.onmessage!({ data: { files: { "app.js": "const m = require('./lib/x'); console.log(m.v, process.argv[2]);", "lib/x.js": "exports.v = 42;" }, entry: "app.js", args: ["go"] } });
  assert.deepEqual(out, [{ out: "42 go", code: 0 }]);
});

test("shell: folders, files, redirects, errors and handing node/npm/curl to the page", () => {
  let repo = emptyRepo({ "README.md": "# hi\n", "src/a.js": "x\n" });
  let sh = newShell();
  const run = (c: string) => { const r = runShell(repo, sh, c); repo = r.repo; sh = r.shell; return r; };
  assert.equal(run("ls").out, "README.md  src/");
  assert.equal(run("cd src").out, ""); assert.equal(run("pwd").out, "/project/src");
  assert.equal(run("ls").out, "a.js");
  run("echo hello world > b.txt"); run("echo again >> b.txt");
  assert.equal(repo.work["src/b.txt"], "hello world\nagain\n");
  assert.equal(run("cat b.txt").out, "hello world\nagain");
  assert.equal(run("grep -n again b.txt").out, "2:again");
  assert.match(run("cat nope").out, /No such file/);
  run("cd .."); run("mkdir docs"); assert.match(run("ls").out, /docs\//);
  run("mv src/b.txt docs"); assert.ok("docs/b.txt" in repo.work && !("src/b.txt" in repo.work));
  assert.match(run("rm docs").out, /Is a directory/);
  run("rm -r docs"); assert.ok(!("docs/b.txt" in repo.work));
  assert.deepEqual(run("node src/a.js").exec, { kind: "node", file: "src/a.js", args: [] });
  assert.deepEqual(run("npm test").exec, { kind: "npm-test" });
  const c = run(`curl -X POST -d '{"a":1}' ${PRACTICE_HOST}/sensors`).exec;
  assert.deepEqual(c, { kind: "curl", url: `${PRACTICE_HOST}/sensors`, method: "POST", body: '{"a":1}', headers: { "Content-Type": "application/json" } });
  assert.match(run("git status").out, /not a git repository/);
  run("git init"); assert.match(run("git status").out, /Untracked files/);
  assert.match(run("frobnicate").out, /command not found/);
  assert.equal(resolvePath("a/b", "../../c"), "c");
  // Quotes work as in bash.
  assert.deepEqual(split(`echo "it's 'quoted'" > f.js`), ["echo", "it's 'quoted'", ">", "f.js"]);
  assert.deepEqual(split("echo require('x');"), ["echo", "require(x);"]);
  assert.deepEqual(split(String.raw`echo a\ b "c\"d" >>log`), ["echo", "a b", 'c"d', ">>", "log"]);
  run(`echo "assert.strictEqual(f(80), 'DAMP');" > t.js`);
  assert.equal(repo.work["t.js"], "assert.strictEqual(f(80), 'DAMP');\n");
  assert.equal(resolvePath("a", "/project/x"), "x");
});

test("practice API: CRUD with status codes, validation and token auth", () => {
  let s = newApiState();
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) => { const r = practiceApi(s, { method, url: PRACTICE_HOST + path, headers, body: body === undefined ? undefined : JSON.stringify(body) }); s = r.state; return r.res; };
  assert.equal(JSON.parse(call("GET", "/sensors").body).length, 2);
  const created = call("POST", "/sensors", { name: "Tank", kind: "level", value: 70 });
  assert.equal(created.status, 201); assert.equal(created.headers.location, "/sensors/3");
  assert.equal(call("POST", "/sensors", { name: "", value: "x" }).status, 422);
  assert.equal(call("POST", "/sensors", { name: "a" }, {}).status, 415);
  assert.equal(call("PATCH", "/sensors/3", { value: 10 }).status, 200);
  assert.equal(JSON.parse(call("GET", "/sensors/3").body).value, 10);
  assert.equal(call("DELETE", "/sensors/3").status, 204);
  assert.equal(call("GET", "/sensors/3").status, 404);
  assert.equal(call("PUT", "/sensors").status, 405);
  assert.equal(call("GET", "/secure/profile").status, 401);
  assert.equal(JSON.parse(call("POST", "/login", { username: "learner", password: "stembuild" }).body).token, PRACTICE_TOKEN);
  assert.equal(call("GET", "/secure/profile", undefined, { Authorization: `Bearer ${PRACTICE_TOKEN}` }).status, 200);
  assert.deepEqual(decodeJwt("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig"), { header: { alg: "HS256" }, payload: { sub: "x" } });
  assert.ok("error" in decodeJwt("nope"));
});

test("SQL result comparison: order, columns and rows", () => {
  const want = { columns: ["a"], values: [[1], [2]] };
  assert.equal(sameRows({ columns: ["x"], values: [[2], [1]] }, want, false).ok, true);
  assert.match(sameRows({ columns: ["x"], values: [[2], [1]] }, want, true).why!, /Row 1/);
  assert.match(sameRows({ columns: ["x", "y"], values: [[1, 1]] }, want, false).why!, /column/);
  assert.match(sameRows({ columns: ["x"], values: [[1]] }, want, false).why!, /2 rows/);
  assert.ok(SQL_EXERCISES.every((e) => /;\s*$/.test(e.answer)));
});

test("web projects build a sandboxed page with checks, storage and line numbers", () => {
  for (const p of WEB_PROJECTS) {
    const doc = webDocument(p.files, p.checks, "run1", { k: "v" });
    assert.match(doc, /^<!DOCTYPE html>/);
    assert.ok(doc.includes(p.files.js));
    assert.ok(doc.includes('"stembuildWeb":"run1"') || doc.includes("stembuildWeb: \"run1\""));
    assert.ok(!doc.includes("JS_LINE"));
    for (const c of p.checks) assert.doesNotThrow(() => new Function(c.test), `${p.id}/${c.name} compiles`);
  }
});

test("career tracks: every step opens something real and every key can be earned", () => {
  const earnable = new Set([
    ...DEV_EXERCISES.map((e) => `ex:${e.id}`), ...SQL_EXERCISES.map((e) => `sql:${e.id}`), ...WEB_PROJECTS.map((p) => `web:${p.id}`),
    "ts:any", "cpp:any", "py:pandas", "api:post-201", "api:auth", "api:hash-cracked", "api:curl", "sql:injection-fixed",
    "git:commit", "git:push", "git:pr-merged", "ci:passed", "term:basics", "term:node", "debug:used",
  ]);
  for (const k of ALL_KEYS) assert.ok(earnable.has(k), `${k} can be earned`);
  for (const t of TRACKS) for (const s of t.steps) if (s.open && s.tab === "code") assert.ok(DEV_EXERCISES.some((e) => e.id === s.open) || s.open.startsWith("playground"), `${t.id}: ${s.open}`);
  for (const t of TRACKS) for (const s of t.steps) if (s.open && s.tab === "web") assert.ok(WEB_PROJECTS.some((p) => p.id === s.open), `${t.id}: ${s.open}`);
  assert.equal(TRACKS.length, 7);
});
