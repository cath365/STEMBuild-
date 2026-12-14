import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_DEFS, solutionDoc } from '../../src/lib/studio/experiments/build-projects';
import { resolve } from '../../src/lib/studio/experiments/framework';
import { projectCode } from '../../src/lib/studio/experiments/projects';

// Save the labs once, cut the network, and build a project: the page must open, the sketch must
// compile and the project must pass its test bench with no internet at all.
test('after “Use offline”, a project compiles and works with the network switched off', async ({ page, context }) => {
  test.setTimeout(1_200_000);
  await page.setViewportSize({ width: 1500, height: 900 });
  // On a slow link the 53 MB compiler can take most of an hour: TOOLCHAIN_DIR serves the same
  // package files locally. The route is removed before the network is cut, so the offline part
  // can only use what the browser really saved.
  const local = process.env.TOOLCHAIN_DIR;
  const serveLocal = (route: import('@playwright/test').Route) => {
    const path = route.request().url().split('avr-gcc-wasm@0.2.0/')[1].split('?')[0];
    const type = path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.js') || path.endsWith('.mjs') ? 'text/javascript' : path.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    try { return route.fulfill({ status: 200, body: readFileSync(join(local ?? '', path)), headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { return route.fulfill({ status: 404, body: '' }); }
  };
  if (local) for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await context.route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, serveLocal);
  await page.goto('/studio/build/smart-dustbin');
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  const offline = page.getByTestId('workspace-maker-studio').getByTestId('offline-labs');
  await offline.getByRole('button', { name: '⤓ Use offline' }).click();
  await expect(offline).toContainText('60 MB');
  await offline.getByRole('button', { name: 'Download (60 MB)' }).click();
  await expect(offline).toContainText('Works offline', { timeout: 900_000 });

  // A correctly wired dustbin with its sketch, as a learner would have built it.
  const def = BUILD_DEFS.find((d) => d.id === 'bp-smart-dustbin')!;
  const doc = solutionDoc(def);
  doc.code = projectCode(def, doc, resolve(doc, def).pins);
  await page.evaluate((v) => localStorage.setItem('stembuild-build-bench-smart-dustbin', v), JSON.stringify(doc));

  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await context.setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await page.reload();
  await expect(page.getByTestId('real-world')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('tab', { name: 'Challenges' }).click();
  const card = page.locator('[id="challenge-bp-smart-dustbin-assess"]');
  await card.locator('summary').click();
  await card.getByRole('button', { name: 'Run the test bench' }).click();
  await expect(card.locator('.studio-results')).toBeVisible({ timeout: 600_000 });
  const results = await card.locator('.studio-results li').evaluateAll((els) => els.map((e) => `${e.classList.contains('pass') ? 'PASS' : 'FAIL'} ${e.textContent}`));
  expect(results.filter((r) => r.startsWith('FAIL')), results.join('\n')).toEqual([]);

  // Other labs open offline too.
  await page.goto('/build/smart-dustbin');
  await expect(page.getByRole('heading', { name: 'Smart Dustbin' }).first()).toBeVisible();
  await page.goto('/pcb-studio');
  await expect(page.getByTestId('workspace-pcb-studio')).toBeVisible({ timeout: 60_000 });
  await page.goto('/hardware-lab');
  await expect(page.getByTestId('workspace-hardware-lab')).toBeVisible({ timeout: 60_000 });
  await context.setOffline(false);
});

test('offline with nothing saved: the compile error says what to do', async ({ page, context }) => {
  test.setTimeout(300_000);
  await page.goto('/studio');
  await page.evaluate(async () => { localStorage.clear(); for (const k of await caches.keys()) await caches.delete(k); });
  await page.reload();
  await context.setOffline(true);
  await page.getByRole('button', { name: '▶ Run' }).click();
  await page.getByRole('tab', { name: 'Code' }).click();
  await expect(page.locator('.studio-status, .studio-error').first()).toContainText(/offline/i, { timeout: 120_000 });
  await context.setOffline(false);
});

test('offline pack: one computer saves it, another loads it (compiler sites blocked) and builds offline', async ({ browser }) => {
  test.setTimeout(1_500_000);
  const local = process.env.TOOLCHAIN_DIR;
  const serve = (route: import('@playwright/test').Route) => {
    const path = route.request().url().split('avr-gcc-wasm@0.2.0/')[1].split('?')[0];
    const type = path.endsWith('.wasm') ? 'application/wasm' : /\.m?js$/.test(path) ? 'text/javascript' : path.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    try { return route.fulfill({ status: 200, body: readFileSync(join(local ?? '', path)), headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { return route.fulfill({ status: 404, body: '' }); }
  };
  // Computer A: save everything, then make the pack.
  const a = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  if (local) for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await a.route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, serve);
  const pa = await a.newPage();
  await pa.goto('/studio/build/smart-dustbin');
  const offA = pa.getByTestId('workspace-maker-studio').getByTestId('offline-labs');
  await offA.getByRole('button', { name: '⤓ Use offline' }).click();
  await offA.getByRole('button', { name: 'Download (60 MB)' }).click();
  await expect(offA).toContainText('Works offline', { timeout: 900_000 });
  const dl = pa.waitForEvent('download', { timeout: 180_000 });  // packing 53 MB is slow on a small computer
  await offA.getByRole('button', { name: 'Save offline pack' }).click();
  const packPath = test.info().outputPath('stembuild-offline-pack.zip');
  await (await dl).saveAs(packPath);   // closing computer A deletes its temporary downloads
  await expect(offA).toContainText('stembuild-offline-pack.zip');
  await a.close();

  // Computer B: the compiler sites are unreachable; the pack is the only source of the compiler.
  const b = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  let cdnRequests = 0;
  for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await b.route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, (route) => { cdnRequests++; return route.abort(); });
  const pb = await b.newPage();
  await pb.goto('/studio/build/smart-dustbin');
  const offB = pb.getByTestId('workspace-maker-studio').getByTestId('offline-labs');
  await offB.getByTestId('offline-pack-input').setInputFiles(packPath);
  await expect(offB).toContainText('Works offline', { timeout: 600_000 });
  expect(cdnRequests, 'nothing was downloaded from the compiler sites').toBe(0);

  const def = BUILD_DEFS.find((d) => d.id === 'bp-smart-dustbin')!;
  const doc = solutionDoc(def);
  doc.code = projectCode(def, doc, resolve(doc, def).pins);
  await pb.evaluate((v) => localStorage.setItem('stembuild-build-bench-smart-dustbin', v), JSON.stringify(doc));
  await b.unrouteAll({ behavior: 'ignoreErrors' });
  await b.setOffline(true);
  await pb.reload();
  await pb.getByRole('tab', { name: 'Challenges' }).click();
  const card = pb.locator('[id="challenge-bp-smart-dustbin-assess"]');
  await card.locator('summary').click();
  await card.getByRole('button', { name: 'Run the test bench' }).click();
  await expect(card.locator('.studio-results')).toBeVisible({ timeout: 600_000 });
  const results = await card.locator('.studio-results li').evaluateAll((els) => els.map((e) => `${e.classList.contains('pass') ? 'PASS' : 'FAIL'} ${e.textContent}`));
  expect(results.filter((r) => r.startsWith('FAIL')), results.join('\n')).toEqual([]);
  await b.close();
});

test('a tampered offline pack is refused', async ({ page }) => {
  test.setTimeout(300_000);
  const { zip } = await import('../../src/lib/zip');
  const fake = zip([{ name: 'stembuild-offline-pack.json', content: '{"kind":"stembuild-offline-pack"}' }, { name: 'avr-gcc-wasm/index.js', content: 'alert("not the compiler")' }]);
  await page.goto('/studio/build/smart-dustbin');
  const off = page.getByTestId('workspace-maker-studio').getByTestId('offline-labs');
  await off.getByTestId('offline-pack-input').setInputFiles({ name: 'stembuild-offline-pack.zip', mimeType: 'application/zip', buffer: Buffer.from(fake) });
  await expect(off.getByRole('alert')).toContainText(/incomplete or has been changed/);
  expect(await page.evaluate(async () => !!(await (await caches.open('stembuild-toolchain-avr-gcc-0.2.0')).match('https://cdn.jsdelivr.net/npm/@horang-corp/avr-gcc-wasm@0.2.0/index.js')))).toBe(false);
});
