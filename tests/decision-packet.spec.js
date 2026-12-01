import { readFile } from "node:fs/promises";
import { test, expect, freezeClock, recordCspViolations } from "./fixtures.js";
import { append, emptyBook, serializeBook } from "../src/casebook.js";

import { exportDecision } from "../src/decision-packet.js";

const caseId = "CASE-DOC";
const day = "2026-11-25";
const a = {
  id: "DOC-A",
  title: "Fixture catalog",
  publisher: "North",
  url: "https://north.example/catalog",
};
const b = {
  id: "DOC-B",
  title: "Fixture register",
  publisher: "South",
  url: "https://south.example/register",
};
const original =
  "Catalog ¶7 — “Available”, with a qualification.\nSecond line <check>.";
const future = "Later-only rationale for a separate hold.";
const privateTitle = "Sibling-only investigation";
const open = (id, title) => ({
  type: "open",
  caseId: id,
  title,
  question: "Do both independent fixture records contain the cited text?",
  owner: "Case owner",
  actor: "Desk editor",
  due: "2026-12-20",
  maxAge: 4,
  minPublishers: 2,
  sources: [a, b],
});
const capture = (id, source, excerpt) => ({
  type: "capture",
  caseId: id,
  sourceId: source.id,
  actor: source.publisher + " recorder",
  observed: day,
  locator: source.title + " · section 7",
  stance: "supports",
  excerpt,
});
const decide = (disposition, reason) => ({
  type: "decide",
  caseId,
  actor: "Ruling reviewer",
  disposition,
  reason,
});
function journal(through = 10) {
  const commands = [
    open(caseId, "Fixture evidence review"),
    open("PRIVATE", privateTitle),
    capture(caseId, a, "Earlier catalog wording."),
    decide("hold", "Register coverage is missing."),
    capture("PRIVATE", a, "Confidential sibling annotation."),
    capture(caseId, b, "The register supports the fixture entry."),
    capture(caseId, a, original),
    decide("accept", "Both dated passages support this sign-off."),
    decide("hold", future),
    capture(caseId, a, "Later-only replacement passage."),
  ];
  return commands
    .slice(0, through)
    .reduce(
      (book, cmd, i) =>
        append(
          book,
          cmd,
          day + "T08:" + String(i).padStart(2, "0") + ":00.000Z",
        ),
      emptyBook(),
    );
}
async function upload(page, label, raw) {
  await page
    .getByLabel(label, { exact: true })
    .setInputFiles({
      name: "fixture.json",
      mimeType: "application/json",
      buffer: Buffer.from(raw),
    });
}
async function restore(page, book) {
  await page.goto("/casebook.html");
  await upload(page, "Preview casebook backup", serializeBook(book));
  await page.getByRole("button", { name: "Confirm restore" }).click();
  await expect(page.getByRole("status")).toHaveText("Casebook restored.");
}
async function download(page, name) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  return readFile(await (await pending).path(), "utf8");
}
async function originDigest(page, seq) {
  const details = page.locator('details[data-basis="' + seq + '"]');
  await details.locator("summary").focus();
  await details.locator("summary").press("Enter");
  const digest = details.locator("[data-source-decision-digest]");
  await expect(digest).toHaveText(/^[a-f0-9]{64}$/);
  return digest.textContent();
}
async function inspect(page, raw) {
  await upload(page, "Inspect decision packet", raw);
  const region = page.getByRole("region", { name: "Decision at sign-off" });
  await expect(region).toBeVisible();
  return region;
}
const comparison = (page) =>
  page.getByRole("region", { name: "Recipient comparison" });

test("decision packets stop at the chosen revision and retain the same independent pin in a different journal", async ({
  page: sender,
  browser,
}, info) => {
  test.setTimeout(90000);
  await restore(sender, journal());
  const pin = await originDigest(sender, 8);
  const accepted = await download(sender, "Download decision packet #8");
  const held = await download(sender, "Download decision packet #9");
  const early = await download(sender, "Download decision packet #4");
  const full = await download(sender, "Download case package");
  expect(JSON.parse(accepted).decisionHash).toBe(pin);
  expect(JSON.parse(accepted).journal.events).toHaveLength(6);
  expect(JSON.parse(held).decisionHash).not.toBe(pin);
  expect(accepted).not.toContain(future);
  expect(accepted).not.toContain("Later-only replacement passage.");
  for (const raw of [accepted, held, early]) {
    expect(raw).not.toContain(privateTitle);
    expect(raw).not.toContain("Confidential sibling annotation.");
    expect(raw).not.toContain("PRIVATE");
  }
  await sender.getByLabel("View at event").selectOption("8");
  await expect(
    sender.getByRole("button", { name: "Download decision packet #9" }),
  ).toHaveCount(0);
  expect(await download(sender, "Download decision packet #8")).toBe(accepted);

  const ctx = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(sender.url()).origin,
  });
  const violations = await recordCspViolations(ctx);
  await freezeClock(ctx);
  try {
    const receiver = await ctx.newPage();
    await restore(
      receiver,
      append(
        emptyBook(),
        open("LOCAL", "Recipient-only notes"),
        "2026-11-26T12:00:00.000Z",
      ),
    );
    const before = await download(receiver, "Download casebook backup");
    const signed = await inspect(receiver, accepted);
    await expect(
      signed.getByRole("heading", { name: "Decision at sign-off" }),
    ).toBeFocused();
    await expect(comparison(receiver)).toContainText("no saved copy");
    await expect(signed).toContainText(
      "sign-off time (UTC) 2026-11-25T08:07:00.000Z",
    );
    await expect(signed).toContainText("Recorded by Ruling reviewer");
    await expect(signed).toContainText("assessment at sign-off · current");
    await expect(signed).toContainText("Cutoff case event #6");
    await expect(signed).toContainText("North recorder");
    await expect(signed).toContainText("Fixture catalog · section 7");
    await expect(signed.getByText(original, { exact: true })).toHaveText(
      original,
      { useInnerText: false },
    );
    await expect(signed.getByRole("link", { name: a.url })).toHaveAttribute(
      "href",
      a.url,
    );
    await expect(signed).not.toContainText(future);
    const pinInput = receiver.getByLabel("Expected decision SHA-256");
    await pinInput.fill(pin.toUpperCase());
    await pinInput.press("Enter");
    await expect(receiver.locator("[data-pin-result]")).toHaveText(
      "Expected digest matches this decision.",
    );
    expect(
      await receiver.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const missing = await inspect(receiver, early);
    await expect(missing).toContainText("assessment at sign-off · held");
    await expect(missing).toContainText("DOC-B: missing");
    await expect(missing).toContainText(
      "No capture was recorded for this source at sign-off.",
    );
    await expect(missing).not.toContainText(
      "The register supports the fixture entry.",
    );
    await expect(pinInput).toHaveValue("");
    await expect(receiver.locator("[data-pin-result]")).toBeEmpty();
    const later = await inspect(receiver, held);
    await expect(later).toContainText(future);
    await expect(later).toContainText("assessment at sign-off · held");
    expect(await download(receiver, "Download casebook backup")).toBe(before);
    await upload(receiver, "Preview case package", full);
    await receiver.getByRole("button", { name: "Confirm case import" }).click();
    await expect(receiver.getByRole("status")).toHaveText(
      "Case imported into this browser.",
    );
    expect(await originDigest(receiver, 7)).toBe(pin);
    expect(await download(receiver, "Download decision packet #7")).toBe(
      accepted,
    );
    const forwarded = await inspect(receiver, accepted);
    await expect(comparison(receiver)).toContainText(
      "A later local decision #7 supersedes this sign-off",
    );
    await expect(comparison(receiver)).toContainText("reopened");
    await expect(forwarded).not.toContainText(future);
    await expect(comparison(receiver)).not.toContainText(future);
  } finally {
    await ctx.close();
  }
  expect(violations).toEqual([]);
});

test("tampered files, wrong types and changing pins clear old feedback and pending import actions", async ({
  page,
}) => {
  await restore(page, journal());
  const before = await download(page, "Download casebook backup");
  const raw = await download(page, "Download decision packet #8");
  await upload(page, "Preview casebook backup", before);
  await expect(
    page.getByRole("button", { name: "Confirm restore" }),
  ).toBeVisible();
  await inspect(page, raw);
  await expect(
    page.getByRole("button", { name: "Confirm restore" }),
  ).toHaveCount(0);
  const field = page.getByLabel("Expected decision SHA-256");
  const result = page.locator("[data-pin-result]");
  await field.fill(JSON.parse(raw).decisionHash);
  await field.press("Enter");
  await expect(result).toContainText("matches");
  await field.fill("0".repeat(64));
  await expect(result).toBeEmpty();
  await field.press("Enter");
  await expect(result).toContainText("Digest mismatch");
  await field.fill("not a digest");
  await field.press("Enter");
  await expect(result).toContainText("Could not check");
  const tampered = JSON.parse(raw);
  tampered.journal.events[1].command.excerpt = "Changed after export";
  for (const invalid of [
    JSON.stringify(tampered),
    before,
    Buffer.from([0xff, 0x80]),
  ]) {
    await upload(page, "Inspect decision packet", invalid);
    await expect(page.getByRole("alert")).not.toBeEmpty();
    await expect(
      page.getByRole("region", { name: "Decision at sign-off" }),
    ).toHaveCount(0);
    await expect(result).toHaveCount(0);
    await expect(field).toHaveCount(0);
  }
  await inspect(page, raw);
  await page
    .getByRole("button", { name: "Dismiss decision packet" })
    .press("Enter");
  await expect(page.getByLabel("Inspect decision packet")).toBeFocused();
  await expect(field).toHaveCount(0);
  for (const label of ["Preview case package", "Preview casebook backup"]) {
    await inspect(page, raw);
    await upload(page, label, raw);
    await expect(page.getByRole("alert")).not.toBeEmpty();
    await expect(
      page.getByRole("region", { name: "Decision at sign-off" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Confirm (case import|restore)/ }),
    ).toHaveCount(0);
  }
  expect(await download(page, "Download casebook backup")).toBe(before);
  await page.reload();
  expect(await download(page, "Download casebook backup")).toBe(before);
  await expect(field).toHaveCount(0);
});

test("the sign-off stays fixed as the local comparison ages or receives a later decision in another tab", async ({
  page,
  context,
}) => {
  await restore(page, journal(8));
  const raw = await download(page, "Download decision packet #8");
  await inspect(page, raw);
  const cmp = comparison(page);
  await expect(cmp).toContainText(
    "The packet decision is the latest local decision.",
  );
  await expect(cmp).toContainText("Local assessment on that date · current");
  const input = page.getByLabel("Expected decision SHA-256");
  await input.fill(JSON.parse(raw).decisionHash);
  await input.press("Enter");
  const originalReport = await page
    .getByRole("region", { name: "Decision at sign-off" })
    .innerText();
  await page.clock.setFixedTime(new Date("2026-12-02T12:00:00Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(cmp).toContainText("Compared on 2026-12-02 UTC");
  await expect(cmp).toContainText("Local assessment on that date · reopened");
  const editor = await context.newPage();
  await editor.goto("/casebook.html");
  await editor.getByText("Record a decision", { exact: true }).click();
  const form = editor.getByRole("form", { name: "Case decision" });
  await form
    .getByLabel("Decision rationale")
    .fill("Recipient-only reason for holding.");
  await form.getByLabel("Recorded by").fill("Another recipient reviewer");
  await form.getByRole("button", { name: "Save decision" }).click();
  await expect(form).toBeHidden();
  await expect(cmp).toContainText("continues past");
  await expect(cmp).toContainText("Local assessment on that date · held");
  await expect(cmp).toContainText(
    "A later local decision #7 supersedes this sign-off",
  );
  await expect(cmp).not.toContainText("Recipient-only reason");
  const atSignoff = page.getByRole("region", { name: "Decision at sign-off" });
  expect(await atSignoff.innerText()).toBe(originalReport);
  await expect(page.locator("[data-pin-result]")).toContainText("matches");
});

test("a different decision with matching title, author and time fails the origin pin and remains a read-only fork", async ({
  page,
}) => {
  const acceptedBook = journal(8);
  const originalDecision = acceptedBook.events.at(-1);
  await restore(page, acceptedBook);
  const originalPin = await originDigest(page, 8);
  const acceptedRaw = await download(page, "Download decision packet #8");
  const branch = append(
    journal(7),
    {
      ...originalDecision.command,
      reason: "Same reviewer, time and source records; alternate rationale.",
    },
    originalDecision.at,
  );
  const alternateRaw = JSON.stringify(exportDecision(branch, caseId, 8));
  const longer = append(
    acceptedBook,
    decide("accept", "Local review renews the independent sign-off."),
    day + "T09:00:00.000Z",
  );
  const laterRaw = JSON.stringify(exportDecision(longer, caseId, 9));
  await inspect(page, laterRaw);
  await expect(comparison(page)).toContainText("ends before the packet");
  const altered = await inspect(page, alternateRaw);
  await expect(altered).toContainText("alternate rationale");
  await expect(comparison(page)).toContainText("have diverged");
  await expect(comparison(page)).not.toContainText("latest local decision");
  await page.getByLabel("Expected decision SHA-256").fill(originalPin);
  await page.getByRole("button", { name: "Check decision digest" }).click();
  await expect(page.locator("[data-pin-result]")).toContainText(
    "Digest mismatch",
  );
  expect(await download(page, "Download casebook backup")).toBe(
    serializeBook(acceptedBook),
  );
  await restore(page, longer);
  await inspect(page, acceptedRaw);
  await expect(comparison(page)).toContainText(
    "Local assessment on that date · current",
  );
  await expect(comparison(page)).toContainText(
    "A later local decision #7 supersedes this sign-off",
  );
  await expect(comparison(page)).not.toContainText("Local review renews");
});
