import { test, expect, type Page } from '@playwright/test';

// ESP32 release-safety checks in a real browser.
//  • Virtual ESP32: all five examples, infinite-loop recovery, sandbox, output limits (real MicroPython).
//  • Real-board workflow against a SIMULATED Web Serial device that speaks MicroPython's raw REPL.
//    This checks STEMBuild's side of the protocol and its safety prompts; it is not a physical board.
test.describe.configure({ timeout: 600_000 });

async function placeAt(page: Page, position: RegExp, part: string) {
  await page.getByRole('tab', { name: 'Inspect' }).click();
  const back = page.getByRole('button', { name: '← All positions' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('button', { name: position }).click();
  await page.locator('.hw-place-list').getByRole('button', { name: part, exact: true }).click();
}
const consoleBox = (page: Page) => page.locator('.hw-console');
async function setCode(page: Page, code: string) {
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByLabel('MicroPython program').fill(code);
}
async function run(page: Page) { await page.getByRole('button', { name: '▶ Run on the virtual ESP32' }).click(); }
async function stop(page: Page) { await page.getByRole('button', { name: '■ Stop' }).click(); }

async function fullBoard(page: Page) {
  await page.goto('/hardware-lab');
  await page.evaluate(() => localStorage.removeItem('stembuild-hwlab-v1'));
  await page.goto('/hardware-lab?board=esp32');
  await expect(page.locator('.hw-canvas')).toBeVisible({ timeout: 120_000 });
  for (const [pos, part] of [
    [/^U1 ESP32 DevKitC/, 'ESP32 DevKitC (38-pin)'], [/^J1 USB-C power/, 'USB-C power supply, 5 V 3 A'],
    [/^R1 LED resistor/, '220 Ω resistor'], [/^LED1 LED on GPIO2/, 'Red LED, 5 mm'],
    [/^J4 HC-SR04 header/, 'HC-SR04 ultrasonic sensor'], [/^R2 Divider top/, '1 kΩ resistor'], [/^R3 Divider bottom/, '2 kΩ resistor'],
    [/^J5 Relay header/, '1-channel relay module, 5 V'],
  ] as [RegExp, string][]) await placeAt(page, pos, part);
}

test('virtual ESP32: distance and relay examples, infinite-loop recovery, sandbox and output limits', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  page.on('dialog', (d) => void d.accept());
  await fullBoard(page);

  // Example 4: HC-SR04 through the divider; the reading follows the distance slider.
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByLabel('Example').selectOption({ label: 'HC-SR04 distance (through the divider)' });
  await run(page);
  await expect(consoleBox(page)).toContainText('distance: 40.0 cm', { timeout: 120_000 });
  await stop(page);

  // Example 5: the relay follows GPIO26 (active-LOW).
  await page.getByLabel('Example').selectOption({ label: 'Relay on GPIO26 (active-LOW)' });
  await run(page);
  await expect(consoleBox(page)).toContainText('relay ON', { timeout: 120_000 });
  await expect(page.locator('.hw-fn', { hasText: 'Relay on GPIO26' })).toContainText('coil is energised');
  await stop(page);

  // An infinite loop with no sleep: the page stays responsive and Stop recovers.
  await setCode(page, 'n = 0\nwhile True:\n    n += 1\n');
  await run(page);
  await page.waitForTimeout(3000);
  const t0 = Date.now();
  await page.getByRole('tab', { name: 'Guide' }).click();         // the UI still responds
  await page.getByRole('tab', { name: 'Code' }).click();
  expect(Date.now() - t0).toBeLessThan(5000);
  await stop(page);
  await expect(consoleBox(page)).toContainText('Stopped.');

  // Sandbox: no network or storage APIs reach the learner's code.
  await setCode(page, 'import js\nfor name in ("fetch", "XMLHttpRequest", "WebSocket", "indexedDB", "importScripts"):\n    print(name, getattr(js, name, None))\nprint("sandbox-checked")\n');
  await run(page);
  await expect(consoleBox(page)).toContainText('sandbox-checked', { timeout: 120_000 });
  const out = await consoleBox(page).innerText();
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'indexedDB', 'importScripts']) expect(out, `${name} must be unavailable`).toMatch(new RegExp(`${name} (None|<?undefined>?)`));

  // Output flood: printing in a tight loop is rate-limited, not allowed to freeze the page.
  await setCode(page, 'while True:\n    print("x")\n');
  await run(page);
  await expect(consoleBox(page)).toContainText('lines not shown', { timeout: 120_000 });
  await stop(page);
});

test('real-board workflow (SIMULATED serial device): confirmations, device filter, main.py backup, stop and unplug', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  // A fake board: MicroPython raw REPL over a fake Web Serial port. Records every byte the page sends.
  await page.addInitScript(() => {
    const w = window as unknown as { __serial: { filters: unknown; sent: string; unplug: () => void; opened: number } };
    w.__serial = { filters: null, sent: '', unplug: () => {}, opened: 0 };
    const enc = new TextEncoder(), dec = new TextDecoder();
    Object.defineProperty(navigator, 'serial', { value: {
      requestPort: async (opts: { filters: unknown }) => {
        w.__serial.filters = opts?.filters ?? null;
        let push: ((s: string) => void) | null = null, fail: ((e: Error) => void) | null = null;
        const readable = new ReadableStream<Uint8Array>({ start(c) { push = (s) => c.enqueue(enc.encode(s)); fail = (e) => c.error(e); } });
        const writable = new WritableStream<Uint8Array>({ write(chunk) {
          const s = dec.decode(chunk);
          w.__serial.sent += s;
          if (s.includes('\x01')) push?.('raw REPL; CTRL-B to exit\r\n>');
          if (s.includes('\x04')) push?.('OKSaved main.py. Your previous main.py is kept as main.bak1.py.\r\n\x04\x04>');
        } });
        w.__serial.unplug = () => fail?.(new Error('device lost'));
        return { open: async () => { w.__serial.opened++; }, close: async () => {}, readable, writable };
      },
    } });
  });
  const dialogs: string[] = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.accept(); });
  await page.goto('/hardware-lab');
  await page.evaluate(() => localStorage.removeItem('stembuild-hwlab-v1'));
  await page.goto('/hardware-lab?board=esp32');
  await expect(page.locator('.hw-canvas')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByText('Run it on a real ESP32 (USB)').click();

  // Declining the warning sends nothing to the board.
  page.removeAllListeners('dialog');
  page.once('dialog', (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await page.getByRole('button', { name: 'Save as main.py…' }).click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __serial: { opened: number } }).__serial.opened)).toBe(0);
  expect(dialogs.at(-1)).toMatch(/REAL ESP32/);
  expect(dialogs.at(-1)).toMatch(/renamed to main\.bak1\.py/);

  // Accepting: the device chooser is filtered to ESP32 bridges; the backup runs before the write.
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.accept(); });
  await page.getByRole('button', { name: 'Save as main.py…' }).click();
  await expect(consoleBox(page)).toContainText('previous main.py is kept as main.bak1.py', { timeout: 30_000 });
  const s = await page.evaluate(() => (window as unknown as { __serial: { filters: { usbVendorId: number }[]; sent: string } }).__serial);
  expect(s.filters.map((f) => f.usbVendorId)).toEqual([0x10c4, 0x1a86, 0x0403, 0x303a]);
  expect(s.sent.indexOf('\x03')).toBeLessThan(s.sent.indexOf('\x01'));                 // interrupt, then raw REPL
  expect(s.sent.indexOf('os.rename("main.py", name)')).toBeLessThan(s.sent.indexOf('open("main.py", "w")'));

  // Stop sends Ctrl-C and leaves raw REPL; the UI resets for a reconnect.
  await page.getByRole('button', { name: '■ Stop and disconnect' }).click();
  await expect(consoleBox(page)).toContainText('Stopped and disconnected');
  const after = await page.evaluate(() => (window as unknown as { __serial: { sent: string } }).__serial.sent);
  expect(after.endsWith('\x03\x02')).toBe(true);
  await expect(page.getByRole('button', { name: 'Run on my ESP32' })).toBeEnabled();

  // Unplugging mid-run is reported and the buttons come back.
  await page.getByRole('button', { name: 'Run on my ESP32' }).click();
  await expect(consoleBox(page)).toContainText('Running on the real ESP32');
  await page.evaluate(() => (window as unknown as { __serial: { unplug: () => void } }).__serial.unplug());
  await expect(consoleBox(page)).toContainText('board was disconnected');
  await expect(page.getByRole('button', { name: 'Run on my ESP32' })).toBeEnabled();
});
