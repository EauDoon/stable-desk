import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { TEST_NOW } from "../tests/clock.js";
const preview = spawn(
  process.execPath,
  ["scripts/server.mjs", "--dist", "--port", "4176"],
  { cwd: new URL("..", import.meta.url), stdio: ["ignore", "pipe", "pipe"] },
);
await mkdir("test-results/artifacts", { recursive: true });
// The built dataset decides how many organizations the desk must list.
const organizations = JSON.parse(
  await readFile(new URL("../dist/data/baseline.json", import.meta.url), "utf8"),
).organizations.length;
let browser;
const report = {
  checkedAt: new Date().toISOString(),
  build: "dist/",
  checks: [],
  errors: [],
};
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Build preview did not start.")),
      5000,
    );
    preview.once("error", reject);
    preview.once("exit", (code) => {
      if (code !== null) reject(new Error(`Preview exited ${code}.`));
    });
    preview.stdout.once("data", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  for (const [name, viewport] of [
    ["desktop", { width: 1440, height: 1000 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport });
    // Read "today" from the shared test date: the status labels checked
    // below depend on it once the seeded review deadlines pass.
    await context.clock.setFixedTime(new Date(TEST_NOW));
    // The preview serves vercel.json's Content-Security-Policy; any violation
    // in the built app is a failure.
    await context.exposeFunction("__reportCspViolation", (violation) =>
      report.errors.push(`CSP: ${violation}`),
    );
    await context.addInitScript(() =>
      document.addEventListener("securitypolicyviolation", (event) =>
        window.__reportCspViolation?.(
          `${event.effectiveDirective} blocked ${event.blockedURI || "inline"}`,
        ),
      ),
    );
    const page = await context.newPage();
    page.on("pageerror", (error) => report.errors.push(error.message));
    await page.goto("http://127.0.0.1:4176/");
    await page
      .getByRole("heading", { name: "Where could STABLE fit?", exact: true })
      .waitFor();
    assert.equal(await page.locator(".org-table tbody tr").count(), organizations);
    for (const view of ["Opportunities", "Evidence", "Changes", "Decisions"]) {
      await page.getByRole("link", { name: view, exact: true }).click();
      await page
        .locator("main h1")
        .filter({
          hasText: {
            Opportunities: "Where could STABLE fit?",
            Evidence: "What supports the assessment?",
            Changes: "What changed, and what needs a second look?",
            Decisions: "What should happen next?",
          }[view],
        })
        .waitFor();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    }
    await page.getByRole("link", { name: "Evidence", exact: true }).click();
    await page.locator(".evidence-workbench").waitFor();
    await page.screenshot({ path: `test-results/artifacts/${name}-build-evidence.png` });
    await page
      .locator('#evidence-results [data-edit-evidence="E-G09"]')
      .click();
    const statement = page.getByLabel("Claim statement", { exact: true });
    const old = await statement.inputValue();
    await statement.fill(
      old + " Build smoke qualification; no execution evidence added.",
    );
    await page
      .getByLabel("Reason for this change", { exact: true })
      .fill("Local build smoke; original public provenance preserved.");
    await page
      .getByRole("button", { name: "Preview revision", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Commit reviewed revision", exact: true })
      .click();
    await page.locator("#detail-dialog").waitFor({ state: "hidden" });
    await page.reload();
    const events = await page.evaluate(
      () => JSON.parse(localStorage.getItem("stable-desk:v2")).workspace.events,
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "evidence_revision");
    assert.match(events[0].after.statement, /Build smoke qualification/);
    await page
      .getByRole("link", { name: "Opportunities", exact: true })
      .click();
    assert.match(
      await page.locator(".priority-card").nth(2).textContent(),
      /Needs assumption review/,
    );
    // v4: the review surface must open with no account, no sign-in form and
    // no hosted-provisioning state, and the research desk must link into it.
    await page.goto("http://127.0.0.1:4176/review.html");
    await page
      .getByRole("heading", { name: "Choose a safe starting point" })
      .waitFor();
    assert.equal(await page.locator("#login-form").count(), 0);
    assert.equal(await page.locator('[data-action="logout"]').count(), 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.screenshot({ path: `test-results/artifacts/v4-${name}-review.png`, fullPage: true });
    await page.goto("http://127.0.0.1:4176/");
    await page
      .getByRole("link", { name: "Source review", exact: true })
      .waitFor();
    await page.getByRole("link", { name: "Review casebook" }).click();
    await page.getByRole("button", { name: "Download casebook backup" }).waitFor();
    assert.equal(await page.locator("#cb-alert").innerText(), "");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    report.checks.push({
      viewport: name,
      allViews: true,
      overflow: false,
      revisionCommit: true,
      reloadPersistence: true,
      reviewOpensWithoutAccount: true,
      casebookOpensFromDesk: true,
    });
    await context.close();
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.errors.push(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  preview.kill();
  await writeFile(
    "test-results/artifacts/build-smoke.json",
    JSON.stringify(report, null, 2) + "\n",
  );
}
console.log(JSON.stringify(report, null, 2));
