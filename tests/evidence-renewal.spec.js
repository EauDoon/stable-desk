import { readFile } from "node:fs/promises";
import { test, expect, recordCspViolations } from "./fixtures.js";

const clock = "2026-12-25T12:00:00Z";
const fixture = await readFile(
  new URL("./compat/5.7-renewal-casebook.json", import.meta.url),
  "utf8",
);
const registry = (p) => p.getByRole("region", { name: "Evidence renewals" });
const row = (p, id) =>
  registry(p).locator(
    '[data-renewal-case="FIELD"][data-renewal-source="' + id + '"]',
  );
const editor = (p) =>
  registry(p).getByRole("form", { name: "Pinned evidence renewal" });
const cases = (p, id) =>
  p
    .locator('aside button[data-case="' + id + '"]')
    .last()
    .click();
async function upload(p, label, raw) {
  await p.getByLabel(label, { exact: true }).setInputFiles({
    name: "fixture.json",
    mimeType: "application/json",
    buffer: Buffer.from(raw),
  });
}
async function restore(p, raw = fixture) {
  await p.clock.setFixedTime(new Date(clock));
  await p.goto("/casebook.html");
  await upload(p, "Preview casebook backup", raw);
  await p.getByRole("button", { name: "Confirm restore" }).click();
  await expect(p.getByRole("status")).toHaveText("Casebook restored.");
}
async function download(p, name) {
  const promise = p.waitForEvent("download");
  await p.getByRole("button", { name, exact: true }).click();
  return readFile(await (await promise).path(), "utf8");
}
async function windowSize(p, n) {
  await registry(p).getByLabel("Look ahead (UTC days)").fill(String(n));
  await registry(p)
    .getByRole("button", { name: "Update renewal window" })
    .click();
}
async function start(p, id) {
  await row(p, id).getByRole("button", { name: "Review renewal" }).click();
  await expect(editor(p)).toBeVisible();
  return editor(p);
}
async function write(p, excerpt, stance = "supports") {
  const f = editor(p);
  await f.getByLabel("Page or section locator").fill("Fixture annex §9");
  await f.getByLabel("Dated excerpt or observation").fill(excerpt);
  await f
    .getByRole("combobox", { name: "Relation to the question" })
    .selectOption(stance);
  await f.getByLabel("Recorded by").fill("Renewal reader");
}
const save = (p) =>
  editor(p).getByRole("button", { name: "Save evidence renewal" }).click();
async function sign(p) {
  await p.getByText("Record a decision", { exact: true }).click();
  const f = p.getByRole("form", { name: "Case decision" });
  await f.getByLabel("Disposition").selectOption("accept");
  await f
    .getByLabel("Decision rationale")
    .fill("The fresh readings support the procedure.");
  await f.getByLabel("Recorded by").fill("Renewal signatory");
  await f.getByRole("button", { name: "Save decision" }).click();
  return f;
}
async function changeDay(p, iso) {
  await p.clock.setFixedTime(new Date(iso));
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
}

test("the UTC window includes its boundary and a late reread stays pinned across case and window changes", async ({
  page,
}) => {
  test.setTimeout(60000);
  await restore(page);
  const original = await download(page, "Download decision packet #13");
  const r = registry(page);
  await expect(r).toContainText("Current workspace");
  await expect(r).toContainText("Renewal reference (SHA-256)");
  expect(await r.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(
    true,
  );
  await expect(r.locator("li")).toHaveCount(2);
  await expect(r.locator("li").first()).toHaveAttribute(
    "data-renewal-source",
    "ANNEX",
  );
  await expect(row(page, "ANNEX")).toContainText(
    "Upcoming in 1 day · first stale 26 Dec 2026 UTC",
  );
  await expect(row(page, "ANNEX")).toContainText("Observed 25 Nov 2026");
  await expect(row(page, "ANNEX")).toContainText("Case owner");
  const pin = await row(page, "ANNEX")
    .locator("[data-renewal-pin]")
    .textContent();
  expect(pin).toMatch(/^[a-f0-9]{64}$/);
  await windowSize(page, 0);
  await expect(r.locator("li")).toHaveCount(0);
  await windowSize(page, 1);
  await expect(r.locator("li")).toHaveCount(1);
  await windowSize(page, 3);
  await expect(r.locator("li")).toHaveCount(2);
  for (const invalid of [91, 1.5, -1]) {
    await windowSize(page, invalid);
    await expect(r).toContainText("within 3 UTC days");
  }
  await windowSize(page, 0);
  await changeDay(page, "2026-12-26T12:00:00Z");
  await expect(row(page, "ANNEX")).toContainText("Overdue today");
  await changeDay(page, "2026-12-27T12:00:00Z");
  await expect(row(page, "ANNEX")).toContainText("Overdue by 1 day");
  await expect(page.locator("[data-summary]")).toContainText("reopened");
  await start(page, "ANNEX");
  await write(page, "Reread of the fixture annex still supports the rule.");
  await windowSize(page, 90);
  await cases(page, "PRIVATE");
  await expect(
    editor(page).getByLabel("Dated excerpt or observation"),
  ).toHaveValue("Reread of the fixture annex still supports the rule.");
  await expect(
    r.locator("[data-renewal-editor] [data-renewal-pin]"),
  ).toHaveText(pin);
  await save(page);
  await expect(editor(page)).toHaveCount(0);
  const after = JSON.parse(await download(page, "Download casebook backup"));
  expect(after.events).toHaveLength(14);
  expect(after.events.at(-1).command).toMatchObject({
    caseId: "FIELD",
    sourceId: "ANNEX",
    renewalOf: pin,
    stance: "supports",
  });
  await cases(page, "FIELD");
  await expect(page.locator("[data-summary]")).toContainText(
    "Renewed evidence #4",
  );
  await expect(page.locator("[data-summary]")).toContainText("reopened");
  await expect(await sign(page)).toBeHidden();
  await expect(page.locator("[data-summary]")).toContainText("current");
  expect(await download(page, "Download decision packet #13")).toBe(original);
  await page.reload();
  await expect(page.locator("[data-summary]")).toContainText("current");
});

test("a clean receiving workspace preserves the pin and records a contradictory reread without exposing the sibling", async ({
  page,
  browser,
}, info) => {
  await restore(page);
  const original = await download(page, "Download decision packet #13");
  const pin = await row(page, "MANUAL")
    .locator("[data-renewal-pin]")
    .textContent();
  const raw = await download(page, "Download case package");
  expect(raw).not.toContain("Unrelated fixture case");
  const ctx = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  const violations = await recordCspViolations(ctx);
  try {
    const other = await ctx.newPage();
    await other.clock.setFixedTime(new Date(clock));
    await other.goto("/casebook.html");
    await upload(other, "Preview case package", raw);
    await other.getByRole("button", { name: "Confirm case import" }).click();
    await expect(row(other, "MANUAL").locator("[data-renewal-pin]")).toHaveText(
      pin,
    );
    await start(other, "MANUAL");
    await write(
      other,
      "The current manual now contradicts the cited procedure.",
      "contradicts",
    );
    await save(other);
    await expect(row(other, "MANUAL")).toHaveCount(0);
    await expect(other.locator("[data-summary]")).toContainText(
      "MANUAL: contradicts",
    );
    await expect(await sign(other)).toBeVisible();
    await expect(other.getByRole("alert")).not.toBeEmpty();
    expect(await download(other, "Download decision packet #12")).toBe(
      original,
    );
    const pack = JSON.parse(await download(other, "Download case package"));
    expect(pack.journal.events.at(-1).command.renewalOf).toBe(pin);
    await other.reload();
    await expect(row(other, "MANUAL")).toHaveCount(0);
    await expect(row(page, "MANUAL")).toBeVisible();
  } finally {
    await ctx.close();
  }
  expect(violations).toEqual([]);
});

test("an access failure in another tab blocks a stale renewal and replacement excludes both retired and unobserved sources", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  await restore(page);
  await start(page, "ANNEX");
  await write(page, "Stale draft that must never be appended.");
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date(clock));
  await other.goto("/casebook.html");
  await cases(other, "PRIVATE");
  await start(other, "ANNEX");
  await editor(other)
    .getByRole("button", { name: "Record failed access instead" })
    .click();
  const failed = other.getByRole("form", { name: "Failed source access" });
  await expect(failed).toBeVisible();
  await expect(
    failed.getByRole("combobox", { name: "Source", exact: true }),
  ).toHaveValue("ANNEX");
  await failed
    .getByLabel("Access notes")
    .fill("The target fixture annex is unavailable.");
  await failed.getByLabel("Recorded by").fill("Access reviewer");
  await failed.getByRole("button", { name: "Save failed attempt" }).click();
  await expect(row(other, "ANNEX")).toHaveCount(0);
  await expect(
    editor(page).getByRole("button", { name: "Save evidence renewal" }),
  ).toBeDisabled();
  await expect(registry(page)).toContainText("Another tab changed the journal");
  await page
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(editor(page)).toHaveCount(0);
  await expect(row(page, "ANNEX")).toHaveCount(0);
  await expect(row(page, "MANUAL")).toBeVisible();
  const backup = JSON.parse(await download(page, "Download casebook backup"));
  expect(backup.events).toHaveLength(14);
  expect(backup.events.at(-1).command).toMatchObject({
    type: "access-failure",
    caseId: "FIELD",
    sourceId: "ANNEX",
  });
  expect(JSON.stringify(backup)).not.toContain(
    "Stale draft that must never be appended.",
  );
  await start(page, "MANUAL");
  await page.getByText("Replace a required source", { exact: true }).click();
  const f = page.getByRole("form", { name: "Source replacement" });
  await f.getByLabel("Source to replace").selectOption("MANUAL");
  await f.getByLabel("Successor title").fill("New fixture");
  await f.getByLabel("Successor publisher").fill("Successor publisher");
  await f
    .getByLabel("Successor URL (HTTPS)")
    .fill("https://successor.example/new");
  await f
    .getByLabel("Reason for replacement")
    .fill("The fixture manual moved.");
  await f.getByLabel("Recorded by").fill("Source editor");
  await f.getByRole("button", { name: "Save source replacement" }).click();
  await expect(editor(page)).toHaveCount(0);
  await windowSize(page, 90);
  await expect(registry(page).locator("li")).toHaveCount(0);
});

test("historical cutoffs suppress portfolio actions while the prior packet and pending draft remain distinct", async ({
  page,
}) => {
  await restore(page);
  await start(page, "MANUAL");
  await write(page, "Current reread draft.");
  const packet = await download(page, "Download decision packet #13");
  await page.getByLabel("View at event").selectOption("9");
  await expect(registry(page)).toContainText("Return to Current record");
  await expect(editor(page)).toBeHidden();
  await expect(
    registry(page).getByRole("button", { name: "Review renewal" }),
  ).toHaveCount(0);
  await page.getByLabel("View at event").selectOption("");
  await expect(
    editor(page).getByLabel("Dated excerpt or observation"),
  ).toHaveValue("Current reread draft.");
  await editor(page).getByRole("button", { name: "Dismiss reread" }).click();
  expect(await download(page, "Download decision packet #13")).toBe(packet);
  expect(JSON.parse(await download(page, "Download casebook backup"))).toEqual(
    JSON.parse(fixture),
  );
});
