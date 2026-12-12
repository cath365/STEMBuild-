import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Phase 2, step 4: drawing layers. Holes are drawn on their own layer (LA), hidden (gone from the plan
// and the DXF, still cut in 3D), shown again; the plate's layer is locked so it cannot be moved; layers
// go into the DXF by name and are still there when the drawing is reopened.

test.setTimeout(180_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};
const dxf = async (page: Page) => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('sk-export-dxf').click()]);
  return readFileSync((await file.path())!, 'utf8');
};

test('drawing board: holes on their own layer, hidden and shown; a locked plate cannot be moved', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('new-project-name').fill('Layered plate');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const facts = page.getByTestId('sk-facts');
  const holes = page.locator('path.ws-sk-shape.cut');

  await command(page, 'REC', '0,0', '60,40');
  await page.keyboard.press('Escape');
  await command(page, 'LA', 'Holes');
  await expect(page.getByTestId('sk-current-layer')).toHaveText('Holes');
  await command(page, 'C', '15,20', '1.7');
  await command(page, 'C', '45,20', '1.7');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sk-layer-Holes')).toContainText('2 shapes');
  await expect(page.getByTestId('sk-layer-of-1')).toHaveValue('Holes');
  await expect(holes).toHaveCount(2);
  // Both holes built (60 × 40 × 10 less two Ø3.4 holes), not the plate with only the first one.
  await expect(facts).toContainText('23.82 cm³ · watertight', { timeout: 60_000 });
  const volume = (await facts.innerText()).match(/([\d.]+) cm³/)![1];

  // Hidden: off the plan and out of the DXF, but the part is the same.
  await page.getByTestId('sk-layer-hide-Holes').check();
  await expect(holes).toHaveCount(0);
  expect(await dxf(page)).not.toContain('CIRCLE');
  await expect(facts).toContainText(`${volume} cm³`);
  await page.getByTestId('sk-layer-hide-Holes').uncheck();
  await expect(holes).toHaveCount(2);
  const file = await dxf(page);
  expect(file.match(/CIRCLE\r\n {2}8\r\nHOLES_HOLES\r\n/g)).toHaveLength(2);
  expect(file).toMatch(/POLYLINE\r\n {2}8\r\nOUTLINE\r\n/);

  // Locked: the plate cannot be picked to move it.
  await page.getByTestId('sk-layer-lock-Default').check();
  await page.keyboard.press('Escape');            // nothing chosen, so M starts by picking
  await command(page, 'M');
  await expect(page.getByTestId('sk-prompt')).toContainText('Move: click the shapes');
  const plate = (await page.locator('path.ws-sk-shape.add').boundingBox())!;
  await page.mouse.click(plate.x + 5, plate.y + 5);
  await expect(page.getByTestId('sk-msg')).toContainText('Nothing there');
  await page.keyboard.press('Escape');
  await expect(page.locator('path.ws-sk-shape.add.locked')).toHaveCount(1);

  // A layer added in the panel becomes the current one; typing afterwards still reaches the command line.
  await page.getByTestId('sk-layer-new').fill('Text');
  await page.getByTestId('sk-layer-new').press('Enter');
  await expect(page.getByTestId('sk-current-layer')).toHaveText('Text');
  await page.getByTestId('sk-layer-current-Holes').check();
  await expect(page.getByTestId('sk-current-layer')).toHaveText('Holes');
  await command(page, 'C', '30,30', '1');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sk-layer-Holes')).toContainText('3 shapes');

  // Kept with the part.
  await page.getByTestId('sk-done').click();
  await expect(page.getByTestId('part-editor')).toBeVisible();
  await page.getByTestId('open-sketch').click();
  await expect(page.getByTestId('sk-layer-Holes')).toContainText('3 shapes');
  await expect(page.getByTestId('sk-layer-lock-Default')).toBeChecked();
  await expect(page.getByTestId('sk-layer-Text')).toBeVisible();
  expect(errors).toEqual([]);
});
