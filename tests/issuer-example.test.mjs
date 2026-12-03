import test from "node:test";
import assert from "node:assert/strict";
import {
  append,
  emptyBook,
  serializeBook,
  validateBook,
} from "../src/casebook.js";
import { exportCase, reconcileCase } from "../src/case-package.js";
import { exportDecision } from "../src/decision-packet.js";
import {
  issuerExample,
  openIssuerExample,
  recordIssuerEvidence,
  saveIssuerDecision,
} from "../src/issuer-example.js";

const start = "2028-03-01T00:00:01.000Z";
const id = "example-cedar-quay-current";
const ids = ["issuer-statement", "review-memo"];
const sign = (reason) => ({
  type: "decide",
  caseId: id,
  disposition: "accept",
  actor: "Second reviewer",
  reason,
});

test("observations stay anchored to original UTC intake across leap day, retries, scoped receipts and expiry", () => {
  let book = openIssuerExample(emptyBook(), "current", start);
  assert.deepEqual(
    issuerExample(book, id).documents.map((doc) => doc.observed),
    ["2028-02-29", "2028-02-28"],
  );
  assert.equal(openIssuerExample(book, "current", start), book);
  book = recordIssuerEvidence(book, id, [ids[0], ids[0]], start);
  assert.equal(book.events.length, 2);
  assert.throws(
    () => saveIssuerDecision(book, sign("Relevant sources read."), start),
    /missing/,
  );
  assert.throws(
    () => recordIssuerEvidence(book, id, [ids[1], "unrelated"], start),
    /Select/,
  );
  book = recordIssuerEvidence(book, id, ids, start);
  assert.equal(book.events.length, 3);
  assert.equal(recordIssuerEvidence(book, id, ids, start), book);
  const lastFresh = "2028-03-29T23:59:59.999Z";
  book = saveIssuerDecision(book, sign("Relevant sources read."), lastFresh);
  const packet = exportDecision(book, id, 4);
  const late = "2028-03-30T00:00:00.000Z";
  assert.equal(
    saveIssuerDecision(book, sign("Relevant sources read."), lastFresh),
    book,
  );
  assert.throws(
    () => saveIssuerDecision(book, sign("Relevant sources read."), late),
    /review-memo: stale/,
  );
  let received = reconcileCase(emptyBook(), exportCase(book, id), late);
  received = validateBook(serializeBook(received));
  assert.equal(openIssuerExample(received, "current", late), received);
  assert.deepEqual(
    issuerExample(received, id).documents,
    issuerExample(book, id).documents,
  );
  assert.deepEqual(exportDecision(received, id, 4), packet);
});

test("a colliding unrelated intake is never recognized or overwritten; changed evidence permits a new decision", () => {
  const first = openIssuerExample(emptyBook(), "current", start);
  const command = structuredClone(first.events[0].command);
  command.sources[0].url = "https://unrelated.example/statement";
  const collision = append(emptyBook(), command, start);
  assert.equal(issuerExample(collision, id), null);
  assert.throws(
    () => openIssuerExample(collision, "current", start),
    /different case/,
  );
  const withEvidence = recordIssuerEvidence(first, id, ids, start);
  const before = saveIssuerDecision(
    withEvidence,
    sign("Checked the two passages."),
    start,
  );
  const packet = exportDecision(before, id, 4);
  const revised = append(
    before,
    {
      ...before.events[1].command,
      observed: "2028-03-01",
      excerpt: "A revised fictional passage confirms both checks.",
    },
    start,
  );
  const after = saveIssuerDecision(
    revised,
    sign("Checked the two passages."),
    start,
  );
  assert.equal(after.events.length, 6);
  assert.deepEqual(exportDecision(after, id, 4), packet);
  assert.notEqual(
    exportDecision(after, id, 6).decisionHash,
    packet.decisionHash,
  );
});
