// Pull requests on the practice Git host: open a PR from a pushed branch, see its diff, run the
// project's tests on the PR's code (CI), review it, and merge it into the base branch on the host
// the way GitHub, GitLab and Bitbucket do. The tests really run (see runTestFiles).

import { commitHash, isAncestor, lineDiff, mergeBase, mergeTrees, type Files, type Repo } from "@/lib/equipment/gitsim";

export type CheckRun = { status: "passed" | "failed" | "none"; commit: string; files: { file: string; pass: boolean; output: string }[] };
export type PullRequest = {
  number: number; title: string; body: string; head: string; base: string;
  state: "open" | "merged" | "closed"; comments: { author: string; text: string }[];
  approved: boolean; checks: CheckRun | null; mergedAs?: string;
};
export type Hub = { pulls: PullRequest[] };
export const emptyHub = (): Hub => ({ pulls: [] });

const remoteTree = (r: Repo, branch: string): Files => { const id = r.remote?.branches[branch]; return id ? r.commits[id].tree : {}; };

export function openPull(r: Repo, hub: Hub, o: { head: string; base: string; title: string; body?: string }): { hub: Hub; error?: string } {
  if (!r.remote) return { hub, error: "Add a remote and push a branch first (git remote add origin …, git push -u origin my-branch)." };
  if (!r.remote.branches[o.head]) return { hub, error: `The branch '${o.head}' is not on the host yet: git push -u origin ${o.head}` };
  if (!(o.base in r.remote.branches)) return { hub, error: `The base branch '${o.base}' is not on the host.` };
  if (o.head === o.base) return { hub, error: "Choose two different branches." };
  if (isAncestor(r, r.remote.branches[o.head], r.remote.branches[o.base])) return { hub, error: `There is nothing to compare: '${o.base}' already has every commit in '${o.head}'.` };
  if (hub.pulls.some((p) => p.state === "open" && p.head === o.head && p.base === o.base)) return { hub, error: "A pull request for these branches is already open." };
  const pr: PullRequest = { number: hub.pulls.length + 1, title: o.title.trim() || o.head, body: o.body ?? "", head: o.head, base: o.base, state: "open", comments: [], approved: false, checks: null };
  return { hub: { pulls: [...hub.pulls, pr] } };
}

/** Files changed by the PR: the head branch compared with where it split from the base. */
export function pullDiff(r: Repo, pr: PullRequest) {
  const head = r.remote?.branches[pr.head] ?? null, base = r.remote?.branches[pr.base] ?? null;
  const from = head && base ? mergeBase(r, base, head) : null;
  const before = from ? r.commits[from].tree : {}, after = remoteTree(r, pr.head);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().filter((f) => before[f] !== after[f])
    .map((file) => ({ file, status: !(file in before) ? "added" : !(file in after) ? "deleted" : "modified", lines: lineDiff(before[file] ?? "", after[file] ?? "") }));
}

/** Can the PR merge cleanly into its base on the host? */
export function mergeable(r: Repo, pr: PullRequest): { ok: boolean; conflicts: string[] } {
  const head = r.remote?.branches[pr.head] ?? null, base = r.remote?.branches[pr.base] ?? null;
  if (!head) return { ok: false, conflicts: [] };
  if (!base || isAncestor(r, base, head)) return { ok: true, conflicts: [] };
  const from = mergeBase(r, base, head);
  const { conflicts } = mergeTrees(from ? r.commits[from].tree : {}, r.commits[base].tree, r.commits[head].tree, pr.head);
  return { ok: conflicts.length === 0, conflicts };
}

/** Merge on the host: a merge commit on the base branch (GitHub's default "Create a merge commit"). */
export function mergePull(r: Repo, hub: Hub, n: number, o: { requireChecks: boolean; requireReview: boolean }): { repo: Repo; hub: Hub; error?: string } {
  const pr = hub.pulls.find((p) => p.number === n);
  if (!pr || pr.state !== "open" || !r.remote) return { repo: r, hub, error: "This pull request is not open." };
  const head = r.remote.branches[pr.head] ?? null, base = r.remote.branches[pr.base] ?? null;
  if (o.requireChecks && (!pr.checks || pr.checks.commit !== head || pr.checks.status !== "passed")) return { repo: r, hub, error: "Branch protection: the checks must pass on the latest commit before merging." };
  if (o.requireReview && !pr.approved) return { repo: r, hub, error: "Branch protection: an approving review is required." };
  const m = mergeable(r, pr);
  if (!m.ok) return { repo: r, hub, error: `This branch has conflicts that must be resolved: ${m.conflicts.join(", ")}. Merge ${pr.base} into ${pr.head} on your computer (git pull origin ${pr.base}), fix the conflict, commit and push.` };
  const repo: Repo = structuredClone(r);
  const from = base && head ? mergeBase(repo, base, head) : null;
  const { merged } = mergeTrees(from ? repo.commits[from].tree : {}, base ? repo.commits[base].tree : {}, repo.commits[head!].tree, pr.head);
  repo.counter++;
  const message = `Merge pull request #${pr.number} from ${pr.head}`;
  const id = commitHash(`${message}|${base},${head}|${JSON.stringify(merged)}|${repo.counter}`);
  repo.commits[id] = { id, parents: [base, head].filter((x): x is string => !!x), message: `${message}\n\n${pr.title}`, tree: merged };
  repo.remote!.branches[pr.base] = id;
  return { repo, hub: { pulls: hub.pulls.map((p) => (p.number === n ? { ...p, state: "merged", mergedAs: id } : p)) } };
}

export const updatePull = (hub: Hub, n: number, change: Partial<PullRequest>): Hub => ({ pulls: hub.pulls.map((p) => (p.number === n ? { ...p, ...change } : p)) });

/**
 * Runs every *.test.js file in a tree with a tiny CommonJS loader (require('./file') loads the
 * tree's files; require('assert') is a small assert library). A test file passes when it runs to
 * the end without throwing. In the browser this runs inside a Web Worker with a time limit. It is
 * kept as plain JavaScript text so no build tool can rewrite it, since it is shipped to the worker.
 */
const TEST_RUNNER_JS = `function runTestFiles(tree) {
  var tests = Object.keys(tree).filter(function (f) { return /\\.test\\.js$/.test(f); }).sort();
  return tests.map(function (file) {
    var out = [];
    var show = function (x) { return typeof x === "string" ? x : JSON.stringify(x); };
    var cons = { log: function () { out.push([].map.call(arguments, show).join(" ")); }, error: function () { out.push([].map.call(arguments, show).join(" ")); } };
    var cache = {};
    var fail = function (msg) { var e = new Error(msg); e.name = "AssertionError"; throw e; };
    var same = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
    var truthy = function (v, m) { if (!v) fail(m || "Expected a truthy value, got " + show(v)); };
    var assert = Object.assign(truthy, {
      ok: truthy,
      equal: function (a, b, m) { if (a !== b) fail(m || "Expected " + show(b) + ", got " + show(a)); },
      strictEqual: function (a, b, m) { if (a !== b) fail(m || "Expected " + show(b) + ", got " + show(a)); },
      deepEqual: function (a, b, m) { if (!same(a, b)) fail(m || "Expected " + show(b) + ", got " + show(a)); },
      deepStrictEqual: function (a, b, m) { if (!same(a, b)) fail(m || "Expected " + show(b) + ", got " + show(a)); },
      throws: function (fn, m) { try { fn(); } catch (e) { return; } fail(m || "Expected the function to throw"); }
    });
    var norm = function (from, p) {
      var parts = from.split("/").slice(0, -1).concat(p.split("/")), stack = [];
      parts.forEach(function (s) { if (s === "..") stack.pop(); else if (s !== "." && s) stack.push(s); });
      var f = stack.join("/");
      return f in tree ? f : (f + ".js") in tree ? f + ".js" : f;
    };
    var load = function (path) {
      if (cache[path]) return cache[path].exports;
      if (!(path in tree)) throw new Error("Cannot find module './" + path + "'");
      var module = { exports: {} };
      cache[path] = module;
      var req = function (p) { return p === "assert" || p === "node:assert" || p === "assert/strict" || p === "node:assert/strict" ? assert : load(norm(path, p)); };
      new Function("require", "module", "exports", "console", tree[path])(req, module, module.exports, cons);
      return module.exports;
    };
    try { load(file); out.push("✓ all assertions passed"); return { file: file, pass: true, output: out.join("\\n") }; }
    catch (e) { out.push(e && e.name ? "✗ " + e.name + ": " + e.message : "✗ " + String(e)); return { file: file, pass: false, output: out.join("\\n") }; }
  });
}
`;

export function runTestFiles(tree: Files): { file: string; pass: boolean; output: string }[] {
  return new Function(`${TEST_RUNNER_JS}\nreturn runTestFiles;`)()(tree);
}

/** Source for the CI worker. */
export const CI_WORKER_SOURCE = `${TEST_RUNNER_JS}\nself.onmessage = function (e) { self.postMessage(runTestFiles(e.data.tree)); };`;
