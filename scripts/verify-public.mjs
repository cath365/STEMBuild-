import { run, startServer, stopProcessTree, waitForServer } from './lib/cross-platform.mjs';

const baseURL = 'http://127.0.0.1:3001';
const env = { ...process.env, CI: '', TEST_BASE_URL: baseURL, TEST_PUBLIC_OFFLINE: 'true' };
const { child: app, logPath } = startServer('npm', ['run', 'start', '--', '--hostname', '127.0.0.1', '--port', '3001'], { env, logName: 'stembuild-public.log' });
try {
  await waitForServer(baseURL, app, { logPath, label: 'Public server' });
  await run('npx', ['playwright', 'test', 'tests/e2e/public-showcase.spec.ts'], { env });
} finally {
  stopProcessTree(app);
}
