import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { powerOnAndHome, sendToPrinter, slice, status } from './printer-helpers';

// Print anything, in colour: a name plate made of a box and 3D text in a second colour (multi-colour
// with tool changes), then the same plate with a colour change by height (the printer pauses for the
// spool swap); size and fit; and the AI designer answering clearly when it is switched off.

test.setTimeout(900_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `colour-${name}.png`) }); };

async function freshProject(page: Page, name: string) {
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill(name);
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('workshop')).toBeVisible();
}

test('name plate: 3D text in a second colour prints with tool changes; a colour change by height pauses for the swap', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'Name plate');
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  const result = page.getByTestId('part-result');
  await expect(result).toContainText('watertight', { timeout: 60_000 });

  // The AI designer is offered on a blank part, and says clearly when the server has it switched off.
  await expect(page.getByTestId('ai-designer')).toHaveAttribute('open', '');
  await page.getByTestId('ai-description').fill('A phone stand for a phone 10 mm thick');
  await page.getByTestId('ai-design').click();
  await expect(page.getByTestId('ai-result')).toContainText(/switched off|could not be reached/, { timeout: 90_000 });

  // White plate 60 × 20 × 3 mm with red raised text on top.
  await page.getByTestId('part-name').fill('Name plate');
  const plate = page.locator('[data-testid^="feature-"]').first();
  await plate.getByLabel('Size L').fill('60');
  await plate.getByLabel('Size W').fill('20');
  await plate.getByLabel('Size H').fill('3');
  await page.getByTestId('part-colour').getByRole('button', { name: 'White' }).click();
  await page.getByTestId('add-text').click();
  await page.getByTestId('text-value').fill('ADA');
  await page.getByTestId('text-size').fill('10');
  await page.getByTestId('import-add').click();
  const text = page.locator('[data-testid^="feature-"]').last();
  await expect(text).toContainText('Text “ADA”');
  await text.getByLabel('Position x').fill('8');
  await text.getByLabel('Position y').fill('5');
  await text.getByLabel('Position z').fill('3');
  await text.locator('[data-testid$="-h"]').fill('1.2');
  await text.getByRole('group', { name: 'Colour' }).getByRole('button', { name: 'Red' }).click();
  await expect(page.getByTestId('colour-regions')).toContainText('2 colours', { timeout: 60_000 });
  await expect(page.getByTestId('colour-regions')).toContainText('White');
  await expect(page.getByTestId('colour-regions')).toContainText('Red');
  await shot(page, '1-designer');
  await page.getByTestId('save-part').click();

  // Multi-colour print: two spools, tool changes, a purge tower.
  await page.getByRole('tab', { name: '3D print' }).click();
  await expect(page.getByTestId('printer-canvas')).toBeVisible();
  await powerOnAndHome(page);
  await slice(page, 'Name plate (rev 1)');
  await expect(page.getByTestId('slice-colours')).toContainText(/White [\d.]+ g/);
  await expect(page.getByTestId('slice-colours')).toContainText(/tool changes/);
  await sendToPrinter(page);
  await expect(page.getByTestId('machine-spools')).toContainText('2 colours');
  await page.getByTestId('playback').selectOption('3000');
  await page.getByTestId('start-print').click();
  await expect(status(page)).toHaveAttribute('data-state', 'done', { timeout: 400_000 });
  await shot(page, '2-two-colour-print');

  // Colour change by height on a one-colour version: the printer stops at 2 mm for the next spool.
  // A plain one-colour block, so the height change applies.
  await page.getByRole('tab', { name: 'Assemble' }).click();
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  await expect(result).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('part-name').fill('Striped block');
  const b = page.locator('[data-testid^="feature-"]').first();
  await b.getByLabel('Size H').fill('4');
  await page.getByTestId('save-part').click();
  await page.getByRole('tab', { name: '3D print' }).click();
  await page.getByTestId('add-colour-change').click();
  await page.getByTestId('colour-change-z-0').fill('2');
  await page.getByTestId('colour-change-colour-0').getByRole('button', { name: 'Blue' }).click();
  await slice(page, 'Striped block (rev 1)');
  await expect(page.getByTestId('slice-colours')).toContainText('1 pauses to swap spools');
  await sendToPrinter(page);
  await page.getByTestId('playback').selectOption('3000');
  await page.getByTestId('start-print').click();
  await expect(page.getByTestId('machine-colour-change')).toContainText('load the Blue filament', { timeout: 300_000 });
  await expect(status(page)).toHaveAttribute('data-state', 'paused');
  await shot(page, '3-colour-change-pause');
  await page.getByTestId('resume').click();
  await expect(status(page)).toHaveAttribute('data-state', 'done', { timeout: 400_000 });
  await shot(page, '4-striped');
  expect(errors).toEqual([]);
});

test('size and fit: a part too big for the printer is scaled to fit or cut into pieces', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'Big sign');
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 60_000 });
  const box = page.locator('[data-testid^="feature-"]').first();
  await box.getByLabel('Size L').fill('500');
  await box.getByLabel('Size W').fill('100');
  await expect(page.getByTestId('size-fit')).toHaveAttribute('open', '', { timeout: 60_000 });
  await expect(page.getByTestId('fit-verdict')).toContainText('is bigger than this printer');
  await page.getByTestId('split-part').click();
  await expect(page.getByTestId('workshop-console')).toContainText('cut into 2 pieces');
  await expect(page.getByTestId('fit-verdict')).toContainText('Fits', { timeout: 60_000 });
  await shot(page, '5-split');
  // The pieces are already put together in the assembly, the second glued to the first.
  const tree = page.getByTestId('workshop-library');
  await expect(tree).toContainText('New part (piece 1 of 2)');
  await expect(tree).toContainText('New part (piece 2 of 2)');
  await tree.getByRole('button', { name: /^New part \(piece 2 of 2\)( ⚠)?$/ }).click();
  await expect(page.getByTestId('joint-panel')).toContainText('Fixed to New part (piece 1 of 2)');
  await shot(page, '6-pieces-assembled');
  await page.getByRole('tab', { name: 'Design part' }).click();
  // Scaling: the first piece (250 × 100 × 5 mm) at 50 %. It fits now, so Size and fit starts folded.
  const sizeFit = page.getByTestId('size-fit');
  if ((await sizeFit.getAttribute('open')) === null) await sizeFit.locator('summary').click();
  await page.getByTestId('part-scale').fill('50');
  await expect(page.getByTestId('part-result')).toContainText('125.0 × 50.0 × 2.5 mm', { timeout: 60_000 });
  expect(errors).toEqual([]);
});
