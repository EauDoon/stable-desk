import { readFile } from "node:fs/promises";
import { showDay } from "../src/dates.js";
import { test, expect, freezeClock, recordCspViolations } from "./fixtures.js";

const folder = new URL("./compat/casebook-5.0.0.json", import.meta.url);
const reviewer = "Training reviewer";
const reason = "Both dated passages describe the two-person check.";
const panel = (page) =>
  page.getByRole("region", { name: "Fictional issuer review" });
const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });

async function home(page) {
  await page.goto("/");
  await page.getByRole("link", { name: "Review a fictional issuer" }).click();
}
async function download(page, name) {
  const result = page.waitForEvent("download");
  await button(page, name).click();
  return readFile(await (await result).path());
}
async function sign(page, value, why) {
  const form = page.getByRole("form", { name: "Issuer decision" });
  await form.getByLabel("Disposition").selectOption(value);
  await form.getByLabel("Decision rationale").fill(why);
  await form.getByLabel("Recorded by").fill(reviewer);
  await button(form, "Save issuer decision").click();
}
const upload = (name, buffer) => ({
  name,
  mimeType: "application/json",
  buffer,
});
async function restore(page, bytes) {
  await page
    .getByLabel("Preview casebook backup")
    .setInputFiles(upload("backup.json", bytes));
  await button(page, "Confirm restore").click();
  await expect(page.getByRole("status")).toHaveText("Casebook restored.");
}

test("read the issuer quickstart from home, export and independently inspect the dated decision", async ({
  page,
  browser,
}, info) => {
  const started = performance.now();
  await home(page);
  await button(page, "Open current-evidence example").click();
  await expect(panel(page)).toContainText("Cedar Quay USD");
  await expect(panel(page)).toContainText("26 Nov 2026 UTC");
  await expect(panel(page)).toContainText("25 Nov 2026 UTC");
  await expect(panel(page).getByRole("heading").first()).toBeFocused();
  await expect(panel(page).getByRole("heading").first()).toBeInViewport();
  await button(panel(page), "Record selected evidence").click();
  await expect(panel(page).getByRole("heading").first()).toBeInViewport();
  await expect(panel(page).locator("[data-issuer-conditions]")).toHaveText(
    /Issuer operating statement · supportsIndependent review memo · supports/,
  );
  await sign(page, "accept", reason);
  const packet = await download(page, "Download issuer decision");
  const exported = performance.now();
  const recipient = await browser.newContext();
  try {
    const violations = await recordCspViolations(recipient);
    await freezeClock(recipient);
    const reader = await recipient.newPage();
    await home(reader);
    await reader
      .getByLabel("Inspect decision packet")
      .setInputFiles(upload("decision.json", packet));
    const report = reader.getByRole("region", { name: "Decision at sign-off" });
    await expect(report).toContainText("Disposition · accept");
    await expect(report).toContainText(reason);
    await expect(report).toContainText(reviewer);
    for (const [name, date, passage] of [
      [
        "Issuer operating statement",
        "2026-11-26",
        "two-person check before updating",
      ],
      ["Independent review memo", "2026-11-25", "observed both sign-offs"],
    ]) {
      const row = report.getByRole("listitem").filter({ hasText: name });
      await expect(row).toContainText("Observed " + showDay(date));
      await expect(row).toContainText(passage);
    }
    await expect(
      reader.getByRole("region", { name: "Recipient comparison" }),
    ).toContainText("no saved copy");
    expect(violations).toEqual([]);
    const inspected = performance.now();
    console.log(
      "Issuer quickstart (automated, " +
        info.project.name +
        "): home to download " +
        Math.round(exported - started) +
        " ms; through independent inspection " +
        Math.round(inspected - started) +
        " ms.",
    );
    expect(inspected - started).toBeLessThan(300000);
  } finally {
    await recipient.close();
  }
});

test("old backup, partial evidence, stale refusal, duplicate submission and fresh restore preserve decisions", async ({
  page,
  browser,
}) => {
  await home(page);
  // This published backup was written after the market desk test clock.
  await page.clock.setFixedTime(new Date("2026-12-03T12:00:00.000Z"));
  const old = await readFile(folder);
  await restore(page, old);
  expect(JSON.parse(await download(page, "Download casebook backup"))).toEqual(
    JSON.parse(old),
  );
  await button(page, "Open stale-evidence example").click();
  await panel(page).getByLabel("Independent review memo").uncheck();
  await button(panel(page), "Record selected evidence").click();
  await expect(panel(page)).toContainText(
    "Independent review memo · missing observation",
  );
  await sign(page, "hold", "Awaiting the second required document.");
  const prior = await download(page, "Download issuer decision");
  const before = await download(page, "Download casebook backup");
  await sign(page, "accept", reason);
  await expect(
    page.getByRole("form", { name: "Issuer decision" }),
  ).toContainText("Independent review memo has no recorded observation.");
  await expect(page.getByRole("alert")).toContainText("choose Hold for review");
  expect(await download(page, "Download casebook backup")).toEqual(before);
  await button(panel(page), "Record selected evidence").click();
  await expect(panel(page)).toContainText(
    "Independent review memo · stale · 31 days old, limit 30 days",
  );
  const complete = await download(page, "Download casebook backup");
  await sign(page, "accept", reason);
  await expect(
    page.getByRole("form", { name: "Issuer decision" }),
  ).toContainText(
    "Independent review memo was observed on 02 Nov 2026 UTC. It is 31 days old, beyond the 30-day limit.",
  );
  await expect(page.getByRole("alert")).toContainText("choose Hold for review");
  expect(await download(page, "Download casebook backup")).toEqual(complete);
  expect(await download(page, "Download issuer decision")).toEqual(prior);
  const why = "The required review memo is outside its 30-day window.";
  await sign(page, "hold", why);
  const packet = await download(page, "Download issuer decision");
  const backup = await download(page, "Download casebook backup");
  await sign(page, "hold", why);
  expect(await download(page, "Download casebook backup")).toEqual(backup);
  const oldEvents = JSON.parse(old).events;
  expect(JSON.parse(backup).events.slice(0, oldEvents.length)).toEqual(
    oldEvents,
  );
  const recipient = await browser.newContext();
  try {
    const violations = await recordCspViolations(recipient);
    await freezeClock(recipient);
    const reader = await recipient.newPage();
    await home(reader);
    await reader.clock.setFixedTime(new Date("2026-12-04T12:00:00.000Z"));
    await restore(reader, backup);
    await button(reader, "Open stale-evidence example").click();
    await sign(reader, "hold", why);
    expect(await download(reader, "Download issuer decision")).toEqual(packet);
    expect(await download(reader, "Download casebook backup")).toEqual(backup);
    expect(violations).toEqual([]);
  } finally {
    await recipient.close();
  }
});

test("simultaneous issuer submissions in two tabs produce one signed decision", async ({
  page,
  context,
}) => {
  await home(page);
  await button(page, "Open current-evidence example").click();
  await button(panel(page), "Record selected evidence").click();
  const peer = await context.newPage();
  await home(peer);
  const forms = [page, peer].map((tab) =>
    tab.getByRole("form", { name: "Issuer decision" }),
  );
  for (const form of forms) {
    await form.getByLabel("Disposition").selectOption("accept");
    await form.getByLabel("Decision rationale").fill(reason);
    await form.getByLabel("Recorded by").fill(reviewer);
  }
  await Promise.all(
    forms.map((form) => button(form, "Save issuer decision").click()),
  );
  await page.reload();
  const backup = JSON.parse(await download(page, "Download casebook backup"));
  expect(backup.events.map((event) => event.command.type)).toEqual([
    "open",
    "capture",
    "capture",
    "decide",
  ]);
  await sign(page, "accept", reason);
  expect(JSON.parse(await download(page, "Download casebook backup"))).toEqual(
    backup,
  );
});
