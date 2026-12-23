import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { test, expect, freezeClock, recordCspViolations } from "./fixtures.js";

async function openForm(page, summary, label) {
  const form = page.getByRole("form", { name: label, exact: true });
  if (!(await form.isVisible()))
    await page.getByText(summary, { exact: true }).click();
  return form;
}

async function openCase(page, title = "Fixture source review") {
  const form = await openForm(page, "Open a new case", "New case");
  await form.getByLabel("Case title").fill(title);
  await form
    .getByLabel("Review question")
    .fill("Do both fixture passages describe the same review condition?");
  await form.getByLabel("Case owner").fill("Case owner");
  await form.getByLabel("Recorded by").fill("Intake reviewer");
  await form.getByRole("checkbox").nth(0).check();
  await form.getByRole("checkbox").nth(1).check();
  await form.getByRole("button", { name: "Open case" }).click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
}

async function capture(page, sourceId, excerpt, stance = "supports") {
  const form = await openForm(
    page,
    "Record a source capture",
    "New evidence capture",
  );
  await form
    .getByRole("combobox", { name: "Source", exact: true })
    .selectOption(sourceId);
  await form
    .getByLabel("Page or section locator")
    .fill("Fixture appendix, paragraph one");
  await form.getByLabel("Dated excerpt or observation").fill(excerpt);
  await form.getByLabel("Relation to the question").selectOption(stance);
  await form.getByLabel("Recorded by").fill("Evidence recorder");
  await form.getByRole("button", { name: "Save capture" }).click();
  await expect(form).toBeHidden();
}

async function decide(page, reviewer) {
  const form = await openForm(page, "Record a decision", "Case decision");
  await form.getByLabel("Disposition").selectOption("accept");
  await form
    .getByLabel("Decision rationale")
    .fill(
      "The two independent fixture references support this narrow review question.",
    );
  await form.getByLabel("Recorded by").fill(reviewer);
  await form.getByRole("button", { name: "Save decision" }).click();
}

async function download(page, label) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: label }).click();
  const item = await pending;
  return readFile(await item.path(), "utf8");
}

test("case survives a new page and reconstructs its signed evidence basis before escalation", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const requests = [];
  context.on("request", (req) => requests.push(req.url()));
  await page.goto("/");
  await page.getByRole("link", { name: "Review casebook" }).click();
  await openCase(page);
  await capture(
    page,
    "S-G01",
    "The sample excerpt describes fixture condition alpha.",
  );
  await capture(
    page,
    "S-G02",
    "The second sample also describes fixture condition alpha.",
  );
  await decide(page, "Case owner");
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await decide(page, "Independent reader");
  await expect(page.locator("[data-assessment]")).toHaveText("current");
  const decisionSeq = await page
    .locator("[data-history] option")
    .nth(1)
    .getAttribute("value");

  const resumed = await context.newPage();
  await page.close();
  await resumed.goto("/casebook.html");
  await expect(resumed.locator("[data-assessment]")).toHaveText("current");
  const issue = await openForm(resumed, "Open an escalation", "New escalation");
  await issue
    .getByRole("combobox", { name: "Source", exact: true })
    .selectOption("S-G01");
  await issue.getByLabel("Severity").selectOption("critical");
  await issue.getByLabel("Escalation owner").fill("Lead reviewer");
  await issue
    .getByLabel("Escalation reason")
    .fill("The fixture text may have changed since the review.");
  await issue.getByLabel("Recorded by").fill("Opening reviewer");
  await issue.getByRole("button", { name: "Open escalation" }).click();
  await expect(resumed.locator("[data-assessment]")).toHaveText("reopened");
  await expect(resumed.getByRole("complementary")).toContainText(
    "Lead reviewer",
  );
  await capture(
    resumed,
    "S-G01",
    "The revised fixture passage describes condition beta.",
    "contradicts",
  );
  await resumed.getByText("Compare captures", { exact: true }).click();
  await expect(resumed.getByText(/alpha\. → The revised/)).toBeVisible();

  const resolution = await openForm(
    resumed,
    "Resolve an escalation",
    "Resolve escalation",
  );
  await resolution
    .getByLabel("Resolution reason")
    .fill("The subsequent capture records the changed fixture passage.");
  await resolution.getByLabel("Recorded by").fill("Opening reviewer");
  await resolution.getByRole("button", { name: "Resolve escalation" }).click();
  await expect(resumed.getByRole("alert")).not.toBeEmpty();
  await resolution.getByLabel("Recorded by").fill("Second reviewer");
  await resolution.getByRole("button", { name: "Resolve escalation" }).click();
  await expect(resolution).toBeHidden();
  await expect(resumed.getByLabel("Case record")).toContainText(
    "Second reviewer",
  );
  await decide(resumed, "Independent reader");
  await expect(resumed.getByRole("alert")).not.toBeEmpty();

  await resumed.getByLabel("View at event").selectOption(decisionSeq);
  await expect(resumed.locator("[data-assessment]")).toHaveText("current");
  await expect(
    resumed.getByText("Record a source capture", { exact: true }),
  ).toHaveCount(0);
  await expect(resumed.getByLabel("Case record")).not.toContainText(
    "condition beta",
  );
  await resumed.getByLabel("View at event").selectOption("");
  await expect(resumed.getByLabel("Case record")).toContainText(
    "condition beta",
  );
  const handover = await download(resumed, "Download handover");
  expect(handover).toContain("Fixture source review");
  expect(handover).toContain("Second reviewer");
  expect(
    requests.filter(
      (url) => !url.startsWith(new URL(resumed.url()).origin + "/"),
    ),
  ).toEqual([]);
  expect(requests.filter((url) => url.includes("/api/check"))).toEqual([]);
});

test("journal backup restores in a fresh browser and refuses truncated, malformed and racing imports", async ({
  page,
  browser,
  context,
}, info) => {
  test.setTimeout(90000);
  await page.goto("/casebook.html");
  await openCase(page);
  const early = await download(page, "Download casebook backup");
  const stale = await context.newPage();
  await stale.goto("/casebook.html");
  await expect(
    stale.getByRole("heading", { name: "Fixture source review" }),
  ).toBeVisible();
  await capture(
    page,
    "S-G01",
    "The first dated fixture capture is available for review.",
  );
  await expect(stale.locator("#cb-external")).toBeVisible();
  const frm = await openForm(
    stale,
    "Record a source capture",
    "New evidence capture",
  );
  await frm.getByLabel("Page or section locator").fill("Later page");
  await frm
    .getByLabel("Dated excerpt or observation")
    .fill("A competing draft must not overwrite current evidence.");
  await frm.getByLabel("Recorded by").fill("Concurrent writer");
  await frm.getByRole("button", { name: "Save capture" }).click();
  await expect(stale.getByRole("alert")).not.toBeEmpty();
  await stale
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(stale.getByLabel("Case record")).toContainText(
    "first dated fixture capture",
  );

  const backup = await download(page, "Download casebook backup");
  async function choose(target, text) {
    await target.getByLabel("Preview casebook backup").setInputFiles({
      name: "casebook.json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
  }
  await choose(stale, backup);
  await expect(stale.getByText(/These journals match/)).toBeVisible();
  await expect(
    stale.getByText("Restore preview", { exact: true }),
  ).toBeVisible();
  await capture(
    page,
    "S-G02",
    "A separate tab saves a subsequent fixture observation.",
  );
  await stale.getByRole("button", { name: "Confirm restore" }).click();
  await expect(stale.getByRole("alert")).toContainText("changed");
  const retained = await download(page, "Download casebook backup");
  await choose(page, early);
  await expect(page.getByRole("status")).toContainText("ends before local event #2");
  await expect(page.getByRole("button", { name: "Confirm restore" })).toHaveCount(0);
  expect(await download(page, "Download casebook backup")).toEqual(retained);
  await choose(page, "{broken import");
  await expect(
    page.getByRole("button", { name: "Confirm restore" }),
  ).toHaveCount(0);
  await expect(page.getByRole("alert")).not.toBeEmpty();
  const fresh = await browser.newContext(info.project.use);
  try {
    const csp = await recordCspViolations(fresh);
    await freezeClock(fresh);
    const recovery = await fresh.newPage();
    await recovery.goto(new URL("/casebook.html", page.url()).href);
    await choose(recovery, early);
    await recovery.getByRole("button", { name: "Confirm restore" }).click();
    await expect(recovery.getByRole("status")).toHaveText("Casebook restored.");
    await choose(recovery, backup);
    await expect(recovery.getByText(/Restore will add 1 new event/)).toBeVisible();
    await expect(
      recovery.getByText("Restore preview", { exact: true }),
    ).toBeVisible();
    await recovery.getByRole("button", { name: "Confirm restore" }).click();
    await expect(recovery.getByRole("status")).toHaveText("Casebook restored.");
    await recovery.reload();
    expect(
      JSON.parse(await download(recovery, "Download casebook backup")),
    ).toEqual(JSON.parse(backup));
    expect(csp).toEqual([]);
  } finally {
    await fresh.close();
  }
});

test("custom references are validated and stored excerpts render as text", async ({
  page,
}) => {
  await page.goto("/review.html");
  await page.getByRole("link", { name: "Review casebook" }).click();
  const form = await openForm(page, "Open a new case", "New case");
  await form.getByLabel("Case title").fill("Custom source fixture");
  await form
    .getByLabel("Review question")
    .fill("Does this synthetic document describe the fixture rule?");
  await form.getByLabel("Case owner").fill("Local editor");
  await form.getByLabel("Recorded by").fill("Recorder");
  await form
    .getByLabel("Minimum distinct publishers and source hosts")
    .fill("1");
  await form.getByRole("button", { name: "Add source reference" }).click();
  await form.getByLabel("Source title").fill("Fixture document");
  await form.getByLabel("Publisher", { exact: true }).fill("Fixture publisher");
  await form
    .getByLabel("Source URL (HTTPS)")
    .fill("http://example.invalid/fixture");
  await form.getByRole("button", { name: "Open case" }).click();
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await form
    .getByLabel("Source URL (HTTPS)")
    .fill("https://example.invalid/fixture");
  await form.getByRole("button", { name: "Open case" }).click();
  await expect(
    page.getByRole("heading", { name: "Custom source fixture" }),
  ).toBeVisible();
  const captureForm = await openForm(
    page,
    "Record a source capture",
    "New evidence capture",
  );
  const id = await captureForm
    .getByRole("combobox", { name: "Source", exact: true })
    .inputValue();
  await capture(
    page,
    id,
    "Literal markup in a fixture <strong data-fixture>review text</strong>.",
  );
  await expect(page.getByLabel("Case record")).toContainText(
    "<strong data-fixture>",
  );
  await expect(page.locator("[data-fixture]")).toHaveCount(0);
});

test("a UTC date change refreshes the review while preserving a pending handoff", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/casebook.html");
  await openCase(page);
  await capture(
    page,
    "S-G01",
    "The dated sample records fixture condition alpha.",
  );
  await capture(
    page,
    "S-G02",
    "The other dated sample records fixture condition alpha.",
  );
  await decide(page, "Independent reader");
  await expect(page.locator("[data-assessment]")).toHaveText("current");
  const before = await page
    .locator("[data-history] option")
    .nth(1)
    .getAttribute("value");
  const handoff = await openForm(
    page,
    "Change case assignment or deadline",
    "Case reassignment",
  );
  await handoff.getByLabel("New case owner").fill("Next reviewer");
  await page.clock.setFixedTime(new Date("2027-01-01T00:05:00.000Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator("[data-assessment]")).toHaveText("reopened");
  await expect(page.getByLabel("Case record")).toContainText("stale");
  await expect(handoff.getByLabel("New case owner")).toHaveValue(
    "Next reviewer",
  );
  await handoff.getByLabel("Next review due (UTC)").fill("2027-01-10");
  await handoff
    .getByLabel("Reason for assignment or deadline change")
    .fill("Hand the dated-source recheck to the next reviewer.");
  await handoff.getByLabel("Recorded by").fill("Handoff recorder");
  await handoff.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.getByLabel("Case record")).toContainText(
    "Owner Next reviewer · due 10 Jan 2027",
  );
  await page.getByText("Assignment history", { exact: true }).click();
  await expect(page.getByLabel("Case record")).toContainText(
    "Handoff recorder",
  );
  await page.getByLabel("View at event").selectOption(before);
  await expect(page.locator("[data-assessment]")).toHaveText("current");
  await expect(page.getByLabel("Case record")).toContainText(
    "Owner Case owner",
  );
});

test("case data survives closing Chromium and opening the same local profile", async ({
  baseURL,
}, info) => {
  test.setTimeout(60000);
  const profile = await mkdtemp(join(tmpdir(), "stable-desk-casebook-test-"));
  let context;
  const launch = async () => {
    const next = await chromium.launchPersistentContext(profile, {
      ...info.project.use.launchOptions,
      viewport: info.project.use.viewport,
      isMobile: info.project.use.isMobile,
      hasTouch: info.project.use.hasTouch,
    });
    await freezeClock(next);
    return next;
  };
  try {
    context = await launch();
    const recording = await context.newPage();
    await recording.goto(new URL("casebook.html", baseURL).href);
    await openCase(recording, "Persisted fixture case");
    await capture(
      recording,
      "S-G01",
      "The evidence must survive a complete browser restart.",
    );
    const original = await download(recording, "Download casebook backup");
    await context.close();
    context = await launch();
    const reopened = await context.newPage();
    await reopened.goto(new URL("casebook.html", baseURL).href);
    await expect(reopened.getByLabel("Case record")).toContainText(
      "The evidence must survive",
    );
    expect(await download(reopened, "Download casebook backup")).toBe(original);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});
