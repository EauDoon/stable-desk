import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  append,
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
  parseCasePackage,
  reconcileCase,
} from "../src/case-package.js";
import { exportDecision } from "../src/decision-packet.js";

const raw = await readFile(
  new URL("./compat/5.7-renewal-casebook.json", import.meta.url),
  "utf8",
);
const base = JSON.parse(raw),
  on = "2026-12-25",
  at = on + "T12:00:00.000Z";
const field = (b) => replay(b).find((c) => c.id === "FIELD");
const plan = (b, days = 7, day = on) => renewalPlan(b, day, days);
const annex = base.events[3].command,
  manual = base.events[6].command,
  decision = base.events[12].command;
const add = (b, c, t = at) => append(b, c, t);
const signed = JSON.stringify(exportDecision(base, "FIELD", 13));
const attempt = base.events[9].command;
const renew = (row, extra = {}) => ({
  ...annex,
  sourceId: row.sourceId,
  renewalOf: row.captureRef,
  observed: on,
  actor: "Renewal reader",
  locator: "Synthetic section 8",
  excerpt: "Recovered procedure still applies.",
  ...extra,
});
const oracleHash = (s) => createHash("sha256").update(s).digest("hex");

test("5.7 accepted evidence has distinct UTC expiry dates before its case deadline", () => {
  assert.equal(
    oracleHash(raw),
    "38c64b7a4135635ac0da73b5de023ad2f355bfe80511d1e9de64092acf23dca4",
  );
  assert.equal(base.events[12].command.type, "decide");
  assert.deepEqual(field(base).decisions.at(-1).basis, [
    { sourceId: "MANUAL", seq: 11 },
    { sourceId: "ANNEX", seq: 4 },
  ]);
  assert.equal(queue(base, on).filter((r) => r.caseId === "FIELD").length, 0);
  assert.equal(assess(field(base), on).status, "current");
  assert.equal(assess(field(base), "2026-12-26").status, "reopened");
  assert.deepEqual(plan(base, 0), []);
  assert.deepEqual(
    plan(base, 1).map((r) => [r.sourceId, r.daysUntil]),
    [["ANNEX", 1]],
  );
  assert.deepEqual(
    plan(base, 3).map((r) => [
      r.sourceId,
      r.observed,
      r.expiresOn,
      r.daysUntil,
      r.owner,
    ]),
    [
      ["ANNEX", "2026-11-25", "2026-12-26", 1, "Case owner"],
      ["MANUAL", "2026-11-27", "2026-12-28", 3, "Case owner"],
    ],
  );
  assert.deepEqual(
    plan(base, 0, "2026-12-28").map((r) => [r.sourceId, r.daysUntil]),
    [
      ["ANNEX", -2],
      ["MANUAL", 0],
    ],
  );
  for (const bad of [-1, 91, 1.5, "7", NaN])
    assert.throws(() => plan(base, bad), /whole days/);
  assert.throws(() => plan(base, 1, "2026-02-29"), /calendar day/);
  assert.deepEqual(plan(base, 90, "2026-11-20"), []);
});

test("fresh supporting and contradictory rereads preserve the earlier signed decision and require fresh disposition", () => {
  const [a] = plan(base, 1),
    supporting = add(base, renew(a)),
    model = field(supporting);
  assert.equal(model.captures.at(-1).renewedFrom, 4);
  assert.equal(model.captures.at(-1).renewalOf, a.captureRef);
  assert.deepEqual(
    plan(supporting).map((r) => r.sourceId),
    ["MANUAL"],
  );
  assert.equal(assess(model, on).status, "reopened");
  assert.throws(
    () => add(supporting, { ...decision, actor: "Renewal reader" }),
    /other than/,
  );
  assert.equal(assess(field(add(supporting, decision)), on).status, "current");
  const contra = add(
    base,
    renew(a, { stance: "contradicts", excerpt: "New text removes the step." }),
  );
  assert.throws(() => add(contra, decision), /contradicts/);
  assert.equal(
    plan(contra).some((r) => r.sourceId === "ANNEX"),
    false,
  );
  assert.equal(JSON.stringify(exportDecision(contra, "FIELD", 13)), signed);
  const human = brief(contra, "FIELD", on);
  for (const text of [
    "Evidence renewals",
    "Annex supports the procedure.",
    "New text removes the step.",
    a.captureRef,
  ])
    assert.ok(human.includes(text));
  const current = plan(supporting, 35).find((r) => r.sourceId === "ANNEX");
  assert.equal(current.expiresOn, "2027-01-25");
  assert.notEqual(current.captureRef, a.captureRef);
  assert.throws(
    () =>
      add(
        supporting,
        renew(a, { observed: "2026-12-26" }),
        "2026-12-26T12:00:00.000Z",
      ),
    /latest supporting/,
  );
});

test("access recovery, replacements and ambiguous or older observations cannot consume a renewal", () => {
  const [a, m] = plan(base);
  for (const bad of [
    renew(a, { sourceId: "MANUAL" }),
    renew(a, { renewalOf: null }),
    renew(a, { renewalOf: m.captureRef }),
    renew(a, { observed: "2026-11-25" }),
    renew(a, { observed: "2026-12-26" }),
    renew(a, { retryOf: "M-57" }),
  ])
    assert.throws(() => add(base, bad));
  assert.throws(
    () => add(base, renew(a), "2027-02-01T12:00:00.000Z"),
    /fresh observation/,
  );
  const lost = add(base, {
    ...attempt,
    attemptId: "A-2",
    sourceId: "ANNEX",
    due: "2026-12-30",
  });
  assert.deepEqual(
    plan(lost).map((r) => r.sourceId),
    ["MANUAL"],
  );
  assert.throws(() => add(lost, renew(a)), /access recovery/);
  const replaced = add(base, {
    type: "replace",
    caseId: "FIELD",
    sourceId: "ANNEX",
    source: { ...a.source, id: "ANNEX2", url: "https://annex.example/new" },
    actor: "Scoped reviewer",
    reason: "Successor edition.",
  });
  assert.ok(
    plan(replaced).every(
      (r) => r.sourceId !== "ANNEX" && r.sourceId !== "ANNEX2",
    ),
  );
  assert.throws(() => add(replaced, renew(a)), /outside/);
  assert.throws(
    () => add(replaced, renew(a, { sourceId: "ANNEX2" })),
    /latest supporting/,
  );
  assert.equal(JSON.stringify(base), raw);
});

test("case-local capture pins distinguish repeated text and survive sibling interleaving, clean restore and late receipt", () => {
  const [a] = plan(base);
  const same = { ...annex },
    changed = add(base, { ...annex, excerpt: "Intermediate changed reading." });
  const backAgain = add(changed, same),
    updated = plan(backAgain).find((r) => r.sourceId === "ANNEX");
  assert.deepEqual(same, annex);
  assert.notEqual(updated.captureRef, a.captureRef);
  assert.throws(() => add(backAgain, renew(a)), /latest supporting/);
  const late = "2027-01-15T09:30:00.000Z";
  const unrelated = add(
    emptyBook(),
    {
      ...base.events[1].command,
      caseId: "RECEIVING",
      title: "Recipient private notes",
    },
    "2026-12-01T08:00:00.000Z",
  );
  const pack = exportCase(base, "FIELD"),
    transferred = reconcileCase(
      unrelated,
      parseCasePackage(JSON.stringify(pack)),
      late,
    );
  assert.ok(!JSON.stringify(pack).includes('"PRIVATE"'));
  assert.deepEqual(
    plan(transferred).map((r) => r.captureRef),
    plan(base).map((r) => r.captureRef),
  );
  const received = add(transferred, renew(a, { observed: "2027-01-15" }), late);
  const after = validateBook(JSON.stringify(received));
  const forward = exportCase(after, "FIELD");
  const reread = reconcileCase(emptyBook(), forward, late);
  assert.deepEqual(exportCase(reread, "FIELD"), forward);
  assert.equal(field(reread).captures.at(-1).renewalOf, a.captureRef);
  const origSeq = after.events.findLast((e) => e.command.type === "decide").seq;
  assert.equal(JSON.stringify(exportDecision(after, "FIELD", origSeq)), signed);
  assert.ok(!JSON.stringify(forward).includes("Recipient private notes"));
  assert.equal(
    renewalPlan(after, "2027-01-15", 0).filter((r) => r.caseId === "FIELD")
      .length,
    1,
  );
  const bad = structuredClone(after);
  bad.events.at(-1).command.renewalOf = updated.captureRef;
  assert.throws(() => validateBook(JSON.stringify(bad)));
});

test("the first stale day honors leap days and the inclusive validity window", () => {
  let b = emptyBook();
  b = append(
    b,
    {
      ...base.events[0].command,
      caseId: "LEAP",
      sources: [base.events[0].command.sources[0]],
      maxAge: 1,
      minPublishers: 1,
      due: "2028-06-01",
    },
    "2028-02-27T08:00:00.000Z",
  );
  b = append(
    b,
    { ...manual, caseId: "LEAP", observed: "2028-02-28" },
    "2028-02-28T11:00:00.000Z",
  );
  assert.deepEqual(renewalPlan(b, "2028-02-29", 0), []);
  const [r] = renewalPlan(b, "2028-02-29", 1);
  assert.equal(r.expiresOn, "2028-03-01");
  assert.equal(
    assess(replay(b)[0], "2028-02-29").coverage[0].condition,
    "supports",
  );
  assert.equal(
    assess(replay(b)[0], "2028-03-01").coverage[0].condition,
    "stale",
  );
});
