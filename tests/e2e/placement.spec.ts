import { test, expect } from '@playwright/test';

test('placement: choose a level, take the check, and get a starting stage that persists', async ({ page }) => {
  await page.goto('/start');
  const placement = page.getByTestId('placement-check');
  await expect(placement).toBeVisible();

  const primary = placement.getByRole('radio', { name: /^Primary/ });
  await primary.click();
  await expect(primary).toHaveAttribute('aria-checked', 'true');

  // A primary learner sees later stages flagged as above their level, but not hidden.
  await expect(page.locator('.roadmap-stage[data-beyond="true"]').first()).toBeVisible();

  await placement.getByRole('button', { name: /placement check/i }).click();
  const unsure = placement.getByRole('radio', { name: 'Not sure yet' });
  await expect(unsure).toHaveCount(6);
  for (let i = 0; i < 6; i++) await unsure.nth(i).click();
  await placement.getByRole('button', { name: 'See where to start' }).click();

  const result = page.getByTestId('placement-result');
  await expect(result).toContainText('Start at Stage 1: First circuits');
  await expect(result.getByRole('link', { name: /^Begin with/ })).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('placement-check').getByRole('radio', { name: /^Primary/ })).toHaveAttribute('aria-checked', 'true');
});
