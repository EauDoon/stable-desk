import { readFile } from "node:fs/promises";
import { test, expect, freezeClock, recordCspViolations } from "./fixtures.js";

const fixture = await readFile(
  new URL("./compat/5.6-access-casebook.json", import.meta.url),
  "utf8",
);
const history = (p) => p.getByRole("region", { name: "Source access history" });
const summary = (p) => p.locator("[data-summary]");
const row = (p, id) => history(p).locator('[data-attempt-id="' + id + '"]');
async function upload(p, label, raw) {
  await p.getByLabel(label, { exact: true }).setInputFiles({
    name: "fixture.json",
    mimeType: "application/json",
    buffer: Buffer.from(raw),
  });
}
async function restore(p) {
  await p.goto("/casebook.html");
  await upload(p, "Preview casebook backup", fixture);
  await p.getByRole("button", { name: "Confirm restore" }).click();
  await expect(p.getByRole("status")).toHaveText("Casebook restored.");
}
async function download(p, name) {
  const pending = p.waitForEvent("download");
  await p.getByRole("button", { name, exact: true }).click();
  return readFile(await (await pending).path(), "utf8");
}
async function openForm(p, text, name) {
  const f = p.getByRole("form", { name, exact: true });
  if (!(await f.isVisible())) await p.getByText(text, { exact: true }).click();
  return f;
}
async function fail(
  p,
  {
    src = "MANUAL",
    kind = "unavailable",
    notes = "Fixture portal did not return the document.",
    owner = "Retry analyst",
  } = {},
) {
  const f = await openForm(
    p,
    "Record a failed access check",
    "Failed source access",
  );
  await f
    .getByRole("combobox", { name: "Source", exact: true })
    .selectOption(src);
  await expect(f).toContainText(
    src === "MANUAL"
      ? "https://manual.example/book"
      : src === "ANNEX"
        ? "https://annex.example/book"
        : "https://new.example/edition",
  );
  await f.getByLabel("Access result", { exact: true }).selectOption(kind);
  await f.getByLabel("Retry owner").fill(owner);
  await f.getByLabel("Retry due (UTC)").fill("2026-12-12");
  await f.getByLabel("Access notes").fill(notes);
  await f.getByLabel("Recorded by").fill("First reader");
  await f.getByRole("button", { name: "Save failed attempt" }).click();
  await expect(f).toBeHidden();
  const newest = history(p).locator("[data-attempt-id]").first();
  await expect(newest).toContainText(notes);
  return newest.getAttribute("data-attempt-id");
}
async function populate(
  f,
  excerpt,
  stance = "supports",
  observed = "2026-11-27",
) {
  await f.getByLabel("Observed on (UTC)").fill(observed);
  await f
    .getByLabel("Page or section locator")
    .fill("Fixture manual · paragraph 7");
  await f.getByLabel("Dated excerpt or observation").fill(excerpt);
  await f
    .getByRole("combobox", { name: "Relation to the question", exact: true })
    .selectOption(stance);
  await f.getByLabel("Recorded by").fill("Evidence reviewer");
}
async function ordinary(p, src, excerpt) {
  const f = await openForm(
    p,
    "Record a source capture",
    "New evidence capture",
  );
  await f
    .getByRole("combobox", { name: "Source", exact: true })
    .selectOption(src);
  await populate(f, excerpt);
  await f.getByRole("button", { name: "Save capture" }).click();
  await expect(f).toBeHidden();
}
async function retry(p, src = "MANUAL") {
  return openForm(p, "Record recovery for " + src, "Recover access to " + src);
}
async function decision(p, disposition, reason) {
  const f = await openForm(p, "Record a decision", "Case decision");
  await f.getByLabel("Disposition").selectOption(disposition);
  await f.getByLabel("Decision rationale").fill(reason);
  await f.getByLabel("Recorded by").fill("Decision editor");
  await f.getByRole("button", { name: "Save decision" }).click();
  return f;
}

test("repeated failures retain past evidence; only a pinned retry recovers access and contradictory content remains a blocker", async ({
  page,
}) => {
  test.setTimeout(90000);
  const external = [];
  page.on("request", (r) => {
    if (!["localhost", "127.0.0.1"].includes(new URL(r.url()).hostname))
      external.push(r.url());
  });
  await restore(page);
  const oldPacket = await download(page, "Download decision packet #9");
  const first = await fail(page);
  await expect(summary(page)).toContainText(
    "Reviewed corrected manual passage.",
  );
  await expect(summary(page)).toContainText("Observed 2026-11-25");
  await expect(summary(page)).toContainText("MANUAL: access-failed");
  await expect(page.getByRole("complementary")).toContainText("Retry analyst");
  const second = await fail(page, {
    kind: "restricted",
    notes: "Manual now requires authorisation.",
    owner: "Desk backup",
  });
  expect(first).not.toBe(second);
  await expect(row(page, first)).toContainText("Superseded by " + second);
  await expect(row(page, second)).toContainText("2026-11-27T12:00:00.000Z UTC");
  await expect(row(page, second)).toContainText("Desk backup");
  await expect(
    await decision(page, "hold", "Hold until the named source can be checked."),
  ).toBeHidden();
  const heldPacket = await download(page, "Download decision packet #12");
  await upload(page, "Inspect decision packet", heldPacket);
  const signoff = page.getByRole("region", { name: "Decision at sign-off" });
  const access = signoff.getByRole("region", { name: "Access at sign-off" });
  await expect(access).toContainText(second);
  await expect(access).toContainText("restricted");
  await expect(access).toContainText("Manual now requires authorisation.");
  await expect(access).toContainText("Desk backup");
  await expect(signoff).toContainText("Reviewed corrected manual passage.");
  await expect(signoff).toContainText("MANUAL: access-failed");
  await ordinary(page, "ANNEX", "Current observation from a separate source.");
  await ordinary(page, "MANUAL", "Content from an already-held local copy.");
  await expect(row(page, second)).toContainText("Awaiting linked recovery");
  await expect(summary(page)).toContainText("MANUAL: access-failed");
  const refused = await decision(
    page,
    "accept",
    "An unlinked observation alone cannot restore access.",
  );
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await expect(refused).toBeVisible();
  const f = await retry(page);
  await expect(f).toContainText("https://manual.example/book");
  await expect(f.locator('[name="retryOf"]')).toHaveValue(second);
  const beforeBackdate = await download(page, "Download casebook backup");
  await populate(f, "Before the access failure.", "supports", "2026-11-26");
  await f.getByRole("button", { name: "Save linked recovery" }).click();
  expect(
    await f
      .getByLabel("Observed on (UTC)")
      .evaluate((input) => input.validity.rangeUnderflow),
  ).toBe(true);
  expect(await download(page, "Download casebook backup")).toBe(beforeBackdate);
  await populate(
    f,
    "Fresh text now contradicts the prior requirement.",
    "contradicts",
  );
  await f.getByRole("button", { name: "Save linked recovery" }).click();
  await expect(f).toBeHidden();
  await expect(row(page, second)).toContainText("Attempt status · Recovered");
  await row(page, second)
    .getByText("Linked recovery evidence", { exact: true })
    .click();
  await expect(row(page, second)).toContainText("Fresh text now contradicts");
  await expect(row(page, second)).toContainText("Stance · contradicts");
  await expect(summary(page)).toContainText("MANUAL: contradicts");
  await expect(summary(page)).not.toContainText("MANUAL: access-failed");
  await expect(page.getByRole("complementary")).not.toContainText(
    "Desk backup",
  );
  expect(await download(page, "Download decision packet #9")).toBe(oldPacket);
  expect(await download(page, "Download decision packet #12")).toBe(heldPacket);
  await page.getByLabel("View at event").selectOption("10");
  await expect(row(page, first)).toContainText("Awaiting linked recovery");
  await expect(history(page)).not.toContainText(second);
  await expect(
    history(page).getByText("Record recovery for MANUAL", { exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("View at event").selectOption("12");
  const basis = page.locator('details[data-basis="12"]');
  await basis.locator("summary").click();
  await expect(
    basis.getByRole("region", { name: "Access at sign-off" }),
  ).toContainText(second);
  await page.getByLabel("View at event").selectOption("9");
  await expect(history(page)).toContainText(
    "No failed access checks recorded.",
  );
  expect(await download(page, "Download decision packet #9")).toBe(oldPacket);
  expect(external).toEqual([]);
});

test("a retry draft pinned in another tab cannot close a newer failed attempt", async ({
  page,
  context,
}) => {
  await restore(page);
  const old = await fail(page);
  const stale = await retry(page);
  await populate(stale, "Attempted recovery for the earlier missing file.");
  const secondTab = await context.newPage();
  await secondTab.goto("/casebook.html");
  const current = await fail(secondTab, {
    kind: "removed",
    notes: "Original link now reports that the file was removed.",
  });
  await stale.getByRole("button", { name: "Save linked recovery" }).click();
  await expect(page.getByRole("alert")).toContainText("saved casebook changed");
  await expect(stale.locator('[name="retryOf"]')).toHaveValue(old);
  await expect(stale.getByLabel("Dated excerpt or observation")).toHaveValue(
    "Attempted recovery for the earlier missing file.",
  );
  const prior = JSON.parse(
    await download(secondTab, "Download casebook backup"),
  );
  expect(prior.events).toHaveLength(11);
  expect(prior.events.at(-1).command.attemptId).toBe(current);
  await page
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Loaded the latest saved journal.",
  );
  await expect(row(page, current)).toContainText("Awaiting linked recovery");
  const fresh = await retry(page);
  await expect(fresh.locator('[name="retryOf"]')).toHaveValue(current);
  await expect(fresh.getByLabel("Dated excerpt or observation")).toHaveValue(
    "",
  );
  await populate(fresh, "Fresh read, same document, independently observed.");
  await fresh.getByRole("button", { name: "Save linked recovery" }).click();
  await expect(row(page, current)).toContainText("Attempt status · Recovered");
  const stored = JSON.parse(await download(page, "Download casebook backup"));
  expect(stored.events).toHaveLength(12);
  expect(stored.events.at(-1).command.retryOf).toBe(current);
  expect(JSON.stringify(stored)).not.toContain(
    "Attempted recovery for the earlier missing file.",
  );
  await page.reload();
  await expect(row(page, old)).toContainText("Superseded by " + current);
});

test("a clean recipient sees pending retries before importing a single case and can recover the original attempt", async ({
  page,
  browser,
}, info) => {
  await restore(page);
  const id = await fail(page, {
    src: "ANNEX",
    kind: "restricted",
    notes: "The fixture annex is restricted.",
  });
  const raw = await download(page, "Download case package");
  expect(raw).not.toContain("Unrelated fixture case");
  expect(raw).not.toContain('"PRIVATE"');
  const ctx = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  const violations = await recordCspViolations(ctx);
  await freezeClock(ctx);
  try {
    const other = await ctx.newPage();
    await other.goto("/casebook.html");
    await upload(other, "Preview case package", raw);
    await expect(
      other.getByRole("region", { name: "Case package preview" }),
    ).toContainText("Pending access retries · 1");
    await other.getByRole("button", { name: "Confirm case import" }).click();
    await expect(row(other, id)).toContainText("https://annex.example/book");
    const f = await retry(other, "ANNEX");
    await expect(f.locator('[name="retryOf"]')).toHaveValue(id);
    await populate(f, "The recovered annex confirms the current procedure.");
    await f.getByRole("button", { name: "Save linked recovery" }).click();
    await expect(f).toBeHidden();
    await expect(row(other, id)).toContainText("Attempt status · Recovered");
    await expect(
      await decision(
        other,
        "accept",
        "Both fixture sources are accessible and support this decision.",
      ),
    ).toBeHidden();
    await other.reload();
    await expect(summary(other)).toContainText("current");
    await expect(row(other, id)).toContainText("Attempt status · Recovered");
    expect(
      JSON.parse(
        await download(other, "Download case package"),
      ).journal.events.at(-1).command.disposition,
    ).toBe("accept");
    await expect(row(page, id)).toContainText("Awaiting linked recovery");
  } finally {
    await ctx.close();
  }
  expect(violations).toEqual([]);
});

test("retiring an inaccessible URL keeps the original result and leaves the successor independent", async ({
  page,
}) => {
  await restore(page);
  const id = await fail(page, { kind: "removed" });
  const f = await openForm(
    page,
    "Replace a required source",
    "Source replacement",
  );
  await f.getByLabel("Source to replace").selectOption("MANUAL");
  await expect(f).toContainText(
    "The open access retry " + id + " will retire with its original URL.",
  );
  await f.getByLabel("Successor title").fill("New fixture edition");
  await f.getByLabel("Successor publisher").fill("New fixture publisher");
  await f
    .getByLabel("Successor URL (HTTPS)")
    .fill("https://new.example/edition");
  await f
    .getByLabel("Reason for replacement")
    .fill("The manual moved and the old edition is retired.");
  await f.getByLabel("Recorded by").fill("Source editor");
  await f.getByRole("button", { name: "Save source replacement" }).click();
  await expect(f).toBeHidden();
  await expect(row(page, id)).toContainText("Retired with original source");
  await expect(row(page, id)).toContainText("https://manual.example/book");
  await expect(row(page, id)).not.toContainText("https://new.example/edition");
  await expect(
    history(page).getByText("Record recovery for MANUAL", { exact: true }),
  ).toHaveCount(0);
  await expect(summary(page)).toContainText("https://new.example/edition");
  await expect(summary(page)).not.toContainText("access-failed");
  const saved = JSON.parse(await download(page, "Download casebook backup"));
  const successor = saved.events.at(-1).command.source.id;
  const newer = await fail(page, {
    src: successor,
    kind: "unavailable",
    notes: "Separate successor incident.",
  });
  await expect(row(page, newer)).toContainText("https://new.example/edition");
  await expect(row(page, id)).not.toContainText(newer);
});
