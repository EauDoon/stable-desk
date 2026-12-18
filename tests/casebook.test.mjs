import test from "node:test";
import { restorePlan } from "../src/casebook-store.js";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  append,
  assess,
  brief,
  changes,
  emptyBook,
  MAX_BYTES,
  queue,
  replay,
  serializeBook,
  validateBook,
} from "../src/casebook.js";

const at = "2026-11-30T12:00:00.000Z";
const on = at.slice(0, 10);
const sources = ["alpha", "beta"].map((id) => ({
  id,
  title: id + " synthetic manual",
  publisher: id,
  url: "https://" + id + ".example/reference",
}));
const intake = {
  type: "open",
  caseId: "case-a",
  actor: "Lead",
  owner: "Lead",
  title: "Fixture policy review",
  question: "Do both fixture manuals cover section A?",
  due: "2026-12-10",
  maxAge: 10,
  minPublishers: 2,
  sources,
};
const capture = (sourceId, rest = {}) => ({
  type: "capture",
  caseId: "case-a",
  actor: "Collector",
  sourceId,
  observed: on,
  locator: "§1",
  excerpt: "Synthetic section A",
  stance: "supports",
  ...rest,
});
const escalation = {
  type: "escalate",
  caseId: "case-a",
  actor: "Raised By",
  issueId: "issue-a",
  sourceId: "alpha",
  reason: "Check fixture revision",
  severity: "critical",
  owner: "Duty reviewer",
  due: on,
};
const resolve = {
  type: "resolve",
  caseId: "case-a",
  actor: "Closer",
  issueId: "issue-a",
  reason: "Compared the new fixture section.",
};
const verdict = {
  type: "decide",
  caseId: "case-a",
  actor: "Reviewer",
  disposition: "accept",
  reason: "Checked the required independent fixture sources.",
};
const run = (...commands) =>
  commands.reduce((b, c) => append(b, c, at), emptyBook());
const current = (book) => replay(book)[0];

test("restore previews distinguish extensions, identical journals, older backups and branches", () => {
  const first = run(intake);
  const next = run(intake, capture("alpha"));
  const branch = run(intake, capture("beta"));
  assert.equal(restorePlan(first, next).allowed, true);
  assert.match(restorePlan(first, next).message, /add 1 new event/);
  assert.match(restorePlan(next, next).message, /no new events/);
  assert.equal(restorePlan(next, first).allowed, false);
  assert.match(restorePlan(next, first).message, /ends before local event #2/);
  assert.equal(restorePlan(next, branch).allowed, false);
  assert.match(restorePlan(next, branch).message, /differ at event #2/);
});

test("case intake commits the review question, deadline, sources and acceptance policy", () => {
  const book = run(intake);
  assert.equal(current(book).question, intake.question);
  assert.equal(current(book).minPublishers, 2);
  for (const bad of [
    { due: "2026-11-20" },
    { due: "2026-11-31" },
    { minPublishers: 3 },
    { sources: [sources[0], sources[0]] },
    { sources: [sources[0], { ...sources[1], publisher: " ALPHA ".trim() }] },
    {
      sources: [
        sources[0],
        { ...sources[1], url: "https://www.alpha.example/elsewhere" },
      ],
    },
  ])
    assert.throws(() => run({ ...intake, ...bad }));
  assert.throws(() => run(intake, intake), /exists/);
  const single = run(
    { ...intake, minPublishers: 1, sources: [sources[0]] },
    capture("alpha"),
    verdict,
  );
  assert.equal(assess(current(single), on).status, "current");
});

test("manual evidence is attributable, chronologically ordered and pinned to scoped sources", () => {
  const book = run(
    intake,
    capture("alpha", { observed: "2026-11-28" }),
    capture("alpha"),
  );
  assert.deepEqual(
    current(book).captures.map((c) => [c.seq, c.actor, c.locator, c.observed]),
    [
      [2, "Collector", "§1", "2026-11-28"],
      [3, "Collector", "§1", on],
    ],
  );
  assert.throws(
    () => append(book, capture("beta", { observed: "2026-12-01" }), at),
    /future/,
  );
  assert.throws(
    () => append(book, capture("alpha", { observed: "2026-11-29" }), at),
    /predates/,
  );
  assert.throws(() => append(book, capture("alpha"), at), /duplicates/);
  assert.throws(() => append(book, capture("gamma"), at), /outside/);
});

test("source revisions expose precise old and new values for the changed fields", () => {
  const book = run(
    intake,
    capture("alpha"),
    capture("beta"),
    capture("alpha", { stance: "contradicts", excerpt: "Revised A" }),
  );
  const [delta] = changes(current(book), "alpha");
  assert.deepEqual(delta.fields, ["excerpt", "stance"]);
  assert.equal(delta.before.seq, 2);
  assert.equal(delta.after.seq, 4);
  assert.deepEqual(changes(current(book), "beta"), []);
});

test("freshness and uncertainty are evaluated at the stated UTC date", () => {
  const book = run(intake, capture("alpha", { observed: "2026-11-20" }));
  assert.deepEqual(
    assess(current(book), on).coverage.map((r) => r.condition),
    ["supports", "missing"],
  );
  assert.equal(
    assess(current(book), "2026-12-01").coverage[0].condition,
    "stale",
  );
  assert.throws(() => append(book, verdict, at), /missing/);
  for (const stance of ["contradicts", "unclear"])
    assert.throws(
      () => append(append(book, capture("beta", { stance }), at), verdict, at),
      new RegExp(stance),
    );
});

test("escalations record routing and block acceptance until closed against fresh follow-up", () => {
  const book = run(intake, capture("alpha"), capture("beta"), escalation);
  const [assigned] = current(book).issues;
  assert.deepEqual(
    [assigned.owner, assigned.due, assigned.severity],
    ["Duty reviewer", on, "critical"],
  );
  assert.throws(() => append(book, verdict, at), /Open escalation/);
  assert.throws(() => append(book, resolve, at), /follow-up evidence/);
  const other = append(
    book,
    capture("beta", { excerpt: "Unrelated follow-up" }),
    at,
  );
  assert.throws(() => append(other, resolve, at), /follow-up evidence/);
  const followed = append(
    book,
    capture("alpha", { excerpt: "Follow-up fixture" }),
    at,
  );
  assert.throws(
    () => append(followed, { ...resolve, actor: "RAISED   BY" }, at),
    /other than the escalator/,
  );
  const closed = append(followed, resolve, at);
  assert.equal(current(closed).issues[0].resolution.evidenceSeq, 5);
  assert.throws(() => append(closed, resolve, at), /No open escalation/);
  assert.equal(
    assess(current(append(closed, verdict, at)), on).status,
    "current",
  );
});

test("an older observation entered after escalation cannot stand in for a new observation", () => {
  const book = run(
    intake,
    escalation,
    capture("alpha", { observed: "2026-11-28" }),
  );
  assert.throws(() => append(book, resolve, at), /follow-up evidence/);
});

test("independent signoff pins a revision basis; stale and changed findings reopen", () => {
  const book = run(intake, capture("alpha"), capture("beta"));
  for (const actor of ["lead", "COLLECTOR"])
    assert.throws(
      () => append(book, { ...verdict, actor }, at),
      /other than the case owner/,
    );
  const decided = append(book, verdict, at);
  assert.deepEqual(current(decided).decisions[0].basis, [
    { sourceId: "alpha", seq: 2 },
    { sourceId: "beta", seq: 3 },
  ]);
  assert.equal(assess(current(decided), on).status, "current");
  assert.equal(assess(current(decided), "2026-12-11").status, "reopened");
  const changed = append(
    decided,
    capture("alpha", { stance: "contradicts" }),
    at,
  );
  assert.equal(assess(current(changed), on).status, "reopened");
  const held = append(changed, { ...verdict, disposition: "hold" }, at);
  assert.equal(assess(current(held), on).status, "held");
  assert.match(current(held).decisions.at(-1).blockers.join(), /contradicts/);
});

test("replaying a selected event presents exactly what was available at that point", () => {
  const book = run(
    intake,
    capture("alpha"),
    capture("beta"),
    verdict,
    escalation,
  );
  assert.equal(replay(book, 0).length, 0);
  assert.equal(replay(book, 2)[0].captures.length, 1);
  assert.equal(assess(replay(book, 4)[0], on).status, "current");
  assert.equal(replay(book)[0].issues.length, 1);
  assert.throws(() => replay(book, 6), /historical/);
});

test("cross-case queue prioritizes escalation severity and outstanding review deadlines", () => {
  const book = run(
    intake,
    capture("alpha"),
    capture("beta"),
    verdict,
    { ...intake, caseId: "case-b", due: on },
    { ...escalation, caseId: "case-b" },
    { ...intake, caseId: "case-c" },
  );
  const rows = queue(book, on);
  assert.deepEqual(
    rows.map((r) => [r.caseId, r.owner]),
    [
      ["case-b", "Duty reviewer"],
      ["case-b", "Lead"],
      ["case-c", "Lead"],
    ],
  );
  assert.match(rows[0].reason, /critical/);
});

test("handover cites source locators, dated evidence, decision basis and escalation closure", () => {
  const book = run(
    intake,
    escalation,
    capture("alpha"),
    resolve,
    capture("beta"),
    verdict,
  );
  const report = brief(book, "case-a", on);
  for (const portion of [
    sources[0].url,
    "§1",
    "observed 2026-11-30",
    "Resolved by Closer against evidence #3",
    "alpha@3, beta@5",
    "Reviewer",
    "case-a",
    book.events.at(-1).hash,
  ])
    assert.ok(report.includes(portion), portion);
  assert.throws(() => brief(book, "missing", on), /Unknown case/);
});

test("portable backups validate shape, sequence, digest, transition rules and byte bounds", () => {
  const book = run(intake, capture("alpha"));
  assert.deepEqual(validateBook(JSON.stringify(book)), book);
  for (const edit of [
    (b) => {
      b.events[0].command.title = "Changed";
    },
    (b) => {
      b.events[1].command.extra = 3;
    },
    (b) => {
      b.events.reverse();
    },
    (b) => {
      b.format = "other";
    },
    (b) => {
      b.events[1].command.sourceId = "wrong";
    },
    (b) => {
      b.events[1].at = "n/a";
    },
  ]) {
    const bad = structuredClone(book);
    edit(bad);
    assert.throws(() => validateBook(JSON.stringify(bad)));
  }
  assert.throws(() => validateBook(" ".repeat(MAX_BYTES + 1)), /size/);
  assert.throws(
    () => append(book, capture("beta"), "2026-11-30T10:00:00.000Z"),
    /Clock/,
  );
  for (const url of [
    "javascript:hello",
    "http://example.test",
    "https://user@example.test",
  ])
    assert.throws(
      () => run({ ...intake, sources: [sources[0], { ...sources[1], url }] }),
      /HTTPS/,
    );
});

test("an attributable handoff replaces the deadline in the queue and reopens an earlier decision", () => {
  const book = run(intake, capture("alpha"), capture("beta"), verdict);
  const command = {
    type: "reschedule",
    caseId: intake.caseId,
    owner: "Next shift",
    due: "2026-12-15",
    actor: "Lead",
    reason: "Assign the next fixture review.",
  };
  const handed = append(book, command, at);
  assert.equal(assess(current(handed), on).status, "reopened");
  assert.deepEqual(
    queue(handed, on).map((r) => [r.owner, r.due]),
    [["Next shift", "2026-12-15"]],
  );
  assert.equal(replay(handed, 4)[0].owner, "Lead");
  assert.equal(current(handed).assignments[0].previousDue, intake.due);
  assert.match(brief(handed, intake.caseId, on), /Next shift/);
  assert.throws(() => append(handed, command, at), /Change the owner/);
});

test("the downloadable serialization restores at the two-MiB UTF-8 boundary", () => {
  // Build a large journal in linear time. This independent digest builder
  // produces the same canonical bytes for a flat capture command envelope.
  const book = run(intake);
  const excerpt = "界".repeat(3900);
  let bytes = Buffer.byteLength(serializeBook(book));
  while (bytes < MAX_BYTES) {
    const previous = book.events.at(-1);
    const seq = previous.seq + 1;
    const command = capture("alpha", { excerpt: excerpt + seq });
    const event = { seq, at, previous: previous.hash, command };
    const keys = [
      ...new Set([...Object.keys(event), ...Object.keys(command)]),
    ].sort();
    event.hash = createHash("sha256")
      .update(JSON.stringify(event, keys))
      .digest("hex");
    const nextSize = bytes + Buffer.byteLength(JSON.stringify(event)) + 1;
    if (nextSize > MAX_BYTES) break;
    book.events.push(event);
    bytes = nextSize;
  }
  assert.ok(bytes > MAX_BYTES - 13_000);
  assert.ok(Buffer.byteLength(JSON.stringify(book, null, 2)) > MAX_BYTES);
  assert.equal(
    validateBook(serializeBook(book)).events.at(-1).hash,
    book.events.at(-1).hash,
  );
  assert.throws(
    () => append(book, capture("alpha", { excerpt: excerpt + "next" }), at),
    /size limit/,
  );
});

const successor = (oldId = "alpha", nextId = "new-alpha") => ({
  type: "replace",
  caseId: intake.caseId,
  actor: "Scope editor",
  sourceId: oldId,
  source: {
    id: nextId,
    title: "Successor " + nextId,
    publisher: "alpha",
    url: "https://alpha.example/" + nextId,
  },
  reason: "The publisher moved this fixture to a new source document.",
});

test("replacement preserves the original decision and starts a missing evidence requirement for its successor", () => {
  const original = run(intake, capture("alpha"), capture("beta"), verdict);
  const originalBytes = serializeBook(original);
  const changed = append(original, successor(), at);
  assert.equal(serializeBook(original), originalBytes);
  const before = replay(changed, 4)[0],
    after = current(changed);
  assert.equal(before.sources[0].url, sources[0].url);
  assert.deepEqual(before.replacements, []);
  assert.deepEqual(after.replacements[0].previousSource, sources[0]);
  assert.deepEqual(after.decisions[0].basis, before.decisions[0].basis);
  assert.equal(assess(before, on).status, "current");
  assert.equal(assess(after, on).status, "reopened");
  assert.deepEqual(
    assess(after, on).coverage.map((r) => [r.source.id, r.condition]),
    [
      ["new-alpha", "missing"],
      ["beta", "supports"],
    ],
  );
  assert.throws(() => append(changed, verdict, at), /missing/);
  assert.throws(() => append(changed, capture("alpha"), at), /outside/);
  assert.throws(() => append(changed, escalation, at), /outside/);
  const recaptured = append(changed, capture("new-alpha"), at);
  const reaccepted = append(recaptured, verdict, at);
  assert.deepEqual(
    current(reaccepted).decisions.map((d) => d.basis[0].sourceId),
    ["alpha", "new-alpha"],
  );
  assert.equal(assess(current(reaccepted), on).status, "current");
});

test("multi-hop succession moves open escalations and requires follow-up dated after the latest transfer", () => {
  const start = run(
    intake,
    escalation,
    capture("alpha"),
    successor(),
    capture("new-alpha"),
  );
  const later = "2026-12-01T10:00:00.000Z";
  const next = append(start, successor("new-alpha", "third"), later);
  const restored = validateBook(serializeBook(next));
  const issue = current(restored).issues[0];
  assert.equal(issue.sourceId, "alpha");
  assert.equal(issue.currentSourceId, "third");
  assert.equal(issue.followUpFrom.seq, 6);
  assert.deepEqual(
    current(restored).replacements.map((r) => r.transferredIssues),
    [["issue-a"], ["issue-a"]],
  );
  assert.equal(replay(restored, 5)[0].issues[0].currentSourceId, "new-alpha");
  assert.match(queue(restored, "2026-12-01")[0].reason, /third/);
  assert.throws(() => append(restored, resolve, later), /follow-up/);
  const oldObserved = append(restored, capture("third"), later);
  assert.throws(() => append(oldObserved, resolve, later), /follow-up/);
  const fresh = append(
    oldObserved,
    capture("third", { observed: "2026-12-01", locator: "Successor appendix" }),
    later,
  );
  assert.throws(
    () => append(fresh, { ...resolve, actor: "Raised By" }, later),
    /other than the escalator/,
  );
  const closed = append(fresh, resolve, later);
  assert.equal(current(closed).issues[0].resolution.evidenceSeq, 8);
  assert.match(
    brief(closed, intake.caseId, "2026-12-01"),
    /Follow-up source: third/,
  );
  assert.match(
    brief(closed, intake.caseId, "2026-12-01"),
    /Successor appendix/,
  );
});

test("closed escalations remain attached to their actual document and capture", () => {
  const base = run(intake, escalation, capture("alpha"), resolve, successor());
  const item = current(base);
  assert.deepEqual(item.replacements[0].transferredIssues, []);
  assert.equal(item.issues[0].currentSourceId, "alpha");
  assert.equal(item.issues[0].resolution.evidenceSeq, 3);
  assert.match(
    brief(base, intake.caseId, on),
    /#3 · alpha · alpha · alpha synthetic manual/,
  );
});

test("a replacement cannot alias an active or historical ID or weaken the case's evidence policy", () => {
  const base = run(intake, successor());
  const next = successor("new-alpha", "following");
  for (const [override, pattern] of [
    [{ id: "alpha" }, /Retired IDs/],
    [{ id: "beta" }, /Duplicate source ID/],
    [
      { url: "https://alpha.example/new-alpha#section" },
      /different source URL/,
    ],
    [{ url: sources[1].url }, /Duplicate source ID or URL/],
    [{ publisher: "beta" }, /publisher and host minimum/],
    [{ url: "https://beta.example/new" }, /publisher and host minimum/],
    [{ url: "https://user@other.example/next" }, /without credentials/],
    [{ url: "http://other.example/next" }, /HTTPS/],
  ])
    assert.throws(
      () =>
        append(base, { ...next, source: { ...next.source, ...override } }, at),
      pattern,
    );
  assert.throws(
    () => append(base, { ...next, sourceId: "alpha" }, at),
    /outside/,
  );
  assert.throws(() => append(base, { ...next, reason: "" }, at), /rationale/);
  // A documented return to an earlier URL uses a fresh identity and fresh evidence.
  const returned = append(
    base,
    { ...next, source: { ...sources[0], id: "following" } },
    at,
  );
  assert.equal(assess(current(returned), on).coverage[0].latest, null);
});

test("handover includes the original passage actually signed after a revision or a replacement", () => {
  const original = run(
    intake,
    capture("alpha", { excerpt: "First signed exact passage." }),
    capture("beta"),
    verdict,
  );
  const revised = append(
    original,
    capture("alpha", { excerpt: "Current different passage." }),
    at,
  );
  for (const book of [revised, append(revised, successor(), at)]) {
    const report = brief(book, intake.caseId, on);
    assert.match(report, /First signed exact passage\./);
    assert.match(
      report,
      /#2 · alpha · alpha · alpha synthetic manual · https:\/\/alpha\.example\/reference/,
    );
    assert.match(report, /alpha@2, beta@3/);
  }
});

test("an original 5.0 backup extends without rewriting bytes or event hashes", async () => {
  const { readFile } = await import("node:fs/promises");
  const fixture = JSON.parse(
    await readFile(
      new URL("./compat/casebook-5.0.0.json", import.meta.url),
      "utf8",
    ),
  );
  const book = validateBook(JSON.stringify(fixture));
  const extended = append(
    book,
    { ...successor("original-record", "successor"), caseId: "migration-case" },
    at,
  );
  assert.deepEqual(extended.events.slice(0, 3), fixture.events);
  assert.equal(extended.events[3].previous, fixture.events[2].hash);
  assert.equal(assess(replay(extended, 3)[0], on).status, "current");
  assert.equal(assess(current(extended), on).status, "reopened");
  const tampered = structuredClone(extended);
  tampered.events[3].command.source.title = "Different successor";
  assert.throws(() => validateBook(serializeBook(tampered)), /digest/);
});
