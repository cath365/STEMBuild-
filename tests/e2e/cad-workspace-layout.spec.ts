import { test, expect } from "@playwright/test";

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`CAD application frame fits ${viewport.width}px and its panels scroll independently`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/3d-lab#robot-cad");
    const cad = page.locator("#robot-cad");
    await expect(
      page.getByRole("dialog", { name: "STEMBuild full workspace" }),
    ).toBeVisible();
    const frame = await cad.boundingBox();
    expect(frame!.y).toBeGreaterThanOrEqual(0);
    expect(frame!.y + frame!.height).toBeLessThanOrEqual(viewport.height);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(cad.locator(".cad-launch-placeholder")).toBeVisible();
    await cad.getByLabel("Search components").fill("Red LED");
    await cad.getByRole("button", { name: "Add Red LED", exact: true }).click();
    await cad.getByRole("tab", { name: "Assembly (1)", exact: true }).click();
    await expect(
      cad.getByRole("button", { name: "Red LED #1", exact: true }),
    ).toBeVisible();
    const row = cad.locator(".cad-tree-row").first();
    expect(
      await row.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    expect(
      (await row
        .getByRole("button", { name: "Red LED #1", exact: true })
        .boundingBox())!.width,
    ).toBeGreaterThan(80);
    if (viewport.width <= 760)
      await cad
        .getByRole("button", { name: "Inspector & testing", exact: true })
        .click();
    await cad.getByLabel("X offset (mm)", { exact: true }).fill("25");
    await cad
      .getByRole("button", { name: "Lock selected part", exact: true })
      .click();
    await expect(
      cad.getByLabel("X offset (mm)", { exact: true }),
    ).toBeDisabled();
    await cad.getByRole("tab", { name: "Wiring", exact: true }).click();
    await expect(
      cad.getByRole("button", { name: "Anode +", exact: true }),
    ).toBeVisible();
    await cad.getByRole("tab", { name: "Test & code", exact: true }).click();
    await expect(cad.locator(".cad-test h3")).toBeVisible();
    const stage = await cad.locator(".cad-launch-placeholder").boundingBox();
    expect(stage!.height).toBeGreaterThan(70);
    expect(stage!.y + stage!.height).toBeLessThan(viewport.height);
    await cad.locator(".cad-project-menu>summary").click();
    await cad
      .getByRole("button", { name: "Load LED circuit example", exact: true })
      .click();
    await expect(cad.locator(".cad-project-menu")).not.toHaveAttribute(
      "open",
      "",
    );
    await cad
      .getByRole("button", { name: "Run circuit preview", exact: true })
      .click();
    await expect(cad.locator(".cad-output")).toContainText("preview running");
    await page.reload();
    await expect(cad.locator(".cad-stage-heading")).toContainText("3 parts");
  });
}

test("CAD tabs and project menu support keyboard navigation without leaving the workspace", async ({
  page,
}) => {
  await page.goto("/3d-lab#cad");
  await expect(page.getByRole("dialog", {name:"STEMBuild full workspace"})).toBeVisible();
  const cad = page.locator("#robot-cad");
  const parts = cad.getByRole("tab", { name: "Components", exact: true });
  await cad.getByLabel("CAD rotation step").focus();
  await page.keyboard.press("Tab");
  await expect(cad.locator(".cad-fit-checks>summary")).toBeFocused();
  await parts.focus();
  await parts.press("ArrowRight");
  await expect(
    cad.getByRole("tab", { name: "Assembly (0)", exact: true }),
  ).toBeFocused();
  await expect(parts).toHaveAttribute("tabindex", "-1");
  await cad.getByRole("tab", { name: "Transform", exact: true }).focus();
  await page.keyboard.press("End");
  await expect(
    cad.getByRole("tab", { name: "Measure", exact: true }),
  ).toBeFocused();
  const menu = cad.locator(".cad-project-menu>summary");
  await menu.focus();
  await menu.press("Enter");
  await expect(
    cad.getByRole("button", { name: "Load robot template", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(page.getByRole("dialog")).toBeVisible();
  await menu.press("Enter");
  await cad.getByRole("button", { name: "Save assembly", exact: true }).click();
  await expect(cad.locator(".cad-project-menu")).not.toHaveAttribute(
    "open",
    "",
  );
});

test("CAD keeps corrupt saved work and visibly warns that a backup is needed", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("stembuild-robot-cad-autosave-v1", "{corrupt"),
  );
  await page.goto("/3d-lab#robot-cad");
  const cad = page.locator("#robot-cad");
  await expect(cad.locator(".cad-document-state")).toContainText(
    "Backup needed",
  );
  await expect(cad.locator(".cad-status-bar")).toContainText(
    "Existing data has been kept",
  );
  await expect(
    cad.getByRole("button", { name: "Export assembly", exact: true }),
  ).toBeEnabled();
  expect(
    await page.evaluate(() =>
      localStorage.getItem("stembuild-robot-cad-autosave-v1"),
    ),
  ).toBe("{corrupt");
});
