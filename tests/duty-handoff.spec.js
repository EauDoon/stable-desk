import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures.js";
const fixture = await readFile(
  new URL("./compat/5.9-duty-handoff.json", import.meta.url),
  "utf8",
);
const day = new Date("2026-12-25T18:00:00.000Z"),
  panel = (p) => p.getByRole("region", { name: "Duty handoff", exact: true });
async function upload(p, label, raw) {
  await p
    .getByLabel(label, { exact: true })
    .setInputFiles({
      name: "synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(raw),
    });
}
async function restore(p) {
  await p.clock.setFixedTime(day);
  await p.goto("/casebook.html");
  await upload(p, "Preview casebook backup", fixture);
  await p.getByRole("button", { name: "Confirm restore" }).click();
  await expect(p.getByRole("status")).toHaveText("Casebook restored.");
}
async function download(p, name) {
  const ev = p.waitForEvent("download");
  await p.getByRole("button", { name, exact: true }).click();
  return readFile(await (await ev).path(), "utf8");
}
async function pick(p, owner, ids, next) {
  const region = panel(p);
  if (!(await region.getByLabel("Current duty owner").isVisible()))
    await region.getByText("Hand off open duties", { exact: true }).click();
  await region.getByLabel("Current duty owner").selectOption({ label: owner });
  for (const id of ids)
    await region.getByRole("checkbox", { name: new RegExp(id) }).check();
  await region.getByLabel("New duty owner").fill(next);
  await region
    .getByLabel("Reason for handoff")
    .fill("Synthetic shift rotation for the selected open work.");
  await region.getByLabel("Recorded by").fill("Duty coordinator");
  return region.getByRole("button", { name: "Transfer selected duties" });
}
test("two selected duties change hands across cases, while queue, prior packet, historical view and clean scoped receipt retain provenance", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(100000);
  await restore(page);
  const signed = await download(page, "Download decision packet #15");
  const transfer = await pick(
    page,
    "Night desk",
    ["RETRY-1", "SIBLING-1"],
    "Cover desk",
  );
  await expect(panel(page).getByText("2 selected for transfer.")).toBeVisible();
  await transfer.click();
  await expect(page.getByRole("status")).toHaveText(
    "Transferred 2 open duties to Cover desk.",
  );
  const history = page.getByRole("region", { name: "Duty handoff history" });
  await expect(history).toContainText("Night desk → Cover desk");
  await expect(history).toContainText("RETRY-1");
  await expect(history).not.toContainText("SIBLING-1");
  const rows = page.getByRole("complementary").locator("li");
  await expect(rows.filter({ hasText: "Retry source access" })).toContainText(
    "Cover desk",
  );
  await expect(rows.filter({ hasText: "high escalation ISSUE-1" })).toContainText("Night desk");
  await expect(rows.filter({ hasText: "high escalation OTHER-1" })).toContainText("Other team");
  expect(await download(page, "Download decision packet #15")).toBe(signed);
  await page.getByLabel("View at event").selectOption("22");
  await expect(
    panel(page).getByText("Hand off open duties", { exact: true }),
  ).toBeHidden();
  await expect(history).toHaveCount(0);
  await page.getByLabel("View at event").selectOption("");
  const pkg = await download(page, "Download case package");
  expect(pkg).not.toContain("SIBLING-1");
  expect(pkg).not.toContain('"PRIVATE"');
  const c = await browser.newContext({
    ...info.project.use,
    baseURL: new URL(page.url()).origin,
  });
  try {
    const recipient = await c.newPage();
    await recipient.clock.setFixedTime(new Date("2027-01-08T12:00:00Z"));
    await recipient.goto("/casebook.html");
    await upload(recipient, "Preview case package", pkg);
    await recipient
      .getByRole("button", { name: "Confirm case import" })
      .click();
    await expect(
      recipient.getByRole("region", { name: "Duty handoff history" }),
    ).toContainText("Cover desk");
    const save = await pick(
      recipient,
      "Cover desk",
      ["RETRY-1"],
      "Receiving desk",
    );
    await save.click();
    await expect(recipient.getByRole("status")).toHaveText(
      "Transferred 1 open duty to Receiving desk.",
    );
    await recipient.reload();
    await expect(
      recipient.getByRole("region", { name: "Duty handoff history" }),
    ).toContainText("Cover desk → Receiving desk");
    expect(await download(recipient, "Download decision packet #14")).toBe(
      signed,
    );
    expect(await download(page, "Download case package")).toBe(pkg);
  } finally {
    await c.close();
  }
});
test("competing tab cannot partially apply the obsolete two-duty handoff and a fresh selection preserves earlier ownership", async ({
  page,
  context,
}) => {
  test.setTimeout(80000);
  await restore(page);
  const stale = await pick(
    page,
    "Night desk",
    ["ISSUE-1", "RETRY-1"],
    "Wrong destination",
  );
  const other = await context.newPage();
  await other.clock.setFixedTime(day);
  await other.goto("/casebook.html");
  const newest = await pick(other, "Night desk", ["ISSUE-1"], "Alternate desk");
  await newest.click();
  await expect(other.getByRole("status")).toHaveText(
    "Transferred 1 open duty to Alternate desk.",
  );
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(stale).toBeDisabled();
  await expect(panel(page)).toContainText("The saved casebook changed.");
  const raw = JSON.parse(await download(other, "Download casebook backup"));
  expect(raw.events).toHaveLength(23);
  expect(raw.events.at(-1).command.owner).toBe("Alternate desk");
  expect(JSON.stringify(raw)).not.toContain("Wrong destination");
  await page
    .getByRole("button", { name: "Load latest saved casebook" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Loaded the latest saved journal.",
  );
  const final = await pick(page, "Night desk", ["RETRY-1"], "Incoming desk");
  await expect(
    panel(page).getByRole("checkbox", { name: /ISSUE-1/ }),
  ).toHaveCount(0);
  await final.click();
  await expect(page.getByRole("status")).toHaveText(
    "Transferred 1 open duty to Incoming desk.",
  );
});
