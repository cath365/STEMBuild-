import { test, expect, type Page } from '@playwright/test';

// The learner's MicroPython runs on the official MicroPython WebAssembly interpreter, connected to
// the parts fitted on the 3D ESP32 board.
test.describe.configure({ timeout: 600_000 });
const shots = process.env.HW_SHOTS_DIR;

async function placeAt(page: Page, position: RegExp, part: string) {
  await page.getByRole('tab', { name: 'Inspect' }).click();
  const back = page.getByRole('button', { name: '← All positions' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('button', { name: position }).click();
  await page.locator('.hw-place-list').getByRole('button', { name: part, exact: true }).click();
}
async function loadExample(page: Page, title: string) {
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByLabel('Example').selectOption({ label: title });
}
const consoleBox = (page: Page) => page.locator('.hw-console');

test('real MicroPython drives the virtual ESP32: blink, button and a DHT22 on the OLED', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  page.on('dialog', (d) => void d.accept());
  await page.goto('/hardware-lab');
  await page.evaluate(() => localStorage.removeItem('stembuild-hwlab-v1'));
  await page.goto('/hardware-lab?board=esp32');
  await expect(page.locator('.hw-canvas')).toBeVisible({ timeout: 120_000 });
  expect(await page.evaluate(() => crossOriginIsolated), 'page is cross-origin isolated for live inputs').toBe(true);

  await placeAt(page, /^U1 ESP32 DevKitC/, 'ESP32 DevKitC (38-pin)');
  await placeAt(page, /^J1 USB-C power/, 'USB-C power supply, 5 V 3 A');
  await placeAt(page, /^R1 LED resistor/, '220 Ω resistor');
  await placeAt(page, /^LED1 LED on GPIO2/, 'Red LED, 5 mm');
  await placeAt(page, /^SW1 Push button/, 'Push button, 6 × 6 mm');

  // 1. Blink: the console shows the program's own prints; the LED follows GPIO2.
  await loadExample(page, 'Blink the LED on GPIO2');
  await page.getByRole('button', { name: '▶ Run on the virtual ESP32' }).click();
  await expect(consoleBox(page)).toContainText('LED on', { timeout: 120_000 });
  await expect(consoleBox(page)).toContainText('LED off', { timeout: 30_000 });
  await expect(page.locator('.hw-fn', { hasText: 'ESP32 running YOUR MicroPython program' })).toBeVisible();
  await page.getByRole('button', { name: '■ Stop' }).click();

  // 2. Button: holding the bench button pulls GPIO15 low while the program runs.
  await loadExample(page, 'Button on GPIO15 controls the LED');
  await page.getByRole('button', { name: '▶ Run on the virtual ESP32' }).click();
  await expect(consoleBox(page)).toContainText('released', { timeout: 120_000 });
  const hold = page.getByRole('button', { name: 'Hold the button' });
  await hold.dispatchEvent('pointerdown');
  await expect(consoleBox(page)).toContainText('pressed', { timeout: 15_000 });
  await expect(page.locator('.hw-fn', { hasText: 'LED on GPIO2' })).toContainText('Your program sets GPIO2 HIGH');
  await page.getByRole('button', { name: 'Button held' }).dispatchEvent('pointerup');
  await page.getByRole('button', { name: '■ Stop' }).click();

  // 3. Without the OLED fitted the program gets a real I²C error; with it, the display shows the reading.
  await loadExample(page, 'DHT22 temperature on the OLED');
  await page.getByRole('button', { name: '▶ Run on the virtual ESP32' }).click();
  await expect(consoleBox(page)).toContainText(/OSError|ENODEV|19/, { timeout: 120_000 });
  await placeAt(page, /^J3 OLED header/, '0.96″ OLED display, I²C (SSD1306)');
  await placeAt(page, /^J2 DHT22 header/, 'DHT22 temperature & humidity module');
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByRole('button', { name: '▶ Run on the virtual ESP32' }).click();
  await expect(consoleBox(page)).toContainText("I2C devices: ['0x3c']", { timeout: 120_000 });
  await expect(consoleBox(page)).toContainText('temp: 24', { timeout: 30_000 });
  await expect(page.locator('.hw-fn', { hasText: 'OLED on I²C' })).toContainText('Showing what your program drew');
  if (shots) await page.screenshot({ path: `${shots}/esp32-micropython.png` });
  await page.getByRole('button', { name: '■ Stop' }).click();
});
