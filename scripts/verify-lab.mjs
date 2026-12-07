import { run, startServer, stopProcessTree, waitForServer } from './lib/cross-platform.mjs';

const port = String(20000 + Math.floor(Math.random() * 30000));
const baseURL = `http://127.0.0.1:${port}`;
const env = { ...process.env, CI: '', TEST_BASE_URL: baseURL, TEST_PUBLIC_OFFLINE: 'false' };
const { child: app, logPath } = startServer('npm', ['run', 'start', '--', '--hostname', '127.0.0.1', '--port', port], { env, logName: 'stembuild-lab.log' });
try {
  await waitForServer(baseURL, app, { logPath, label: 'Public server' });
  await run('npx', ['playwright', 'test', 'tests/e2e/lab3d.spec.ts', ...process.argv.slice(2)], { env });
} finally {
  stopProcessTree(app);
}
