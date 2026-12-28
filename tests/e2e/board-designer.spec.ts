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
  expect(JSON.parse(readFileSync(path, 'utf8')).boards[0].circuits).toHaveLength(6);
  await page.getByRole('button', { name: 'Example: family home' }).click();
  await page.getByLabel('Open a saved board design').setInputFiles({ name: 'mine.json', mimeType: 'application/json', buffer: readFileSync(path) });
  await expect(page.getByRole('button', { name: 'Compressor (4 kW)', exact: true })).toBeVisible();

  await page.addInitScript(() => { window.print = () => undefined; });
  await page.evaluate(() => { const open = window.open.bind(window); window.open = (...a) => { const w = open(...a); if (w) w.print = () => undefined; return w; }; });
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Print schedule' }).click();
  const sheet = await popup;
  await expect(sheet.getByRole('heading', { name: 'Main board: circuit schedule' })).toBeVisible();
  await expect(sheet.getByText('not a certificate')).toBeVisible();
  if (shots) await sheet.screenshot({ path: `${shots}/board-sheet.png`, fullPage: true });
});

test('home with a garage: the armoured sub-main ties the two boards together', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/tools/board-designer');
  await page.getByRole('button', { name: 'Example: home and garage sub-board' }).click();
  await expect(page.getByTestId('board-result')).toContainText('No failed checks', { timeout: 60_000 });
  const boards = page.getByRole('navigation', { name: 'Boards' });

  // The sub-main is an ordinary way on the main board, but its load comes from the garage.
  await page.getByRole('button', { name: /garage workshop/i }).last().click();
  await expect(editor(page).getByLabel('Cable type')).toHaveValue('SWA');
  await expect(editor(page).getByLabel('Hottest ground (°C)')).toBeVisible();
  await expect(editor(page).getByLabel('Load type')).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/board-submain.png`, fullPage: true });

  await editor(page).getByRole('button', { name: 'Open Garage workshop' }).click();
  await expect(page.getByTestId('fed-from')).toContainText('through a 40 A breaker');
  if (shots) await page.screenshot({ path: `${shots}/board-garage.png`, fullPage: true });

  // Making the cable longer on the main board fails a circuit in the garage.
  await page.getByTestId('fed-from').getByRole('button').click();
  await editor(page).getByLabel('Length (m)').fill('130');
  await expect(page.getByTestId('board-result')).not.toContainText('No failed checks');
  await boards.getByRole('button', { name: /^Garage workshop/ }).click();
  await page.getByRole('button', { name: 'Workshop lighting', exact: true }).click();
  await expect(check(page, 'vd')).toHaveAttribute('data-level', 'fail');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('board-result')).toContainText('No failed checks');

  // A new sub-board from the garage; removing its sub-main removes it, and undo brings it back.
  await boards.getByRole('button', { name: 'Add sub-board from Garage workshop' }).click();
  await expect(boards.getByRole('button', { name: /^Sub-board 2/ })).toBeVisible();
  await editor(page).getByRole('button', { name: /^(Remove|Delete)/ }).click();
  await expect(boards.getByRole('button', { name: /^Sub-board 2/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(boards.getByRole('button', { name: /^Sub-board 2/ })).toBeVisible();

  await page.evaluate(() => { const open = window.open.bind(window); window.open = (...a) => { const w = open(...a); if (w) w.print = () => undefined; return w; }; });
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Print schedule' }).click();
  const sheet = await popup;
  await expect(sheet.getByRole('heading', { name: /: circuit schedule$/ })).toHaveCount(3);
  if (shots) await sheet.screenshot({ path: `${shots}/board-submain-sheet.png`, fullPage: true });
});

test('phone: the page itself does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tools/board-designer');
  await expect(page.getByTestId('board-result')).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: `${shots}/board-phone.png` });
});
