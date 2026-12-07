import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// AutoCAD-style tools on the ready-made model house: show only the floor (isolate), measure across it
// (and read the real size at 1:50), ungroup and regroup the roof, and make a 2D drawing of a wall.
test.setTimeout(600_000);
const shots = process.env.HW_SHOTS_DIR;

const project = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-workshop-project-v1') ?? '{}'));
async function clickAt(page: Page, bodyId: string, p: [number, number, number]) {
  const vp = page.getByTestId('workshop-viewport');
  await vp.scrollIntoViewIfNeeded();
  const box = (await vp.boundingBox())!;
  const at = await vp.evaluate((el, a) => (el as HTMLElement & { wsTest?: { screenOf: (id: string, p: number[]) => { x: number; y: number } | null } }).wsTest?.screenOf(a.id, a.p) ?? null, { id: bodyId, p });
  expect(at).not.toBeNull();
  expect(at!.x > box.x + 5 && at!.x < box.x + box.width - 5 && at!.y > box.y + 5 && at!.y < box.y + box.height - 5, `point ${p} (${Math.round(at!.x)}, ${Math.round(at!.y)}) is inside the 3D view ${JSON.stringify(box)}`).toBe(true);
  await page.mouse.click(at!.x, at!.y);
}

test('isolate, measure, ungroup/regroup and a 2D drawing on the model house', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await page.getByTestId('open-house').click({ timeout: 180_000 });
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (10)', { timeout: 120_000 });
  const p = await project(page);
  const id = (name: string) => p.bodies.find((b: { name: string }) => b.name === name).id as string;
  await page.waitForTimeout(5000);   // let the parts build

  // Show only the floor slab, so its top can be clicked.
  const groups = page.getByTestId('group-tools');
  await groups.locator('summary').click();
  await groups.getByTestId('tick-Floor slab').check();
  await groups.getByTestId('isolate').click();
  await expect(groups).toContainText('Front wall · hidden');

  // Measure 60 mm across the middle of the floor; at 1:50 that is 3 m.
  const m = page.getByTestId('measure-tool');
  await m.locator('summary').click();
  await m.getByTestId('measure-start').click();
  await clickAt(page, id('Floor slab'), [70, 75, 3]);
  await expect(m.getByTestId('measure-step')).toContainText('2. Click the second point');
  await clickAt(page, id('Floor slab'), [130, 75, 3]);
  const result = m.getByTestId('measure-result');
  await expect(result).toContainText(/(59\.\d|60(\.\d)?) mm straight/);
  await expect(result).toContainText(/along X (59\.\d|60(\.\d)?) · Y 0(\.\d)? · Z 0(\.\d)? mm/);
  await m.getByTestId('measure-scale').fill('50');
  await expect(m.getByTestId('measure-real')).toContainText(/3(\.0\d?)? m/);
  if (shots) await page.screenshot({ path: path.join(shots, 'measure-1.png') });
  await groups.getByTestId('show-all').click();

  // Ungroup the roof from the floor, then group it again.
  await groups.getByTestId('tick-Gable roof').check();
  await groups.getByTestId('ungroup').click();
  await expect(page.getByTestId('workshop-console')).toContainText('Ungrouped: 1 glue joint between the ticked parts removed');
  await expect.poll(async () => (await project(page)).joints.length).toBe(8);
  await groups.getByTestId('group').click();
  await expect(page.getByTestId('workshop-console')).toContainText('Grouped Gable roof with Floor slab');
  await expect.poll(async () => (await project(page)).joints.length).toBe(9);

  // A 2D drawing of the front wall opens on an A4 sheet.
  await page.getByTestId('workshop-library').getByRole('button', { name: 'Front wall', exact: true }).click();
  const [sheet] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('make-drawing').click()]);
  await expect(sheet.locator('svg text', { hasText: /^FRONT$/ })).toHaveCount(1);
  await expect(sheet.locator('svg')).toContainText('Front wall');
  await expect(page.getByTestId('workshop-console')).toContainText('2D drawing of Front wall made at 1:2: 200 × 4 × 60 mm overall');
  if (shots) await sheet.screenshot({ path: path.join(shots, 'drawing-1.png') });
  expect((await project(page)).revisions.some((r: { note: string }) => r.note === 'Drawing made of Front wall')).toBe(true);
  expect(errors).toEqual([]);
});
