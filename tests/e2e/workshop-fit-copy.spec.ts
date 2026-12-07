import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// AutoCAD-like assembly: place a floor slab and a wall from the building parts, fit the wall onto the
// slab by clicking a face on each, then lay a row of copies of the wall.

test.setTimeout(300_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `fit-${name}.png`) }); };

async function place(page: Page, template: string) {
  await page.getByRole('button', { name: `Design ${template}` }).click();
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('save-part').click();
  await page.getByTestId('place-part').click();
  await expect(page.getByTestId('body-properties')).toBeVisible();
}
const project = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-workshop-project-v1') ?? '{}'));
async function clickFace(page: Page, bodyId: string, p: [number, number, number]) {
  const at = await page.getByTestId('workshop-viewport').evaluate((el, a) => {
    const host = (el.querySelector('canvas')?.parentElement ?? el) as HTMLElement & { wsTest?: { screenOf: (id: string, p: number[]) => { x: number; y: number } | null } };
    return host.wsTest?.screenOf(a.id, a.p) ?? null;
  }, { id: bodyId, p });
  expect(at).not.toBeNull();
  await page.mouse.click(at!.x, at!.y);
}

test('fit a wall onto a floor slab by its faces, then copy it in a row', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill('Little house');
  await page.getByTestId('create-project').click();

  await place(page, 'Floor slab');
  await place(page, 'Plain wall');
  await expect.poll(async () => (await project(page)).bodies?.length).toBe(2);
  const [slab, wall] = (await project(page)).bodies as { id: string; t: { pos: number[] } }[];

  // Fit: the wall's top face flush against the slab's top face (it turns over and sits on the slab, centred).
  const fit = page.getByTestId('fit-faces');
  await fit.getByTestId('fit-start').click();
  await expect(page.getByTestId('fit-step')).toContainText('1. Click a face on the part to move');
  await clickFace(page, wall.id, [75, 2, 60]);
  await expect(page.getByTestId('fit-step')).toContainText('Moving: Wall');
  await clickFace(page, slab.id, [100, 75, 3]);
  await expect(page.getByTestId('workshop-console')).toContainText('Wall fitted flush against Floor slab, centred, and glued there', { timeout: 30_000 });
  const after = await project(page);
  const moved = after.bodies.find((b: { id: string }) => b.id === wall.id);
  // Turned over (180° about a horizontal axis) and now standing on the slab's top (z = 3) from above it.
  expect(Math.abs(moved.t.pos[2] - 63)).toBeLessThan(0.01);
  expect(after.joints.some((j: { child: string; parent: string; type: string }) => j.child === wall.id && j.parent === slab.id && j.type === 'fixed')).toBe(true);
  await shot(page, '1-fitted');

  // Copy: two more walls in a row, 20 mm apart along Y.
  await page.getByTestId('workshop-library').getByRole('button', { name: 'Wall', exact: true }).click().catch(() => undefined);
  const copies = page.getByTestId('copy-tools');
  await copies.locator('summary').click();
  await copies.getByTestId('array-count').fill('2');
  await copies.getByTestId('array-step-x').fill('0');
  await copies.getByTestId('array-step-y').fill('20');
  await copies.getByTestId('array-row').click();
  await expect(page.getByTestId('workshop-console')).toContainText('2 copies of Wall in a row, 20.0 mm apart');
  await expect.poll(async () => (await project(page)).bodies.length).toBe(4);
  await shot(page, '2-copies');
  expect(errors).toEqual([]);
});
