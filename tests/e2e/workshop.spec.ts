import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { extrusionMoves, powerOnAndHome, sendToPrinter, slice, status } from './printer-helpers';

// Workshop Milestones 2–4, as a learner would do them: new project → design a parametric part → save it to
// My Engineering Parts → place it → add an Arduino Uno → fit check (wrong, then right) → slice → check the
// G-code file independently → virtual print to the end → save the printed part → reload and find it all again.

test.setTimeout(300_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `workshop-${name}.png`) }); };

test('design, fit-check, slice and virtually print a robot chassis', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();

  // 1. New project.
  await page.getByTestId('new-project-name').fill('Robot car');
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('workshop')).toBeVisible();
  await expect(page.getByLabel('Project name')).toHaveValue('Robot car');

  // 2. Design a part from a template; the geometry kernel reports a real, watertight solid.
  await page.getByRole('button', { name: 'Design Robot car chassis' }).click();
  await expect(page.getByTestId('part-editor')).toBeVisible();
  const result = page.getByTestId('part-result');
  await expect(result).toContainText(/cm³|mm³/, { timeout: 60_000 });
  const before = await result.innerText();
  await page.getByTestId('param-t').fill('5');                      // thicker plate → more volume
  await expect(result).not.toHaveText(before, { timeout: 30_000 });
  await page.getByTestId('param-t').fill('4');
  await expect(result).toHaveText(before, { timeout: 30_000 });
  await shot(page, '1-design');

  // 3. Save to My Engineering Parts, then place it.
  await page.getByTestId('save-part').click();
  await expect(page.getByTestId('workshop-library')).toContainText('My Engineering Parts (1)');
  await expect(page.getByTestId('workshop-console')).toContainText('saved to My Engineering Parts (revision 1)');
  await page.getByTestId('place-part').click();
  await expect(page.getByTestId('workshop-console')).toContainText('Placed Robot car chassis in the assembly');

  // 4. Add an Arduino Uno: at the origin its holes do not meet the chassis holes.
  await page.getByRole('button', { name: 'Add Arduino Uno R3' }).click();
  await expect(page.getByTestId('body-properties')).toBeVisible();
  await page.getByTestId('fit-against').selectOption({ label: 'Robot car chassis' });
  await expect(page.getByTestId('fit-report')).toContainText('do not line up');

  // Move it to where the template put the Uno holes (uno_x = 45, uno_y = 28, on top of the 4 mm plate).
  await page.getByTestId('body-pos-x').fill('45');
  await page.getByTestId('body-pos-y').fill('28');
  await page.getByTestId('body-pos-z').fill('4');
  await expect(page.getByTestId('fit-report')).toContainText('✓ The mounting holes line up.');
  await expect(page.getByTestId('fit-report').locator('li')).toHaveCount(4);
  for (const li of await page.getByTestId('fit-report').locator('li').all()) await expect(li).toContainText('0.00 mm apart');
  await shot(page, '2-fit');

  // Wire mode lists the Uno's pins for wiring.
  await page.getByRole('tab', { name: 'Wire' }).click();
  await expect(page.getByTestId('wire-panel')).toContainText('Wiring');

  // 5. Slice and check on the virtual printer.
  await page.getByRole('tab', { name: '3D print' }).click();
  await expect(page.getByTestId('printer-canvas')).toBeVisible();
  await powerOnAndHome(page);
  const layers = await slice(page, 'Robot car chassis (rev 1)');
  expect(layers).toBe(20);                                           // 4 mm plate: 0.24 mm first layer, then 0.2 mm

  // The downloaded G-code file is read again here, independently of the app.
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download G-code' }).click()]);
  const file = test.info().outputPath('chassis.gcode');
  await dl.saveAs(file);
  const g = readFileSync(file, 'utf8');
  const lines = g.split('\n');
  const home = lines.findIndex((l) => /^G28\b/.test(l));
  const firstExtrude = lines.findIndex((l) => /^G1\b.*\bE\d/.test(l) && /\bX/.test(l));
  expect(home).toBeGreaterThanOrEqual(0);
  expect(home).toBeLessThan(firstExtrude);
  expect(lines.findIndex((l) => /^M190\b/.test(l))).toBeLessThan(firstExtrude);
  expect(lines.findIndex((l) => /^M109\b/.test(l))).toBeLessThan(firstExtrude);
  let maxZ = 0, maxX = 0, maxY = 0, z = 0;
  for (const l of lines) {
    if (!/^G[01]\b/.test(l)) continue;
    const v = (a: string) => { const m = l.match(new RegExp(`\\b${a}(-?[\\d.]+)`)); return m ? Number(m[1]) : null; };
    maxX = Math.max(maxX, v('X') ?? 0); maxY = Math.max(maxY, v('Y') ?? 0);
    z = v('Z') ?? z;                                                 // Z is modal: it stays until the next Z word
    if (/\bE\d/.test(l) && (v('X') !== null || v('Y') !== null)) maxZ = Math.max(maxZ, z);
  }
  expect(maxX).toBeLessThanOrEqual(300); expect(maxY).toBeLessThanOrEqual(300);
  expect(maxZ).toBeCloseTo(4.04, 2);                                 // top layer: within half a layer of the 4 mm design
  await sendToPrinter(page);
  await shot(page, '3-sliced');

  // 6. Virtual print to the end.
  await page.getByTestId('playback').selectOption('300');   // slow enough to see it printing and pause it
  await page.getByTestId('start-print').click();
  await expect(status(page)).toHaveAttribute('data-state', /heating|homing|printing/);
  await expect(status(page)).toHaveAttribute('data-state', 'printing', { timeout: 60_000 });
  await page.getByTestId('pause').click();
  await expect(status(page)).toHaveAttribute('data-state', 'paused', { timeout: 30_000 });
  const pausedAt = await status(page).getAttribute('data-progress');
  await page.waitForTimeout(800);
  await expect(status(page)).toHaveAttribute('data-progress', pausedAt!);   // nothing moves while paused
  await page.getByTestId('resume').click();
  await expect(status(page)).toHaveAttribute('data-state', 'done', { timeout: 180_000 });
  await expect(status(page)).toContainText(`Layer ${layers} of ${layers}`);
  await expect(status(page)).toHaveAttribute('data-beads', String(extrusionMoves(g)));
  await shot(page, '5-printed');

  // 7. Save the printed part; it carries the print record.
  await page.getByTestId('save-printed').click();
  await expect(page.getByTestId('workshop-console')).toContainText('Robot car chassis saved to My Engineering Parts');
  // Printing does not change the design: still revision 1, and the print is recorded in the project.
  await expect(page.getByTestId('workshop-console')).toContainText('Virtual print of Robot car chassis (revision 1) recorded in this project.');
  // Each printer message reaches the console once.
  await expect(page.getByTestId('workshop-console').getByText('Printer: Print finished.')).toHaveCount(1);

  // 8. Reload: project, assembly and library are still there.
  await page.reload();
  await expect(page.getByLabel('Project name')).toHaveValue('Robot car');
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (2)');
  await expect(page.getByTestId('workshop-library')).toContainText('printed in PLA');
  expect(errors).toEqual([]);
});
