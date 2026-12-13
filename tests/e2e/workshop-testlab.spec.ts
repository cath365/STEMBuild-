import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// The 3D Testing Lab with saved test scenarios and reports (spec "Testing, Simulation & Diagnostics
// Lab" §10): build the dustbin, open Test My Project, add the ready-made lid test, run it (PASS),
// break the servo's signal wire (the test FAILS and says which step), fix it (PASS again), reopen:
// the scenario and its reports are still there, and the report of the broken wiring is out of date.

test.setTimeout(3_600_000);   // a busy computer runs the virtual Uno many times slower than real time
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `testlab-${name}.png`) }); };

const SKETCH = `#include <Servo.h>
Servo lid;
const int TRIG = 7, ECHO = 6;
long readCm() {
  digitalWrite(TRIG, LOW); delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10); digitalWrite(TRIG, LOW);
  return pulseIn(ECHO, HIGH, 30000) / 58;
}
void setup() { Serial.begin(9600); pinMode(TRIG, OUTPUT); pinMode(ECHO, INPUT); lid.attach(9); lid.write(0); }
void loop() {
  long cm = readCm();
  Serial.print("Distance: "); Serial.print(cm); Serial.println(" cm");
  lid.write(cm > 0 && cm < 20 ? 90 : 0);
  delay(150);
}
`;

async function setPos(page: Page, pos: [number, number, number], rot?: [number, number, number]) {
  if (rot) for (const [i, a] of ['x', 'y', 'z'].entries()) await page.getByTestId(`body-rot-${a}`).fill(String(rot[i]));
  for (const [i, a] of ['x', 'y', 'z'].entries()) await page.getByTestId(`body-pos-${a}`).fill(String(pos[i]));
}
async function wire(page: Page, from: string, to: string, toIndex?: number) {
  await page.getByTestId('wire-from').selectOption({ label: from });
  if (toIndex !== undefined) await page.getByTestId('wire-to').selectOption({ index: toIndex });
  else await page.getByTestId('wire-to').selectOption({ label: to });
  await page.getByTestId('wire-connect').click();
}
const report = (page: Page) => page.getByTestId('report-head').first();

test('Testing Lab: Test My Project, a saved scenario, PASS → wiring fault FAIL → fixed PASS, reports kept with versions', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const local = process.env.TOOLCHAIN_DIR;
  if (local) for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await page.context().route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, (route) => {
    const file = route.request().url().split('avr-gcc-wasm@0.2.0/')[1].split('?')[0];
    const type = file.endsWith('.wasm') ? 'application/wasm' : /[.]m?js$/.test(file) ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    try { return route.fulfill({ status: 200, body: readFileSync(path.join(local, file)), headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { return route.fulfill({ status: 404, body: '' }); }
  });
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Smart dustbin test lab');
  await page.getByTestId('create-project').click();

  // Body and lid (an 80 mm bin), lid pinned on the hinge and driven by the servo.
  await page.getByRole('button', { name: 'Design Dustbin body' }).click();
  await page.getByTestId('param-h').fill('80');
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 90_000 });
  await page.getByTestId('place-part').click();
  await setPos(page, [0, 0, 0]);
  await page.getByRole('button', { name: 'Design Dustbin lid' }).click();
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 90_000 });
  await page.getByTestId('place-part').click();
  await page.getByTestId('snap-mine').selectOption({ label: 'Hinge axis' });
  await page.getByTestId('snap-target').selectOption({ label: 'Lid hinge axis' });
  await page.getByTestId('snap').click();
  await page.getByTestId('fasten-hinge').first().click();
  await page.getByTestId('joint-min').fill('-90');
  await page.getByTestId('joint-max').fill('0');
  await page.getByRole('button', { name: 'Add Arduino Uno R3' }).click();
  await setPos(page, [-120, 0, 0]);
  await page.getByText('Sensors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add HC-SR04 ultrasonic sensor' }).click();
  await setPos(page, [37.5, -1, 60], [90, 0, 0]);
  await page.getByText('Motors', { exact: true }).click();
  await page.getByRole('button', { name: 'Add SG90 micro servo' }).click();
  await setPos(page, [150, 110, 0]);
  await page.getByTestId('workshop-library').getByRole('button', { name: /^Dustbin lid( ⚠)?$/ }).click();
  await page.getByTestId('joint-drive').selectOption({ label: 'SG90 micro servo' });
  await page.getByTestId('joint-servo-sign').selectOption('-1');

  // Wire and program it.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await wire(page, 'Arduino Uno R3 · 5V', 'HC-SR04 ultrasonic sensor · VCC');
  await wire(page, 'Arduino Uno R3 · GND', 'HC-SR04 ultrasonic sensor · GND');
  await wire(page, 'Arduino Uno R3 · D7', 'HC-SR04 ultrasonic sensor · TRIG');
  await wire(page, 'Arduino Uno R3 · D6', 'HC-SR04 ultrasonic sensor · ECHO');
  await wire(page, 'Arduino Uno R3 · 5V', 'SG90 micro servo · V+ (red)');
  await wire(page, 'Arduino Uno R3 · D9', 'SG90 micro servo · SIG (orange)');
  await page.getByTestId('wire-from').selectOption({ label: 'SG90 micro servo · GND (brown)' });
  const gnd2 = await page.getByTestId('wire-to').locator('option', { hasText: 'Arduino Uno R3 · GND' }).nth(1).evaluate((o) => (o as HTMLOptionElement).index);
  await wire(page, 'SG90 micro servo · GND (brown)', '', gnd2);
  await expect(page.getByTestId('electrical-check')).toContainText('✓ No wiring problems found.');
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByTestId('code-panel').locator('textarea').fill(SKETCH);

  // Test My Project → the lab, with its preflight checks.
  await page.getByTestId('test-my-project').click();
  await expect(page.getByTestId('test-lab')).toBeVisible();
  await expect(page.getByTestId('pretest')).toContainText('Dustbin lid hinge is driven by SG90 micro servo');
  await page.getByTestId('add-test-object').click();
  await page.getByTestId('add-dustbin-test').click();
  await expect(page.getByTestId('scenarios')).toContainText('Lid opens for a hand and closes again (twice)');

  // Run it: the student's code opens and closes the lid — PASS.
  await page.getByTestId('scenarios').getByRole('button', { name: '▶ Run test' }).click();
  await expect(report(page)).toContainText('PASS', { timeout: 900_000 });
  await expect(page.getByTestId('report-body')).toContainText('✓');
  await shot(page, '1-pass');
  await page.getByTestId('run-stop').click();

  // Break the servo's signal wire: the same test FAILS at the step where the lid should open.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await page.getByRole('button', { name: 'Remove wire Arduino Uno R3 D9 to SG90 micro servo SIG (orange)' }).click();
  await page.getByRole('tab', { name: 'Test' }).click();
  await page.getByTestId('scenarios').getByRole('button', { name: '▶ Run test' }).click();
  await expect(report(page)).toContainText('FAIL', { timeout: 900_000 });
  await expect(page.getByTestId('report-body')).toContainText('✗');
  await expect(page.getByTestId('servo-reading')).toContainText('powered, no control signal yet');
  await shot(page, '2-fail-diagnosed');
  await page.getByTestId('run-stop').click();

  // Fix it and rerun: PASS. The FAIL report was for the broken wiring, so it is now out of date.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await wire(page, 'Arduino Uno R3 · D9', 'SG90 micro servo · SIG (orange)');
  await page.getByRole('tab', { name: 'Test' }).click();
  await page.getByTestId('scenarios').getByRole('button', { name: '▶ Run test' }).click();
  await expect(report(page)).toContainText('PASS', { timeout: 900_000 });
  await page.getByTestId('run-stop').click();
  await expect(page.getByTestId('report-head')).toHaveCount(3);
  await expect(page.getByTestId('report-head').nth(1)).toContainText('out of date');

  // Save and reopen: the scenario and its reports come back.
  await page.reload();
  await page.getByRole('tab', { name: 'Test' }).click();
  await expect(page.getByTestId('scenarios')).toContainText('Lid opens for a hand and closes again (twice)');
  await expect(page.getByTestId('report-head')).toHaveCount(3);
  await expect(page.getByTestId('report-head').nth(1)).toContainText('out of date');
  await shot(page, '3-reopened');
  expect(errors).toEqual([]);
});
