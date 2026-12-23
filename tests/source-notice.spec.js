import { append } from "../src/casebook.js";
import { readFile } from "node:fs/promises";
import { test, expect, freezeClock, recordCspViolations } from "./fixtures.js";

const fixture = await readFile(
  new URL("./compat/5.5-source-notice.json", import.meta.url),
  "utf8",
);
const url = "https://fixture.example/operating-rules?edition=2";
const reference = "Correction-17";
const notice = (page) =>
  page.getByRole("region", { name: "Source correction notices" });
const impact = (page) => page.getByRole("region", { name: "Notice impact" });
const match = (page, id, source = "SRC-" + id) =>
  notice(page).locator(
    '[data-notice-case="' + id + '"][data-notice-source="' + source + '"]',
  );
const confirm = (page) =>
  notice(page).getByRole("button", { name: "File selected follow-ups" });
const select = (page, id) =>
  notice(page)
    .getByRole("checkbox", { name: "Select " + id, exact: true })
    .check();

async function restore(page, raw = fixture) {
  await page.goto("/casebook.html");
  await page.getByLabel("Preview casebook backup").setInputFiles({
    name: "casebook.json",
    mimeType: "application/json",
    buffer: Buffer.from(raw),
  });
  await page.getByRole("button", { name: "Confirm restore" }).click();
  await expect(page.getByRole("status")).toHaveText("Casebook restored.");
}
async function download(page, name) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  return readFile(await (await pending).path(), "utf8");
}
async function lookup(page, document = url + "#notice", ref = reference) {
  await notice(page).getByLabel("Document URL").fill(document);
  await notice(page).getByLabel("Notice reference").fill(ref);
  await notice(page)
    .getByRole("button", { name: "Preview notice impact" })
    .click();
  await expect(impact(page)).toBeVisible();
}
async function details(
  page,
  text = "Compare the correction with the signed passage.",
) {
  const panel = notice(page);
  await panel.getByLabel("Severity", { exact: true }).selectOption("high");
  await panel.getByLabel("Reviewed by").fill("Notice reviewer");
  await panel.getByLabel("Follow-up due (UTC)").fill("2026-12-08");
  await panel.getByLabel("Reason for follow-up").fill(text);
}
async function save(page, ids) {
  await confirm(page).click();
  await expect(notice(page)).toContainText(
    "Filed follow-ups for " + ids.join(", ") + ".",
  );
}
async function openEvidence(page, id) {
  const row = match(page, id);
  await row.locator("summary").focus();
  await row.locator("summary").press("Enter");
  await expect(
    row.getByRole("heading", { name: "Latest observation on this source" }),
  ).toBeVisible();
  return row;
}
async function selectCase(page, id) {
  await page
    .locator('aside button[data-case="' + id + '"]')
    .last()
    .click();
  await expect(
    page
      .getByRole("region", { name: "Case record" })
      .getByRole("heading", { name: "Fixture case " + id + " only" }),
  ).toBeVisible();
}

test("triage retains the original signed passage, files only the selected active case and survives ordinary resolution and restore", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90000);
  const remote = [];
  page.on("request", (r) => {
    if (!["127.0.0.1", "localhost"].includes(new URL(r.url()).hostname))
      remote.push(r.url());
  });
  await restore(page);
  const before = await download(page, "Download casebook backup");
  const decision = await download(page, "Download decision packet #11");
  await lookup(
    page,
    "https://FIXTURE.example:443/operating-rules?edition=2#erratum",
  );
  await expect(impact(page)).toContainText(
    "3 matching source records across 3 cases",
  );
  await expect(notice(page).getByRole("checkbox")).toHaveCount(2);
  await expect(confirm(page)).toBeDisabled();
  const a = await openEvidence(page, "A");
  await expect(a).toContainText("Owner · Owner A · case status · reopened");
  await expect(a).toContainText("Journal event #19");
  await expect(a).toContainText("Later unsigned observation for fixture A.");
  await expect(a).toContainText("Journal event #11");
  await expect(a).toContainText("Latest decision in this case.");
  await expect(a).toContainText("Original passage cited at sign-off");
  await expect(a).toContainText("Signed passage specific to fixture A.");
  await expect(a).toContainText("Journal event #6");
  await expect(match(page, "B")).toContainText(
    "Owner B · case status · current",
  );
  const c = await openEvidence(page, "C");
  await expect(c).toContainText("Retired source");
  await expect(c).toContainText("C-NEXT");
  await expect(c).toContainText("Journal event #13");
  await expect(c).toContainText(
    "A later case decision cites different evidence.",
  );
  await expect(c).not.toContainText(
    "Current C text comes from a different document.",
  );
  await expect(c.getByRole("checkbox")).toHaveCount(0);
  await expect(match(page, "D")).toHaveCount(0);
  await expect(match(page, "E")).toHaveCount(0);
  expect(await download(page, "Download casebook backup")).toBe(before);
  await select(page, "A");
  await details(page);
  await save(page, ["A"]);
  await expect(a).toContainText("Open follow-up");
  await expect(match(page, "B").getByRole("checkbox")).not.toBeChecked();
  expect(await download(page, "Download decision packet #11")).toBe(decision);
  const pack = JSON.parse(await download(page, "Download case package"));
  expect(pack.journal.events.at(-1).command).toMatchObject({
    caseId: "A",
    type: "escalate",
    sourceId: "SRC-A",
    owner: "Owner A",
    actor: "Notice reviewer",
    severity: "high",
    due: "2026-12-08",
  });
  expect(pack.journal.events.every((e) => e.command.caseId === "A")).toBe(true);
  expect(JSON.stringify(pack)).not.toContain("Fixture case B only");
  await page.getByText("Record a source capture", { exact: true }).click();
  const cap = page.getByRole("form", { name: "New evidence capture" });
  await cap.getByLabel("Page or section locator").fill("Correction, section 9");
  await cap
    .getByLabel("Dated excerpt or observation")
    .fill("Correction reviewed against the archived original.");
  await cap.getByLabel("Recorded by").fill("Second reader");
  await cap.getByRole("button", { name: "Save capture" }).click();
  await expect(cap).toBeHidden();
  await page.getByText("Resolve an escalation", { exact: true }).click();
  const resolve = page.getByRole("form", { name: "Resolve escalation" });
  await resolve
    .getByLabel("Resolution reason")
    .fill("Checked the follow-up passage and its locator.");
  await resolve.getByLabel("Recorded by").fill("Notice reviewer");
  await resolve.getByRole("button", { name: "Resolve escalation" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "other than the escalator",
  );
  await resolve.getByLabel("Recorded by").fill("Independent closer");
  await resolve.getByRole("button", { name: "Resolve escalation" }).click();
  await expect(resolve).toBeHidden();
  await lookup(page);
  await expect(a).toContainText("Resolved follow-up");
  await expect(a).toContainText("Independent closer");
  await expect(a.getByRole("checkbox")).toHaveCount(0);
  const after = await download(page, "Download casebook backup");
  expect(JSON.parse(after).events.length).toBe(
    JSON.parse(before).events.length + 3,
  );
  expect(await download(page, "Download decision packet #11")).toBe(decision);
  const receiving = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  const violations = await recordCspViolations(receiving);
  await freezeClock(receiving);
  try {
    const other = await receiving.newPage();
    await restore(other, after);
    await lookup(other, url + "#different-anchor");
    await expect(match(other, "A")).toContainText("Resolved follow-up");
    await expect(match(other, "B").getByRole("checkbox")).not.toBeChecked();
    expect(await download(other, "Download casebook backup")).toBe(after);
    expect(await download(other, "Download decision packet #11")).toBe(
      decision,
    );
  } finally {
    await receiving.close();
  }
  expect(violations).toEqual([]);
  expect(remote).toEqual([]);
});

test("a competing tab invalidates an all-case filing and retry queues only the remaining case", async ({
  page,
  context,
}) => {
  await restore(page);
  await lookup(page);
  await select(page, "A");
  await select(page, "B");
  await details(page, " invalid leading space");
  await confirm(page).click();
  await expect(page.getByRole("alert")).toContainText("follow-up");
  expect(
    JSON.parse(await download(page, "Download casebook backup")).events,
  ).toHaveLength(19);
  await details(page);
  const second = await context.newPage();
  await second.goto("/casebook.html");
  await lookup(second);
  await select(second, "B");
  await details(second, "Second reviewer’s selected filing.");
  await save(second, ["B"]);
  await confirm(page).click();
  await expect(page.getByRole("alert")).toContainText("saved casebook changed");
  const raced = JSON.parse(await download(second, "Download casebook backup"));
  expect(raced.events).toHaveLength(20);
  expect(raced.events.at(-1).command.caseId).toBe("B");
  await page
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(impact(page)).toBeHidden();
  await notice(page)
    .getByRole("button", { name: "Preview notice impact" })
    .click();
  await expect(match(page, "B")).toContainText("Open follow-up");
  await expect(confirm(page)).toBeDisabled();
  await expect(notice(page).getByLabel("Reason for follow-up")).toHaveValue(
    "Compare the correction with the signed passage.",
  );
  await select(page, "A");
  await save(page, ["A"]);
  const complete = JSON.parse(await download(page, "Download casebook backup"));
  expect(
    complete.events
      .slice(19)
      .map((e) => [e.command.caseId, e.command.sourceId, e.command.owner]),
  ).toEqual([
    ["B", "SRC-B", "Owner B"],
    ["A", "SRC-A", "Owner A"],
  ]);
  await lookup(page, url, reference);
  await expect(notice(page).getByRole("checkbox")).toHaveCount(0);
  await lookup(page, url, reference.toLowerCase());
  await expect(notice(page).getByRole("checkbox")).toHaveCount(2);
  expect(JSON.parse(await download(page, "Download casebook backup"))).toEqual(
    complete,
  );
});

test("URL edits invalidate selection while case navigation preserves the draft and historical controls stay read-only", async ({
  page,
}) => {
  const openings = JSON.parse(fixture);
  openings.events = openings.events.slice(0, 5);
  await restore(page, JSON.stringify(openings));
  await lookup(page);
  await select(page, "A");
  await details(page, "Follow up when the document is available.");
  const a = await openEvidence(page, "A");
  await expect(a).toContainText("No capture recorded");
  await expect(a).toContainText("No decision cites a capture");
  await selectCase(page, "B");
  await expect(match(page, "A").getByRole("checkbox")).toBeChecked();
  await page.getByLabel("View at event").selectOption("2");
  await expect(notice(page)).toContainText(
    "including events after the displayed case cutoff",
  );
  await expect(confirm(page)).toBeDisabled();
  await expect(match(page, "A").getByRole("checkbox")).toBeDisabled();
  await page.getByLabel("View at event").selectOption("");
  await expect(confirm(page)).toBeEnabled();
  const urlInput = notice(page).getByLabel("Document URL");
  await urlInput.fill("https://unmatched.example/reports");
  await expect(impact(page)).toBeHidden();
  await notice(page)
    .getByRole("button", { name: "Preview notice impact" })
    .click();
  await expect(impact(page)).toContainText(
    "No saved case references this document.",
  );
  await lookup(page);
  await expect(match(page, "A").getByRole("checkbox")).not.toBeChecked();
  await expect(notice(page).getByLabel("Reason for follow-up")).toHaveValue(
    "Follow up when the document is available.",
  );
  await select(page, "A");
  await notice(page)
    .getByLabel("Notice reference")
    .fill(reference + "-amended");
  await expect(impact(page)).toBeHidden();
  await notice(page)
    .getByRole("button", { name: "Preview notice impact" })
    .click();
  await expect(confirm(page)).toBeDisabled();
  await select(page, "B");
  await page.clock.setFixedTime(new Date("2026-11-28T10:00:00Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(impact(page)).toBeHidden();
  await notice(page)
    .getByRole("button", { name: "Preview notice impact" })
    .click();
  await expect(impact(page)).toContainText("28 Nov 2026 UTC");
  await expect(confirm(page)).toBeDisabled();
  await urlInput.fill("http://fixture.example/insecure");
  await notice(page)
    .getByRole("button", { name: "Preview notice impact" })
    .click();
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await expect(impact(page)).toBeHidden();
  expect(JSON.parse(await download(page, "Download casebook backup"))).toEqual(
    openings,
  );
});

test("one confirmation files every selected case once, including when a retired document is reintroduced", async ({
  page,
}) => {
  const old = JSON.parse(fixture);
  const reintroduced = append(
    old,
    {
      type: "replace",
      caseId: "C",
      actor: "Source editor",
      sourceId: "C-NEXT",
      source: {
        id: "C-RETURN",
        title: "Returned fixture manual",
        publisher: "Fixture press",
        url: url + "#returned",
      },
      reason:
        "The current authority moved its manual back to the original location.",
    },
    "2026-11-26T10:00:00.000Z",
  );
  await restore(page, JSON.stringify(reintroduced));
  await lookup(page);
  await expect(impact(page)).toContainText(
    "4 matching source records across 3 cases",
  );
  await expect(match(page, "C").getByRole("checkbox")).toHaveCount(0);
  await expect(match(page, "C", "C-RETURN").getByRole("checkbox")).toHaveCount(
    1,
  );
  await select(page, "A");
  await select(page, "B");
  await select(page, "C");
  await details(page);
  await save(page, ["A", "B", "C"]);
  await expect(notice(page).getByRole("checkbox")).toHaveCount(0);
  const stored = JSON.parse(await download(page, "Download casebook backup"));
  expect(
    stored.events
      .slice(20)
      .map((e) => [e.command.type, e.command.caseId, e.command.sourceId]),
  ).toEqual([
    ["escalate", "A", "SRC-A"],
    ["escalate", "B", "SRC-B"],
    ["escalate", "C", "C-RETURN"],
  ]);
  expect(new Set(stored.events.slice(20).map((e) => e.at)).size).toBe(1);
  await lookup(page);
  await expect(notice(page).getByRole("checkbox")).toHaveCount(0);
  expect(JSON.parse(await download(page, "Download casebook backup"))).toEqual(
    stored,
  );
});
