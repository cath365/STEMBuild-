import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { run, startServer, stopProcessTree, waitForServer } from './lib/cross-platform.mjs';

// Apply every committed migration in order, exactly as `prisma migrate deploy` would.
const migrationsDir = join('prisma', 'migrations');
const migrations = readdirSync(migrationsDir).filter((name) => statSync(join(migrationsDir, name)).isDirectory()).sort();

const database = await PGlite.create();
for (const name of migrations) await database.exec(readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8'));
const socket = new PGLiteSocketServer({ db: database, host: '127.0.0.1', port: 5433, maxConnections: 30 });
await socket.start();
const env = { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5433/postgres', EVIDENCE_STORAGE: 'local', AI_GATEWAY_API_KEY: '', AI_COACH_DISABLE_MODEL: 'true' };

let app;
try {
  await run('npm', ['run', 'db:seed'], { env });
  const server = startServer('npm', ['run', 'dev', '--', '--hostname', '127.0.0.1', '--port', '3000'], { env, logName: 'stembuild-app.log' });
  app = server.child;
  await waitForServer('http://127.0.0.1:3000/login', app, { logPath: server.logPath, label: 'Development server' });
  await run('npx', ['playwright', 'test'], { env });
} finally {
  stopProcessTree(app);
  await socket.stop(); await database.close();
}
