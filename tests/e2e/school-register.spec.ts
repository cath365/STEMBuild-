import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { hashPassword } from '../../src/lib/password';

// Schools register themselves: nothing exists until the whole-site administrator approves; the person then
// runs only their own school. Turned-down requests show the reason; a school already on STEMBuild is offered
// for joining instead of a copy; bots and floods are stopped.
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const one = async (sql: string, v: unknown[] = []) => (await pool.query(sql, v)).rows[0];
const shots = process.env.SHOTS_DIR;
const OWNER = 'owner.e2e@stembuild.test', PASSWORD = 'a long test password 42';
const MAIL = (n: string) => `${n}.e2e@register.test`;
test.use({ timezoneId: 'Africa/Lusaka' });
test.setTimeout(600_000);
test.afterAll(async () => { await pool.end(); });

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function register(page: Page, school: string, email: string, extra?: (page: Page) => Promise<void>) {
  await page.goto('/register-school');
  const f = page.getByTestId('school-request-form');
  await f.getByLabel('School name').fill(school);
  await f.getByLabel('Town or city').fill('Lusaka');
  await f.getByLabel('Learners who will use it (roughly)').fill('300');
  await f.getByLabel('Your name').fill('Mary Banda');
  await f.getByLabel('Your role at the school').fill('ICT teacher');
  await f.getByLabel('Email').fill(email);
  await f.getByLabel('Phone or WhatsApp number').fill('+260 97 123 4567');
  await f.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await f.getByLabel('Repeat password').fill(PASSWORD);
  await f.getByLabel('The school has agreed to me registering it on STEMBuild.').check();
  await f.getByLabel(/I have read the/).check();
  if (extra) await extra(page);
  await f.getByRole('button', { name: 'Send the request' }).click();
}

test('a school registers, waits, is approved and runs its own school; others are turned down or joined', async ({ browser }) => {
  for (const sql of [`DELETE FROM "SchoolRequest" WHERE email LIKE '%.e2e@register.test'`, `DELETE FROM "User" WHERE email LIKE '%.e2e@register.test' OR email=$1`, `DELETE FROM "School" WHERE name LIKE 'Testland %'`, `DELETE FROM "RateLimitBucket" WHERE key LIKE 'school-request-ip:%'`])
    await pool.query(sql, sql.includes('$1') ? [OWNER] : []);
  await pool.query(`INSERT INTO "User" (id, email, "passwordHash", "displayName", role, "updatedAt") VALUES ($1, $2, $3, 'Site Owner', 'ADMIN', now())`, [randomUUID(), OWNER, await hashPassword(PASSWORD)]);

  const visitor = await (await browser.newContext({ timezoneId: 'Africa/Lusaka' })).newPage();
  await visitor.setViewportSize({ width: 390, height: 844 });
  await visitor.goto('/register-school');
  await expect(visitor.getByLabel('Time zone')).toHaveValue('Africa/Lusaka');
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  if (shots) await visitor.screenshot({ path: `${shots}/register-form.png`, fullPage: true });

  // 1. Sent: nothing exists yet, and signing in says it is waiting.
  await register(visitor, 'Testland Hill Secondary School', MAIL('mary'));
  await expect(visitor.getByTestId('school-request-sent')).toBeVisible({ timeout: 60_000 });
  expect(await one(`SELECT count(*)::int AS n FROM "School" WHERE name LIKE 'Testland %'`)).toEqual({ n: 0 });
  expect(await one(`SELECT count(*)::int AS n FROM "User" WHERE email=$1`, [MAIL('mary')])).toEqual({ n: 0 });
  const r = await one(`SELECT country, "timeZone", "passwordHash" FROM "SchoolRequest" WHERE email=$1`, [MAIL('mary')]);
  expect(r.country).toBe('ZM'); expect(r.timeZone).toBe('Africa/Lusaka'); expect(r.passwordHash).not.toContain(PASSWORD);
  await signIn(visitor, MAIL('mary'));
  await expect(visitor.locator('.error[role="alert"]')).toContainText('Testland Hill Secondary School is waiting for approval');
  await expect(visitor).toHaveURL(/\/login/);
  await register(visitor, 'Testland Hill Secondary School', MAIL('mary'));
  await expect(visitor.locator('.error[role="alert"]')).toContainText('already waiting');

  // A bot that fills the hidden field is thanked, and nothing is stored.
  await register(visitor, 'Testland Bot School', MAIL('bot'), (p) => p.locator('#website').evaluate((e: HTMLInputElement) => { e.value = 'spam.example'; }));
  await expect(visitor.getByTestId('school-request-sent')).toBeVisible();
  expect(await one(`SELECT count(*)::int AS n FROM "SchoolRequest" WHERE email=$1`, [MAIL('bot')])).toEqual({ n: 0 });

  // 2. The owner sees it waiting, and approves it.
  const owner = await (await browser.newContext()).newPage();
  await owner.setViewportSize({ width: 1300, height: 950 });
  await signIn(owner, OWNER);
  await expect(owner).toHaveURL(/\/dashboard\/admin$/, { timeout: 60_000 });
  await expect(owner.getByTestId('school-requests-waiting')).toContainText('1 school is waiting');
  await owner.getByRole('link', { name: 'Open school requests' }).click();
  const card = owner.getByTestId('school-request').filter({ hasText: 'Testland Hill Secondary School' });
  await expect(card).toContainText('Lusaka, Zambia');
  await expect(card.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/260971234567');
  if (shots) await owner.screenshot({ path: `${shots}/register-requests.png`, fullPage: true });
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card.getByRole('status')).toContainText('Approved');
  const school = await one(`SELECT id, country, town, "timeZone", language FROM "School" WHERE name='Testland Hill Secondary School'`);
  expect(school).toMatchObject({ country: 'ZM', town: 'Lusaka', timeZone: 'Africa/Lusaka', language: 'en' });
  expect(await one(`SELECT role, "schoolId" FROM "User" WHERE email=$1`, [MAIL('mary')])).toEqual({ role: 'ADMIN', schoolId: school.id });

  // 3. Mary now runs her own school, and only that.
  await signIn(visitor, MAIL('mary'));
  await expect(visitor).toHaveURL(/\/dashboard\/admin$/, { timeout: 60_000 });
  await expect(visitor.getByText('School administrator', { exact: true }).first()).toBeVisible();
  await visitor.goto('/dashboard/admin/schools/requests');
  await expect(visitor).toHaveURL(/only=platform/);
  await visitor.goto('/dashboard/admin/schools');
  await expect(visitor.locator('tbody tr')).toHaveCount(1);
  await expect(visitor.locator('tbody')).toContainText('Testland Hill Secondary School');

  // 4. A second school is turned down with a reason, which only the person who knows the password can read.
  const other = await (await browser.newContext()).newPage();
  await register(other, 'Testland Valley Primary', MAIL('john'));
  await expect(other.getByTestId('school-request-sent')).toBeVisible({ timeout: 60_000 });
  await owner.reload();
  const valley = owner.getByTestId('school-request').filter({ hasText: 'Testland Valley Primary' });
  await valley.getByRole('button', { name: 'Turn down' }).click();
  await expect(valley.locator('.error[role="alert"]')).toContainText('Write a short reason');
  await valley.getByLabel('Reason, if turning it down').fill('We could not confirm the school; please call us');
  await valley.getByRole('button', { name: 'Turn down' }).click();
  await expect(valley.getByRole('status')).toContainText('Turned down');
  await signIn(other, MAIL('john'));
  await expect(other.locator('.error[role="alert"]')).toContainText('was not approved: We could not confirm the school');
  await other.goto('/login');
  await other.getByLabel('Email').fill(MAIL('john'));
  await other.getByLabel('Password').fill('the wrong password here');
  await other.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(other.locator('.error[role="alert"]')).toHaveText('Invalid email, username or password.');
  expect(await one(`SELECT count(*)::int AS n FROM "School" WHERE name='Testland Valley Primary'`)).toEqual({ n: 0 });

  // 5. Someone else from Mary's school registers it again: the owner is offered the existing school.
  await register(other, "Testland Hill Sec. School", MAIL('peter'));
  await expect(other.getByTestId('school-request-sent')).toBeVisible({ timeout: 60_000 });
  await owner.reload();
  const again = owner.getByTestId('school-request').filter({ hasText: 'Testland Hill Sec. School' });
  await expect(again).toContainText('Possibly already on STEMBuild: Testland Hill Secondary School (Lusaka)');
  await again.getByLabel('Approve as').selectOption({ label: 'Administrator of Testland Hill Secondary School, already on STEMBuild' });
  await again.getByRole('button', { name: 'Approve' }).click();
  await expect(again.getByRole('status')).toContainText('administrator of Testland Hill Secondary School');
  expect(await one(`SELECT "schoolId" FROM "User" WHERE email=$1`, [MAIL('peter')])).toEqual({ schoolId: school.id });
  expect(await one(`SELECT count(*)::int AS n FROM "School" WHERE name LIKE 'Testland Hill%'`)).toEqual({ n: 1 });
  await owner.goto('/dashboard/admin/activity');
  await expect(owner.locator('body')).toContainText('approved a school');

  // 6. A flood from one network: five requests an hour are counted (four so far), the sixth is refused.
  await register(other, 'Testland Lake School', MAIL('ann'));
  await expect(other.getByTestId('school-request-sent')).toBeVisible({ timeout: 60_000 });
  await register(other, 'Testland River School', MAIL('ben'));
  await expect(other.locator('.error[role="alert"]')).toContainText('Wait an hour');
  expect(await one(`SELECT count(*)::int AS n FROM "SchoolRequest" WHERE email=$1`, [MAIL('ben')])).toEqual({ n: 0 });
});
