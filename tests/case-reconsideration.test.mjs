import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  append,
  assess,
  brief,
  emptyBook,
  replay,
  validateBook,
} from "../src/casebook.js";
import {
  exportCase,
  parseCasePackage,
  reconcileCase,
  recordDispute,
} from "../src/case-package.js";

const raw = await readFile(
  new URL("./compat/5.3-ruled-case.json", import.meta.url),
  "utf8",
);
const governed = parseCasePackage(raw).journal;
const now = "2026-12-01T10:00:00.000Z",
  day = now.slice(0, 10);
const item = (b) => replay(b).find((c) => c.id === "F");
const docket = (b) => item(b).disputes[0];
const challenge = (b, changes = {}) => ({
  caseId: "F",
  type: "reconsider",
  actor: "Annex reader",
  reason: "The annex covers both editions.",
  incomingTip: docket(b).incomingTip,
  rulingHash: docket(b).resolution?.caseHash,
  evidenceRef: 9,
  ...changes,
});
const rule = (b, changes = {}) =>
  append(
    b,
    { ...governed.events[6].command, actor: "Second adjudicator", ...changes },
    now,
  );
const nextCapture = (b, excerpt, changes = {}) =>
  append(b, { ...governed.events[8].command, excerpt, ...changes }, now);

test("5.3 ruled fixture gains a hearing without changing either original or earlier assessments", () => {
  assert.equal(
    createHash("sha256").update(raw).digest("hex"),
    "6f50948fcb9aaf0f8066d8f3479b4a7e831a33daa2c78c4f316ec92b4b056757",
  );
  const prior = docket(governed).resolution,
    cmd = challenge(governed),
    opened = append(governed, cmd, now),
    d = docket(opened);
  assert.equal(prior.caseHash, governed.events[6].hash);
  assert.deepEqual(prior, d.reconsiderations[0].prior);
  assert.equal(d.reconsiderations[0].evidenceHash, governed.events[8].hash);
  assert.equal(d.resolution, null);
  assert.equal(d.incomingRaw, docket(governed).incomingRaw);
  assert.deepEqual(opened.events.slice(0, 9), governed.events);
  assert.ok(
    assess(item(opened), day).blockers.some((s) =>
      s.includes("Open disputed branch"),
    ),
  );
  assert.equal(replay(opened, 8)[0].disputes[0].reconsiderations.length, 0);
  assert.throws(() => append(opened, cmd, now), /currently adjudicated/);
  assert.throws(
    () => rule(opened, { actor: "ANNeX   reader" }),
    /different reviewer/i,
  );
  assert.throws(
    () => rule(opened, { actor: prior.actor }),
    /different reviewer/i,
  );
  assert.throws(
    () => rule(opened, { outcome: "reassessed", followUp: 9 }),
    /after the dispute/,
  );
  const observed = nextCapture(
    opened,
    "We checked the original publication date.",
    { stance: "supports" },
  );
  assert.throws(
    () => append(observed, governed.events[7].command, now),
    /Open disputed branch/,
  );
  const renewed = rule(observed, { outcome: "reassessed", followUp: 11 });
  assert.equal(assess(item(renewed), day).status, "reopened");
  assert.equal(
    assess(item(append(renewed, governed.events[7].command, now)), day).status,
    "current",
  );
  const prose = brief(renewed, "F", day);
  for (const value of [
    prior.reason,
    prior.caseHash,
    cmd.reason,
    governed.events[8].command.excerpt,
    governed.events[8].hash,
  ])
    assert.ok(prose.includes(value));
});

test("superseded evidence, clock-expired captures, old rulings and old hearings fail closed", () => {
  const first = challenge(governed);
  assert.throws(
    () => append(governed, { ...first, evidenceRef: 4 }, now),
    /capture/,
  );
  assert.throws(
    () => append(governed, first, "2027-02-01T00:00:00.000Z"),
    /capture/,
  );
  const newObs = nextCapture(
    governed,
    "Editorial correction to prior observation.",
  );
  assert.throws(() => append(newObs, first, now), /capture/);
  const open = append(newObs, { ...first, evidenceRef: 10 }, now);
  const second = rule(open);
  const newer = nextCapture(
    second,
    "Independent page proof revises the annex.",
  );
  assert.throws(
    () => append(newer, { ...first, evidenceRef: 13 }, now),
    /currently adjudicated/,
  );
  assert.throws(
    () => append(newer, challenge(newer, { evidenceRef: 10 }), now),
    /capture/,
  );
  const twice = append(newer, challenge(newer, { evidenceRef: 13 }), now);
  assert.equal(docket(twice).reconsiderations.length, 2);
  assert.equal(
    replay(twice, 12)[0].disputes[0].resolution.caseHash,
    second.events[11].hash,
  );
  assert.equal(replay(twice, 11)[0].disputes[0].resolution, null);
  const restored = validateBook(JSON.stringify(twice));
  const existing = append(
    emptyBook(),
    {
      ...governed.events[0].command,
      caseId: "PRIVATE",
      title: "Private receiving case",
    },
    now,
  );
  const pack = exportCase(restored, "F"),
    received = reconcileCase(existing, pack, "2026-12-15T09:00:00.000Z");
  assert.deepEqual(exportCase(received, "F"), pack);
  const d = docket(received);
  assert.equal(d.reconsiderations[1].prior.caseHash, second.events.at(-1).hash);
  assert.equal(d.reconsiderations[1].evidenceHash, newer.events.at(-1).hash);
  assert.equal(d.incomingRaw, docket(governed).incomingRaw);
  assert.ok(!JSON.stringify(pack).includes("PRIVATE"));
});

test("an unrelated source cannot reopen a source-specific ruling; an evidenced active successor can", () => {
  const a = governed.events[0].command.sources[0],
    other = {
      ...a,
      id: "T",
      url: "https://second.example/",
      title: "Separate document",
    };
  let common = append(
    emptyBook(),
    { ...governed.events[0].command, sources: [a, other] },
    now,
  );
  const capture = (b, id, excerpt) =>
    nextCapture(b, excerpt, { sourceId: id, stance: "supports" });
  common = capture(
    capture(common, "S", "Original premise."),
    "T",
    "Other published record.",
  );
  let local = capture(common, "S", "Local reading.");
  const incoming = exportCase(capture(common, "S", "Peer reading."), "F");
  local = recordDispute(
    local,
    incoming,
    {
      actor: "Registrar",
      reason: "Read both editions.",
      raw: JSON.stringify(incoming),
    },
    now,
  );
  local = rule(local, {
    incomingTip: incoming.journal.events.at(-1).hash,
    localRef: 4,
    incomingRef: 4,
  });
  const unrelated = capture(local, "T", "Unrelated change.");
  assert.throws(
    () => append(unrelated, challenge(unrelated, { evidenceRef: 7 }), now),
    /capture/,
  );
  const retired = capture(unrelated, "S", "Late change to old source.");
  const replace = (b, old, id) =>
    append(
      b,
      {
        type: "replace",
        caseId: "F",
        actor: "Editor",
        sourceId: old,
        source: { ...a, id, url: "https://fixture.example/" + id },
        reason: "The same publication moved.",
      },
      now,
    );
  const replaced = replace(replace(retired, "S", "S2"), "S2", "S3");
  assert.throws(
    () => append(replaced, challenge(replaced, { evidenceRef: 8 }), now),
    /capture/,
  );
  const updated = capture(replaced, "S3", "New passage in active replacement.");
  assert.equal(
    docket(append(updated, challenge(updated, { evidenceRef: 11 }), now))
      .resolution,
    null,
  );
});

test("source-free case rulings accept a scoped hearing; escalation closures retain their own subject", () => {
  const opener = governed.events[0].command;
  const a = opener.sources[0],
    b = { ...a, id: "B", url: "https://other.example/report" };
  const base = append(emptyBook(), { ...opener, sources: [a, b] }, now);
  const cap = (book, id, excerpt) =>
    nextCapture(book, excerpt, { sourceId: id, stance: "supports" });
  const registered = cap(cap(base, "S", "Original."), "B", "Second.");
  for (const closedIssue of [true, false]) {
    const common = closedIssue
      ? append(
          registered,
          {
            type: "escalate",
            caseId: "F",
            actor: "Triage",
            issueId: "I",
            sourceId: "S",
            severity: "high",
            due: day,
            owner: "Editor",
            reason: "Check the annex.",
          },
          now,
        )
      : registered;
    const branch = (edition) => {
      const cited = cap(common, "S", edition);
      return append(
        cited,
        closedIssue
          ? {
              type: "resolve",
              caseId: "F",
              actor: "Verifier",
              issueId: "I",
              reason: edition,
            }
          : {
              ...governed.events[7].command,
              disposition: "hold",
              reason: edition,
            },
        now,
      );
    };
    const local = branch("Edition One."),
      peer = exportCase(branch("Edition Two."), "F"),
      ref = local.events.length;
    const registeredFork = recordDispute(
      local,
      peer,
      {
        actor: "Registrar",
        reason: "Check both editions.",
        raw: JSON.stringify(peer),
      },
      now,
    );
    const ruled = rule(registeredFork, {
      incomingTip: peer.journal.events.at(-1).hash,
      localRef: ref,
      incomingRef: ref,
    });
    const newB = cap(ruled, "B", "New observation on B.");
    const attempt = (b) =>
      append(b, challenge(b, { evidenceRef: b.events.length }), now);
    if (closedIssue) {
      assert.throws(() => attempt(newB), /capture/);
      assert.equal(
        docket(
          attempt(cap(newB, "S", "New observation on the escalated source.")),
        ).resolution,
        null,
      );
    } else {
      const reopened = attempt(newB);
      const settled = rule(reopened, {
        incomingTip: docket(reopened).incomingTip,
        localRef: ref,
        incomingRef: ref,
        actor: "New reviewer",
      });
      assert.throws(
        () => attempt(cap(settled, "S", "Unrelated to the hearing about B.")),
        /capture/,
      );
      assert.equal(
        docket(attempt(cap(settled, "B", "Updated B again."))).resolution,
        null,
      );
    }
  }
});
