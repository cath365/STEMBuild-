import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// Mechanical assembly (spec Phase 4): a blue bracket and an orange moving arm — two hinge leaves whose
// knuckles interleave. Place both, turn the arm round, align the pivot holes by snapping, slide it along
// the pin axis, check the real shapes do not collide, pin them as a hinge, turn the arm, check the
// motion through the range (it finds where the hinge would jam), limit it, save and reopen.

test.setTimeout(300_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `assembly-${name}.png`) }); };

async function designLeaf(page: Page, name: string, second: number) {
  await page.getByRole('button', { name: 'Design Hinge leaf' }).click();
  await page.getByTestId('part-name').fill(name);
  await page.getByTestId('param-second').fill(String(second));
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('save-part').click();
  await page.getByTestId('place-part').click();
  await expect(page.getByTestId('body-properties')).toBeVisible();
}

test('bracket and arm: snap the pivot, check fit, pin as a hinge, turn it, check the motion, save and reopen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Robotic arm');
  await page.getByTestId('create-project').click();

  await designLeaf(page, 'Blue bracket', 0);
  await designLeaf(page, 'Orange arm', 1);

  // The arm is selected after placing it. Turn it round (180° about Z) so it faces the bracket.
  await page.getByTestId('body-rot-z').fill('180');
  // Align the pivot: snap the arm's hinge axis onto the bracket's.
  await page.getByTestId('snap-mine').selectOption({ label: 'Hinge axis' });
  await page.getByTestId('snap-target').selectOption({ label: 'Hinge axis' });
  await page.getByTestId('snap').click();
  await expect(page.getByTestId('snap-note')).toContainText('Their axes are parallel');
  // Both parts' pivot points now coincide; slide the arm 40 mm along the pin so its knuckles sit between the bracket's.
  await page.getByTestId('body-pos-x').fill('40');
  // (The bracket sits wherever it was placed; the snap put the arm's pivot exactly on it, which the Fasten list below confirms.)
  await expect(page.getByTestId('fasten')).toContainText('lines up with Blue bracket “Hinge axis”');

  // Real-shape interference check (click empty space to deselect): the knuckles interleave without touching.
  await page.getByTestId('workshop-viewport').click({ position: { x: 10, y: 10 } });
  await page.getByTestId('check-interference').click();
  await expect(page.getByTestId('interference-report')).toContainText('✓ No two parts occupy the same space.', { timeout: 60_000 });
  await shot(page, '0-aligned');

  // Pin them as a hinge, from the arm.
  await page.getByTestId('workshop-library').getByRole('button', { name: 'Orange arm', exact: true }).click();
  await page.getByTestId('fasten-hinge').first().click();
  await expect(page.getByTestId('workshop-console')).toContainText('Orange arm now turns on Blue bracket about “Hinge axis”');
  const joint = page.getByTestId('joint-panel');
  await expect(joint).toContainText('Turns on Blue bracket about its X axis');
  await page.getByTestId('joint-value').fill('-60');
  await expect(joint).toContainText('Position: -60°');
  await page.waitForTimeout(500);
  await shot(page, '1-hinge-folding');
  // A butt hinge folds one way only: the default ±90° range drives the arm into the bracket's leaf. The check finds it.
  await page.getByTestId('check-motion').click();
  const report = page.getByTestId('motion-report');
  await expect(report).toContainText('✗ Blocked from', { timeout: 60_000 });
  await expect(report).toContainText('by Blue bracket');
  const from = Number((await report.innerText()).match(/Blocked from (-?\d+)°/)![1]);
  expect(from).toBeGreaterThan(30); expect(from).toBeLessThanOrEqual(90);
  // Limit the joint below where it collides, and check again.
  await page.getByTestId('joint-max').fill('30');
  await page.getByTestId('check-motion').click();
  await expect(report).toContainText('✓ Moves freely through its whole range (-90° to 30°)', { timeout: 60_000 });

  // Save happens automatically; reopen the page: the joint and its position are restored.
  await page.reload();
  await page.getByTestId('workshop-library').getByRole('button', { name: 'Orange arm', exact: true }).click();
  await expect(page.getByTestId('joint-panel')).toContainText('Position: -60°');
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (2)');
  expect(errors).toEqual([]);
});

test('interference: two parts pushed into each other are reported with their shared volume', async ({ page }) => {
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Clash test');
  await page.getByTestId('create-project').click();
  for (const name of ['Plate A', 'Plate B']) {
    await page.getByRole('button', { name: 'Design Blank part' }).click();
    await page.getByTestId('part-name').fill(name);
    await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 60_000 });
    await page.getByTestId('place-part').click();
  }
  // New parts are placed beside the assembly, never inside it: Plate B arrives 30 mm right of Plate A, nothing overlaps.
  await expect(page.getByTestId('body-pos-x')).toHaveValue('70');
  await expect(page.getByTestId('workshop-library')).not.toContainText('⚠');
  // Plate B (40 × 30 × 5) moved 10 mm along X: 30 × 30 × 5 = 4500 mm³ shared.
  await page.getByTestId('body-pos-x').fill('10');
  await page.getByTestId('workshop-viewport').click({ position: { x: 10, y: 10 } });
  await page.getByTestId('check-interference').click();
  await expect(page.getByTestId('interference-report')).toContainText('Plate A and Plate B share 4500 mm³', { timeout: 60_000 });
  // Move it clear: no clash.
  await page.getByTestId('workshop-library').getByRole('button', { name: /^Plate B( ⚠)?$/ }).click();
  await page.getByTestId('body-pos-x').fill('50');
  await page.getByTestId('workshop-viewport').click({ position: { x: 10, y: 10 } });
  await page.getByTestId('check-interference').click();
  await expect(page.getByTestId('interference-report')).toContainText('✓ No two parts occupy the same space.');
});

test('drag and drop: a part dragged from the library lands where it is dropped, on the floor', async ({ page }) => {
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Drag test');
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('library-hint')).toContainText('Drag a part into the 3D view');
  const view = page.getByTestId('workshop-viewport');
  const box = (await view.boundingBox())!;
  // Drop the Uno left of centre, then the HC-SR04 right of centre: two different places on the floor.
  await page.getByTestId('workshop-library').locator('.pcb-lib-item', { hasText: 'Arduino Uno R3' }).dragTo(view, { targetPosition: { x: box.width * 0.35, y: box.height * 0.6 } });
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (1)');
  await expect(page.getByTestId('body-properties').getByRole('textbox').first()).toHaveValue('Arduino Uno R3');
  await expect(page.getByTestId('body-pos-z')).toHaveValue('0');
  const unoX = Number(await page.getByTestId('body-pos-x').inputValue());
  await page.getByText('Sensors', { exact: true }).click();
  await page.getByTestId('workshop-library').locator('.pcb-lib-item', { hasText: 'HC-SR04 ultrasonic sensor' }).dragTo(view, { targetPosition: { x: box.width * 0.75, y: box.height * 0.6 } });
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (2)');
  await expect(page.getByTestId('body-properties').getByRole('textbox').first()).toHaveValue('HC-SR04 ultrasonic sensor');
  const sonarX = Number(await page.getByTestId('body-pos-x').inputValue());
  expect(sonarX).toBeGreaterThan(unoX + 20);   // dropped further right → placed further along +X
});
