import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  append,
  assess,
  brief,
  emptyBook,
  MAX_BYTES,
  queue,
  replay,
  serializeBook,
  validateBook,
} from "../src/casebook.js";
import {
  exportCase,
  inspectCase,
  parseCasePackage,
  previewCase,
  reconcileCase,
  recordDispute,
} from "../src/case-package.js";
const localRaw = await readFile(
  new URL("./compat/5.2-fork-local.json", import.meta.url),
  "utf8",
);
const peerRaw = await readFile(
  new URL("./compat/5.2-fork-peer.json", import.meta.url),
  "utf8",
);
const peer = parseCasePackage(peerRaw),
  local = parseCasePackage(localRaw).journal,
  id = "F",
  at = "2026-11-30T12:00:00.000Z",
  date = at.slice(0, 10);
const hash = (x) => createHash("sha256").update(x).digest("hex");
const peerTip = peer.journal.events.at(-1).hash;
const operator = {
  actor: "Triage editor",
  reason: "Please review the later annex",
  raw: peerRaw,
};
const get = (b) => replay(b).find((i) => i.id === id);
const open = () => recordDispute(local, peer, operator, at);
const verdict = local.events.at(-1).command;
const resolution = {
  type: "adjudicate",
  caseId: id,
  incomingTip: peerTip,
  actor: "Independent reader",
  reason: "Reviewed the original local wording against the later peer annex.",
  outcome: "retain-local",
  localRef: 4,
  incomingRef: 5,
  followUp: null,
};
const capture = (sourceId, excerpt) => ({
  ...local.events[1].command,
  sourceId,
  excerpt,
});
const add = (b, c) => append(b, c, at);
const sourcePack = (b) => exportCase(b, id);
const localFrom = (d) =>
  JSON.stringify({
    format: "stable-desk-case/1",
    caseId: id,
    journal: d.localJournal,
  });

test("release 5.2 raw oracle: the contradiction after the first difference is preserved byte-for-byte", () => {
  assert.equal(
    hash(localRaw),
    "8fb8efa30b29b2b86b6c24e07e74a95e426e28e1db0fde3b9e78a9fefcebf97f",
  );
  assert.equal(
    hash(peerRaw),
    "0a2b8eae982dca9db0df9b3c6ef3c115d38302457f9ced2c979fa6aa61427398",
  );
  const preview = previewCase(local, peer, at);
  assert.deepEqual(
    [preview.common, preview.localCount, preview.incomingCount],
    [3, 5, 6],
  );
  assert.equal(JSON.stringify(preview.differences).includes("ANNEX"), false);
  assert.equal(assess(get(local), date).status, "current");
  const reviewed = open(),
    item = get(reviewed),
    [d] = item.disputes;
  assert.equal(item.disputes.length, 1);
  assert.deepEqual(reviewed.events.slice(0, 5), local.events);
  assert.equal(localFrom(d), localRaw);
  assert.equal(d.incomingRaw, peerRaw);
  assert.equal(d.incomingJournal.events[4].command.stance, "contradicts");
  assert.equal(
    item.captures.some((c) => c.excerpt.includes("ANNEX")),
    false,
  );
  assert.deepEqual(item.decisions, get(local).decisions);
  assert.equal(assess(item, date).status, "reopened");
  assert.match(
    queue(reviewed, date).find((x) => x.caseId === id).reason,
    /Open disputed branch/,
  );
  assert.throws(() => add(reviewed, verdict), /Open disputed branch/);
  assert.equal(recordDispute(reviewed, peer, operator, at), reviewed);
  assert.deepEqual(replay(reviewed, 5)[0].disputes, []);
});

test("adjudication records exact divergent citations and requires a new case decision", () => {
  const reviewed = open(),
    closed = add(reviewed, resolution),
    item = get(closed),
    d = item.disputes[0];
  assert.equal(d.resolution.localHash, d.localJournal.events[3].hash);
  assert.equal(d.resolution.incomingHash, d.incomingJournal.events[4].hash);
  assert.equal(assess(item, date).status, "reopened");
  assert.equal(assess(get(add(closed, verdict)), date).status, "current");
  assert.match(
    brief(closed, id, date),
    /ANNEX explicitly removed the requirement/,
  );
  assert.equal(inspectCase(sourcePack(reviewed)).openDisputes, 1);
  assert.equal(inspectCase(sourcePack(closed)).openDisputes, 0);
  for (const override of [
    { actor: "TRIAGE EDITOR" },
    { localRef: 3 },
    { incomingRef: 99 },
    { reason: "" },
    { outcome: "reassessed", followUp: 4 },
    { followUp: 4 },
  ]) {
    assert.throws(() => add(reviewed, { ...resolution, ...override }));
  }
  assert.throws(() => add(closed, resolution), /No open dispute/);
  const held = add(reviewed, { ...verdict, disposition: "hold" });
  assert.equal(get(held).disputes[0].resolution, null);
});

test("reassessment rejects unrelated fresh evidence and follows the disputed source through two moves", () => {
  const sc = local.events[0].command.sources[0],
    first = {
      ...local.events[0].command,
      sources: [
        sc,
        {
          ...sc,
          id: "B",
          url: "https://second.example/doc",
          publisher: "Second",
        },
      ],
    };
  const base = [
    first,
    capture("S", "S original"),
    capture("B", "B original"),
    verdict,
  ].reduce(add, emptyBook());
  const left = [capture("S", "Local S"), verdict].reduce(add, base),
    right = [
      capture("S", "Peer S"),
      { ...capture("S", "Contradiction"), stance: "contradicts" },
      { ...verdict, disposition: "hold" },
    ].reduce(add, base);
  const other = sourcePack(right),
    disputed = recordDispute(
      left,
      other,
      { actor: "Triage editor", reason: "Compare Annex" },
      at,
    );
  const close = {
    ...resolution,
    incomingTip: other.journal.events.at(-1).hash,
    localRef: 5,
    incomingRef: 6,
    outcome: "reassessed",
  };
  const unrelated = add(disputed, capture("B", "Fresh but irrelevant B"));
  assert.throws(
    () => add(unrelated, { ...close, followUp: 8 }),
    /source lineage/,
  );
  const move = (a, b) => ({
    type: "replace",
    caseId: id,
    actor: "Mover",
    reason: "Fixture moved",
    sourceId: a,
    source: { ...sc, id: b, url: "https://f.example/" + b },
  });
  const moved = [
    move("S", "NEXT"),
    move("NEXT", "FINAL"),
    capture("FINAL", "Checked the contested requirement"),
  ].reduce(add, unrelated);
  const reassessed = add(moved, { ...close, followUp: 11 });
  assert.equal(
    get(reassessed).disputes[0].resolution.followUpHash,
    moved.events[10].hash,
  );
  assert.throws(
    () => add(moved, { ...close, localRef: 6, incomingRef: 7, followUp: 11 }),
    /source lineage/,
  );
  assert.throws(
    () => add(moved, { ...close, followUp: 3 }),
    /active-source capture/,
  );
});

test("an earlier observation entered after registration cannot settle a contested source", () => {
  const reviewed = open(),
    sc = local.events[0].command.sources[0];
  const moved = add(reviewed, {
    type: "replace",
    caseId: id,
    sourceId: "S",
    source: { ...sc, id: "NEXT", url: "https://f.example/next" },
    actor: "Editor",
    reason: "Moved source",
  });
  const earlier = add(moved, {
    ...capture("NEXT", "Observed earlier"),
    observed: "2026-11-29",
  });
  assert.throws(
    () => add(earlier, { ...resolution, outcome: "reassessed", followUp: 8 }),
    /active-source capture/,
  );
});

test("new, identical, older, different-root, tampered and hidden-member files never register", () => {
  const bytes = serializeBook(local);
  for (const other of [
    sourcePack(local),
    sourcePack({ ...local, events: local.events.slice(0, 3) }),
    sourcePack(
      add(emptyBook(), {
        ...local.events[0].command,
        title: "Different subject",
      }),
    ),
  ]) {
    assert.throws(
      () =>
        recordDispute(
          local,
          other,
          { ...operator, raw: JSON.stringify(other) },
          at,
        ),
      /shared case registration/,
    );
  }
  assert.throws(
    () => recordDispute(emptyBook(), peer, operator, at),
    /shared case registration/,
  );
  const changed = structuredClone(peer);
  changed.journal.events[4].command.excerpt = "Altered";
  assert.throws(
    () =>
      recordDispute(
        local,
        peer,
        { ...operator, raw: JSON.stringify(changed) },
        at,
      ),
    /digest/,
  );
  const hidden = peerRaw.replace(
    '"caseId": "F"',
    '"caseId":"OTHER-CASE-SECRET","caseId": "F"',
  );
  assert.throws(() => parseCasePackage(hidden), /duplicate/);
  assert.throws(
    () => recordDispute(local, peer, { ...operator, raw: hidden }, at),
    /duplicate/,
  );
  assert.throws(
    () =>
      recordDispute(
        local,
        peer,
        { ...operator, raw: " ".repeat(MAX_BYTES + 1) },
        at,
      ),
    /size/,
  );
  assert.equal(serializeBook(local), bytes);
});

test("late receipt, interleaved sibling, full restore and forwarding preserve original citation identities", () => {
  const contested = add(open(), resolution),
    outgoing = sourcePack(contested);
  const later = "2026-12-05T14:00:00.000Z",
    secret = "SIBLING-ONLY",
    sibling = append(
      emptyBook(),
      { ...local.events[0].command, caseId: "B", title: secret },
      later,
    );
  const received = reconcileCase(sibling, outgoing, later),
    after = validateBook(serializeBook(received));
  assert.equal(received.events[0].hash, sibling.events[0].hash);
  const d = get(after).disputes[0];
  assert.equal(localFrom(d), localRaw);
  assert.equal(d.incomingRaw, peerRaw);
  assert.deepEqual(sourcePack(after), outgoing);
  assert.ok(!JSON.stringify(outgoing).includes(secret));
  assert.match(brief(after, id, date), /ANNEX/);
  assert.equal(get(after).decisions[0].basis[0].seq, 3);
  assert.equal(replay(after, 6).find((x) => x.id === id).disputes.length, 0);
  assert.equal(
    replay(after, 7).find((x) => x.id === id).disputes[0].resolution,
    null,
  );
  assert.equal(d.resolution.incomingHash, peer.journal.events[4].hash);
});

test("bounded nested review archives reload and refuse an additional level without changing either original", () => {
  const base = { ...local, events: local.events.slice(0, 3) };
  let branch = add(base, capture("S", "Peer n0"));
  for (let i = 1; i <= 4; i++) {
    const owner = add(base, capture("S", "Different local " + i));
    branch = recordDispute(
      owner,
      sourcePack(branch),
      { actor: "Recorder", reason: "Review nested branch" },
      at,
    );
    assert.deepEqual(validateBook(serializeBook(branch)), branch);
  }
  const next = add(base, capture("S", "Separate fifth local"));
  assert.throws(
    () =>
      recordDispute(
        next,
        sourcePack(branch),
        { actor: "Recorder", reason: "Review fifth" },
        at,
      ),
    /nesting/,
  );
  assert.equal(next.events.length, 4);
});

test("an archive that exceeds the event verification budget is refused before the valid prefix becomes unreadable", () => {
  // Build the signed fixture once, without the repeated replay of interactive appends.
  function canonical(value) {
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    if (value && typeof value === "object")
      return (
        "{" +
        Object.keys(value)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical(value[k]))
          .join(",") +
        "}"
      );
    return JSON.stringify(value);
  }
  const book = { ...local, events: local.events.slice(0, 3) };
  function push(command) {
    const e = {
      seq: book.events.length + 1,
      at,
      previous: book.events.at(-1).hash,
      command,
    };
    book.events.push({ ...e, hash: hash(canonical(e)) });
  }
  for (let i = 0; i < 450; i++) push(capture("S", "Local version " + i));
  let visits = book.events.length;
  const common = { ...local, events: local.events.slice(0, 3) };
  for (let i = 0; i < 100; i++) {
    const candidate = sourcePack(
      add(common, capture("S", "Distinct peer " + i)),
    );
    const command = {
      type: "dispute",
      caseId: id,
      actor: "Triage editor",
      reason: "Compare this branch",
      common: 3,
      localTip: book.events.at(-1).hash,
      incomingTip: candidate.journal.events.at(-1).hash,
      incomingRaw: JSON.stringify(candidate),
    };
    visits += 1 + book.events.length + candidate.journal.events.length;
    if (visits > 25000) {
      const unchanged = serializeBook(book);
      assert.ok(Buffer.byteLength(unchanged) < MAX_BYTES);
      validateBook(unchanged);
      assert.throws(() => add(book, command), /verification work limit/);
      assert.equal(serializeBook(book), unchanged);
      return;
    }
    push(command);
  }
  assert.fail("Expected to reach the replay work bound.");
});
