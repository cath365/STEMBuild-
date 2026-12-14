import { test, expect } from '@playwright/test';

// Languages: the home page follows the browser's language, the language menu changes it and remembers the
// choice, and <html lang> always says which language the page is in.

test.setTimeout(600_000);

test('the browser asks for French: the home page, menu and footer are in French', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'fr-FR', baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/', { timeout: 300_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Apprenez l’électronique et la robotique en construisant de vrais objets.');
  await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Atelier 3D' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Se connecter' }).first()).toBeVisible();
  await expect(page.getByText('Conçu pour les classes à faible débit')).toBeVisible();
  await expect(page.getByTestId('language-select')).toHaveValue('fr');
  await context.close();
});

test('the language menu switches to Portuguese, and the choice is remembered on other pages', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'en-GB', baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/', { timeout: 300_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Learn electronics and robotics by building real things.');

  await page.getByTestId('language-select').selectOption('pt');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aprenda eletrónica e robótica a construir coisas reais.', { timeout: 120_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
  expect((await context.cookies()).find((c) => c.name === 'stembuild-lang')?.value).toBe('pt');

  // Another page keeps the choice: the shared header and footer are in Portuguese there too.
  await page.goto('/teachers', { timeout: 300_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Professores' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Guia do professor' })).toBeVisible();

  // And back to English.
  await page.getByTestId('language-select').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 120_000 });
  await expect(page.getByRole('link', { name: 'Teacher guide' })).toBeVisible();
  await context.close();
});

test('an unknown browser language falls back to English', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'de-DE', baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/', { timeout: 300_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Learn electronics and robotics by building real things.');
  await context.close();
});

test('on a phone the language menu is inside the opened menu, and no header is wider than its screen', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'en-GB', baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await page.goto('/', { timeout: 300_000 });
  await expect(page.getByTestId('language-select')).toBeHidden();
  await expect(page.getByTestId('language-select-menu')).toBeHidden();
  await page.locator('.public-menu-toggle').click();
  await page.getByTestId('language-select-menu').selectOption('fr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr', { timeout: 120_000 });
  // French has the longest names: nothing in the header may be cut off or pushed out, at any width.
  for (const width of [390, 901, 1024, 1041, 1201, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const right = await page.locator('.public-signin').evaluate((el) => el.getBoundingClientRect().right);
    expect(right, `Sign in at ${width} px`).toBeLessThanOrEqual(width);
    if (width > 900) {
      const tops = await page.locator('#public-nav a').evaluateAll((links) => (links as HTMLElement[]).filter((a) => a.offsetParent).map((a) => Math.round(a.getBoundingClientRect().top)));
      expect(new Set(tops).size, `menu on one line at ${width} px`).toBe(1);
    }
  }
  await context.close();
});

test('pages are stored per language, but every address works without one', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'fr-FR', baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /hydrat/i.test(m.text())) problems.push(m.text()); });
  await page.goto('/', { timeout: 300_000 });
  // A click inside the site keeps the language, the plain address, and the marked menu item.
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await nav.getByRole('link', { name: 'Projets' }).click();
  await page.waitForURL('**/projects', { timeout: 300_000 });
  expect(new URL(page.url()).pathname).toBe('/projects');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(nav.getByRole('link', { name: 'Projets' })).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(nav.getByRole('link', { name: 'Projets' })).toHaveAttribute('aria-current', 'page');
  // A page further down, an address that names its language, and one that does not exist.
  await page.goto('/build/first-led', { timeout: 300_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await page.goto('/pt/projects?from=link', { timeout: 300_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
  await page.getByTestId('language-select').selectOption('en');
  await page.waitForURL('**/projects?from=link', { timeout: 300_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(new URL(page.url()).pathname).toBe('/projects');
  for (const path of ['/no-such-page', '/dashboard/projects', '/fr/no-such-page']) {
    const response = await context.request.get(path, { maxRedirects: 0 });
    expect([404, 307], path).toContain(response.status());
  }
  expect(problems).toEqual([]);
  await context.close();
});
