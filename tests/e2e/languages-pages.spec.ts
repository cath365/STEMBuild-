import { test, expect } from '@playwright/test';

// The translated pages work, not just read: a French sign-in error comes back in French, the Learn page's
// placement check answers in French, and the component library filters in Portuguese.

test.setTimeout(600_000);
const shots = process.env.SHOTS_DIR;

test('French: a wrong password is explained in French on the sign-in page', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'fr-FR', baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/login', { timeout: 300_000 });
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
  await page.getByLabel('E-mail ou nom d’utilisateur').fill('personne@example.com');
  await page.getByLabel('Mot de passe').fill('pas-le-bon-mot-de-passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const error = page.locator('.error[role="alert"]');
  await expect(error).toBeVisible({ timeout: 120_000 });
  await expect(error).toHaveText('E-mail, nom d’utilisateur ou mot de passe incorrect.');
  await context.close();
});

test('French: the Learn page placement check answers in French', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'fr-FR', baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/start', { timeout: 300_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('De votre première LED au métier d’ingénieur embarqué');
  await page.getByRole('button', { name: 'Faire le test de positionnement en six questions' }).click();
  for (const group of await page.getByTestId('placement-check').locator('ol [role="radiogroup"]').all()) await group.getByRole('radio', { name: 'Je ne sais pas encore' }).click();
  await page.getByRole('button', { name: 'Voir par où commencer' }).click();
  await expect(page.getByTestId('placement-result')).toContainText('Commencez à l’étape 1');
  await expect(page.getByText('Premiers circuits').first()).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/fr-start.png`, fullPage: false });
  await context.close();
});

test('Portuguese: the component library filters by a translated category', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'pt-PT', baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/components', { timeout: 300_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Biblioteca de componentes');
  await page.getByLabel('Categoria').selectOption({ label: 'Sensores' });
  await expect(page.getByRole('status').filter({ hasText: 'componentes mostrados' })).toBeVisible();
  const badges = page.getByRole('region', { name: 'Biblioteca de componentes' }).locator('.component-card-top .badge:first-child');
  await expect(badges.first()).toHaveText('Sensores');
  if (shots) await page.screenshot({ path: `${shots}/pt-components.png`, fullPage: false });
  await page.goto('/register-school', { timeout: 300_000 });
  await expect(page.getByLabel('Nome da escola')).toBeVisible();
  await expect(page.getByLabel('País')).toHaveValue('ZM');
  if (shots) await page.screenshot({ path: `${shots}/pt-register.png`, fullPage: false });
  await context.close();
});
