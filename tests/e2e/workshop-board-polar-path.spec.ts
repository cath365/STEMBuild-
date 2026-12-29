import { test, expect, type Page, type Locator } from '@playwright/test';

// Polar tracking (F10) and the path array (AR, then PA) on the drawing board, used with the pointer as in
// AutoCAD. Positions on the plan are found from a reference shape drawn at known millimetres, so the test
// does not depend on the zoom or the window size.

test.setTimeout(180_000);

const command = async (page: Page, ...lines: string[]) => {
  for (const l of lines) { if (l) await page.keyboard.type(l); await page.keyboard.press('Enter'); }
};

async function openBoard(page: Page, name: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await expect(page.getByTestId('new-project-name')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('new-project-name').fill(name);
  await page.getByTestId('create-project').click();
  await page.getByTestId('open-draw').click();
  return errors;
}

/** Screen position of a point in mm, from an element drawn over the box (x0,y0)-(x1,y1) in mm (y up on the plan). */
async function mapper(el: Locator, x0: number, y0: number, x1: number, y1: number) {
  const b = (await el.boundingBox())!;
  return (x: number, y: number) => ({ x: b.x + ((x - x0) / (x1 - x0)) * b.width, y: b.y + b.height - ((y - y0) / (y1 - y0)) * b.height });
}
const deg = (a: number) => (a * Math.PI) / 180;

test('drawing board: polar tracking pulls the pointer onto 45° (then 60°), and only when it is close', async ({ page }) => {
  const errors = await openBoard(page, 'Polar tracking');
  const shapes = page.getByTestId('sk-list').locator('li');
  const polar = page.getByTestId('sk-polar');

  // A 100 × 100 plate to find millimetres on the screen by.
  await command(page, 'REC', '0,0', '100,100');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(1);
  const at = await mapper(page.locator('[data-shape] > path').first(), 0, 0, 100, 100);

  // F10 turns polar tracking on (the Angle menu says so, and offers the increment); F3 turns object snaps
  // off, so only polar tracking moves the pointer.
  await page.keyboard.press('F10');
  await expect(page.getByTestId('sk-snap')).toHaveValue('polar');
  await expect(page.getByTestId('sk-polar-inc')).toHaveValue('45');
  await page.keyboard.press('F3');
  await expect(page.getByTestId('sk-osnap')).not.toBeChecked();

  await command(page, 'L', '20,20');
  // 22° from the first point: no tracking angle near it (45° steps), so no tracking ray.
  let p = at(20 + 30 * Math.cos(deg(22)), 20 + 30 * Math.sin(deg(22)));
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await expect(polar).toHaveCount(0);
  // 48°, about 30 mm out: pulled onto the 45° ray, 30 mm on the grid.
  p = at(20 + 30.4 * Math.cos(deg(48)), 20 + 30.4 * Math.sin(deg(48)));
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await expect(polar).toBeVisible();
  await expect(polar).toHaveAttribute('data-ang', '45');
  await expect(polar).toContainText('Polar: 30.00 < 45°');
  await page.mouse.click(p.x, p.y);
  await command(page, '');
  await expect(shapes).toHaveCount(2);
  // The line drawn is 30 mm long: on the ray, not where the pointer was (that would be 30.4 at 48°).
  await expect(page.locator('[data-shape]').filter({ hasNot: page.locator('path') }).first()).toHaveText('30');

  // Every 30°: a pointer at 58° is pulled onto 60°.
  await page.getByTestId('sk-polar-inc').selectOption('30');
  await page.getByTestId('sk-polar-inc').evaluate((e) => (e as HTMLElement).blur());
  await command(page, 'L', '20,20');
  p = at(20 + 25 * Math.cos(deg(58)), 20 + 25 * Math.sin(deg(58)));
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await expect(polar).toHaveAttribute('data-ang', '60');
  await expect(polar).toContainText('< 60°');

  // F10 again: back to the 15° steps, and no tracking ray.
  await page.keyboard.press('F10');
  await expect(page.getByTestId('sk-snap')).toHaveValue('angle');
  await page.mouse.move(p.x + 3, p.y + 3, { steps: 2 });
  await expect(polar).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('drawing board: a path array puts 5 holes evenly along an L-shaped path', async ({ page }) => {
  const errors = await openBoard(page, 'Path array');
  const shapes = page.getByTestId('sk-list').locator('li');
  const msg = page.getByTestId('sk-msg');
  const prompt = page.getByTestId('sk-prompt');

  // A Ø6 circle at the start of an open polyline 120 mm long (60 across, 60 up).
  await command(page, 'C', '10,10', '3');
  await page.keyboard.press('Escape');
  await command(page, 'PL', '10,10', '70,10', '70,70', '');
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(2);
  const at = await mapper(page.locator('[data-shape] > polyline').first(), 10, 10, 70, 70);

  // The circle chosen in the list, then AR: it starts already picked.
  await page.getByTestId('sk-op-0').click();
  await expect(shapes.first()).toHaveClass(/sel/);
  await command(page, 'AR');
  await expect(prompt).toContainText('PA for copies along a path');
  await command(page, 'PA');
  await expect(prompt).toContainText('Path to copy along');
  // A click on the path's first edge picks it.
  const e = at(40, 10);
  await page.mouse.click(e.x, e.y);
  await expect(prompt).toContainText('How many in all along the path');
  await expect(prompt).toContainText('A turns them with the path');
  await command(page, 'A');
  await expect(prompt).toContainText('The copies turn with the path');
  await command(page, 'A');
  await expect(prompt).toContainText('The copies stay upright');
  await command(page, '5');
  await expect(msg).toContainText('Array made: 5 along the path, 4 new shapes');
  await expect(shapes).toHaveCount(6);

  // Every 30 mm along the path: the corners and ends included.
  const centres = await page.locator('[data-shape] > path').evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }));
  expect(centres).toHaveLength(5);
  for (const [x, y] of [[10, 10], [40, 10], [70, 10], [70, 40], [70, 70]]) {
    const want = at(x, y);
    expect(centres.some((c) => Math.abs(c.x - want.x) < 2 && Math.abs(c.y - want.y) < 2), `a hole at ${x}, ${y}`).toBe(true);
  }

  // One undo takes the whole array away.
  await page.keyboard.press('Control+z');
  await expect(shapes).toHaveCount(2);
  expect(errors).toEqual([]);
});
