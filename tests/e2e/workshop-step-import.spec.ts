import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// Phase 2 step 5: STEP files from CAD programs open in the part editor at the right size, body by body, can
// be cut like any other shape, survive a reload and slice for printing. The files are the STEP reader's samples.

test.setTimeout(600_000);
const sample = (p: string) => path.join('node_modules/occt-import-js/test/testfiles', p);

async function freshProject(page: Page, name: string) {
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill(name);
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('workshop')).toBeVisible();
}

async function blankPart(page: Page, name: string) {
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('part-name').fill(name);
  await page.locator('[data-testid^="feature-"]').first().getByRole('button', { name: /^Delete / }).click();
}

test('import STEP: an 18-body assembly, then a cube that is drilled, saved, reloaded and sliced', async ({ page }, info) => {
  const errors: string[] = [], fetched: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (/occt-import-js/.test(r.url())) fetched.push(r.url()); });
  await freshProject(page, 'STEP model');
  await blankPart(page, 'From STEP');
  const result = page.getByTestId('part-result'), note = page.getByTestId('import-note'), input = page.getByTestId('import-mesh');
  expect(fetched).toEqual([]);   // the 8 MB reader is not loaded until a STEP file is opened

  // 1. Files that cannot be used say why, and change nothing.
  await input.setInputFiles({ name: 'fake.step', mimeType: 'application/step', buffer: Buffer.from('not a step file') });
  await expect(note).toContainText('is not a STEP file');
  await input.setInputFiles(sample('cax-if/s1-c5-214/HEAD_BACK.stp'));
  await expect(note).toContainText('runs through itself', { timeout: 120_000 });
  await input.setInputFiles(sample('cax-if/s1-c5-214/FOOT.stp'));
  await expect(note).toContainText('FOOT_FRONT_000.stp', { timeout: 120_000 });
  await expect(page.locator('[data-testid^="feature-"]')).toHaveCount(0);

  // 2. An assembly: 18 bodies with their names, 200 × 150 × 84 mm.
  await input.setInputFiles(sample('cax-if/as1-oc-214.stp'));
  await expect(note).toContainText('18 bodies', { timeout: 120_000 });
  await expect(result).toContainText('200.0 × 150.0 × 84.0 mm', { timeout: 120_000 });
  await expect(result).toContainText('watertight');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('assembly.png') });
  await page.getByTestId('save-part').click();

  // 3. It is still there after a reload.
  await page.reload();
  await expect(page.getByTestId('workshop')).toBeVisible();
  const saved = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('stembuild-workshop-project-v1') ?? '{}'); return (p.parts ?? p.project?.parts ?? []).flatMap((x: { features: { type: string; name?: string }[] }) => x.features).filter((f: { type: string }) => f.type === 'mesh').map((f: { name: string }) => f.name); });
  expect(saved).toHaveLength(18);
  expect(saved).toContain('rod');

  // 4. A 10 mm cube with a 4 mm hole cut through it: 1000 − π × 2² × 10 = 874.3 mm³, then sliced.
  await freshProject(page, 'Cube');
  await blankPart(page, 'Drilled cube');
  await input.setInputFiles(sample('cube-fcstd/cube.step'));
  await expect(note).toContainText('1 body', { timeout: 120_000 });
  await expect(result).toContainText('10.0 × 10.0 × 10.0 mm', { timeout: 60_000 });
  await page.getByTestId('add-feature').selectOption('hole');
  const hole = page.locator('[data-testid^="feature-"]').last();
  await hole.getByLabel('Diameter').fill('4');
  await hole.getByLabel('Centre X').fill('5');
  await hole.getByLabel('Centre Y').fill('5');
  await expect(result).toContainText('0.87 cm³', { timeout: 60_000 });
  await expect(result).toContainText('1 hole through');
  await page.screenshot({ path: info.outputPath('drilled.png') });
  await page.getByTestId('save-part').click();
  await page.getByRole('tab', { name: '3D print' }).click();
  await page.getByTestId('slice').click();
  await expect(page.getByTestId('slice-report')).toContainText('50 layers', { timeout: 120_000 });
  expect(errors).toEqual([]);
});
