import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

async function downloadText(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: download.suggestedFilename(), text: readFileSync((await download.path())!, 'utf8') };
}

test('Maker Studio: File → Export SPICE netlist writes the circuit as it is solved', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/studio');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('stembuild-maker-studio-v1', JSON.stringify({
      version: 1, code: '', name: 'LED test',
      parts: [{ id: 'r1', type: 'resistor', x: 520, y: 140, props: { ohms: 220 } }, { id: 'l1', type: 'led', x: 660, y: 140, props: { colour: 'red' } }, { id: 's1', type: 'servo', x: 560, y: 330, props: {} }],
      wires: [{ id: 'w1', a: 'uno:5V', b: 'r1:a', colour: 'red' }, { id: 'w2', a: 'r1:b', b: 'l1:anode', colour: 'yellow' }, { id: 'w3', a: 'l1:cathode', b: 'uno:GND_T', colour: 'black' }],
    }));
  });
  await page.reload();
  await expect(page.locator('[data-part="r1"]')).toBeVisible();
  await page.getByText('File ▾').click();
  const { name, text } = await downloadText(page, () => page.getByRole('button', { name: 'Export SPICE netlist' }).click());
  expect(name).toBe('LED-test.cir');
  expect(text).toMatch(/^\* LED test \(STEMBuild Maker Studio breadboard\)\n/);
  expect(text).toMatch(/^Vrail_5V rail_5V_int 0 DC 5$/m);
  expect(text).toMatch(/^Rr1 VCC_5V N1 220$/m);
  expect(text).toMatch(/^Dl1 N1 0 D_VF2_00_RS15$/m);
  expect(text).toMatch(/^\.model D_VF2_00_RS15 D\(IS=\S+ N=2 RS=15\)$/m);
  expect(text).toMatch(/^\* {3}Micro servo \(s1\)$/m);
  expect(text).toMatch(/\n\.op\n\.end\n$/);
});

test('circuit lab: Export SPICE writes the drawn circuit with the lab\'s values', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/tools/circuit-simulator');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('stembuild-circuit-sim-v1', JSON.stringify({ version: 1, elements: [
      { id: 'b', kind: 'battery', x1: 2, y1: 2, x2: 2, y2: 8, value: 9 },
      { id: 'r1', kind: 'resistor', x1: 2, y1: 8, x2: 8, y2: 8, value: 1000 },
      { id: 'c1', kind: 'capacitor', x1: 8, y1: 8, x2: 8, y2: 2, value: 0.0001 },
      { id: 'w', kind: 'wire', x1: 8, y1: 2, x2: 2, y2: 2 },
      { id: 'g', kind: 'ground', x1: 2, y1: 2, x2: 2, y2: 2 },
    ] }));
  });
  await page.reload();
  const { name, text } = await downloadText(page, () => page.getByRole('button', { name: 'Export SPICE' }).click());
  expect(name).toBe('circuit.cir');
  expect(text).toMatch(/^Vb b_int 0 DC 9$/m);
  expect(text).toMatch(/^Rr1 \S+ \S+ 1000$/m);
  expect(text).toMatch(/^Cc1 \S+ 0 1e-4$/m);
  expect(text).toMatch(/Node 0 is the circuit's ground symbol/);
  // A capacitor makes it time-varying: a transient analysis, not .op.
  expect(text).toMatch(/^\.tran 5e-5 1e-1$/m);
});
