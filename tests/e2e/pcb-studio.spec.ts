import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createParser } from '@tracespace/parser';

// One complete project, as a learner would do it: blank schematic → wiring → Update PCB → placement →
// routing → ground plane → silkscreen → DRC → 3D → save / reopen → manufacturing files, which are
// then checked by an independent Gerber/Excellon parser.

test.setTimeout(420_000);

async function at(canvas: Locator, x: number, y: number) {
  const box = (await canvas.boundingBox())!;
  const s = Number(await canvas.getAttribute('data-scale')), cx = Number(await canvas.getAttribute('data-cx')), cy = Number(await canvas.getAttribute('data-cy'));
  return { x: box.x + box.width / 2 + (x - cx) * s, y: box.y + box.height / 2 + (y - cy) * s };
}
async function click(page: Page, canvas: Locator, x: number, y: number) {
  const p = await at(canvas, x, y);
  await page.mouse.click(p.x, p.y);
}
function unzip(buf: Buffer) {
  const files: Record<string, string> = {};
  const end = buf.length - 22;
  let off = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const size = buf.readUInt32LE(off + 20), nlen = buf.readUInt16LE(off + 28), local = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nlen).toString('utf8');
    files[name] = buf.subarray(local + 30 + nlen, local + 30 + nlen + size).toString('utf8');
    off += 46 + nlen;
  }
  return files;
}

test('LED board from a blank schematic to validated manufacturing files', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await page.goto('/pcb-studio');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const ws = page.getByTestId('workspace-pcb-studio');
  await expect(ws).toBeVisible();
  await ws.getByText('File ▾').click();
  await ws.getByRole('menuitem', { name: 'New blank board' }).click();
  await expect(page.getByTestId('pcb-status')).toContainText('New blank board');

  // Board outline: 30 × 20 mm with 1.5 mm corners.
  await page.getByTestId('board-w').fill('30');
  await page.getByTestId('board-h').fill('20');
  await page.getByTestId('board-r').fill('1.5');
  await page.getByTestId('apply-outline').click();
  await expect(page.getByTestId('pcb-status')).toContainText('30 × 20 mm');

  // Schematic: header J1 at (0,0), resistor R1 at (3,0), LED D1 at (10,0) (grid units).
  await ws.getByRole('button', { name: 'Schematic', exact: true }).click();
  await ws.getByRole('button', { name: 'Add Pin header 1×2, 2.54 mm' }).click();
  await ws.getByRole('button', { name: 'Add Resistor, ¼ W axial (0207)' }).click();
  await ws.getByRole('button', { name: 'Add LED, 5 mm THT' }).click();
  const sch = page.getByTestId('sch-canvas');
  await expect(sch.locator('[data-sym]')).toHaveCount(3);

  await ws.getByRole('button', { name: 'Wire', exact: true }).click();
  // J1.1 → R1.1
  await click(page, sch, -2, -0.5); await click(page, sch, 1, 0);
  // R1.2 → around → D1 anode
  await click(page, sch, 5, 0); await click(page, sch, 5, -3); await click(page, sch, 12, -3); await click(page, sch, 12, 0);
  // J1.2 → around → D1 cathode
  await click(page, sch, -2, 0.5); await click(page, sch, -2, 3); await click(page, sch, 8, 3); await click(page, sch, 8, 0);
  await expect(sch.locator('[data-wire]')).toHaveCount(8);
  // Name the nets.
  await ws.getByRole('button', { name: 'Label', exact: true }).click();
  await ws.getByLabel('Label net name').fill('GND');
  await click(page, sch, -2, 3);
  await ws.getByLabel('Label net name').fill('VCC');
  await click(page, sch, 1, -0.5);
  await ws.getByRole('button', { name: 'Select', exact: true }).first().click();

  await ws.getByRole('tab', { name: /Checks/ }).click();
  await expect(page.getByTestId('pcb-checks')).toContainText('No electrical rule problems');
  await page.getByTestId('update-pcb').click();
  await expect(page.getByTestId('pcb-status')).toContainText('Board updated from the schematic');
  await expect(page.getByTestId('pcb-checks')).toContainText('Board matches the schematic');

  // Place each part by selecting it on the schematic (cross-probing) and typing its board position.
  await ws.getByRole('tab', { name: 'Properties' }).click();
  for (const [sx, ref, x, y, rot] of [[0, 'J1', 6, 12, 90], [3, 'R1', 16, 8, 0], [10, 'D1', 21, 14.5, 0]] as const) {
    await click(page, sch, sx, 0);
    await expect(page.getByTestId('pcb-props-part')).toContainText(ref);
    await page.getByTestId('part-x').fill(String(x));
    await page.getByTestId('part-y').fill(String(y));
    await page.getByTestId('pcb-props-part').getByLabel('Rotation').selectOption(String(rot));
  }

  // Route on the top layer.
  await ws.getByRole('button', { name: 'Board', exact: true }).click();
  const pcb = page.getByTestId('pcb-canvas');
  await expect(pcb.locator('[data-rat]')).toHaveCount(3);
  await ws.getByRole('button', { name: 'Route', exact: true }).click();
  await click(page, pcb, 6, 10.73); await click(page, pcb, 10.92, 8);
  await click(page, pcb, 21.08, 8); await click(page, pcb, 22.27, 14.5);
  await expect(pcb.locator('[data-track]')).toHaveCount(2);
  await expect(pcb.locator('[data-rat]')).toHaveCount(1);

  // Ground plane on the bottom layer joins the two GND pads.
  await ws.getByLabel('Active layer', { exact: true }).selectOption('B.Cu');
  await page.getByTestId('pour-plane').click();
  await expect(pcb.locator('[data-rat]')).toHaveCount(0);

  // Silkscreen text.
  await ws.getByRole('button', { name: 'Text', exact: true }).click();
  await ws.getByLabel('Active layer', { exact: true }).selectOption('F.Cu');
  await click(page, pcb, 15, 18);
  await page.getByTestId('silk-text').fill('MY LED');

  // DRC: zero errors.
  await ws.getByRole('tab', { name: /Checks/ }).click();
  await page.getByTestId('run-drc').click();
  await expect(page.getByTestId('drc-summary')).toContainText('0 errors');

  // Learn: every beginner task is checked off except 3D and export, which come next.
  await ws.getByRole('tab', { name: 'Learn' }).click();
  await expect(page.getByTestId('pcb-tasks').locator('li.is-done')).toHaveCount(8);

  // 3D: generated from this layout.
  await ws.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('pcb-3d-info')).toContainText('3 component models', { timeout: 60_000 });
  await expect(page.getByTestId('pcb-3d-info')).toContainText('drilled holes');
  await page.getByRole('button', { name: 'Bottom', exact: true }).click();
  await page.getByRole('button', { name: 'Isometric', exact: true }).click();
  const glbDl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 3D (.glb)' }).click();
  const glb = readFileSync(await (await glbDl).path());
  expect(glb.subarray(0, 4).toString('latin1')).toBe('glTF');
  if (process.env.HW_SHOTS_DIR) await page.screenshot({ path: `${process.env.HW_SHOTS_DIR}/pcb-studio-3d.png` });

  // Save the project file and open it again: identical.
  await ws.getByText('File ▾').click();
  const saveDl = page.waitForEvent('download');
  await ws.getByRole('menuitem', { name: /Save project/ }).click();
  const projectPath = await (await saveDl).path();
  await ws.getByText('File ▾').click();
  await page.getByTestId('open-project').setInputFiles({ name: 'board.stembuild-pcb.json', mimeType: 'application/json', buffer: readFileSync(projectPath) });
  await expect(page.getByTestId('pcb-status')).toContainText('identical');

  // Manufacturing files.
  await ws.getByRole('tab', { name: 'Export' }).click();
  const zipDl = page.waitForEvent('download');
  await page.getByTestId('export-zip').click();
  const files = unzip(readFileSync(await (await zipDl).path()));
  const names = Object.keys(files);
  for (const suffix of ['F_Cu.gbr', 'B_Cu.gbr', 'F_Mask.gbr', 'B_Mask.gbr', 'F_Silkscreen.gbr', 'Edge_Cuts.gbr', 'PTH.drl', 'NPTH.drl', 'BOM.csv', 'pos.csv', '.stembuild-pcb.json']) expect(names.some((n) => n.endsWith(suffix)), suffix).toBe(true);
  for (const n of names.filter((x) => /\.(gbr|drl)$/.test(x))) {
    const p = createParser(); p.feed(files[n]); const tree = p.results();
    expect(tree.done, n).toBe(true);
    expect(tree.filetype, n).toBe(n.endsWith('.drl') ? 'drill' : 'gerber');
  }
  const pth = createParser(); pth.feed(files[names.find((n) => n.endsWith('PTH.drl') && !n.endsWith('NPTH.drl'))!]);
  expect(pth.results().children.filter((c) => c.type === 'graphic')).toHaveLength(6);
  expect(files[names.find((n) => n.endsWith('F_Cu.gbr'))!]).toContain('%TF.FileFunction,Copper,L1,Top*%');
  expect(files[names.find((n) => n.endsWith('B_Cu.gbr'))!]).toContain('G36*');
  await ws.getByRole('tab', { name: 'Learn' }).click();
  await expect(page.getByTestId('pcb-tasks').locator('li.is-done')).toHaveCount(10);

  // Reload the page: the design is still there.
  await page.reload();
  await ws.getByRole('button', { name: 'Board', exact: true }).click();
  await expect(page.getByTestId('pcb-canvas').locator('[data-track]')).toHaveCount(2);
  await expect(page.getByTestId('pcb-canvas').locator('[data-rat]')).toHaveCount(0);
});

test('starter designs load, keyboard shortcuts and undo work, and the schematic cross-highlights the board', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/pcb-studio');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const ws = page.getByTestId('workspace-pcb-studio');
  await ws.getByText('File ▾').click();
  await ws.getByRole('menuitem', { name: /ATmega328P minimum system/ }).click();
  await expect(page.getByTestId('pcb-status')).toContainText('ATmega328P');
  await ws.getByRole('button', { name: 'Split', exact: true }).click();
  // Click a schematic net label: the same net lights up on the board.
  await page.getByTestId('sch-canvas').locator('[data-label="RESET"]').first().click();
  await expect(page.getByTestId('pcb-canvas').locator('.pcb-hud')).toContainText('Net RESET');
  const tracks = () => page.getByTestId('pcb-canvas').locator('[data-track]').count();
  expect(await tracks()).toBe(0);
  // Route one connection, then undo / redo it from the keyboard.
  await ws.getByRole('button', { name: 'Board', exact: true }).click();
  const pcb = page.getByTestId('pcb-canvas');
  await ws.getByRole('button', { name: 'Route', exact: true }).click();
  const r2 = { x: 52, y: 22 + 5.08 }, d1a = { x: 53.27, y: 34 };
  await click(page, pcb, r2.x, r2.y); await click(page, pcb, d1a.x, d1a.y);
  await expect.poll(tracks).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(tracks).toBe(0);
  await page.keyboard.press('Control+y');
  await expect.poll(tracks).toBe(1);
  await page.getByTestId('pcb-canvas').locator('svg').focus();
  await page.keyboard.press('Escape');
  await ws.getByRole('tab', { name: /Checks/ }).click();
  await page.getByTestId('run-drc').click();
  await expect(page.getByTestId('drc-summary')).toContainText('errors');
  await page.locator('.pcb-issues li.is-error button').first().click();
  await expect(page.getByTestId('pcb-canvas').locator('[data-drc]').first()).toBeAttached();
});
