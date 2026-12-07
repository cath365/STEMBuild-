import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { houseProject } from '../../src/lib/workshop/sample-house';

// School readiness: a teacher makes pupil accounts from a class list (no email), a pupil signs in with
// the username and password from the login card, does an assigned 3D Workshop task whose automatic
// check records progress for the teacher, downloads their data, and deletes their own account.
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const one = async (sql: string, v: unknown[] = []) => (await pool.query(sql, v)).rows[0];
test.afterAll(async () => { await pool.end(); });
test.setTimeout(900_000);

async function signIn(page: Page, login: string, password: string, role: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(login);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/${role}$`), { timeout: 60_000 });
}

test('pupil accounts without email, a Workshop task, and the pupil\'s own data', async ({ browser }) => {
  const teacher = await one('SELECT id FROM "User" WHERE email=$1', ['demo.teacher@stembuild.local']);
  await pool.query(`DELETE FROM "User" WHERE email LIKE '%@pupils.stembuild.invalid' AND "displayName" IN ('Amina Testpupil', 'Chanda Testpupil')`);
  await pool.query('DELETE FROM "Classroom" WHERE name=$1', ['Pupil accounts class']);
  const cls = await one(`INSERT INTO "Classroom" (id, name, "joinCode", "teacherId", "updatedAt") VALUES ('pacls' || floor(random()*1e9)::text, 'Pupil accounts class', 'PA' || floor(random()*1e6)::text, $1, now()) RETURNING id`, [teacher.id]);
  await pool.query(`INSERT INTO "ActivityAssignment" (id, "classroomId", kind, ref, "assignedById") VALUES ('paasg' || floor(random()*1e9)::text, $1, 'WORKSHOP_PROJECT', 'build-house', $2)`, [cls.id, teacher.id]);

  // Teacher: paste the class list; accounts and login cards come back.
  const tctx = await browser.newContext();
  const t = await tctx.newPage();
  await signIn(t, 'demo.teacher@stembuild.local', 'ChangeMe-Teacher-2026!', 'teacher');
  await t.goto(`/dashboard/teacher/classes/${cls.id}`);
  await t.getByTestId('pupil-names').fill('Amina Testpupil\nChanda Testpupil');
  await t.getByTestId('add-pupils').click({ timeout: 120_000 });   // hashing passwords is slow on a weak computer
  const cards = t.getByTestId('pupil-cards');
  await expect(cards).toContainText('2 pupil accounts made', { timeout: 60_000 });
  const row = cards.locator('tbody tr').first();
  const username = (await row.locator('td').nth(1).innerText()).trim();
  const password = (await row.locator('td').nth(2).innerText()).trim();
  expect(username).toMatch(/^aminat\d*$/);
  expect(password).toMatch(/^[a-z]+-[a-z]+-[a-z]+-\d\d$/);
  const stored = await one('SELECT email, "passwordHash" FROM "User" WHERE username=$1', [username]);
  expect(stored.email).toBe(`${username}@pupils.stembuild.invalid`);
  expect(stored.passwordHash).not.toContain(password);
  await t.reload({ waitUntil: 'domcontentloaded' });
  await expect(t.getByRole('row', { name: /Amina Testpupil Username/ })).toContainText(username);

  // Pupil: sign in with the username from the card (typed in capitals: still accepted).
  const pctx = await browser.newContext();
  const p = await pctx.newPage();
  await signIn(p, username.toUpperCase(), password, 'student');
  const pupil = await one('SELECT id FROM "User" WHERE username=$1', [username]);

  // The assigned Workshop task: opening it records "started"; the check fails on an empty project.
  await p.goto('/workshop?task=build-house');
  await expect(p.getByTestId('workshop-task')).toContainText('Build a model house');
  await expect.poll(async () => (await one('SELECT count(*)::int n FROM "ActivityProgress" WHERE "studentId"=$1 AND kind=$2', [pupil.id, 'WORKSHOP_PROJECT'])).n, { timeout: 60_000 }).toBe(1);
  await p.getByTestId('new-project-name').waitFor({ timeout: 180_000 });   // the Workshop loads slowly on a weak computer
  await p.getByTestId('new-project-name').fill('My house');
  await p.getByTestId('create-project').click();
  await p.getByTestId('task-check').click();
  await expect(p.getByTestId('task-results')).toContainText('✗ A floor slab is placed');
  // The ready-made house is not building one. (Saved straight into the browser: the task check reads the
  // saved project; drawing the house is covered by workshop-house.spec.ts.)
  const save = (pr: unknown) => p.evaluate((v) => localStorage.setItem('stembuild-workshop-project-v1', v), JSON.stringify(pr));
  await save(houseProject());
  await p.getByTestId('task-check').click();
  await expect(p.getByTestId('task-results')).toContainText('✗ You built it yourself');
  // A house the pupil assembled (the same parts, as their own project) passes and is recorded.
  await save({ ...houseProject(), revisions: [{ at: Date.now(), note: 'Created' }] });
  await p.getByTestId('task-check').click();
  await expect(p.getByTestId('workshop-task')).toContainText('Your teacher can now see this task as done', { timeout: 30_000 });
  expect((await one('SELECT "completedAt" FROM "ActivityProgress" WHERE "studentId"=$1 AND kind=$2 AND ref=$3', [pupil.id, 'WORKSHOP_PROJECT', 'build-house'])).completedAt).toBeTruthy();

  // Light graphics setting on the account page; the pupil downloads their data.
  await p.goto('/dashboard/account');
  await expect(p.getByText(`username ${username}`)).toBeVisible();
  await p.getByTestId('graphics-mode').first().selectOption('light');
  expect(await p.evaluate(() => localStorage.getItem('stembuild-graphics'))).toBe('light');
  const [download] = await Promise.all([p.waitForEvent('download'), p.getByTestId('download-data').click()]);
  const data = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(data.user.username).toBe(username);
  expect(JSON.stringify(data)).not.toContain('passwordHash');

  // Teacher: a forgotten password gets a new one.
  await t.reload({ waitUntil: 'domcontentloaded' });
  await t.getByRole('row', { name: /Chanda Testpupil Username/ }).getByRole('button', { name: 'New password' }).click({ timeout: 120_000 });
  await expect(t.getByRole('row', { name: /Chanda Testpupil Username/ })).toContainText(/[a-z]+-[a-z]+-[a-z]+-\d\d/, { timeout: 30_000 });

  // Pupil deletes their own account; the deletion is in the activity log.
  await p.getByTestId('confirm-delete').fill('DELETE');
  await p.getByTestId('delete-account').click({ timeout: 120_000 });
  await expect(p).toHaveURL(/\/\?deleted=1$/, { timeout: 60_000 });
  expect(await one('SELECT id FROM "User" WHERE username=$1', [username])).toBeUndefined();
  expect((await one(`SELECT count(*)::int n FROM "AuditLog" WHERE action='self.delete' AND "targetLabel"='Amina Testpupil'`)).n).toBeGreaterThan(0);

  // The privacy notice is public.
  await p.goto('/privacy', { waitUntil: 'domcontentloaded' });
  await expect(p.getByRole('heading', { name: 'Privacy and safety', level: 1 })).toBeVisible();
  await tctx.close(); await pctx.close();
});
