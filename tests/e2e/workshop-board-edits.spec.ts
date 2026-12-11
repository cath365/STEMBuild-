import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Phase 2, step 2: regular polygons and typed edits on the drawing board (POL, CO, RO, M, E), each one
// undo step, ending in a plate whose nut pockets come out of the DXF where they were typed.

test.setTimeout(180_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};

test('drawing board: hexagon nut pockets copied, turned, moved and erased by typed commands', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('new-project-name').fill('Nut plate');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const shapes = page.getByTestId('sk-list').locator('li');
  const msg = page.getByTestId('sk-msg');

  // A plate, and a pocket for an M3 nut: 6 sides, 5.5 mm across flats.
  await command(page, 'REC', '0,0', '60,40');
  await command(page, 'POL', '6', '15,20', 'F', '2.75');
  await expect(msg).toContainText('6-sided polygon, 6.351 mm across corners, 5.5 mm across flats');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(2);

  // Chosen in the list, then copied twice from the same base point.
  await shapes.nth(1).click();
  await command(page, 'CO', '15,20', '@30,0', '@15,-10', '');
  await expect(shapes).toHaveCount(4);

  // The last copy turned 30° round its centre, then erased; undo brings it back.
  await shapes.nth(3).click();
  await command(page, 'RO', '30,10', '30');
  await expect(msg).toContainText('Turned 1 shape 30° round 30, 10');
  await shapes.nth(3).click();
  await command(page, 'E');
  await expect(shapes).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(4);
  // Nothing is chosen after the undo, so E waits for picks; Esc leaves it without erasing anything.
  await command(page, 'E');
  await expect(page.getByTestId('sk-prompt')).toContainText('Erase: click the shapes');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(4);

  // Picked with a click on the plan: the first pocket moves up 5 mm.
  await command(page, 'M');
  await page.locator('.ws-sk-shape.cut').first().click();
  await expect(page.getByTestId('sk-prompt')).toContainText('1 picked');
  await command(page, '', '0,0', '@0,5');
  await expect(msg).toContainText('Moved 1 shape by 0, 5 mm');

  await expect(page.getByTestId('sk-facts')).toContainText('watertight', { timeout: 60_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('sk-export-dxf').click()]);
  const dxf = readFileSync((await file.path())!, 'utf8');
  // Three pockets on the HOLES layer, the plate on OUTLINE.
  expect(dxf.match(/POLYLINE\r\n {2}8\r\nHOLES\r\n/g)).toHaveLength(3);
  expect(dxf.match(/POLYLINE\r\n {2}8\r\nOUTLINE\r\n/g)).toHaveLength(1);
  // The moved pocket's flat bottom is now at y = 20 + 5 − 2.75.
  expect(dxf).toContain('\r\n 20\r\n22.25\r\n');
  expect(errors).toEqual([]);
});
