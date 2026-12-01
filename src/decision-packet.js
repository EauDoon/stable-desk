// An as-of record is deliberately a separate file type from an importable case.
import {
  assess,
  caseJournal,
  MAX_BYTES,
  openAccess,
  replay,
} from "./casebook.js";
import {
  CASE_PACKAGE_FORMAT,
  packageJournal,
  parseUnambiguousJSON,
} from "./dispute.js";

const FORMAT = "stable-desk-decision/1";
export const MAX_DECISION_BYTES = MAX_BYTES + 1024;
const byteLength = (s) => new TextEncoder().encode(s).length;

export function exportDecision(book, caseId, workspaceSeq) {
  const entry = book.events[workspaceSeq - 1];
  if (
    !Number.isSafeInteger(workspaceSeq) ||
    entry?.command.type !== "decide" ||
    entry.command.caseId !== caseId
  )
    throw Error("Choose a decision from this case.");
  const prefix = {
    format: book.format,
    events: book.events.slice(0, workspaceSeq),
  };
  const journal = caseJournal(prefix, caseId);
  return {
    format: FORMAT,
    caseId,
    decisionHash: journal.events.at(-1).hash,
    journal,
  };
}

function verify(packet) {
  if (
    !packet ||
    typeof packet !== "object" ||
    Array.isArray(packet) ||
    packet.format !== FORMAT ||
    Object.keys(packet).length !== 4 ||
    !["format", "caseId", "decisionHash", "journal"].every((key) =>
      Object.hasOwn(packet, key),
    )
  )
    throw Error("Expected a read-only decision packet.");
  const { caseId, decisionHash, journal } = packet;
  packageJournal({ format: CASE_PACKAGE_FORMAT, caseId, journal });
  if (byteLength(JSON.stringify(journal)) > MAX_BYTES)
    throw Error("Decision history exceeds the casebook size limit.");
  const last = journal.events.at(-1);
  if (last?.command?.type !== "decide" || last.hash !== decisionHash)
    throw Error("Packet must end at its declared decision digest.");
  const [item] = replay(journal);
  return item;
}

export function parseDecisionPacket(raw) {
  if (typeof raw !== "string" || byteLength(raw) > MAX_DECISION_BYTES)
    throw Error("Decision packet exceeds its file size limit.");
  const packet = parseUnambiguousJSON(raw);
  verify(packet);
  return packet;
}

export function matchDecisionPin(digest, expected) {
  if (typeof expected !== "string" || !/^[a-f\d]{64}$/i.test(expected.trim()))
    throw Error(
      "Enter the 64 hexadecimal characters of the expected decision SHA-256.",
    );
  return digest === expected.trim().toLowerCase();
}

function compare(local, packet, on) {
  const incoming = packet.journal.events,
    scoped = caseJournal(local, packet.caseId);
  const events = scoped.events;
  let common = 0;
  while (
    common < events.length &&
    common < incoming.length &&
    events[common].hash === incoming[common].hash
  )
    common++;
  let relation;
  if (!events.length) relation = "absent";
  else if (common < Math.min(events.length, incoming.length)) relation = "fork";
  else if (events.length === incoming.length) relation = "same";
  else
    relation =
      events.length > incoming.length ? "local-later" : "local-earlier";
  const containsDecision = relation === "same" || relation === "local-later";
  const localCase = containsDecision ? replay(scoped)[0] : null;
  const latest = localCase ? events[localCase.decisions.at(-1).seq - 1] : null;
  return {
    relation,
    common,
    localCount: events.length,
    packetCount: incoming.length,
    status: localCase ? assess(localCase, on).status : null,
    latestDecision: latest
      ? {
          ref: latest.seq,
          digest: latest.hash,
          at: latest.at,
          disposition: latest.command.disposition,
        }
      : null,
    on,
  };
}

export function inspectDecision(
  packet,
  localBook,
  on = new Date().toISOString().slice(0, 10),
) {
  const item = verify(packet);
  const { events } = packet.journal;
  const signed = events.at(-1),
    decision = item.decisions.at(-1);
  const sources = new Map(item.sources.map((s) => [s.id, s]));
  const basis = decision.basis.map((row) => {
    const source = sources.get(row.sourceId),
      e = row.seq === null ? null : events[row.seq - 1];
    const access = openAccess(item, row.sourceId);
    return {
      source: { ...source },
      ...(access
        ? {
            access: {
              attemptId: access.attemptId,
              kind: access.kind,
              at: access.at,
              actor: access.actor,
              owner: access.owner,
              due: access.due,
              reason: access.reason,
            },
          }
        : {}),
      capture: e
        ? {
            ref: e.seq,
            digest: e.hash,
            at: e.at,
            actor: e.command.actor,
            observed: e.command.observed,
            stance: e.command.stance,
            locator: e.command.locator,
            excerpt: e.command.excerpt,
          }
        : null,
    };
  });
  return {
    caseId: item.id,
    title: item.title,
    question: item.question,
    decision: {
      ref: signed.seq,
      digest: signed.hash,
      at: signed.at,
      actor: decision.actor,
      disposition: decision.disposition,
      reason: decision.reason,
      status: assess(item, signed.at.slice(0, 10)).status,
      blockers: decision.blockers,
      basis,
    },
    comparison: localBook ? compare(localBook, packet, on) : null,
  };
}
