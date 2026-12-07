import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// 3D wiring on Maker Studio's circuit (spec Phase 7): place the smart dustbin's electronics, wire them,
// check them, break a connection on purpose, see the check catch it, fix it, reload and keep the wiring.

test.setTimeout(240_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `wiring-${name}.png`) }); };

async function wire(page: Page, from: string, to: string, colour: string) {
  await page.getByTestId('wire-from').selectOption({ label: from });
  await page.getByTestId('wire-to').selectOption({ label: to });
  await page.getByTestId('wire-colour').selectOption({ label: colour });
  await page.getByTestId('wire-connect').click();
  await expect(page.getByTestId('wire-list')).toContainText(`${from.replace(' · ', ' ')} → ${to.replace(' · ', ' ')}`);
}

test('dustbin electronics: wire Uno, HC-SR04 and SG90; a missing ground is caught; wiring survives reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Automatic Smart Dustbin');
  await page.getByTestId('create-project').click();

  // Install the electronics; place them apart.
  await page.getByRole('button', { name: 'Add Arduino Uno R3' }).click();
  await page.getByText('Sensors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add HC-SR04 ultrasonic sensor' }).click();
  await page.getByTestId('body-pos-x').fill('100');
  await page.getByText('Motors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add SG90 micro servo' }).click();
  await page.getByTestId('body-pos-y').fill('90');

  await page.getByRole('tab', { name: 'Wire' }).click();
  const panel = page.getByTestId('wire-panel');
  await expect(panel).toContainText('Wiring');
  await wire(page, 'Arduino Uno R3 · 5V', 'HC-SR04 ultrasonic sensor · VCC', 'Red');
  await wire(page, 'Arduino Uno R3 · GND', 'HC-SR04 ultrasonic sensor · GND', 'Black');
  await wire(page, 'Arduino Uno R3 · D7', 'HC-SR04 ultrasonic sensor · TRIG', 'Yellow');
  await wire(page, 'Arduino Uno R3 · D6', 'HC-SR04 ultrasonic sensor · ECHO', 'Green');
  await wire(page, 'Arduino Uno R3 · 5V', 'SG90 micro servo · V+ (red)', 'Red');
  await wire(page, 'Arduino Uno R3 · D9', 'SG90 micro servo · SIG (orange)', 'Orange');
  await expect(page.getByTestId('wire-list').locator('li')).toHaveCount(6);
  // Not finished: the servo has no ground yet — the check says so.
  await expect(page.getByTestId('electrical-check')).toContainText('Servo has no power');
  await shot(page, '1-missing-ground');
  // Pick the second GND pin on the bottom header for the servo.
  await page.getByTestId('wire-from').selectOption({ label: 'SG90 micro servo · GND (brown)' });
  const gnds = await page.getByTestId('wire-to').locator('option', { hasText: 'Arduino Uno R3 · GND' }).all();
  expect(gnds.length).toBe(3);
  await page.getByTestId('wire-to').selectOption({ index: await gnds[1].evaluate((o) => (o as HTMLOptionElement).index) });
  await page.getByTestId('wire-colour').selectOption({ label: 'Black' });
  await page.getByTestId('wire-connect').click();
  await expect(page.getByTestId('wire-list').locator('li')).toHaveCount(7);
  await expect(page.getByTestId('electrical-check')).toContainText('✓ No wiring problems found.');

  // A wrong connection is refused or flagged: 5V straight to GND is a short circuit.
  await page.getByTestId('wire-from').selectOption({ label: 'Arduino Uno R3 · 5V' });
  await page.getByTestId('wire-to').selectOption({ index: await gnds[2].evaluate((o) => (o as HTMLOptionElement).index) });
  await page.getByTestId('wire-connect').click();
  await expect(page.getByTestId('electrical-check')).toContainText('Short circuit');
  await page.getByRole('button', { name: /Remove wire Arduino Uno R3 5V to Arduino Uno R3 GND/ }).click();
  await expect(page.getByTestId('electrical-check')).toContainText('✓ No wiring problems found.');
  await page.waitForTimeout(400);
  await shot(page, '2-wired');

  // Reload: the circuit and the 3D wiring are restored.
  await page.reload();
  await page.getByRole('tab', { name: 'Wire' }).click();
  await expect(page.getByTestId('wire-list').locator('li')).toHaveCount(7);
  await expect(page.getByTestId('electrical-check')).toContainText('✓ No wiring problems found.');
  expect(errors).toEqual([]);
});
