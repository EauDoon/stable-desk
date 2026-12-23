import { readFile } from "node:fs/promises";
import { test, expect, freezeClock, recordCspViolations } from "./fixtures.js";
import { append, emptyBook, serializeBook } from "../src/casebook.js";

const subject = "PACK-01";
const source = {
  id: "DOC-A",
  title: "Fixture reference",
  publisher: "Fixture editor",
  url: "https://fixture.example/document",
};
const oldTime = "2026-11-23T10:30:00.000Z";
const title = "Review the fixture index";
const newCase = (caseId, title) => ({
  type: "open",
  caseId,
  title,
  question: "Does the fixture procedure match the cited text?",
  owner: "Desk owner",
  due: "2026-12-03",
  maxAge: 1,
  minPublishers: 1,
  sources: [source],
  actor: "Register editor",
});
function senderJournal() {
  const events = [
    [newCase(subject, title), "2026-11-21T09:00:00.000Z"],
    [
      newCase(
        "UNRELATED-SENDER",
        "Sender-only fixture with separate client notes",
      ),
      "2026-11-22T09:00:00.000Z",
    ],
    [
      {
        type: "capture",
        caseId: subject,
        sourceId: source.id,
        observed: "2026-11-23",
        locator: "Fixture rule 7",
        excerpt: "The first fixture passage supports the stated rule.",
        stance: "supports",
        actor: "Passage reviewer",
      },
      oldTime,
    ],
    [
      {
        type: "decide",
        caseId: subject,
        disposition: "accept",
        reason: "The recorded passage supports the fixture decision.",
        actor: "Decision reviewer",
      },
      oldTime,
    ],
  ];
  return events.reduce(
    (book, [command, at]) => append(book, command, at),
    emptyBook(),
  );
}
const localTitle = "Recipient-only investigation";
function recipientJournal() {
  return append(
    emptyBook(),
    newCase("RECIPIENT-LOCAL", localTitle),
    "2026-11-26T12:00:00.000Z",
  );
}
async function file(page, label, contents) {
  await page.getByLabel(label, { exact: true }).setInputFiles({
    name: "fixture.json",
    mimeType: "application/json",
    buffer: Buffer.from(contents),
  });
}
async function restore(page, book) {
  await page.goto("/casebook.html");
  await file(page, "Preview casebook backup", serializeBook(book));
  await page.getByRole("button", { name: "Confirm restore" }).click();
  await expect(page.getByRole("status")).toHaveText("Casebook restored.");
}
async function download(page, name) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  return readFile(await (await pending).path(), "utf8");
}
async function selectPackage(page, raw, outcome) {
  await file(page, "Preview case package", raw);
  const preview = page.getByRole("region", { name: "Case package preview" });
  await expect(
    preview.getByRole("heading", { name: outcome, exact: true }),
  ).toBeVisible();
  return preview;
}
async function importPreview(page) {
  await page.getByRole("button", { name: "Confirm case import" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Case imported into this browser.",
  );
}
async function freshRecipient(browser, options, url) {
  const context = await browser.newContext({
    ...options,
    baseURL: new URL(url).origin,
  });
  const violations = await recordCspViolations(context);
  await freezeClock(context);
  const page = await context.newPage();
  await page.goto("/casebook.html");
  return { context, page, violations };
}
async function capture(page, excerpt) {
  await page.getByText("Record a source capture", { exact: true }).click();
  const form = page.getByRole("form", { name: "New evidence capture" });
  await form.getByLabel("Page or section locator").fill("Updated fixture rule");
  await form.getByLabel("Dated excerpt or observation").fill(excerpt);
  await form.getByLabel("Recorded by").fill("Follow-up reviewer");
  await form.getByRole("button", { name: "Save capture" }).click();
  await expect(form).toBeHidden();
}

test("only the chosen case travels and a recipient reconstructs the original decision day", async ({
  page: sender,
  browser,
}, info) => {
  test.setTimeout(90000);
  await restore(sender, senderJournal());
  const raw = await download(sender, "Download case package");
  expect(raw).not.toContain("UNRELATED-SENDER");
  expect(raw).not.toContain("separate client notes");
  const pack = JSON.parse(raw);
  expect(pack.journal.events.length).toBe(3);
  const clean = await freshRecipient(browser, info.project.use, sender.url());
  try {
    await selectPackage(clean.page, raw, "Add a new case");
    await importPreview(clean.page);
    expect(
      JSON.parse(await download(clean.page, "Download casebook backup")),
    ).toEqual(pack.journal);
  } finally {
    await clean.context.close();
  }
  expect(clean.violations).toEqual([]);

  const other = await freshRecipient(browser, info.project.use, sender.url());
  try {
    const receiver = other.page;
    await restore(receiver, recipientJournal());
    const preview = await selectPackage(receiver, raw, "Add a new case");
    await expect(preview).toContainText(title);
    await expect(preview).toContainText("Incoming events · 3");
    await expect(receiver.getByLabel("Case record")).toContainText(localTitle);
    await importPreview(receiver);
    await expect(
      receiver.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(receiver.locator("[data-assessment]")).toHaveText("reopened");
    const decision = await receiver
      .getByLabel("View at event")
      .getByRole("option", { name: /decide/ })
      .getAttribute("value");
    await receiver.getByLabel("View at event").selectOption(decision);
    await expect(receiver.locator("[data-assessment]")).toHaveText("current");
    await expect(receiver.getByLabel("Case record")).toContainText(
      "recorded 23 Nov 2026, 10:30 UTC by Decision reviewer",
    );
    await expect(receiver.getByLabel("Case record")).toContainText(
      "Received in this journal",
    );
    await expect(
      receiver.getByRole("button", { name: "Download case package" }),
    ).toHaveCount(0);
    await receiver.getByLabel("View at event").selectOption("");
    expect(
      JSON.parse(await download(receiver, "Download case package")),
    ).toEqual(pack);
    const before = await download(receiver, "Download casebook backup");
    expect(before).toContain(localTitle);
    await receiver.reload();
    await selectPackage(receiver, raw, "This case is already up to date");
    await expect(
      receiver.getByRole("button", { name: "Confirm case import" }),
    ).toHaveCount(0);
    expect(await download(receiver, "Download casebook backup")).toBe(before);
  } finally {
    await other.context.close();
  }
  expect(other.violations).toEqual([]);
});

test("a stale import is rejected; a matching extension imports once and a conflicting suffix is inspectable", async ({
  page: sender,
  browser,
}, info) => {
  test.setTimeout(90000);
  await restore(sender, senderJournal());
  const initial = await download(sender, "Download case package");
  const other = await freshRecipient(browser, info.project.use, sender.url());
  const receiver = other.page;
  try {
    await restore(receiver, recipientJournal());
    await selectPackage(receiver, initial, "Add a new case");
    await importPreview(receiver);
    await capture(
      sender,
      "The sender records a new fixture passage after the decision.",
    );
    const extended = await download(sender, "Download case package");
    const addition = await selectPackage(
      receiver,
      extended,
      "Extend matching case history",
    );
    await expect(addition).toContainText("Shared events · 3");
    const second = await other.context.newPage();
    await second.goto("/casebook.html");
    await expect(
      second.getByRole("heading", { name: localTitle, exact: true }),
    ).toBeVisible();
    await capture(
      second,
      "A separate local case keeps this new receiving-side note.",
    );
    await expect(receiver.locator("#cb-external")).toBeVisible();
    await receiver.getByRole("button", { name: "Confirm case import" }).click();
    await expect(receiver.getByRole("alert")).toContainText(/changed/i);
    await receiver
      .getByRole("button", { name: "Load latest saved casebook" })
      .click();
    await expect(receiver.getByRole("status")).toHaveText(
      "Loaded the latest saved journal.",
    );
    await selectPackage(receiver, extended, "Extend matching case history");
    await importPreview(receiver);
    const latest = await download(receiver, "Download casebook backup");
    expect(latest).toContain("receiving-side note");
    await selectPackage(
      receiver,
      initial,
      "This package is older than the local case",
    );
    await expect(
      receiver.getByRole("button", { name: "Confirm case import" }),
    ).toHaveCount(0);
    expect(await download(receiver, "Download casebook backup")).toBe(latest);
    await capture(
      sender,
      "Sender interpretation of the final fixture paragraph.",
    );
    await capture(
      receiver,
      "Recipient interpretation of the final fixture paragraph.",
    );
    const divergent = await download(sender, "Download case package");
    const before = await download(receiver, "Download casebook backup");
    const fork = await selectPackage(
      receiver,
      divergent,
      "Case histories diverge",
    );
    await expect(fork).toContainText("First differing case event #5");
    await expect(fork.getByText("excerpt", { exact: true })).toBeVisible();
    await expect(
      fork.getByText(/Local · Recipient interpretation/),
    ).toBeVisible();
    await expect(
      fork.getByText(/Incoming · Sender interpretation/),
    ).toBeVisible();
    await fork
      .getByText("Inspect conflicting records", { exact: true })
      .click();
    await expect(fork).toContainText("Sender interpretation");
    await expect(fork).toContainText("Recipient interpretation");
    await expect(
      receiver.getByRole("button", { name: "Confirm case import" }),
    ).toHaveCount(0);
    expect(await download(receiver, "Download casebook backup")).toBe(before);
  } finally {
    await other.context.close();
  }
  expect(other.violations).toEqual([]);
});

test("invalid or mismatched files clear either pending confirmation without changing the journal", async ({
  page,
}) => {
  await restore(page, senderJournal());
  const original = await download(page, "Download casebook backup");
  const raw = await download(page, "Download case package");
  await file(page, "Preview casebook backup", original);
  await expect(
    page.getByRole("button", { name: "Confirm restore" }),
  ).toBeVisible();
  await file(page, "Preview case package", original);
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await expect(
    page.getByRole("button", { name: "Confirm restore" }),
  ).toHaveCount(0);
  const mutated = JSON.parse(raw);
  mutated.journal.events[0].command.title = "Changed after export";
  await file(page, "Preview case package", JSON.stringify(mutated));
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await expect(
    page.getByRole("button", { name: "Confirm case import" }),
  ).toHaveCount(0);
  await selectPackage(page, raw, "This case is already up to date");
  await file(page, "Preview casebook backup", raw);
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await expect(
    page.getByRole("region", { name: "Case package preview" }),
  ).toHaveCount(0);
  expect(await download(page, "Download casebook backup")).toBe(original);
});

test("a valid future-dated extension remains inspectable until the recipient clock catches up", async ({
  page: sender,
  browser,
}, info) => {
  await restore(sender, senderJournal());
  const base = await download(sender, "Download case package");
  const recipient = await freshRecipient(
    browser,
    info.project.use,
    sender.url(),
  );
  try {
    const receiver = recipient.page;
    await restore(receiver, recipientJournal());
    await selectPackage(receiver, base, "Add a new case");
    await importPreview(receiver);
    const before = await download(receiver, "Download casebook backup");
    await sender.clock.setFixedTime(new Date("2026-12-01T10:00:00.000Z"));
    await capture(
      sender,
      "This fixture update was recorded after the recipient device date.",
    );
    const newer = await download(sender, "Download case package");
    const view = await selectPackage(
      receiver,
      newer,
      "Extend matching case history",
    );
    await expect(view).toContainText("Import unavailable");
    await expect(view).toContainText(/clock/i);
    await expect(
      receiver.getByRole("button", { name: "Confirm case import" }),
    ).toHaveCount(0);
    expect(await download(receiver, "Download casebook backup")).toBe(before);
  } finally {
    await recipient.context.close();
  }
  expect(recipient.violations).toEqual([]);
});
