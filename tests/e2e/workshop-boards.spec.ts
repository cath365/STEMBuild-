import { test, expect } from '@playwright/test';
import path from 'node:path';

// Development boards in the 3D Workshop: the Nano wires like the Uno (same chip); the ESP32, Pico,
// micro:bit, Mega and Raspberry Pi 4 are accurate mechanical parts that say where to program them;
// the Pi 4 mounting plate lines up with the Pi's holes.

test.setTimeout(400_000);
const shots = process.env.HW_SHOTS_DIR;

test('boards: Nano wired as the controller; ESP32 and Pi 4 are mechanical with programming links; Pi 4 plate fits', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Board test');
  await page.getByTestId('create-project').click();

  await page.getByRole('button', { name: 'Add Arduino Nano' }).click();
  await expect(page.getByTestId('board-program')).toContainText('Same chip as the Uno');
  await page.getByText('Sensors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add HC-SR04 ultrasonic sensor' }).click();
  await page.getByTestId('body-pos-x').fill('80');
  await page.getByRole('tab', { name: 'Wire' }).click();
  await page.getByTestId('wire-from').selectOption({ label: 'Arduino Nano · D7' });
  await page.getByTestId('wire-to').selectOption({ label: 'HC-SR04 ultrasonic sensor · TRIG' });
  await page.getByTestId('wire-connect').click();
  await expect(page.getByRole('button', { name: 'Remove wire Arduino Nano D7 to HC-SR04 ultrasonic sensor TRIG' })).toBeVisible();

  await page.getByRole('tab', { name: 'Assemble' }).click();
  await page.getByRole('button', { name: 'Add ESP32 DevKit V1 (30-pin)' }).click();
  await expect(page.getByTestId('workshop-console')).toContainText('ESP32 DevKit V1 (30-pin) added as a mechanical part');
  await expect(page.getByTestId('board-program')).toContainText('Open the 3D Hardware Lab');

  await page.getByText('Computers', { exact: true }).click();
  await page.getByRole('button', { name: 'Add Raspberry Pi 4 Model B' }).click();
  await expect(page.getByTestId('body-properties')).toContainText('85.0 × 56.0 × 17.0 mm');
  await page.getByTestId('body-pos-x').fill('300');
  await page.getByRole('button', { name: 'Design Raspberry Pi 4 mounting plate' }).click();
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 90_000 });
  await page.getByTestId('place-part').click();
  await page.getByTestId('body-pos-x').fill('0');
  await page.getByTestId('body-pos-y').fill('200');
  // Put the Pi on the standoffs: plate x0 = 95/2 − 29 = 18.5, y0 = 66/2 − 24.5 = 8.5; Pi holes start at 3.5; top of standoffs 8 mm.
  await page.getByTestId('workshop-library').getByRole('button', { name: /^Raspberry Pi 4 Model B( ⚠)?$/ }).click();
  await page.getByTestId('body-pos-x').fill('15');
  await page.getByTestId('body-pos-y').fill('205');
  await page.getByTestId('body-pos-z').fill('8');
  await page.getByTestId('fit-against').selectOption({ label: 'Pi 4 mounting plate' });
  await expect(page.getByTestId('fit-report')).toContainText('The mounting holes line up');
  if (shots) await page.screenshot({ path: path.join(shots, 'boards-pi4-plate.png') });
  expect(errors).toEqual([]);
});
