import { test, expect } from "@playwright/test";
import { recordCspViolations, freezeClock } from "./fixtures.js";
import { crossSiteRefusal } from "../server/api.mjs";
import { readFile } from "node:fs/promises";
import { initialReview, applyReview, REVIEW_MAX_EVENTS } from "../src/review-model.js";
import { prepareDataset } from "../src/workspace.js";
const pkg = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
// v4 review surface. Local storage only: no account, no sign-in, no hosted
// state. The source check is served by the same /api/check the deployment uses.
const capture = (n) => ({
  outcome: "ok",
  status: 200,
  text: `Official stablecoin documentation. Merchants must examine business eligibility, country restrictions and supported tokens before using the payment product. Revision ${n}.`,
});
let page;
let context;
let violations;
test.beforeEach(async ({ browser }, info) => {
  // A fresh context per test: localStorage is per-origin, so sharing one
  // context across parallel workers would leak review state between tests.
  context = await browser.newContext(info.project.use);
  violations = await recordCspViolations(context);
  await freezeClock(context);
  page = await context.newPage();
  // A deterministic capture keeps the test offline and repeatable.
  let n = 0;
  await page.route("**/api/check", (route) => {
    n += 1;
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ capture: capture(n) }),
    });
  });
});
test.afterEach(async () => {
  await context.close();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});

test("review opens with no account, no sign-in and no hosted state", async () => {
  await page.goto("/review.html");
  await expect(
    page.getByRole("heading", { name: "Choose a safe starting point" }),
  ).toBeVisible();
  await expect(page.locator("#login-form")).toHaveCount(0);
  await expect(page.locator('[data-action="logout"]')).toHaveCount(0);
  await expect(
    page.getByText("Nothing is uploaded", { exact: false }),
  ).toBeVisible();
  await expect(page.locator(".review-header .pill")).toHaveText(
    `v${pkg.version} · bounded source review`,
  );
});

test("review file inputs are disabled until the selected backup finishes reading", async () => {
  await page.goto("/review.html");
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = function () {
      return new Promise((resolve) => { window.finishImport = async () => resolve(await read.call(this)); });
    };
  });
  const desk = await page.evaluate(async () => {
    const { prepareDataset, createWorkspace, exportV2 } = await import("/src/workspace.js");
    const seed = prepareDataset(await (await fetch("/data/baseline.json")).json());
    return exportV2(seed, createWorkspace(seed));
  });
  await page.locator("#import-file").setInputFiles({
    name: "desk.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(desk)),
  });
  await expect(page.locator("#import-file")).toBeDisabled();
  await expect(page.locator("#restore-file")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Import local v2 export" })).toBeDisabled();
  await page.evaluate(() => window.finishImport());
  await expect(page.getByRole("heading", { name: "Import preview" })).toBeVisible();
  await expect(page.locator("#import-file")).toBeEnabled();
  await expect(page.locator("#restore-file")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Import local v2 export" })).toBeEnabled();
});

function reviewFiles() {
  const review = initialReview(reviewSeed);
  const file = (name, value) => ({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)) });
  return { desk: file("desk.json", review.desk), backup: file("review.json", review) };
}

for (const source of ["wrong backup type", "missing local workspace"]) {
  test("a rejected replacement source retires the earlier import (" + source + ")", async () => {
    const { desk, backup } = reviewFiles();
    await page.goto("/review.html");
    const picker = page.locator("#import-file");
    const confirm = page.getByRole("button", { name: "Confirm import" });
    await picker.setInputFiles(desk);
    await page.getByRole("button", { name: "Download original v2 backup" }).click();
    await expect(confirm).toBeEnabled();
    if (source === "wrong backup type") await picker.setInputFiles(backup);
    else await page.getByRole("button", { name: "Import local v2 export" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Import preview" })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("stable-desk:review"))).toBeNull();
    await picker.setInputFiles(desk);
    await expect(confirm).toBeDisabled();
  });
}

test("switching between desk and review backups keeps only the latest preview", async () => {
  const { desk, backup } = reviewFiles();
  await page.goto("/review.html");
  const confirm = page.getByRole("button", { name: "Confirm import" });
  const restore = page.getByRole("button", { name: "Confirm restore" });
  await page.locator("#restore-file").setInputFiles(backup);
  await page.getByRole("button", { name: "Download backup before restore" }).click();
  await expect(restore).toBeEnabled();
  await page.locator("#import-file").setInputFiles(desk);
  await expect(confirm).toBeDisabled();
  await expect(restore).toHaveCount(0);
  await page.getByRole("button", { name: "Download original v2 backup" }).click();
  await expect(confirm).toBeEnabled();
  await page.locator("#restore-file").setInputFiles(backup);
  await expect(restore).toBeDisabled();
  await expect(confirm).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("stable-desk:review"))).toBeNull();
});

test("the desk links into review and review links back", async () => {
  await page.goto("/");
  await page.getByRole("link", { name: "Source review", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Choose a safe starting point" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Research desk" }).click();
  // Back on the desk: the four-view navigation and the review link are present.
  await expect(page.getByRole("navigation", { name: "Desk views" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Source review", exact: true })).toBeVisible();
});

test("first check is a baseline and the second stages a review candidate", async () => {
  await page.goto("/review.html");
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review inbox", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  await expect(page.locator(".review-empty")).toContainText(
    "No candidates pending",
  );
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 2");
  await expect(page.locator(".review-candidate")).toHaveCount(1);
});

test("accepting a candidate adopts a revision and flags the assumption", async () => {
  await page.goto("/review.html");
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  await page.getByRole("button", { name: "Check source now" }).click();
  await page.locator(".review-candidate").click();
  await expect(page.locator("#candidate-detail")).toBeVisible();
  await page
    .getByLabel("Reviewed replacement claim")
    .fill("Stripe supports stablecoin settlement for eligible merchants.");
  await page
    .getByLabel("Review rationale")
    .fill("The published page now states merchant eligibility explicitly.");
  await page.getByRole("button", { name: "Accept reviewed revision" }).click();
  await expect(page.locator(".footer")).toContainText("Version 3");
  await expect(page.locator(".review-candidate")).toHaveCount(0);
  // The adopted revision is visible in the review history with its hash.
  await page.getByRole("button", { name: /Checks & review history/ }).click();
  await expect(page.locator(".journal-event").first()).toContainText("accepted");
  await expect(page.locator(".journal-event").first()).toContainText("local-reviewer");
});

test("an unchanged claim is refused by the model, not silently adopted", async () => {
  await page.goto("/review.html");
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  await page.getByRole("button", { name: "Check source now" }).click();
  await page.locator(".review-candidate").click();
  const current = await page
    .locator("#candidate-detail p", { hasText: "Currently adopted claim" })
    .textContent();
  const claim = current.replace("Currently adopted claim:", "").trim();
  expect(claim.length).toBeGreaterThan(15);
  await page.getByLabel("Reviewed replacement claim").fill(claim);
  await page
    .getByLabel("Review rationale")
    .fill("Attempting to adopt an unchanged claim, which must be refused.");
  await page.getByRole("button", { name: "Accept reviewed revision" }).click();
  await expect(page.locator('[role="alert"]')).toContainText(
    /Unchanged claims/,
  );
  // Version must not advance on a refused operation.
  await expect(page.locator(".footer")).toContainText("Version 2");
});

test("adopted source review copies into the desk only after preview and confirmation", async () => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Where could STABLE fit?", exact: true })).toBeVisible();
  const original = await page.evaluate(() => localStorage.getItem("stable-desk:v2"));
  await page.goto("/review.html");
  await page.getByRole("button", { name: "Import local v2 export" }).click();
  await page.getByRole("button", { name: "Download original v2 backup" }).click();
  await page.getByRole("button", { name: "Confirm import", exact: true }).click();
  for (const version of [1, 2]) {
    await page.getByRole("button", { name: "Check source now" }).click();
    await expect(page.locator(".footer")).toContainText(`Version ${version}`);
  }
  await page.locator(".review-candidate").click();
  const claim = "Stripe documents revised merchant eligibility in this synthetic source-review test.";
  await page.getByLabel("Reviewed replacement claim").fill(claim);
  await page.getByLabel("Review rationale").fill("Reviewed the changed eligibility scope; no commercial acceptance inferred.");
  await page.getByRole("button", { name: "Accept reviewed revision" }).click();
  await expect(page.locator(".footer")).toContainText("Version 3");
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 4");
  const reviewRaw = await page.evaluate(() => localStorage.getItem("stable-desk:review"));
  const review = JSON.parse(reviewRaw);
  expect(review.candidates.filter(c => c.status === "pending")).toHaveLength(1);
  await page.getByRole("link", { name: "Research desk", exact: true }).click();
  await page.getByRole("button", { name: "Workspace backup and import", exact: true }).click();
  await page.getByRole("button", { name: "Preview adopted source review" }).click();
  await expect(page.locator("#import-preview")).toContainText("Source review snapshot, version 4");
  await expect(page.locator("#import-preview")).toContainText("Pending candidates stay in Source review");
  expect(await page.evaluate(() => localStorage.getItem("stable-desk:v2"))).toBe(original);
  await page.getByRole("button", { name: "Use in this browser", exact: true }).click();
  await expect(page.locator("#utility-dialog")).not.toBeVisible();
  const desk = await page.evaluate(() => JSON.parse(localStorage.getItem("stable-desk:v2")));
  expect(desk.workspace.events).toEqual(review.desk.workspace.events);
  expect(await page.evaluate(() => localStorage.getItem("stable-desk:review"))).toBe(reviewRaw);
  const archives = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("stable-desk:archive:")).map(k => localStorage.getItem(k)));
  expect(archives).toContain(original);
  await page.getByRole("link", { name: "Evidence", exact: true }).click();
  await expect(page.locator("#evidence-results")).toContainText(claim);
  await expect(page.locator('.review-queue [data-queue-id="A-P-G01-2"]')).toContainText("Needs assumption review");
  await page.reload();
  await expect(page.locator("#evidence-results")).toContainText(claim);
});

test("work survives a reload and can be exported", async () => {
  await page.goto("/review.html");
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  await page.reload();
  await expect(page.locator(".footer")).toContainText("Version 1");
  await expect(
    page.getByRole("heading", { name: "Review inbox", exact: true }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export review backup" }).click();
  expect((await download).suggestedFilename()).toBe(
    "stable-desk-v4-review-backup.json",
  );
});

test("the weekly brief downloads and names the source", async () => {
  await page.goto("/review.html");
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Weekly change brief" }).click();
  expect((await download).suggestedFilename()).toBe(
    "stable-desk-weekly-brief.md",
  );
});

test("a failed source check is recorded as unresolved, not as a change", async () => {
  await page.goto("/review.html");
  await page.route("**/api/check", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        capture: {
          outcome: "unreachable",
          status: 403,
          note: "Restricted page; no candidate or adoption inferred.",
        },
      }),
    }),
  );
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  await expect(page.locator(".review-empty")).toContainText(
    "No candidates pending",
  );
  await page.getByRole("button", { name: /Checks & review history/ }).click();
  await expect(page.locator(".review-event").first()).toContainText(
    "unreachable",
  );
  await expect(page.locator(".journal-event")).toHaveCount(1);
});

test("a rejected candidate preserves the adopted claim", async () => {
  await page.goto("/review.html");
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  await page.getByRole("button", { name: "Check source now" }).click();
  await page.locator(".review-candidate").click();
  await page
    .getByLabel("Review rationale")
    .fill("Page churn only; no material change to merchant eligibility.");
  await page.getByRole("button", { name: "Reject candidate" }).click();
  await expect(page.locator(".footer")).toContainText("Version 3");
  await expect(page.locator(".review-candidate")).toHaveCount(0);
});

test("reset is explicit: it downloads first and needs a second confirmation", async () => {
  await page.goto("/review.html");
  await page
    .getByRole("button", { name: "Start from public baseline" })
    .click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  // The first click downloads and only offers confirmation.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Reset local review" }).click();
  expect((await download).suggestedFilename()).toBe(
    "stable-desk-v4-review-before-reset.json",
  );
  await expect(
    page.getByRole("button", { name: "Confirm erase local review" }),
  ).toBeVisible();
  // Still present until confirmed.
  await expect(page.locator(".footer")).toContainText("Version 1");
  await page.getByRole("button", { name: "Confirm erase local review" }).click();
  await expect(
    page.getByRole("heading", { name: "Choose a safe starting point" }),
  ).toBeVisible();
  // And it is really gone after a reload.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Choose a safe starting point" }),
  ).toBeVisible();
});

test('unreadable bytes survive initialization and require guarded raw recovery', async () => {
  await page.goto('/review.html');
  await page.evaluate(() => localStorage.setItem('stable-desk:review', '{broken saved bytes'));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('unreadable');
  // Starting again could only fail here, so the page offers recovery alone.
  await expect(page.getByRole('button', { name: 'Start from public baseline' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('stable-desk:review'))).toBe('{broken saved bytes');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download raw review' }).click();
  const stream = await (await download).createReadStream();
  const chunks = []; for await (const chunk of stream) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString()).toBe('{broken saved bytes');
  await page.evaluate(() => localStorage.setItem('stable-desk:review', '{newer saved bytes'));
  await page.getByRole('button', { name: 'Confirm discard unreadable review' }).click();
  await expect(page.getByRole('alert')).toContainText('changed');
  expect(await page.evaluate(() => localStorage.getItem('stable-desk:review'))).toBe('{newer saved bytes');
});

test('a stale reset cannot erase another tab commit', async () => {
  await page.goto('/review.html');
  await page.getByRole('button', { name: 'Start from public baseline' }).click();
  await page.getByRole('button', { name: 'Check source now' }).click();
  await expect(page.locator('.footer')).toContainText('Version 1');
  await page.getByRole('button', { name: 'Reset local review' }).click();
  const other = await context.newPage();
  await other.route('**/api/check', route => route.fulfill({ json: { capture: capture(2) } }));
  await other.goto('/review.html');
  await other.getByRole('button', { name: 'Check source now' }).click();
  await expect(other.locator('.footer')).toContainText('Version 2');
  const latest = await other.evaluate(() => localStorage.getItem('stable-desk:review'));
  await page.getByRole('button', { name: 'Confirm erase local review' }).click();
  await expect(page.getByRole('alert')).toContainText('changed');
  expect(await page.evaluate(() => localStorage.getItem('stable-desk:review'))).toBe(latest);
});

test('review cycles restore in a fresh browser and hand adopted evidence back to Decisions', async ({ browser }, info) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Decisions', exact: true }).click();
  await page.getByRole('button', { name: 'Review assessment', exact: false }).first().click();
  await page.getByLabel('Research notes', { exact: true }).fill('Original decision basis before eligibility changed.');
  await page.getByLabel('Status', { exact: true }).selectOption('Investigating');
  await page.getByRole('checkbox', { name: 'I reviewed these assumptions against the current evidence.', exact: true }).check();
  await page.getByRole('button', { name: 'Save local assessment', exact: true }).click();
  await expect(page.locator('#detail-dialog')).not.toBeVisible();
  const original = await page.evaluate(() => JSON.parse(localStorage.getItem('stable-desk:v2')).workspace.events);
  await page.goto('/review.html');
  await page.getByRole('button', { name: 'Import local v2 export' }).click();
  await page.getByRole('button', { name: 'Download original v2 backup' }).click();
  await page.getByRole('button', { name: 'Confirm import', exact: true }).click();
  for (const version of [1, 2]) {
    await page.getByRole('button', { name: 'Check source now' }).click();
    await expect(page.locator('.footer')).toContainText(`Version ${version}`);
  }
  await page.locator('.review-candidate').click();
  const adopted = 'Stripe documents revised merchant eligibility; independent performance remains unverified.';
  await page.getByLabel('Reviewed replacement claim').fill(adopted);
  await page.getByLabel('Review rationale').fill('Material eligibility change in the synthetic test capture.');
  await page.getByRole('button', { name: 'Accept reviewed revision' }).click();
  await expect(page.locator('.footer')).toContainText('Version 3');
  await page.getByRole('button', { name: 'Check source now' }).click();
  await expect(page.locator('.footer')).toContainText('Version 4');
  await page.locator('.review-candidate').click();
  await page.getByLabel('Review rationale').fill('Synthetic navigation churn only; retain the adopted eligibility claim.');
  await page.getByRole('button', { name: 'Reject candidate' }).click();
  await expect(page.locator('.footer')).toContainText('Version 5');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('stable-desk:review')));
  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export review backup' }).click();
  const backup = await (await exported).path();
  const fresh = await browser.newContext(info.project.use);
  const freshViolations = await recordCspViolations(fresh);
  await freezeClock(fresh);
  try {
    const restored = await fresh.newPage();
    await restored.goto('/review.html');
    await restored.locator('#restore-file').setInputFiles(backup);
    await expect(restored.getByRole('heading', { name: 'Restore preview' })).toBeVisible();
    await restored.getByRole('button', { name: 'Download backup before restore' }).click();
    await restored.getByRole('button', { name: 'Confirm restore' }).click();
    await expect(restored.locator('.footer')).toContainText('Version 5');
    expect(await restored.evaluate(() => JSON.parse(localStorage.getItem('stable-desk:review')))).toEqual(saved);
    // Malformed, oversized and divergent imports never replace current bytes.
    for (const bad of ['{broken', 'x'.repeat(4 * 1024 * 1024 + 1)]) {
      await restored.locator('#restore-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(bad) });
      await expect(restored.getByRole('alert')).toBeVisible();
      expect(await restored.evaluate(() => JSON.parse(localStorage.getItem('stable-desk:review')))).toEqual(saved);
    }
    await restored.locator('#restore-file').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...saved, version: 0, journal: [], checks: [], snapshots: {}, candidates: [] })) });
    await restored.getByRole('button', { name: 'Download backup before restore' }).click();
    await restored.getByRole('button', { name: 'Confirm restore' }).click();
    await expect(restored.getByRole('alert')).toContainText('diverges');
    const handoff = restored.waitForEvent('download');
    await restored.getByRole('button', { name: 'Export adopted workspace' }).click();
    const handoffPath = await (await handoff).path();
    await restored.getByRole('link', { name: 'Research desk', exact: true }).click();
    await restored.getByRole('button', { name: 'Workspace backup and import', exact: true }).click();
    await restored.locator('#import-file').setInputFiles(handoffPath);
    await expect(restored.locator('#import-preview')).toContainText('Validated');
    await restored.getByRole('button', { name: 'Use in this browser', exact: true }).click();
    await expect(restored.locator('#utility-dialog')).not.toBeVisible();
    const received = await restored.evaluate(() => JSON.parse(localStorage.getItem('stable-desk:v2')));
    expect(received.workspace.events.slice(0, original.length)).toEqual(original);
    expect(received.workspace.events.find(event => event.type === 'evidence_revision').after.statement).toBe(adopted);
    await restored.getByRole('link', { name: 'Evidence', exact: true }).click();
    await expect(restored.getByText(adopted, { exact: true })).toBeVisible();
    await restored.getByRole('link', { name: 'Opportunities', exact: true }).click();
    await expect(restored.locator('.priority-card').first()).toContainText('Needs assumption review');
    await restored.getByRole('link', { name: 'Decisions', exact: true }).click();
    await expect(restored.locator('.decision-card').first()).toContainText('Decision stale');
    await expect(restored.locator('.decision-card').first()).toContainText('Original decision basis');
    expect(await restored.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await restored.screenshot({ path: info.outputPath('restored-decision-handoff.png'), fullPage: true });
  } finally { await fresh.close(); }
  expect(freshViolations).toEqual([]);
});

test("switching review tabs does not decode the adopted desk again", async () => {
  await page.route("**/src/workspace.js", async (route) => {
    const response = await route.fetch();
    const marker = "export function projectWorkspace(seed, ws) {";
    const body = (await response.text()).replace(
      marker,
      `${marker}\n  globalThis.__replays = (globalThis.__replays ?? 0) + 1;`,
    );
    await route.fulfill({ response, body });
  });
  const replays = () => page.evaluate(() => globalThis.__replays ?? 0);
  await page.goto("/review.html");
  await page.getByRole("button", { name: "Start from public baseline" }).click();
  await expect(page.getByRole("heading", { name: "Review inbox", exact: true })).toBeVisible();
  const before = await replays();
  expect(before).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Checks & review history/ }).click();
  await expect(page.getByRole("heading", { name: "Actual recorded checks" })).toBeVisible();
  await page.getByRole("button", { name: /Review inbox/ }).click();
  await expect(page.getByRole("heading", { name: "Review inbox", exact: true })).toBeVisible();
  expect(await replays()).toBe(before);
});

test("review actions keep keyboard focus, expose tab state and use visible file inputs", async () => {
  await page.goto("/review.html");
  await expect(page.locator("noscript")).toHaveCount(1);
  expect(await page.locator('meta[name="description"]').getAttribute("content")).toContain("source checks");
  for (const id of ["#restore-file", "#import-file"]) {
    await expect(page.locator(id)).toBeVisible();
    expect(await page.locator(id).getAttribute("hidden")).toBeNull();
  }
  await expect(page.getByRole("heading", { name: "Restore a review backup" })).toBeVisible();
  await page.getByRole("button", { name: "Start from public baseline" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Review inbox", exact: true })).toBeVisible();
  // The starting button is gone, so focus lands on the new panel heading.
  await expect(page.getByRole("heading", { name: "Review inbox", exact: true })).toBeFocused();
  const history = page.getByRole("button", { name: /Checks & review history/ });
  await expect(history).toHaveAttribute("aria-pressed", "false");
  await history.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Actual recorded checks" })).toBeVisible();
  await expect(history).toBeFocused();
  await expect(history).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Review inbox/ })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: /Review inbox/ }).focus();
  await page.keyboard.press("Enter");
  const check = page.getByRole("button", { name: "Check source now" });
  for (const version of [1, 2]) {
    await check.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".footer")).toContainText(`Version ${version}`);
    // The busy render disabled the button; focus returns once it is enabled.
    await expect(check).toBeFocused();
  }
  await page.locator(".review-candidate").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#candidate-detail h2")).toBeFocused();
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export adopted workspace" }).click();
  await exported;
  await expect(page.getByRole("status").filter({ hasText: "Preview adopted source review" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the source check request a browser sends under the production headers passes the cross-site guard", async () => {
  let sent;
  await page.route("**/api/check", async (route) => {
    sent = await route.request().allHeaders();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ capture: capture(1) }),
    });
  });
  await page.goto("/review.html");
  const document = await page.request.get("/review.html");
  expect(document.headers()["referrer-policy"]).toBe("no-referrer");
  await page.getByRole("button", { name: "Start from public baseline" }).click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  // Referrer-Policy no-referrer must not turn the same-origin Origin into "null".
  // (Sec-Fetch-* headers are added below the interception layer, so the
  // same-origin value the network sends is supplied here.)
  expect(sent.origin).toBe("http://127.0.0.1:4173");
  expect(crossSiteRefusal(new Headers({
    ...sent, host: "127.0.0.1:4173", "sec-fetch-site": "same-origin",
  }))).toBe(false);
});

test("reviewed candidates stay inspectable in the history with reviewer, rationale and adopted claim", async () => {
  await page.route("**/src/workspace.js", async (route) => {
    const response = await route.fetch();
    const marker = "export function projectWorkspace(seed, ws) {";
    const body = (await response.text()).replace(
      marker,
      `${marker}\n  globalThis.__replays = (globalThis.__replays ?? 0) + 1;`,
    );
    await route.fulfill({ response, body });
  });
  await page.goto("/review.html");
  await page.getByRole("button", { name: "Start from public baseline" }).click();
  const checkNow = async (version) => {
    await page.getByRole("button", { name: "Check source now" }).click();
    await expect(page.locator(".footer")).toContainText(`Version ${version}`);
  };
  await checkNow(1);
  await checkNow(2);
  // A second change before review supersedes the first candidate.
  await checkNow(3);
  await page.locator(".review-candidate").click();
  await page
    .getByLabel("Review rationale")
    .fill('Navigation churn only <img src=x> [link](https://example.com).');
  await page.getByRole("button", { name: "Reject candidate" }).click();
  await expect(page.locator(".footer")).toContainText("Version 4");
  await checkNow(5);
  await page.locator(".review-candidate").click();
  await page
    .getByLabel("Reviewed replacement claim")
    .fill("Stripe supports stablecoin settlement for eligible merchants.");
  await page
    .getByLabel("Review rationale")
    .fill("The published page now states merchant eligibility explicitly.");
  await page.getByRole("button", { name: "Accept reviewed revision" }).click();
  await expect(page.locator(".footer")).toContainText("Version 6");
  const replays = () => page.evaluate(() => globalThis.__replays ?? 0);
  const before = await replays();
  await page.getByRole("button", { name: /Checks & review history/ }).click();
  await expect(page.getByRole("heading", { name: "Reviewed candidates" })).toBeVisible();
  const entries = page.locator(".reviewed-candidate");
  await expect(entries).toHaveCount(3);
  await expect(entries.nth(0)).toContainText("accepted");
  await expect(entries.nth(0)).toContainText("Reviewer local-reviewer (local label, not authenticated)");
  await expect(entries.nth(0)).toContainText("The published page now states merchant eligibility explicitly.");
  await expect(entries.nth(0)).toContainText(
    "Adopted claim: Stripe supports stablecoin settlement for eligible merchants.",
  );
  await entries.nth(0).locator("summary").click();
  await expect(entries.nth(0).locator("pre").nth(0)).toContainText("Revision 3.");
  await expect(entries.nth(0).locator("pre").nth(1)).toContainText("Revision 4.");
  await expect(entries.nth(1)).toContainText("rejected");
  // Reviewer text is shown as text: no element is created from it.
  await expect(entries.nth(1)).toContainText("Navigation churn only <img src=x> [link](https://example.com).");
  await expect(entries.locator("img, a")).toHaveCount(0);
  await expect(entries.nth(2)).toContainText("superseded");
  await expect(entries.nth(2)).toContainText("Superseded by a later source change before review.");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.getByRole("button", { name: /Review inbox/ }).click();
  await page.getByRole("button", { name: /Checks & review history/ }).click();
  await expect(entries).toHaveCount(3);
  expect(await replays()).toBe(before);
});

// A review at the 60-operation bound: a baseline, unchanged checks and, with
// `pending`, a final changed check whose candidate is still unreviewed.
const reviewSeed = prepareDataset(
  JSON.parse(await readFile(new URL("../data/baseline.json", import.meta.url), "utf8")),
);
function fullReview(pending) {
  let review = initialReview(reviewSeed);
  for (let i = 0; i < REVIEW_MAX_EVENTS; i++) {
    const n = pending && i === REVIEW_MAX_EVENTS - 1 ? 2 : 1;
    review = applyReview(
      review,
      { type: "check", opId: `FULL-${i}`, expectedVersion: review.version, capture: capture(n) },
      "local-reviewer",
      new Date(Date.parse("2026-10-10T00:00:00.000Z") + i * 60000).toISOString(),
    ).state;
  }
  return review;
}
const storeReview = (state) =>
  context.addInitScript((raw) => {
    if (!localStorage.getItem("stable-desk:review"))
      localStorage.setItem("stable-desk:review", raw);
  }, JSON.stringify(state));

test("a full review starts a new period that keeps its pending candidate reviewable", async () => {
  await storeReview(fullReview(true));
  await page.goto("/review.html");
  await expect(page.locator(".footer")).toContainText("Version 60 · 60 of 60 operations used");
  await page.locator(".review-candidate").click();
  await page.getByLabel("Review rationale").fill("Page churn only; no material change to eligibility.");
  await page.getByRole("button", { name: "Reject candidate" }).click();
  await expect(page.locator('[role="alert"]')).toContainText(
    "Bounded review limit of 60 operations reached. Export a review backup, then choose Start new review period",
  );
  const raw = await page.evaluate(() => localStorage.getItem("stable-desk:review"));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Start new review period" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("stable-desk-v4-review-before-new-period.json");
  expect(await readFile(await file.path(), "utf8")).toBe(raw);
  await expect(page.getByRole("heading", { name: "Start a new review period" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm new review period" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1 · 1 of 60 operations used");
  await expect(page.locator('[role="status"]')).toContainText(
    "New review period started at version 1, carried from version 60.",
  );
  await expect(page.locator(".review-candidate")).toHaveCount(1);
  await page.locator(".review-candidate").click();
  await page.getByLabel("Review rationale").fill("Page churn only; no material change to eligibility.");
  await page.getByRole("button", { name: "Reject candidate" }).click();
  await expect(page.locator(".footer")).toContainText("Version 2 · 2 of 60 operations used");
  await page.getByRole("button", { name: /Checks & review history/ }).click();
  await expect(page.locator(".review-event").first()).toContainText("changed carried");
  await expect(page.locator(".journal-event").last()).toContainText("carried from version 60");
  await expect(page.locator(".reviewed-candidate")).toHaveCount(1);
  await expect(page.locator(".reviewed-candidate")).toContainText("rejected");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  // Recovery copies, newest first: version 1 of the new period (before the
  // rejection), then the whole previous period at version 60.
  const copies = await page.evaluate(() => JSON.parse(localStorage.getItem("stable-desk:review-history")));
  expect(copies.map((copy) => copy.version).slice(0, 2)).toEqual([1, 60]);
});

test("after a new period an identical capture is unchanged, not a new baseline", async () => {
  await storeReview(fullReview(false));
  await page.route("**/api/check", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ capture: capture(1) }),
    }),
  );
  await page.goto("/review.html");
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator('[role="alert"]')).toContainText("Bounded review limit");
  await expect(page.locator(".footer")).toContainText("Version 60");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Start new review period" }).click();
  await download;
  await page.getByRole("button", { name: "Confirm new review period" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1 · 1 of 60 operations used");
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 2");
  await expect(page.locator(".review-empty")).toContainText("No candidates pending");
  await page.getByRole("button", { name: /Checks & review history/ }).click();
  await expect(page.locator(".review-event").first()).toContainText("unchanged");
  await expect(page.locator(".review-event").nth(1)).toContainText("baseline carried");
});

test("a new period is refused when the review changed after its download", async () => {
  await storeReview(fullReview(false));
  await page.goto("/review.html");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Start new review period" }).click();
  await download;
  // The stored bytes change after the download, as another tab's save would.
  await page.evaluate(() => {
    const review = JSON.parse(localStorage.getItem("stable-desk:review"));
    localStorage.setItem("stable-desk:review", JSON.stringify({ ...review }) + " ");
  });
  await page.getByRole("button", { name: "Confirm new review period" }).click();
  await expect(page.locator('[role="alert"]')).toContainText("The review changed after it was downloaded.");
  await expect(page.locator(".footer")).toContainText("Version 60");
  await expect(page.getByRole("button", { name: "Confirm new review period" })).toHaveCount(0);
});

test("the review footer shows the version last exported from this browser", async () => {
  await page.goto("/review.html");
  await page.getByRole("button", { name: "Start from public baseline" }).click();
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  const status = page.locator(".footer [data-export-status]");
  await expect(status).toHaveText("not exported from this browser");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export review backup" }).click();
  await download;
  await expect(status).toHaveText("last exported at version 1 (27 Nov 2026, 12:00 UTC)");
  await page.getByRole("button", { name: "Check source now" }).click();
  await expect(page.locator(".footer")).toContainText("Version 2");
  await expect(status).toHaveText(
    "last exported at version 1 (27 Nov 2026, 12:00 UTC), 1 operation since",
  );
  await page.reload();
  await expect(status).toHaveText(
    "last exported at version 1 (27 Nov 2026, 12:00 UTC), 1 operation since",
  );
  // A new review period has not been exported yet.
  const before = page.waitForEvent("download");
  await page.getByRole("button", { name: "Start new review period" }).click();
  await before;
  await page.getByRole("button", { name: "Confirm new review period" }).click();
  await expect(page.locator(".footer")).toContainText("Version 1 · 1 of 60 operations used");
  await expect(status).toHaveText("not exported from this browser");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);
  }
});

for (const action of ["reset", "rollover", "check", "restore"]) {
  test("a successful " + action + " retires previews and confirmations for the previous review", async () => {
    await page.goto("/review.html");
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Start from public baseline").click();
    await button("Check source now").click();
    await expect(page.locator(".footer")).toContainText("Version 1");
    const saved = await page.evaluate(() => localStorage.getItem("stable-desk:review"));
    await page.locator("#restore-file").setInputFiles({
      name: "review.json", mimeType: "application/json", buffer: Buffer.from(saved),
    });
    await button("Download backup before restore").click();
    await button("Start new review period").click();
    await button("Reset local review").click();
    const actions = {
      reset: "Confirm erase local review",
      rollover: "Confirm new review period",
      check: "Check source now",
      restore: "Confirm restore",
    };
    for (const name of Object.values(actions)) await expect(button(name)).toBeEnabled();
    await button(actions[action]).click();
    await expect(page.getByRole("heading", { name: "Restore preview" })).toHaveCount(0);
    for (const name of [actions.reset, actions.rollover, actions.restore]) await expect(button(name)).toHaveCount(0);
    const current = await page.evaluate(() => JSON.parse(localStorage.getItem("stable-desk:review")));
    if (action === "reset") {
      expect(current).toBeNull();
      await button("Start from public baseline").click();
      await expect(page.locator(".footer")).toContainText("Version 0");
      await expect(button(actions.rollover)).toHaveCount(0);
    } else if (action === "restore") {
      expect(current).toEqual(JSON.parse(saved));
    } else if (action === "check") {
      expect(current.version).toBe(2);
    } else {
      expect(current.journal[0].carriedFrom.eventHash).toBe(JSON.parse(saved).journal[0].eventHash);
    }
  });
}

test("a refused restore keeps the current review and its pending reset", async () => {
  await page.goto("/review.html");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Start from public baseline").click();
  await expect(page.locator(".footer")).toContainText("Version 0");
  const saved = await page.evaluate(() => localStorage.getItem("stable-desk:review"));
  await button("Check source now").click();
  await expect(page.locator(".footer")).toContainText("Version 1");
  const current = await page.evaluate(() => localStorage.getItem("stable-desk:review"));
  await button("Reset local review").click();
  await page.locator("#restore-file").setInputFiles({
    name: "older.json", mimeType: "application/json", buffer: Buffer.from(saved),
  });
  await button("Download backup before restore").click();
  await button("Confirm restore").click();
  await expect(page.getByRole("alert")).toContainText("predates");
  await expect(button("Confirm erase local review")).toBeEnabled();
  await expect(button("Confirm restore")).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem("stable-desk:review"))).toBe(current);
});
