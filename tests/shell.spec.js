import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures.js";

const PAGES = [
  ["/", "Research desk"],
  ["/casebook.html", "Review casebook"],
  ["/review.html", "Source review"],
  ["/atlas.html", "Evidence atlas"],
];
const nav = (page) =>
  page.getByRole("navigation", { name: "Workspace navigation" });
const background = (page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function audit(page, label) {
  // axe measures the part of a control that shows. Scrolled content passes
  // under the sticky header and message bar, so measure the page at rest.
  await page.evaluate(() => scrollTo(0, 0));
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect.soft(
    violations.map(
      ({ id, nodes }) => `${id}: ${nodes.map((n) => n.target.join(" ")).join(", ")}`,
    ),
    label,
  ).toEqual([]);
}

test("every page has the same four links and marks the open one", async ({
  page,
}) => {
  for (const [path, name] of PAGES) {
    await page.goto(path);
    await expect(nav(page).getByRole("link")).toHaveText(PAGES.map((p) => p[1]));
    await expect(nav(page).locator('[aria-current="page"]')).toHaveText(name);
    await nav(page).getByRole("link", { name, exact: true }).click();
    await expect(page.locator("h1")).toHaveCount(1);
  }
});

test("the logo changes the view in place, so unsaved work survives", async ({
  page,
}) => {
  await page.goto("/#evidence");
  await page.evaluate(() => (window.stillHere = true));
  await page.getByRole("banner").getByRole("link", { name: "Stable Desk" }).click();
  await expect(page.locator("main h1")).toHaveText("Where could STABLE fit?");
  expect(await page.evaluate(() => window.stillHere)).toBe(true);
});

test("the theme follows the system until the reader chooses, on every page", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const light = await background(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => background(page)).not.toBe(light);
  const dark = await background(page);
  await page.getByRole("button", { name: "Use light theme" }).click();
  await expect.poll(() => background(page)).toBe(light);
  for (const [path] of PAGES) {
    await page.goto(path);
    expect(await background(page), path).toBe(light);
  }
  await page.getByRole("button", { name: "Use dark theme" }).click();
  await page.reload();
  expect(await background(page)).toBe(dark);
});

test("the pages ship their own fonts", async ({ page, request }) => {
  const outside = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://127.0.0.1:4173")) outside.push(r.url());
  });
  await page.goto("/");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((face) => face.status === "loaded")
      .map((face) => face.family.replaceAll('"', ""));
  });
  expect(loaded).toContain("Schibsted Grotesk");
  expect(outside).toEqual([]);
  const font = await request.get(
    "/src/fonts/schibsted-grotesk-latin-wght-normal.woff2",
  );
  expect(font.headers()["content-type"]).toBe("font/woff2");
});

for (const colorScheme of ["light", "dark"])
  test(`all pages pass the WCAG A and AA checks in the ${colorScheme} theme`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const path of ["/", "/#evidence", "/#changes", "/#decisions", "/atlas.html"]) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      await audit(page, path);
    }
    await page.goto("/review.html");
    await audit(page, "source review, empty");
    await page.getByRole("button", { name: "Start from public baseline" }).click();
    await audit(page, "source review, started");
    await page.goto("/casebook.html");
    await expect(page.getByRole("region", { name: "Issuer reviews" })).toBeVisible();
    await audit(page, "casebook, empty");
    await page.getByRole("button", { name: "Start an issuer review" }).click();
    await audit(page, "issuer review form");
    await page
      .getByRole("button", { name: "Open stale-evidence example" })
      .click();
    await expect(page.locator("[data-assessment]").first()).toBeVisible();
    await audit(page, "casebook with a case");
  });
