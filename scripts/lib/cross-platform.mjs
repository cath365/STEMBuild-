// Small helpers so the verify scripts behave the same on Windows, macOS and Linux.
//
// - On Windows, `npm` and `npx` are .cmd files. Node refuses to spawn .cmd files without a shell
//   (CVE-2024-27980 fix), so we use `shell: true` there. Our arguments never contain spaces or quotes.
// - Windows has no /tmp, so logs go to os.tmpdir().
// - Windows has no POSIX process groups, so `process.kill(-pid)` does nothing there; we use
//   `taskkill /T` to stop the server and every process it started.

import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const isWindows = process.platform === 'win32';

/** Start a long-running npm/npx process (a dev or production server) with its output going to a log file. */
export function startServer(command, args, { env, logName }) {
  const logPath = join(tmpdir(), logName);
  const child = spawn(command, args, {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWindows,
    detached: !isWindows, // its own process group, so stopProcessTree can stop the whole tree
    windowsHide: true,
  });
  const log = createWriteStream(logPath);
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  return { child, logPath };
}

/** Run an npm/npx command to completion with inherited output; rejects on a non-zero exit. */
export function run(command, args, { env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: env ?? process.env, stdio: 'inherit', shell: isWindows, windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} exited ${code}`))));
  });
}

/** Stop a process started by startServer and everything it spawned. Never throws. */
export function stopProcessTree(child) {
  if (!child?.pid || child.exitCode !== null) return;
  try {
    if (isWindows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-child.pid, 'SIGTERM');
  } catch {
    try { child.kill(); } catch { /* already gone */ }
  }
}

/** Poll a URL until it answers 2xx, the server exits, or the timeout passes. */
export async function waitForServer(url, child, { logPath, label, timeoutMs = 60000 }) {
  const started = Date.now();
  while (true) {
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    if (child.exitCode !== null) throw new Error(`${label} exited; check ${logPath}`);
    if (Date.now() - started > timeoutMs) throw new Error(`${label} did not start within ${timeoutMs / 1000}s; check ${logPath}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
