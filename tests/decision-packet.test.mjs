import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { append, emptyBook, validateBook } from "../src/casebook.js";
import {
  exportCase,
  parseCasePackage,
  reconcileCase,
} from "../src/case-package.js";
import {
  exportDecision,
  inspectDecision,
  matchDecisionPin,
  MAX_DECISION_BYTES,
  parseDecisionPacket,
} from "../src/decision-packet.js";
const fixture = JSON.parse(
  await readFile(
    new URL("./compat/5.3-ruled-case.json", import.meta.url),
    "utf8",
  ),
);
const book = fixture.journal,
  caseId = fixture.caseId,
  at = book.events[0].at,
  date = "2026-12-01";
const foreign = {
  ...book.events[0].command,
  caseId: "OTHER",
  title: "SIBLING-MUST-STAY-PRIVATE",
};
const cutoff = 8,
  cutoffEvent = book.events[cutoff - 1],
  packet = exportDecision(book, caseId, cutoff);
const pin = cutoffEvent.hash;
const prefix = (n) => ({ ...book, events: book.events.slice(0, n) });
const read = (p, local, on = date) =>
  inspectDecision(parseDecisionPacket(JSON.stringify(p)), local, on);
test("the historical packet ends at the original case digest and recovers every signed citation", () => {
  assert.deepEqual(packet.journal, prefix(8));
  assert.equal(packet.decisionHash, pin);
  const report = read(packet, book);
  assert.deepEqual(report.decision.basis[0], {
    source: book.events[0].command.sources[0],
    capture: {
      ref: 4,
      digest: book.events[3].hash,
      at,
      actor: book.events[3].command.actor,
      observed: book.events[3].command.observed,
      stance: "supports",
      locator: book.events[3].command.locator,
      excerpt: "Local copy",
    },
  });
  assert.equal(report.decision.status, "current");
  assert.equal(report.comparison.status, "reopened");
  assert.equal(report.comparison.relation, "local-later");
  assert.ok(!JSON.stringify(packet).includes(book.events[8].command.excerpt));
  assert.ok(!JSON.stringify(packet).includes(book.events[8].hash));
  assert.equal(
    packet.journal.events[5].command.incomingRaw,
    book.events[5].command.incomingRaw,
  );
  assert.ok(matchDecisionPin(report.decision.digest, pin.toUpperCase()));
  assert.throws(() => exportDecision(book, caseId, 9), /Choose a decision/);
  assert.throws(() => exportDecision(book, "OTHER", 8), /Choose a decision/);
});
test("a late recipient reproduces identical bytes from a restored interleaved workspace", () => {
  const atReceipt = "2027-01-15T10:00:00.000Z";
  const other = append(emptyBook(), foreign, at);
  const recipient = reconcileCase(other, fixture, atReceipt);
  const recovered = validateBook(JSON.stringify(recipient));
  const raw = JSON.stringify(recovered);
  const out = JSON.stringify(exportDecision(recovered, caseId, 9));
  assert.equal(out, JSON.stringify(packet));
  assert.ok(
    !out.includes(foreign.title) &&
      !out.includes(atReceipt) &&
      !out.includes(other.events[0].hash),
  );
  assert.equal(
    read(packet, recovered, "2027-01-15").decision.at,
    cutoffEvent.at,
  );
  assert.equal(JSON.stringify(recovered), raw);
});
test("comparison distinguishes five relationships and neither age nor incoming metadata rewrites the sign-off", () => {
  for (const [local, relation, common] of [
    [emptyBook(), "absent", 0],
    [prefix(4), "local-earlier", 4],
    [prefix(8), "same", 8],
    [book, "local-later", 8],
  ]) {
    const { comparison, decision } = read(packet, local, "2027-02-01");
    assert.equal(comparison.relation, relation);
    assert.equal(comparison.common, common);
    assert.equal(
      comparison.status,
      ["same", "local-later"].includes(relation) ? "reopened" : null,
    );
    assert.equal(decision.status, "current");
  }
  const changed = append(
    prefix(7),
    {
      ...cutoffEvent.command,
      reason: "Equally plausible but different review.",
    },
    cutoffEvent.at,
  );
  const alternate = exportDecision(changed, caseId, 8);
  const report = read(alternate, book);
  assert.equal(report.comparison.relation, "fork");
  assert.equal(report.comparison.common, 7);
  assert.equal(report.comparison.status, null);
  assert.equal(matchDecisionPin(report.decision.digest, pin), false);
  const otherRoot = append(
    emptyBook(),
    { ...book.events[0].command, question: "A different mandate." },
    at,
  );
  assert.equal(read(packet, otherRoot).comparison.common, 0);
  assert.equal(read(packet, otherRoot).comparison.relation, "fork");
  assert.throws(() => matchDecisionPin(pin, "bad"), /64 hexadecimal/);
});
test("hold packets preserve absent coverage; malformed or wrong-purpose inputs fail before inspection", () => {
  const held = append(
    prefix(1),
    {
      ...cutoffEvent.command,
      disposition: "hold",
      reason: "No observations yet.",
    },
    at,
  );
  const result = read(exportDecision(held, caseId, 2));
  assert.equal(result.decision.status, "held");
  assert.equal(result.decision.basis[0].capture, null);
  assert.ok(result.decision.blockers.length > 0);
  const raw = JSON.stringify(packet);
  for (const invalid of [
    JSON.stringify({ ...packet, journal: book }),
    JSON.stringify({ ...packet, decisionHash: book.events[2].hash }),
    raw.replace("Local copy", "Forged text"),
    raw.replace('{"format":', '{"format":"duplicate","format":'),
    raw + " ".repeat(MAX_DECISION_BYTES),
    JSON.stringify(fixture),
    JSON.stringify({ ...packet, extra: 1 }),
  ]) {
    assert.throws(() => parseDecisionPacket(invalid));
  }
  assert.throws(() => parseCasePackage(raw));
  assert.throws(() => validateBook(raw));
  assert.equal(exportCase(book, caseId).journal.events.length, 9);
});
test("offline verifier enforces an external digest, including against a self-consistent alternate decision", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stable-packet-"));
  try {
    const path = join(dir, "packet.json"),
      workspace = join(dir, "workspace.json"),
      cli = fileURLToPath(
        new URL("../scripts/verify-decision.mjs", import.meta.url),
      );
    await writeFile(path, JSON.stringify(packet));
    await writeFile(workspace, JSON.stringify(book));
    const cmd = (...args) =>
      spawnSync(process.execPath, [cli, path, ...args], { encoding: "utf8" });
    const seen = JSON.parse(cmd().stdout);
    assert.equal(seen.pin, "not supplied");
    assert.equal(seen.comparison, null);
    const actual = JSON.parse(
      cmd("--expect", pin, "--against", workspace).stdout,
    );
    assert.equal(actual.comparison.relation, "local-later");
    assert.equal(actual.pin, "matched");
    const wrong = append(
      prefix(7),
      { ...cutoffEvent.command, reason: "Different rationale." },
      cutoffEvent.at,
    );
    await writeFile(path, JSON.stringify(exportDecision(wrong, caseId, 8)));
    assert.equal(cmd().status, 0);
    const rejected = cmd("--expect", pin);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /does not match/);
    assert.equal(rejected.stdout, "");
    await writeFile(
      path,
      JSON.stringify(packet).replace("Local copy", "Tampered"),
    );
    assert.equal(cmd().status, 1);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});

test("a later independent sign-off can be current while the inspected decision is superseded", () => {
  const now = "2026-12-01T11:00:00.000Z";
  const checked = append(
    book,
    {
      ...book.events[8].command,
      stance: "supports",
      excerpt: "The later edition supports the local finding.",
    },
    now,
  );
  const latest = append(
    checked,
    { ...cutoffEvent.command, reason: "Later private edition consulted." },
    now,
  );
  const { comparison, decision } = read(packet, latest);
  assert.equal(comparison.status, "current");
  assert.equal(decision.status, "current");
  assert.notEqual(comparison.latestDecision.digest, decision.digest);
  assert.equal(comparison.latestDecision.ref, 11);
  assert.equal(read(packet, prefix(8)).comparison.latestDecision.digest, pin);
  assert.equal(read(packet, prefix(4)).comparison.latestDecision, null);
  assert.ok(!JSON.stringify(comparison).includes("Later private edition"));
});

test("decision verifier distinguishes command usage from failed evidence", () => {
  const cli = fileURLToPath(new URL("../scripts/verify-decision.mjs", import.meta.url));
  const cmd = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  for (const args of [["--against"], ["--expect"], ["--bogus"], []]) {
    const result = cmd(...args);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /Usage:/);
    assert.equal(result.stdout, "");
  }
  const mismatchedInput = cmd("missing-decision-fixture.json");
  assert.equal(mismatchedInput.status, 1);
  assert.doesNotMatch(mismatchedInput.stderr, /Usage:/);
  assert.equal(mismatchedInput.stdout, "");
  const help = cmd("--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  assert.equal(help.stderr, "");
});
