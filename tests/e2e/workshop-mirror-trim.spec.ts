import { test, expect, type Page } from '@playwright/test';

// MIRROR and TRIM on the drawing board: typed, clicked, undone, and built in 3D.

test.setTimeout(900_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};

test('drawing board: mirror holes across a plate, trim a circle, undo each', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop', { timeout: 240_000 });
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('new-project-name').fill('Mirror plate');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const shapes = page.getByTestId('sk-list').locator('li');
  const msg = page.getByTestId('sk-msg'), prompt = page.getByTestId('sk-prompt'), facts = page.getByTestId('sk-facts');

  // The 60 × 40 plate with one hole; mirrored twice it has four.
  await page.getByTestId('sk-next-h').fill('3');
  await page.getByTestId('sk-next-h').press('Enter');
  await command(page, 'REC', '0,0', '@60,40', 'C', '5,5', '1.5');
  await expect(shapes).toHaveCount(2);
  await shapes.nth(1).click();
  await command(page, 'MI', '30,0', '@10<90');
  await expect(prompt).toContainText('Erase the originals?');
  await expect(page.getByTestId('sk-mirror-ghost')).toHaveCount(1);
  await command(page, '');
  await expect(msg).toContainText('Mirrored 1 shape; the originals stay');
  await expect(shapes).toHaveCount(3);
  // Both holes picked with clicks on the plan, then mirrored upwards.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await command(page, 'MI');
  await page.locator('.ws-sk-shape.cut').nth(0).click();
  await page.locator('.ws-sk-shape.cut').nth(1).click();
  await expect(prompt).toContainText('2 picked');
  await command(page, '', '0,20', '@10,0', 'N');
  await expect(shapes).toHaveCount(5);
  await expect(facts).toContainText('60 × 40 × 3 mm · 7.11 cm³ · watertight', { timeout: 120_000 });
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(3);
  await page.keyboard.press('Control+y');
  await expect(shapes).toHaveCount(5);

  // Esc on the question leaves the drawing alone.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await shapes.nth(1).click();
  await command(page, 'MI', '0,0', '10,0');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(5);

  // A circle beside the plate with a line across it: the piece under the pointer shows in red, a click removes it.
  await command(page, 'C', '100,20', '10', 'L', '80,20', '@40,0', '');
  await expect(shapes).toHaveCount(7);
  const circle = page.locator('[data-shape] path.ws-sk-shape.add').last();
  const box = (await circle.boundingBox())!;
  await page.getByTestId('sk-tool-trim').click();
  await page.mouse.move(box.x + box.width / 2, box.y + 1);
  await expect(page.getByTestId('sk-trim-ghost')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('trim.png') });
  await page.mouse.click(box.x + box.width / 2, box.y + 1);
  await expect(msg).toContainText('Trimmed. The shape is open now');
  await expect(shapes.nth(5)).toContainText('Arc');
  // The line has crossings only at the arc's ends now: its right end is trimmed off by typing a point on it.
  await command(page, '115,20');
  await expect(msg).toHaveText('Trimmed.');
  await expect(shapes).toHaveCount(7);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(shapes.nth(5)).toContainText('Circle');
  // Nothing under the pointer: said plainly, nothing changed.
  await command(page, '300,300');
  await expect(msg).toContainText('Nothing there');
  await page.keyboard.press('Escape');
  await expect(prompt).toContainText('Type a command');
  await expect(shapes).toHaveCount(7);
  expect(errors).toEqual([]);
});
