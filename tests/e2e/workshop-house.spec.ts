import { test, expect } from '@playwright/test';
import path from 'node:path';

// The ready-made model house opens fully assembled: every part is built and shown, glued to the floor.
test.setTimeout(300_000);

test('open the ready-made model house', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => localStorage.removeItem('stembuild-workshop-project-v1'));
  await page.reload();
  await page.getByTestId('open-house').click();
  const tree = page.getByTestId('workshop-library');
  await expect(tree).toContainText('Assembly tree (10)', { timeout: 60_000 });
  for (const n of ['Front wall', 'Back wall', 'Left wall', 'Right wall', 'Gable roof', 'Front door', 'Front window']) await expect(tree.getByRole('button', { name: n, exact: true })).toBeVisible();
  await page.waitForTimeout(8000);   // let the parts build
  // Parts glued into the house are fitted on purpose: the quick overlap check does not flag them.
  await expect(page.getByText("parts overlap")).toHaveCount(0);
  if (process.env.HW_SHOTS_DIR) await page.screenshot({ path: path.join(process.env.HW_SHOTS_DIR, 'house-1.png') });
  expect(errors).toEqual([]);
});
