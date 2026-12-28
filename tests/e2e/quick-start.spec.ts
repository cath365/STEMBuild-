import { test, expect } from '@playwright/test';

// The printable quick-start guide: every step is there, its links work, and on paper only the guide is printed.

test.setTimeout(600_000);
const shots = process.env.SHOTS_DIR;

test('the quick-start guide lists every step, links to real pages and prints cleanly', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'en-GB', baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/quick-start', { timeout: 300_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('STEMBuild in your school, step by step');
  await expect(page.locator('#qs-admin + p + ol > li')).toHaveCount(5);
  await expect(page.locator('#qs-teacher + p + ol > li')).toHaveCount(7);
  await expect(page.getByRole('button', { name: 'Print this guide' })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/quick-start-phone.png`, fullPage: false });

  for (const href of ['/register-school', '/login', '/teachers', '/privacy']) {
    const response = await page.request.get(href);
    expect(response.status(), href).toBe(200);
  }

  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print this guide' })).toBeHidden();
  await expect(page.locator('.public-header')).toBeHidden();
  await expect(page.getByText('Printed from stembuild.vercel.app/quick-start')).toBeVisible();
  if (shots) await page.pdf({ path: `${shots}/quick-start.pdf`, format: 'A4', printBackground: true });

  // Linked from the teacher guide and the footer.
  await page.emulateMedia({ media: 'screen' });
  await page.goto('/teachers', { timeout: 300_000 });
  await expect(page.locator('main').getByRole('link', { name: 'Quick-start guide' })).toBeVisible();
  await expect(page.locator('footer').getByRole('link', { name: 'Quick-start guide' })).toBeAttached();
  await context.close();
});

test('the guide in Portuguese keeps the English menu names in bold', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'pt-PT', baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/quick-start', { timeout: 300_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('O STEMBuild na sua escola, passo a passo');
  await expect(page.locator('#qs-teacher ~ ol strong', { hasText: 'Print login cards' })).toBeVisible();
  await context.close();
});
