import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Phase 5 step 4: the ready-made robot car passes its ready-made test (reach the goal, touch nothing); a fault
// in the code makes the same test fail and say why; the report keeps apart what was simulated and what was
// assumed; and the hand-over to a real robot keeps the upload locked until the first checks are ticked.

test.setTimeout(9_000_000);   // a busy computer runs the virtual Uno many times slower than real time
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `robot-test-${name}.png`) }); };
const save = async (page: Page, id: string) => { const d = page.waitForEvent('download'); await page.getByTestId(id).click(); const f = await d; return { name: f.suggestedFilename(), text: readFileSync((await f.path())!, 'utf8') }; };

test('a driving test passes, fails for a real fault, and hands over to a real robot without touching one', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A stand-in for the browser's USB: the test fails if anything asks for a board that nobody asked for.
  await page.addInitScript(() => {
    const w = window as unknown as { asked: number }; w.asked = 0;
    Object.defineProperty(navigator, 'serial', { configurable: true, value: { addEventListener() {}, removeEventListener() {}, getPorts: async () => [], requestPort: async () => { w.asked++; throw new Error('no board'); } } });
  });
  const asked = () => page.evaluate(() => (window as unknown as { asked: number }).asked);
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('open-robot-car').click();
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('robot-ready')).toContainText('Ready to drive', { timeout: 600_000 });   // the 3D parts are built first
  await expect(page.getByTestId('arena-goal')).toBeChecked();
  await expect(page.getByTestId('goal-x')).toHaveValue('-42');

  // Before any test, the hand-over says so.
  await page.getByTestId('open-handover').click();
  await expect(page.getByTestId('handover-tests')).toContainText('No driving test has been run');
  await page.getByTestId('open-handover').click();

  const run = page.getByTestId('run-scenario-Reach the goal without touching anything');
  await run.click();
  const head = page.getByTestId('report-head').first(), body = page.getByTestId('report-body');
  await expect(head).toContainText('PASS', { timeout: 3_000_000 });
  await expect(body).toContainText(/reached after \d+\.\d s/);
  await expect(body).toContainText('touched nothing in');
  await expect(page.getByTestId('report-measured')).toContainText('Distance driven');
  await expect(page.getByTestId('report-simulated')).toContainText('emulated ATmega328P');
  await expect(page.getByTestId('report-assumed')).toContainText('typical values, not measured on your floor');
  await expect(page.getByTestId('report-limits')).toContainText('No real hardware was tested');
  await expect(page.getByTestId('run-resume')).toBeVisible();   // paused where the test ended
  await shot(page, '1-pass');
  await page.getByTestId('report-measured').scrollIntoViewIfNeeded(); await shot(page, '2-report');
  expect(await body.evaluate((e) => Math.max(...[...e.querySelectorAll('*')].map((x) => x.getBoundingClientRect().right)) - e.getBoundingClientRect().right), 'the report fits its panel').toBeLessThanOrEqual(1);
  const report = await save(page, 'download-report');
  for (const part of ['## Simulated', '## Assumed', '## Not shown by this test', 'PASS']) expect(report.text).toContain(part);
  await page.getByTestId('run-stop').click();

  // Moving the goal makes the report out of date.
  await page.getByTestId('goal-width').fill('32');
  await expect(body).toContainText('the arena changed');
  await page.getByTestId('goal-width').fill('30');
  await expect(body).not.toContainText('the arena changed');

  // The hand-over: list, document, and a locked upload.
  await page.getByTestId('open-handover').click();
  await expect(page.getByTestId('handover-tests')).toContainText('Passed in the simulation: Reach the goal');
  await expect(page.getByTestId('handover-wires').locator('tbody tr')).toHaveCount(15);
  const doc = await save(page, 'save-handover');
  expect(doc.name).toBe('Robot_car-real-robot.md');
  for (const part of ['has only been simulated', 'Wheels off the ground', 'Real robot (fill in)', 'NEAR_CM', 'void loop()']) expect(doc.text).toContain(part);
  expect((await save(page, 'save-sketch')).text).toContain('void loop()');
  await expect(page.getByTestId('upload-locked')).toBeVisible();
  await expect(page.getByTestId('upload-uno')).toHaveCount(0);
  await page.getByTestId('handover-wires').scrollIntoViewIfNeeded(); await shot(page, '3-handover');
  // Everything fits its narrow panel: checklist text that runs off the edge cannot be read.
  expect(await page.getByTestId('handover-steps').evaluate((e) => Math.max(...[...e.querySelectorAll('*')].map((x) => x.getBoundingClientRect().right)) - e.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  const bench = page.getByTestId('handover-steps').locator('ul').filter({ has: page.getByTestId('check-off') }).getByRole('checkbox');
  for (const box of await bench.all()) await box.check();
  await expect(page.getByTestId('upload-locked')).toContainText('1 left');
  await page.getByTestId('check-stand').check();
  await expect(page.getByTestId('upload-locked')).toHaveCount(0);
  await page.getByTestId('real-upload').scrollIntoViewIfNeeded(); await shot(page, '4-unlocked');
  await page.getByTestId('open-upload').click();
  await expect(page.getByTestId('upload-uno')).toBeVisible();
  expect(await asked(), 'nothing asked for a real board').toBe(0);

  // A fault: the robot ignores what is near it. The same test now fails, and the ticks start again.
  await page.getByRole('tab', { name: 'Code' }).click();
  const code = page.getByTestId('code-panel').locator('textarea');
  await code.fill((await code.inputValue()).replace('NEAR_CM = 30', 'NEAR_CM = 1'));
  await page.getByRole('tab', { name: 'Test' }).click();
  await page.getByTestId('open-handover').click();
  await expect(page.getByTestId('upload-locked')).toBeVisible();
  await expect(page.getByTestId('handover-tests')).toContainText('No driving test has been run on this version');
  await page.getByTestId('open-handover').click();
  await page.getByRole('button', { name: 'Edit' }).first().click();
  await page.getByTestId('scenario-editor').locator('input[type=number]').first().fill('35');
  await page.getByTestId('save-scenario').click();
  await run.click();
  await expect(head).toContainText('FAIL', { timeout: 3_000_000 });
  await expect(body).toContainText(/touched Box 3 at/);
  await expect(body).toContainText('so the test stopped there');   // it does not wait for the time limit
  await shot(page, '5-fail');
  expect(await asked(), 'nothing asked for a real board').toBe(0);

  // Off the floor and back on it: the goal is still there.
  await page.getByTestId('run-stop').click();
  await page.getByTestId('wheels-up').click();
  await expect(page.getByTestId('arena-goal')).toHaveCount(0);
  await page.getByTestId('use-arena').click();
  await expect(page.getByTestId('arena-goal')).toBeChecked();
  expect(errors).toEqual([]);
});
