import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Distribution board designer: the results must follow the design, and the sheet must leave the page.
const shots = process.env.SHOTS_DIR;
const editor = (page: Page) => page.getByTestId('circuit-editor');
const check = (page: Page, id: string) => editor(page).locator(`[data-check="${id}"]`);

test('home board: heat fails a breaker, auto-size fixes it, undo and reload keep the design', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/tools/board-designer');
  await expect(page.getByTestId('board-result')).toContainText('No failed checks', { timeout: 60_000 });
  if (shots) await page.screenshot({ path: `${shots}/board-home.png`, fullPage: true });

  // The geyser cable runs through the roof space: B20 on 2.5 mm² overloads the derated cable.
  await page.getByRole('button', { name: 'Geyser (150 L, 3 kW)', exact: true }).click();
  await expect(check(page, 'in-iz')).toHaveAttribute('data-level', 'ok');
  await editor(page).getByLabel('Rating In (A)').selectOption('20');
  await expect(check(page, 'in-iz')).toHaveAttribute('data-level', 'fail');
  await expect(page.getByTestId('board-result')).toContainText('1 failed check');
  await editor(page).getByRole('button', { name: 'Size breaker and cable for me' }).click();
  await expect(page.getByTestId('board-result')).toContainText('No failed checks');

  // A box can be cleared and typed in; undo takes the whole entry back.
  const length = editor(page).getByLabel('Length (m)');
  await length.fill('');
  await length.fill('120');
  await expect(check(page, 'vd')).toHaveAttribute('data-level', 'fail');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(check(page, 'vd')).toHaveAttribute('data-level', 'ok');

  await page.getByRole('button', { name: 'Add circuit' }).click();
  await editor(page).getByLabel('Circuit name').fill('Garden room');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Garden room', exact: true })).toBeVisible({ timeout: 60_000 });
});

test('three-phase workshop: selectivity, files and the printed schedule', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/tools/board-designer');
  await page.getByRole('button', { name: 'Example: three-phase workshop' }).click();
  await expect(page.getByTestId('board-result')).toContainText('No failed checks', { timeout: 60_000 });
  if (shots) await page.screenshot({ path: `${shots}/board-workshop.png`, fullPage: true });

  await page.getByLabel('Time-delayed (type S)').uncheck();
  await expect(page.locator('[data-check="selectivity"]')).toHaveAttribute('data-level', 'fail');
  await page.getByRole('button', { name: 'Undo' }).click();

  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save file' }).click();
  const path = await (await saving).path();
  expect(JSON.parse(readFileSync(path, 'utf8')).circuits).toHaveLength(6);
  await page.getByRole('button', { name: 'Example: family home' }).click();
  await page.getByLabel('Open a saved board design').setInputFiles({ name: 'mine.json', mimeType: 'application/json', buffer: readFileSync(path) });
  await expect(page.getByRole('button', { name: 'Compressor (4 kW)', exact: true })).toBeVisible();

  await page.addInitScript(() => { window.print = () => undefined; });
  await page.evaluate(() => { const open = window.open.bind(window); window.open = (...a) => { const w = open(...a); if (w) w.print = () => undefined; return w; }; });
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Print schedule' }).click();
  const sheet = await popup;
  await expect(sheet.getByRole('heading', { name: 'Distribution board: circuit schedule' })).toBeVisible();
  await expect(sheet.getByText('not a certificate')).toBeVisible();
  if (shots) await sheet.screenshot({ path: `${shots}/board-sheet.png`, fullPage: true });
});

test('phone: the page itself does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tools/board-designer');
  await expect(page.getByTestId('board-result')).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: `${shots}/board-phone.png` });
});
