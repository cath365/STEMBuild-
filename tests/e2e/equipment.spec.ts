import { test, expect } from '@playwright/test';

test('virtual lab lists the new equipment', async ({ page }) => {
  await page.goto('/tools');
  for (const name of ['Sensor test bench', 'DC electronic load', 'Thermal camera', 'PCB design & prototyping', 'CAD & 3D printing lab', 'PLC training rig & HMI']) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
});

test('electronic load: drawing 1 A from a cell ticks the first training task', async ({ page }) => {
  await page.goto('/tools/electronic-load');
  await page.getByLabel('Set (A)').fill('1');
  await page.getByRole('button', { name: 'INPUT ON' }).click();
  await expect(page.getByTestId('training-panel')).toContainText('1 of 7');
  await expect(page.getByText(/\d\.\d{3} V/).first()).toBeVisible();
});

test('PLC trainer: the worked motor example passes commissioning', async ({ page }) => {
  await page.goto('/tools/plc-trainer');
  await page.getByRole('button', { name: 'Load worked example' }).click();
  await page.getByRole('button', { name: 'RUN', exact: true }).click();
  await page.getByRole('button', { name: 'Run commissioning test' }).click();
  await expect(page.getByText('PASS:').first()).toBeVisible();
  await expect(page.getByText('FAIL:')).toHaveCount(0);
});

test('PCB designer: DRC reports unrouted nets and files can be exported', async ({ page }) => {
  await page.goto('/tools/pcb-designer');
  await page.getByRole('button', { name: 'Run DRC' }).click();
  await expect(page.getByText(/is not connected to/).first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /led-B_Cu\.gbr/ }).click();
  expect((await download).suggestedFilename()).toBe('led-B_Cu.gbr');
});

test('3D printing: fitting an Arduino Uno and exporting STL', async ({ page }) => {
  await page.goto('/tools/3d-printing');
  await page.getByRole('button', { name: /Arduino Uno/ }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download STL/ }).click();
  expect((await download).suggestedFilename()).toBe('enclosure.stl');
  await expect(page.getByTestId('training-panel')).toContainText('of 7');
});

test('sensor bench and thermal camera render and respond', async ({ page }) => {
  await page.goto('/tools/sensor-bench');
  await expect(page.getByText('12 sensors')).toBeVisible();
  await page.getByRole('button', { name: 'Thermocouple + amplifier' }).click();
  await expect(page.getByText(/14-bit count/)).toBeVisible();

  await page.goto('/tools/thermal-camera');
  await page.getByRole('button', { name: 'Power ON' }).click();
  await expect(page.getByText(/Board ON/)).toBeVisible();
  await page.locator('canvas.eq-canvas').click({ position: { x: 260, y: 160 } });
  await expect(page.getByText(/Spot is on/)).toBeVisible();
});
