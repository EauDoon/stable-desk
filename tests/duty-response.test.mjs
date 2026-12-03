import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  append,
  assess,
  brief,
  dutyRoster,
  emptyBook,
  queue,
  replay,
  transferDuties,
  validateBook,
} from "../src/casebook.js";
import { exportCase, reconcileCase } from "../src/case-package.js";
import { exportDecision } from "../src/decision-packet.js";

const fixture = async (name) =>
  JSON.parse(
    await readFile(new URL(`./compat/${name}`, import.meta.url), "utf8"),
  );
const baseline = await fixture("5.9-duty-handoff.json");
const suffix = await fixture("5.10-duty-transfer-suffix.json");
const original = validateBook(
  JSON.stringify({ ...baseline, events: [...baseline.events, ...suffix] }),
);
const at = "2026-12-26T12:00:00.000Z",
  day = at.slice(0, 10),
  later = "2027-01-12T10:00:00.000Z";
const rows = dutyRoster;
const row = (book, id) => rows(book).find((r) => r.dutyId === id);
const field = (book) => replay(book).find((r) => r.id === "FIELD");
const issue = "SIBLING-1",
  retry = "RETRY-1";
function response(r, outcome = "acknowledged") {
  return {
    type: "respond-duty",
    caseId: r.caseId,
    kind: r.kind,
    dutyId: r.dutyId,
    fromRef: r.fromRef,
    previousResponse: r.response?.tip ?? null,
    outcome,
    actor: r.owner,
    reason: "Synthetic shift note.",
  };
}
function transfer(book, id, owner) {
  const r = row(book, id);
  return transferDuties(
    book,
    r.owner,
    [r.fromRef],
    { owner, actor: "Coordinator", reason: "Shift change." },
    at,
  );
}

test("the raw prior-version transfer has no recipient response; two different replies preserve signed evidence and active obligations", () => {
  assert.equal(
    original.events.at(-1).hash,
    "d6af0cb246e6ef2d7a30ac34800682ca4889b06115c3ff9a98ff6fa0dedbfbc0",
  );
  assert.deepEqual(
    suffix.map((e) => [e.command.caseId, e.command.dutyId, e.command.owner]),
    [
      ["FIELD", retry, "Cover desk"],
      ["PRIVATE", issue, "Cover desk"],
    ],
  );
  assert.equal(row(original, issue).response, null);
  const packet = JSON.stringify(exportDecision(original, "FIELD", 15));
  assert.equal(
    createHash("sha256").update(packet).digest("hex"),
    "6859f08269ada62553d8029ecb295d74baa3908c59dd0ce885dd24900c594cfa",
  );
  const one = append(original, response(row(original, retry)), at);
  assert.deepEqual(exportCase(one, "PRIVATE"), exportCase(original, "PRIVATE"));
  const book = append(
    one,
    {
      ...response(row(one, issue), "needs-cover"),
      reason: "Synthetic cover constraint.",
    },
    at,
  );
  assert.deepEqual(book.events.slice(0, 24), original.events);
  assert.deepEqual(
    [row(book, retry), row(book, issue)].map((r) => [
      r.response.outcome,
      r.owner,
      r.due,
    ]),
    [
      ["acknowledged", "Cover desk", "2026-12-27"],
      ["needs-cover", "Cover desk", "2026-12-28"],
    ],
  );
  assert.ok(
    queue(book, day)
      .find((r) => r.reason.includes("SIBLING-1"))
      .reason.includes("Needs cover"),
  );
  assert.deepEqual(assess(field(book), day), assess(field(one), day));
  assert.equal(field(book).lastBasis, field(original).lastBasis);
  assert.equal(JSON.stringify(exportDecision(book, "FIELD", 15)), packet);
  assert.ok(!brief(book, "FIELD", day).includes("Synthetic cover constraint."));
  assert.deepEqual(rows(validateBook(JSON.stringify(book))), rows(book));
});

test("wrong assignee, pending original assignment, stale receipt, duplicate response, and returned owner are refused without mutation", () => {
  const r = row(original, retry);
  const first = response(r);
  assert.throws(
    () => append(original, { ...first, actor: "Other desk" }, at),
    /assigned recipient/,
  );
  assert.throws(
    () => append(original, response(row(original, "ISSUE-1")), at),
    /no shift handoff/,
  );
  assert.throws(
    () => append(original, { ...first, reason: "" }, at),
    /rationale/,
  );
  assert.throws(
    () => append(original, { ...first, outcome: "close" }, at),
    /Unknown recipient response/,
  );
  const one = append(original, { ...first, actor: "COVER DESK" }, at);
  assert.throws(() => append(one, first, at), /response changed/);
  const second = response(row(one, retry), "needs-cover");
  assert.throws(
    () => append(one, response(row(one, retry)), at),
    /already recorded/,
  );
  const two = append(one, second, at);
  const three = append(two, response(row(two, retry)), at);
  assert.notEqual(row(three, retry).response.tip, row(one, retry).response.tip);
  const frozen = JSON.stringify(three);
  assert.throws(() => append(three, second, at), /response changed/);
  assert.equal(JSON.stringify(three), frozen);
  const returned = transfer(
    transfer(three, retry, "Relief"),
    retry,
    "Cover desk",
  );
  assert.equal(row(returned, retry).response, null);
  assert.throws(
    () => append(returned, first, at),
    /assignment or source changed/,
  );
  assert.equal(field(returned).dutyResponses.length, 3);
});

test("new source editions, retired retries and closed escalations cannot inherit or acquire the prior receipt", () => {
  const r = row(original, issue);
  const accepted = append(original, response(r), at);
  const replaced = append(
    accepted,
    {
      type: "replace",
      caseId: "PRIVATE",
      sourceId: r.sourceId,
      source: {
        ...r.source,
        id: "SIBLING2",
        url: "https://standin.example/next",
      },
      actor: "Edition reviewer",
      reason: "New source edition.",
    },
    at,
  );
  assert.equal(row(replaced, issue).sourceId, "SIBLING2");
  assert.equal(row(replaced, issue).response, null);
  assert.throws(
    () => append(replaced, response(r, "needs-cover"), at),
    /assignment or source changed/,
  );
  const next = append(
    replaced,
    response(row(replaced, issue), "needs-cover"),
    at,
  );
  const history = replay(next).find((i) => i.id === "PRIVATE").dutyResponses;
  assert.deepEqual(
    history.map((o) => [o.sourceId, o.outcome]),
    [
      ["SIBLING", "acknowledged"],
      ["SIBLING2", "needs-cover"],
    ],
  );
  assert.throws(
    () =>
      append(
        next,
        {
          type: "resolve",
          caseId: "PRIVATE",
          issueId: issue,
          actor: "Reader",
          reason: "Checked.",
        },
        at,
      ),
    /follow-up evidence/,
  );
  const checked = append(
    next,
    {
      ...original.events[2].command,
      caseId: "PRIVATE",
      sourceId: "SIBLING2",
      observed: day,
    },
    at,
  );
  const closed = append(
    checked,
    {
      type: "resolve",
      caseId: "PRIVATE",
      issueId: issue,
      actor: "Reader",
      reason: "Checked.",
    },
    at,
  );
  assert.throws(
    () => append(closed, response(row(next, issue)), at),
    /No open duty/,
  );
  const superseded = append(
    next,
    { ...original.events[18].command, attemptId: "NEW-RETRY" },
    at,
  );
  assert.throws(
    () => append(superseded, response(row(next, retry)), at),
    /No open duty/,
  );
  assert.equal(row(superseded, "NEW-RETRY").transferred, false);
});

test("late, interleaved scoped import retains the portable response predecessor and its original review time", () => {
  const origin = append(
    original,
    response(row(original, retry), "needs-cover"),
    at,
  );
  const pkg = exportCase(origin, "FIELD");
  assert.ok(!JSON.stringify(pkg).includes("SIBLING-1"));
  const sibling = append(
    emptyBook(),
    { ...original.events[1].command, caseId: "LOCAL", due: "2027-02-01" },
    later,
  );
  const local = validateBook(
    JSON.stringify(reconcileCase(sibling, pkg, later)),
  );
  assert.deepEqual(exportCase(local, "FIELD"), pkg);
  assert.equal(row(local, retry).response.tip, row(origin, retry).response.tip);
  assert.equal(row(local, retry).response.at, at);
  const updated = append(local, response(row(origin, retry)), later);
  const next = exportCase(updated, "FIELD");
  assert.deepEqual(
    exportCase(reconcileCase(emptyBook(), next, later), "FIELD"),
    next,
  );
  assert.deepEqual(exportCase(updated, "LOCAL"), exportCase(sibling, "LOCAL"));
});
