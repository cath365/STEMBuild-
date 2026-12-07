import { test, expect, type Page } from '@playwright/test';
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_DEFS, solutionDoc } from '../../src/lib/studio/experiments/build-projects';
import { resolve } from '../../src/lib/studio/experiments/framework';
import { projectCode } from '../../src/lib/studio/experiments/projects';

// A signed-in student builds the Smart Dustbin on the virtual bench; the build is recorded and the
// teacher sees it on the class page (and on the "Assign work" grid when it is assigned).
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const one = async (sql: string, v: unknown[] = []) => (await pool.query(sql, v)).rows[0];
test.afterAll(async () => { await pool.end(); });

async function login(page: Page, role: 'teacher' | 'student') {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`demo.${role}@stembuild.local`);
  await page.getByLabel('Password').fill(`ChangeMe-${role[0].toUpperCase() + role.slice(1)}-2026!`);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/${role}$`), { timeout: 60_000 });
}

test('a student’s virtual build is recorded and shown to the teacher', async ({ browser }) => {
  test.setTimeout(900_000);
  const student = await one('SELECT id FROM "User" WHERE email=$1', ['demo.student@stembuild.local']);
  const teacherUser = await one('SELECT id FROM "User" WHERE email=$1', ['demo.teacher@stembuild.local']);
  await pool.query('DELETE FROM "ActivityProgress" WHERE "studentId"=$1 AND kind=$2', [student.id, 'VIRTUAL_BUILD']);
  await pool.query('DELETE FROM "Classroom" WHERE name=$1', ['Virtual build class']);
  const cls = await one(`INSERT INTO "Classroom" (id, name, "joinCode", "teacherId", "updatedAt") VALUES ('vbclass' || floor(random()*1e9)::text, 'Virtual build class', 'VB' || floor(random()*1e6)::text, $1, now()) RETURNING id`, [teacherUser.id]);
  await pool.query(`INSERT INTO "ClassEnrollment" (id, "classroomId", "studentId") VALUES ('vbenr' || floor(random()*1e9)::text, $1, $2)`, [cls.id, student.id]);
  await pool.query(`INSERT INTO "ActivityAssignment" (id, "classroomId", kind, ref, "assignedById") VALUES ('vbasg' || floor(random()*1e9)::text, $1, 'VIRTUAL_BUILD', 'smart-dustbin', $2)`, [cls.id, teacherUser.id]);

  // Student: a wired dustbin, run it, bring a hand close and take it away.
  const sctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  // TOOLCHAIN_DIR: serve the 53 MB compiler package locally instead of over a slow connection.
  const local = process.env.TOOLCHAIN_DIR;
  if (local) for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await sctx.route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, (route) => {
    const path = route.request().url().split('avr-gcc-wasm@0.2.0/')[1].split('?')[0];
    const type = path.endsWith('.wasm') ? 'application/wasm' : /[.]m?js$/.test(path) ? 'text/javascript' : path.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    try { return route.fulfill({ status: 200, body: readFileSync(join(local, path)), headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { return route.fulfill({ status: 404, body: '' }); }
  });
  const page = await sctx.newPage();
  await login(page, 'student');
  const def = BUILD_DEFS.find((d) => d.id === 'bp-smart-dustbin')!;
  const doc = solutionDoc(def);
  doc.code = projectCode(def, doc, resolve(doc, def).pins);
  await page.goto('/studio/build/smart-dustbin');
  await page.evaluate((v) => localStorage.setItem('stembuild-build-bench-smart-dustbin', v), JSON.stringify(doc));
  await page.reload();
  await expect.poll(async () => (await one('SELECT count(*)::int n FROM "ActivityProgress" WHERE "studentId"=$1 AND kind=$2 AND ref=$3', [student.id, 'VIRTUAL_BUILD', 'smart-dustbin'])).n, { timeout: 60_000 }).toBe(1);
  await page.getByRole('button', { name: '▶ Run' }).click();
  const rw = page.getByTestId('real-world');
  await expect(rw).toContainText('your code is running', { timeout: 600_000 });
  await rw.getByLabel('Hand distance from the bin').fill('10');
  await expect(rw.locator('svg')).toHaveAttribute('aria-label', /lid open/, { timeout: 30_000 });
  await rw.getByLabel('Hand distance from the bin').fill('80');
  await expect(rw.locator('svg')).toHaveAttribute('aria-label', /lid closed/, { timeout: 30_000 });
  await expect.poll(async () => (await one('SELECT "completedAt" FROM "ActivityProgress" WHERE "studentId"=$1 AND kind=$2 AND ref=$3', [student.id, 'VIRTUAL_BUILD', 'smart-dustbin']))?.completedAt, { timeout: 60_000 }).toBeTruthy();
  await sctx.close();

  // Teacher: the assignment grid shows it done, and the class overview counts it.
  const tctx = await browser.newContext();
  const teacher = await tctx.newPage();
  await login(teacher, 'teacher');
  await teacher.goto(`/dashboard/teacher/classes/${cls.id}`);
  await expect(teacher.locator('.activity-grid')).toContainText('Build: Smart Dustbin');
  await expect(teacher.locator('.activity-cell.done').first()).toHaveAttribute('title', /Built and seen working/);
  const overview = teacher.locator('section[aria-labelledby="vbuilds-title"]');
  await expect(overview.getByRole('row', { name: /Smart Dustbin/ })).toContainText('1/1');
  await tctx.close();
});

test('the Code tab offers upload to a real Arduino Uno in browsers with Web Serial', async ({ page }) => {
  await page.goto('/studio');
  await page.getByRole('tab', { name: 'Code' }).click();
  const upload = page.getByTestId('upload-uno');
  await expect(upload.getByRole('button', { name: '⇪ Upload to my Arduino Uno' })).toBeVisible();
  await expect(upload).toContainText('replaces the program on the board');
});
