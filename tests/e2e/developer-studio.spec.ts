import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Developer Studio: every tool really runs in the browser. These tests drive each one the way a
// learner would and check the real results (tests passing, rows returned, PRs merged…).

test.setTimeout(600_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `dev-${name}.png`), fullPage: false }); };

async function open(page: Page, errors: string[]) {
  page.on('pageerror', (e) => errors.push(e.message));
  const local = process.env.TOOLCHAIN_DIR;
  if (local) for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await page.context().route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, (route) => {
    const file = route.request().url().split('avr-gcc-wasm@0.2.0/')[1].split('?')[0];
    const type = file.endsWith('.wasm') ? 'application/wasm' : /[.]m?js$/.test(file) ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    try { return route.fulfill({ status: 200, body: readFileSync(path.join(local, file)), headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { return route.fulfill({ status: 404, body: '' }); }
  });
  await page.goto('/tools/developer-studio');
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('stembuild-dev-')) localStorage.removeItem(k); });
  await page.reload();
  await expect(page.getByTestId('developer-studio')).toBeVisible();
}
const code = (page: Page, testId: string, text: string) => page.getByTestId(testId).fill(text);

test('careers → web track: build and check a real page, step marked done', async ({ page }) => {
  const errors: string[] = [];
  await open(page, errors);
  await expect(page.getByTestId('careers-panel')).toContainText('Web developer');
  await page.getByTestId('track-web').click();
  await expect(page.getByTestId('track-progress')).toHaveText('0/9');
  await page.getByTestId('step-web:profile').getByRole('button').click();
  await expect(page.getByTestId('web-panel')).toBeVisible();
  // The starter page fails the checks.
  await page.getByTestId('web-check').click();
  await expect(page.getByTestId('web-results')).toContainText('Failed:');
  await code(page, 'web-editor', '<h1>Chanda Mwila</h1>\n<p>I am a grade 10 learner who loves robots and solar power.</p>\n<ul><li>Arduino</li><li>Football</li><li>Maths</li></ul>\n<a href="https://stembuild.vercel.app">STEMBuild</a>\n');
  await page.getByTestId('web-check').click();
  await expect(page.getByTestId('web-passed')).toBeVisible();
  await expect(page.frameLocator('[data-testid="web-frame"]').locator('h1')).toHaveText('Chanda Mwila');
  await shot(page, '1-web');
  // Responsive layout: checked at both phone and desktop width.
  await page.getByTestId('webp-responsive').click();
  await page.getByTestId('webfile-css').click();
  await code(page, 'web-editor', 'body { font-family: system-ui; margin: 0; padding: 12px; }\n.tile { background: #eef4ff; border-radius: 10px; padding: 16px; }\n.tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }\n@media (max-width: 600px) { .tiles { grid-template-columns: 1fr; } }\n');
  await page.getByTestId('web-check').click();
  await expect(page.getByTestId('web-results')).toContainText('switch screen size');
  await page.getByTestId('device-phone').click();
  await page.getByTestId('web-check').click();
  await expect(page.getByTestId('web-passed')).toBeVisible();
  await shot(page, '2-responsive-phone');
  // The to-do app: localStorage survives the preview reloading.
  await page.getByTestId('webp-todo').click();
  await page.getByTestId('webfile-js').click();
  await code(page, 'web-editor', "const input = document.querySelector('#task');\nconst list = document.querySelector('#list');\nlet todos = JSON.parse(localStorage.getItem('todos') || '[]');\nfunction save() { localStorage.setItem('todos', JSON.stringify(todos)); }\nfunction render() {\n  list.innerHTML = '';\n  todos.forEach((t, i) => { const li = document.createElement('li'); li.textContent = t; li.onclick = () => { todos.splice(i, 1); save(); render(); }; list.appendChild(li); });\n}\ndocument.querySelector('#add').onclick = () => { todos.push(input.value); save(); render(); };\nrender();\n");
  await page.getByTestId('web-check').click();
  await expect(page.getByTestId('web-passed')).toBeVisible();
  await page.getByTestId('devtab-careers').click();
  await page.getByTestId('track-web').click();
  await expect(page.getByTestId('step-web:profile')).toHaveClass(/done/);
  expect(errors).toEqual([]);
});

test('code: JavaScript, TypeScript (type errors caught) and Python really run the tests; pandas runs', async ({ page }) => {
  const errors: string[] = [];
  await open(page, errors);
  await page.getByTestId('devtab-code').click();
  await page.getByTestId('ex-fizzbuzz').click();
  // JavaScript: starter fails, a correct answer passes all tests including hidden ones.
  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('test-results')).toContainText('Failed:');
  const js = "function fizzbuzz(n) {\n  if (n % 15 === 0) return 'FizzBuzz';\n  if (n % 3 === 0) return 'Fizz';\n  if (n % 5 === 0) return 'Buzz';\n  return String(n);\n}\n";
  await code(page, 'ex-editor', js);
  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('all-passed')).toContainText('All 6 tests passed in JavaScript');
  // TypeScript: a type error is reported by the real compiler.
  await page.getByTestId('lang-ts').click();
  await code(page, 'ex-editor', "function fizzbuzz(n: number): string {\n  if (n % 15 === 0) return 'FizzBuzz';\n  if (n % 3 === 0) return 'Fizz';\n  if (n % 5 === 0) return 'Buzz';\n  return n;\n}\n");
  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('test-results')).toContainText("error TS2322: Type 'number' is not assignable to type 'string'", { timeout: 180_000 });
  await code(page, 'ex-editor', "function fizzbuzz(n: number): string {\n  if (n % 15 === 0) return 'FizzBuzz';\n  if (n % 3 === 0) return 'Fizz';\n  if (n % 5 === 0) return 'Buzz';\n  return String(n);\n}\n");
  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('all-passed')).toContainText('in TypeScript', { timeout: 60_000 });
  // Python (Pyodide).
  await page.getByTestId('lang-py').click();
  await code(page, 'ex-editor', "def fizzbuzz(n):\n    if n % 15 == 0: return 'FizzBuzz'\n    if n % 3 == 0: return 'Fizz'\n    if n % 5 == 0: return 'Buzz'\n    return str(n)\n");
  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('all-passed')).toContainText('in Python', { timeout: 240_000 });
  // Playground: real pandas, without the library's own deprecation chatter.
  await page.getByTestId('play-playground-pandas').click();
  await page.getByTestId('run-code').click();
  await expect(page.getByTestId('run-output')).toContainText('Hottest hour: 14', { timeout: 300_000 });
  await expect(page.getByTestId('run-output')).toContainText('Correlation temp vs soil');
  await expect(page.getByTestId('run-output')).not.toContainText('Pyarrow');
  await shot(page, '4-pandas');
  expect(errors).toEqual([]);
});

test('code: C++ is compiled by avr-gcc and run on the emulated ATmega328P; compile errors point at the line', async ({ page }) => {
  const errors: string[] = [];
  await open(page, errors);
  await page.getByTestId('devtab-code').click();
  await page.getByTestId('ex-fizzbuzz').click();
  await page.getByTestId('lang-cpp').click();
  await code(page, 'ex-editor', 'String fizzbuzz(int n) {\n  return n % 3 == 0 ? "Fizz" : String(n)\n}\n');
  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('test-results')).toContainText("main.cpp:3:1: error: expected ';' before '}' token", { timeout: 300_000 });
  await expect(page.getByTestId('test-results')).not.toContainText('avr-ld');
  await code(page, 'ex-editor', 'String fizzbuzz(int n) {\n  if (n % 15 == 0) return "FizzBuzz";\n  if (n % 3 == 0) return "Fizz";\n  if (n % 5 == 0) return "Buzz";\n  return String(n);\n}\n');
  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('all-passed')).toContainText('in C++', { timeout: 300_000 });
  await shot(page, '3-cpp');
  expect(errors).toEqual([]);
});

test('SQL: a real SQLite query is checked by its rows; SQL injection exploited and fixed', async ({ page }) => {
  const errors: string[] = [];
  await open(page, errors);
  await page.getByTestId('devtab-sql').click();
  await page.getByTestId('sqlx-join').click();
  await code(page, 'sql-editor', 'SELECT sensors.kind, sensors.location FROM sensors;');
  await page.getByTestId('sql-check').click();
  await expect(page.getByTestId('sql-results')).toContainText('Expected 3 columns', { timeout: 120_000 });
  await code(page, 'sql-editor', 'SELECT s.kind, s.location, st.name\nFROM sensors s JOIN students st ON st.id = s.owner_id;');
  await page.getByTestId('sql-check').click();
  await expect(page.getByTestId('sql-pass')).toBeVisible();
  await expect(page.getByTestId('sql-results')).toContainText('Chanda');
  await page.getByTestId('sql-injection-tab').click();
  await page.getByTestId('inj-user').fill("admin' --");
  await page.getByTestId('inj-pass').fill('no idea');
  await page.getByTestId('inj-login').click();
  await expect(page.getByTestId('inj-result')).toContainText('Logged in as ADMIN without the password');
  await code(page, 'inj-fix', 'SELECT id, username, is_admin FROM users WHERE username = ? AND password_hash = ?');
  await page.getByTestId('inj-test-fix').click();
  await expect(page.getByTestId('inj-fix-result')).toContainText('You broke in and then closed the hole');
  await shot(page, '5-sql-injection');
  expect(errors).toEqual([]);
});

test('terminal & Git: run code, commit, push, branch, PR with CI that fails then passes, review, merge, pull', async ({ page }) => {
  const errors: string[] = [];
  await open(page, errors);
  await page.getByTestId('devtab-terminal').click();
  const term = page.getByTestId('terminal-screen');
  const type = async (cmd: string) => { await page.getByTestId('terminal-input').fill(cmd); await page.getByTestId('terminal-input').press('Enter'); await expect(page.getByTestId('terminal-input')).toBeEnabled({ timeout: 120_000 }); };
  await type('ls');
  await expect(term).toContainText('README.md  app.js  package.json  src/  tests/');
  await type('node app.js');
  await expect(term).toContainText('31 °C -> ALARM');
  await type('npm test');
  await expect(term).toContainText('ℹ pass 1');
  await type('git init');
  await type('git add .');
  await type('git commit -m "First version"');
  await expect(term).toContainText('(root-commit)');
  await type('git remote add origin https://git.stembuild.local/learner/farm-monitor.git');
  await type('git push -u origin main');
  await expect(term).toContainText('* [new branch]      main -> main');
  await type('git switch -c humidity');
  // Add a feature with a bug, and a test for it.
  await page.getByTestId('file-src/alarm.js').click();
  await code(page, 'term-editor', "function tempAlarm(tempC, limitC) {\n  return tempC >= limitC ? 'ALARM' : 'ok';\n}\nfunction humidityAlarm(pct) {\n  return pct > 80 ? 'DAMP' : 'ok';\n}\nmodule.exports = { tempAlarm, humidityAlarm };\n");
  await type(`echo "const assert = require('assert'); const { humidityAlarm } = require('../src/alarm'); assert.strictEqual(humidityAlarm(80), 'DAMP');" > tests/humidity.test.js`);
  await type('npm test');
  await expect(term).toContainText('✖ tests/humidity.test.js');
  await type('git add . && git commit -m "Add humidity alarm" && git push -u origin humidity');
  await expect(term).toContainText('humidity -> humidity');
  // Pull request: CI fails on the bug, so protection blocks the merge.
  await page.getByTestId('host-tab').click();
  await page.getByTestId('pr-head').selectOption('humidity');
  await page.getByTestId('pr-create').click();
  await expect(page.getByTestId('pr-view')).toContainText('humidityAlarm');
  await page.getByTestId('pr-run-checks').click();
  await expect(page.getByTestId('pr-checks')).toContainText('Some checks failed');
  await page.getByTestId('pr-approve').click();
  await page.getByTestId('pr-merge').click();
  await expect(page.getByTestId('pr-error')).toContainText('checks must pass');
  await shot(page, '6-pr-blocked');
  // Fix the bug, push, CI passes, merge.
  await page.getByTestId('file-src/alarm.js').click();
  await code(page, 'term-editor', "function tempAlarm(tempC, limitC) {\n  return tempC >= limitC ? 'ALARM' : 'ok';\n}\nfunction humidityAlarm(pct) {\n  return pct >= 80 ? 'DAMP' : 'ok';\n}\nmodule.exports = { tempAlarm, humidityAlarm };\n");
  await type('git add . && git commit -m "Damp at exactly 80%" && git push');
  await page.getByTestId('host-tab').click();
  await page.getByText('#1 humidity').click();
  await page.getByTestId('pr-run-checks').click();
  await expect(page.getByTestId('pr-checks')).toContainText('All checks passed');
  await page.getByTestId('pr-merge').click();
  await expect(page.getByTestId('pr-state')).toHaveText('merged');
  await shot(page, '7-pr-merged');
  await type('git switch main && git pull origin main');
  await expect(term).toContainText('Fast-forward');
  await type('git log --oneline');
  await expect(term).toContainText('Merge pull request #1 from humidity');
  await type(`curl https://practice-api.stembuild.local/sensors`);
  await expect(term).toContainText('"Greenhouse"');
  expect(errors).toEqual([]);
});

test('API tools, hash cracking and the Python debugger; DevOps track progress counted', async ({ page }) => {
  const errors: string[] = [];
  await open(page, errors);
  await page.getByTestId('devtab-api').click();
  await page.getByTestId('preset-Create a sensor').click();
  await page.getByTestId('http-send').click();
  await expect(page.getByTestId('http-status')).toHaveText('201 Created');
  await page.getByTestId('preset-Secure page').click();
  await page.getByTestId('http-headers').fill('');
  await page.getByTestId('http-send').click();
  await expect(page.getByTestId('http-status')).toHaveText('401 Unauthorized');
  await page.getByTestId('preset-Secure page').click();
  await page.getByTestId('http-send').click();
  await expect(page.getByTestId('http-status')).toHaveText('200 OK');
  await shot(page, '8-api');
  await page.getByTestId('tool-hash').click();
  await page.getByTestId('crack-guess').fill('123456');
  await page.getByTestId('crack-try').click();
  await expect(page.getByTestId('crack-lab')).toContainText('does not match');
  await page.getByTestId('crack-guess').fill('password');
  await page.getByTestId('crack-try').click();
  await expect(page.getByTestId('crack-ok')).toBeVisible();
  // Debugger: step through the buggy "largest" and watch best stay 0.
  await page.getByTestId('devtab-debug').click();
  await page.getByRole('option', { name: 'Find the bug (largest value)' }).click();
  await page.getByTestId('debug-start').click();
  await expect(page.getByTestId('debug-pos')).toContainText('Step 1 of', { timeout: 240_000 });
  for (let i = 0; i < 8; i++) await page.getByTestId('debug-step').click();
  await expect(page.getByTestId('debug-vars')).toContainText('best');
  await page.getByRole('button', { name: 'Last step' }).click();
  await expect(page.getByTestId('debug-out')).toHaveText('0');
  await shot(page, '9-debugger');
  await page.getByTestId('devtab-careers').click();
  await page.getByTestId('track-security').click();
  await expect(page.getByTestId('step-api:hash-cracked')).toHaveClass(/done/);
  await page.getByTestId('paths-home').click();
  await page.getByTestId('track-games').click();
  await expect(page.getByTestId('step-debug:used')).toHaveClass(/done/);
  expect(errors).toEqual([]);
});
