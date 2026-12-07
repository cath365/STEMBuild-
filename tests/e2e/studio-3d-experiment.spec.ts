import { test, expect, type Page } from '@playwright/test';
import { columnX, rowY } from '../../src/lib/studio/breadboard';

// The reference experiment end to end in the 3D bench: wire real pins, run the real AVR
// simulation, change the code, break and fix the circuit, save. Needs internet for the first
// compile (the AVR compiler is downloaded once). Run with TEST_WEBGL=true.
test.describe.configure({ timeout: 900_000 });
const shots = process.env.HW_SHOTS_DIR;

const BB = { x: 520, y: 40 };
const hole = (col: number, row: string) => ({ x: BB.x + columnX(col), y: BB.y + rowY(row) });
const fixture = {
  version: 1, name: 'LED on D8',
  parts: [
    { id: 'bb', type: 'breadboard', x: BB.x, y: BB.y, props: {} },
    { id: 'r1', type: 'resistor', x: hole(10, 'c').x, y: hole(10, 'c').y - 12, props: { ohms: 220 } },
    { id: 'l1', type: 'led', x: hole(16, 'e').x - 14, y: hole(16, 'e').y - 78, props: { colour: 'red' } },
  ],
  wires: [],
  code: 'void setup() {\n}\n\nvoid loop() {\n}\n',
};
type Doc = { wires: { id: string; a: string; b: string }[]; code: string };
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-maker-studio-v1') ?? 'null') as Doc);
const progress = (page: Page) => page.locator('.exp-panel').getByText(/of 12/).first();

async function clickPin3d(page: Page, endpoint: string) {
  const p = await page.evaluate((e) => (document.querySelector('.bench-stage') as HTMLElement & { bench: { screenPoint: (x: string) => { x: number; y: number } | null } }).bench.screenPoint(e), endpoint);
  expect(p, `${endpoint} is on screen`).not.toBeNull();
  await page.mouse.click(p!.x, p!.y);
}

test('a learner builds, runs, speeds up, breaks, fixes and saves the D8 LED experiment in 3D', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  page.on('dialog', (d) => void d.accept());
  await page.goto('/studio');
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // Start from a bench with the breadboard, resistor and LED plugged in (no wires, no code).
  await page.getByText('File ▾').click();
  await page.locator('.studio-import input[type=file]').setInputFiles({ name: 'led-d8.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) });
  await page.getByText('File ▾').click();

  await page.getByRole('tab', { name: 'Experiment' }).click();
  await expect(progress(page)).toContainText('3 of 12');

  // Switch to the 3D bench and wire the two jumpers by clicking real pins and holes.
  await page.locator('.ms-viewswitch').getByRole('button', { name: '3D' }).click();
  await expect(page.locator('.bench-canvas')).toBeVisible({ timeout: 120_000 });
  await page.waitForFunction(() => Boolean((document.querySelector('.bench-stage') as HTMLElement & { bench?: unknown })?.bench));
  await page.waitForTimeout(800);
  await clickPin3d(page, 'uno:D8');
  await clickPin3d(page, 'bb:a10');
  await expect.poll(async () => (await stored(page)).wires.map((w) => [w.a, w.b])).toEqual([['uno:D8', 'bb:a10']]);
  await clickPin3d(page, 'uno:GND_T');
  await clickPin3d(page, 'bb:a17');
  await expect.poll(async () => (await stored(page)).wires.length).toBe(2);
  await expect(progress(page)).toContainText('6 of 12');
  await expect(page.locator('.exp-measure')).toContainText('13.6 mA');

  // Code, then the real compile and simulation: the LED must be seen blinking.
  await page.getByRole('button', { name: 'Insert the D8 blink sketch' }).click();
  await expect(progress(page)).toContainText('7 of 12');
  await page.getByRole('button', { name: '▶ Run' }).click();
  await expect(progress(page)).toContainText('8 of 12', { timeout: 600_000 });
  if (shots) await page.screenshot({ path: `${shots}/studio-3d-running.png` });

  // Faster: edit the delays and run again; the period is measured from the simulation.
  await page.getByRole('button', { name: '■ Stop' }).click();
  await page.getByRole('tab', { name: 'Code' }).click();
  const code = page.getByLabel('Arduino sketch');
  await code.fill((await code.inputValue()).replaceAll('delay(1000)', 'delay(250)'));
  await page.getByRole('button', { name: '▶ Run' }).click();
  await page.getByRole('tab', { name: 'Experiment' }).click();
  await expect(progress(page)).toContainText('9 of 12', { timeout: 300_000 });

  // Break it: stop, click the GND jumper in 3D and press Delete.
  await page.getByRole('button', { name: '■ Stop' }).click();
  const gndWire = (await stored(page)).wires.find((w) => w.a === 'uno:GND_T' || w.b === 'uno:GND_T')!;
  const mid = await page.evaluate((id) => (document.querySelector('.bench-stage') as HTMLElement & { bench: { wirePoint: (x: string) => { x: number; y: number } | null } }).bench.wirePoint(id), gndWire.id);
  expect(mid).not.toBeNull();
  await page.mouse.click(mid!.x, mid!.y);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await stored(page)).wires.length).toBe(1);
  await page.getByRole('tab', { name: 'Experiment' }).click();   // selecting the wire opened the Inspector
  await expect(progress(page)).toContainText('10 of 12');
  await expect(page.locator('.exp-faults')).toContainText(/GND|open/i);

  // Fix it in 3D and run until it blinks again.
  await clickPin3d(page, 'uno:GND_B1');
  await clickPin3d(page, 'bb:a17');
  await expect.poll(async () => (await stored(page)).wires.length).toBe(2);
  await page.getByRole('button', { name: '▶ Run' }).click();
  await expect(progress(page)).toContainText('11 of 12', { timeout: 300_000 });
  await page.getByRole('button', { name: '■ Stop' }).click();

  // Save: export the project file.
  await page.getByText('File ▾').click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .json' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.json$/);
  await page.getByText('File ▾').click();
  await expect(progress(page)).toContainText('12 of 12');
  if (shots) await page.screenshot({ path: `${shots}/studio-3d-complete.png` });

  // Reopen: reload and the circuit is still there.
  await page.reload();
  await expect.poll(async () => (await stored(page)).wires.length).toBe(2);
});

test('the printable build guide has the parts, wiring table and safety notes', async ({ page }) => {
  await page.goto('/experiments/led-d8');
  await expect(page.getByRole('heading', { name: /Blink an LED on D8/ })).toBeVisible();
  await expect(page.getByRole('table').first()).toContainText('220 Ω resistor');
  await expect(page.locator('main')).toContainText('Arduino D8');
  await expect(page.locator('.guide-safety')).toContainText('Never connect an LED without its resistor');
});
