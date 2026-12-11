import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Phase 2, step 3: dimensions that drive the shape. A plate is dimensioned by clicking its edge, made
// 75 mm wide by typing the value; a hole is dimensioned on its rim and changed from the Dimensions list.
// The 3D part, the SVG drawing and (when asked) the DXF all carry the new sizes.

test.setTimeout(180_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};
const download = async (page: Page, id: string) => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId(id).click()]);
  return readFileSync((await file.path())!, 'utf8');
};

test('drawing board: DIM measures an edge and a hole, and typed values change them', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('new-project-name').fill('Dimensioned plate');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  await command(page, 'REC', '0,0', '60,40');
  await command(page, 'C', '30,20', '1.7');
  await page.keyboard.press('Escape');
  await page.getByTestId('sk-fit').click();
  const facts = page.getByTestId('sk-facts');
  await expect(facts).toContainText('60 × 40', { timeout: 60_000 });

  // DIM: a click on the plate's bottom edge, a click below it for the line, then the new width.
  await command(page, 'DIM');
  const plate = (await page.locator('path.ws-sk-shape.add').boundingBox())!;
  await page.mouse.click(plate.x + plate.width * 0.25, plate.y + plate.height - 1);
  await expect(page.getByTestId('sk-prompt')).toContainText('Click where the dimension goes');
  await page.mouse.click(plate.x + plate.width * 0.25, plate.y + plate.height + 30);
  await expect(page.getByTestId('sk-prompt')).toContainText('60 mm. Type a new value');
  await expect(page.getByTestId('sk-dims')).toContainText('60');
  await command(page, '75');
  await expect(page.getByTestId('sk-msg')).toContainText('Changed to 75 mm');
  await expect(facts).toContainText('75 × 40', { timeout: 60_000 });

  // The hole: a click on its rim gives its diameter; Enter puts it in the usual place.
  const hole = (await page.locator('path.ws-sk-shape.cut').boundingBox())!;
  await page.mouse.click(hole.x + hole.width / 2, hole.y + 1);
  await command(page, '', '');                 // place it, then keep its value
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sk-dims')).toContainText('Ø3.4');
  // Changed from the Dimensions list: an M4 clearance hole.
  await expect(page.getByTestId('sk-dim-list').locator('li')).toHaveCount(2);
  await page.getByTestId('sk-dim-1').fill('4.5');
  await page.getByTestId('sk-dim-1').press('Enter');
  await expect(page.getByTestId('sk-dims')).toContainText('Ø4.5');
  await expect(page.getByTestId('sk-dim-0')).toHaveValue('75');

  // The SVG drawing carries the dimensions; the DXF only once Dims is ticked.
  const svg = await download(page, 'sk-export-svg');
  expect(svg).toContain('>75</text>');
  expect(svg).toContain('>Ø4.5</text>');
  expect(await download(page, 'sk-export-dxf')).not.toContain('DIMS');
  await page.getByTestId('sk-dxf-dims').check();
  const dxf = await download(page, 'sk-export-dxf');
  expect(dxf).toContain('\r\n  1\r\n75\r\n');
  expect(dxf).toContain('\r\n  1\r\n%%c4.5\r\n');
  expect(dxf).toMatch(/CIRCLE\r\n {2}8\r\nHOLES\r\n 10\r\n30\r\n 20\r\n20\r\n 30\r\n0\r\n 40\r\n2\.25\r\n/);

  // The part keeps its dimensions: reopened, they are still there.
  await page.getByTestId('sk-done').click();
  await expect(page.getByTestId('part-editor')).toBeVisible();
  await page.getByTestId('open-sketch').click();
  await expect(page.getByTestId('sk-dim-list').locator('li')).toHaveCount(2);
  await expect(page.getByTestId('sk-dim-0')).toHaveValue('75');
  await expect(page.getByTestId('sk-dims')).toContainText('Ø4.5');
  expect(errors).toEqual([]);
});
