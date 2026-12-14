import { expect, test, type Browser, type Page } from "@playwright/test";
import path from "node:path";

// Tech Intelligence, end to end: an article cannot reach readers without sources, a fact check and approval;
// a scheduled or archived one is invisible; readers find it, bookmark it and read it without internet.
// Needs the demo accounts (npm run db:seed) and a production build (the service worker).

const shots = process.env.HW_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `ti-${name}.png`), fullPage: true }); };
const PICTURE = path.join("public", "icon-512.png");

async function signIn(browser: Browser, who: "admin" | "teacher" | "student"): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel(/Email/).fill(`demo.${who}@stembuild.local`);
  await page.getByLabel("Password").fill(`ChangeMe-${who[0].toUpperCase()}${who.slice(1)}-2026!`);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/dashboard/);
  return page;
}
const status = (page: Page) => page.getByTestId("article-flow");
async function step(page: Page, name: string, to: string) {
  await page.getByTestId(`step-${name}`).click();
  await expect(status(page)).toHaveAttribute("data-status", to);
}

test("an article: draft, review, approval, schedule, publish, read, bookmark, offline, correct, archive", async ({ browser }) => {
  test.setTimeout(900_000);
  const stamp = Date.now(), title = `Test sensor article ${stamp}`, slug = `test-sensor-article-${stamp}`, address = `/tech-intelligence/${slug}`;
  const admin = await signIn(browser, "admin"), reader = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const p of [admin, reader]) p.on("pageerror", (e) => errors.push(e.message));
  const hidden = async () => expect((await reader.request.get(address)).status()).toBe(404);

  // A teacher is refused, and so is somebody who is not signed in.
  const teacher = await signIn(browser, "teacher");
  await teacher.goto("/dashboard/admin/articles");
  await expect(teacher).toHaveURL(/dashboard\/teacher/);
  await reader.goto("/dashboard/admin/articles/new");
  await expect(reader).toHaveURL(/login/);

  // A draft. A mistake is explained and nothing typed is lost.
  await admin.goto("/dashboard/admin/articles/new");
  const editor = admin.getByTestId("article-editor"), field = (name: string) => editor.locator(`[name="${name}"]`);
  await field("title").fill(title);
  await field("intro").fill("A made-up article used by the automatic test. It is not real news.");
  await field("topic").selectOption("robotics");
  await field("tags").fill("testing, sensors");
  await field("section_changed").fill("First paragraph with **bold** words.\n\n- one\n- two");
  await field("section_matters").fill("Because <script>alert(1)</script> must stay plain text.");
  await field("section_how").fill("Open the [Maker Studio](/studio).");
  await field("section_outlook").fill("A prediction.");
  await field("source_url").fill("http://example.org/not-secure");
  await editor.evaluate((form: HTMLFormElement) => { form.noValidate = true; });
  await editor.getByRole("button", { name: "Create draft" }).click();
  await expect(admin.getByTestId("problems")).toContainText("https://");
  await expect(field("title")).toHaveValue(title);
  await field("source_url").fill("");
  await editor.getByRole("checkbox", { name: "Maker Studio" }).check();
  await editor.getByRole("group", { name: "Components" }).getByRole("checkbox").first().check();
  await field("image").setInputFiles(PICTURE);
  await editor.getByRole("button", { name: "Create draft" }).click();
  await admin.waitForURL(/\/dashboard\/admin\/articles\/c[a-z0-9]+/);
  await expect(status(admin)).toHaveAttribute("data-status", "DRAFT");
  await hidden();
  const image = (await editor.locator("img").getAttribute("src"))!;
  expect((await admin.request.get(image)).status()).toBe(200);
  expect((await reader.request.get(image)).status(), "a draft's picture is private").toBe(404);

  // Approval needs a source, the picture's rights, and the fact check.
  await step(admin, "submit", "REVIEW");
  await admin.getByTestId("step-approve").click();
  await expect(admin.getByTestId("problems").first()).toContainText("at least one source");
  await expect(admin.getByTestId("problems").first()).toContainText("credit and licence");
  await expect(admin.getByTestId("problems").first()).toContainText("tick the box");
  await field("source_url").fill("https://example.org/datasheet");
  await field("source_title").fill("Example data sheet");
  await field("source_publisher").fill("Example Maker");
  await field("source_kind").selectOption("DATASHEET");
  await field("source_date").fill("2026-12-01");
  await field("imageAlt").fill("The STEMBuild icon");
  await field("imageCredit").fill("STEMBuild");
  await field("imageLicence").fill("Own picture");
  await expect(admin.getByTestId("step-approve"), "unsaved changes cannot be approved").toBeDisabled();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor.getByTestId("saved-message")).toHaveText("Saved.");
  await admin.getByLabel(/^I opened every source/).check();
  await step(admin, "approve", "APPROVED");
  await hidden();

  // Changing what was approved sends it back to review.
  await field("tags").fill("testing, sensors, changed");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor.getByTestId("saved-message")).toContainText("back in review");
  await expect(status(admin)).toHaveAttribute("data-status", "REVIEW");
  await admin.getByLabel(/^I opened every source/).check();
  await step(admin, "approve", "APPROVED");

  // Scheduled for tomorrow: readers do not see it, its picture or its place in the sitemap.
  const tomorrow = new Date(Date.now() + 86_400_000);
  await admin.getByLabel(/^Publish at/).fill(new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
  await step(admin, "publish", "PUBLISHED");
  await expect(status(admin)).toContainText("Scheduled");
  await hidden();
  expect((await reader.request.get(image)).status()).toBe(404);
  expect(await (await reader.request.get("/sitemap.xml")).text()).not.toContain(slug);
  await step(admin, "unpublish", "DRAFT");
  await step(admin, "submit", "REVIEW");
  await admin.getByLabel(/^I opened every source/).check();
  await step(admin, "approve", "APPROVED");
  await step(admin, "publish", "PUBLISHED");

  // Readers find it by search and topic, and what they see is safe text with its source.
  await reader.goto("/tech-intelligence");
  await shot(reader, "1-front");
  await reader.getByLabel("Search articles").fill(String(stamp));
  await reader.getByRole("button", { name: "Search" }).click();
  await expect(reader.getByTestId("result-count")).toContainText("1 article");
  await reader.goto(`/tech-intelligence?topic=ai&q=${stamp}`);
  await expect(reader.getByTestId("result-count")).toContainText("0 articles");
  await reader.goto(`/tech-intelligence?topic=robotics&q=${stamp}`);
  await reader.getByRole("link", { name: title }).click();
  await expect(reader.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(reader.getByText("Because <script>alert(1)</script> must stay plain text.")).toBeVisible();
  await expect(reader.getByText("Prediction, not a confirmed fact")).toBeVisible();
  await expect(reader.getByRole("link", { name: "Example data sheet" })).toHaveAttribute("href", "https://example.org/datasheet");
  await expect(reader.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${address}$`));
  expect(JSON.parse((await reader.locator('script[type="application/ld+json"]').textContent())!)).toMatchObject({ "@type": "Article", headline: title });
  expect(await (await reader.request.get("/sitemap.xml")).text()).toContain(slug);
  expect((await reader.request.get(image)).status()).toBe(200);
  await shot(reader, "2-article");

  // On a small phone nothing sticks out sideways.
  await reader.setViewportSize({ width: 360, height: 740 });
  for (const url of [address, "/tech-intelligence", "/tech-intelligence/saved"]) {
    await reader.goto(url);
    expect(await reader.evaluate(() => document.documentElement.scrollWidth - innerWidth), url).toBeLessThanOrEqual(0);
    await shot(reader, `3-phone-${url.split("/").length}${url.endsWith("saved") ? "s" : ""}`);
  }

  // Every STEMBuild link in the article opens a real page.
  await reader.goto(address);
  for (const href of await reader.locator("#build a").evaluateAll((a) => a.map((x) => x.getAttribute("href")!))) expect((await reader.request.get(href)).status(), href).toBe(200);

  // Saved on this device, it opens with the network off, and nothing unsaved does.
  await reader.evaluate(async () => { await navigator.serviceWorker.ready; });
  await reader.reload();
  await reader.getByTestId("save-offline").click();
  await expect(reader.getByTestId("save-offline")).toHaveText("Remove from this device", { timeout: 60_000 });
  await reader.context().setOffline(true);
  await reader.goto(address);
  await expect(reader.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(reader.getByText("First paragraph with")).toBeVisible();
  const drawn = (selector: string) => reader.locator(selector).first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0);
  await expect.poll(() => drawn("figure img"), "the picture").toBe(true);
  await expect.poll(() => drawn(".brand-wordmark"), "the logo").toBe(true);
  await reader.goto("/tech-intelligence");
  await expect(reader.getByTestId("offline-list")).toContainText(title);
  await shot(reader, "4-offline");
  await reader.context().setOffline(false);

  // AI help is for signed-in readers, and says so when it is switched off (as it is in this test).
  const ask = (page: Page) => page.evaluate(async (s) => (await fetch("/api/article-help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: s, question: "simple" }) })).status, slug);
  expect(await ask(reader)).toBe(401);
  expect((await reader.request.post("/api/article-help", { data: { slug, question: "simple" } })).status(), "from another site").toBe(403);

  // A signed-in reader's bookmark.
  const student = await signIn(browser, "student");
  await student.goto(address);
  expect(await ask(student)).toBe(503);
  await expect(student.getByTestId("ai-help")).toHaveCount(0);
  await student.getByTestId("bookmark").click();
  await expect(student.getByTestId("bookmark")).toHaveAttribute("aria-pressed", "true");
  await expect(async () => { await student.goto("/tech-intelligence/saved"); await expect(student.getByRole("region", { name: "Bookmarks" })).toContainText(title); }).toPass();

  // A correction may not remove the last source; a real one is dated. Then it is archived and gone.
  await admin.reload();
  await editor.getByRole("button", { name: "Remove source 1" }).click();
  await editor.getByRole("button", { name: "Save correction" }).click();
  await expect(editor.getByTestId("problems")).toContainText("at least one source");
  admin.on("dialog", (d) => void d.accept());
  await admin.reload();
  await field("section_changed").fill("The corrected first paragraph.");
  await editor.getByRole("button", { name: "Save correction" }).click();
  await expect(editor.getByTestId("saved-message")).toContainText("Correction saved");
  await reader.goto(address);
  await expect(reader.getByText("The corrected first paragraph.")).toBeVisible();
  await expect(reader.getByText(/corrected \d/)).toBeVisible();
  await step(admin, "archive", "ARCHIVED");
  await hidden();
  await admin.getByLabel("Delete this article for good").check();
  await admin.getByRole("button", { name: "Delete", exact: true }).click();
  await admin.waitForURL(/\/dashboard\/admin\/articles$/);
  await expect(admin.getByText(title)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the menu fits on one line at every width, in every language", async ({ page, context }) => {
  test.setTimeout(300_000);
  for (const lang of ["en", "fr", "pt"]) {
    await context.addCookies([{ name: "stembuild-lang", value: lang, url: process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000" }]);
    await page.goto("/tech-intelligence");
    for (const width of [1366, 1280, 1081, 1001, 901, 412, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const m = await page.evaluate(() => { const bar = document.querySelector(".public-header > .container")!.getBoundingClientRect(), last = Math.max(...[...document.querySelectorAll<HTMLElement>(".public-header > .container > *")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().right)); return { height: bar.height, over: Math.max(last - bar.right, document.documentElement.scrollWidth - innerWidth) }; });
      expect(m.height, `${lang} ${width}`).toBeLessThan(75);
      expect(m.over, `${lang} ${width}`).toBeLessThanOrEqual(1);
    }
  }
});
