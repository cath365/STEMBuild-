// A Linux-style terminal over the project's files (the same files Git tracks). File commands run
// here; `node`, `python`, `npm test` and `curl` really execute and are handed to the page to run
// (JavaScript in a Web Worker, Python in Pyodide, HTTP with the browser's fetch).

import { git, type Repo } from "@/lib/equipment/gitsim";

export type ShellState = { cwd: string; dirs: string[]; history: string[] };
export const newShell = (): ShellState => ({ cwd: "", dirs: [], history: [] });
export type Exec = { kind: "node" | "python"; file: string; args: string[] } | { kind: "npm-test" } | { kind: "curl"; url: string; method: string; body?: string; headers: Record<string, string> };
export type ShellResult = { repo: Repo; shell: ShellState; out: string; clear?: boolean; exec?: Exec };

const HELP = `Commands you can use:
  ls [dir]            list files            cd <dir>          change folder
  pwd                 show the folder       mkdir <dir>       make a folder
  cat <file>          show a file           touch <file>      make an empty file
  echo text > file    write a file          echo text >> f    add to a file
  rm <file>           delete a file         mv <a> <b>        rename or move
  cp <a> <b>          copy a file           wc <file>         count lines/words
  grep <text> <file>  find lines            head/tail <file>  first/last 10 lines
  node <file.js>      run JavaScript        python <file.py>  run Python
  npm test            run every *.test.js   curl [-X POST] [-d data] <url>
  git …               init, status, add, commit, log, branch, switch, merge,
                      diff, remote, push, pull, fetch
  history, clear, whoami, help`;

/**
 * Splits a command line into words the way bash does: '…' is literal, "…" keeps everything except
 * \" and \\, a backslash outside quotes escapes the next character, quotes join onto the word they
 * touch (require('x') → require(x)), and unquoted > and >> are separate operators.
 */
export function split(line: string): string[] {
  const out: string[] = [];
  let word = "", inWord = false;
  const end = () => { if (inWord) out.push(word); word = ""; inWord = false; };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'") { const j = line.indexOf("'", i + 1); const stop = j < 0 ? line.length : j; word += line.slice(i + 1, stop); inWord = true; i = stop; continue; }
    if (c === '"') {
      inWord = true;
      for (i++; i < line.length && line[i] !== '"'; i++) { if (line[i] === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\")) i++; word += line[i]; }
      continue;
    }
    if (c === "\\" && i + 1 < line.length) { word += line[++i]; inWord = true; continue; }
    if (c === ">") { end(); if (line[i + 1] === ">") { out.push(">>"); i++; } else out.push(">"); continue; }
    if (/\s/.test(c)) { end(); continue; }
    word += c; inWord = true;
  }
  end();
  return out;
}

/** Resolves a path typed in the terminal to a project path ('' is the project folder). */
export function resolvePath(cwd: string, p: string): string {
  const parts = p.startsWith("/") ? p.replace(/^\/project\/?/, "").split("/") : [...(cwd ? cwd.split("/") : []), ...p.split("/")];
  const stack: string[] = [];
  for (const s of parts) { if (s === "..") stack.pop(); else if (s && s !== ".") stack.push(s); }
  return stack.join("/");
}

const isDir = (repo: Repo, sh: ShellState, d: string) => d === "" || sh.dirs.includes(d) || Object.keys(repo.work).some((f) => f.startsWith(`${d}/`));

export function runShell(repo: Repo, shell: ShellState, line: string): ShellResult {
  const sh: ShellState = { ...shell, history: [...shell.history, line].slice(-200) };
  const args = split(line.trim());
  const cmd = args[0];
  const done = (out: string, r: Repo = repo, extra: Partial<ShellResult> = {}): ShellResult => ({ repo: r, shell: sh, out, ...extra });
  const work = { ...repo.work };
  const withWork = (): Repo => ({ ...repo, work });
  const path = (p: string) => resolvePath(sh.cwd, p);
  if (!cmd) return done("");

  switch (cmd) {
    case "help": return done(HELP);
    case "clear": return done("", repo, { clear: true });
    case "pwd": return done(`/project${sh.cwd ? `/${sh.cwd}` : ""}`);
    case "whoami": return done("learner");
    case "history": return done(sh.history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`).join("\n"));
    case "ls": {
      const d = path(args.find((a, i) => i > 0 && !a.startsWith("-")) ?? ".");
      if (d in work) return done(d.split("/").pop()!);
      if (!isDir(repo, sh, d)) return done(`ls: cannot access '${args[1]}': No such file or directory`);
      const prefix = d ? `${d}/` : "";
      const names = new Set<string>();
      for (const f of Object.keys(work)) if (f.startsWith(prefix)) { const rest = f.slice(prefix.length); names.add(rest.includes("/") ? `${rest.split("/")[0]}/` : rest); }
      for (const x of sh.dirs) if (x.startsWith(prefix) && x !== d) names.add(`${x.slice(prefix.length).split("/")[0]}/`);
      if (args.includes("-a") && repo.initialised && !d) names.add(".git/");
      return done([...names].sort().join("  "));
    }
    case "cd": {
      const d = path(args[1] ?? "/");
      if (d in work) return done(`cd: ${args[1]}: Not a directory`);
      if (!isDir(repo, sh, d)) return done(`cd: ${args[1]}: No such file or directory`);
      sh.cwd = d;
      return done("");
    }
    case "mkdir": {
      const ds = args.slice(1).filter((a) => a !== "-p");
      if (!ds.length) return done("mkdir: missing operand");
      for (const raw of ds) { const d = path(raw); if (d in work) return done(`mkdir: cannot create directory '${raw}': File exists`); if (!sh.dirs.includes(d)) sh.dirs = [...sh.dirs, d]; }
      return done("");
    }
    case "cat": {
      if (!args[1]) return done("cat: missing file name");
      return done(args.slice(1).map((a) => { const f = path(a); return f in work ? work[f].replace(/\n$/, "") : isDir(repo, sh, f) ? `cat: ${a}: Is a directory` : `cat: ${a}: No such file or directory`; }).join("\n"));
    }
    case "touch": {
      for (const a of args.slice(1)) { const f = path(a); if (!(f in work)) work[f] = ""; }
      return done("", withWork());
    }
    case "echo": {
      const op = args.findIndex((a) => a === ">" || a === ">>");
      const text = (op < 0 ? args.slice(1) : args.slice(1, op)).join(" ").replace(/\\n/g, "\n");
      if (op < 0) return done(text);
      const target = args[op + 1];
      if (!target) return done("bash: syntax error near unexpected token `newline'");
      const f = path(target);
      if (isDir(repo, sh, f) && !(f in work)) return done(`bash: ${target}: Is a directory`);
      work[f] = args[op] === ">>" ? `${work[f] ?? ""}${text}\n` : `${text}\n`;
      return done("", withWork());
    }
    case "rm": {
      const targets = args.slice(1).filter((a) => !a.startsWith("-"));
      const recursive = args.some((a) => /^-\w*r/.test(a));
      if (!targets.length) return done("rm: missing operand");
      for (const a of targets) {
        const f = path(a);
        if (f in work) { delete work[f]; continue; }
        if (isDir(repo, sh, f) && f) {
          if (!recursive) return done(`rm: cannot remove '${a}': Is a directory`);
          for (const k of Object.keys(work)) if (k.startsWith(`${f}/`)) delete work[k];
          sh.dirs = sh.dirs.filter((x) => x !== f && !x.startsWith(`${f}/`));
          continue;
        }
        return done(`rm: cannot remove '${a}': No such file or directory`);
      }
      return done("", withWork());
    }
    case "mv": case "cp": {
      const [a, b] = [args[1], args[2]];
      if (!a || !b) return done(`${cmd}: missing file operand`);
      const from = path(a);
      if (!(from in work)) return done(`${cmd}: cannot stat '${a}': No such file or directory`);
      let to = path(b);
      if (isDir(repo, sh, to) && !(to in work)) to = to ? `${to}/${from.split("/").pop()}` : from.split("/").pop()!;
      work[to] = work[from];
      if (cmd === "mv" && to !== from) delete work[from];
      return done("", withWork());
    }
    case "wc": {
      const f = path(args[args.length - 1] ?? "");
      if (!(f in work)) return done(`wc: ${args[args.length - 1] ?? ""}: No such file or directory`);
      const t = work[f];
      return done(`${String(t.split("\n").length - (t.endsWith("\n") ? 1 : 0)).padStart(3)} ${String(t.split(/\s+/).filter(Boolean).length).padStart(3)} ${String(new TextEncoder().encode(t).length).padStart(4)} ${args[args.length - 1]}`);
    }
    case "grep": {
      const flags = args.filter((a) => a.startsWith("-")), rest = args.slice(1).filter((a) => !a.startsWith("-"));
      const [pattern, ...files] = rest;
      if (!pattern || !files.length) return done("usage: grep [-in] PATTERN FILE…");
      const ci = flags.some((f) => f.includes("i")), num = flags.some((f) => f.includes("n"));
      const out: string[] = [];
      for (const a of files) {
        const f = path(a);
        if (!(f in work)) { out.push(`grep: ${a}: No such file or directory`); continue; }
        work[f].split("\n").forEach((l, i) => { if ((ci ? l.toLowerCase() : l).includes(ci ? pattern.toLowerCase() : pattern)) out.push(`${files.length > 1 ? `${a}:` : ""}${num ? `${i + 1}:` : ""}${l}`); });
      }
      return done(out.join("\n"));
    }
    case "head": case "tail": {
      const nIdx = args.indexOf("-n"), n = nIdx > 0 ? Number(args[nIdx + 1]) || 10 : 10;
      const a = args.filter((x, i) => i > 0 && !x.startsWith("-") && i !== nIdx + 1)[0];
      const f = path(a ?? "");
      if (!(f in work)) return done(`${cmd}: cannot open '${a ?? ""}' for reading: No such file or directory`);
      const ls = work[f].replace(/\n$/, "").split("\n");
      return done((cmd === "head" ? ls.slice(0, n) : ls.slice(-n)).join("\n"));
    }
    case "node": case "python": case "python3": {
      if (!args[1]) return done(cmd === "node" ? "Welcome to Node.js. (The interactive prompt is not available here: run a file, e.g. node app.js)" : "Run a file, e.g. python app.py");
      const f = path(args[1]);
      if (!(f in work)) return done(`${cmd === "node" ? "node:internal/modules/cjs/loader\nError: Cannot find module" : `${cmd}: can't open file`} '/project/${f}'${cmd === "node" ? "" : ": [Errno 2] No such file or directory"}`);
      return done("", repo, { exec: { kind: cmd === "node" ? "node" : "python", file: f, args: args.slice(2) } });
    }
    case "npm": {
      if (args[1] === "test" || (args[1] === "run" && args[2] === "test")) return done("", repo, { exec: { kind: "npm-test" } });
      return done(args[1] ? `npm ${args[1]}: only 'npm test' works here (no packages can be installed in the browser).` : "Usage: npm test");
    }
    case "curl": {
      let method = "GET", body: string | undefined;
      const headers: Record<string, string> = {};
      let url = "";
      for (let i = 1; i < args.length; i++) {
        if (args[i] === "-X") method = args[++i]?.toUpperCase() ?? "GET";
        else if (args[i] === "-d" || args[i] === "--data") { body = args[++i]; if (method === "GET") method = "POST"; }
        else if (args[i] === "-H") { const [k, ...v] = (args[++i] ?? "").split(":"); if (k) headers[k.trim()] = v.join(":").trim(); }
        else if (!args[i].startsWith("-")) url = args[i];
      }
      if (!url) return done("curl: no URL specified!");
      if (body && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) headers["Content-Type"] = body.trim().startsWith("{") ? "application/json" : "application/x-www-form-urlencoded";
      return done("", repo, { exec: { kind: "curl", url, method, body, headers } });
    }
    case "git": {
      const r = git(repo, line.trim());
      return done(r.out, r.repo);
    }
    case "sudo": return done("learner is not in the sudoers file. This incident will be reported.");
    default: return done(`${cmd}: command not found. Type 'help' to see what works here.`);
  }
}

/** Runs a project file as Node.js would: CommonJS require of project files, console output. */
export const NODE_WORKER_SOURCE = `self.onmessage = (e) => {
  const { files, entry, args } = e.data; const out = [];
  const show = (x) => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x, null, 2); } catch { return String(x); } })();
  const cons = { log: (...a) => out.push(a.map(show).join(' ')), error: (...a) => out.push(a.map(show).join(' ')), warn: (...a) => out.push(a.map(show).join(' ')), info: (...a) => out.push(a.map(show).join(' ')), table: (t) => out.push(show(t)) };
  const cache = {};
  const norm = (from, p) => { const parts = [...from.split('/').slice(0, -1), ...p.split('/')], st = []; for (const s of parts) { if (s === '..') st.pop(); else if (s !== '.' && s) st.push(s); } const f = st.join('/'); return f in files ? f : (f + '.js') in files ? f + '.js' : (f + '/index.js') in files ? f + '/index.js' : f; };
  const builtin = { assert: (v, m) => { if (!v) throw new Error(m || 'Assertion failed'); } };
  const load = (path) => {
    if (cache[path]) return cache[path].exports;
    if (!(path in files)) throw new Error("Cannot find module './" + path + "'");
    const module = { exports: {} }; cache[path] = module;
    const req = (p) => p.startsWith('.') || p.startsWith('/') ? load(norm(path, p)) : (() => { if (p === 'assert' || p === 'node:assert') return builtin.assert; throw new Error("Cannot find module '" + p + "' (packages cannot be installed in the browser)"); })();
    const proc = { argv: ['node', '/project/' + entry, ...args], env: {}, exit: (c) => { throw { __exit: c ?? 0 }; } };
    new Function('require', 'module', 'exports', 'console', 'process', '__filename', files[path])(req, module, module.exports, cons, proc, '/project/' + path);
    return module.exports;
  };
  let code = 0;
  try { load(entry); } catch (err) { if (err && err.__exit !== undefined) code = err.__exit; else { code = 1; out.push('/project/' + entry); out.push((err && err.name ? err.name + ': ' + err.message : String(err))); } }
  self.postMessage({ out: out.join('\\n'), code });
};`;
