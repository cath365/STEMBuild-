import { test, expect } from '@playwright/test';
import path from 'node:path';

// Auto-enclosure in the browser: add an Arduino Uno, press Make enclosure; a base (with standoffs and
// USB-B and power-jack openings) and a lid appear, the Uno is fastened to the base, and the values
// that are not from Arduino's drawing are flagged.
test.setTimeout(600_000);

test('Arduino Uno: make an enclosure round it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await page.getByTestId('new-project-name').fill('Uno box', { timeout: 180_000 });
  await page.getByTestId('create-project').click();
  await page.getByRole('button', { name: 'Add Arduino Uno R3' }).click();
  // Click empty space so the project panel (not the board's properties) shows.
  await page.getByTestId('workshop-viewport').click({ position: { x: 10, y: 10 } });

  const panel = page.getByTestId('enclosure-panel');
  await expect(panel).toContainText('Arduino Uno R3');
  await expect(panel.getByTestId('unverified-badge')).toContainText('board thickness');
  await panel.getByTestId('make-enclosure').click();
  const log = page.getByTestId('workshop-console');
  await expect(log).toContainText('Enclosure made: base and lid, 4 standoffs, openings for USB-B, Power jack (2.1 mm)', { timeout: 60_000 });
  await expect(log).toContainText('USB-B: its height is a typical value');
  await expect(log).toContainText('Power jack (2.1 mm) sits');
  await expect(log).toContainText('opening sized for a typical plug body (16 × 12 mm)');
  await expect(log).toContainText('Room for jumper wires');
  const p = await page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-workshop-project-v1')!));
  expect(p.bodies.map((b: { name: string }) => b.name)).toEqual(['Arduino Uno R3', 'Enclosure base', 'Enclosure lid']);
  expect(p.joints.some((j: { child: string; parent: string }) => j.child === p.bodies[0].id && j.parent === p.bodies[1].id)).toBe(true);
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (3)');
  await page.waitForTimeout(6000);   // let the base and lid build
  if (process.env.HW_SHOTS_DIR) await page.screenshot({ path: path.join(process.env.HW_SHOTS_DIR, 'enclosure-1.png') });
  expect(errors).toEqual([]);
});

test('Raspberry Pi 4: enclosure with M2.5 screws, vents and a GPIO slot by default', async ({ page }) => {
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await page.getByTestId('new-project-name').fill('Pi box', { timeout: 180_000 });
  await page.getByTestId('create-project').click();
  await page.getByText('Computers', { exact: true }).click();   // the group starts collapsed
  await page.getByRole('button', { name: 'Add Raspberry Pi 4 Model B' }).click();
  await page.getByTestId('workshop-viewport').click({ position: { x: 10, y: 10 } });
  const panel = page.getByTestId('enclosure-panel');
  await expect(panel.getByTestId('enc-vents')).toBeChecked();
  await expect(panel.getByTestId('enc-header-slot')).toBeChecked();
  await expect(panel).toContainText('(M2.5)');
  await panel.getByTestId('enc-fan').selectOption('30');
  await panel.getByTestId('make-enclosure').click();
  const log = page.getByTestId('workshop-console');
  await expect(log).toContainText('openings for 3.5 mm AV jack, microSD slot (underside), USB-C power', { timeout: 60_000 });
  await expect(log).toContainText('vent slots, a 30 mm fan mount, a GPIO cable slot');
  await expect(log).toContainText('M2.5 hole sizes');
  await page.waitForTimeout(6000);
  if (process.env.HW_SHOTS_DIR) await page.screenshot({ path: path.join(process.env.HW_SHOTS_DIR, 'enclosure-pi4.png') });
});
