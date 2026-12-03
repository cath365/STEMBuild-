import type { Locator } from "@playwright/test";

type CADPanel =
  | "components"
  | "assembly"
  | "groups"
  | "measure"
  | "inspect"
  | "wiring"
  | "test"
  | "project"
  | "fit";
/** Navigate through the same public tabs on desktop and the phone drawer. */
export async function showCADPanel(cad: Locator, panel: CADPanel) {
  if (panel === "project") {
    const menu = cad.locator(".cad-project-menu");
    if ((await menu.getAttribute("open")) === null)
      await menu.locator(":scope>summary").click();
    return;
  }
  const browser = ["components", "assembly", "groups", "measure"].includes(
    panel,
  );
  const mobile = cad.getByRole("button", {
    name: browser ? "Components & assembly" : "Inspector & testing",
    exact: true,
  });
  if (
    (await mobile.isVisible()) &&
    (await mobile.getAttribute("aria-pressed")) !== "true"
  )
    await mobile.click();
  const tab = cad.getByRole("tab", {
    name:
      panel === "components"
        ? "Components"
        : browser
          ? /^Assembly \(/
          : panel === "wiring"
            ? "Wiring"
            : panel === "test"
              ? "Test & code"
              : "Inspect",
    exact: true,
  });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  if (browser && panel !== "components") {
    const tool = cad.getByRole("tab", {
      name:
        panel === "groups"
          ? "Groups"
          : panel === "measure"
            ? "Measure"
            : "Transform",
      exact: true,
    });
    if ((await tool.getAttribute("aria-selected")) !== "true")
      await tool.click();
  }
  if (panel === "fit") {
    const checks = cad.locator(".cad-fit-checks");
    if ((await checks.getAttribute("open")) === null)
      await checks.locator(":scope>summary").click();
  }
}
