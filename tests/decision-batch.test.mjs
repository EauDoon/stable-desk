import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { append } from "../src/casebook.js";
import { exportDecision } from "../src/decision-packet.js";

const source = JSON.parse(await readFile(new URL("./compat/5.3-ruled-case.json", import.meta.url), "utf8"));
const pin = "e1b77022bde595d8bb9c503f24b6bd2d1543e9c0cf20b7bc8b188a0fba9a3f74";
const file = fileURLToPath(new URL("../scripts/verify-decision.mjs", import.meta.url));
const cli = (...args) => spawnSync(process.execPath, [file, ...args], { encoding: "utf8" });

test("independently pinned batch receipts distinguish matches, forks and unavailable packets", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stable-batch-"));
  try {
    await mkdir(join(dir, "packets"));
    const verified = exportDecision(source.journal, source.caseId, 8);
    assert.equal(verified.decisionHash, pin);
    const predecision = { ...source.journal, events: source.journal.events.slice(0, 7) };
    const event = source.journal.events[7];
    const different = exportDecision(
      append(predecision, { ...event.command, reason: "Alternate decision with the same ID." }, event.at),
      source.caseId, 8);
    const files = {
      "packets/original.json": JSON.stringify(verified),
      "packets/fork.json": JSON.stringify(different),
      "packets/damaged.json": "{broken",
    };
    for (const [path, bytes] of Object.entries(files)) await writeFile(join(dir, path), bytes);
    const manifest = join(dir, "manifest.json");
    const decisions = Object.keys(files).concat("packets/missing.json").map((path, i) =>
      ({ id: `proof-${i}`, packet: path, expected: pin.toUpperCase() }));
    await writeFile(manifest, JSON.stringify({ format: "stable-desk-decision-batch/1", decisions }));
    const mixed = cli("--batch", manifest);
    assert.equal(mixed.status, 1, mixed.stderr);
    assert.equal(mixed.stderr, "");
    assert.doesNotMatch(mixed.stdout, /packets\/|Local copy|Alternate decision|fixture catalog/i);
    const receipt = JSON.parse(mixed.stdout);
    assert.equal(receipt.passed, false);
    assert.deepEqual(receipt.results.map(({ id, status }) => [id, status]), [
      ["proof-0", "matched"], ["proof-1", "mismatch"], ["proof-2", "invalid"], ["proof-3", "unreadable"],
    ]);
    assert.equal(receipt.results[1].observed, different.decisionHash);
    assert.equal(cli("--batch", manifest).stdout, mixed.stdout);
    const workspace = join(dir, "workspace.json");
    await writeFile(workspace, JSON.stringify(source.journal));
    const compared = cli("--batch", manifest, "--against", workspace);
    assert.equal(compared.status, 1);
    const rows = JSON.parse(compared.stdout).results;
    assert.deepEqual(rows.map(row => row.relation), ["local-later", "fork", undefined, undefined]);
    assert.deepEqual(rows.map(({ relation, ...row }) => row), JSON.parse(mixed.stdout).results);
    assert.equal(cli("--batch", manifest, "--against", join(dir, "missing")).status, 1);
    for (const [path, bytes] of Object.entries(files)) assert.equal(await readFile(join(dir, path), "utf8"), bytes);

    await writeFile(manifest, JSON.stringify({ format: "stable-desk-decision-batch/1", decisions: [decisions[0]] }));
    const ok = cli("--batch", manifest);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout).passed, true);
    const usage = cli("--batch", manifest, "--expect", pin);
    assert.equal(usage.status, 2);
    assert.equal(usage.stdout, "");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("bad manifests are rejected before a receipt and links cannot leave the review folder", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "stable-batch-boundaries-"));
  try {
    const dir = join(root, "incoming");
    await mkdir(dir);
    const manifest = join(dir, "manifest.json");
    const pack = join(root, "outside.json");
    await writeFile(pack, JSON.stringify(exportDecision(source.journal, source.caseId, 8)));
    const good = { id: "safe", packet: "case.json", expected: pin };
    const envelope = (decisions) => JSON.stringify({ format: "stable-desk-decision-batch/1", decisions });
    for (const raw of [
      envelope([]), envelope([good, good]), envelope([{ ...good, packet: "../outside.json" }]),
      envelope([{ ...good, expected: "" }]), envelope([{ ...good, extra: true }]),
      envelope(Array(21).fill(good)), envelope([good]).replace('"id":"safe"', '"id":"safe","id":"duplicate"'),
      " ".repeat(32769),
    ]) {
      await writeFile(manifest, raw);
      const bad = cli("--batch", manifest);
      assert.equal(bad.status, 1, bad.stderr);
      assert.equal(bad.stdout, "");
      assert.match(bad.stderr, /Invalid decision batch manifest/);
    }
    try {
      await symlink(pack, join(dir, "case.json"));
    } catch (error) {
      if (!["EPERM", "ENOSYS"].includes(error.code)) throw error;
      t.diagnostic("Filesystem does not permit symlinks; other boundary checks ran.");
      return;
    }
    await writeFile(manifest, envelope([good]));
    const bad = cli("--batch", manifest);
    assert.equal(bad.status, 1, bad.stderr);
    assert.equal(JSON.parse(bad.stdout).results[0].status, "unreadable");
    assert.doesNotMatch(bad.stdout, /outside|case\.json/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
