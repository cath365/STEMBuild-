import { test, expect, type Page } from '@playwright/test';

// 3D Hardware Lab: real pointer input on the WebGL canvas, guided assembly, validation,
// persistence and account saving. Run with TEST_WEBGL=true for a software WebGL renderer.
type Doc = { boardId: string; mode: string; placements: { id: string; part: string; slot: string; rot: number }[] };
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-hwlab-v1') ?? 'null') as Doc | null);
const shots = process.env.HW_SHOTS_DIR;
// Software WebGL (TEST_WEBGL) on a modest laptop is far slower than a real GPU: allow it the time.
test.describe.configure({ timeout: 600_000 });

async function open(page: Page, width = 1366, height = 768) {
  await page.setViewportSize({ width, height });
  await page.goto('/hardware-lab');
  await page.evaluate(() => localStorage.removeItem('stembuild-hwlab-v1'));
  await page.reload();
  await expect(page.locator('.hw-canvas')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => Boolean((document.querySelector('.hw-canvas-wrap') as HTMLElement & { hwScene?: unknown })?.hwScene));
  await page.waitForTimeout(700); // camera settles
}

async function slotPoint(page: Page, slot: string) {
  return page.evaluate((id) => (document.querySelector('.hw-canvas-wrap') as HTMLElement & { hwScene: { screenPoint: (s: string) => { x: number; y: number } } }).hwScene.screenPoint(id), slot);
}

test('click-to-place, drag from the library, move a part, and the lesson advances only on correct placement', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Step 1/9', { exact: false })).toBeVisible();

  // Pick up the USB cable from the guide and click its position in 3D.
  await page.getByRole('button', { name: /Pick up the USB-B cable/ }).click();
  let p = await slotPoint(page, 'J1');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await stored(page))?.placements.map((x) => x.slot)).toEqual(['J1']);
  await expect(page.locator('.hw-bench-power')).toContainText('Powered');

  // Drag a resistor from the library and drop it on R1.
  const target = await slotPoint(page, 'R1');
  const wrap = page.locator('.hw-canvas-wrap');
  const box = (await wrap.boundingBox())!;
  await page.locator('.hw-lib').getByRole('button', { name: '220 Ω resistor' }).dragTo(wrap, { targetPosition: { x: target.x - box.x, y: target.y - box.y } });
  await expect.poll(async () => (await stored(page))?.placements.find((x) => x.slot === 'R1')?.part).toBe('res-220');

  // Put the LED in backwards via the keyboard-friendly Positions list: the step must not complete.
  await page.getByRole('tab', { name: 'Inspect' }).click();
  await page.getByRole('button', { name: '← All positions' }).click();
  await page.getByRole('button', { name: /LED1 LED on D13: empty/ }).click();
  await page.locator('.hw-place-list').getByRole('button', { name: 'Red LED, 5 mm' }).click();
  await page.getByRole('button', { name: 'Turn 180°' }).click();
  await expect(page.locator('.hw-inspect')).toContainText('backwards');
  await page.getByRole('tab', { name: 'Guide' }).click();
  await expect(page.locator('.hw-step.current')).toContainText('Fit the LED');
  await expect(page.locator('.hw-fn', { hasText: 'LED on D13' })).toContainText('Not working');

  // Turn it the right way: the step completes and the LED works.
  await page.getByRole('tab', { name: 'Inspect' }).click();
  await page.getByRole('button', { name: 'Turn 180°' }).click();
  await page.getByRole('tab', { name: 'Guide' }).click();
  await expect(page.locator('.hw-step.current')).toContainText('Fit the buzzer');
  await expect(page.locator('.hw-fn', { hasText: 'LED on D13' })).toContainText('Working');

  // Drag the fitted resistor in 3D onto a position it cannot fit: it stays put.
  p = await slotPoint(page, 'R1');
  const q = await slotPoint(page, 'J3');
  await page.mouse.move(p.x, p.y - 3);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 12 });
  await page.mouse.up();
  expect((await stored(page))?.placements.find((x) => x.part === 'res-220')?.slot).toBe('R1');
  if (shots) await page.screenshot({ path: `${shots}/hwlab-1366-uno.png` });

  // Undo and redo work, and the assembly survives a reload.
  await page.locator('.hw-stage').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await stored(page))?.placements.find((x) => x.slot === 'LED1')?.rot).toBe(180);
  await page.keyboard.press('Control+y');
  await page.reload();
  await expect(page.locator('.hw-canvas')).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => (await stored(page))?.placements.length).toBe(3);
  await expect(page.locator('.hw-fn', { hasText: 'LED on D13' })).toContainText('Working');
});

test('free build reports faults: reversed module, wrong header, missing parts', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Free build' }).click();
  await page.getByRole('tab', { name: 'Inspect' }).click();
  await page.getByRole('button', { name: /J5 OLED header .*: empty/ }).click();
  await page.locator('.hw-place-list').getByRole('button', { name: 'HC-SR04 ultrasonic sensor' }).click();
  await page.getByRole('tab', { name: /Check/ }).click();
  await expect(page.locator('.hw-checkpanel')).toContainText('VCC lands on GND');
  await expect(page.locator('.hw-checkpanel')).toContainText('Still to fit');
  await expect(page.locator('.hw-verdict')).toHaveClass(/bad/);
});

test('every board loads, with exploded, x-ray and camera views', async ({ page }) => {
  await open(page);
  for (const name of ['ESP32 training board', 'Raspberry Pi–style computer', 'STEMBuild Trainer PCB', 'Arduino Uno training assembly']) {
    await page.locator('.hw-board-pick select').selectOption({ label: name });
    await expect(page.locator('.hw-inspect, .hw-guide').first()).toBeVisible();
    await page.getByRole('button', { name: 'Exploded' }).click();
    await page.getByRole('button', { name: 'X-ray' }).click();
    await page.getByRole('button', { name: 'Top' }).click();
    await page.waitForTimeout(600);
    if (shots) await page.screenshot({ path: `${shots}/hwlab-1366-${name.split(' ')[0].toLowerCase()}-exploded.png` });
    await page.getByRole('button', { name: 'Exploded' }).click();
    await page.getByRole('button', { name: 'X-ray' }).click();
    await page.getByRole('button', { name: '3D' }).click();
  }
  // Frame rate check while idle-animating.
  const fps = await page.evaluate(() => new Promise<number>((resolve) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else resolve(n / 2); }; requestAnimationFrame(f); }));
  console.log(`frames per second (this machine, software WebGL if TEST_WEBGL): ${fps.toFixed(1)}`);
  expect(fps).toBeGreaterThan(3);
});

test('a signed-in learner saves an assembly and reopens it; another account cannot see it', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/login');
  await page.getByLabel('Email').fill('demo.student@stembuild.local');
  await page.getByLabel('Password').fill('ChangeMe-Student-2026!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/dashboard/);
  await open(page);
  await page.locator('.ms-name input').fill('E2E saved shield');
  await page.getByRole('tab', { name: 'Inspect' }).click();
  await page.getByRole('button', { name: /R1 LED resistor: empty/ }).click();
  await page.locator('.hw-place-list').getByRole('button', { name: '1 kΩ resistor' }).click();
  await page.locator('.hw-menu > summary').click();
  await page.getByRole('button', { name: 'Save to account' }).click();
  await expect(page.locator('.hw-menu-body')).toContainText('Saved to your account');

  // Clear the browser copy, then reopen from the account.
  await page.evaluate(() => localStorage.removeItem('stembuild-hwlab-v1'));
  await page.reload();
  await expect(page.locator('.hw-canvas')).toBeVisible({ timeout: 60_000 });
  await page.locator('.hw-menu > summary').click();
  await page.getByRole('button', { name: /E2E saved shield/ }).first().click();
  await expect.poll(async () => (await stored(page))?.placements.map((x) => x.part)).toEqual(['res-1k']);

  const other = await browser.newPage();
  await other.goto('/login');
  await other.getByLabel('Email').fill('demo.teacher@stembuild.local');
  await other.getByLabel('Password').fill('ChangeMe-Teacher-2026!');
  await other.getByRole('button', { name: 'Sign in', exact: true }).click();
  await other.waitForURL(/dashboard/);
  await other.goto('/hardware-lab');
  await expect(other.locator('.hw-canvas')).toBeVisible({ timeout: 60_000 });
  await other.locator('.hw-menu > summary').click();
  await expect(other.locator('.hw-menu-body')).not.toContainText('E2E saved shield');
});

for (const [w, h] of [[360, 740], [768, 1024], [1920, 1080]] as const) {
  test(`usable at ${w}×${h}`, async ({ page }) => {
    await open(page, w, h);
    const canvas = (await page.locator('.hw-canvas').boundingBox())!;
    expect(canvas.width).toBeGreaterThan(w * 0.5);
    expect(canvas.height).toBeGreaterThan(200);
    // Toolbar controls stay reachable.
    await expect(page.getByRole('button', { name: 'Exploded' })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/hwlab-${w}.png` });
  });
}
