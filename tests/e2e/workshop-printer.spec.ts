import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { extrusionMoves, powerOnAndHome, sendToPrinter, slice, status } from './printer-helpers';

// First acceptance test for the virtual 3D printer (spec §10): design a robot wheel, load it onto the
// printer, set the profile, slice, inspect the real toolpaths, print it layer by layer with sound,
// pause, resume, finish, inspect the digital wheel and save it. Files and geometry are checked here,
// independently of the app.

test.setTimeout(600_000);
const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `printer-${name}.png`) }); };

async function freshProject(page: Page, name: string) {
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.reload();
  await page.getByTestId('new-project-name').fill(name);
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('workshop')).toBeVisible();
}

test('robot wheel: design → slice → inspect toolpaths → print with pause/resume → inspect → save', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'My First Robot Car');

  // 1. Design the wheel.
  await page.getByRole('button', { name: 'Design Robot wheel (TT motor)' }).click();
  const result = page.getByTestId('part-result');
  await expect(result).toContainText('watertight', { timeout: 60_000 });
  await expect(result).toContainText('65.0 × 65.0 × 26.0 mm');
  await page.getByTestId('save-part').click();
  await expect(page.getByTestId('workshop-library')).toContainText('My Engineering Parts (1)');

  // 2. Load it onto the printer; 3. the printer profile.
  await page.getByRole('tab', { name: '3D print' }).click();
  await expect(page.getByTestId('printer-canvas')).toBeVisible();
  await expect(page.getByTestId('machine-chooser')).toHaveAttribute('data-value', 'generic-large-300');
  await expect(page.getByTestId('printer-panel')).toContainText('not a manufacturer');
  await page.waitForTimeout(800);
  await shot(page, '1-machine');
  await powerOnAndHome(page);

  // Printability: a closed solid; lying flat (as designed) has the least overhang.
  await page.getByTestId('check-part').click();
  const pr = page.getByTestId('printability');
  await expect(pr).toContainText('✓ Closed solid', { timeout: 60_000 });
  await expect(pr.locator('tr.sel')).toContainText('As designed ★');

  // 4. Slice.
  const layers = await slice(page, 'Robot wheel (rev 1)');
  expect(layers).toBe(130);                                          // 26 mm: 0.24 mm first layer, then 0.2 mm; top within half a layer
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download G-code' }).click()]);
  const file = test.info().outputPath('wheel.gcode');
  await dl.saveAs(file);
  const g = readFileSync(file, 'utf8');
  // Independent reading: the outer wall of a middle layer is a circle of the wheel's diameter minus one line width, centred on the bed.
  let type = '', layer = -1, x = 0, y = 0;
  const xs: number[] = [], ys: number[] = [];
  for (const raw of g.split('\n')) {
    if (raw.startsWith(';LAYER:')) layer = Number(raw.slice(7));
    if (raw.startsWith(';TYPE:')) type = raw.slice(6);
    const code = raw.split(';')[0];
    if (!/^G1\b/.test(code)) continue;
    const X = code.match(/\bX(-?[\d.]+)/), Y = code.match(/\bY(-?[\d.]+)/), E = code.match(/\bE(-?[\d.]+)/);
    if (X) x = Number(X[1]); if (Y) y = Number(Y[1]);
    if (layer === 30 && type === 'wall-outer' && E && Number(E[1]) > 0) { xs.push(x); ys.push(y); }
  }
  const dx = Math.max(...xs) - Math.min(...xs), dy = Math.max(...ys) - Math.min(...ys);
  expect(Math.abs(dx - (65 - 0.45))).toBeLessThan(0.3);
  expect(Math.abs(dy - (65 - 0.45))).toBeLessThan(0.3);
  expect(Math.abs((Math.max(...xs) + Math.min(...xs)) / 2 - 150)).toBeLessThan(0.2);
  expect(g).toMatch(/^G28\b/m);
  const extrusions = extrusionMoves(g);
  expect(extrusions).toBeGreaterThan(1000);

  // 5. Send to the printer and inspect the actual toolpaths of a layer.
  await sendToPrinter(page);
  await page.getByTestId('layer-slider').fill('40');
  await expect(page.getByTestId('printer-panel')).toContainText('Layer 41 of 130');
  await page.waitForTimeout(500);
  await shot(page, '2-toolpaths');
  await page.getByTestId('layer-slider').fill('0');

  // 6. Start: it heats first (temperatures rise, fans and sound follow), then prints.
  // Watch the heating in real time (about 4 °C a second for the hot end), then speed up.
  await page.getByTestId('playback').selectOption('1');
  await page.getByTestId('start-print').click();
  await expect(status(page)).toHaveAttribute('data-state', 'heating', { timeout: 30_000 });
  const t0 = Number(await page.getByTestId('temp-nozzle').innerText());
  expect(t0).toBeLessThan(60);
  await expect.poll(async () => Number(await page.getByTestId('temp-nozzle').innerText()), { timeout: 30_000 }).toBeGreaterThan(t0 + 20);
  await page.getByTestId('playback').selectOption('60');
  await expect(status(page)).toHaveAttribute('data-signals', /start/);
  await expect(status(page)).toHaveAttribute('data-state', 'printing', { timeout: 120_000 });
  // 7. Watch the nozzle lay down the first layers; the stepper sounds follow the moving axes.
  await expect.poll(async () => Number(await status(page).getAttribute('data-layer')), { timeout: 120_000 }).toBeGreaterThanOrEqual(1);
  await expect(status(page)).toHaveAttribute('data-sounds', /\b[xye]\b/);
  await page.getByText('Camera follows the nozzle').click();
  await page.waitForTimeout(1200);
  await shot(page, '3-first-layers');

  // 8–9. Pause: the machine stops after the current move and the motors fall silent.
  await page.getByTestId('pause').click();
  await expect(status(page)).toHaveAttribute('data-state', 'paused', { timeout: 30_000 });
  await expect(status(page)).not.toHaveAttribute('data-sounds', /\b[xyze]\b/);
  const pausedAt = await status(page).getAttribute('data-progress');
  const beadsAt = await status(page).getAttribute('data-beads');
  await page.waitForTimeout(1000);
  await expect(status(page)).toHaveAttribute('data-progress', pausedAt!);
  await expect(status(page)).toHaveAttribute('data-beads', beadsAt!);

  // 10. Resume, faster, and watch it build up.
  await page.getByTestId('resume').click();
  await page.getByTestId('playback').selectOption('3000');
  await expect.poll(async () => Number(await status(page).getAttribute('data-layer')), { timeout: 300_000 }).toBeGreaterThanOrEqual(60);
  await shot(page, '4-half-printed');

  // 11. Finish: every extrusion move of the file became plastic on the bed.
  await expect(status(page)).toHaveAttribute('data-state', 'done', { timeout: 400_000 });
  await expect(status(page)).toContainText('Layer 130 of 130');
  await expect(status(page)).toHaveAttribute('data-beads', String(extrusions));
  await expect(status(page)).toHaveAttribute('data-signals', /done/);
  await expect(status(page)).not.toHaveAttribute('data-sounds', /\b[xyze]\b/);

  // 12. Inspect the finished digital wheel layer by layer, then as a whole.
  await page.getByText('Camera follows the nozzle').click();
  await page.getByTestId('layer-slider').fill('64');
  await page.waitForTimeout(600);
  await shot(page, '5-inspect-layer-65');
  await page.getByTestId('inspect-done').click();
  await page.waitForTimeout(1200);
  await shot(page, '6-finished-wheel');

  // 13. "Your Virtual Print Is Complete!" — save it to My Engineering Parts (browser storage; account storage is a later milestone).
  const done = page.getByTestId('print-complete');
  await expect(done).toContainText('Your Virtual Print Is Complete!');
  await expect(done).toContainText('Recorded in this project');
  await page.getByTestId('save-printed').click();
  await expect(page.getByTestId('workshop-console')).toContainText('Robot wheel saved to My Engineering Parts');
  await expect(page.getByTestId('guide').locator('li.done')).toHaveCount(10);

  // Export printable files: a binary STL whose size matches its triangle count, and a 3MF (ZIP) package.
  await page.getByTestId('export-files').click();
  const [stl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-stl').click()]);
  const stlBuf = readFileSync(await stl.path());
  expect(stlBuf.length).toBe(84 + stlBuf.readUInt32LE(80) * 50);
  const [mf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-3mf').click()]);
  const mfBuf = readFileSync(await mf.path());
  expect(mfBuf.subarray(0, 2).toString('latin1')).toBe('PK');
  expect(mfBuf.toString('latin1')).toContain('3D/3dmodel.model');

  // Assemble My Project: straight into the assembly with the printed wheel placed and selected.
  await page.getByTestId('assemble-project').click();
  await expect(page.getByRole('tab', { name: 'Assemble' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('body-properties').getByRole('textbox').first()).toHaveValue('Robot wheel');
  await expect(page.getByTestId('workshop-library')).toContainText('Assembly tree (1)');
  await expect(page.getByTestId('workshop-library')).toContainText('printed in PLA');   // the library is back in Assemble mode
  await page.getByTestId('workshop-library').getByRole('button', { name: 'Robot wheel', exact: true }).click();
  await page.keyboard.press('Escape');
  await shot(page, '7-assemble');
  expect(errors).toEqual([]);
});

test('emergency stop, reset, and the filament-runout training scenario', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'Printer practice');
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('save-part').click();
  await page.getByRole('tab', { name: '3D print' }).click();
  await powerOnAndHome(page);
  await slice(page, 'New part (rev 1)');
  await sendToPrinter(page);

  // Emergency stop mid-print: everything stops, the heaters go off, homing is lost.
  await page.getByTestId('playback').selectOption('10');
  await page.getByTestId('start-print').click();
  await expect(status(page)).toHaveAttribute('data-state', 'printing', { timeout: 60_000 });
  await page.getByTestId('estop').click();
  await expect(status(page)).toHaveAttribute('data-state', 'estop');
  await expect(status(page)).toContainText('/0 °C');
  await expect(status(page)).toContainText('X ?');
  await expect(status(page)).toHaveAttribute('data-signals', /alarm/);
  const frozen = await status(page).getAttribute('data-progress');
  await page.waitForTimeout(800);
  await expect(status(page)).toHaveAttribute('data-progress', frozen!);
  await expect(page.getByTestId('jog-x+10')).toBeDisabled();
  await expect(page.getByTestId('home-all')).toBeDisabled();
  await page.getByTestId('reset').click();
  await expect(status(page)).toHaveAttribute('data-state', 'idle');
  await shot(page, '8-estop-reset');

  // Training scenario: filament runs out at layer 3 with a sensor → the printer pauses itself.
  await page.getByText('Practise faults (training scenarios)').click();
  await page.getByTestId('sc-runout').check();
  await page.getByTestId('printer-panel').locator('input.ws-num').first().fill('3');
  await page.getByTestId('apply-scenario').click();
  await page.getByTestId('start-print').click();
  await expect(status(page)).toHaveAttribute('data-state', 'runout', { timeout: 120_000 });
  await expect(page.getByTestId('workshop-console')).toContainText('Training scenario: filament ran out at layer 3');
  await expect(status(page)).toHaveAttribute('data-signals', /runout/);
  await page.getByTestId('load-filament').click();
  await page.getByTestId('resume').click();
  await page.getByTestId('playback').selectOption('3000');   // the rest of the print, quickly
  await expect(status(page)).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
  expect(errors).toEqual([]);
});

test('the next-step bar alone takes a beginner from power-on to a finished print', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'First print');
  await page.getByRole('button', { name: 'Design Blank part' }).click();
  await expect(page.getByTestId('part-result')).toContainText('watertight', { timeout: 60_000 });
  await page.getByTestId('save-part').click();
  await page.getByRole('tab', { name: '3D print' }).click();
  const bar = page.getByTestId('next-step'), go = page.getByTestId('next-step-action');
  await expect(bar).toContainText('Step 1: switch the printer on');
  await go.click();
  await expect(bar).toContainText('Step 2: home the axes');
  await go.click();
  await expect(bar).toContainText('Step 3: slice New part', { timeout: 60_000 });
  await go.click();
  await expect(bar).toContainText('Step 4: send the G-code to the printer', { timeout: 120_000 });
  await go.click();
  await expect(bar).toContainText('Step 5: start printing');
  await expect(go).toHaveText('▶ Start print');
  await page.getByTestId('playback').selectOption('60');
  await go.click();
  await expect(bar).toContainText(/Heating|Homing|Printing/);
  await expect(bar).toContainText('✓ Print finished', { timeout: 180_000 });
  await expect(page.getByTestId('print-complete')).toContainText('Your Virtual Print Is Complete!');
  expect(errors).toEqual([]);
});

test('on the machine: turn on, Print… a ready-made design, Start, and it prints — from an empty project', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshProject(page, 'Machine controls');
  await page.getByRole('tab', { name: '3D print' }).click();
  // As in a learner's screenshot: the side panel is closed. The controls on the machine must still be there.
  await page.getByRole('button', { name: 'Hide Printer' }).click();
  await expect(page.getByTestId('printer-panel')).toHaveCount(0);
  const controls = page.getByTestId('machine-controls');
  await expect(controls).toBeVisible();
  await expect(controls).toContainText('Off');
  await page.getByTestId('machine-on').click();
  await expect(controls).toContainText('Ready');
  await page.getByTestId('machine-print').click();
  const chooser = page.getByTestId('print-chooser');
  await expect(chooser).toContainText('What do you want to print?');
  await expect(chooser).toContainText('Robot wheel (TT motor)');
  await page.getByTestId('choose-template-blank').click();
  // It is added to the project, sliced and loaded: the machine offers Start.
  await expect(page.getByTestId('machine-start')).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId('workshop-console')).toContainText('New part added to this project for printing.');
  await page.getByTestId('machine-speed').selectOption('10');
  await page.getByTestId('machine-start').click();
  await expect(page.getByTestId('machine-pause')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('machine-speed').selectOption('3000');
  await expect(controls).toContainText('Finished', { timeout: 180_000 });
  await expect(page.getByTestId('machine-print')).toHaveText('Print…');   // ready for the next one
  // Off switch on the machine.
  await page.getByTestId('machine-power').click();
  await expect(controls).toContainText('Off');
  expect(errors).toEqual([]);
});

test('a share link opens the toy dog in the printer, ready to start; it prints and can be shared again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Build the link the same way the app does (the part travels after #, never to the server).
  const { PART_TEMPLATES } = await import('../../src/lib/workshop/catalog');
  const dog = { ...PART_TEMPLATES.find((t) => t.id === 'toy-dog')!.make(), id: 'x', name: 'Toy dog' };
  const payload = Buffer.from(JSON.stringify({ ...dog, id: 'shared', revision: 1 })).toString('base64url');
  await page.goto('/workshop');
  await page.evaluate(() => { localStorage.removeItem('stembuild-workshop-project-v1'); localStorage.removeItem('stembuild-workshop-myparts-v1'); });
  await page.goto(`/workshop#print=${payload}`);
  await page.reload();
  // Straight into the printer: switched on, the dog sliced and loaded, Start waiting.
  await expect(page.getByTestId('machine-start')).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId('machine-controls')).toContainText('Toy dog');
  expect(page.url()).not.toContain('#print=');   // the link is used once, then cleared
  await page.getByTestId('machine-speed').selectOption('3000');
  await page.getByTestId('machine-start').click();
  await expect(status(page)).toHaveAttribute('data-state', 'done', { timeout: 300_000 });
  await page.getByTestId('save-printed').click();
  await expect(page.getByTestId('workshop-console')).toContainText('Toy dog saved to My Engineering Parts');
  // And it can be shared on.
  await page.getByTestId('print-complete').getByTestId('share-part').click();
  await expect(page.getByTestId('share-link')).toHaveValue(/\/workshop#print=/);
  expect(errors).toEqual([]);
});
