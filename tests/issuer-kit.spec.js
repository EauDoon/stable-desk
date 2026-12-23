import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures.js";

const kit = (page) => page.getByRole("region", { name: "Issuer reviews" });
const form = (page) => page.getByRole("form", { name: "Issuer review" });
const record = (page) => page.getByRole("region", { name: "Case record" });
const lane = (page, key) => form(page).locator(`[data-lane-choice="${key}"]`);
const cell = (page, name) =>
  kit(page).locator("[data-kit-case], [data-kit-add]").filter({ hasText: name });
const start = (page) =>
  kit(page).getByRole("button", { name: "Start an issuer review" }).click();

async function people(page) {
  await form(page).getByLabel("Case owner").fill("Research lead");
  await form(page).getByLabel("Recorded by").fill("Research lead");
}
async function link(page, key, i, url) {
  await lane(page, key)
    .locator("[data-source]")
    .nth(i)
    .getByLabel("Link (HTTPS)")
    .fill(url);
}
async function openReserves(page) {
  await page.goto("/casebook.html");
  await start(page);
  await form(page).getByLabel("Issuer or token name").fill("Harbour Example USD");
  await people(page);
  await link(page, "reserves", 0, "https://harbour.example/reserves");
  await link(page, "reserves", 1, "https://accountant.example/report");
  await form(page).getByRole("button", { name: "Open the chosen questions" }).click();
  await expect(form(page)).toBeHidden();
  const heading = record(page).getByRole("heading").first();
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(
    await heading.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return document
        .elementFromPoint(box.x + 8, box.y + box.height / 2)
        ?.isSameNode(node);
    }),
    "nothing covers the heading",
  ).toBe(true);
}
async function capture(page, title, passage) {
  const entry = page.getByRole("form", { name: "New evidence capture" });
  if (!(await entry.isVisible()))
    await page.getByText("Record a source capture", { exact: true }).click();
  const source = entry.getByRole("combobox", { name: "Source", exact: true });
  await source.selectOption(
    await source.getByRole("option", { name: title }).getAttribute("value"),
  );
  await entry.getByLabel("Page or section locator").fill("Page 2, table 1");
  await entry.getByLabel("Dated excerpt or observation").fill(passage);
  await entry.getByLabel("Recorded by").fill("Analyst A");
  await entry.getByRole("button", { name: "Save capture" }).click();
  await expect(entry).toBeHidden();
}
async function accept(page) {
  const entry = page.getByRole("form", { name: "Case decision" });
  await page.getByText("Record a decision", { exact: true }).click();
  await entry.getByLabel("Disposition").selectOption("accept");
  await entry
    .getByLabel("Decision rationale")
    .fill("Both dated passages answer the question.");
  await entry.getByLabel("Recorded by").fill("Reviewer B");
  await entry.getByRole("button", { name: "Save decision" }).click();
}

test("a first review goes from the desk to a signed answer and a summary to share", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Review an issuer", exact: true }).click();
  await expect(page).toHaveURL(/casebook\.html#issuer-reviews$/);
  await expect(kit(page).getByRole("listitem")).toHaveCount(6);
  await openReserves(page);
  await expect(record(page)).toContainText("Harbour Example USD · Reserves");
  await expect(record(page)).toContainText("Evidence guide for reserves");
  await expect(cell(page, "Reserves")).toContainText("Evidence needed");
  await capture(page, "Reserve composition report", "Reserves exceed tokens.");
  await capture(page, "Independent accountant's report", "The totals agree.");
  await expect(cell(page, "Reserves")).toContainText("Ready to sign");
  await accept(page);
  await expect(cell(page, "Reserves")).toContainText("Signed off");
  await expect(cell(page, "Reserves")).toContainText("In date until 01 Jan 2027");
  await expect(kit(page)).toContainText("1 of 6 signed off");

  const pending = page.waitForEvent("download");
  await kit(page).getByRole("button", { name: "Download summary" }).click();
  const item = await pending;
  expect(item.suggestedFilename()).toMatch(/^issuer-review-[0-9a-f]{8}-.*\.md$/);
  const text = await readFile(await item.path(), "utf8");
  expect(text).toContain("Harbour Example USD");
  expect(text).toContain("Reviewer B");

  await page.reload();
  await expect(cell(page, "Reserves")).toContainText("Signed off");
});

test("a rejected review explains why and keeps every typed value", async ({
  page,
}) => {
  await page.goto("/casebook.html");
  await start(page);
  await form(page).getByLabel("Issuer or token name").fill("Harbour Example USD");
  await people(page);
  await link(page, "reserves", 0, "https://harbour.example/reserves");
  await link(page, "reserves", 1, "https://harbour.example/accountant");
  await form(page).getByRole("button", { name: "Open the chosen questions" }).click();
  await expect(page.getByRole("alert")).toContainText(/publisher|host|site/i);
  await expect(page.getByRole("alert")).toBeInViewport();
  await expect(form(page).getByLabel("Issuer or token name")).toHaveValue(
    "Harbour Example USD",
  );
  await expect(
    page.evaluate(() => document.querySelectorAll("[data-kit-case]").length),
  ).resolves.toBe(0);
});

test("questions can be added later, and a half-filled form survives a case switch", async ({
  page,
}) => {
  await openReserves(page);
  await cell(page, "Redemption").click();
  await expect(form(page)).toContainText("Add questions to Harbour Example USD");
  // Only open questions are offered.
  await expect(lane(page, "reserves")).toHaveCount(0);
  await expect(lane(page, "redemption").getByRole("checkbox")).toBeChecked();
  await people(page);
  await link(page, "redemption", 0, "https://harbour.example/terms");
  // A second Start adds its question and keeps what was typed.
  await cell(page, "Liquidity").click();
  await expect(lane(page, "liquidity").getByRole("checkbox")).toBeChecked();
  await expect(form(page).getByLabel("Case owner")).toHaveValue("Research lead");
  await lane(page, "liquidity").getByRole("checkbox").uncheck();
  await cell(page, "Reserves").click();
  await expect(
    lane(page, "redemption").getByLabel("Link (HTTPS)").first(),
  ).toHaveValue("https://harbour.example/terms");
  await form(page).getByRole("button", { name: "Open the chosen questions" }).click();
  await expect(record(page)).toContainText("Harbour Example USD · Redemption");
  await expect(cell(page, "Redemption")).toContainText("Evidence needed");
});

test("an earlier view of the record cannot start or extend a review", async ({
  page,
}) => {
  await openReserves(page);
  await capture(page, "Reserve composition report", "Reserves exceed tokens.");
  await page.getByLabel("View at event").selectOption({ index: 1 });
  await expect(
    kit(page).getByRole("button", { name: "Start an issuer review" }),
  ).toBeDisabled();
  await expect(cell(page, "Redemption")).toBeDisabled();
  await expect(kit(page)).toContainText("Return to Current record");
  await page.getByLabel("View at event").selectOption({ index: 0 });
  await expect(cell(page, "Redemption")).toBeEnabled();
});

test("an issuer name is shown as text, never as markup", async ({ page }) => {
  await page.goto("/casebook.html");
  await start(page);
  await form(page)
    .getByLabel("Issuer or token name")
    .fill("<img src=x> & Harbour");
  await people(page);
  await link(page, "reserves", 0, "https://harbour.example/reserves");
  await link(page, "reserves", 1, "https://accountant.example/report");
  await form(page).getByRole("button", { name: "Open the chosen questions" }).click();
  await expect(kit(page)).toContainText("<img src=x> & Harbour");
  await expect(page.locator("main img")).toHaveCount(0);
});
