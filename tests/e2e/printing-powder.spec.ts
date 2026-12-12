import { test, expect, type Page } from '@playwright/test';

// Phase 4 acceptance test, powder bed: import a model, print it in nylon (SLS), metal (laser fusion) and
// by binder jetting: pack, slice, inspect the bed's layers, and watch the virtual printer drop the bed,
// spread powder and join each layer. Expected numbers are worked out here by hand from the model.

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

test('import an STL → SLS, metal and binder jetting → pack, slice, inspect the bed → each layer is spread and joined', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'Powder model');

  // 1. Import the hexagonal prism (corner radius 15, 12 mm tall) into a blank part.
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  const result = page.getByTestId('part-result');
  await expect(result).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('part-name').fill('Hex prism');
  await page.locator('[data-testid^="feature-"]').first().getByRole('button', { name: /^Delete / }).click();
  await page.getByTestId('import-mesh').setInputFiles({ name: 'hex-prism.stl', mimeType: 'model/stl', buffer: hexPrismStl(15, 12) });
  await expect(result).toContainText('30.0 × 26.0 × 12.0 mm', { timeout: 60_000 });
  await page.getByTestId('save-part').click();
  const hexArea = (3 * Math.sqrt(3) / 2) * 15 * 15;

  // 2. SLS nylon, four copies: 110 layers of 0.11 mm on 46 layers of powder.
  await page.getByRole('tab', { name: '3D print' }).click();
  await page.getByTestId('print-tech').getByRole('radio', { name: /Powder/ }).click();
  await expect(page.getByTestId('powder-stage')).toBeVisible();
  await page.getByTestId('powder-part').selectOption({ label: 'Hex prism (rev 1)' });
  await page.getByTestId('powder-copies').fill('4');
  await page.getByTestId('powder-slice').click();
  const res = page.getByTestId('powder-result'), info = page.getByTestId('powder-layer-info'), status = page.getByTestId('powder-status');
  await expect(res).toHaveAttribute('data-layers', '156', { timeout: 120_000 });
  await expect(res).toHaveAttribute('data-supports', '0');
  await expect(page.getByTestId('powder-issues')).toHaveCount(0);
  await expect(info).toContainText('only powder');
  await page.getByTestId('powder-layer-slider').fill('100');
  expect(Math.abs(Number(await info.getAttribute('data-area')) - 4 * hexArea)).toBeLessThan(0.05);
  // Laser path: four outlines of 90 mm and the fill, one line every 0.2 mm.
  expect(Math.abs(Number(await info.getAttribute('data-vector-mm')) / (4 * (90 + hexArea / 0.2)) - 1)).toBeLessThan(0.02);
  // Time: 19 s a layer to drop and spread, and the laser's path at 12.5 m/s.
  const seconds = Number(await res.getAttribute('data-seconds'));
  expect(Math.abs(seconds - (156 * 19 + (110 * 4 * (90 + hexArea / 0.2)) / 12500))).toBeLessThan(5);
  await page.screenshot({ path: test.info().outputPath('powder-sls.png') });

  // 3. Print: the bed drops, powder is spread, the laser joins the layer.
  await page.getByTestId('powder-speed').selectOption('600');
  await page.getByTestId('powder-start').click();
  await expect.poll(async () => Number(await status.getAttribute('data-layer')), { timeout: 60_000 }).toBeGreaterThanOrEqual(50);
  await page.getByTestId('powder-speed').selectOption('1');
  await page.getByTestId('powder-pause').click();
  await expect(status).toHaveAttribute('data-state', 'paused');
  // The bed is one layer lower for every layer spread.
  const at = Number(await status.getAttribute('data-layer')), depth = Number(await status.getAttribute('data-depth'));
  expect(depth).toBeGreaterThan(at * 0.11 - 0.001); expect(depth).toBeLessThan((at + 1) * 0.11 + 0.001);
  await page.screenshot({ path: test.info().outputPath('powder-sls-printing.png') });
  await page.getByTestId('powder-speed').selectOption('600');
  await page.getByTestId('powder-resume').click();
  await expect(status).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
  expect(Math.abs(Number(await status.getAttribute('data-elapsed')) - seconds)).toBeLessThan(0.05);
  await expect(page.getByTestId('powder-finish')).toContainText('Let it cool');

  // 4. Metal: raised 3 mm on supports, 15 mm ÷ 0.04 = 375 layers. 7.015 cm³ of steel at 7.9 g/cm³.
  await page.getByTestId('powder-printer').selectOption('eos-m-290');
  await page.getByTestId('powder-copies').fill('1');
  await page.getByTestId('powder-slice').click();
  await expect(res).toHaveAttribute('data-layers', '375', { timeout: 180_000 });
  expect(Number(await res.getAttribute('data-supports'))).toBeGreaterThan(100);
  expect(Math.abs(Number(await res.getAttribute('data-part-g')) - (hexArea * 12 / 1000) * 7.9)).toBeLessThan(0.05);
  await page.getByTestId('powder-layer-slider').fill('200');
  expect(Math.abs(Number(await info.getAttribute('data-area')) - hexArea)).toBeLessThan(0.05);
  await expect(page.getByTestId('powder-start')).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('powder-metal.png') });
  //    No stacking: more than one plate full is an error, and cannot be printed.
  await page.getByText('Part, packing and settings').click();
  await page.getByTestId('powder-copies').fill('500');
  await expect(page.getByTestId('powder-stale')).toBeVisible();
  await page.getByTestId('powder-slice').click();
  await expect(page.getByTestId('powder-issues')).toContainText('cannot be stacked', { timeout: 60_000 });
  await expect(page.getByTestId('powder-start')).toHaveCount(0);

  // 5. Binder jetting: printed larger by the furnace's shrinkage (18.7, 17.4, 19.8 %), no supports, and
  //    every layer takes the same time: 430 × 309 × 0.05 mm at 1990 cm³ per hour.
  await page.getByTestId('powder-printer').selectOption('hp-metal-jet-s100');
  await page.getByTestId('powder-copies').fill('10');
  await page.getByTestId('powder-slice').click();
  await expect(res).toHaveAttribute('data-printed', `${(30 / 0.813).toFixed(1)} × ${(15 * Math.sqrt(3) / 0.826).toFixed(1)} × ${(12 / 0.802).toFixed(1)}`, { timeout: 120_000 });
  const layers = Number(await res.getAttribute('data-layers'));
  expect(layers).toBe(100 + Math.ceil(12 / 0.802 / 0.05));
  expect(Math.abs(Number(await res.getAttribute('data-seconds')) / layers - (430 * 309 * 0.05 / 1000 / 1990) * 3600)).toBeLessThan(0.001);
  await page.getByTestId('powder-speed').selectOption('600');
  await page.getByTestId('powder-start').click();
  await expect(status).toHaveAttribute('data-phase', 'join', { timeout: 60_000 });
  await expect(status).toHaveAttribute('data-state', 'done', { timeout: 180_000 });
  await expect(page.getByTestId('powder-finish')).toContainText('Sinter in the furnace');
  await page.screenshot({ path: test.info().outputPath('powder-binder.png') });

  // 6. The other technologies are still there.
  await page.getByTestId('print-tech').getByRole('radio', { name: /Resin/ }).click();
  await expect(page.getByTestId('resin-stage')).toBeVisible();
  await page.getByTestId('print-tech').getByRole('radio', { name: /Filament/ }).click();
  await expect(page.getByTestId('printer-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});
