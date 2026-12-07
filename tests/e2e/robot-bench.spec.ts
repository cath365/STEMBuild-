import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import pg from 'pg';

// The real-assembly bench: a kit laid out on a mat, a "gather the parts" checklist, then each step
// with what it needs, in the order a real build goes; wiring with jumper wires; then the arena.

test.setTimeout(600_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `bench-${name}.png`), timeout: 120_000 }); };

test('line follower: gather the parts, build in order with the fixings each step needs, wire it, ready to test', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/3d-lab');
  await page.evaluate(() => { localStorage.removeItem('stembuild-robot-kit-line-follower-v1'); });
  await page.goto('/3d-lab?robot=line-follower#robot-arena');
  const kit = page.locator('#robot-kit-line-follower');
  await expect(kit).toBeVisible({ timeout: 60_000 });
  const bench = kit.getByTestId('robot-bench');
  await bench.scrollIntoViewIfNeeded();
  // Test browsers have no graphics card: the bench waits to be asked, then builds the 3D kit.
  await expect(bench).toHaveAttribute('data-status', /ready|failed|paused/, { timeout: 60_000 });
  if (await bench.getAttribute('data-status') === 'paused') await bench.getByRole('button', { name: 'Show 3D bench' }).dispatchEvent('click');
  await expect(bench).toHaveAttribute('data-status', /ready|failed/, { timeout: 240_000 });

  // Step 0: the parts list, with every part and its fixings.
  const guide = kit.getByTestId('build-guide');
  await expect(guide).toContainText('Gather the parts');
  await expect(guide).toContainText('TT gear motor');
  await expect(guide).toContainText('M3 × 25 mm bolt');
  await guide.getByRole('checkbox').first().check();
  await expect(guide).toContainText('1/9 ticked');
  await shot(page, '1-gather');
  await guide.getByRole('button', { name: 'Start building' }).click();

  // The build follows a real order: the chassis first, the Uno after the driver.
  const strip = kit.getByRole('list', { name: 'Build steps' });
  await expect(strip.locator('li').first()).toContainText('Robot chassis');
  await expect(guide).toContainText('step 1 of 9');
  await kit.getByRole('button', { name: 'Fit the robot chassis' }).click();
  await expect(guide).toContainText('Left motor');
  await expect(guide).toContainText('2× M3 × 25 mm bolt');
  await expect(guide).toContainText('underneath');
  await kit.getByRole('button', { name: 'Fit all parts for me' }).click();
  await expect(kit.locator('.rk-progress')).toContainText('Assemble 9/9');
  await shot(page, '2-built');

  // Wiring: pins appear, the next connection is suggested, then everything is wired.
  if (await bench.getAttribute('data-status') === 'ready') await expect(kit.getByTestId('bench-step')).toContainText(/Plug a jumper from|Wiring complete/, { timeout: 60_000 });
  await kit.getByRole('button', { name: 'Connect this one for me' }).click();
  await expect(kit.locator('.rk-progress')).toContainText('Wire 1/17');
  await kit.getByRole('button', { name: 'Wire everything for me' }).click();
  await expect(kit.locator('.rk-progress')).toContainText('Wire 17/17');
  await expect(strip.locator('li.done')).toHaveCount(10);
  await shot(page, '3-wired');
  expect(errors).toEqual([]);
});

test('robotic arm: built on the bench from a base plate, servos and joysticks; build sheet ready to print', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/3d-lab');
  await page.evaluate(() => { localStorage.removeItem('stembuild-robot-kit-robot-arm-v1'); });
  await page.goto('/3d-lab?robot=robot-arm#robot-arena');
  const kit = page.locator('#robot-kit-robot-arm');
  await expect(kit).toBeVisible({ timeout: 60_000 });
  await expect(kit.getByTestId('robot-bench')).toBeVisible();
  const guide = kit.getByTestId('build-guide');
  await expect(guide).toContainText('SG90 micro servo');
  await expect(guide).toContainText('Analogue joystick module');
  await guide.getByRole('button', { name: 'Start building' }).click();
  await expect(guide).toContainText('Acrylic base plate');
  await kit.getByRole('button', { name: 'Fit the acrylic base plate' }).click();
  await expect(guide).toContainText('Base servo');
  await expect(guide).toContainText('cut-out');
  await kit.getByRole('button', { name: 'Fit all parts for me' }).click();
  await expect(kit.locator('.rk-progress')).toContainText('Assemble 9/9');
  const popup = page.waitForEvent('popup');
  await kit.getByRole('button', { name: 'Print build sheet' }).click();
  const sheet = await popup;
  await expect(sheet.locator('h1')).toHaveText('Robotic arm');
  await expect(sheet.locator('body')).toContainText('Parts and fixings');
  await expect(sheet.locator('pre')).toContainText('Servo');
  expect(errors).toEqual([]);
});

test('a signed-in learner’s robot build is kept in their account, not only in the browser', async ({ page, browser }) => {
  // Start from no saved sumo build in the demo student's account.
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  await pool.query(`DELETE FROM "RobotBuild" WHERE "robotId" = 'sumo' AND "ownerId" = (SELECT id FROM "User" WHERE email = 'demo.student@stembuild.local')`);
  await pool.end();
  await page.goto('/login');
  await page.getByLabel('Email').fill('demo.student@stembuild.local');
  await page.getByLabel('Password').fill('ChangeMe-Student-2026!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/student$/, { timeout: 60_000 });
  await page.goto('/3d-lab?robot=sumo#robot-arena');
  const kit = page.locator('#robot-kit-sumo');
  await expect(kit).toBeVisible({ timeout: 60_000 });
  await expect(kit.locator('.rk-account')).toContainText(/account/, { timeout: 30_000 });
  // Start from an empty build, then fit the chassis and the left motor.
  await kit.getByRole('button', { name: 'Take it apart and start again' }).click();
  await kit.getByTestId('build-guide').getByRole('button', { name: 'Start building' }).click();
  await kit.getByRole('button', { name: 'Fit the robot chassis' }).click();
  await kit.getByRole('button', { name: 'Fit the left motor' }).click();
  await expect(kit.locator('.rk-progress')).toContainText('Assemble 2/');
  await expect(kit.locator('.rk-account')).toHaveText('Saved to your account.', { timeout: 30_000 });
  // This browser forgets everything; the account brings it back.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(kit.locator('.rk-account')).toHaveText('Restored from your account.', { timeout: 30_000 });
  await expect(kit.locator('.rk-progress')).toContainText('Assemble 2/');
  // Restoring is not a change: nothing is written back.
  await page.waitForTimeout(3000);
  await expect(kit.locator('.rk-account')).toHaveText('Restored from your account.');
  // Someone not signed in, in another browser, starts from nothing.
  const other = await browser.newPage();
  await other.goto('/3d-lab?robot=sumo#robot-arena');
  const otherKit = other.locator('#robot-kit-sumo');
  await expect(otherKit.locator('.rk-account')).toContainText('Sign in to keep it', { timeout: 30_000 });
  await expect(otherKit.locator('.rk-progress')).toContainText('Assemble 0/');
  await other.close();
});

test('once built and wired, the assembled 3D robot drives on the bench as the arena runs', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/3d-lab');
  await page.evaluate(() => { localStorage.removeItem('stembuild-robot-kit-line-follower-v1'); });
  await page.goto('/3d-lab?robot=line-follower#robot-arena');
  const kit = page.locator('#robot-kit-line-follower');
  await expect(kit).toBeVisible({ timeout: 60_000 });
  await kit.getByTestId('build-guide').getByRole('button', { name: 'Start building' }).click();
  await kit.getByRole('button', { name: 'Fit all parts for me' }).click();
  await kit.getByRole('button', { name: 'Wire everything for me' }).click();
  const bench = kit.getByTestId('robot-bench');
  await expect(bench).toHaveAttribute('data-status', /ready|failed|paused/, { timeout: 60_000 });
  if (await bench.getAttribute('data-status') === 'paused') await bench.getByRole('button', { name: 'Show 3D bench' }).dispatchEvent('click');
  await expect(bench).toHaveAttribute('data-status', 'ready', { timeout: 240_000 });
  const driving = () => page.evaluate(() => (document.querySelector('#robot-kit-line-follower .rbench-stage') as HTMLElement & { benchTest: { driving: () => { x: number; z: number; wheel: number } | null } }).benchTest.driving());
  await kit.locator('.rk-arena-card').getByRole('button', { name: 'Start robot' }).click();
  await expect.poll(driving, { timeout: 60_000 }).not.toBeNull();
  const first = (await driving())!;
  await expect.poll(async () => { const d = (await driving())!; return Math.hypot(d.x - first.x, d.z - first.z) > 20 && Math.abs(d.wheel - first.wheel) > 0.5; }, { timeout: 60_000 }).toBe(true);
  await shot(page, 'drive-3d');
  expect(errors).toEqual([]);
});

/** Serve the AVR compiler from the local toolchain folder (as the CDN would). */
async function localCompiler(page: Page) {
  const local = process.env.TOOLCHAIN_DIR;
  if (local) for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) await page.context().route(`${host}/@horang-corp/avr-gcc-wasm@0.2.0/**`, (route) => {
    const file = route.request().url().split('avr-gcc-wasm@0.2.0/')[1].split('?')[0];
    const type = file.endsWith('.wasm') ? 'application/wasm' : /[.]m?js$/.test(file) ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    try { return route.fulfill({ status: 200, body: readFileSync(path.join(local, file)), headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { return route.fulfill({ status: 404, body: '' }); }
  });
}

for (const [id, drive] of [['line-follower', 'laps'], ['bluetooth-car', 'remote']] as const) {
  test(`${id}: the learner's own compiled sketch drives the robot in the arena`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await localCompiler(page);
    await page.goto('/3d-lab');
    await page.evaluate((k) => { localStorage.removeItem(`stembuild-robot-kit-${k}-v1`); }, id);
    await page.goto(`/3d-lab?robot=${id}#robot-arena`);
    const kit = page.locator(`#robot-kit-${id}`);
    await expect(kit).toBeVisible({ timeout: 60_000 });
    await kit.getByTestId('build-guide').getByRole('button', { name: 'Start building' }).click();
    await kit.getByRole('button', { name: 'Fit all parts for me' }).click();
    await kit.getByRole('button', { name: 'Wire everything for me' }).click();
    const arena = kit.locator('.rk-arena-card');
    await arena.getByRole('button', { name: 'My compiled sketch' }).click();
    await expect(arena.locator('.rk-real-msg')).toContainText('running on an emulated ATmega328P', { timeout: 540_000 });
    const robot = arena.locator('[data-robot-position]');
    const before = await robot.getAttribute('data-robot-position');
    await arena.getByRole('button', { name: 'Start robot' }).click();
    if (drive === 'remote') await arena.getByRole('button', { name: /^F/ }).click();
    await expect.poll(() => robot.getAttribute('data-robot-position'), { timeout: 60_000 }).not.toBe(before);
    await expect(arena.locator('.rk-real-tag')).toHaveText('your sketch');
    await shot(page, `real-${id}`);
    expect(errors).toEqual([]);
  });
}

test('a robot opens in the 3D Workshop as a CAD assembly of printable parts and kit parts; an existing project is kept as a download', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-robot-kit-line-follower-v1'); });
  await page.goto('/3d-lab?robot=line-follower#robot-arena');
  const kit = page.locator('#robot-kit-line-follower');
  await expect(kit).toBeVisible({ timeout: 60_000 });
  await kit.getByRole('button', { name: 'Open in 3D Workshop (CAD)' }).click();
  await expect(page).toHaveURL(/\/workshop/, { timeout: 60_000 });
  const tree = page.getByTestId('workshop-library');
  await expect(tree).toContainText('Chassis plate', { timeout: 60_000 });
  await expect(tree).toContainText('Left motor bracket');
  await expect(tree).toContainText('Arduino Uno');
  await expect(tree).toContainText('Left wheel');
  await shot(page, 'workshop-cad');
  // A second robot: the Workshop already has a project, so it asks and downloads a copy first.
  await page.goto('/3d-lab?robot=robot-arm#robot-arena');
  const arm = page.locator('#robot-kit-robot-arm');
  await expect(arm).toBeVisible({ timeout: 60_000 });
  page.once('dialog', (d) => void d.accept());
  const download = page.waitForEvent('download');
  await arm.getByRole('button', { name: 'Open in 3D Workshop (CAD)' }).click();
  expect((await download).suggestedFilename()).toMatch(/stembuild-workshop\.json$/);
  await expect(page).toHaveURL(/\/workshop/, { timeout: 60_000 });
  await expect(page.getByTestId('workshop-library')).toContainText('Upper arm link', { timeout: 60_000 });
  expect(errors).toEqual([]);
});
