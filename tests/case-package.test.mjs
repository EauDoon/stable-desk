import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  append,
  assess,
  brief,
  emptyBook,
  eventTime,
  MAX_BYTES,
  replay,
  serializeBook,
  validateBook,
} from "../src/casebook.js";
import {
  exportCase,
  inspectCase,
  MAX_PACKAGE_BYTES,
  parseCasePackage,
  previewCase,
  reconcileCase,
} from "../src/case-package.js";

const A = "REVIEW-ALPHA",
  B = "SIBLING-PRIVATE",
  marker = "UNRELATED-NOTES-SENTINEL";
const source = {
  id: "doc",
  title: "Original synthetic specimen",
  publisher: "Fixture authority",
  url: "https://fixture.example/specimen",
};
const at = "2026-11-20T10:00:00.000Z",
  later = "2026-12-15T09:00:00.000Z";
const open = (caseId = A, title = "Selected fixture") => ({
  type: "open",
  caseId,
  title,
  actor: "Registrar",
  owner: "Owner",
  due: "2027-01-01",
  question: "What does the dated specimen say?",
  minPublishers: 1,
  maxAge: 7,
  sources: [source],
});
const capture = (excerpt, caseId = A, sourceId = "doc") => ({
  type: "capture",
  caseId,
  actor: "Collector",
  observed: at.slice(0, 10),
  sourceId,
  locator: "Appendix 1",
  excerpt,
  stance: "supports",
});
const decide = {
  type: "decide",
  caseId: A,
  actor: "Reviewer",
  disposition: "accept",
  reason: "Reviewed the original specimen",
};
const issue = {
  type: "escalate",
  caseId: A,
  actor: "Reviewer",
  issueId: "case-issue",
  severity: "high",
  owner: "Shift lead",
  due: "2026-11-25",
  sourceId: "doc",
  reason: "Source moved",
};
const replace = {
  type: "replace",
  caseId: A,
  actor: "Editor",
  sourceId: "doc",
  source: { ...source, id: "next", url: "https://fixture.example/next" },
  reason: "Record the new location",
};
const commands = [
  open(),
  open(B, marker),
  capture("Signed fixture wording"),
  capture(marker, B),
  decide,
  issue,
  replace,
  capture("Successor fixture wording", A, "next"),
];
const run = (xs, atTime = at) =>
  xs.reduce((book, c) => append(book, c, atTime), emptyBook());
const packed = (book) => exportCase(book, A);
const roundtrip = (p) => parseCasePackage(JSON.stringify(p));

test("case JSON and text exclude unrelated case content, event positions, clocks and digests", () => {
  const full = run(commands),
    alone = run(commands.filter((c) => c.caseId === A));
  const pkg = packed(full);
  assert.deepEqual(pkg, packed(alone));
  assert.equal(brief(full, A, "2026-11-21"), brief(alone, A, "2026-11-21"));
  assert.ok(!JSON.stringify(pkg).includes(marker));
  assert.ok(!JSON.stringify(pkg).includes(B));
  assert.ok(!JSON.stringify(pkg).includes(full.events.at(-1).hash));
  assert.deepEqual(
    pkg.journal.events.map((e) => e.seq),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(roundtrip(pkg), pkg);
  assert.equal(inspectCase(pkg).openEscalations, 1);
  assert.equal(inspectCase(pkg).replacements, 1);
  assert.throws(() => exportCase(full, "absent"), /Unknown case/);
});

test("a late recipient reconciles a case and reconstructs the original accepted review and citation", () => {
  const pack = packed(run(commands));
  const local = run([open(B, marker), capture(marker, B)], later);
  const initialBytes = serializeBook(local);
  const before = previewCase(local, pack, later);
  assert.equal(before.status, "new");
  assert.equal(before.additions, 6);
  const next = reconcileCase(local, pack, later);
  assert.deepEqual(next.events.slice(0, 2), local.events);
  assert.equal(serializeBook(local), initialBytes);
  assert.equal(next.format, "stable-desk-casebook/2");
  assert.equal(next.events[4].at, later);
  assert.equal(eventTime(next.events[4]), at);
  const past = replay(next, 5).find((c) => c.id === A);
  assert.equal(
    assess(past, eventTime(next.events[4]).slice(0, 10)).status,
    "current",
  );
  assert.equal(assess(past, later.slice(0, 10)).status, "reopened");
  assert.equal(past.decisions[0].at, at);
  assert.equal(past.decisions[0].basis[0].seq, 4);
  const item = replay(next).find((c) => c.id === A);
  assert.equal(item.issues[0].currentSourceId, "next");
  assert.equal(item.replacements[0].actor, "Editor");
  assert.deepEqual(packed(validateBook(serializeBook(next))), pack);
  assert.equal(
    brief(next, A, "2026-11-21"),
    brief(pack.journal, A, "2026-11-21"),
  );
});

test("only an exact shared-prefix suffix appends: duplicate, delayed and forwarded deliveries preserve history", () => {
  const first = packed(run(commands.slice(0, 5))),
    laterPackage = packed(run(commands));
  const start = reconcileCase(emptyBook(), roundtrip(first), later);
  assert.deepEqual(start, first.journal);
  assert.equal(reconcileCase(start, roundtrip(first), later), start);
  const p = previewCase(start, laterPackage, later);
  assert.deepEqual([p.status, p.common, p.additions], ["extend", 3, 3]);
  const extended = reconcileCase(start, laterPackage, later);
  assert.deepEqual(extended.events.slice(0, 3), start.events);
  assert.equal(previewCase(extended, first, later).status, "older");
  assert.equal(reconcileCase(extended, first, later), extended);
  assert.deepEqual(packed(extended), laterPackage);
  const forwarded = reconcileCase(
    run([open("recipient")], later),
    packed(extended),
    later,
  );
  assert.deepEqual(packed(forwarded), laterPackage);
});

test("a fork is visible even for the same actor and time; neither copy mutates", () => {
  const base = run([open(), capture("Initial")]);
  const left = append(base, capture("Local contested wording"), at);
  const right = packed(append(base, capture("Incoming contested wording"), at));
  const before = serializeBook(left),
    inbound = JSON.stringify(right);
  const p = previewCase(left, right, later);
  assert.equal(p.status, "fork");
  assert.equal(p.common, 2);
  assert.deepEqual(p.localNext, p.incomingNext);
  assert.deepEqual(p.differences, [
    {
      field: "excerpt",
      local: "Local contested wording",
      incoming: "Incoming contested wording",
    },
  ]);
  assert.throws(() => reconcileCase(left, right, later), /diverge/);
  assert.equal(serializeBook(left), before);
  assert.equal(JSON.stringify(right), inbound);
  assert.equal(
    previewCase(run([open(A, "different intake")]), right, later).common,
    0,
  );
});

test("invalid, mixed, falsely declared and receipt-bearing portable chains fail inspection without a partial import", () => {
  const pack = packed(run(commands)),
    local = run([open(B)], later);
  for (const mutation of [
    (p) => {
      p.caseId = "another";
    },
    (p) => {
      p.journal.events[1].command.excerpt = "Changed bytes";
    },
    (p) => {
      p.journal.events[2].previous = "0".repeat(64);
    },
    (p) => {
      p.other = marker;
    },
    (p) => {
      p.journal = run(commands);
    },
    (p) => {
      p.journal.events[0].recordedAt = at;
    },
    (p) => {
      p.journal.format = "stable-desk-casebook/2";
    },
  ]) {
    const bad = structuredClone(pack);
    mutation(bad);
    assert.throws(() => roundtrip(bad));
    assert.throws(() => reconcileCase(local, bad, later));
  }
  assert.throws(
    () => parseCasePackage(" ".repeat(MAX_PACKAGE_BYTES + 1)),
    /size/,
  );
  const info = previewCase(local, pack, "2026-11-01T09:00:00.000Z");
  assert.match(info.problem, /ahead/);
  assert.throws(
    () => reconcileCase(local, pack, "2026-11-01T09:00:00.000Z"),
    /ahead/,
  );
  assert.equal(local.events.length, 1);
});

test("the previous application backup and a version-two recipient both forward the same case identity", async () => {
  const raw = await readFile(
    new URL("./compat/casebook-5.0.0.json", import.meta.url),
    "utf8",
  );
  const original = validateBook(raw);
  const oldpack = exportCase(original, "migration-case");
  assert.deepEqual(oldpack.journal, original);
  const received = reconcileCase(run([open(B)], later), oldpack, later);
  const reboot = validateBook(serializeBook(received));
  assert.deepEqual(exportCase(reboot, "migration-case"), oldpack);
  const c = {
    type: "reschedule",
    caseId: "migration-case",
    actor: "Later reviewer",
    owner: "Next shift",
    due: "2026-12-20",
    reason: "Follow up after receiving the case",
  };
  const next = append(reboot, c, later),
    exported = exportCase(next, "migration-case");
  assert.equal(exported.journal.events.at(-1).at, later);
  assert.equal(previewCase(original, exported, later).status, "extend");
  assert.deepEqual(
    exportCase(reconcileCase(original, exported, later), "migration-case"),
    exported,
  );
});

test("at capacity a clean destination can adopt a portable case and a full recipient rejects it atomically", () => {
  const book = run([open()]),
    specimen = "界".repeat(3900);
  let size = Buffer.byteLength(serializeBook(book));
  while (size < MAX_BYTES) {
    const seq = book.events.length + 1,
      command = capture(specimen + seq);
    const e = { seq, at, previous: book.events.at(-1).hash, command };
    const keys = [
      ...new Set([...Object.keys(e), ...Object.keys(command)]),
    ].sort();
    e.hash = createHash("sha256").update(JSON.stringify(e, keys)).digest("hex");
    const next = size + Buffer.byteLength(JSON.stringify(e)) + 1;
    if (next > MAX_BYTES) break;
    book.events.push(e);
    size = next;
  }
  const pack = roundtrip(packed(book));
  assert.ok(size > MAX_BYTES - 12500);
  assert.deepEqual(reconcileCase(emptyBook(), pack, later), book);
  const other = run(
    [open(B), capture(specimen, B), capture(specimen + "2", B)],
    later,
  );
  const initial = serializeBook(other);
  assert.match(previewCase(other, pack, later).problem, /size/);
  assert.throws(() => reconcileCase(other, pack, later), /size/);
  assert.equal(serializeBook(other), initial);
});

test("the standalone verifier compares the supplied files without rewriting either", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stable-case-package-"));
  try {
    const pack = packed(run(commands)),
      file = join(dir, "case.json"),
      dest = join(dir, "local.json");
    const bytes = JSON.stringify(pack);
    await writeFile(file, bytes);
    await writeFile(dest, serializeBook(emptyBook()));
    const verify = (args) =>
      spawnSync(process.execPath, ["scripts/verify-case.mjs", ...args], {
        encoding: "utf8",
      });
    const first = verify([file, "--against", dest]);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(JSON.parse(first.stdout).comparison.status, "new");
    assert.equal(
      JSON.parse(first.stdout).caseDigest,
      pack.journal.events.at(-1).hash,
    );
    assert.equal(await readFile(file, "utf8"), bytes);
    assert.equal(await readFile(dest, "utf8"), serializeBook(emptyBook()));
    assert.equal(verify(["--bad"]).status, 2);
    await writeFile(file, '{"format":"wrong"}');
    assert.equal(verify([file]).status, 1);
    await writeFile(file, Buffer.alloc(MAX_PACKAGE_BYTES + 1));
    assert.match(verify([file]).stderr, /byte limit/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
