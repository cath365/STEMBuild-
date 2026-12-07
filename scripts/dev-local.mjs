// Local development with a private database, on any OS, with no PostgreSQL install.
//
//   npm run dev:local            start (first run creates the database and DEMO accounts)
//   npm run dev:local -- --reset wipe the local database and start fresh
//
// The database is PGlite (PostgreSQL compiled to WebAssembly) stored in .test-db/dev-local.
// DATABASE_URL is always forced to this local database, so this script can never touch a
// production database, whatever is in your environment or .env file.

import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { isWindows, run, stopProcessTree } from './lib/cross-platform.mjs';

const DATA_DIR = join('.test-db', 'dev-local');
const PORT = Number(process.env.DEV_LOCAL_DB_PORT ?? 5433);
// 3100, not 3000: port 3000 is often taken by another project's dev server on the same machine.
const APP_PORT = String(process.env.STEMBUILD_PORT ?? 3100);

if (process.argv.includes('--reset') && existsSync(DATA_DIR)) {
  rmSync(DATA_DIR, { recursive: true, force: true });
  console.log('Local database wiped.');
}
const fresh = !existsSync(DATA_DIR);
mkdirSync(DATA_DIR, { recursive: true });

const database = await PGlite.create(DATA_DIR);

// Apply committed migrations that this local database has not seen yet.
await database.exec('CREATE TABLE IF NOT EXISTS "_local_migrations" ("name" TEXT PRIMARY KEY, "appliedAt" TIMESTAMP NOT NULL DEFAULT now())');
const done = new Set((await database.query('SELECT "name" FROM "_local_migrations"')).rows.map((r) => r.name));
const dir = join('prisma', 'migrations');
for (const name of readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort()) {
  if (done.has(name)) continue;
  await database.exec(readFileSync(join(dir, name, 'migration.sql'), 'utf8'));
  await database.query('INSERT INTO "_local_migrations" ("name") VALUES ($1)', [name]);
  console.log(`Applied migration ${name}`);
}

const socket = new PGLiteSocketServer({ db: database, host: '127.0.0.1', port: PORT, maxConnections: 30 });
await socket.start();

const env = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`,
  EVIDENCE_STORAGE: 'local',
  AI_GATEWAY_API_KEY: '',
  AI_COACH_DISABLE_MODEL: 'true',
  BLOB_READ_WRITE_TOKEN: '',
};

let app;
async function shutdown(code = 0) {
  stopProcessTree(app);
  await socket.stop().catch(() => undefined);
  await database.close().catch(() => undefined);
  process.exit(code);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

try {
  if (!existsSync(join('src', 'generated', 'prisma'))) {
    console.log('Generating the Prisma client…');
    await run('npm', ['run', 'db:generate'], { env });
  }
  if (fresh) {
    console.log('First run: creating DEMO accounts and curriculum…');
    await run('npm', ['run', 'db:seed'], { env });
  }
  console.log(`
Local STEMBuild is starting at http://localhost:${APP_PORT}
DEMO accounts (local only):
  student  demo.student@stembuild.local  ChangeMe-Student-2026!
  teacher  demo.teacher@stembuild.local  ChangeMe-Teacher-2026!
  admin    demo.admin@stembuild.local    ChangeMe-Admin-2026!
Press Ctrl+C to stop. Your local data is kept in ${DATA_DIR}.
`);
  app = spawn('npm', ['run', 'dev', '--', '--hostname', '127.0.0.1', '--port', APP_PORT], { env, stdio: 'inherit', shell: isWindows, detached: !isWindows });
  app.on('exit', (code) => void shutdown(code ?? 0));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  await shutdown(1);
}
