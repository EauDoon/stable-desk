import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  append,
  archiveBlockers,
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
const raw = await readFile(
    new URL("./compat/5.9-duty-handoff.json", import.meta.url),
    "utf8",
  ),
  b = JSON.parse(raw);
const at = "2026-12-25T18:00:00.000Z",
  late = "2027-01-08T12:00:00.000Z",
  day = at.slice(0, 10),
  details = {
    owner: "Cover desk",
    actor: "Shift coordinator",
    reason: "The night shift is handing off its time-sensitive review duties.",
  };
const pack = JSON.stringify(exportDecision(b, "FIELD", 15)),
  field = (x) => replay(x).find((c) => c.id === "FIELD");
const add = (book, c, t = at) => append(book, c, t),
  night = (book) => dutyRoster(book, "Night desk"),
  refs = (rows) => rows.map((r) => r.fromRef),
  transfer = (book, rows, d = details, old = "Night desk", t = at) =>
    transferDuties(book, old, refs(rows), d, t);
const get = (book, id) => dutyRoster(book).find((r) => r.dutyId === id),
  shift = (book, from, to) =>
    transfer(book, dutyRoster(book, from), { ...details, owner: to }, from);
test("raw 5.9 queue oracle: selecting two of the three original night duties transfers only those owners", () => {
  assert.equal(
    createHash("sha256").update(raw).digest("hex"),
    "7dbcf16af9a969d2a334254ecaf55928b866f76a93e7f25a232070d0f1d11d64",
  );
  const originalAssignments = b.events
    .filter((e) => [18, 19, 20, 21].includes(e.seq))
    .map((e) => [e.command.issueId ?? e.command.attemptId, e.command.owner]);
  assert.deepEqual(originalAssignments, [
    ["ISSUE-1", "Night desk"],
    ["RETRY-1", "Night desk"],
    ["SIBLING-1", "Night desk"],
    ["OTHER-1", "Other team"],
  ]);
  assert.equal(field(b).owner, "Day desk");
  const selected = [get(b, "RETRY-1"), get(b, "SIBLING-1")],
    moved = transfer(b, selected);
  assert.equal(moved.events.length, 24);
  assert.deepEqual(moved.events.slice(0, 22), b.events);
  assert.deepEqual(
    dutyRoster(moved, "Cover desk").map((r) => r.dutyId),
    ["RETRY-1", "SIBLING-1"],
  );
  assert.deepEqual(
    night(moved).map((r) => r.dutyId),
    ["ISSUE-1"],
  );
  for (const old of selected) {
    const now = get(moved, old.dutyId);
    for (const k of ["due", "level", "sourceId", "reason", "caseId"])
      assert.equal(now[k], old[k]);
  }
  assert.equal(get(moved, "OTHER-1").owner, "Other team");
  assert.equal(
    queue(moved, day).filter((r) => r.owner === "Cover desk").length,
    2,
  );
  assert.equal(field(moved).owner, "Day desk");
  assert.deepEqual(archiveBlockers(field(moved)), archiveBlockers(field(b)));
  assert.equal(JSON.stringify(exportDecision(moved, "FIELD", 15)), pack);
  assert.match(brief(moved, "FIELD", day), /Night desk → Cover desk/);
  assert.ok(!brief(moved, "FIELD", day).includes("SIBLING-1"));
});
test("stale, duplicate, wrong-owner and invalid mixed selections fail atomically, including ownership round trips", () => {
  const all = night(b),
    one = get(b, "ISSUE-1");
  const moved = transfer(b, [one]),
    returned = shift(moved, "Cover desk", "Night desk");
  assert.notEqual(get(returned, "ISSUE-1").fromRef, one.fromRef);
  const before = JSON.stringify(returned);
  assert.throws(
    () => transfer(returned, [get(returned, "RETRY-1"), one]),
    /changed/,
  );
  assert.equal(JSON.stringify(returned), before);
  for (const pins of [
    [],
    [one.fromRef, one.fromRef],
    [one.fromRef, get(b, "OTHER-1").fromRef],
    [one.fromRef, "bad"],
  ])
    assert.throws(() => transferDuties(b, "Night desk", pins, details, at));
  for (const bad of [
    { owner: " NIGHT DESK " },
    { owner: "NIGHT DESK" },
    { actor: "" },
    { reason: "" },
  ])
    assert.throws(() => transfer(b, all, { ...details, ...bad }));
  assert.equal(JSON.stringify(b), raw);
  assert.deepEqual(
    dutyRoster(b, "NIGHT DESK").map((r) => r.fromRef),
    refs(all),
  );
});
test("resolution, retry supersession, and source replacement invalidate stale pins without modifying evidence rules", () => {
  const issue = get(b, "ISSUE-1"),
    retry = get(b, "RETRY-1");
  const transferred = transfer(b, [issue, retry]);
  const resolve = {
    type: "resolve",
    caseId: "FIELD",
    issueId: "ISSUE-1",
    actor: "Cover desk",
    reason: "Source examined.",
  };
  assert.throws(() => add(transferred, resolve), /follow-up evidence/);
  const capture = {
    ...b.events[3].command,
    observed: day,
    excerpt: "Synthetic annex follow-up.",
    actor: "Source reader",
  };
  const withEvidence = add(transferred, capture);
  assert.throws(
    () => add(withEvidence, { ...resolve, actor: "Case registrar" }),
    /other than the escalator/,
  );
  const closed = add(withEvidence, resolve);
  assert.equal(get(closed, "ISSUE-1"), undefined);
  assert.throws(
    () =>
      transfer(closed, [get(transferred, "ISSUE-1")], details, "Cover desk"),
    /changed/,
  );
  const superseded = add(b, {
    ...b.events[18].command,
    attemptId: "RETRY-2",
    owner: "Replacement desk",
  });
  assert.equal(get(superseded, "RETRY-1"), undefined);
  assert.throws(() => transfer(superseded, [issue, retry]), /changed/);
  assert.throws(
    () => add(transferred, { ...capture, retryOf: "RETRY-1" }),
    /current failed attempt/,
  );
  const fixed = add(transferred, {
    ...b.events[6].command,
    observed: day,
    retryOf: "RETRY-1",
    excerpt: "The accessible source contradicts the original reading.",
    stance: "contradicts",
  });
  assert.equal(get(fixed, "RETRY-1"), undefined);
  assert.ok(
    assess(field(fixed), day).blockers.some((s) => s.includes("contradicts")),
  );
  const oldSource = issue.source,
    replaced = add(b, {
      type: "replace",
      caseId: "FIELD",
      sourceId: "ANNEX",
      source: {
        ...oldSource,
        id: "ANNEX2",
        url: "https://annex.example/edition2",
      },
      actor: "Edition editor",
      reason: "Follow successor edition.",
    });
  assert.equal(get(replaced, "ISSUE-1").sourceId, "ANNEX2");
  assert.throws(() => transfer(replaced, [issue]), /changed/);
});
test("late interleaved receipt preserves owner pins and signed cutoffs, and scoped transfer isolates a sibling", () => {
  const selected = [get(b, "RETRY-1"), get(b, "SIBLING-1")],
    moved = transfer(b, selected);
  const pkg = exportCase(moved, "FIELD"),
    json = JSON.stringify(pkg);
  assert.ok(!json.includes("SIBLING-1"));
  assert.ok(!json.includes('"PRIVATE"'));
  const sibling = add(
    emptyBook(),
    { ...b.events[1].command, caseId: "LOCAL", due: "2027-02-15" },
    at,
  );
  const restored = validateBook(
    JSON.stringify(reconcileCase(sibling, pkg, late)),
  );
  assert.deepEqual(exportCase(restored, "FIELD"), pkg);
  assert.equal(get(restored, "RETRY-1").fromRef, get(moved, "RETRY-1").fromRef);
  assert.equal(get(restored, "RETRY-1").owner, "Cover desk");
  const d = restored.events.findLast((e) => e.command.type === "decide");
  assert.equal(JSON.stringify(exportDecision(restored, "FIELD", d.seq)), pack);
  assert.equal(field(restored).dutyTransfers.at(-1).at, at);
  const handoff = transfer(
    restored,
    [get(moved, "RETRY-1")],
    { ...details, owner: "Final desk" },
    "Cover desk",
    late,
  );
  const forward = exportCase(handoff, "FIELD");
  assert.deepEqual(
    exportCase(reconcileCase(emptyBook(), forward, late), "FIELD"),
    forward,
  );
  assert.equal(get(handoff, "RETRY-1").owner, "Final desk");
  assert.equal(get(moved, "RETRY-1").owner, "Cover desk");
});
