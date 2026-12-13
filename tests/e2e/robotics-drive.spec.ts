import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// Phase 5 step 2: the ready-made robot car drives in the arena. Its own sketch is compiled and runs on
// the emulated Uno; the physics moves it. Then a sketch that only drives forwards must end against the
// wall with stalled motors, and without its caster the robot must refuse to drive and say why.

test.setTimeout(2_400_000);   // a busy computer runs the virtual Uno many times slower than real time
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `drive-${name}.png`) }); };
const STRAIGHT = `void setup() { for (int p = 4; p <= 7; p++) pinMode(p, OUTPUT); digitalWrite(4, HIGH); digitalWrite(6, HIGH); }
void loop() {}
`;
const place = async (page: Page) => { const r = page.getByTestId('robot-place'); return { x: Number(await r.getAttribute('data-x')), y: Number(await r.getAttribute('data-y')) }; };

test('the robot car drives by its own sketch, stops at a wall, and explains when it cannot drive', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('open-robot-car').click();
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('robot-ready')).toContainText('Ready to drive', { timeout: 600_000 })   // the 3D parts are built first: slow on a weak computer;
  await page.getByRole('button', { name: 'Look at the whole arena' }).click();
  await shot(page, '1-arena');

  // The obstacle sketch: it moves off towards the sensor's side, and the sensor measures the arena.
  await page.getByTestId('run-virtual').click();
  await expect(page.getByTestId('robot-place')).toBeVisible({ timeout: 600_000 });
  const start = await place(page);
  await expect.poll(async () => { const p = await place(page); return Math.hypot(p.x - start.x, p.y - start.y); }, { timeout: 600_000, intervals: [250] }).toBeGreaterThan(150);
  await expect(page.getByTestId('sonar-reading')).toContainText('cm');
  await shot(page, '2-driving');
  await page.getByTestId('run-stop').click();

  // Only forwards: past the box, to the wall; pushed against it, the motors stall.
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByTestId('code-panel').locator('textarea').fill(STRAIGHT);
  await page.getByRole('tab', { name: 'Test' }).click();
  await page.getByTestId('run-virtual').click();
  // Every motor is briefly stalled as it starts, so first wait until the robot reaches the box.
  await expect(page.getByTestId('robot-touch')).toContainText('Touching: Box 1', { timeout: 900_000 });
  await expect(page.getByTestId('motor-reading').first()).toContainText('stalled', { timeout: 300_000 });
  expect(Math.abs(Number(await page.getByTestId('robot-speed').getAttribute('data-mm')))).toBeLessThan(15);
  await shot(page, '3-wall');
  await page.getByTestId('run-stop').click();

  // On the stand the same sketch turns the wheels freely.
  await page.getByTestId('wheels-up').click();
  await page.getByTestId('run-virtual').click();
  await expect.poll(async () => Math.abs(Number(await page.getByTestId('motor-reading').first().getAttribute('data-rpm'))), { timeout: 600_000 }).toBeGreaterThan(160);
  await expect(page.getByTestId('robot-speed')).toHaveCount(0);
  await page.getByTestId('run-stop').click();

  // Take the caster off: it would tip over, so it does not drive, and says why.
  await page.getByTestId('use-arena').click();
  await page.getByRole('tab', { name: 'Assemble' }).click();
  await page.getByTestId('workshop-library').getByRole('button', { name: /^Ball caster( ⚠)?$/ }).click();
  await page.getByRole('button', { name: 'Remove from assembly' }).click();
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('robot-problems')).toContainText('would tip over');
  await page.getByTestId('run-virtual').click();
  await expect(page.getByTestId('lab-message')).toContainText('cannot drive yet');
  await shot(page, '4-no-caster');
  expect(errors).toEqual([]);
});
