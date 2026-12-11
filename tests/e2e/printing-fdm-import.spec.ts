import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { powerOnAndHome, sendToPrinter, slice, status } from './printer-helpers';

// Phase 4 acceptance test, FDM: import a model, configure a supported printer, slice it, inspect the
// generated layers and watch the printer follow the actual toolpath. The model is made here (a binary
// STL of a hexagonal prism) and the G-code is read independently of the app.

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

test('import an STL → printer → slice → inspect layers → the printer follows the toolpath', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'Imported model');

  // 1. Import: a blank part, its starter box removed, then the STL.
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  const result = page.getByTestId('part-result');
  await expect(result).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('part-name').fill('Hex prism');
  const starter = page.locator('[data-testid^="feature-"]');
  await starter.first().getByRole('button', { name: /^Delete / }).click();
  await page.getByTestId('import-mesh').setInputFiles({ name: 'hex-prism.stl', mimeType: 'model/stl', buffer: hexPrismStl(15, 12) });
  await expect(page.getByTestId('import-note')).toContainText('Imported hex-prism.stl', { timeout: 60_000 });
  // The kernel accepts it as a closed solid of the right size: 30 across the corners, 25.98 across the flats, 12 tall.
  await expect(result).toContainText('watertight', { timeout: 60_000 });
  await expect(result).toContainText('30.0 × 26.0 × 12.0 mm');
  await page.getByTestId('save-part').click();

  // 2. A supported printer, configured: the default profile, powered on and homed.
  await page.getByRole('tab', { name: '3D print' }).click();
  await expect(page.getByTestId('printer-canvas')).toBeVisible();
  await powerOnAndHome(page);

  // 3. Slice: 12 mm at 0.24 mm then 0.2 mm layers.
  const layers = await slice(page, 'Hex prism (rev 1)');
  expect(layers).toBeGreaterThanOrEqual(59);
  expect(layers).toBeLessThanOrEqual(61);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download G-code' }).click()]);
  const g = readFileSync((await dl.path())!, 'utf8');

  // Independent reading of a middle layer's outer wall: the hexagon moved inward by half a line (d).
  // Across the flats (Y) it shrinks by d; at the corners (X) by d / cos 30°.
  let type = '', layer = -1, x = 0, y = 0, z = 0, maxZ = 0;
  const xs: number[] = [], ys: number[] = [];
  for (const raw of g.split('\n')) {
    if (raw.startsWith(';LAYER:')) layer = Number(raw.slice(7));
    if (raw.startsWith(';TYPE:')) type = raw.slice(6);
    const code = raw.split(';')[0];
    if (!/^G[01]\b/.test(code)) continue;
    const X = code.match(/\bX(-?[\d.]+)/), Y = code.match(/\bY(-?[\d.]+)/), Z = code.match(/\bZ(-?[\d.]+)/), E = code.match(/\bE(-?[\d.]+)/);
    if (X) x = Number(X[1]); if (Y) y = Number(Y[1]);
    if (Z) z = Number(Z[1]);
    // The height of the highest extruded line (the end code then lifts the nozzle 10 mm clear).
    if (E && Number(E[1]) > 0 && (X || Y)) maxZ = Math.max(maxZ, z);
    if (layer === 30 && type === 'wall-outer' && E && Number(E[1]) > 0) { xs.push(x); ys.push(y); }
  }
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const halfX = (Math.max(...xs) - Math.min(...xs)) / 2, halfY = (Math.max(...ys) - Math.min(...ys)) / 2;
  const d = 15 * Math.cos(Math.PI / 6) - halfY;
  expect(d).toBeGreaterThan(0.15);
  expect(d).toBeLessThan(0.3);
  expect(Math.abs(halfX - (15 - d / Math.cos(Math.PI / 6)))).toBeLessThan(0.05);
  // Every outer-wall point lies on the shrunk hexagon: distance to the nearest side is 0.
  const apothem = 15 * Math.cos(Math.PI / 6) - d;
  for (let i = 0; i < xs.length; i++) {
    const px = xs[i] - cx, py = ys[i] - cy;
    const reach = Math.max(...[0, 1, 2, 3, 4, 5].map((k) => px * Math.cos(Math.PI / 6 + (k * Math.PI) / 3) + py * Math.sin(Math.PI / 6 + (k * Math.PI) / 3)));
    expect(Math.abs(reach - apothem)).toBeLessThan(0.05);
  }
  expect(maxZ).toBeGreaterThan(11.8);
  expect(maxZ).toBeLessThan(12.3);

  // 4. Inspect the generated layers.
  await sendToPrinter(page);
  await page.getByTestId('layer-slider').fill('30');
  await expect(page.getByTestId('printer-panel')).toContainText(`Layer 31 of ${layers}`);
  await page.getByTestId('layer-slider').fill('0');

  // 5. The printer follows the toolpath: it heats, then prints layer after layer.
  await page.getByTestId('playback').selectOption('60');
  await page.getByTestId('start-print').click();
  await expect(status(page)).toHaveAttribute('data-state', 'printing', { timeout: 180_000 });
  await expect.poll(async () => Number(await status(page).getAttribute('data-layer')), { timeout: 180_000 }).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});
