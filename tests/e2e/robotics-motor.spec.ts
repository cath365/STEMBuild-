import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// Phase 5 step 1: a wheel on a TT motor, driven by the learner's own sketch through an L298N from a
// 4 × AA battery. The sketch is compiled and runs on the emulated Uno; the wheel must reach the speed
// worked out by hand (170 rpm for one motor), stop, reverse, and stop again when the ground wire goes.

test.setTimeout(1_800_000);   // a busy computer runs the virtual Uno many times slower than real time
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `motor-${name}.png`) }); };

const SKETCH = `void setup() { pinMode(4, OUTPUT); pinMode(5, OUTPUT); Serial.begin(9600); }
void loop() {
  digitalWrite(4, HIGH); digitalWrite(5, LOW);  Serial.println("forward"); delay(4000);
  digitalWrite(4, LOW);  digitalWrite(5, LOW);  Serial.println("stop");    delay(3000);
  digitalWrite(4, LOW);  digitalWrite(5, HIGH); Serial.println("reverse"); delay(4000);
  digitalWrite(4, LOW);  digitalWrite(5, LOW);  Serial.println("stop");    delay(3000);
}
`;
async function setPos(page: Page, pos: [number, number, number]) {
  for (const [i, a] of ['x', 'y', 'z'].entries()) await page.getByTestId(`body-pos-${a}`).fill(String(pos[i]));
}
async function wire(page: Page, from: string, to: string) {
  await page.getByTestId('wire-from').selectOption({ label: from });
  const option = page.getByTestId('wire-to').locator('option', { hasText: to }).first();
  await page.getByTestId('wire-to').selectOption({ index: await option.evaluate((o) => (o as HTMLOptionElement).index) });
  await page.getByTestId('wire-connect').click();
}
const rpm = async (page: Page) => Number(await page.getByTestId('motor-reading').getAttribute('data-rpm'));

test('a wheel turns at the speed the motor, driver and battery really allow, as the sketch commands', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Motor test');
  await page.getByTestId('create-project').click();

  await page.getByRole('button', { name: 'Add Arduino Uno R3' }).click();
  await setPos(page, [-120, 0, 0]);
  await page.getByText('Drivers', { exact: true }).click();
  await page.getByRole('button', { name: 'Add L298N motor driver module' }).click();
  await setPos(page, [-120, 90, 0]);
  await page.getByText('Power', { exact: true }).click();
  await page.getByRole('button', { name: 'Add 4 × AA battery holder (6 V)' }).click();
  await setPos(page, [-200, 90, 0]);
  await page.getByText('Motors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add TT geared DC motor (yellow)' }).click();
  await setPos(page, [0, 0, 40]);
  await page.getByText('Mechanical', { exact: true }).click();
  await page.getByRole('button', { name: 'Add Robot kit: 65 mm wheel' }).click();
  // The wheel goes on the motor's shaft and turns there, driven by the motor.
  await page.getByTestId('snap-mine').selectOption({ label: 'Wheel centre' });
  await page.getByTestId('snap-target').selectOption((await page.getByTestId('snap-target').locator('optgroup[label^="TT geared"] option', { hasText: 'Shaft' }).getAttribute('value'))!);
  await page.getByTestId('snap').click();
  await page.getByTestId('fasten-hinge').first().click();
  await page.getByTestId('joint-drive').selectOption({ label: 'TT geared DC motor (yellow)' });
  await expect(page.getByTestId('joint-min')).toHaveValue('-180');
  await expect(page.getByTestId('joint-panel')).toContainText('round and round');
  await shot(page, '1-joint');

  await page.getByRole('tab', { name: 'Wire' }).click();
  const DRV = 'L298N motor driver module', UNO = 'Arduino Uno R3', BAT = '4 × AA battery holder (6 V)', MOT = 'TT geared DC motor (yellow)';
  await wire(page, `${BAT} · + (red)`, `${DRV} · 12V`);
  await wire(page, `${BAT} · − (black)`, `${DRV} · GND`);
  await wire(page, `${DRV} · GND`, `${UNO} · GND`);
  await wire(page, `${UNO} · D4`, `${DRV} · IN1`);
  await wire(page, `${UNO} · D5`, `${DRV} · IN2`);
  await wire(page, `${DRV} · OUT1`, `${MOT} · +`);
  await wire(page, `${DRV} · OUT2`, `${MOT} · −`);
  await expect(page.getByTestId('electrical-check')).toContainText('✓ No wiring problems found.');
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByTestId('code-panel').locator('textarea').fill(SKETCH);
  await page.getByTestId('test-my-project').click();
  await expect(page.getByTestId('pretest')).toContainText('driven by TT geared DC motor (yellow)');
  await expect(page.getByTestId('pretest')).toContainText('Every electronic part has a simulation model.');

  await page.getByTestId('run-virtual').click();
  // By hand (tests/unit/robotics-drivetrain.test.ts): 170 rpm at 0.16 A, the battery at 5.87 V.
  await expect.poll(() => rpm(page), { timeout: 400_000, intervals: [100] }).toBeGreaterThanOrEqual(169);
  expect(await rpm(page)).toBeLessThanOrEqual(171);
  await shot(page, '2-forward');
  await expect.poll(() => rpm(page), { timeout: 400_000, intervals: [100] }).toBe(0);
  await expect.poll(() => rpm(page), { timeout: 400_000, intervals: [100] }).toBeLessThanOrEqual(-169);
  await expect(page.getByTestId('battery-reading')).toContainText('V, giving');
  await page.getByTestId('run-stop').click();

  // Take away the ground wire the driver and the Uno share: the motor never turns, and the lab says why.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await page.getByRole('button', { name: new RegExp(`Remove wire ${DRV} GND to ${UNO} GND`) }).click();
  await page.getByRole('tab', { name: 'Test' }).click();
  await page.getByTestId('run-virtual').click();
  await expect(page.getByTestId('serial')).toContainText('stop', { timeout: 400_000 });
  await expect(page.getByTestId('monitors')).toContainText('do not share a ground');
  expect(await rpm(page)).toBe(0);
  await shot(page, '3-no-ground');
  expect(errors).toEqual([]);
});
