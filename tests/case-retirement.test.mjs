import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  append,
  archiveBlockers,
  assess,
  brief,
  emptyBook,
  queue,
  renewalPlan,
  replay,
  validateBook,
} from "../src/casebook.js";
import {
  exportCase,
  inspectCase,
  previewCase,
  reconcileCase,
  recordDispute,
} from "../src/case-package.js";
import { exportDecision, inspectDecision } from "../src/decision-packet.js";
import { fileNotice, previewNotice } from "../src/source-notice.js";
const raw = await readFile(
    new URL("./compat/5.8-retirement-casebook.json", import.meta.url),
    "utf8",
  ),
  base = JSON.parse(raw);
const day = "2026-12-25",
  at = day + "T13:45:00.000Z",
  late = "2027-01-30T12:00:00.000Z",
  lateDay = late.slice(0, 10);
const arc = {
  type: "archive",
  caseId: "FIELD",
  retirementId: "RET-1",
  kind: "concluded",
  actor: "Review lead",
  reason: "The question is concluded after the renewed evidence was signed.",
};
const resume = {
  type: "reactivate",
  caseId: "FIELD",
  retirementId: "RET-1",
  owner: "New duty desk",
  due: "2027-02-05",
  actor: "Shift lead",
  reason: "The question has returned to the research brief.",
};
const verdict = base.events[14].command,
  notice = { url: "https://annex.example/book", reference: "UPDATE-12" },
  details = {
    reason: "Review this fixture correction.",
    actor: "Duty reviewer",
    severity: "high",
    due: "2027-02-05",
  };
const field = (b) => replay(b).find((i) => i.id === "FIELD"),
  add = (b, c, t = at) => append(b, c, t),
  signed = JSON.stringify(exportDecision(base, "FIELD", 15)),
  prior = exportCase(base, "FIELD");
const board = (b, d) => [
  queue(b, d).filter((q) => q.caseId === "FIELD").length,
  renewalPlan(b, d, 0).filter((r) => r.caseId === "FIELD").length,
  previewNotice(b, notice, d).matches.filter(
    (m) =>
      m.caseId === "FIELD" &&
      !m.archived &&
      m.role === "active" &&
      m.noticeState === "unfiled",
  ).length,
];
const hash = (s) => createHash("sha256").update(s).digest("hex");
test("5.8 signed fixture can conclude, all three operational surfaces retire, earlier signed passages remain identical", () => {
  assert.equal(
    hash(raw),
    "951937c4dec8952ed77ea8fab2843f43e33f7f644c79981d3983a17262d9fa7a",
  );
  assert.equal(base.events.length, 15);
  assert.deepEqual(field(base).decisions.at(-1).basis, [
    { sourceId: "MANUAL", seq: 11 },
    { sourceId: "ANNEX", seq: 14 },
  ]);
  assert.deepEqual(board(base, lateDay), [1, 2, 1]);
  const retired = add(base, arc);
  assert.deepEqual(board(retired, lateDay), [0, 0, 0]);
  assert.equal(assess(field(retired), lateDay).status, "archived");
  assert.equal(assess(field(retired), lateDay).evidenceStatus, "reopened");
  assert.deepEqual(retired.events.slice(0, 15), base.events);
  assert.equal(
    replay(retired, 15).find((c) => c.id === "FIELD").archived,
    null,
  );
  const [m] = previewNotice(retired, notice, lateDay).matches;
  assert.equal(m.role, "active");
  assert.equal(m.archived, true);
  assert.equal(m.decision.basisCapture.seq, 14);
  const packet = JSON.parse(signed);
  assert.equal(
    inspectDecision(packet, retired, lateDay).decision.status,
    "current",
  );
  assert.equal(JSON.stringify(exportDecision(retired, "FIELD", 15)), signed);
  assert.equal(
    JSON.stringify(exportCase(retired, "PRIVATE")),
    JSON.stringify(exportCase(base, "PRIVATE")),
  );
  const scoped = exportCase(retired, "FIELD");
  assert.equal(scoped.journal.events.length, prior.journal.events.length + 1);
  assert.deepEqual(scoped.journal.events.slice(0, -1), prior.journal.events);
  assert.equal(inspectCase(scoped).archived, true);
  assert.equal(previewCase(emptyBook(), scoped, late).archived, true);
  assert.equal(previewCase(retired, prior, late).status, "older");
  assert.equal(
    field(reconcileCase(retired, prior, late)).archived.retirementId,
    "RET-1",
  );
  assert.match(brief(retired, "FIELD", lateDay), /Case remains archived/);
});
test("all outstanding duties block both modes; stale, held or unsigned evidence can only be withdrawn", () => {
  const issue = {
    type: "escalate",
    caseId: "FIELD",
    sourceId: "ANNEX",
    issueId: "BLOCK",
    severity: "normal",
    owner: "Triage",
    actor: "Reader",
    due: "2026-12-26",
    reason: "Do not hide open work.",
  };
  const retry = {
    ...base.events[9].command,
    attemptId: "ACCESS",
    due: "2026-12-26",
  };
  const peer = add(base, {
    ...base.events[3].command,
    observed: day,
    excerpt: "Peer reads the annex differently.",
  });
  const local = add(base, {
    ...base.events[3].command,
    observed: day,
    excerpt: "Local reads the annex differently.",
  });
  const disputed = recordDispute(
    local,
    exportCase(peer, "FIELD"),
    {
      actor: "Dispute registrar",
      reason: "Preserve both incompatible readings.",
    },
    at,
  );
  for (const [b, text] of [
    [add(base, issue), "BLOCK"],
    [add(base, retry), "ACCESS"],
    [disputed, "disputed branch"],
  ]) {
    assert.ok(archiveBlockers(field(b)).some((x) => x.includes(text)));
    const old = JSON.stringify(b);
    for (const kind of ["concluded", "withdrawn"])
      assert.throws(() => add(b, { ...arc, kind }), /outstanding work/);
    assert.equal(JSON.stringify(b), old);
  }
  const held = add(base, {
    ...verdict,
    disposition: "hold",
    reason: "Awaiting policy advice.",
  });
  for (const [b, target, time] of [
    [held, "FIELD", at],
    [base, "FIELD", late],
    [base, "PRIVATE", at],
  ]) {
    assert.throws(
      () => add(b, { ...arc, caseId: target }, time),
      /current accepted/,
    );
    const withdrawn = add(
      b,
      { ...arc, caseId: target, kind: "withdrawn" },
      time,
    );
    assert.equal(
      replay(withdrawn).find((i) => i.id === target).archived.kind,
      "withdrawn",
    );
  }
});
test("a carried archived case remains an inspectable notice citation and a mixed selection is rejected atomically", () => {
  const retired = add(base, arc),
    pack = exportCase(retired, "FIELD");
  const shared = add(
    emptyBook(),
    {
      ...base.events[0].command,
      caseId: "RECEIVER",
      title: "Local synthetic case",
      due: "2027-02-15",
    },
    at,
  );
  const received = reconcileCase(shared, pack, late);
  const matches = previewNotice(received, notice, lateDay).matches;
  assert.deepEqual(
    matches.map((m) => [m.caseId, m.archived]),
    [
      ["RECEIVER", false],
      ["FIELD", true],
    ],
  );
  const bytes = JSON.stringify(received);
  assert.throws(
    () => fileNotice(received, notice, ["RECEIVER", "FIELD"], details, late),
    /archived/,
  );
  assert.equal(JSON.stringify(received), bytes);
  const valid = fileNotice(received, notice, ["RECEIVER"], details, late);
  assert.equal(valid.events.length, received.events.length + 1);
  assert.deepEqual(exportCase(valid, "FIELD"), pack);
  assert.equal(field(valid).archived.at, at);
  assert.equal(JSON.stringify(pack).includes('"PRIVATE"'), false);
  assert.deepEqual(
    exportCase(validateBook(JSON.stringify(valid)), "FIELD"),
    pack,
  );
  const historical = valid.events.findLast(
    (e) => e.command.caseId === "FIELD" && e.command.type === "decide",
  );
  assert.equal(
    JSON.stringify(exportDecision(valid, "FIELD", historical.seq)),
    signed,
  );
});
test("only the current retirement can reopen, every resumed question requires a fresh decision, cycles survive late forwarding", () => {
  const retired = add(base, arc),
    orig = JSON.stringify(retired);
  for (const c of [
    arc,
    verdict,
    { ...base.events[6].command, observed: day },
    { ...base.events[11].command },
    { ...base.events[9].command, attemptId: "Z", due: "2026-12-26" },
  ])
    assert.throws(() => add(retired, c), /Reactivate this archived case/);
  for (const c of [
    { ...resume, retirementId: "OTHER" },
    { ...resume, due: "2026-10-01" },
    { ...resume, owner: "" },
    { ...resume, reason: "" },
  ])
    assert.throws(() => add(retired, c));
  assert.equal(JSON.stringify(retired), orig);
  const active = add(retired, resume);
  assert.equal(assess(field(active), day).status, "reopened");
  assert.equal(field(active).owner, resume.owner);
  assert.equal(field(active).retirements[0].reactivation.reason, resume.reason);
  assert.throws(() => add(active, resume), /current retirement/);
  assert.throws(() => add(active, arc), /already exists/);
  assert.throws(
    () => add(active, { ...arc, retirementId: "RET-2" }),
    /current accepted/,
  );
  const accepted = add(active, verdict),
    again = add(accepted, { ...arc, retirementId: "RET-2" });
  assert.throws(() => add(again, resume), /current retirement/);
  const received = reconcileCase(emptyBook(), exportCase(again, "FIELD"), late);
  const reopened = add(received, { ...resume, retirementId: "RET-2" }, late);
  const m = field(reopened);
  assert.equal(assess(m, lateDay).status, "reopened");
  assert.equal(m.retirements.length, 2);
  assert.equal(m.retirements[1].reactivation.at, late);
  assert.throws(() => add(reopened, verdict, late), /stale/);
  assert.deepEqual(board(reopened, lateDay), [1, 2, 1]);
  assert.equal(inspectCase(exportCase(reopened, "FIELD")).archived, false);
  assert.match(brief(reopened, "FIELD", lateDay), /New duty desk/);
  const last = validateBook(JSON.stringify(reopened));
  assert.deepEqual(exportCase(last, "FIELD"), exportCase(reopened, "FIELD"));
  assert.equal(JSON.stringify(exportDecision(again, "FIELD", 15)), signed);
});
