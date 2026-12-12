import { test, expect, type Page } from '@playwright/test';

// Phase 4 step 4: one model, five printing processes. The comparison slices it for each, and every number in
// the table must be the one the process's own tab gives after slicing the same part there.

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

const cell = (page: Page, row: string, process: string) => page.locator(`[data-testid="compare-stage"] tr[data-row="${row}"] td[data-process="${process}"]`);
const num = async (page: Page, row: string, process: string, attr: string) => Number(await cell(page, row, process).locator(`[${attr}]`).getAttribute(attr));
const PROCESSES = ['fdm', 'resin', 'sls', 'lpbf', 'bj'];

test('import a model → compare five processes → follow the suggestion → the chosen tab opens ready, with the same numbers', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await freshProject(page, 'Compare model');

  // 1. Import a hexagonal prism, 12 mm tall, corner radius 15 mm.
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  const result = page.getByTestId('part-result');
  await expect(result).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('part-name').fill('Hex prism');
  await page.locator('[data-testid^="feature-"]').first().getByRole('button', { name: /^Delete / }).click();
  await page.getByTestId('import-mesh').setInputFiles({ name: 'hex-prism.stl', mimeType: 'model/stl', buffer: hexPrismStl(15, 12) });
  await expect(result).toContainText('30.0 × 26.0 × 12.0 mm', { timeout: 60_000 });
  await page.getByTestId('save-part').click();
  const cm3 = ((3 * Math.sqrt(3)) / 2) * 15 * 15 * 12 / 1000;

  // 2. Compare four copies.
  await page.getByRole('tab', { name: '3D print' }).click();
  await page.getByTestId('print-tech').getByRole('radio', { name: 'Compare all' }).click();
  const stage = page.getByTestId('compare-stage');
  await expect(stage).toContainText('press Compare');
  await page.getByTestId('compare-part').selectOption({ label: 'Hex prism (rev 1)' });
  await page.getByTestId('compare-copies').fill('4');
  await page.getByTestId('compare-run').click();
  await expect(stage).toHaveAttribute('data-busy', 'false', { timeout: 120_000 });
  for (const p of PROCESSES) {
    await expect(cell(page, 'fits', p).locator('[data-ok]')).toHaveAttribute('data-ok', 'true');
    expect(await num(page, 'time', p, 'data-seconds')).toBeGreaterThan(60);
  }
  // Solid steel: 7.9 g/cm³ by hand.
  await expect(cell(page, 'weight', 'lpbf')).toHaveText(`${(cm3 * 7.9).toFixed(1)} g`);
  await expect(cell(page, 'weight', 'sls')).toHaveText(`${(cm3 * 1.01).toFixed(1)} g`);

  // 3. The suggestion follows the need, and the prices.
  const said = page.getByTestId('compare-suggestion');
  const costs = await Promise.all(['fdm', 'resin', 'sls'].map((p) => num(page, 'cost', p, 'data-cost')));
  await expect(said).toHaveAttribute('data-process', ['fdm', 'resin', 'sls'][costs.indexOf(Math.min(...costs))]);
  await page.screenshot({ path: info.outputPath('compare.png') });
  await page.getByTestId('compare-need').selectOption('metal');
  await expect(said).toHaveAttribute('data-process', 'lpbf');
  await page.getByTestId('compare-need').selectOption('tough');
  await expect(said).toHaveAttribute('data-process', 'sls');
  await page.getByTestId('compare-need').selectOption('detail');
  await expect(said).toHaveAttribute('data-process', 'resin');

  // 4. Each tab, opened from the table, slices the same part to the same time.
  const times: Record<string, number> = {};
  for (const p of PROCESSES) times[p] = await num(page, 'time', p, 'data-seconds');
  const back = () => page.getByTestId('print-tech').getByRole('radio', { name: 'Compare all' }).click();
  for (const p of ['sls', 'lpbf', 'bj']) {
    await page.getByTestId(`compare-open-${p}`).click();
    await expect(page.getByTestId('powder-part').locator('option:checked')).toHaveText('Hex prism (rev 1)');
    await expect(page.getByTestId('powder-copies')).toHaveValue('4');
    await page.getByTestId('powder-slice').click();
    const r = page.getByTestId('powder-result');
    await expect(r).toBeVisible({ timeout: 120_000 });
    expect(Number(await r.getAttribute('data-seconds'))).toBeCloseTo(times[p], 1);
    await back();
    await expect(stage).toHaveAttribute('data-busy', 'false');   // the table is still there
  }
  await page.getByTestId('compare-open-suggested').click();
  await expect(page.getByTestId('resin-part').locator('option:checked')).toHaveText('Hex prism (rev 1)');
  await page.getByTestId('resin-slice').click();
  const resin = page.getByTestId('resin-result');
  await expect(resin).toBeVisible({ timeout: 120_000 });
  expect(Number(await resin.getAttribute('data-seconds'))).toBeCloseTo(times.resin, 1);   // four fit on one plate
  await back();
  await page.getByTestId('compare-open-fdm').click();
  await expect(page.getByTestId('print-part').locator('option:checked')).toContainText('Hex prism');
  await page.getByTestId('slice').click();
  const report = page.getByTestId('slice-report');
  await expect(report).toBeVisible({ timeout: 120_000 });
  const [print, heat] = [...(await report.innerText()).matchAll(/(?:(\d+) h )?(\d+) min(?: (\d+) s)? (?:printing|heating)/g)].map((m) => Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0));
  expect(Math.abs(4 * (print + heat) - times.fdm)).toBeLessThan(5);   // the tab shows whole seconds for one part

  // 5. Changing the number makes the comparison out of date.
  await back();
  await page.getByTestId('compare-copies').fill('5');
  await expect(page.getByTestId('compare-stale')).toBeVisible();
  await expect(said).toHaveCount(0);
  await expect(page.getByTestId('compare-open-sls')).toBeDisabled();
  expect(errors).toEqual([]);
});
