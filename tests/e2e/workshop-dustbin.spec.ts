import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { powerOnAndHome, sendToPrinter, slice, status } from './printer-helpers';

// The complete smart-dustbin demonstration, in one project: design the body, lid and servo bracket;
// print them on the virtual printer; assemble them (lid pinned to the body's hinge, servo screwed to
// its bracket); install and wire the Uno, HC-SR04 and SG90; write the sketch; test it in the Testing
// Lab by moving an object towards the sensor; break the wiring, then the code, diagnose and fix each;
// reload and run again. The lid moves only because the learner's code drives the servo.

test.setTimeout(1_200_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `dustbin-${name}.png`) }); };

const SKETCH = `#include <Servo.h>

Servo lid;
const int TRIG = 7;
const int ECHO = 6;

long readCm() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 30000);
  return us / 58;
}

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  lid.attach(9);
  lid.write(0);
}

void loop() {
  long cm = readCm();
  Serial.print("Distance: ");
  Serial.print(cm);
  Serial.println(" cm");
  if (cm > 0 && cm < 20) {
    lid.write(90);
  } else {
    lid.write(0);
  }
  delay(150);
}
`;

async function design(page: Page, template: string, params: Record<string, string> = {}) {
  await page.getByRole('button', { name: `Design ${template}` }).click();
  for (const [k, v] of Object.entries(params)) await page.getByTestId(`param-${k}`).fill(v);
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 90_000 });
  await page.getByTestId('save-part').click();
}
async function printPart(page: Page, label: string, last: boolean) {
  await slice(page, label);
  await sendToPrinter(page);
  await page.getByTestId('playback').selectOption('10000');
  await page.getByTestId('start-print').click();
  await expect(status(page)).toHaveAttribute('data-state', 'done', { timeout: 600_000 });
  await expect(page.getByTestId('print-complete')).toContainText('Your Virtual Print Is Complete!');
  await page.getByTestId(last ? 'assemble-project' : 'print-another').click();
}
const tree = (page: Page, name: string) => page.getByTestId('workshop-library').getByRole('button', { name, exact: true });
async function place(page: Page, pos: [number, number, number], rot?: [number, number, number]) {
  if (rot) for (const [i, a] of ['x', 'y', 'z'].entries()) await page.getByTestId(`body-rot-${a}`).fill(String(rot[i]));
  for (const [i, a] of ['x', 'y', 'z'].entries()) await page.getByTestId(`body-pos-${a}`).fill(String(pos[i]));
}
async function wire(page: Page, from: string, to: string, colour: string, toIndex?: number) {
  await page.getByTestId('wire-from').selectOption({ label: from });
  if (toIndex !== undefined) await page.getByTestId('wire-to').selectOption({ index: toIndex });
  else await page.getByTestId('wire-to').selectOption({ label: to });
  await page.getByTestId('wire-colour').selectOption({ label: colour });
  await page.getByTestId('wire-connect').click();
}
const jointValue = async (page: Page) => Number(await page.getByTestId('joint-reading').getAttribute('data-value'));
async function runLab(page: Page) {
  await page.getByRole('tab', { name: 'Test' }).click();
  await page.getByTestId('run-virtual').click();
  await expect(page.getByTestId('lab-message')).toContainText('Running on the virtual Uno', { timeout: 300_000 });
}

test('smart dustbin: design, print, assemble, wire, program, test, break and fix, reopen', async ({ page }) => {
  // TOOLCHAIN_DIR: serve the 53 MB compiler package locally instead of over a slow connection (as the other compile tests do).
  const local = process.env.TOOLCHAIN_DIR;
  if (local) for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await page.context().route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, (route) => {
    const file = route.request().url().split('avr-gcc-wasm@0.2.0/')[1].split('?')[0];
    const type = file.endsWith('.wasm') ? 'application/wasm' : /[.]m?js$/.test(file) ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    try { return route.fulfill({ status: 200, body: readFileSync(path.join(local, file)), headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { return route.fulfill({ status: 404, body: '' }); }
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Automatic Smart Dustbin');
  await page.getByTestId('create-project').click();

  // 1–4. Design the body, the lid (with its hinge) and the servo bracket.
  await design(page, 'Dustbin body', { h: '80' });   // an 80 mm tall bin (the lid and hinge follow w and d)
  await design(page, 'Dustbin lid');
  await design(page, 'SG90 servo bracket');
  await expect(page.getByTestId('workshop-library')).toContainText('My Engineering Parts (3)');

  // 5–6. Print them on the virtual printer.
  await page.getByRole('tab', { name: '3D print' }).click();
  await powerOnAndHome(page);
  await printPart(page, 'Dustbin lid (rev 1)', false);
  await printPart(page, 'SG90 servo bracket (rev 1)', false);
  await printPart(page, 'Dustbin body (rev 1)', true);
  await expect(page.getByRole('tab', { name: 'Assemble' })).toHaveAttribute('aria-selected', 'true');

  // 7–10. Assemble: body at the origin; lid pinned to its hinge; bracket and servo behind it.
  await page.getByRole('button', { name: 'Add Dustbin lid to the assembly' }).click();
  await page.getByTestId('snap-mine').selectOption({ label: 'Hinge axis' });
  await page.getByTestId('snap-target').selectOption({ label: 'Lid hinge axis' });
  await page.getByTestId('snap').click();
  await expect(page.getByTestId('body-pos-z')).toHaveValue('80');
  await page.getByTestId('fasten-hinge').first().click();
  await page.getByTestId('joint-min').fill('-90');
  await page.getByTestId('joint-max').fill('0');
  await page.getByTestId('check-motion').click();
  await expect(page.getByTestId('motion-report')).toContainText('✓ Moves freely through its whole range (-90° to 0°)', { timeout: 120_000 });
  await page.getByRole('button', { name: 'Add SG90 servo bracket to the assembly' }).click();
  await place(page, [140, 120, 0]);
  // 11. Mount the SG90: turn it so its tab holes face the bracket, snap one, screw it.
  await page.getByText('Motors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add SG90 micro servo' }).click();
  await place(page, [0, 0, 0], [-90, 0, 0]);
  await page.getByTestId('snap-mine').selectOption({ label: 'Left tab hole' });
  await page.getByTestId('snap-target').selectOption({ label: 'Servo tab screw (left)' });
  await page.getByTestId('snap').click();
  await expect(page.getByTestId('snap-note')).toContainText('Their axes are parallel');
  await page.getByTestId('fasten-screw').first().click();
  await expect(page.getByTestId('workshop-console')).toContainText('SG90 micro servo screwed to SG90 servo bracket');
  // 12–14. The Uno beside the bin, the HC-SR04 on the front facing forward.
  await page.getByRole('button', { name: 'Add Arduino Uno R3' }).click();
  await place(page, [-120, 0, 0]);
  await page.getByText('Sensors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add HC-SR04 ultrasonic sensor' }).click();
  await place(page, [37.5, -1, 60], [90, 0, 0]);
  // The lid hinge is driven by the servo: servo 0° = shut, the lid opens as the servo angle grows.
  await tree(page, 'Dustbin lid').click();
  await page.getByTestId('joint-drive').selectOption({ label: 'SG90 micro servo' });
  await page.getByTestId('joint-servo-zero').fill('0');
  await page.getByTestId('joint-servo-sign').selectOption('-1');
  await page.waitForTimeout(500);
  await shot(page, '1-assembled');

  // 15. Wire it.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await wire(page, 'Arduino Uno R3 · 5V', 'HC-SR04 ultrasonic sensor · VCC', 'Red');
  await wire(page, 'Arduino Uno R3 · GND', 'HC-SR04 ultrasonic sensor · GND', 'Black');
  await wire(page, 'Arduino Uno R3 · D7', 'HC-SR04 ultrasonic sensor · TRIG', 'Yellow');
  await wire(page, 'Arduino Uno R3 · D6', 'HC-SR04 ultrasonic sensor · ECHO', 'Green');
  await wire(page, 'Arduino Uno R3 · 5V', 'SG90 micro servo · V+ (red)', 'Red');
  await wire(page, 'Arduino Uno R3 · D9', 'SG90 micro servo · SIG (orange)', 'Orange');
  await page.getByTestId('wire-from').selectOption({ label: 'SG90 micro servo · GND (brown)' });
  const gnd2 = await page.getByTestId('wire-to').locator('option', { hasText: 'Arduino Uno R3 · GND' }).nth(1).evaluate((o) => (o as HTMLOptionElement).index);
  await wire(page, 'SG90 micro servo · GND (brown)', '', 'Black', gnd2);
  await expect(page.getByTestId('wire-list').locator('li')).toHaveCount(7);
  await expect(page.getByTestId('electrical-check')).toContainText('✓ No wiring problems found.');
  await shot(page, '2-wired');

  // 16. Write the sketch.
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByTestId('code-panel').locator('textarea').fill(SKETCH);

  // 17–25. Test it: an object at 30 cm — lid shut; at 10 cm — the code opens it; away — it closes.
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('pretest')).toContainText('Dustbin lid hinge is driven by SG90 micro servo');
  await page.getByTestId('add-test-object').click();
  await page.getByTestId('object-distance').fill('300');
  await runLab(page);
  await expect(page.getByTestId('serial')).toContainText(/Distance: (29|30|31) cm/, { timeout: 60_000 });
  await expect.poll(() => jointValue(page)).toBeGreaterThan(-1);
  await page.getByTestId('object-distance').fill('100');
  await expect(page.getByTestId('serial')).toContainText(/Distance: (9|10|11) cm/, { timeout: 30_000 });
  await expect(page.getByTestId('servo-reading')).toHaveAttribute('data-angle', '90', { timeout: 30_000 });
  await expect.poll(() => jointValue(page), { timeout: 30_000 }).toBeLessThan(-85);
  await expect(page.getByTestId('monitors')).toHaveAttribute('data-heard', /servo-/);
  await page.waitForTimeout(400);
  await shot(page, '3-lid-open');
  // Pause: everything holds.
  await page.getByTestId('run-pause').click();
  await expect(page.getByTestId('lab-message')).toContainText('Paused');
  await page.getByTestId('object-distance').fill('600');
  await page.waitForTimeout(1500);
  expect(await jointValue(page)).toBeLessThan(-85);
  await page.getByTestId('run-resume').click();
  await expect(page.getByTestId('serial')).toContainText(/Distance: (59|60|61) cm/, { timeout: 30_000 });
  await expect.poll(() => jointValue(page), { timeout: 30_000 }).toBeGreaterThan(-1);
  await shot(page, '4-lid-shut');
  await page.getByTestId('run-stop').click();

  // 26–29. A wiring fault: the servo's signal wire comes off. The code still runs, the lid does not move.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await page.getByRole('button', { name: 'Remove wire Arduino Uno R3 D9 to SG90 micro servo SIG (orange)' }).click();
  await runLab(page);
  await page.getByTestId('object-distance').fill('100');
  await expect(page.getByTestId('serial')).toContainText(/Distance: (9|10|11) cm/, { timeout: 60_000 });
  await page.waitForTimeout(2000);
  expect(await jointValue(page)).toBeGreaterThan(-1);
  await expect(page.getByTestId('servo-reading')).toContainText('powered, no control signal yet');
  await shot(page, '5-fault-no-signal');
  await page.getByTestId('run-stop').click();
  // Diagnose and fix: rewire D9 to the servo's signal; the lid works again.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await wire(page, 'Arduino Uno R3 · D9', 'SG90 micro servo · SIG (orange)', 'Orange');
  await runLab(page);
  await expect.poll(() => jointValue(page), { timeout: 60_000 }).toBeLessThan(-85);
  await page.getByTestId('run-stop').click();

  // A code fault: the servo attached to the wrong pin. It compiles and runs, but nothing reaches D9.
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByTestId('code-panel').locator('textarea').fill(SKETCH.replace('lid.attach(9);', 'lid.attach(10);'));
  await runLab(page);
  await page.getByTestId('object-distance').fill('600');
  await page.getByTestId('object-distance').fill('100');
  await expect(page.getByTestId('serial')).toContainText(/Distance: (9|10|11) cm/, { timeout: 60_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('servo-reading')).toContainText('powered, no control signal yet');
  expect(await jointValue(page)).toBeGreaterThan(-1);
  await page.getByTestId('run-stop').click();
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByTestId('code-panel').locator('textarea').fill(SKETCH);

  // 30–31. Save is automatic; reopen the page and run again: everything is still there and works.
  await page.reload();
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (8)');   // body, lid, bracket, servo, screw, Uno, sensor, test object
  await runLab(page);
  await expect.poll(() => jointValue(page), { timeout: 60_000 }).toBeLessThan(-85);
  await page.getByTestId('run-stop').click();
  expect(errors).toEqual([]);
});
