import { test, expect, type Page } from '@playwright/test';

// EXTEND and JOIN on the drawing board: typed, clicked, undone, and built in 3D.

test.setTimeout(900_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};

test('drawing board: extend a line, join a trimmed circle into a D-shaped shaft hole', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop', { timeout: 240_000 });
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 300_000 });
  await page.getByTestId('new-project-name').fill('D shaft');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const shapes = page.getByTestId('sk-list').locator('li');
  const msg = page.getByTestId('sk-msg'), prompt = page.getByTestId('sk-prompt'), facts = page.getByTestId('sk-facts');

  // A 40 x 40 x 5 plate with a 20 mm circle, and a short line inside it that does not reach the circle.
  await page.getByTestId('sk-next-h').fill('5');
  await page.getByTestId('sk-next-h').press('Enter');
  await command(page, 'REC', '0,0', '@40,40', 'C', '20,20', '10', 'L', '18,26', '@4,0', '');
  await expect(shapes).toHaveCount(3);

  // Extend: the added piece shows under the pointer; a click adds it. The other end is typed.
  const line = page.locator('[data-shape] polyline.ws-sk-shape').last();
  await page.getByTestId('sk-tool-extend').click();
  // The plan stays still while the pointer moves over it, so a click lands where the drawing is seen.
  const plan = (await page.getByTestId('sk-plan').boundingBox())!;
  await page.mouse.move(plan.x + plan.width - 30, plan.y + 30);
  await expect(page.locator('.ws-sk-status')).toContainText('X 2');
  const box = (await line.boundingBox())!;
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await expect(page.getByTestId('sk-extend-ghost')).toHaveCount(1);
  expect(await page.getByTestId('sk-plan').boundingBox()).toEqual(plan);
  await page.screenshot({ path: test.info().outputPath('extend.png') });
  // A double-click extends once. Both presses are made before either is handled, so each has
  // the time it was pressed (as a real one has), however slow the redraw between them is.
  await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y)!;
    const presses = ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'].map((type) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }));
    for (const e of presses) el.dispatchEvent(e);
  }, [box.x + box.width - 2, box.y + box.height / 2]);
  await expect(msg).toHaveText('Extended by 6 mm.');
  await command(page, '18.5,26');
  await expect(msg).toHaveText('Extended by 6 mm.');

  // Trim the top off the circle, then join: a D-shaped hole again.
  await command(page, 'TR', '20,30');
  await expect(msg).toContainText('The shape is open now');
  await page.keyboard.press('Escape');
  await command(page, 'J', 'ALL');
  await expect(prompt).toContainText('2 picked');
  await command(page, '');
  await expect(msg).toContainText('Joined 2 shapes into one closed outline: it is inside another shape, so it is a hole.');
  await expect(shapes).toHaveCount(2);
  // Circle 314.159 mm2 less its top 44.730 = 269.430: 5 x (1600 - 269.430) = 6652.9 mm3.
  await expect(facts).toContainText('40 × 40 × 5 mm · 6.65 cm³ · watertight', { timeout: 180_000 });
  await page.screenshot({ path: test.info().outputPath('join.png') });
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(3);
  await page.keyboard.press('Control+y');
  await expect(shapes).toHaveCount(2);

  // Lines that do not meet are refused with the gap, and the picks stay.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await command(page, 'L', '60,0', '@10,0', '', 'L', '72,0', '@0,10', '');
  await command(page, 'J', 'ALL', '');
  await expect(msg).toContainText('2 mm apart');
  await expect(prompt).toContainText('2 picked');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(4);
  expect(errors).toEqual([]);
});
