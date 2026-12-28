import { test, expect, type Page } from '@playwright/test';

// AutoCAD-style tools on the drawing board, typed as in AutoCAD: STRETCH (S), measuring (DI, AA), BREAK (BR),
// EXPLODE (X) and ZOOM (Z, E). The 3D solid keeps building beside the plan throughout.

test.setTimeout(180_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};

test('drawing board: stretch a plate, measure it, break a line and explode the plate', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('new-project-name').fill('AutoCAD tools');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const shapes = page.getByTestId('sk-list').locator('li');
  const msg = page.getByTestId('sk-msg');
  for (const t of ['stretch', 'break', 'explode', 'dist', 'area']) await expect(page.getByTestId(`sk-tool-${t}`)).toBeVisible();

  // A 60 × 40 plate, stretched 20 mm to the right by a window round its right side.
  await command(page, 'REC', '0,0', '60,40');
  await command(page, 'S', '50,-5', '70,45', '60,0');
  await expect(page.getByTestId('sk-prompt')).toContainText('Second point');
  await command(page, '@20,0');
  await expect(msg).toContainText('Stretched 1 shape by 20, 0 mm');
  await expect(shapes).toHaveCount(1);
  await expect(page.getByTestId('sk-facts')).toContainText('80 × 40', { timeout: 60_000 });
  await expect(page.getByTestId('sk-facts')).toContainText('watertight', { timeout: 60_000 });

  // Measured: nothing is added to the drawing.
  await command(page, 'DI', '0,0', '80,40');
  await expect(msg).toContainText('Distance 89.44 mm · ΔX 80.00 · ΔY 40.00 · angle 26.57°');
  await expect(page.getByTestId('sk-measure-ghost')).toBeVisible();
  await page.keyboard.press('Escape');
  await command(page, 'AA', '0,0', '80,0', '80,40', '0,40', '');
  await expect(msg).toContainText('Area 3200.00 mm² (32.00 cm²) · perimeter 240.00 mm');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(1);

  // A line broken: the 30 mm between the two points goes, two lines are left.
  await command(page, 'L', '0,60', '100,60', '');
  await expect(shapes).toHaveCount(2);
  await command(page, 'BR', '30,60', '60,60');
  await expect(msg).toContainText('the piece between the two points is gone');
  await expect(shapes).toHaveCount(3);
  await page.keyboard.press('Escape');

  // The plate exploded into its four edges (a warning: no longer solid); undo brings the plate back.
  // Chosen by a click on its row's menu: the first click only chooses the shape, so the typed X is not lost in the menu.
  await page.keyboard.press('Escape');
  await expect(shapes.first()).not.toHaveClass(/sel/);
  await page.getByTestId('sk-op-0').click();
  await expect(shapes.first()).toHaveClass(/sel/);
  await command(page, 'X');
  await expect(msg).toContainText('Exploded 1 shape into 4 pieces');
  await expect(shapes).toHaveCount(6);
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(3);

  // Z, E: the whole plan in view.
  await command(page, 'Z', 'E');
  await expect(page.getByTestId('sk-prompt')).toContainText('Type a command');
  expect(errors).toEqual([]);
});

test('drawing board: an ellipse hole, a hatch round it and a text label with spaces', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('new-project-name').fill('Label plate');
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  const shapes = page.getByTestId('sk-list').locator('li');
  const msg = page.getByTestId('sk-msg');

  await command(page, 'REC', '0,0', '80,50');
  await command(page, 'EL', '40,30', '@15<0', '8');
  await expect(msg).toContainText('Ellipse 30 × 16 mm');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(2);
  await expect(page.getByTestId('sk-facts')).toContainText('watertight', { timeout: 60_000 });

  // Hatched lines on the plate (clicked near its corner, away from the hole), drawing only.
  await command(page, 'H');
  // 10% in from the plate's left edge and 20% up from its bottom: (8, 10) mm, well clear of the ellipse.
  const plate = (await page.locator('[data-shape]').first().boundingBox())!;
  await page.mouse.click(plate.x + plate.width * 0.1, plate.y + plate.height * 0.8);
  await expect(msg).toContainText('Hatched: lines');
  await expect(page.locator('[data-hatch] line').first()).toBeAttached();
  await page.keyboard.press('Escape');

  // A text label: the words keep their spaces, and can be changed in the list.
  await command(page, 'T', '5,5', '4', '', 'ESP32 WEATHER');
  await expect(msg).toContainText('Text placed: 4 mm capitals');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(3);
  await expect(page.getByTestId('sk-text-2')).toHaveValue('ESP32 WEATHER');
  await page.getByTestId('sk-text-2').fill('ESP32 STATION');
  await expect(page.getByTestId('sk-text-2')).toHaveValue('ESP32 STATION');
  await expect(page.getByTestId('sk-facts')).toContainText('watertight', { timeout: 60_000 });
  expect(errors).toEqual([]);
});
