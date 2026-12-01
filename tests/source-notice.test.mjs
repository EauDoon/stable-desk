import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  append,
  appendCommands,
  assess,
  emptyBook,
  queue,
  replay,
  validateBook,
} from "../src/casebook.js";
import {
  exportCase,
  parseCasePackage,
  reconcileCase,
} from "../src/case-package.js";
import { exportDecision, inspectDecision } from "../src/decision-packet.js";
import { fileNotice, previewNotice } from "../src/source-notice.js";

const raw = await readFile(
  new URL("./compat/5.5-source-notice.json", import.meta.url),
  "utf8",
);
const baseline = JSON.parse(raw);
const document = "https://fixture.example/operating-rules?edition=2";
const notice = { url: document, reference: "CORR-17" };
const at = "2026-11-27T12:00:00.000Z",
  on = at.slice(0, 10);
const details = {
  actor: "Notice analyst",
  reason: "Read the corrected appendix against the signed edition.",
  severity: "high",
  due: "2026-12-03",
};
const preview = (b, n = notice) => previewNotice(b, n, on);
const apply = (b, ids, n = notice, d = details) => fileNotice(b, n, ids, d, at);
const item = (b, id) => replay(b).find((c) => c.id === id);

test("raw source and decision oracle distinguishes active scope, later captures and earlier citations", () => {
  assert.equal(
    createHash("sha256").update(raw).digest("hex"),
    "2dca8f213e5647447d36bea558df59cd514e7262554871d881888698e1cd9eb7",
  );
  const { matches, document: normalized } = preview(baseline, {
    ...notice,
    url: "https://FIXTURE.example:443/operating-rules?edition=2#appendix",
  });
  assert.equal(normalized, document);
  // Positions verified directly in the 5.5 fixture; no production matching logic here.
  assert.deepEqual(
    matches.map((r) => [
      r.caseId,
      r.role,
      r.source.id,
      r.latestCapture.seq,
      r.decision.seq,
      r.decision.basisCapture.seq,
      r.decision.isLatest,
      r.successor?.id ?? null,
    ]),
    [
      ["A", "active", "SRC-A", 19, 11, 6, true, null],
      ["B", "active", "SRC-B", 7, 12, 7, true, null],
      ["C", "retired", "SRC-C", 8, 13, 8, false, "C-NEXT"],
    ],
  );
  assert.ok(matches.every((r) => r.noticeState === "unfiled"));
  assert.deepEqual(
    preview(baseline, {
      ...notice,
      url: document.replace("edition=2", "edition=3"),
    }).matches.map((r) => r.caseId),
    ["E"],
  );
  assert.equal(
    preview(baseline, { ...notice, url: document + "&tracking=1" }).matches
      .length,
    0,
  );
  assert.equal(assess(item(baseline, "B"), on).status, "current");
  assert.equal(assess(item(baseline, "C"), on).status, "current");
  assert.equal(JSON.stringify(baseline), raw);
});

test("partial selection, duplicate delivery, compatible full restore, independent case closure and new notice", () => {
  const before = JSON.stringify(exportDecision(baseline, "B", 12));
  const first = apply(baseline, ["B"]),
    both = apply(first, ["A", "B"]);
  assert.deepEqual(
    both.events
      .slice(19)
      .map((e) => [
        e.command.type,
        e.command.caseId,
        e.command.sourceId,
        e.command.owner,
        e.command.reason,
      ]),
    [
      [
        "escalate",
        "B",
        "SRC-B",
        "Owner B",
        "Source notice CORR-17\n" + details.reason,
      ],
      [
        "escalate",
        "A",
        "SRC-A",
        "Owner A",
        "Source notice CORR-17\n" + details.reason,
      ],
    ],
  );
  assert.deepEqual(both.events.slice(0, 19), baseline.events);
  assert.equal(assess(item(first, "B"), on).status, "reopened");
  assert.equal(assess(item(both, "C"), on).status, "current");
  assert.equal(JSON.stringify(exportDecision(both, "B", 12)), before);
  assert.equal(apply(both, ["A", "B"]), both);
  const tickets = queue(both, on).filter((r) => r.reason.includes("CORR-17"));
  assert.deepEqual(
    tickets.map((r) => [r.caseId, r.owner, r.due]),
    [
      ["A", "Owner A", "2026-12-03"],
      ["B", "Owner B", "2026-12-03"],
    ],
  );
  const bIssue = item(both, "B").issues[0],
    close = {
      type: "resolve",
      caseId: "B",
      issueId: bIssue.issueId,
      actor: "Second reviewer",
      reason: "The appendix was re-read.",
    };
  assert.throws(() => append(both, close, at), /follow-up evidence/);
  const evidence = append(
    both,
    {
      ...baseline.events[6].command,
      observed: on,
      excerpt: "Checked B against the corrected source.",
    },
    at,
  );
  assert.throws(
    () => append(evidence, { ...close, actor: details.actor }, at),
    /reviewer other/,
  );
  const restored = validateBook(JSON.stringify(append(evidence, close, at)));
  assert.deepEqual(
    preview(restored).matches.map((r) => r.noticeState),
    ["open", "resolved", "unfiled"],
  );
  assert.equal(apply(restored, ["A", "B"]), restored);
  const different = apply(restored, ["B"], { ...notice, reference: "CORR-18" });
  assert.equal(different.events.length, restored.events.length + 1);
  assert.notEqual(different.events.at(-1).command.issueId, bIssue.issueId);
  const p = exportCase(restored, "B"),
    packed = JSON.stringify(p);
  assert.ok(
    !packed.includes("Fixture case A only") &&
      !packed.includes("SRC-A") &&
      !packed.includes(item(restored, "A").issues[0].issueId),
  );
  const received = reconcileCase(emptyBook(), parseCasePackage(packed), at);
  assert.equal(preview(received).matches[0].noticeState, "resolved");
  assert.deepEqual(exportCase(received, "B"), p);
  assert.equal(
    inspectDecision(JSON.parse(before)).decision.disposition,
    "accept",
  );
});

test("selection/metadata errors, exact-ID conflicts and capacity fail atomically", () => {
  for (const selection of [[], ["A", "A"], ["B", "C"], ["A", "E"], ["missing"]])
    assert.throws(() => apply(baseline, selection));
  for (const edits of [
    { actor: "" },
    { severity: "urgent" },
    { due: "2026-11-24" },
    { reason: "  " },
  ])
    assert.throws(() =>
      apply(baseline, ["A", "B"], notice, { ...details, ...edits }),
    );
  for (const n of [
    { url: "http://fixture.example/", reference: "R" },
    { url: "https://user:pass@fixture.example", reference: "R" },
    { ...notice, reference: "two\nlines" },
    { ...notice, reference: "two\u2028lines" },
  ])
    assert.throws(() => preview(baseline, n));
  const template = apply(baseline, ["A"]).events.at(-1).command;
  const collision = append(
    baseline,
    {
      ...template,
      reason: "An earlier ordinary issue with a different meaning.",
    },
    at,
  );
  assert.equal(preview(collision).matches[0].noticeState, "conflict");
  assert.throws(() => apply(collision, ["B", "A"]), /different escalation/);
  assert.equal(collision.events.length, 20);
  assert.equal(item(collision, "B").issues.length, 0);
  const commands = Array.from(
    { length: 1499 - baseline.events.length },
    (_, i) => ({
      type: "reschedule",
      caseId: "D",
      actor: "Operations",
      reason: "Synthetic queue rotation.",
      due: "2026-12-20",
      owner: i % 2 ? "Owner D" : "Second D",
    }),
  );
  const near = appendCommands(baseline, commands, at);
  assert.throws(() => apply(near, ["B", "A"]), /event limit/);
  assert.equal(near.events.length, 1499);
  assert.equal(apply(near, ["A"]).events.length, 1500);
  assert.equal(JSON.stringify(baseline), raw);
});

test("active source with no cited passage and a returned document preserve the proper ticket and lineage", () => {
  const first = apply(baseline, ["B"]);
  const replace = (b, id, newId, url) =>
    append(
      b,
      {
        type: "replace",
        caseId: "B",
        sourceId: id,
        source: {
          id: newId,
          url,
          title: "Reissued rule",
          publisher: "Fixture press",
        },
        actor: "Scope editor",
        reason: "The edition moved.",
      },
      at,
    );
  const retired = replace(
    first,
    "SRC-B",
    "TMP",
    "https://fixture.example/new-manual",
  );
  const returned = replace(retired, "TMP", "BACK", document + "#new");
  const rows = preview(returned).matches.filter((r) => r.caseId === "B");
  assert.deepEqual(
    rows.map((r) => [
      r.role,
      r.source.id,
      r.decision?.seq ?? null,
      r.successor?.id ?? null,
      r.noticeState,
      r.issue.currentSourceId,
    ]),
    [
      ["active", "BACK", null, null, "open", "BACK"],
      ["retired", "SRC-B", 12, "BACK", "open", "BACK"],
    ],
  );
  assert.equal(apply(returned, ["B"]), returned);
  const adopted = preview(returned, {
    ...notice,
    reference: "SECOND",
  }).matches.find((r) => r.source.id === "BACK");
  assert.equal(adopted.latestCapture, null);
  assert.equal(adopted.noticeState, "unfiled");
});
