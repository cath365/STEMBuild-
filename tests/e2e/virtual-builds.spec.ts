import { test, expect, type Page } from '@playwright/test';
import { BUILD_DEFS, solutionDoc, VIRTUAL_BUILDS } from '../../src/lib/studio/experiments/build-projects';
import { resolve } from '../../src/lib/studio/experiments/framework';
import { projectCode } from '../../src/lib/studio/experiments/projects';

const shots = process.env.HW_SHOTS_DIR;

async function wire(page: Page, from: string, to: string) {
  const ws = page.getByTestId('workspace-maker-studio');
  await ws.getByRole('button', { name: `${from}: start a wire` }).first().click();
  await ws.getByRole('button', { name: `${to}: connect here` }).first().click();
}

test('smart dustbin: assemble the real parts, run the code, and watch the lid open and close', async ({ page }) => {
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 1600, height: 950 });
  await page.goto('/build/smart-dustbin');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  // The project page has a build step on the virtual bench.
  await page.getByRole('button', { name: /Build it on the virtual bench/ }).first().click();
  const card = page.getByTestId('virtual-build-card');
  await expect(card).toContainText('HC-SR04');
  await expect(card).toContainText('Not started yet');
  await card.getByTestId('open-virtual-bench').click();
  await expect(page).toHaveURL(/\/studio\/build\/smart-dustbin$/);

  const ws = page.getByTestId('workspace-maker-studio');
  const realWorld = page.getByTestId('real-world');
  await expect(realWorld).toBeVisible();
  // Empty bench: the learner places the parts from the project's own list.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-build-bench-smart-dustbin') ?? '{"parts":[]}').parts.length)).toBe(0);
  const featured = page.locator('.ms-lib-featured');
  await featured.getByRole('button', { name: 'Add HC-SR04 distance sensor' }).click();
  await featured.getByRole('button', { name: 'Add Micro servo' }).click();

  // Wire every pin, exactly as on a real breadboard.
  await wire(page, 'HC-SR04 distance sensor VCC', 'Arduino pin 5V');
  await wire(page, 'HC-SR04 distance sensor GND', 'Arduino pin GND');
  await wire(page, 'HC-SR04 distance sensor TRIG', 'Arduino pin 9');
  await wire(page, 'HC-SR04 distance sensor ECHO', 'Arduino pin 10');
  await wire(page, 'Micro servo GND', 'Arduino pin GND');
  await wire(page, 'Micro servo V+', 'Arduino pin 5V');
  await wire(page, 'Micro servo SIG', 'Arduino pin 6');
  await expect(page.locator('.exp-panel')).toContainText('4 of', { timeout: 30_000 });

  // The sketch is generated for the pins actually used; then compile and run it.
  await page.getByRole('button', { name: 'Insert a sketch for my wiring' }).click();
  await page.getByRole('tab', { name: 'Code' }).click();
  await expect(page.getByLabel('Arduino sketch')).toHaveValue(/TRIG_PIN = 9;[\s\S]*ECHO_PIN = 10;[\s\S]*SERVO_PIN = 6;/);
  await page.getByRole('tab', { name: 'Experiment' }).click();
  await page.getByRole('button', { name: '▶ Run' }).click();
  await expect(realWorld).toContainText('your code is running', { timeout: 600_000 });

  // A hand comes close: the lid really opens.
  const hand = realWorld.getByLabel('Hand distance from the bin');
  await hand.fill('10');
  await expect(realWorld.locator('svg')).toHaveAttribute('aria-label', /lid open/, { timeout: 30_000 });
  if (shots) await page.screenshot({ path: `${shots}/dustbin-open.png` });
  // The hand goes away: after the 3 s hold the lid closes.
  await hand.fill('80');
  await expect(realWorld.locator('svg')).toHaveAttribute('aria-label', /lid closed/, { timeout: 30_000 });
  if (shots) await page.screenshot({ path: `${shots}/dustbin-closed.png` });
  await expect(realWorld.locator('.rw-cases li.seen')).toHaveCount(2);

  await page.getByRole('button', { name: '■ Stop' }).click();

  // Back on the project page, the build is recorded.
  await page.goto('/build/smart-dustbin');
  await page.getByRole('button', { name: /Build it on the virtual bench/ }).first().click();
  await expect(page.getByTestId('virtual-build-card')).toContainText('You built it and saw it work');
});

// Every new project: the reference wiring and generated sketch compile and pass the project's own
// test bench (inputs driven, outputs measured) in the real browser simulator.
for (const def of BUILD_DEFS) {
  const slug = Object.values(VIRTUAL_BUILDS).find((v) => v.defId === def.id)!.slug;
  test(`virtual build works end to end: ${slug}`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.setViewportSize({ width: 1500, height: 900 });
    const doc = solutionDoc(def);
    doc.code = projectCode(def, doc, resolve(doc, def).pins);
    await page.goto(`/studio/build/${slug}`);
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [`stembuild-build-bench-${slug}`, JSON.stringify(doc)]);
    await page.reload();
    await page.getByRole('tab', { name: 'Challenges' }).click();
    const card = page.locator(`[id="challenge-${def.id}-assess"]`);
    await card.locator('summary').click();
    await card.getByRole('button', { name: 'Run the test bench' }).click();
    await expect(card.locator('.studio-results')).toBeVisible({ timeout: 600_000 });
    const results = await card.locator('.studio-results li').evaluateAll((els) => els.map((e) => `${e.classList.contains('pass') ? 'PASS' : 'FAIL'} ${e.textContent}`));
    expect(results.filter((r) => r.startsWith('FAIL')), results.join('\n')).toEqual([]);
    expect(results.length).toBeGreaterThan(1);
  });
}
