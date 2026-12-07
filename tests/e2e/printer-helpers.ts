import { expect, type Page } from '@playwright/test';

// Operating the virtual 3D printer from its control panel, as a learner does.

export const status = (page: Page) => page.getByTestId('printer-status');

export async function powerOnAndHome(page: Page) {
  await page.getByTestId('power').click();
  await expect(status(page)).toHaveAttribute('data-state', 'idle');
  await page.getByTestId('home-all').click();
  await expect(status(page)).toHaveAttribute('data-state', 'homing');
  await expect(status(page)).toHaveAttribute('data-state', 'idle', { timeout: 60_000 });
  await expect(status(page)).toContainText('X 0.0 Y 0.0 Z 0.00');
}

/** Slice the chosen part; returns the number of layers the report shows. */
export async function slice(page: Page, partLabel: string) {
  await page.getByTestId('print-part').selectOption({ label: partLabel });
  await page.getByTestId('slice').click();
  const report = page.getByTestId('slice-report');
  await expect(report).toContainText('✓ G-code checked', { timeout: 180_000 });
  return Number((await report.locator('b').first().innerText()).match(/(\d+) layers/)![1]);
}

export async function sendToPrinter(page: Page) {
  await page.getByTestId('send-to-printer').click();
  await expect(page.getByTestId('send-to-printer')).toHaveText('✓ Loaded in the printer');
}

/** Count extrusion moves — a G0/G1 that moves in X/Y and pushes filament (E > 0) — in G-code text, read independently of the app. */
export function extrusionMoves(gcode: string) {
  let n = 0, x = NaN, y = NaN;
  for (const line of gcode.split('\n')) {
    const code = line.split(';')[0].trim();
    if (/^G28\b/.test(code)) { x = 0; y = 0; continue; }
    if (!/^G[01]\b/.test(code)) continue;
    const X = code.match(/\bX(-?[\d.]+)/), Y = code.match(/\bY(-?[\d.]+)/), E = code.match(/\bE(-?[\d.]+)/);
    const nx = X ? Number(X[1]) : x, ny = Y ? Number(Y[1]) : y;
    if (E && Number(E[1]) > 0 && (nx !== x || ny !== y)) n++;
    x = nx; y = ny;
  }
  return n;
}
