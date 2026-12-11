import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Phase 2, step 1: a plan drawn with typed commands leaves the drawing board as a DXF and an SVG (1:1,
// millimetres, holes exactly as typed), and the same plan still rises into a watertight 3D part.

test.setTimeout(180_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};
const download = async (page: Page, id: string) => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId(id).click()]);
  return { name: file.suggestedFilename(), text: readFileSync((await file.path())!, 'utf8') };
};

test('drawing board: a 60 × 40 plate with an M3 hole exports as DXF and SVG, then becomes 3D', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });   // the first visit compiles the Workshop
  await page.getByTestId('new-project-name').fill('Plate export');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('sketch-board')).toBeVisible();
  await expect(page.getByTestId('sk-export-dxf')).toBeDisabled();

  await command(page, 'REC', '0,0', '60,40');
  await command(page, 'C', '30,20', '1.7');
  await expect(page.getByTestId('sk-facts')).toContainText('watertight', { timeout: 60_000 });

  const dxf = await download(page, 'sk-export-dxf');
  expect(dxf.name).toBe('Drawn-part-plan.dxf');
  expect(dxf.text).toContain('$INSUNITS\r\n 70\r\n4\r\n');
  // The hole is a true circle of radius 1.7 at (30, 20) on the HOLES layer.
  expect(dxf.text).toMatch(/ {2}0\r\nCIRCLE\r\n {2}8\r\nHOLES\r\n 10\r\n30\r\n 20\r\n20\r\n 30\r\n0\r\n 40\r\n1\.7\r\n/);
  expect(dxf.text.trimEnd().endsWith('EOF')).toBe(true);
  await expect(page.getByTestId('sk-msg')).toContainText('Drawn-part-plan.dxf');

  const svg = await download(page, 'sk-export-svg');
  expect(svg.text).toContain('width="64mm" height="44mm"');   // a 2 mm margin round the plate
  // Y up as on the board: the hole at y = 20 is 42 − 20 = 22 mm from the top of the picture.
  expect(svg.text).toContain('<circle cx="32" cy="22" r="1.7"/>');

  // The same plan still makes the 3D part.
  await page.getByTestId('sk-done').click();
  await expect(page.getByTestId('part-editor')).toBeVisible();
  await expect(page.getByTestId('part-result')).toContainText(/cm³|mm³/, { timeout: 60_000 });
  expect(errors).toEqual([]);
});
