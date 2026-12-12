import { test, expect, type Page } from '@playwright/test';

// Phase 4 acceptance test, resin: import a model, configure a resin printer, slice it, inspect the
// layers the machine cures, and watch the virtual resin printer cure, peel and lower layer by layer.
// Expected numbers are worked out here by hand from the model, not read from the app.

test.setTimeout(600_000);

/** Binary STL of a hexagonal prism: corner radius r (a corner on +X), height h, centred on the origin, base at z = 0. */
function hexPrismStl(r: number, h: number) {
  const corners = Array.from({ length: 6 }, (_, i) => [r * Math.cos((i * Math.PI) / 3), r * Math.sin((i * Math.PI) / 3)] as const);
  const tris: number[][][] = [];
  for (let i = 0; i < 6; i++) {
    const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % 6];
    tris.push([[0, 0, 0], [bx, by, 0], [ax, ay, 0]]);           // bottom, facing down
    tris.push([[0, 0, h], [ax, ay, h], [bx, by, h]]);           // top, facing up
    tris.push([[ax, ay, 0], [bx, by, 0], [bx, by, h]], [[ax, ay, 0], [bx, by, h], [ax, ay, h]]);   // side, facing out
  }
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.write('hex prism', 0);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, i) => {
    const o = 84 + i * 50;
    t.flat().forEach((v, k) => buf.writeFloatLE(v, o + 12 + k * 4));   // normal left 0: computed from the winding
  });
  return buf;
}

async function freshProject(page: Page, name: string) {
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill(name);
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('workshop')).toBeVisible();
}

test('import an STL → resin printer → slice → inspect the masks → the printer cures and peels each layer', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'Resin model');

  // 1. Import the hexagonal prism (corner radius 15, 12 mm tall) into a blank part.
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  const result = page.getByTestId('part-result');
  await expect(result).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('part-name').fill('Hex prism');
  await page.locator('[data-testid^="feature-"]').first().getByRole('button', { name: /^Delete / }).click();
  await page.getByTestId('import-mesh').setInputFiles({ name: 'hex-prism.stl', mimeType: 'model/stl', buffer: hexPrismStl(15, 12) });
  await expect(page.getByTestId('import-note')).toContainText('Imported hex-prism.stl', { timeout: 60_000 });
  await expect(result).toContainText('30.0 × 26.0 × 12.0 mm', { timeout: 60_000 });
  await page.getByTestId('save-part').click();

  // 2. A resin printer: the Form 4 (MSLA, 50 µm pixels), part flat on the plate, no supports.
  await page.getByRole('tab', { name: '3D print' }).click();
  await page.getByTestId('print-tech').getByRole('radio', { name: /Resin/ }).click();
  await expect(page.getByTestId('resin-stage')).toBeVisible();
  await page.getByTestId('resin-printer').selectOption('formlabs-form-4');
  await expect(page.getByTestId('resin-printer-info')).toContainText('Pixel 50 × 50 µm');
  await page.getByTestId('resin-part').selectOption({ label: 'Hex prism (rev 1)' });
  await page.getByTestId('resin-tilt').fill('0');
  await page.getByTestId('resin-supports').uncheck();

  // 3. Slice: 12 mm / 0.05 mm = 240 layers. Time by hand: 3 bottom layers × 10 s + 237 × 1 s
  //    + 240 × (0.6 s lift + 0.6 s lower + 1.8 s rest) = 987 s.
  await page.getByTestId('resin-slice').click();
  const res = page.getByTestId('resin-result');
  await expect(res).toHaveAttribute('data-layers', '240', { timeout: 120_000 });
  expect(Math.abs(Number(await res.getAttribute('data-seconds')) - 987)).toBeLessThan(1e-6);
  await expect(page.getByTestId('resin-issues')).toHaveCount(0);

  // 4. Inspect a layer: the hexagon's area is (3√3 / 2) · 15² = 584.57 mm²; on 50 µm pixels that
  //    lights about 584.57 / 0.0025 = 233 827 pixels.
  await page.getByTestId('resin-layer-slider').fill('120');
  const info = page.getByTestId('resin-layer-info');
  await expect(info).toContainText('Layer 121 of 240');
  const hexArea = (3 * Math.sqrt(3) / 2) * 15 * 15;
  expect(Math.abs(Number(await info.getAttribute('data-area')) - hexArea)).toBeLessThan(0.01);
  const lit = Number(await info.getAttribute('data-lit'));
  expect(Math.abs(lit - hexArea / 0.0025) / lit).toBeLessThan(0.005);
  await expect(info).toContainText('for 1 s');
  await page.getByTestId('resin-layer-slider').fill('1');
  await expect(info).toContainText('for 10 s');   // a bottom layer: longer exposure to stick to the plate

  // 5. Print: the plate cures a layer at the film, lifts to peel it, lowers one layer, rests.
  const status = page.getByTestId('resin-status');
  await page.getByTestId('resin-speed').selectOption('10');
  await page.getByTestId('resin-start').click();
  await expect(status).toHaveAttribute('data-state', 'printing');
  await expect(status).toHaveAttribute('data-phase', 'lift', { timeout: 60_000 });
  expect(Number(await status.getAttribute('data-plate-z'))).toBeGreaterThan(0.05);
  await expect.poll(async () => Number(await status.getAttribute('data-layer')), { timeout: 120_000 }).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: test.info().outputPath('resin-printing.png') });
  await page.getByTestId('resin-speed').selectOption('600');
  await expect(status).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
  // The machine took exactly the estimated time.
  expect(Math.abs(Number(await status.getAttribute('data-elapsed')) - 987)).toBeLessThan(0.01);
  // Afterwards the layers can be inspected again.
  await page.getByTestId('resin-layer-slider').fill('50');
  await expect(info).toContainText('Layer 51 of 240');

  // 6. The usual way to print resin: tilted 30° on supports with a raft. Supports appear, nothing is left
  //    hanging, so there are no errors and it can start.
  //    The settings fold away after slicing: open them again. A changed setting makes the old result stale.
  await page.getByText('Part, orientation and supports').click();
  await page.getByTestId('resin-tilt').fill('30');
  await page.getByTestId('resin-supports').check();
  await expect(page.getByTestId('resin-stale')).toBeVisible();
  await expect(page.getByTestId('resin-start')).toBeDisabled();
  await page.getByTestId('resin-slice').click();
  await expect.poll(async () => Number(await res.getAttribute('data-supports')), { timeout: 120_000 }).toBeGreaterThan(10);
  await expect(page.locator('[data-testid="resin-issues"] [data-severity="error"]')).toHaveCount(0);
  await expect(page.getByTestId('resin-stale')).toHaveCount(0);
  await expect(page.getByTestId('resin-start')).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('resin.png') });

  // 7. Laser SLA: the same part, its layers traced by a laser, so a layer has a path length.
  await page.getByTestId('resin-printer').selectOption('formlabs-form-3plus');
  await page.getByTestId('resin-tilt').fill('0');
  await page.getByTestId('resin-supports').uncheck();
  await page.getByTestId('resin-slice').click();
  await expect(res).toHaveAttribute('data-layers', '240', { timeout: 120_000 });
  await page.getByTestId('resin-layer-slider').fill('120');
  // Outline (90 mm) plus hatch one 85 µm spot apart: about 584.57 / 0.085 = 6 877 mm of fill.
  const vmm = Number(await info.getAttribute('data-vector-mm'));
  expect(vmm).toBeGreaterThan(90 + 6500);
  expect(vmm).toBeLessThan(90 + 7200);
  await page.screenshot({ path: test.info().outputPath('resin-laser.png') });

  // 8. Hollow with 2 mm walls: 8 mm of height is left for the cavity, a hexagon moved in by 2 mm.
  //    Its apothem is 15·cos30° - 2, its area 2√3·a², so the cavity is 8 × that.
  await page.getByTestId('resin-printer').selectOption('formlabs-form-4');
  await page.getByTestId('resin-hollow').check();
  await page.getByTestId('resin-drains').selectOption('0');
  await page.getByTestId('resin-slice').click();
  await expect(res).toHaveAttribute('data-layers', '240', { timeout: 120_000 });
  const apothem = 15 * Math.cos(Math.PI / 6) - 2, cavity = 8 * 2 * Math.sqrt(3) * apothem * apothem / 1000;
  expect(Math.abs(Number(await res.getAttribute('data-trapped-ml')) - cavity)).toBeLessThan(0.01);
  await expect(page.getByTestId('resin-issues')).toContainText('liquid resin stays inside');
  await expect(page.getByTestId('resin-issues')).toContainText('Suction cup');
  //    A vent and a drain: nothing trapped, no suction cup, less resin than the solid part.
  await page.getByText('Part, orientation and supports').click();
  await page.getByTestId('resin-drains').selectOption('2');
  await page.getByTestId('resin-slice').click();
  await expect(res).toHaveAttribute('data-drains', '2', { timeout: 120_000 });
  expect(Number(await res.getAttribute('data-trapped-ml'))).toBe(0);
  await expect(page.getByTestId('resin-issues')).not.toContainText('Suction cup');
  expect(Math.abs(Number(await res.getAttribute('data-part-ml')) - (hexArea * 12 / 1000 - cavity))).toBeLessThan(0.05);
  await page.getByTestId('resin-layer-slider').fill('120');
  await expect(info).toContainText('Layer 121 of 240');

  // 9. Print it: at the end the wash and cure guide opens, with rinsing through the drain holes.
  await page.getByTestId('resin-start').click();
  await expect(status).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
  await expect(page.getByTestId('resin-finish')).toBeVisible();
  await expect(page.getByTestId('resin-finish')).toContainText('through the drain holes');
  await page.getByTestId('resin-layer-slider').fill('120');
  await page.getByTestId('resin-finish').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('resin-hollow.png') });
  expect(errors).toEqual([]);
});
