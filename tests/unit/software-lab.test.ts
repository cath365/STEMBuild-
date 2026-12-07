import test from "node:test";
import assert from "node:assert/strict";
import { EXERCISES, WORKER_SOURCE, deepEqual, pythonHarness, runJsTests } from "../../src/lib/equipment/coding";
import { emptyRepo, git, hasConflictMarkers, writeFile, type Repo } from "../../src/lib/equipment/gitsim";

test("every exercise: the starter fails, the reference solution passes every test (JavaScript)", () => {
  for (const ex of EXERCISES) {
    const start = runJsTests(ex.starter.js, ex.tests);
    assert.ok(start.results.some((r) => !r.pass), `${ex.id}: starter should not already pass`);
    const sol = runJsTests(ex.solution.js, ex.tests);
    for (const r of sol.results) assert.ok(r.pass, `${ex.id} / ${r.name}: got ${r.got}, expected ${r.expected} ${r.error ?? ""}`);
    assert.ok(ex.tests.some((t) => t.hidden), `${ex.id} has hidden tests, like real CI`);
  }
});

test("test runner reports errors and captures console output", () => {
  const r = runJsTests("function f(x) { console.log('x is', x); return x.toFixed(1); }", [{ name: "crash", call: "f(undefined)", expect: "1.0" }, { name: "ok", call: "f(1)", expect: "1.0" }]);
  assert.match(r.results[0].error ?? "", /TypeError/);
  assert.equal(r.results[1].pass, true);
  assert.deepEqual(r.logs, ["x is undefined", "x is 1"]);
  assert.ok(deepEqual(0.1 + 0.2, 0.3), "floating point compared with tolerance");
  assert.ok(!deepEqual({ a: 1 }, { a: 1, b: 2 }));
});

test("the browser worker source is self-contained (survives minification)", () => {
  assert.match(WORKER_SOURCE, /function deepEqual\(a, b, tol\)/);
  assert.doesNotThrow(() => new Function(WORKER_SOURCE.replace("self.onmessage", "const _unused")));
});

test("Python harness wraps the learner's code with every test case", () => {
  const src = pythonHarness(EXERCISES[0].solution.py, EXERCISES[0].tests);
  assert.match(src, /^def toFahrenheit/);
  assert.match(src, /json\.loads\(/);
  assert.ok(EXERCISES.every((e) => e.solution.py.includes(`def ${e.fn}(`)), "every exercise has a Python solution with the same name");
  assert.match(pythonHarness("x=1", [{ name: "b", call: "f(true, null)", expect: false }]), /f\(True, None\)/, "JS literals become Python ones");
});

const run = (repo: Repo, ...cmds: string[]) => cmds.reduce((acc, c) => { const r = git(acc.repo, c); return { repo: r.repo, out: r.out }; }, { repo, out: "" });

test("git: init, add, commit, status and log print what real git prints", () => {
  let r = emptyRepo({ "README.md": "# Farm monitor\n" });
  assert.match(git(r, "git status").out, /^fatal: not a git repository/);
  r = git(r, "git init").repo;
  let s = git(r, "git status").out;
  assert.match(s, /On branch main\n\nNo commits yet/);
  assert.match(s, /Untracked files:\n {2}\(use "git add <file>\.\.\." to include in what will be committed\)\n\tREADME\.md/);
  r = git(r, "git add README.md").repo;
  assert.match(git(r, "git status").out, /Changes to be committed:[\s\S]*\tnew file: {3}README\.md/);
  const c = git(r, 'git commit -m "Add README"');
  assert.match(c.out, /^\[main \(root-commit\) [0-9a-f]{7}\] Add README\n 1 file changed, 1 insertion\(\+\)$/);
  r = c.repo;
  assert.match(git(r, "git status").out, /nothing to commit, working tree clean/);
  r = writeFile(r, "README.md", "# Farm monitor\nReads soil moisture.\n");
  assert.match(git(r, "git status").out, /Changes not staged for commit:[\s\S]*\tmodified: {3}README\.md/);
  assert.match(git(r, "git log --oneline").out, /^[0-9a-f]{7} \(HEAD -> main\) Add README$/);
  assert.match(git(r, "git commit -m").out, /empty commit message/);
  assert.match(git(r, "git push").out, /No configured push destination/);
  assert.match(git(r, "git frobnicate").out, /'frobnicate' is not a git command/);
});

test("git: branches, fast-forward merge, and a real merge conflict resolved by the learner", () => {
  let { repo } = run(writeFile(emptyRepo(), "app.js", "const pin = 9;\n"), "git init", "git add .", 'git commit -m "Initial"');
  repo = git(repo, "git switch -c feature").repo;
  repo = writeFile(repo, "app.js", "const pin = 10;\n");
  repo = run(repo, "git add app.js", 'git commit -m "Use pin 10"').repo;
  assert.match(git(repo, "git branch").out, /^\* feature\n {2}main$/, "git lists branches alphabetically, current one starred");
  repo = git(repo, "git checkout main").repo;
  assert.equal(repo.work["app.js"], "const pin = 9;\n", "switching branches changes the files");
  const ff = git(repo, "git merge feature");
  assert.match(ff.out, /^Updating [0-9a-f]{7}\.\.[0-9a-f]{7}\nFast-forward/);

  // Now diverge: both branches change the same line.
  repo = run(ff.repo, "git switch -c other").repo;
  repo = run(writeFile(repo, "app.js", "const pin = 11;\n"), "git add .", 'git commit -m "Pin 11"').repo;
  repo = git(repo, "git switch main").repo;
  repo = run(writeFile(repo, "app.js", "const pin = 12;\n"), "git add .", 'git commit -m "Pin 12"').repo;
  const m = git(repo, "git merge other");
  assert.match(m.out, /Auto-merging app\.js\nCONFLICT \(content\): Merge conflict in app\.js\nAutomatic merge failed; fix conflicts and then commit the result\./);
  repo = m.repo;
  assert.ok(hasConflictMarkers(repo.work["app.js"]));
  assert.equal(repo.work["app.js"], "<<<<<<< HEAD\nconst pin = 12;\n=======\nconst pin = 11;\n>>>>>>> other\n");
  assert.match(git(repo, "git status").out, /You have unmerged paths\.[\s\S]*\tboth modified: {3}app\.js/);
  assert.match(git(repo, 'git commit -m "merge"').out, /Committing is not possible because you have unmerged files/);
  repo = writeFile(repo, "app.js", "const pin = 12;\n");
  repo = git(repo, "git add app.js").repo;
  assert.match(git(repo, "git status").out, /All conflicts fixed but you are still merging/);
  const done = git(repo, 'git commit -m "Merge other: keep pin 12"');
  assert.match(done.out, /^\[main [0-9a-f]{7}\] Merge other: keep pin 12/);
  assert.match(git(done.repo, "git log").out, /Merge: [0-9a-f]{7} [0-9a-f]{7}/, "a merge commit has two parents");
});

test("git: clean three-way merge of different files", () => {
  let { repo } = run(writeFile(writeFile(emptyRepo(), "a.txt", "a\n"), "b.txt", "b\n"), "git init", "git add .", 'git commit -m "base"', "git switch -c side");
  repo = run(writeFile(repo, "b.txt", "b2\n"), "git add .", 'git commit -m "side"', "git switch main").repo;
  repo = run(writeFile(repo, "a.txt", "a2\n"), "git add .", 'git commit -m "main"').repo;
  const m = git(repo, "git merge side");
  assert.match(m.out, /^Merge made by the 'ort' strategy\./);
  assert.deepEqual(m.repo.work, { "a.txt": "a2\n", "b.txt": "b2\n" });
});
