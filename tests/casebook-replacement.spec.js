import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures.js";
import { append, emptyBook, serializeBook } from "../src/casebook.js";

const primary = {
  id: "HEAD",
  title: "Fixture handbook",
  publisher: "First fixture editor",
  url: "https://handbook.example/initial",
};
const original = {
  id: "INDEX",
  title: "Original fixture index",
  publisher: "Second fixture editor",
  url: "https://index.example/initial",
};
const caseId = "CASE-MOVE";
const at = "2026-11-24T10:00:00.000Z";
function fixture() {
  const commands = [
    {
      type: "open",
      title: "Research catalogue review",
      question: "Do both fixture documents describe the review procedure?",
      owner: "Desk owner",
      due: "2026-12-01",
      maxAge: 30,
      minPublishers: 2,
      sources: [primary, original],
      actor: "Intake editor",
    },
    ...[primary, original].map((s) => ({
      type: "capture",
      sourceId: s.id,
      observed: "2026-11-24",
      locator: "Section " + s.id,
      excerpt: "Original observation for " + s.title,
      stance: "supports",
      actor: "Original reader",
    })),
    {
      type: "decide",
      disposition: "accept",
      reason: "The dated references support this test question.",
      actor: "First reviewer",
    },
    {
      type: "escalate",
      sourceId: original.id,
      issueId: "ISSUE-MOVE",
      severity: "critical",
      owner: "Follow-up editor",
      due: "2026-11-30",
      reason: "The source moved to a different publisher.",
      actor: "Triage editor",
    },
  ];
  return commands.reduce(
    (book, c) => append(book, { ...c, caseId }, at),
    emptyBook(),
  );
}
async function restoreFixture(page) {
  await page.goto("/casebook.html");
  await page.getByLabel("Preview casebook backup").setInputFiles({
    name: "earlier-casebook.json",
    mimeType: "application/json",
    buffer: Buffer.from(serializeBook(fixture())),
  });
  await page.getByRole("button", { name: "Confirm restore" }).click();
  await expect(
    page.getByRole("heading", { name: "Research catalogue review" }),
  ).toBeVisible();
}
async function form(page, summary, name) {
  const target = page.getByRole("form", { name, exact: true });
  if (!(await target.isVisible()))
    await page.getByText(summary, { exact: true }).click();
  return target;
}
async function replaceDraft(
  page,
  sourceId = original.id,
  title = "Successor fixture volume",
) {
  const target = await form(
    page,
    "Replace a required source",
    "Source replacement",
  );
  await target
    .getByRole("combobox", { name: "Source to replace" })
    .selectOption(sourceId);
  await target.getByLabel("Successor title").fill(title);
  await target.getByLabel("Successor publisher").fill("Next fixture editor");
  await target
    .getByLabel("Successor URL (HTTPS)")
    .fill("https://successor.example/moved");
  await target
    .getByLabel("Reason for replacement")
    .fill("The upstream fixture now has a successor document.");
  await target.getByLabel("Recorded by").fill("Scope editor");
  return target;
}
async function saveCapture(page, sourceId, observed, excerpt) {
  const target = await form(
    page,
    "Record a source capture",
    "New evidence capture",
  );
  await target
    .getByRole("combobox", { name: "Source", exact: true })
    .selectOption(sourceId);
  await target.getByLabel("Observed on (UTC)").fill(observed);
  await target
    .getByLabel("Page or section locator")
    .fill("Updated fixture paragraph");
  await target.getByLabel("Dated excerpt or observation").fill(excerpt);
  await target.getByLabel("Recorded by").fill("Successor reader");
  await target.getByRole("button", { name: "Save capture" }).click();
  await expect(target).toBeHidden();
}

test("a source moves while an escalation and an earlier evidence decision survive", async ({
  page,
}) => {
  test.setTimeout(90000);
  await restoreFixture(page);
  const target = await form(
    page,
    "Replace a required source",
    "Source replacement",
  );
  const impact = target.locator("[data-impact]");
  await expect(impact).toContainText(primary.title);
  await expect(impact).toContainText("0 open escalations");
  await replaceDraft(page);
  await expect(impact).toContainText("1 open escalation");
  await expect(impact).toContainText("ISSUE-MOVE");
  await impact
    .getByText("Inspect retained observations", { exact: true })
    .click();
  await expect(impact).toContainText("Section INDEX");
  // A new title alone cannot turn an active document into a new source.
  await target.getByLabel("Successor URL (HTTPS)").fill(primary.url);
  await target.getByRole("button", { name: "Save source replacement" }).click();
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await expect(target.getByLabel("Successor title")).toHaveValue(
    "Successor fixture volume",
  );
  await target
    .getByLabel("Successor URL (HTTPS)")
    .fill("https://successor.example/moved");
  await target.getByRole("button", { name: "Save source replacement" }).click();
  const history = page.getByRole("region", {
    name: "Source replacement history",
  });
  await expect(history).toContainText("ISSUE-MOVE");
  await expect(
    history.getByRole("link", { name: original.title }),
  ).toHaveAttribute("href", original.url);
  await expect(history).toContainText("Scope editor");
  await history
    .getByText("Retired source observations", { exact: true })
    .click();
  await expect(history).toContainText("Original reader");
  await expect(history).toContainText("Section INDEX");
  const current = page.locator("[data-summary]");
  await expect(current).toContainText("Successor fixture volume");
  await expect(current).toContainText("missing");
  await expect(current).not.toContainText(original.title);
  await expect(page.getByRole("complementary")).toContainText(
    "critical escalation",
  );
  const oldBasis = page
    .locator("details")
    .filter({
      has: page.getByText("Evidence used for decision #4", { exact: true }),
    });
  await expect(oldBasis.locator("li")).toHaveCount(0);
  await oldBasis.locator("summary").click();
  await expect(oldBasis).toContainText(original.title);
  await expect(oldBasis).toContainText("Original reader");
  await oldBasis.locator("summary").click();
  await expect(oldBasis.locator("li")).toHaveCount(0);

  const capture = await form(
    page,
    "Record a source capture",
    "New evidence capture",
  );
  const source = capture.getByRole("combobox", { name: "Source", exact: true });
  await expect(source.locator('option[value="INDEX"]')).toHaveCount(0);
  const successorId = await source
    .getByRole("option", { name: /Successor fixture volume/ })
    .getAttribute("value");
  const resolve = await form(
    page,
    "Resolve an escalation",
    "Resolve escalation",
  );
  await resolve
    .getByLabel("Resolution reason")
    .fill("The moved fixture will be reviewed here.");
  await resolve.getByLabel("Recorded by").fill("Second reviewer");
  await resolve.getByRole("button", { name: "Resolve escalation" }).click();
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await saveCapture(
    page,
    successorId,
    "2026-11-27",
    "The successor passage explicitly describes the same review procedure.",
  );
  const finish = await form(
    page,
    "Resolve an escalation",
    "Resolve escalation",
  );
  await finish
    .getByLabel("Resolution reason")
    .fill("The successor passage records the requested follow-up.");
  await finish.getByLabel("Recorded by").fill("Second reviewer");
  await finish.getByRole("button", { name: "Resolve escalation" }).click();
  await expect(finish).toBeHidden();
  const decide = await form(page, "Record a decision", "Case decision");
  await decide.getByLabel("Disposition").selectOption("accept");
  await decide
    .getByLabel("Decision rationale")
    .fill("The successor evidence now supports this fixture decision.");
  await decide.getByLabel("Recorded by").fill("Final reviewer");
  await decide.getByRole("button", { name: "Save decision" }).click();
  await expect(page.locator("[data-assessment]")).toHaveText("current");
  await page.reload();
  await expect(page.locator("[data-assessment]")).toHaveText("current");
  await page.getByLabel("View at event").selectOption("4");
  await expect(page.locator("[data-summary]")).toContainText(original.title);
  await expect(history).toHaveCount(0);
  await expect(
    page.getByText("Replace a required source", { exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("View at event").selectOption("");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download handover" }).click();
  const handover = await readFile(await (await pending).path(), "utf8");
  expect(handover).toContain(original.title);
  expect(handover).toContain("Successor fixture volume");
  expect(handover).toContain("ISSUE-MOVE");
});

test("replacement preview rejects a stale writer and recomputes impact from the latest journal", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  await restoreFixture(page);
  const second = await context.newPage();
  await second.goto("/casebook.html");
  const stale = await replaceDraft(second);
  await expect(stale.locator("[data-impact]")).toContainText(
    "1 open escalation",
  );
  const extra = await form(page, "Open an escalation", "New escalation");
  await extra
    .getByRole("combobox", { name: "Source", exact: true })
    .selectOption(original.id);
  await extra.getByLabel("Escalation owner").fill("Second follow-up editor");
  await extra
    .getByLabel("Escalation reason")
    .fill("A second fixture paragraph needs verification.");
  await extra.getByLabel("Recorded by").fill("Triage editor");
  await extra.getByRole("button", { name: "Open escalation" }).click();
  await expect(extra).toBeHidden();
  await expect(second.locator("#cb-external")).toBeVisible();
  await stale.getByRole("button", { name: "Save source replacement" }).click();
  await expect(second.getByRole("alert")).toContainText(/changed/i);
  await expect(stale.getByLabel("Successor title")).toHaveValue(
    "Successor fixture volume",
  );
  await second
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(second.getByRole("status")).toHaveText(
    "Loaded the latest saved journal.",
  );
  const latest = await replaceDraft(second);
  await expect(latest.locator("[data-impact]")).toContainText(
    "2 open escalations",
  );
  await latest.getByRole("button", { name: "Save source replacement" }).click();
  await expect(
    second.getByRole("region", { name: "Source replacement history" }),
  ).toContainText("ISSUE-MOVE");
  await second.reload();
  await expect(second.getByRole("complementary")).toContainText(
    "Second follow-up editor",
  );
  const next = await form(
    second,
    "Replace a required source",
    "Source replacement",
  );
  const moved = next.getByRole("combobox", { name: "Source to replace" });
  const intermediate = await moved
    .getByRole("option", { name: /Successor fixture volume/ })
    .getAttribute("value");
  await replaceDraft(second, intermediate, "Final fixture revision");
  await next
    .getByLabel("Successor URL (HTTPS)")
    .fill("https://final.example/handbook");
  await expect(next.locator("[data-impact]")).toContainText(
    "2 open escalations",
  );
  await next.getByRole("button", { name: "Save source replacement" }).click();
  const ledger = second.getByRole("region", {
    name: "Source replacement history",
  });
  await expect(
    ledger.getByRole("link", { name: "Final fixture revision" }),
  ).toBeVisible();
  await expect(
    ledger.getByRole("link", { name: "Successor fixture volume" }),
  ).toHaveCount(2);
  await expect(second.locator("[data-summary]")).toContainText(
    "Final fixture revision",
  );
  await expect(second.locator("[data-summary]")).not.toContainText(
    "Successor fixture volume",
  );
});
