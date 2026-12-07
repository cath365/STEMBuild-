import { test, expect, type Page } from '@playwright/test';

type Doc = { parts: { id: string; type: string; x: number; y: number }[]; wires: { a: string; b: string; points?: unknown[] }[] };
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-maker-studio-v1') ?? 'null') as Doc);

async function freshEmptyBench(page: Page) {
  await page.goto('/studio');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByText('File ▾').click();
  await page.getByLabel('Load an example').selectOption('empty');
  await page.getByText('File ▾').click();
}

/**
 * A point of empty canvas well away from every pin: clicking near a pin while wiring snaps the wire to
 * it (by design), so a bend point must be placed where nothing can be snapped to.
 */
async function emptyCanvasPoint(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.ms-canvas')!.getBoundingClientRect();
    const pins = [...document.querySelectorAll('[aria-label*="start a wire"], [aria-label*="connect here"], [aria-label*="(wire start)"]')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    let best: { x: number; y: number; d: number } | null = null;
    for (let fy = 0.08; fy < 0.95; fy += 0.04) for (let fx = 0.05; fx < 0.95; fx += 0.04) {
      const x = canvas.x + canvas.width * fx, y = canvas.y + canvas.height * fy;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !hit.closest('.ms-canvas') || hit.closest('[aria-label*="Arduino"], [role="button"], button, [data-part]')) continue;
      const d = Math.min(...pins.map((q) => Math.hypot(q.x - x, q.y - y)));
      if (!best || d > best.d) best = { x, y, d };
    }
    return best;
  });
}

/** A point on the element that is not covered by anything else (e.g. a wire drawn across it). */
async function grabPoint(page: Page, selector: string) {
  const box = (await page.locator(selector).first().boundingBox())!;
  const p = await page.evaluate(([sel, b]) => {
    const el = document.querySelector(sel as string)!;
    const bx = b as { x: number; y: number; width: number; height: number };
    for (let fy = 0.15; fy < 0.9; fy += 0.07) for (let fx = 0.2; fx < 0.85; fx += 0.1) {
      const x = bx.x + bx.width * fx, y = bx.y + bx.height * fy;
      const hit = document.elementFromPoint(x, y);
      if (hit && (el === hit || el.contains(hit))) return { x, y };
    }
    return null;
  }, [selector, box] as const);
  return p ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function center(page: Page, selector: string) {
  const box = (await page.locator(selector).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('success path: add a part, wire real pins, move it, reload and keep working', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await freshEmptyBench(page);
  const workspace = page.getByTestId('workspace-maker-studio');
  await page.getByRole('button', { name: 'Add LED', exact: true }).click();

  await workspace.getByRole('button', { name: 'Arduino pin 9: start a wire' }).click();
  await workspace.getByRole('button', { name: 'LED +: connect here' }).click();
  let doc = await stored(page);
  const led = doc.parts.find((p) => p.type === 'led')!;
  expect(doc.wires).toEqual([expect.objectContaining({ a: 'uno:D9', b: `${led.id}:anode` })]);

  // Drag the LED by its body: the wire stays attached to the same pin.
  const from = await grabPoint(page, `[data-part="${led.id}"] .studio-part-body`);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 140, from.y + 50, { steps: 8 });
  await page.mouse.up();
  doc = await stored(page);
  const moved = doc.parts.find((p) => p.id === led.id)!;
  expect(moved.x).not.toBe(led.x);
  expect(doc.wires[0].b).toBe(`${led.id}:anode`);
  const wireEnd = await page.locator('[data-wire] path').last().getAttribute('d');
  const pin = await page.locator(`[data-endpoint="${led.id}:anode"] .studio-pin-dot`).getAttribute('cx');
  expect(wireEnd).toContain(String(Number(pin)));

  // Undo the move, redo it.
  await page.locator('.ms-canvas').focus();
  await page.keyboard.press('Control+z');
  expect((await stored(page)).parts.find((p) => p.id === led.id)!.x).toBe(led.x);
  await page.keyboard.press('Control+y');
  expect((await stored(page)).parts.find((p) => p.id === led.id)!.x).toBe(moved.x);

  await page.reload();
  await expect(page.locator('.ms-canvas')).toHaveAttribute('aria-label', /1 parts, 1 wires/);
  expect((await stored(page)).parts.find((p) => p.id === led.id)!.x).toBe(moved.x);
});

test('breadboard: a dropped LED plugs into holes and joins the strips', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await freshEmptyBench(page);
  await page.getByRole('button', { name: 'Add Breadboard (400 holes)', exact: true }).click();
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.getByRole('button', { name: 'Add LED', exact: true }).click();
  const doc = await stored(page);
  const bb = doc.parts.find((p) => p.type === 'breadboard')!, led = doc.parts.find((p) => p.type === 'led')!;
  const hole = await center(page, `[data-endpoint="${bb.id}:a10"]`);
  const anode = await center(page, `[data-endpoint="${led.id}:anode"]`);
  const body = await center(page, `[data-part="${led.id}"] .studio-part-body`);
  await page.mouse.move(body.x, body.y - 10);
  await page.mouse.down();
  await page.mouse.move(body.x + (hole.x - anode.x), body.y - 10 + (hole.y - anode.y), { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect(page.getByText('2 legs in breadboard holes')).toBeVisible();
  // Hovering a hole in the same strip shows the LED leg as connected.
  await page.locator(`[data-endpoint="${bb.id}:c10"]`).hover();
  await expect(page.locator('.ms-tooltip')).toContainText('LED +');
});

test('wire tools: bend points, recolour, and the connection check', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await freshEmptyBench(page);
  const ws = page.getByTestId('workspace-maker-studio');
  await ws.getByRole('button', { name: 'Arduino pin 5V: start a wire' }).click();
  const spot = (await emptyCanvasPoint(page))!;
  expect(spot.d).toBeGreaterThan(60);                                // far from every pin, so it is a bend, not a connection
  await page.mouse.click(spot.x, spot.y);
  await ws.getByRole('button', { name: 'Arduino pin GND: connect here' }).first().click();
  const doc = await stored(page);
  expect(doc.wires[0].points?.length).toBe(1);
  await page.getByRole('tab', { name: /Check/ }).click();
  await expect(page.getByText(/Short circuit: 5V is connected straight to GND/).first()).toBeVisible();
  // The new wire is selected after connecting, so the inspector shows it.
  await page.getByRole('tab', { name: 'Inspector' }).click();
  await page.getByRole('button', { name: 'green wire' }).click();
  expect(['green']).toContain((await page.evaluate(() => JSON.parse(localStorage.getItem('stembuild-maker-studio-v1')!).wires[0].colour)));
});

for (const [w, h] of [[360, 740], [768, 1024], [1366, 768], [1920, 1080]] as const) {
  test(`workspace fills the screen at ${w}×${h} without horizontal scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/studio');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    const canvas = page.locator('.ms-canvas');
    await expect(canvas).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const ws = page.getByTestId('workspace-maker-studio');
    // Collapse both side panels if they are open, then the canvas should use nearly all the width.
    for (const name of ['Components', 'Properties']) {
      const hide = ws.getByRole('button', { name: `Hide ${name}` });
      if (await hide.count()) await hide.click();
    }
    const box = (await canvas.boundingBox())!;
    expect(box.width).toBeGreaterThan(w * 0.9);
    expect(box.height).toBeGreaterThan(h * 0.5);
  });
}

test('panels resize and remember; fullscreen toggles', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/studio');
  const right = page.locator('.ws-right');
  const before = (await right.boundingBox())!.width;
  const handle = page.getByRole('separator', { name: 'Resize Properties' });
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + 200);
  await page.mouse.down();
  await page.mouse.move(hb.x - 100, hb.y + 200, { steps: 5 });
  await page.mouse.up();
  const after = (await right.boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 60);
  await page.reload();
  expect(Math.abs((await right.boundingBox())!.width - after)).toBeLessThan(4);
  await page.getByRole('button', { name: 'Fullscreen workspace' }).click();
  await expect(page.getByTestId('workspace-maker-studio')).toHaveClass(/is-full/);
  await page.getByRole('button', { name: 'Exit fullscreen' }).click();
  await expect(page.getByTestId('workspace-maker-studio')).not.toHaveClass(/is-full/);
});
