// A small Git simulator for learning. It models the parts of Git that matter to beginners —
// working tree, staging area (index), commits, branches, fast-forward and three-way merges, and
// merge conflicts with real conflict markers — and prints output in the same format as git 2.x.

export type Files = Record<string, string>;
export type Commit = { id: string; parents: string[]; message: string; tree: Files };
export type Repo = {
  initialised: boolean;
  work: Files;
  index: Files;
  commits: Record<string, Commit>;
  branches: Record<string, string | null>;
  head: string;
  /** During a merge: the branch being merged, and paths with unresolved conflicts (until `git add`). */
  merging: { branch: string; theirs: string; unmerged: string[] } | null;
  counter: number;
  /** A hosted copy of the repository (like GitHub): its URL and branches. Commits are shared. */
  remote?: { name: string; url: string; branches: Record<string, string | null>; fetched: Record<string, string | null> } | null;
};

/** A branch name, `origin/<branch>` (as last fetched) or a commit id → commit id. */
export function resolveRef(r: Repo, name: string): string | null | undefined {
  if (name in r.branches) return r.branches[name];
  if (r.remote && name.startsWith(`${r.remote.name}/`)) { const b = name.slice(r.remote.name.length + 1); if (b in r.remote.fetched) return r.remote.fetched[b]; }
  if (r.commits[name]) return name;
  return undefined;
}
export const isAncestor = (r: Repo, maybe: string | null, of: string | null) => !maybe || ancestors(r, of).has(maybe);

/** Three-way merge of two trees with a base; conflicts get real conflict markers. */
export function mergeTrees(B: Files, O: Files, T: Files, theirName: string) {
  const merged: Files = {}, conflicts: string[] = [];
  for (const f of new Set([...Object.keys(O), ...Object.keys(T), ...Object.keys(B)])) {
    const b = B[f], o = O[f], t = T[f];
    if (o === t) { if (o !== undefined) merged[f] = o; continue; }
    if (o === b) { if (t !== undefined) merged[f] = t; continue; }
    if (t === b) { if (o !== undefined) merged[f] = o; continue; }
    conflicts.push(f);
    merged[f] = `<<<<<<< HEAD\n${(o ?? "").replace(/\n$/, "")}\n=======\n${(t ?? "").replace(/\n$/, "")}\n>>>>>>> ${theirName}\n`;
  }
  return { merged, conflicts };
}
export { mergeBase, hash as commitHash };

export function emptyRepo(work: Files = {}): Repo {
  return { initialised: false, work: { ...work }, index: {}, commits: {}, branches: {}, head: "main", merging: null, counter: 0 };
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 7);
}

const headCommit = (r: Repo) => { const id = r.branches[r.head]; return id ? r.commits[id] : null; };
const headTree = (r: Repo): Files => headCommit(r)?.tree ?? {};
const lines = (s: string) => (s === "" ? [] : s.replace(/\n$/, "").split("\n"));

function ancestors(r: Repo, id: string | null) {
  const out = new Set<string>();
  const stack = id ? [id] : [];
  while (stack.length) { const c = stack.pop()!; if (out.has(c)) continue; out.add(c); stack.push(...r.commits[c].parents); }
  return out;
}

function mergeBase(r: Repo, a: string, b: string) {
  const ancA = ancestors(r, a);
  // Breadth-first from b: the first commit also reachable from a.
  const queue = [b], seen = new Set<string>();
  while (queue.length) { const c = queue.shift()!; if (ancA.has(c)) return c; if (seen.has(c)) continue; seen.add(c); queue.push(...r.commits[c].parents); }
  return null;
}

function diffStat(before: Files, after: Files) {
  let files = 0, ins = 0, del = 0;
  for (const f of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[f] === after[f]) continue;
    files++;
    const a = lines(before[f] ?? ""), b = lines(after[f] ?? "");
    const common = a.filter((l) => b.includes(l)).length;
    ins += b.length - common; del += a.length - common;
  }
  return { files, ins, del };
}
const statLine = ({ files, ins, del }: ReturnType<typeof diffStat>) =>
  ` ${files} file${files === 1 ? "" : "s"} changed${ins ? `, ${ins} insertion${ins === 1 ? "" : "s"}(+)` : ""}${del ? `, ${del} deletion${del === 1 ? "" : "s"}(-)` : ""}`;

export function hasConflictMarkers(text: string) { return /^<{7} |^={7}$|^>{7} /m.test(text); }

/** Run one `git …` command line. Returns the new repo and the terminal output. */
export function git(repo: Repo, line: string): { repo: Repo; out: string } {
  const r: Repo = structuredClone(repo);
  const args = (line.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((a) => a.replace(/^["']|["']$/g, ""));
  if (args[0] !== "git") return { repo, out: `${args[0] ?? ""}: command not found` };
  const sub = args[1];
  if (sub === "init") {
    if (r.initialised) return { repo, out: "Reinitialized existing Git repository in /project/.git/" };
    r.initialised = true; r.branches = { main: null }; r.head = "main";
    return { repo: r, out: "Initialized empty Git repository in /project/.git/" };
  }
  if (!r.initialised) return { repo, out: "fatal: not a git repository (or any of the parent directories): .git" };

  if (sub === "status") {
    const head = headTree(r), out = [`On branch ${r.head}`];
    if (!r.branches[r.head]) out.push("", "No commits yet");
    const staged: string[] = [], unstaged: string[] = [], untracked: string[] = [], conflicted: string[] = [];
    for (const f of [...new Set([...Object.keys(r.index), ...Object.keys(head)])].sort()) {
      if (r.merging?.unmerged.includes(f)) { conflicted.push(f); continue; }
      if (!(f in r.index) && f in head) staged.push(`\tdeleted:    ${f}`);
      else if (!(f in head) && f in r.index) staged.push(`\tnew file:   ${f}`);
      else if (head[f] !== r.index[f]) staged.push(`\tmodified:   ${f}`);
    }
    for (const f of Object.keys(r.index).sort()) {
      if (conflicted.includes(f)) continue;
      if (!(f in r.work)) unstaged.push(`\tdeleted:    ${f}`);
      else if (r.work[f] !== r.index[f]) unstaged.push(`\tmodified:   ${f}`);
    }
    for (const f of Object.keys(r.work).sort()) if (!(f in r.index) && !(f in head)) untracked.push(`\t${f}`);
    if (r.merging) out.push(conflicted.length ? "You have unmerged paths.\n  (fix conflicts and run \"git commit\")" : "All conflicts fixed but you are still merging.\n  (use \"git commit\" to conclude merge)");
    if (staged.length) out.push("", "Changes to be committed:", '  (use "git restore --staged <file>..." to unstage)', ...staged);
    if (conflicted.length) out.push("", "Unmerged paths:", '  (use "git add <file>..." to mark resolution)', ...conflicted.map((f) => `\tboth modified:   ${f}`));
    if (unstaged.length) out.push("", "Changes not staged for commit:", '  (use "git add <file>..." to update what will be committed)', '  (use "git restore <file>..." to discard changes in working directory)', ...unstaged);
    if (untracked.length) out.push("", "Untracked files:", '  (use "git add <file>..." to include in what will be committed)', ...untracked);
    if (!staged.length && !unstaged.length && !untracked.length && !conflicted.length) out.push(r.branches[r.head] ? "nothing to commit, working tree clean" : "\nnothing to commit (create/copy files and use \"git add\" to track)");
    return { repo, out: out.join("\n") };
  }

  if (sub === "add") {
    const targets = args.slice(2);
    if (!targets.length) return { repo, out: "Nothing specified, nothing added.\nhint: Maybe you wanted to say 'git add .'?" };
    const files = targets.includes(".") || targets.includes("-A") ? [...new Set([...Object.keys(r.work), ...Object.keys(r.index)])] : targets;
    for (const f of files) {
      if (r.merging) r.merging.unmerged = r.merging.unmerged.filter((u) => u !== f);
      if (f in r.work) r.index[f] = r.work[f];
      else if (f in r.index) delete r.index[f];
      else return { repo, out: `fatal: pathspec '${f}' did not match any files` };
    }
    return { repo: r, out: "" };
  }

  if (sub === "commit") {
    const m = args.indexOf("-m");
    const message = m >= 0 ? args[m + 1] : "";
    if (!message) return { repo, out: "Aborting commit due to empty commit message." };
    const conflicted = r.merging?.unmerged ?? [];
    if (conflicted.length) return { repo, out: `error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.\n${conflicted.map((f) => `U\t${f}`).join("\n")}` };
    const parent = r.branches[r.head];
    if (parent && JSON.stringify(r.index) === JSON.stringify(headTree(r)) && !r.merging) return { repo, out: `On branch ${r.head}\nnothing to commit, working tree clean` };
    const parents = [parent, r.merging?.theirs].filter((x): x is string => Boolean(x));
    r.counter++;
    const id = hash(`${message}|${parents.join(",")}|${JSON.stringify(r.index)}|${r.counter}`);
    r.commits[id] = { id, parents, message, tree: { ...r.index } };
    const stat = statLine(diffStat(parent ? r.commits[parent].tree : {}, r.index));
    r.branches[r.head] = id;
    r.merging = null;
    return { repo: r, out: `[${r.head}${parent ? "" : " (root-commit)"} ${id}] ${message}\n${stat}` };
  }

  if (sub === "log") {
    const oneline = args.includes("--oneline");
    const order = [...ancestors(r, r.branches[r.head])].sort((a, b) => Object.keys(r.commits).indexOf(b) - Object.keys(r.commits).indexOf(a));
    if (!order.length) return { repo, out: `fatal: your current branch '${r.head}' does not have any commits yet` };
    const labels = (id: string) => { const names = Object.entries(r.branches).filter(([, c]) => c === id).map(([b]) => (b === r.head ? `HEAD -> ${b}` : b)); return names.length ? ` (${names.join(", ")})` : ""; };
    return { repo, out: order.map((id) => (oneline ? `${id}${labels(id)} ${r.commits[id].message}` : `commit ${id}${labels(id)}${r.commits[id].parents.length > 1 ? `\nMerge: ${r.commits[id].parents.join(" ")}` : ""}\nAuthor: Learner <learner@stembuild.local>\n\n    ${r.commits[id].message}\n`)).join("\n") };
  }

  if (sub === "branch") {
    const name = args[2];
    if (!name) return { repo, out: Object.keys(r.branches).sort().map((b) => `${b === r.head ? "*" : " "} ${b}`).join("\n") };
    if (!r.branches[r.head]) return { repo, out: `fatal: not a valid object name: '${r.head}'` };
    if (name in r.branches) return { repo, out: `fatal: a branch named '${name}' already exists` };
    r.branches[name] = r.branches[r.head];
    return { repo: r, out: "" };
  }

  if (sub === "checkout" || sub === "switch") {
    const create = args[2] === "-b" || args[2] === "-c";
    const name = create ? args[3] : args[2];
    if (!name) return { repo, out: `fatal: missing branch name` };
    if (create) {
      if (name in r.branches) return { repo, out: `fatal: a branch named '${name}' already exists` };
      r.branches[name] = r.branches[r.head];
      r.head = name;
      return { repo: r, out: `Switched to a new branch '${name}'` };
    }
    if (!(name in r.branches)) return { repo, out: sub === "switch" ? `fatal: invalid reference: ${name}` : `error: pathspec '${name}' did not match any file(s) known to git` };
    const dirty = Object.keys({ ...r.work, ...r.index }).some((f) => r.work[f] !== headTree(r)[f] && f in headTree(r));
    if (dirty) return { repo, out: "error: Your local changes to the following files would be overwritten by checkout:\nPlease commit your changes or stash them before you switch branches.\nAborting" };
    if (name === r.head) return { repo, out: `Already on '${name}'` };
    const tree = r.branches[name] ? r.commits[r.branches[name]!].tree : {};
    const untracked = Object.fromEntries(Object.entries(r.work).filter(([f]) => !(f in headTree(r)) && !(f in r.index)));
    r.head = name; r.index = { ...tree }; r.work = { ...tree, ...untracked };
    return { repo: r, out: `Switched to branch '${name}'` };
  }

  if (sub === "merge") {
    const name = args[2];
    if (!name || resolveRef(r, name) === undefined) return { repo, out: `merge: ${name ?? ""} - not something we can merge` };
    const ours = r.branches[r.head], theirs = resolveRef(r, name) ?? null;
    if (theirs && !ours) { // an empty branch takes the other branch's history (like a first pull)
      r.branches[r.head] = theirs; r.index = { ...r.commits[theirs].tree }; r.work = { ...r.work, ...r.commits[theirs].tree };
      return { repo: r, out: `Fast-forward\n${statLine(diffStat({}, r.commits[theirs].tree))}` };
    }
    if (!theirs || !ours) return { repo, out: "fatal: nothing to merge" };
    if (ancestors(r, ours).has(theirs)) return { repo, out: "Already up to date." };
    if (ancestors(r, theirs).has(ours)) {
      const before = r.commits[ours].tree, after = r.commits[theirs].tree;
      r.branches[r.head] = theirs; r.index = { ...after }; r.work = { ...after };
      return { repo: r, out: `Updating ${ours}..${theirs}\nFast-forward\n${statLine(diffStat(before, after))}` };
    }
    const base = mergeBase(r, ours, theirs);
    const B = base ? r.commits[base].tree : {}, O = r.commits[ours].tree, T = r.commits[theirs].tree;
    const { merged, conflicts } = mergeTrees(B, O, T, name);
    const auto = conflicts;
    r.work = { ...merged };
    r.index = Object.fromEntries(Object.entries(merged).filter(([f]) => !conflicts.includes(f)));
    for (const f of conflicts) if (O[f] !== undefined) r.index[f] = O[f];
    r.merging = { branch: name, theirs, unmerged: conflicts };
    if (conflicts.length) return { repo: r, out: `${auto.map((f) => `Auto-merging ${f}\nCONFLICT (content): Merge conflict in ${f}`).join("\n")}\nAutomatic merge failed; fix conflicts and then commit the result.` };
    const res = git(r, `git commit -m "Merge branch '${name}'"`);
    return { repo: res.repo, out: `Merge made by the 'ort' strategy.\n${statLine(diffStat(O, merged))}` };
  }

  if (sub === "remote") {
    if (args[2] === "add") {
      const [name, url] = [args[3], args[4]];
      if (!name || !url) return { repo, out: "usage: git remote add <name> <url>" };
      if (r.remote) return { repo, out: `error: remote ${r.remote.name} already exists.` };
      r.remote = { name, url, branches: {}, fetched: {} };
      return { repo: r, out: "" };
    }
    if (!r.remote) return { repo, out: "" };
    return { repo, out: args[2] === "-v" ? `${r.remote.name}\t${r.remote.url} (fetch)\n${r.remote.name}\t${r.remote.url} (push)` : r.remote.name };
  }

  if (sub === "push") {
    const rest = args.slice(2).filter((a) => a !== "-u" && a !== "--set-upstream");
    const force = rest.includes("--force") || rest.includes("-f");
    const [remoteName, branch = r.head] = rest.filter((a) => !a.startsWith("-"));
    if (!r.remote) return { repo, out: "fatal: No configured push destination.\nEither specify the URL from the command-line or configure a remote repository using\n\n    git remote add <name> <url>" };
    if (remoteName && remoteName !== r.remote.name) return { repo, out: `fatal: '${remoteName}' does not appear to be a git repository` };
    const local = r.branches[branch];
    if (!(branch in r.branches)) return { repo, out: `error: src refspec ${branch} does not match any` };
    if (!local) return { repo, out: `error: src refspec ${branch} does not match any\nerror: failed to push some refs to '${r.remote.url}'` };
    const there = r.remote.branches[branch] ?? null;
    if (there === local) return { repo, out: "Everything up-to-date" };
    if (there && !force && !isAncestor(r, there, local)) return { repo, out: ` ! [rejected]        ${branch} -> ${branch} (fetch first)\nerror: failed to push some refs to '${r.remote.url}'\nhint: Updates were rejected because the remote contains work that you do not\nhint: have locally. Integrate the remote changes (e.g.\nhint: 'git pull ...') before pushing again.` };
    r.remote.branches[branch] = local; r.remote.fetched[branch] = local;
    return { repo: r, out: `To ${r.remote.url}\n ${there ? `${there}..${local}  ${branch} -> ${branch}` : `* [new branch]      ${branch} -> ${branch}`}${there ? "" : `\nbranch '${branch}' set up to track '${r.remote.name}/${branch}'.`}` };
  }

  if (sub === "fetch" || sub === "pull") {
    if (!r.remote) return { repo, out: "fatal: 'origin' does not appear to be a git repository" };
    const updates = Object.entries(r.remote.branches).filter(([b, id]) => r.remote!.fetched[b] !== id);
    const fetchOut = updates.length ? `From ${r.remote.url}\n${updates.map(([b, id]) => `   ${r.remote!.fetched[b] ?? "*"}..${id}  ${b} -> ${r.remote!.name}/${b}`).join("\n")}` : "";
    r.remote.fetched = { ...r.remote.branches };
    if (sub === "fetch") return { repo: r, out: fetchOut };
    const branch = args[3] ?? r.head;
    if (!(branch in r.remote.branches)) return { repo: r, out: `fatal: couldn't find remote ref ${branch}` };
    const res = git(r, `git merge ${r.remote.name}/${branch}`);
    return { repo: res.repo, out: [fetchOut, res.out].filter(Boolean).join("\n") };
  }

  if (sub === "diff") {
    const staged = args.includes("--staged") || args.includes("--cached");
    const before = staged ? headTree(r) : r.index, after = staged ? r.index : Object.fromEntries(Object.entries(r.work).filter(([f]) => f in r.index));
    return { repo, out: unifiedDiff(before, after) };
  }

  return { repo, out: `git: '${sub ?? ""}' is not a git command. See 'git --help'.` };
}

/** Line diff (longest common subsequence) of one file: ' ' kept, '-' removed, '+' added. */
export function lineDiff(a: string, b: string): { op: " " | "-" | "+"; text: string }[] {
  const A = lines(a), Bl = lines(b), n = A.length, m = Bl.length;
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === Bl[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: { op: " " | "-" | "+"; text: string }[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === Bl[j]) { out.push({ op: " ", text: A[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: "-", text: A[i++] });
    else out.push({ op: "+", text: Bl[j++] });
  }
  while (i < n) out.push({ op: "-", text: A[i++] });
  while (j < m) out.push({ op: "+", text: Bl[j++] });
  return out;
}

/** `git diff` style output for every file that differs between two trees. */
export function unifiedDiff(before: Files, after: Files): string {
  const out: string[] = [];
  for (const f of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    if (before[f] === after[f]) continue;
    out.push(`diff --git a/${f} b/${f}`, f in before ? `--- a/${f}` : "--- /dev/null", f in after ? `+++ b/${f}` : "+++ /dev/null");
    out.push(...lineDiff(before[f] ?? "", after[f] ?? "").map((d) => `${d.op}${d.text}`));
  }
  return out.join("\n");
}

/** Learner edits a file in the working tree (like saving in an editor). */
export function writeFile(repo: Repo, path: string, content: string): Repo {
  const r = structuredClone(repo);
  r.work[path] = content;
  return r;
}
