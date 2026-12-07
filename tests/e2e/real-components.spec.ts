import { test, expect, type Page } from '@playwright/test';

// Real components beyond electronics: a consumer unit in the 3D Hardware Lab (checked with the
// electrical model) and the network lab's 3D equipment view (cables patched into real ports).
// Run with TEST_WEBGL=true.
test.describe.configure({ timeout: 600_000 });
const shots = process.env.HW_SHOTS_DIR;

async function placeAt(page: Page, position: RegExp, part: string) {
  await page.getByRole('tab', { name: 'Inspect' }).click();
  const back = page.getByRole('button', { name: '← All positions' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('button', { name: position }).click();
  await page.locator('.hw-place-list').getByRole('button', { name: part, exact: true }).click();
}

test('consumer unit: a B32 on 2.5 mm² is flagged as a fire risk; the right breaker passes', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  page.on('dialog', (d) => void d.accept());
  await page.goto('/hardware-lab');
  await page.evaluate(() => localStorage.removeItem('stembuild-hwlab-v1'));
  await page.goto('/hardware-lab?board=consumer-unit');
  await expect(page.locator('.hw-canvas')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.hw-board-pick select')).toHaveValue('consumer-unit');

  await placeAt(page, /^M1 Main switch/, 'Main switch, 2-pole 100 A');
  await placeAt(page, /^RCD1 RCD for ways 1–3/, 'RCD 2-pole 40 A, 30 mA, Type A');
  await placeAt(page, /^MCB1 Way 1/, 'Type B MCB 32 A');
  await placeAt(page, /^CCT1 Circuit 1 cable/, '2.5 mm² twin & earth cable');
  const way1 = page.locator('.hw-fn', { hasText: 'Way 1: Kitchen sockets' });
  await expect(way1).toContainText('Damaged');
  await expect(way1).toContainText('fire risk');

  // Swap the breaker the way a learner would: open the fitted MCB and choose a replacement.
  await page.getByRole('tab', { name: 'Inspect' }).click();
  const back = page.getByRole('button', { name: '← All positions' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('button', { name: /^MCB1 Way 1/ }).click();
  await page.locator('.hw-replace select').selectOption({ label: 'Type B MCB 20 A' });
  await expect(way1).toContainText('Working');
  await expect(way1).toContainText('Zs 0.91');
  if (shots) await page.screenshot({ path: `${shots}/consumer-unit.png` });
});

test('network lab in 3D: unplug a PC, patch it into a free switch port, and the goal passes again', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  page.on('dialog', (d) => void d.accept());
  await page.goto('/tools/network-lab');
  const goal = page.locator('.eq-issues li', { hasText: 'PC1 still pings the print server' });
  await expect(goal).toContainText('PASS');

  await page.getByRole('button', { name: '3D equipment' }).click();
  await expect(page.locator('.net3d canvas')).toBeVisible({ timeout: 120_000 });
  await page.locator('.net3d').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => Boolean((document.querySelector('.net3d-stage') as HTMLElement & { netScene?: unknown })?.netScene));
  await page.waitForTimeout(800);
  const port = (dev: string, iface: string) => page.evaluate(([d, i]) => (document.querySelector('.net3d-stage') as HTMLElement & { netScene: { portPoint: (a: string, b: string) => { x: number; y: number } | null } }).netScene.portPoint(d, i), [dev, iface]);

  // Unplug PC1 (clicking a patched port offers to unplug it).
  let p = await port('pc1', 'eth0');
  await page.mouse.click(p!.x, p!.y);
  await expect(goal).toContainText('TODO');

  // Patch PC1 eth0 into switch port p4.
  p = await port('pc1', 'eth0');
  await page.mouse.click(p!.x, p!.y);
  const q = await port('sw1', 'p4');
  await page.mouse.click(q!.x, q!.y);
  await expect(goal).toContainText('PASS');
  if (shots) await page.screenshot({ path: `${shots}/network-3d.png` });
});
