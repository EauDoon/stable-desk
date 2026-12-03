import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures.js";
const read = async (name) =>
  JSON.parse(
    await readFile(new URL(`./compat/${name}`, import.meta.url), "utf8"),
  );
const prior = await read("5.9-duty-handoff.json");
const original = JSON.stringify({
  ...prior,
  events: [...prior.events, ...(await read("5.10-duty-transfer-suffix.json"))],
});
const day = new Date("2026-12-26T12:00:00.000Z");
const record = (p) =>
  p.getByRole("region", { name: "Recipient response record" });
const form = (p) => p.getByRole("form", { name: "Recipient response" });
const toggle = (p) => p.getByText("Incoming shift responses", { exact: true });
async function upload(p, label, raw) {
  await p
    .getByLabel(label, { exact: true })
    .setInputFiles({
      name: "synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(raw),
    });
}
async function download(p, name) {
  const event = p.waitForEvent("download");
  await p.getByRole("button", { name, exact: true }).click();
  return readFile(await (await event).path(), "utf8");
}
async function restore(p) {
  await p.clock.setFixedTime(day);
  await p.goto("/casebook.html");
  await upload(p, "Preview casebook backup", original);
  await p.getByRole("button", { name: "Confirm restore" }).click();
  await expect(p.getByRole("status")).toHaveText("Casebook restored.");
}
async function prepare(p, label, outcome, note, actor) {
  if (!(await form(p).isVisible())) await toggle(p).click();
  await form(p).getByLabel("Transferred duty").selectOption({ label });
  await form(p).getByLabel("Your response").selectOption(outcome);
  await form(p).getByLabel("Next action or coverage constraint").fill(note);
  await form(p).getByLabel("Responding assignee").fill(actor);
  return form(p).getByRole("button", { name: "Record recipient response" });
}
const pendingRetry =
  "Awaiting response · Cover desk · FIELD · RETRY-1 · MANUAL";
const pendingSibling =
  "Awaiting response · Cover desk · PRIVATE · SIBLING-1 · SIBLING";
test("restore a prior shift, record opposite responses, inspect the sign-off cutoff and continue a scoped late receipt", async ({
  page,
  browser,
}, info) => {
  await restore(page);
  const signed = await download(page, "Download decision packet #15");
  const originalField = await download(page, "Download case package");
  const save = await prepare(
    page,
    pendingSibling,
    "needs-cover",
    "Synthetic sibling coverage constraint.",
    "Cover desk",
  );
  await save.click();
  await expect(page.getByRole("status")).toHaveText(
    "Recorded recipient response for SIBLING-1.",
  );
  expect(await download(page, "Download case package")).toBe(originalField);
  await (
    await prepare(
      page,
      pendingRetry,
      "acknowledged",
      "Will retry the synthetic manual.",
      "Wrong desk",
    )
  ).click();
  await expect(page.getByRole("alert")).toContainText("assigned recipient");
  await form(page).getByLabel("Responding assignee").fill("Cover desk");
  await form(page)
    .getByRole("button", { name: "Record recipient response" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Recorded recipient response for RETRY-1.",
  );
  await expect(
    page.getByText("0 awaiting response · 1 requesting cover · 1 acknowledged", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(record(page)).toContainText("Will retry the synthetic manual.");
  await expect(
    page
      .getByRole("complementary")
      .locator("li")
      .filter({ hasText: "high escalation SIBLING-1" }),
  ).toContainText("Needs cover");
  expect(await download(page, "Download decision packet #15")).toBe(signed);
  await page.getByLabel("View at event").selectOption("23");
  await expect(toggle(page)).toBeHidden();
  await expect(record(page)).toContainText("Awaiting response");
  await expect(record(page)).not.toContainText("Will retry");
  await page.getByLabel("View at event").selectOption("");
  const pkg = await download(page, "Download case package");
  expect(pkg).not.toContain("SIBLING-1");
  expect(pkg).not.toContain("Synthetic sibling coverage constraint.");
  const recipient = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  try {
    const p = await recipient.newPage();
    await p.clock.setFixedTime(new Date("2027-01-12T10:00:00.000Z"));
    await p.goto("/casebook.html");
    await upload(p, "Preview case package", pkg);
    await p.getByRole("button", { name: "Confirm case import" }).click();
    await expect(record(p)).toContainText("Will retry the synthetic manual.");
    expect(await download(p, "Download case package")).toBe(pkg);
    await (
      await prepare(
        p,
        pendingRetry.replace("Awaiting response", "Acknowledged"),
        "needs-cover",
        "Later shift now needs cover.",
        "Cover desk",
      )
    ).click();
    await expect(p.getByRole("status")).toHaveText(
      "Recorded recipient response for RETRY-1.",
    );
    await p.reload();
    await expect(record(p)).toContainText("Later shift now needs cover.");
    expect(await download(p, "Download decision packet #14")).toBe(signed);
  } finally {
    await recipient.close();
  }
});
test("another tab's newer response disables the prepared submission and recovery preserves the latest record", async ({
  page,
  context,
}) => {
  await restore(page);
  const save = await prepare(
    page,
    pendingRetry,
    "needs-cover",
    "Obsolete note.",
    "Cover desk",
  );
  const other = await context.newPage();
  await other.clock.setFixedTime(day);
  await other.goto("/casebook.html");
  await (
    await prepare(
      other,
      pendingRetry,
      "acknowledged",
      "Current accepted duty.",
      "Cover desk",
    )
  ).click();
  await expect(other.getByRole("status")).toHaveText(
    "Recorded recipient response for RETRY-1.",
  );
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(save).toBeDisabled();
  await page
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(record(page)).toContainText("Current accepted duty.");
  const raw = await download(page, "Download casebook backup");
  expect(JSON.parse(raw).events).toHaveLength(25);
  expect(raw).not.toContain("Obsolete note.");
});
