import { readFile } from "node:fs/promises";
import { test, expect, freezeClock, recordCspViolations } from "./fixtures.js";
import { append, emptyBook, replay, serializeBook } from "../src/casebook.js";
import { exportCase } from "../src/case-package.js";

const caseId = "CASE-DISPUTE";
const at = "2026-11-26T10:00:00.000Z";
const actor = "Fixture analyst";
const open = {
  type: "open",
  caseId,
  actor,
  title: "Fixture procedure review",
  owner: "Procedure owner",
  question: "What does the dated fixture say about this review step?",
  due: "2026-12-01",
  maxAge: 30,
  minPublishers: 1,
  sources: [
    {
      id: "DOC",
      title: "Fixture procedure",
      publisher: "Test editor",
      url: "https://fixture.example/procedure",
    },
  ],
};
const passage = (excerpt, stance = "supports") => ({
  type: "capture",
  caseId,
  actor,
  sourceId: "DOC",
  observed: "2026-11-26",
  locator: "Procedure §7",
  excerpt,
  stance,
});
const decide = (reason, disposition = "accept") => ({
  type: "decide",
  caseId,
  actor: "Decision reader",
  reason,
  disposition,
});
function histories() {
  const shared = [
    open,
    passage("Both copies identify the initial fixture check."),
    decide("Original fixture finding."),
  ].reduce((b, c) => append(b, c, at), emptyBook());
  let local = append(
    shared,
    { ...open, caseId: "UNRELATED", title: "Unrelated local-only fixture" },
    at,
  );
  local = append(
    local,
    passage("Local divergent passage identifies stage A."),
    at,
  );
  local = append(local, decide("The local evidence supports stage A."), at);
  let peer = append(
    shared,
    passage("Peer divergent passage identifies stage β.", "contradicts"),
    at,
  );
  peer = append(
    peer,
    {
      type: "escalate",
      caseId,
      actor,
      issueId: "PEER-ISSUE",
      sourceId: "DOC",
      severity: "high",
      owner: "Peer reviewer",
      due: "2026-12-01",
      reason: "Peer interpretation needs another reading.",
    },
    at,
  );
  peer = append(
    peer,
    decide("Hold in the peer branch pending a re-read.", "hold"),
    at,
  );
  return {
    local,
    peerRaw:
      "\uFEFF" + JSON.stringify(exportCase(peer, caseId), null, 3) + "\n\n",
    localPack: exportCase(local, caseId),
  };
}
async function choose(page, label, raw) {
  await page.getByLabel(label, { exact: true }).setInputFiles({
    name: "review.json",
    mimeType: "application/json",
    buffer: Buffer.from(raw),
  });
}
async function setup(page) {
  const data = histories();
  await page.goto("/casebook.html");
  await choose(page, "Preview casebook backup", serializeBook(data.local));
  await page.getByRole("button", { name: "Confirm restore" }).click();
  await expect(page.getByRole("status")).toHaveText("Casebook restored.");
  await expect(page.locator("[data-assessment]")).toHaveText("current");
  await choose(page, "Preview case package", data.peerRaw);
  await expect(
    page.getByRole("heading", { name: "Case histories diverge" }),
  ).toBeVisible();
  return data;
}
async function registration(page) {
  await page
    .getByText("Register this evidence dispute", { exact: true })
    .click();
  const f = page.getByRole("form", { name: "Register evidence dispute" });
  await f
    .getByLabel("Reason for opening the dispute")
    .fill("The two independent readings disagree on the fixture stage.");
  await f.getByLabel("Registered by").fill("Dispute registrar");
  return f;
}
async function submitRegistration(page) {
  const f = await registration(page);
  await f.getByRole("button", { name: "Register dispute" }).click();
  await expect(
    page.getByRole("region", { name: "Evidence disputes" }),
  ).toContainText("Open · registered by Dispute registrar");
}
async function docket(page) {
  const s = page.getByRole("region", { name: "Evidence disputes" });
  const d = s.locator("details[data-dispute]").first();
  if ((await d.getAttribute("open")) === null)
    await d.locator("summary").first().click();
  return d;
}
async function download(page, label) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: label, exact: true }).click();
  return readFile(await (await pending).path(), "utf8");
}
async function capture(page, excerpt) {
  await page.getByText("Record a source capture", { exact: true }).click();
  const f = page.getByRole("form", { name: "New evidence capture" });
  await f.getByLabel("Page or section locator").fill("Follow-up §8");
  await f.getByLabel("Dated excerpt or observation").fill(excerpt);
  await f.getByLabel("Recorded by").fill("Follow-up reader");
  await f.getByRole("button", { name: "Save capture" }).click();
  await expect(f).toBeHidden();
}
test("both source branches survive restart and a reasoned reassessment cites the exact three events", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90000);
  const { localPack, peerRaw } = await setup(page);
  const showHistories = page.getByText("Compare complete histories", {
    exact: true,
  });
  await showHistories.focus();
  await page.keyboard.press("Enter");
  const incoming = page.getByRole("region", {
    name: "Incoming source history",
  });
  await incoming.getByLabel("Incoming history event").selectOption("6");
  await expect(incoming.locator("[data-archive-command]")).toContainText(
    "Hold in the peer branch",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await submitRegistration(page);
  await expect(page.locator("[data-assessment]")).toHaveText("reopened");
  await expect(page.locator("[data-summary]")).toContainText(/dispute/i);
  await page.reload();
  let d = await docket(page);
  expect(
    JSON.parse(await download(page, "Download archived local package")),
  ).toEqual(localPack);
  expect(await download(page, "Download original incoming package")).toBe(
    peerRaw,
  );
  await d.getByText("Inspect archived branch events", { exact: true }).click();
  const local = d.getByRole("region", { name: "Local source history" });
  await local.getByLabel("Local history event").selectOption("5");
  await expect(local.locator("[data-archive-command]")).toContainText(
    "local evidence supports stage A",
  );
  const archive = d.getByRole("region", { name: "Incoming source history" });
  await archive.getByLabel("Incoming history event").selectOption("4");
  await expect(archive.locator("[data-archive-command]")).toContainText(
    "stage β",
  );
  const form = d.getByRole("form", { name: "Adjudicate dispute" });
  await form.getByLabel("Disposition").selectOption("reassessed");
  await expect(
    form.getByLabel("Follow-up case event").locator("option"),
  ).toHaveCount(1);
  await capture(
    page,
    "Independent follow-up verifies the final procedure for this fixture.",
  );
  d = await docket(page);
  const ruling = d.getByRole("form", { name: "Adjudicate dispute" });
  await ruling.getByLabel("Local cited event").selectOption("4");
  await ruling.getByLabel("Incoming cited event").selectOption("4");
  await ruling.getByLabel("Disposition").selectOption("reassessed");
  const follow = ruling.getByLabel("Follow-up case event");
  const seq = await follow
    .getByRole("option", { name: /Follow-up reader/ })
    .getAttribute("value");
  await follow.selectOption(seq);
  await ruling
    .getByLabel("Adjudication rationale")
    .fill("Both readings were compared against a separate fresh observation.");
  await ruling.getByLabel("Reviewed by").fill("Dispute registrar");
  await ruling.getByRole("button", { name: "Record adjudication" }).click();
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await ruling.getByLabel("Reviewed by").fill("Independent adjudicator");
  await ruling.getByRole("button", { name: "Record adjudication" }).click();
  await expect(
    page.getByRole("region", { name: "Evidence disputes" }),
  ).toContainText("Adjudicated");
  await page.reload();
  d = await docket(page);
  await expect(d).toContainText("Independent adjudicator");
  await d.getByText("Inspect adjudication citations", { exact: true }).click();
  const citations = d.locator("[data-resolution-citations]");
  await expect(citations).toContainText(
    "Local divergent passage identifies stage A",
  );
  await expect(citations).toContainText(
    "Peer divergent passage identifies stage β",
  );
  await expect(citations).toContainText(
    "Independent follow-up verifies the final procedure",
  );
  expect(await download(page, "Download original incoming package")).toBe(
    peerRaw,
  );
  const selected = await download(page, "Download case package");
  const normalized = JSON.parse(selected).journal;
  const signed = replay(normalized)[0].disputes[0].resolution.followUpHash;
  expect(signed).toBe(normalized.events[Number(seq) - 1].hash);
  await expect(citations).toContainText(
    "Adjudicated case event digest · " + signed,
  );
  const receiver = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  try {
    await freezeClock(receiver);
    const violations = await recordCspViolations(receiver);
    const dest = await receiver.newPage();
    await dest.goto("/casebook.html");
    const prior = append(
      emptyBook(),
      { ...open, caseId: "RECEIVER-ONLY", title: "Separate receiving case" },
      at,
    );
    await choose(dest, "Preview casebook backup", serializeBook(prior));
    await dest.getByRole("button", { name: "Confirm restore" }).click();
    await expect(dest.getByRole("status")).toHaveText("Casebook restored.");
    await choose(dest, "Preview case package", selected);
    await dest.getByRole("button", { name: "Confirm case import" }).click();
    await expect(dest.getByRole("status")).toHaveText(
      "Case imported into this browser.",
    );
    const received = JSON.parse(
      await download(dest, "Download casebook backup"),
    );
    const receipt = received.events.find(
      (e) => e.command.actor === "Follow-up reader",
    );
    expect(receipt.hash).not.toBe(signed);
    const forwarded = await docket(dest);
    await forwarded
      .getByText("Inspect adjudication citations", { exact: true })
      .click();
    const shown = forwarded.locator("[data-resolution-citations]");
    await expect(shown).toContainText(
      "Adjudicated case event digest · " + signed,
    );
    await expect(shown).not.toContainText(receipt.hash);
    expect(violations).toEqual([]);
  } finally {
    await receiver.close();
  }
  await choose(page, "Preview case package", peerRaw);
  await expect(
    page.getByRole("region", { name: "Case package preview" }),
  ).toContainText("already registered");
  await expect(
    page.getByText("Register this evidence dispute", { exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("View at event").selectOption("6");
  await expect(page.locator("[data-assessment]")).toHaveText("current");
  await expect(
    page.getByRole("region", { name: "Evidence disputes" }),
  ).toHaveCount(0);
});

test("a concurrent case change invalidates a pending dispute registration; retaining local evidence needs two citations", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const { peerRaw } = await setup(page);
  const draft = await registration(page);
  const tab = await context.newPage();
  await tab.goto("/casebook.html");
  await capture(
    tab,
    "Another tab added this local evidence before registration.",
  );
  await expect(page.locator("#cb-external")).toBeVisible();
  await draft.getByRole("button", { name: "Register dispute" }).click();
  await expect(page.getByRole("alert")).toContainText(/changed/i);
  await expect(draft.getByLabel("Registered by")).toHaveValue(
    "Dispute registrar",
  );
  await page
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Loaded the latest saved journal.",
  );
  await choose(page, "Preview case package", peerRaw);
  await submitRegistration(page);
  const d = await docket(page);
  const f = d.getByRole("form", { name: "Adjudicate dispute" });
  await f.getByLabel("Local cited event").selectOption("6");
  await f.getByLabel("Incoming cited event").selectOption("4");
  await f.getByLabel("Disposition").selectOption("retain-local");
  await expect(f.locator('[name="followUp"]')).toBeDisabled();
  await f.getByLabel("Reviewed by").fill("Independent reader");
  await f
    .getByLabel("Adjudication rationale")
    .fill("The latest local capture settles the contested fixture step.");
  await f.getByRole("button", { name: "Record adjudication" }).click();
  await expect(
    page.getByRole("region", { name: "Evidence disputes" }),
  ).toContainText("Adjudicated");
  await expect(await docket(page)).toContainText("Retained local evidence");
});

test("portable case handoff restores a dispute and both archived sources without the sender's other case", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(60000);
  const { peerRaw, localPack } = await setup(page);
  await submitRegistration(page);
  const selected = await download(page, "Download case package");
  expect(selected).not.toContain("Unrelated local-only fixture");
  const receiver = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  try {
    await freezeClock(receiver);
    const violations = await recordCspViolations(receiver);
    const dest = await receiver.newPage();
    await dest.goto("/casebook.html");
    await choose(dest, "Preview case package", selected);
    await dest.getByRole("button", { name: "Confirm case import" }).click();
    await expect(dest.getByRole("status")).toHaveText(
      "Case imported into this browser.",
    );
    await dest.reload();
    await docket(dest);
    expect(await download(dest, "Download original incoming package")).toBe(
      peerRaw,
    );
    expect(
      JSON.parse(await download(dest, "Download archived local package")),
    ).toEqual(localPack);
    await expect(dest.getByRole("complementary")).not.toContainText(
      "Unrelated local-only fixture",
    );
    expect(violations).toEqual([]);
  } finally {
    await receiver.close();
  }
});
