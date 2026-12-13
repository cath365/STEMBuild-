import { test, expect, type Page } from '@playwright/test';

// CHAMFER and ARRAY on the drawing board: typed, clicked, undone, and built in 3D.

test.setTimeout(900_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};

test('drawing board: a chamfered plate with a grid of holes and a bolt circle', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop', { timeout: 300_000 });
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 300_000 });
  await page.getByTestId('new-project-name').fill('Chamfered plate');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const shapes = page.getByTestId('sk-list').locator('li');
  const msg = page.getByTestId('sk-msg'), prompt = page.getByTestId('sk-prompt'), facts = page.getByTestId('sk-facts');
  await page.getByTestId('sk-next-h').fill('5');
  await page.getByTestId('sk-next-h').press('Enter');

  // An 80 x 60 plate; every corner cut 5 mm with one click on its edge.
  await command(page, 'REC', '0,0', '@80,60', 'CHA', '5', 'P');
  await expect(prompt).toContainText('Chamfer 5 mm on every corner');
  const plate = (await page.locator('[data-shape] .ws-sk-shape').first().boundingBox())!;
  await page.mouse.click(plate.x + plate.width / 2, plate.y + plate.height / 4);
  await expect(facts).toContainText('80 × 60 × 5 mm · 23.75 cm³ · watertight', { timeout: 180_000 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(facts).toContainText('24.00 cm³', { timeout: 180_000 });
  await page.keyboard.press('Control+y');
  await expect(facts).toContainText('23.75 cm³', { timeout: 180_000 });

  // A corner hole, 2 across and 2 up: chosen in the list, then AR.
  await command(page, 'C', '10,10', '2');
  await expect(shapes).toHaveCount(2);
  await shapes.nth(1).click();
  await command(page, 'AR', '2x2', '60,40');
  await expect(msg).toContainText('Array made: 2 across and 2 up, 3 new shapes');
  await expect(shapes).toHaveCount(5);
  // A bolt circle: one hole, 6 in all round the middle.
  await command(page, 'C', '55,30', '2');
  await expect(shapes).toHaveCount(6);
  await shapes.nth(5).click();
  await command(page, 'AR', 'P', '40,30');
  await expect(prompt).toContainText('How many in all');
  await command(page, '6');
  await expect(msg).toContainText('Array made: 6 round 40, 30, 5 new shapes');
  await expect(shapes).toHaveCount(11);
  // 4750 mm2 less 10 holes of 12.566 = 4624.3 x 5 = 23.12 cm3.
  await expect(facts).toContainText('23.12 cm³ · watertight', { timeout: 180_000 });
  await page.screenshot({ path: test.info().outputPath('array.png') });
  // Every tool button is inside the window, also in a narrower one.
  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 720 });
    const right = await page.locator('.ws-sk-tools button, [aria-label="Close without saving"], .ws-sk-side').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().right)));
    expect(right).toBeLessThanOrEqual(width);
    expect((await page.getByTestId('sk-plan').boundingBox())!.height).toBeGreaterThan(200);
    await page.screenshot({ path: test.info().outputPath(`tools-${width}.png`) });
  }
  await page.setViewportSize({ width: 1280, height: 720 });

  // One undo takes the whole array away.
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(6);
  await page.keyboard.press('Control+y');
  await expect(shapes).toHaveCount(11);
  expect(errors).toEqual([]);
});
