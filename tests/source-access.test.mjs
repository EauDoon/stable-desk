import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  append,
  assess,
  brief,
  emptyBook,
  openAccess,
  queue,
  replay,
  validateBook,
} from "../src/casebook.js";
import {
  exportCase,
  inspectCase,
  previewCase,
  reconcileCase,
  parseCasePackage,
} from "../src/case-package.js";
import { exportDecision, inspectDecision } from "../src/decision-packet.js";
const raw = await readFile(
    new URL("./compat/5.6-access-casebook.json", import.meta.url),
    "utf8",
  ),
  b = JSON.parse(raw),
  at = "2026-11-27T10:30:00.000Z",
  late = "2026-12-15T11:00:00.000Z",
  day = at.slice(0, 10);
const first = {
  type: "access-failure",
  caseId: "FIELD",
  sourceId: "MANUAL",
  attemptId: "M-1",
  actor: "Duty reader",
  kind: "restricted",
  owner: "Retry owner",
  due: "2026-11-30",
  reason: "The synthetic manual required access.",
};
const next = {
  ...first,
  attemptId: "M-2",
  kind: "unavailable",
  owner: "Next owner",
  due: "2026-12-02",
  reason: "A new check returned the fixture's maintenance page.",
};
const add = (book, cmd, ts = at) => append(book, cmd, ts);
const field = (book, through = book.events.length) =>
  replay(book, through).find((c) => c.id === "FIELD");
const opinion = (book, on = day) => assess(field(book), on);
const tasks = (book, on = day) =>
  queue(book, on).filter((q) => q.kind === "access-retry");
const observe = (src, over = {}) => ({
  ...b.events[src === "MANUAL" ? 6 : 3].command,
  observed: day,
  actor: "Access reader",
  ...over,
});
const signed = JSON.stringify(exportDecision(b, "FIELD", 9));
const verdict = b.events[8].command;

test("5.6 oracle retains the signed passage; failure records the access state separately", () => {
  assert.equal(
    createHash("sha256").update(raw).digest("hex"),
    "30687692530b1c1db749df01dad519ec1c3c8d32ecd7a72d0deed4ead4bdad79",
  );
  assert.deepEqual(field(b).decisions.at(-1).basis, [
    { sourceId: "MANUAL", seq: 7 },
    { sourceId: "ANNEX", seq: 4 },
  ]);
  assert.equal(opinion(b).status, "current");
  const failed = add(b, first),
    state = opinion(failed);
  assert.equal(state.status, "reopened");
  assert.equal(state.coverage[0].condition, "access-failed");
  assert.equal(state.coverage[0].contentCondition, "supports");
  assert.equal(state.coverage[0].latest.seq, 7);
  assert.equal(state.coverage[0].access.attemptId, "M-1");
  assert.equal(field(failed).captures.length, field(b).captures.length);
  assert.equal(JSON.stringify(exportDecision(failed, "FIELD", 9)), signed);
  assert.throws(() => add(failed, verdict), /access-failed/);
  assert.equal(openAccess(field(failed, 9), "MANUAL"), null);
  const held = add(failed, {
    ...verdict,
    disposition: "hold",
    reason: "Manual access is pending.",
  });
  const report = inspectDecision(exportDecision(held, "FIELD", 11));
  assert.equal(report.decision.status, "held");
  assert.equal(report.decision.basis[0].access.reason, first.reason);
  assert.equal(
    report.decision.basis[0].capture.excerpt,
    b.events[6].command.excerpt,
  );
  assert.equal(report.decision.basis[1].access, undefined);
  assert.ok(
    report.decision.blockers.some((k) => k.includes("MANUAL: access-failed")),
  );
  const packet = JSON.parse(signed);
  assert.equal(inspectDecision(packet).decision.basis[0].access, undefined);
  assert.deepEqual(held.events.slice(0, 9), b.events);
});

test("only a fresh explicit retry on the latest attempt and same source restores access", () => {
  const f1 = add(b, first),
    f2 = add(f1, next);
  assert.equal(field(f2).accessAttempts[0].supersededBy, next.attemptId);
  assert.deepEqual(
    tasks(f2).map((q) => [q.sourceId, q.attemptId, q.owner, q.due]),
    [["MANUAL", "M-2", "Next owner", "2026-12-02"]],
  );
  const ordinary = add(
    f2,
    observe("MANUAL", { excerpt: "Unlinked archive observation." }),
  );
  const different = add(ordinary, observe("ANNEX"));
  assert.equal(openAccess(field(different), "MANUAL").attemptId, "M-2");
  for (const bad of [
    observe("ANNEX", { retryOf: "M-2" }),
    observe("MANUAL", { retryOf: "M-1" }),
    observe("MANUAL", { retryOf: "bogus" }),
    observe("MANUAL", { retryOf: null }),
    observe("MANUAL", { retryOf: "M-2", observed: "2026-11-26" }),
  ])
    assert.throws(() => add(different, bad));
  assert.throws(
    () =>
      add(
        different,
        observe("MANUAL", { retryOf: "M-2" }),
        "2027-02-02T12:00:00.000Z",
      ),
    /fresh observation/,
  );
  const restored = add(
    different,
    observe("MANUAL", {
      retryOf: "M-2",
      excerpt: "The corrected section removes the duty.",
      stance: "contradicts",
    }),
  );
  assert.equal(openAccess(field(restored), "MANUAL"), null);
  assert.equal(tasks(restored).length, 0);
  assert.equal(opinion(restored).coverage[0].condition, "contradicts");
  assert.equal(
    field(restored).accessAttempts[1].recovery.seq,
    restored.events.length,
  );
  assert.throws(() => add(restored, verdict), /contradicts/);
  assert.throws(
    () => add(restored, observe("MANUAL", { retryOf: "M-2" })),
    /current failed attempt/,
  );
  const reread = add(
    restored,
    observe("MANUAL", {
      excerpt: "Independent corrected fixture supports the duty.",
    }),
  );
  assert.equal(opinion(reread).status, "reopened");
  assert.equal(opinion(add(reread, verdict)).status, "current");
  assert.match(brief(restored, "FIELD", day), /Superseded by attempt M-2/);
  assert.match(brief(restored, "FIELD", day), /Access restored by capture #/);
});

test("a same-day identical passage can explicitly verify a retry while ordinary duplicate checks still apply", () => {
  const observed = add(b, observe("MANUAL")),
    failed = add(observed, first);
  assert.throws(() => add(failed, observe("MANUAL")), /duplicates/);
  const recovered = add(
    failed,
    observe("MANUAL", { retryOf: first.attemptId }),
  );
  assert.equal(tasks(recovered).length, 0);
  assert.equal(opinion(recovered).status, "reopened");
  assert.equal(opinion(add(recovered, verdict)).status, "current");
  assert.throws(() => add(recovered, first), /already exists/);
});

test("retiring an inaccessible edition preserves its history without assigning its failure to a successor", () => {
  const failed = add(b, first);
  const nextSource = {
    ...b.events[0].command.sources[0],
    id: "NEW",
    url: "https://manual.example/next",
  };
  const replaced = add(failed, {
    type: "replace",
    caseId: "FIELD",
    sourceId: "MANUAL",
    source: nextSource,
    actor: "Scope editor",
    reason: "A separately identified edition supersedes this URL.",
  });
  assert.equal(tasks(replaced).length, 0);
  assert.equal(
    opinion(replaced).coverage.find((r) => r.source.id === "NEW").condition,
    "missing",
  );
  assert.equal(field(replaced).accessAttempts[0].retiredBy.sourceId, "NEW");
  assert.equal(openAccess(field(replaced), "MANUAL"), null);
  assert.throws(
    () => add(replaced, observe("MANUAL", { retryOf: "M-1" })),
    /outside the case/,
  );
  assert.throws(
    () => add(replaced, observe("NEW", { sourceId: "NEW", retryOf: "M-1" })),
    /current failed attempt/,
  );
  const fresh = add(replaced, {
    ...first,
    sourceId: "NEW",
    attemptId: "NEW-1",
  });
  assert.equal(openAccess(field(fresh), "NEW").attemptId, "NEW-1");
  assert.equal(openAccess(field(fresh, 10), "MANUAL").attemptId, "M-1");
  assert.match(
    brief(fresh, "FIELD", day),
    /Source retired at #10; successor NEW/,
  );
});

test("late interleaved receipt preserves original check times, signed cutoff, scope and open work on restore", () => {
  const opened = add(add(b, first), next),
    pack = exportCase(opened, "FIELD"),
    outgoing = JSON.stringify(pack);
  assert.ok(!outgoing.includes("Unrelated fixture case"));
  assert.equal(inspectCase(pack).pendingAccess, 1);
  const originalSibling = append(
    emptyBook(),
    { ...b.events[1].command, caseId: "RECEIVER", title: "Receiver only" },
    at,
  );
  assert.equal(previewCase(originalSibling, pack, late).pendingAccess, 1);
  const received = validateBook(
    JSON.stringify(
      reconcileCase(originalSibling, parseCasePackage(outgoing), late),
    ),
  );
  assert.deepEqual(exportCase(received, "FIELD"), pack);
  assert.equal(openAccess(field(received), "MANUAL").at, at);
  const remoteSign = received.events.findLast(
    (e) => e.command.type === "decide",
  );
  assert.equal(
    JSON.stringify(exportDecision(received, "FIELD", remoteSign.seq)),
    signed,
  );
  assert.equal(tasks(received, late.slice(0, 10))[0].priority, 2);
  const checked = add(
    received,
    observe("MANUAL", { observed: late.slice(0, 10), retryOf: "M-2" }),
    late,
  );
  const transfer = exportCase(checked, "FIELD"),
    copy = reconcileCase(emptyBook(), transfer, late);
  assert.deepEqual(exportCase(copy, "FIELD"), transfer);
  assert.equal(tasks(copy).length, 0);
  assert.equal(field(copy).accessAttempts[1].recovery.at, late);
  assert.throws(
    () =>
      add(opened, { ...next, attemptId: "M-3" }, "2026-11-26T09:00:00.000Z"),
    /Clock precedes/,
  );
  for (const edit of [
    { attemptId: "" },
    { kind: "success" },
    { owner: "" },
    { due: "2026-11-26" },
    { reason: "" },
    { sourceId: "FOREIGN" },
    { attemptedAt: "2026-01-01T00:00:00.000Z" },
  ])
    assert.throws(() => add(b, { ...first, ...edit }));
  assert.equal(JSON.stringify(b), raw);
});

test("two inaccessible editions retain separate retry owners and independently restore", () => {
  const both = add(add(b, first), {
    ...first,
    sourceId: "ANNEX",
    attemptId: "A-1",
    owner: "Annex desk",
  });
  assert.deepEqual(
    tasks(both)
      .map((row) => row.attemptId)
      .sort(),
    ["A-1", "M-1"],
  );
  assert.equal(inspectCase(exportCase(both, "FIELD")).pendingAccess, 2);
  const settled = add(both, observe("ANNEX", { retryOf: "A-1" }));
  assert.deepEqual(
    tasks(settled).map((row) => row.attemptId),
    ["M-1"],
  );
  assert.equal(
    opinion(settled).coverage.find((row) => row.source.id === "ANNEX")
      .condition,
    "supports",
  );
  assert.throws(() => add(settled, verdict), /access-failed/);
  const altered = structuredClone(settled);
  altered.events.at(-1).command.retryOf = "M-1";
  assert.throws(() => validateBook(JSON.stringify(altered)));
  const forwarded = exportCase(settled, "FIELD");
  assert.equal(inspectCase(forwarded).pendingAccess, 1);
});
