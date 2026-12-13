import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Opening DXF files on the drawing board: a drawing of loose lines from another program, and our own.

test.setTimeout(900_000);

const ent = (...p: (string | number)[]) => { let s = ''; for (let i = 0; i < p.length; i += 2) s += `${p[i]}\r\n${p[i + 1]}\r\n`; return s; };
const line = (x1: number, y1: number, x2: number, y2: number, layer: string) => ent(0, 'LINE', 8, layer, 10, x1, 20, y1, 11, x2, 21, y2);
// A 60 x 40 plate of four loose lines with a 4 mm hole, a fold line on its own layer, and a text. No units given.
const PLATE = ent(0, 'SECTION', 2, 'ENTITIES') + line(0, 0, 60, 0, 'CUT') + line(60, 40, 60, 0, 'CUT') + line(60, 40, 0, 40, 'CUT') + line(0, 0, 0, 40, 'CUT')
  + ent(0, 'CIRCLE', 8, 'CUT', 10, 10, 20, 10, 40, 2) + line(30, 0, 30, 40, 'Fold lines') + ent(0, 'TEXT', 8, 'CUT', 10, 5, 20, 5, 40, 3, 1, 'Plate') + ent(0, 'ENDSEC', 0, 'EOF');

test('drawing board: open a DXF, check its size, add it, and it rises in 3D', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop', { timeout: 300_000 });
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 300_000 });
  await page.getByTestId('new-project-name').fill('From DXF');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const shapes = page.getByTestId('sk-list').locator('li'), msg = page.getByTestId('sk-msg'), facts = page.getByTestId('sk-facts'), dialog = page.getByTestId('dxf-dialog');
  const open = (name: string, text: string) => page.getByTestId('sk-dxf-file').setInputFiles({ name, mimeType: 'application/dxf', buffer: Buffer.from(text) });

  // A DWG is refused in plain words.
  await open('house.dwg', 'AC1027\0\0\0');
  await expect(msg).toContainText('This is a DWG file');
  await expect(dialog).toHaveCount(0);

  await open('plate.dxf', PLATE);
  await expect(dialog).toBeVisible();
  const size = page.getByTestId('dxf-facts');
  await expect(size).toContainText('60 × 40 mm'); await expect(size).toContainText('2 closed shapes'); await expect(size).toContainText('1 flat line');
  await expect(page.getByTestId('dxf-units-warn')).toBeVisible();
  await expect(page.getByTestId('dxf-notes')).toContainText('Left out: 1 text.');
  await page.screenshot({ path: test.info().outputPath('dxf-dialog.png') });
  await page.getByTestId('dxf-unit').selectOption('in');
  await expect(size).toContainText('1524 × 1016 mm');
  await page.getByTestId('dxf-unit').selectOption('mm');
  await page.getByTestId('dxf-layer-Fold lines').uncheck();
  await expect(size).toContainText('0 flat lines');
  // Esc closes it and adds nothing.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0); await expect(shapes).toHaveCount(0);

  await open('plate.dxf', PLATE);
  await page.getByTestId('dxf-h').fill('5');
  await page.getByTestId('dxf-add').click();
  await expect(dialog).toHaveCount(0);
  await expect(msg).toContainText('plate.dxf added: 3 shapes');
  await expect(shapes).toHaveCount(3);
  // (60 x 40 - 12.566) x 5 = 11.94 cm3.
  await expect(facts).toContainText('60 × 40 × 5 mm · 11.94 cm³ · watertight', { timeout: 180_000 });
  await page.screenshot({ path: test.info().outputPath('dxf-added.png') });
  // One undo takes all of it away.
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(shapes).toHaveCount(3);

  // Saved as DXF and opened again: the same plate. Its units are known, so no warning.
  const [down] = await Promise.all([page.waitForEvent('download'), page.getByTestId('sk-export-dxf').click()]);
  const saved = await readFile((await down.path())!, 'utf8');
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(0);
  await open('again.dxf', saved);
  await expect(size).toContainText('60 × 40 mm'); await expect(page.getByTestId('dxf-units-warn')).toHaveCount(0);
  await page.getByTestId('dxf-h').fill('5');
  await page.getByTestId('dxf-add').click();
  await expect(shapes).toHaveCount(3);
  await expect(facts).toContainText('60 × 40 × 5 mm · 11.94 cm³ · watertight', { timeout: 180_000 });
  expect(errors).toEqual([]);
});
