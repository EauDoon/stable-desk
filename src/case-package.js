import {
  append,
  appendCaseSuffix,
  caseJournal,
  MAX_BYTES,
  openAccess,
  replay,
  serializeBook,
} from "./casebook.js";

import {
  CASE_PACKAGE_FORMAT as FORMAT,
  packageJournal,
  parseUnambiguousJSON,
} from "./dispute.js";
export const MAX_PACKAGE_BYTES = MAX_BYTES + 1024;
const bytes = (text) => new TextEncoder().encode(text).length;

function checked(pack) {
  packageJournal(pack);
  const raw = serializeBook(pack.journal);
  if (bytes(raw) > MAX_BYTES)
    throw Error("Case journal exceeds the backup size limit.");
  const [item] = replay(pack.journal);
  return item;
}

export function exportCase(book, caseId) {
  const journal = caseJournal(book, caseId);
  if (!journal.events.length) throw Error("Unknown case.");
  return { format: FORMAT, caseId, journal };
}

export function parseCasePackage(raw) {
  if (typeof raw !== "string" || bytes(raw) > MAX_PACKAGE_BYTES)
    throw Error("Case package exceeds the file size limit.");
  const pack = parseUnambiguousJSON(raw);
  checked(pack);
  return pack;
}

function eventSummary(event) {
  return event
    ? { type: event.command.type, actor: event.command.actor, at: event.at }
    : null;
}

// Explain a fork even if both reviewers used the same name and timestamp.
function describeValue(value) {
  if (value === undefined) return "(absent)";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 300 ? text.slice(0, 299) + "…" : text;
}
function compareEvents(local, incoming) {
  const left = { ...local.command, recordedAt: local.at };
  const right = { ...incoming.command, recordedAt: incoming.at };
  const keys = [
    ...new Set([...Object.keys(left), ...Object.keys(right)]),
  ].sort();
  return keys
    .filter((k) => JSON.stringify(left[k]) !== JSON.stringify(right[k]))
    .map((field) => ({
      field,
      local: describeValue(left[field]),
      incoming: describeValue(right[field]),
    }));
}
function plan(book, pack, now) {
  const item = checked(pack);
  const local = caseJournal(book, pack.caseId).events,
    incoming = pack.journal.events;
  let common = 0;
  while (
    common < local.length &&
    common < incoming.length &&
    local[common].hash === incoming[common].hash
  )
    common++;
  let status;
  if (!local.length) status = "new";
  else if (common < Math.min(local.length, incoming.length)) status = "fork";
  else if (common < incoming.length) status = "extend";
  else if (common < local.length) status = "older";
  else status = "same";

  const summary = {
    status,
    caseId: item.id,
    title: item.title,
    common,
    localCount: local.length,
    incomingCount: incoming.length,
    additions:
      status === "new" || status === "extend" ? incoming.length - common : 0,
    localNext: eventSummary(local[common]),
    incomingNext: eventSummary(incoming[common]),
    archived: Boolean(item.archived),
    replacements: item.replacements.length,
    decisions: item.decisions.length,
    openEscalations: item.issues.filter((i) => !i.resolution).length,
    pendingAccess: item.sources.filter((s) => openAccess(item, s.id)).length,
    openDisputes: item.disputes.filter((d) => !d.resolution).length,
    tip: incoming.at(-1).hash,
    problem: null,
    differences:
      status === "fork" ? compareEvents(local[common], incoming[common]) : [],
  };
  let next = book;
  if (summary.additions) {
    try {
      if (incoming.at(-1).at > now)
        throw Error("Source review is ahead of the recipient clock.");
      // A fresh destination can adopt the existing chain exactly, including a
      // journal at the full byte limit. Existing histories are append-only.
      next = book.events.length
        ? appendCaseSuffix(book, incoming.slice(common), now)
        : structuredClone(pack.journal);
    } catch (e) {
      summary.problem = e.message;
    }
  }
  return { summary, next };
}
export function previewCase(book, pack, now = new Date().toISOString()) {
  return plan(book, pack, now).summary;
}
export function reconcileCase(book, pack, now = new Date().toISOString()) {
  const { summary, next } = plan(book, pack, now);
  if (summary.status === "fork")
    throw Error(
      "The two copies diverge. Inspect the first differing event; each history is preserved.",
    );
  if (summary.problem) throw Error(summary.problem);
  return next;
}

// Used by the standalone verifier. Results concern only the declared case.
export function inspectCase(pack) {
  const item = checked(pack),
    events = pack.journal.events;
  return {
    caseId: item.id,
    title: item.title,
    events: events.length,
    firstRecordedAt: events[0].at,
    lastRecordedAt: events.at(-1).at,
    caseDigest: events.at(-1).hash,
    sources: item.sources.map((source) => source.id),
    archived: Boolean(item.archived),
    replacements: item.replacements.length,
    decisions: item.decisions.length,
    openEscalations: item.issues.filter((issue) => !issue.resolution).length,
    pendingAccess: item.sources.filter((s) => openAccess(item, s.id)).length,
    openDisputes: item.disputes.filter((d) => !d.resolution).length,
  };
}

export function recordDispute(
  book,
  pack,
  { actor, reason, raw = JSON.stringify(pack) },
  now = new Date().toISOString(),
) {
  const review = previewCase(book, pack, now);
  if (review.status !== "fork" || !review.common)
    throw Error(
      "A dispute requires divergent histories from a shared case registration.",
    );
  const item = replay(book).find((c) => c.id === pack.caseId);
  if (item.disputes.some((d) => d.incomingTip === review.tip)) return book;
  const localTip = caseJournal(book, pack.caseId).events.at(-1).hash;
  return append(
    book,
    {
      type: "dispute",
      caseId: pack.caseId,
      actor,
      reason,
      common: review.common,
      localTip,
      incomingTip: review.tip,
      incomingRaw: raw,
    },
    now,
  );
}
