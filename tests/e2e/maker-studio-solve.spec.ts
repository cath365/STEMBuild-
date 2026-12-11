import { test, expect, type Page } from '@playwright/test';

// 5V → 220 Ω → red LED → GND, and a servo that is not in the circuit solve.
const DOC = {
  version: 1, code: 'void setup() {}\nvoid loop() {}\n',
  parts: [
    { id: 'r1', type: 'resistor', x: 520, y: 140, props: { ohms: 220 } },
    { id: 'l1', type: 'led', x: 660, y: 140, props: { colour: 'red' } },
    { id: 's1', type: 'servo', x: 560, y: 330, props: {} },
  ],
  wires: [
    { id: 'w1', a: 'uno:5V', b: 'r1:a', colour: 'red' },
    { id: 'w2', a: 'r1:b', b: 'l1:anode', colour: 'yellow' },
    { id: 'w3', a: 'l1:cathode', b: 'uno:GND_T', colour: 'black' },
  ],
};

async function select(page: Page, id: string) {
  const box = (await page.locator(`[data-part="${id}"]`).first().boundingBox())!;
  // Click a point of the part that nothing else covers.
  const p = await page.evaluate(([sel, b]) => {
    const el = document.querySelector(sel as string)!;
    const bx = b as { x: number; y: number; width: number; height: number };
    for (let fy = 0.2; fy < 0.9; fy += 0.07) for (let fx = 0.2; fx < 0.85; fx += 0.1) {
      const x = bx.x + bx.width * fx, y = bx.y + bx.height * fy;
      const hit = document.elementFromPoint(x, y);
      if (hit && (el === hit || el.contains(hit))) return { x, y };
    }
    return null;
  }, [`[data-part="${id}"]`, box] as const);
  await page.mouse.click(p?.x ?? box.x + box.width / 2, p?.y ?? box.y + box.height / 2);
}

test('Inspector shows the solved voltage, current and power of a part', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/studio');
  await page.evaluate((doc) => { localStorage.clear(); localStorage.setItem('stembuild-maker-studio-v1', JSON.stringify(doc)); }, DOC);
  await page.reload();
  await expect(page.locator('[data-part="r1"]')).toBeVisible();

  // I = (5 − 2.0) / (0.05 + 220 + 15) = 12.76 mA; across the resistor 2.81 V; 35.8 mW.
  await select(page, 'r1');
  const solve = page.getByTestId('ms-solve');
  await expect(solve).toBeVisible();
  await expect(solve.getByTestId('ms-solve-i')).toHaveText('12.8 mA');
  await expect(solve.getByTestId('ms-solve-v')).toHaveText('2.81 V');
  await expect(solve.getByTestId('ms-solve-p')).toHaveText('35.8 mW');
  await expect(solve).toContainText('Board not running');

  // The LED: the same current, about 2.19 V across it (2.0 V + 12.76 mA × 15 Ω).
  await select(page, 'l1');
  await expect(page.getByTestId('ms-solve-i')).toHaveText('12.8 mA');
  await expect(page.getByTestId('ms-solve-v')).toHaveText('2.19 V');

  // Change the resistor to 1 kΩ: the numbers follow. I = 3 / 1015.05 = 2.96 mA.
  await select(page, 'r1');
  await page.getByLabel('Resistance').selectOption('1000');
  await expect(page.getByTestId('ms-solve-i')).toHaveText('2.96 mA');

  // The servo is shown by its behaviour, so no numbers are claimed for it.
  await select(page, 's1');
  await expect(page.getByTestId('ms-solve')).toHaveCount(0);
  await expect(page.getByTestId('ms-solve-unsolved')).toContainText('no measured voltage or current');
});

test('multimeter: probes on pins read volts, and the current of the part between them', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/studio');
  await page.evaluate((doc) => { localStorage.clear(); localStorage.setItem('stembuild-maker-studio-v1', JSON.stringify(doc)); }, DOC);
  await page.reload();
  await expect(page.locator('[data-part="r1"]')).toBeVisible();
  const probe = (endpoint: string) => page.locator(`[data-endpoint="${endpoint}"]`).press('Enter');

  await page.getByRole('button', { name: 'Multimeter', exact: true }).click();
  const m = page.getByTestId('ms-meter');
  await expect(m.getByTestId('ms-meter-volts')).toHaveText('— V');
  await expect(m.getByTestId('ms-meter-note')).toContainText('Place both probes');
  await expect(page.locator('[data-endpoint="r1:a"]')).toHaveAttribute('aria-label', /place red probe/);

  // Red on the resistor's 5V end, black on GND (where it starts): the 5V rail, 5.00 V. No wire is started.
  await probe('r1:a');
  await expect(m.getByTestId('ms-meter-volts')).toHaveText('5.00 V');
  await expect(page.getByTestId('ms-probe-red')).toBeVisible();
  await expect(page.getByTestId('ms-probe-black')).toBeVisible();
  await expect(m.getByTestId('ms-meter-part')).toHaveCount(0);

  // Black onto the resistor's other end: 2.81 V across it, and its 12.8 mA from the red side to the black.
  await m.getByLabel('Black probe (−)').check();
  await probe('r1:b');
  await expect(m.getByTestId('ms-meter-volts')).toHaveText('2.81 V');
  await expect(m.getByTestId('ms-meter-amps')).toHaveText('12.8 mA');
  await expect(m.getByTestId('ms-meter-part')).toContainText('flowing from the red probe side to the black');

  // Swapped probes read negative, like a real meter.
  await m.getByRole('button', { name: 'Swap probes' }).click();
  await expect(m.getByTestId('ms-meter-volts')).toHaveText('-2.81 V');

  // A pin of a part with its own electronics, wired to nothing: no reading is invented.
  await m.getByLabel('Red probe (+)').check();
  await probe('s1:signal');
  await expect(m.getByTestId('ms-meter-volts')).toHaveText('— V');
  await expect(m.getByTestId('ms-meter-note')).toContainText('not connected into the solved circuit');

  // Off again: pins start wires, and no wire was made while probing.
  await page.getByRole('button', { name: 'Multimeter', exact: true }).click();
  await expect(page.getByTestId('ms-meter')).toHaveCount(0);
  await expect(page.locator('[data-endpoint="r1:a"]')).toHaveAttribute('aria-label', /start a wire/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-maker-studio-v1')!).wires.length)).toBe(3);
});
