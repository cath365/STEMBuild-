import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Phase 5 step 3: the line-following car opens ready to run; its two line sensors read the black line as it
// drives; the chart records sensors and motors; a paused run steps on by its own clock; the pin table shows
// what the program does with each pin; and faults in the code or the wiring show as what they are.

test.setTimeout(2_400_000);   // a busy computer runs the virtual Uno many times slower than real time
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `line-${name}.png`) }); };
const clock = async (page: Page) => Number((await page.getByTestId('monitors').locator('h4').first().innerText()).match(/([\d.]+) s$/)?.[1] ?? NaN);
const place = async (page: Page) => { const r = page.getByTestId('robot-place'); return { x: Number(await r.getAttribute('data-x')), y: Number(await r.getAttribute('data-y')) }; };

test('the line-following car follows its line, records a chart, steps while paused, and shows pin faults', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('open-line-car').click();
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('robot-ready')).toContainText('Ready to drive', { timeout: 600_000 });   // the 3D parts are built first
  await expect(page.getByTestId('arena-line')).toBeChecked();
  // Before it runs, the program's pins already match the wiring.
  await expect(page.getByTestId('pin-watch')).toBeVisible();
  await expect(page.getByTestId('pin-problem')).toHaveCount(0);

  await page.getByTestId('run-virtual').click();
  await expect(page.getByTestId('robot-place')).toBeVisible({ timeout: 600_000 });
  await expect(page.getByTestId('line-reading')).toHaveCount(2);
  const start = await place(page);
  await expect.poll(async () => { const p = await place(page); return Math.hypot(p.x - start.x, p.y - start.y); }, { timeout: 900_000, intervals: [500] }).toBeGreaterThan(150);
  // Speed by PWM: the enable pins switch fast, HIGH part of the time.
  await expect(page.getByTestId('pin-D9')).toContainText(/% of the time/, { timeout: 300_000 });
  await expect.poll(async () => Number(await page.getByTestId('run-chart').getAttribute('data-samples')), { timeout: 300_000 }).toBeGreaterThan(20);
  await shot(page, '1-following');

  // Pause, then let it run on by 0.1 s of its own time and pause again.
  await page.getByTestId('run-pause').click();
  await expect(page.getByTestId('run-resume')).toBeVisible();
  const before = await clock(page);
  await page.getByTestId('step-100').click();
  await expect.poll(() => clock(page), { timeout: 300_000 }).toBeGreaterThan(before + 0.05);
  const after = await clock(page);
  expect(after - before).toBeLessThan(0.2);
  await expect(page.getByTestId('run-resume')).toBeVisible();
  await shot(page, '2-stepped');

  // The numbers, saved: marked as simulated.
  const download = page.waitForEvent('download');
  await page.getByTestId('save-csv').click();
  const file = await (await download).path();
  expect(readFileSync(file, 'utf8')).toContain('Simulated by STEMBuild, not measured on a real robot');
  await page.getByTestId('run-stop').click();

  // A fault in the code: the left sensor's pin is wrong.
  await page.getByRole('tab', { name: 'Code' }).click();
  const code = page.getByTestId('code-panel').locator('textarea');
  await code.fill((await code.inputValue()).replace('LEFT_SENSOR = 2', 'LEFT_SENSOR = 12'));
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('pin-problem').filter({ hasText: 'uses D12' })).toContainText('nothing is wired to it');
  await expect(page.getByTestId('pin-problem').filter({ hasText: 'on D2' })).toContainText('never reads D2');
  await shot(page, '3-code-fault');

  // A fault in the wiring: the obstacle car without its echo wire.
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); });
  await page.reload();
  await page.getByTestId('open-robot-car').click();
  await page.getByRole('tab', { name: 'Wire' }).click();
  await page.getByRole('button', { name: /^Remove wire Arduino Uno D8 to / }).click();
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('pin-problem').filter({ hasText: 'D8' })).toContainText('nothing is wired to it');
  await shot(page, '4-wiring-fault');
  expect(errors).toEqual([]);
});
