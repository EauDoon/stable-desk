import { readFile } from "node:fs/promises";
import { test, expect, recordCspViolations } from "./fixtures.js";
import { append } from "../src/casebook.js";
import { exportCase } from "../src/case-package.js";

const raw = await readFile(
  new URL("./compat/5.8-retirement-casebook.json", import.meta.url),
  "utf8",
);
const oldRuling = await readFile(
  new URL("./compat/5.3-ruled-case.json", import.meta.url),
  "utf8",
);
const day = "2026-12-25T12:00:00Z",
  nextDay = "2026-12-29T12:00:00Z";
const record = (p) => p.getByRole("region", { name: "Case record" });
const life = (p) => record(p).getByRole("region", { name: "Case lifecycle" });
const current = (p) => life(p).locator("[data-current-retirement]");
const notice = (p) =>
  p.getByRole("region", { name: "Source correction notices" });
const renew = (p) => p.getByRole("region", { name: "Evidence renewals" });
const selected = (p, id) =>
  p
    .locator('aside button[data-case="' + id + '"]')
    .last()
    .click();
async function upload(p, label, text) {
  await p.getByLabel(label, { exact: true }).setInputFiles({
    name: "fixture.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}
async function restore(p, fixture = raw) {
  await p.clock.setFixedTime(new Date(day));
  await p.goto("/casebook.html");
  await upload(p, "Preview casebook backup", fixture);
  await p.getByRole("button", { name: "Confirm restore" }).click();
  await expect(p.getByRole("status")).toHaveText("Casebook restored.");
}
async function download(p, name) {
  const done = p.waitForEvent("download");
  await p.getByRole("button", { name, exact: true }).click();
  return readFile(await (await done).path(), "utf8");
}
async function open(p, summary, name) {
  const f = record(p).getByRole("form", { name, exact: true });
  if (!(await f.isVisible()))
    await record(p).getByText(summary, { exact: true }).click();
  return f;
}
async function archive(
  p,
  kind = "concluded",
  why = "The fixture review has reached a documented conclusion.",
) {
  const f = await open(p, "Archive this case", "Archive case");
  await f.getByLabel("Archive outcome").selectOption(kind);
  await f.getByLabel("Archive reason").fill(why);
  await f.getByLabel("Recorded by").fill("Archiving reviewer");
  await f.getByRole("button", { name: "Archive case" }).click();
  await expect(current(p)).toContainText(why);
  return current(p).getAttribute("data-retirement-id");
}
async function draftReactivation(p, owner = "Next review owner") {
  const f = await open(p, "Reactivate this case", "Reactivate case");
  await f.getByLabel("New case owner").fill(owner);
  await f.getByLabel("New review due (UTC)").fill("2027-01-31");
  await f.getByLabel("Reactivation reason").fill("A new edition needs review.");
  await f.getByLabel("Recorded by").fill("Reopening reviewer");
  return f;
}
async function reactivate(p, owner) {
  const f = await draftReactivation(p, owner);
  await f.getByRole("button", { name: "Reactivate case" }).click();
  await expect(current(p)).toHaveCount(0);
}
async function sign(p) {
  const f = await open(p, "Record a decision", "Case decision");
  await f.getByLabel("Disposition").selectOption("accept");
  await f
    .getByLabel("Decision rationale")
    .fill("Fresh review of both fixture sources supports acceptance.");
  await f.getByLabel("Recorded by").fill("Fresh reviewer");
  await f.getByRole("button", { name: "Save decision" }).click();
  return f;
}
async function lookup(p) {
  await notice(p)
    .getByLabel("Document URL")
    .fill("https://manual.example/book");
  await notice(p).getByLabel("Notice reference").fill("New-correction");
  await notice(p)
    .getByRole("button", { name: "Preview notice impact" })
    .click();
}
async function moveClock(p, at) {
  await p.clock.setFixedTime(new Date(at));
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
}

test("conclusion freezes work, preserves the signed cutoff, and reactivation requires a fresh sign-off", async ({
  page,
}) => {
  test.setTimeout(75000);
  await restore(page);
  const packet = await download(page, "Download decision packet #15");
  await expect(
    renew(page).locator('[data-renewal-source="MANUAL"]'),
  ).toHaveCount(1);
  const id = await archive(page);
  await expect(current(page)).toContainText("Concluded · archive event #16");
  await expect(current(page)).toContainText("Archiving reviewer");
  await expect(record(page).locator("[data-assessment]")).toHaveText(
    "archived",
  );
  await expect(renew(page).locator('[data-renewal-case="FIELD"]')).toHaveCount(
    0,
  );
  await expect(
    record(page).locator('form[data-type]:not([data-type="reactivate"])'),
  ).toHaveCount(0);
  await expect(
    page.getByRole("complementary").locator('button[data-case="FIELD"]'),
  ).toHaveCount(1);
  await expect(
    record(page).getByRole("button", { name: "Download handover" }),
  ).toBeVisible();
  await lookup(page);
  const row = notice(page).locator('[data-notice-case="FIELD"]');
  await expect(row).toContainText("Archived case · historical reference only");
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  await page.getByLabel("View at event").selectOption("15");
  await expect(life(page)).not.toContainText(id);
  await expect(record(page).locator("[data-assessment]")).toHaveText("current");
  await expect(life(page).locator("form")).toHaveCount(0);
  expect(await download(page, "Download decision packet #15")).toBe(packet);
  await page.getByLabel("View at event").selectOption("16");
  await expect(current(page)).toContainText(id);
  await expect(life(page).locator("form")).toHaveCount(0);
  await page.getByLabel("View at event").selectOption("");
  await moveClock(page, nextDay);
  await expect(renew(page).locator('[data-renewal-case="FIELD"]')).toHaveCount(
    0,
  );
  await reactivate(page);
  await expect(record(page)).toContainText(
    "Owner Next review owner · due 31 Jan 2027",
  );
  await expect(record(page).locator("[data-assessment]")).toHaveText(
    "reopened",
  );
  await expect(await sign(page)).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("stale");
  const manual = renew(page).locator('[data-renewal-source="MANUAL"]');
  await manual.getByRole("button", { name: "Review renewal" }).click();
  const reread = renew(page).getByRole("form", {
    name: "Pinned evidence renewal",
  });
  await reread.getByLabel("Page or section locator").fill("New edition §2");
  await reread
    .getByLabel("Dated excerpt or observation")
    .fill("The reopened fixture still supports the signed procedure.");
  await reread.getByLabel("Relation to the question").selectOption("supports");
  await reread.getByLabel("Recorded by").fill("New evidence reader");
  await reread.getByRole("button", { name: "Save evidence renewal" }).click();
  await expect(reread).toHaveCount(0);
  await expect(await sign(page)).toBeHidden();
  await expect(record(page).locator("[data-assessment]")).toHaveText("current");
  await lookup(page);
  await expect(row.getByRole("checkbox")).not.toBeChecked();
  await page.reload();
  await expect(life(page)).toContainText("Reactivated by Reopening reviewer");
  expect(await download(page, "Download decision packet #15")).toBe(packet);
  const book = JSON.parse(await download(page, "Download casebook backup"));
  expect(book.events.slice(15).map((e) => e.command.type)).toEqual([
    "archive",
    "reactivate",
    "capture",
    "decide",
  ]);
  expect(book.events[16].command.retirementId).toBe(id);
});

test("a stale reactivation cannot reopen the replacement retirement and unsigned cases can be withdrawn", async ({
  page,
  context,
}) => {
  await restore(page);
  const first = await archive(page);
  const stale = await draftReactivation(page, "Obsolete draft owner");
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date(day));
  await other.goto("/casebook.html");
  await reactivate(other);
  const second = await archive(
    other,
    "withdrawn",
    "Stop this newly reopened fixture.",
  );
  expect(second).not.toBe(first);
  await stale.getByRole("button", { name: "Reactivate case" }).click();
  await expect(page.getByRole("alert")).toContainText("saved casebook changed");
  await expect(stale.locator('[name="retirementId"]')).toHaveValue(first);
  await page
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(current(page)).toContainText(second);
  const fresh = await open(page, "Reactivate this case", "Reactivate case");
  await expect(fresh.locator('[name="retirementId"]')).toHaveValue(second);
  await expect(fresh.getByLabel("New case owner")).toHaveValue("");
  const b = JSON.parse(await download(page, "Download casebook backup"));
  expect(b.events).toHaveLength(18);
  expect(JSON.stringify(b)).not.toContain("Obsolete draft owner");
  await expect(life(page).locator("[data-retirement-id]")).toHaveCount(2);
  await selected(page, "PRIVATE");
  const form = await open(page, "Archive this case", "Archive case");
  await expect(form.locator('option[value="concluded"]')).toBeDisabled();
  const withdrawn = await archive(
    page,
    "withdrawn",
    "Unsigned fixture withdrawn.",
  );
  expect(withdrawn).not.toBe(first);
});

test("a stale conclusion and outstanding duties block archival while settled disputes retain inspectable evidence", async ({
  page,
  browser,
}, info) => {
  await restore(page);
  const archiveDraft = await open(page, "Archive this case", "Archive case");
  await archiveDraft.getByLabel("Archive outcome").selectOption("concluded");
  await archiveDraft
    .getByLabel("Archive reason")
    .fill("Preserve the draft at the UTC boundary.");
  await moveClock(page, nextDay);
  await expect(
    archiveDraft.locator('option[value="concluded"]'),
  ).toBeDisabled();
  await expect(archiveDraft.getByLabel("Archive outcome")).toHaveValue("");
  await expect(archiveDraft.getByLabel("Archive reason")).toHaveValue(
    "Preserve the draft at the UTC boundary.",
  );
  const bad = await open(
    page,
    "Record a failed access check",
    "Failed source access",
  );
  await bad
    .getByLabel("Access notes")
    .fill("Source missing at its former location.");
  await bad.getByLabel("Recorded by").fill("Access reader");
  await bad.getByRole("button", { name: "Save failed attempt" }).click();
  const issue = await open(page, "Open an escalation", "New escalation");
  await issue.getByLabel("Escalation owner").fill("Issue owner");
  await issue
    .getByLabel("Escalation reason")
    .fill("Check the published source notice.");
  await issue.getByLabel("Recorded by").fill("Issue reviewer");
  await issue.getByRole("button", { name: "Open escalation" }).click();
  const locked = await open(page, "Archive this case", "Archive case");
  await expect(locked).toContainText("Open escalation");
  await expect(locked).toContainText("Open access retry");
  await expect(
    locked.getByRole("button", { name: "Archive case" }),
  ).toBeDisabled();
  const c = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  const violations = await recordCspViolations(c);
  try {
    const other = await c.newPage(),
      journal = JSON.parse(oldRuling).journal;
    const docket = journal.events.find((e) => e.command.type === "dispute").seq;
    await restore(
      other,
      JSON.stringify({ ...journal, events: journal.events.slice(0, docket) }),
    );
    const blocked = await open(other, "Archive this case", "Archive case");
    await expect(blocked).toContainText("Open disputed branch");
    await expect(
      blocked.getByRole("button", { name: "Archive case" }),
    ).toBeDisabled();
    await restore(other, JSON.stringify(journal));
    await archive(
      other,
      "withdrawn",
      "The ruled fixture has finished its inquiry.",
    );
    const dispute = other.locator("details[data-dispute]").first();
    await dispute.locator(":scope > summary").click();
    await expect(
      dispute.getByRole("button", { name: "Download archived local package" }),
    ).toBeVisible();
    await expect(
      dispute.getByText("Reconsider this ruling", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await c.close();
  }
  expect(violations).toEqual([]);
});

test("a clean recipient sees archival status, imports the original ID and signs independently; a package fork stays inspection-only in the archived source case", async ({
  page,
  browser,
}, info) => {
  await restore(page);
  const original = await download(page, "Download decision packet #15");
  const id = await archive(page);
  const pack = await download(page, "Download case package");
  expect(pack).not.toContain("Unrelated fixture case");
  const local = JSON.parse(raw);
  const peer = append(
    local,
    {
      type: "decide",
      caseId: "FIELD",
      actor: "Peer reviewer",
      disposition: "hold",
      reason: "Await a peer-side update.",
    },
    "2026-12-25T12:00:00.000Z",
  );
  await selected(page, "PRIVATE");
  await upload(
    page,
    "Preview case package",
    JSON.stringify(exportCase(peer, "FIELD")),
  );
  const preview = page.getByRole("region", { name: "Case package preview" });
  await expect(preview).toContainText("Case histories diverge");
  await expect(preview).toContainText(
    "Reactivate the archived case before registering a dispute.",
  );
  await expect(preview.locator("[data-dispute-register]")).toHaveCount(0);
  const ctx = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  const violations = await recordCspViolations(ctx);
  try {
    const recv = await ctx.newPage();
    await recv.clock.setFixedTime(new Date(day));
    await recv.goto("/casebook.html");
    await upload(recv, "Preview case package", pack);
    await expect(
      recv.getByRole("region", { name: "Case package preview" }),
    ).toContainText("Case lifecycle · archived");
    await recv.getByRole("button", { name: "Confirm case import" }).click();
    await expect(current(recv)).toContainText(id);
    expect(await download(recv, "Download decision packet #14")).toBe(original);
    await reactivate(recv, "Receiving owner");
    await expect(record(recv).locator("[data-assessment]")).toHaveText(
      "reopened",
    );
    await expect(await sign(recv)).toBeHidden();
    await recv.reload();
    await expect(record(recv).locator("[data-assessment]")).toHaveText(
      "current",
    );
    await selected(page, "FIELD");
    await expect(current(page)).toContainText(id);
  } finally {
    await ctx.close();
  }
  expect(violations).toEqual([]);
});
