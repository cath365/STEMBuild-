import { expect, test, type Browser, type Page } from "@playwright/test";

// Phase 1, steps 1 and 2: a Workshop project saved to the account appears in "My engineering
// projects", opens on another device from there, keeps versions, and is private to its owner.

async function signIn(browser: Browser, email: string, password: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/dashboard/);
  return page;
}

const accountMenu = (page: Page) => page.getByTestId("account-status");

test("engineering projects: save, list, open elsewhere, versions, privacy", async ({ browser }) => {
  test.setTimeout(240_000);
  const name = `Chassis ${Date.now()}`;

  // Device 1: create a Workshop project and save it to the account.
  const one = await signIn(browser, "demo.student@stembuild.local", "ChangeMe-Student-2026!");
  await one.goto("/workshop");
  await one.getByTestId("new-project-name").fill(name);
  await one.getByTestId("create-project").click();
  await accountMenu(one).click();
  await one.getByTestId("save-to-account").click();
  await expect(accountMenu(one)).toContainText("Saved", { timeout: 30_000 });

  // It is listed in "My engineering projects" (reached from the dashboard menu).
  await one.goto("/dashboard/student");
  await one.getByRole("link", { name: "Engineering projects" }).click();
  const row = one.getByTestId("engineering-projects").getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("3D Workshop");
  const href = await row.getByRole("link", { name: "Open" }).getAttribute("href");
  expect(href).toMatch(/^\/workshop\?open=/);

  // Device 2 (a fresh browser, nothing stored): Open from the list loads the account copy.
  const two = await signIn(browser, "demo.student@stembuild.local", "ChangeMe-Student-2026!");
  await two.goto("/dashboard/engineering");
  await two.getByTestId("engineering-projects").getByRole("row").filter({ hasText: name }).getByRole("link", { name: "Open" }).click();
  await expect(two.getByLabel("Project name", { exact: true })).toHaveValue(name, { timeout: 60_000 });
  await expect(two).not.toHaveURL(/open=/);   // a reload must not open it again over later work

  // Versions: rename, save by hand (a second version), then restore the first one.
  await two.getByLabel("Project name", { exact: true }).fill(`${name} v2`);
  await accountMenu(two).click();
  await two.getByTestId("save-to-account").click();
  await expect(accountMenu(two)).toContainText("Saved", { timeout: 30_000 });
  await two.getByTestId("version-history").click();
  const versions = two.getByTestId("version-list").getByRole("listitem");
  await expect(versions).toHaveCount(2);
  const first = versions.filter({ hasText: "First saved to the account" });
  await expect(first).toContainText(`named “${name}” (now “${name} v2”)`);
  two.once("dialog", (d) => void d.accept());
  await first.getByRole("button", { name: "Restore" }).click();
  await expect(two.getByLabel("Project name", { exact: true })).toHaveValue(name, { timeout: 30_000 });
  // The state before the restore was kept as a version.
  await accountMenu(two).click();
  await accountMenu(two).click();
  await two.getByTestId("version-history").click();
  await expect(two.getByTestId("version-list").getByRole("listitem").filter({ hasText: "Before restoring" })).toHaveCount(1);

  // The student's teacher sees it under "My students' projects", never among their own, and can view it read-only.
  const teacher = await signIn(browser, "demo.teacher@stembuild.local", "ChangeMe-Teacher-2026!");
  await teacher.goto("/dashboard/engineering");
  await expect(teacher.getByTestId("engineering-projects").getByText(name)).toHaveCount(0);
  const studentRow = teacher.getByTestId("student-projects").getByRole("row").filter({ hasText: name });
  await expect(studentRow).toContainText("DEMO");
  await studentRow.getByRole("link", { name: "View" }).click();
  await expect(teacher.getByTestId("review-banner")).toContainText("Read-only");
  await expect(teacher.getByLabel("Project name", { exact: true })).toHaveValue(name, { timeout: 60_000 });
  await expect(teacher.getByTestId("account-status")).toHaveCount(0);   // no way to save
  // Edits while reviewing stay in memory: the student's account copy is unchanged.
  await teacher.getByLabel("Project name", { exact: true }).fill("Changed by teacher");
  await two.goto("/dashboard/engineering");
  await expect(two.getByTestId("engineering-projects")).toContainText(name);
  await expect(two.getByTestId("engineering-projects")).not.toContainText("Changed by teacher");
  // The owner-only "open" link does not work for the teacher.
  await teacher.goto(href!);
  await expect(teacher.getByText("That project is not in your account.").first()).toBeVisible({ timeout: 60_000 });

  // Someone who is not the student's teacher cannot view it, even with the review link.
  const admin = await signIn(browser, "demo.admin@stembuild.local", "ChangeMe-Admin-2026!");
  await admin.goto(href!.replace("open=", "review="));
  await expect(admin.getByTestId("workshop-review-status")).toContainText("You cannot view this project", { timeout: 60_000 });
});

test("PCB Studio: a board saved to the account is listed and opens on another device", async ({ browser }) => {
  test.setTimeout(180_000);
  const name = `Sensor board ${Date.now()}`;
  const one = await signIn(browser, "demo.student@stembuild.local", "ChangeMe-Student-2026!");
  await one.goto("/pcb-studio");
  await one.getByLabel("Board name").fill(name);
  await accountMenu(one).click();
  await one.getByTestId("save-to-account").click();
  await expect(accountMenu(one)).toContainText("Saved", { timeout: 30_000 });

  const two = await signIn(browser, "demo.student@stembuild.local", "ChangeMe-Student-2026!");
  await two.goto("/dashboard/engineering");
  const row = two.getByTestId("engineering-projects").getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("PCB Studio");
  await row.getByRole("link", { name: "Open" }).click();
  await expect(two.getByLabel("Board name")).toHaveValue(name, { timeout: 60_000 });
  await expect(accountMenu(two)).toContainText("Saved to account");   // linked: later edits autosave to the same board
});

test("offline: changes are kept, survive closing the tab, and save when the connection returns", async ({ browser }) => {
  test.setTimeout(240_000);
  const name = `Offline car ${Date.now()}`;
  const page = await signIn(browser, "demo.student@stembuild.local", "ChangeMe-Student-2026!");
  const context = page.context();
  await page.goto("/workshop");
  await page.getByTestId("new-project-name").fill(name);
  await page.getByTestId("create-project").click();
  await accountMenu(page).click();
  await page.getByTestId("save-to-account").click();
  await expect(accountMenu(page)).toContainText("Saved", { timeout: 30_000 });

  // Offline: the edit is kept and the status says so; nothing is lost.
  await context.setOffline(true);
  await page.getByLabel("Project name", { exact: true }).fill(`${name} (edited offline)`);
  await expect(accountMenu(page)).toContainText("Offline: changes kept");
  await page.close();   // the learner closes the tab before reconnecting

  // Back online, a new tab sends the waiting change by itself.
  await context.setOffline(false);
  const again = await context.newPage();
  await again.goto("/workshop");
  await expect(again.getByLabel("Project name", { exact: true })).toHaveValue(`${name} (edited offline)`, { timeout: 60_000 });
  await expect(accountMenu(again)).toContainText("Saved", { timeout: 30_000 });

  // Another device sees the edit made offline.
  const other = await signIn(browser, "demo.student@stembuild.local", "ChangeMe-Student-2026!");
  await other.goto("/dashboard/engineering");
  await expect(other.getByTestId("engineering-projects")).toContainText(`${name} (edited offline)`);
});
