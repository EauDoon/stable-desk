// A portable, offline journal for human source-review cases. Digests detect
// accidental edits. They do not authenticate the reviewers named on this device.
import { sha256 } from "./sha256.js";
import { openDispute, closeDispute, reconsiderDispute } from "./dispute.js";

const FORMAT = "stable-desk-casebook/1";
const RECEIPT_FORMAT = "stable-desk-casebook/2";
export const MAX_BYTES = 2 * 1024 * 1024;
const MAX_EVENTS = 1500;
const ROOT = "0".repeat(64);
const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const byteLength = (text) => new TextEncoder().encode(text).length;
const person = (text) =>
  text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}
function fields(value, names) {
  requireThat(
    value && typeof value === "object" && !Array.isArray(value),
    "Expected a record.",
  );
  const keys = Object.keys(value);
  requireThat(
    keys.length === names.length && names.every((k) => Object.hasOwn(value, k)),
    "Record has missing or unexpected fields.",
  );
}
function label(value, name, max = 140) {
  requireThat(
    typeof value === "string" &&
      value.trim() &&
      value === value.trim() &&
      value.length <= max &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value),
    `Invalid ${name} (limit ${max} characters).`,
  );
}
function id(value, name) {
  requireThat(
    typeof value === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(value),
    `Invalid ${name} ID.`,
  );
}
function day(value) {
  requireThat(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    "Use a valid ISO calendar day.",
  );
  return value;
}
function instant(value) {
  requireThat(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString() === value,
    "Invalid event timestamp.",
  );
}
function choice(value, choices, name) {
  requireThat(choices.includes(value), `Unknown ${name}.`);
}
export function sourceURL(source) {
  label(source.url, "source URL", 1500);
  let url;
  try {
    url = new URL(source.url);
  } catch {
    throw new Error("Invalid source URL.");
  }
  requireThat(
    url.protocol === "https:" && !url.username && !url.password,
    "Use an HTTPS source URL without credentials.",
  );
  url.hash = "";
  return url;
}
function validateScope(sources, minimum) {
  const ids = new Set(),
    urls = new Set();
  for (const s of sources) {
    fields(s, ["id", "title", "publisher", "url"]);
    id(s.id, "source");
    label(s.title, "source title", 400);
    label(s.publisher, "publisher");
    const url = sourceURL(s).href;
    requireThat(
      !ids.has(s.id) && !urls.has(url),
      "Duplicate source ID or URL.",
    );
    ids.add(s.id);
    urls.add(url);
  }
  requireThat(
    minimum <= new Set(sources.map((s) => person(s.publisher))).size &&
      minimum <=
        new Set(
          sources.map((s) =>
            new URL(s.url).hostname.toLowerCase().replace(/^www\./, ""),
          ),
        ).size,
    "The source list cannot meet the chosen publisher and host minimum.",
  );
}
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
export function emptyBook() {
  return { format: FORMAT, events: [] };
}
export const serializeBook = (book) => JSON.stringify(book);

// Access is tracked against the registered edition, independently of its content.
export function openAccess(item, sourceId) {
  const latest = item.accessAttempts.findLast((a) => a.sourceId === sourceId);
  return latest && !latest.recovery && !latest.retiredBy ? latest : null;
}

// Use case-local capture order and original review time so a receipt can be
// resequenced without changing the evidence a renewal refers to.
function renewalReference(item, source, capture) {
  const { seq, at, renewedFrom, ...command } = capture;
  const ordinal = item.captures.indexOf(capture) + 1;
  return sha256(
    canonical(["stable-desk-renewal/1", source, ordinal, at, command]),
  );
}

export function renewalPlan(book, on = today(), withinDays = 7) {
  day(on);
  requireThat(
    Number.isInteger(withinDays) && withinDays >= 0 && withinDays <= 90,
    "Choose a renewal window between 0 and 90 whole days.",
  );
  const rows = [];
  for (const item of replay(book)) {
    if (item.archived) continue;
    for (const { source, latest, access } of assess(item, on).coverage) {
      if (latest?.stance !== "supports" || access || latest.observed > on)
        continue;
      const expiry = Date.parse(latest.observed) + (item.maxAge + 1) * DAY;
      const daysUntil = (expiry - Date.parse(on)) / DAY;
      if (daysUntil > withinDays) continue;
      rows.push({
        caseId: item.id,
        title: item.title,
        owner: item.owner,
        sourceId: source.id,
        source,
        capture: latest,
        observed: latest.observed,
        expiresOn: new Date(expiry).toISOString().split("T")[0],
        daysUntil,
        captureRef: renewalReference(item, source, latest),
      });
    }
  }
  return rows.sort(
    (a, b) =>
      a.daysUntil - b.daysUntil ||
      a.caseId.localeCompare(b.caseId) ||
      a.sourceId.localeCompare(b.sourceId),
  );
}

export function assess(item, on = today()) {
  day(on);
  const blockers = [],
    publishers = new Set(),
    hosts = new Set();
  const coverage = item.sources.map((source) => {
    const latest =
      item.captures.findLast((c) => c.sourceId === source.id) ?? null;
    const age = latest
      ? (Date.parse(on) - Date.parse(latest.observed)) / DAY
      : null;
    let condition = latest?.stance ?? "missing";
    if (age !== null && (age > item.maxAge || age < 0)) condition = "stale";
    const contentCondition = condition;
    const access = openAccess(item, source.id);
    if (access) condition = "access-failed";
    if (condition !== "supports") blockers.push(`${source.id}: ${condition}`);
    else {
      publishers.add(person(source.publisher));
      hosts.add(
        new URL(source.url).hostname.toLowerCase().replace(/^www\./, ""),
      );
    }
    return { source, latest, condition, contentCondition, access };
  });
  const minimum = item.minPublishers;
  if (publishers.size < minimum || hosts.size < minimum)
    blockers.push(
      `Needs ${minimum} distinct supporting publisher label(s) and host(s).`,
    );
  for (const issue of item.issues.filter((i) => !i.resolution))
    blockers.push(`Open escalation: ${issue.issueId}`);
  for (const dispute of item.disputes.filter((d) => !d.resolution))
    blockers.push(`Open disputed branch: ${dispute.incomingTip}`);
  const decision = item.decisions.at(-1);
  let status = "unreviewed";
  if (decision) {
    if (
      item.lastBasis > decision.seq ||
      (decision.disposition === "accept" && blockers.length)
    )
      status = "reopened";
    else status = decision.disposition === "hold" ? "held" : "current";
  }
  if (item.archived)
    return { blockers, coverage, status: "archived", evidenceStatus: status };
  return { blockers, coverage, status };
}

export function archiveBlockers(item) {
  const reasons = [];
  for (const issue of item.issues)
    if (!issue.resolution) reasons.push(`Open escalation: ${issue.issueId}`);
  for (const source of item.sources) {
    const attempt = openAccess(item, source.id);
    if (attempt)
      reasons.push(`Open access retry: ${source.id} · ${attempt.attemptId}`);
  }
  for (const dispute of item.disputes)
    if (!dispute.resolution)
      reasons.push(`Open disputed branch: ${dispute.incomingTip}`);
  return reasons;
}

function dutyRow(item, kind, record) {
  const escalation = kind === "escalation";
  const dutyId = escalation ? record.issueId : record.attemptId;
  const sourceId = escalation ? record.currentSourceId : record.sourceId;
  const source = item.sources.find((s) => s.id === sourceId);
  const level = escalation ? record.severity : record.kind;
  // Receipt sequence numbers are workspace-specific. The previous transfer's
  // tip prevents a later return to the same owner from reusing an old pin.
  const fromRef = sha256(
    canonical([
      "stable-desk-duty/1",
      item.id,
      kind,
      dutyId,
      source,
      record.sourceId,
      record.at,
      record.actor,
      record.owner,
      record.due,
      record.reason,
      level,
      record.assignmentTip ?? null,
    ]),
  );
  return {
    caseId: item.id,
    title: item.title,
    kind,
    dutyId,
    sourceId,
    source,
    level,
    due: record.due,
    owner: record.owner,
    ownerKey: person(record.owner),
    reason: record.reason,
    fromRef,
    transferred: Boolean(record.assignmentTip),
    response: record.response?.fromRef === fromRef ? record.response : null,
  };
}

export function responseLabel(response) {
  if (response?.outcome === "needs-cover") return "Needs cover";
  if (response?.outcome === "acknowledged") return "Acknowledged";
  return "Awaiting response";
}

function queuedResponse(item, kind, record) {
  if (!record.assignmentTip) return "";
  return " · " + responseLabel(dutyRow(item, kind, record).response);
}

export function dutyRoster(book, owner = null) {
  return openDutyRows(replay(book), owner);
}

export function openDutyRows(cases, owner = null) {
  if (owner !== null) label(owner, "current duty owner", 80);
  const wanted = owner === null ? null : person(owner);
  const rows = [];
  for (const item of cases) {
    if (item.archived) continue;
    for (const issue of item.issues) {
      if (
        !issue.resolution &&
        (wanted === null || wanted === person(issue.owner))
      )
        rows.push(dutyRow(item, "escalation", issue));
    }
    for (const source of item.sources) {
      const access = openAccess(item, source.id);
      if (access && (wanted === null || wanted === person(access.owner)))
        rows.push(dutyRow(item, "access-retry", access));
    }
  }
  return rows.sort(
    (a, b) =>
      a.due.localeCompare(b.due) ||
      a.caseId.localeCompare(b.caseId) ||
      a.kind.localeCompare(b.kind) ||
      a.dutyId.localeCompare(b.dutyId),
  );
}

export function transferDuties(
  book,
  fromOwner,
  pins,
  details,
  at = new Date().toISOString(),
) {
  label(fromOwner, "current duty owner", 80);
  requireThat(
    Array.isArray(pins) &&
      pins.length &&
      pins.length <= MAX_EVENTS &&
      new Set(pins).size === pins.length,
    "Select one or more distinct open duties.",
  );
  const rows = new Map(
    dutyRoster(book, fromOwner).map((row) => [row.fromRef, row]),
  );
  const commands = pins.map((fromRef) => {
    const row = rows.get(fromRef);
    requireThat(
      row,
      "A selected duty or assignment changed. Review the current roster.",
    );
    return {
      type: "transfer-duty",
      caseId: row.caseId,
      kind: row.kind,
      dutyId: row.dutyId,
      fromRef,
      owner: details?.owner,
      actor: details?.actor,
      reason: details?.reason,
    };
  });
  return appendCommands(book, commands, at);
}

const schema = {
  "respond-duty": [
    "kind",
    "dutyId",
    "fromRef",
    "previousResponse",
    "outcome",
    "reason",
  ],
  "transfer-duty": ["kind", "dutyId", "fromRef", "owner", "reason"],
  archive: ["retirementId", "kind", "reason"],
  reactivate: ["retirementId", "owner", "due", "reason"],
  open: ["title", "question", "owner", "due", "maxAge", "sources"],
  capture: ["sourceId", "observed", "locator", "excerpt", "stance"],
  "access-failure": ["sourceId", "attemptId", "kind", "owner", "due", "reason"],
  escalate: ["issueId", "sourceId", "severity", "owner", "due", "reason"],
  resolve: ["issueId", "reason"],
  decide: ["disposition", "reason"],
  reschedule: ["owner", "due", "reason"],
  replace: ["sourceId", "source", "reason"],
  dispute: ["reason", "common", "localTip", "incomingTip", "incomingRaw"],
  reconsider: ["reason", "incomingTip", "rulingHash", "evidenceRef"],
  adjudicate: [
    "reason",
    "incomingTip",
    "outcome",
    "localRef",
    "incomingRef",
    "followUp",
  ],
};

// The local event timestamp orders this browser's journal. A portable receipt
// also carries the source review time used for decisions and historical views.
export const eventTime = (event) => event.recordedAt ?? event.at;
function apply(cases, event, history, budget, depth, scopes) {
  const { command: c, seq } = event;
  const at = eventTime(event);
  const when = at.slice(0, 10);
  requireThat(
    c && Object.hasOwn(schema, c.type),
    "Unknown casebook operation.",
  );
  const extra = [];
  if (c.type === "open" && Object.hasOwn(c, "minPublishers"))
    extra.push("minPublishers");
  if (c.type === "capture" && Object.hasOwn(c, "retryOf"))
    extra.push("retryOf");
  if (c.type === "capture" && Object.hasOwn(c, "renewalOf"))
    extra.push("renewalOf");
  fields(c, ["type", "caseId", "actor", ...schema[c.type], ...extra]);
  id(c.caseId, "case");
  label(c.actor, "reviewer", 80);
  const item = cases.get(c.caseId);
  if (item) {
    requireThat(
      at >= item.lastEventAt,
      "Case event time precedes its previous review.",
    );
    item.lastEventAt = at;
  }
  const record = { ...c, seq, at };
  if (c.type === "open") {
    requireThat(
      !item && cases.size < 100,
      "Case already exists or case limit reached.",
    );
    label(c.title, "title");
    label(c.question, "research question", 1000);
    label(c.owner, "case owner", 80);
    requireThat(day(c.due) >= when, "Case deadline precedes registration.");
    requireThat(
      Number.isInteger(c.maxAge) && c.maxAge >= 1 && c.maxAge <= 365,
      "Evidence age must be 1 to 365 days.",
    );
    requireThat(
      Array.isArray(c.sources) &&
        c.sources.length > 0 &&
        c.sources.length <= 20,
      "Choose 1 to 20 sources.",
    );
    const minimum = Object.hasOwn(c, "minPublishers") ? c.minPublishers : 2;
    requireThat(
      Number.isInteger(minimum) && minimum >= 1 && minimum <= 20,
      "Minimum publishers must be 1 to 20.",
    );
    validateScope(c.sources, minimum);
    cases.set(c.caseId, {
      ...record,
      minPublishers: minimum,
      id: c.caseId,
      captures: [],
      archived: null,
      retirements: [],
      accessAttempts: [],
      issues: [],
      decisions: [],
      assignments: [],
      dutyTransfers: [],
      dutyResponses: [],
      replacements: [],
      disputes: [],
      lastBasis: seq,
      lastEventAt: at,
    });
    return;
  }
  requireThat(item, "Unknown case.");
  requireThat(
    !item.archived || c.type === "reactivate",
    "Reactivate this archived case before changing its review.",
  );
  if (Object.hasOwn(c, "sourceId")) {
    requireThat(
      item.sources.some((s) => s.id === c.sourceId),
      "Source is outside the case scope.",
    );
  }
  if (Object.hasOwn(c, "reason")) label(c.reason, "rationale", 2500);
  if (c.type === "capture") {
    requireThat(
      day(c.observed) <= when,
      "An observation cannot be in the future.",
    );
    choice(c.stance, ["supports", "contradicts", "unclear"], "evidence stance");
    label(c.locator, "source locator", 400);
    label(c.excerpt, "observation text", 4000);
    const latest = item.captures.findLast((row) => row.sourceId === c.sourceId);
    requireThat(
      !latest || c.observed >= latest.observed,
      "Observation predates the last observation for this source.",
    );
    if (Object.hasOwn(c, "renewalOf")) {
      const source = item.sources.find((s) => s.id === c.sourceId);
      requireThat(
        !Object.hasOwn(c, "retryOf") && !openAccess(item, c.sourceId),
        "Use the linked access recovery for a pending failed check.",
      );
      requireThat(
        latest?.stance === "supports" &&
          typeof c.renewalOf === "string" &&
          c.renewalOf === renewalReference(item, source, latest),
        "The renewal must reference the latest supporting capture of this edition.",
      );
      requireThat(
        c.observed > latest.observed &&
          Date.parse(when) - Date.parse(c.observed) <= item.maxAge * DAY,
        "A renewal needs a fresh observation on a later UTC day than its predecessor.",
      );
      record.renewedFrom = latest.seq;
    }
    let recovery = null;
    if (Object.hasOwn(c, "retryOf")) {
      id(c.retryOf, "retry attempt");
      recovery = openAccess(item, c.sourceId);
      requireThat(
        recovery && recovery.attemptId === c.retryOf,
        "Select the current failed attempt for this exact source.",
      );
      requireThat(
        c.observed >= recovery.at.slice(0, 10) &&
          Date.parse(when) - Date.parse(c.observed) <= item.maxAge * DAY,
        "Recovery needs a fresh observation dated on or after the failed attempt.",
      );
    }
    requireThat(
      recovery ||
        !latest ||
        ["observed", "locator", "excerpt", "stance"].some(
          (k) => latest[k] !== c[k],
        ),
      "Observation duplicates the latest entry.",
    );
    item.captures.push(record);
    if (recovery) recovery.recovery = record;
  } else if (c.type === "access-failure") {
    id(c.attemptId, "access attempt");
    requireThat(
      !item.accessAttempts.some((a) => a.attemptId === c.attemptId),
      "Access attempt ID already exists in this case.",
    );
    choice(c.kind, ["unavailable", "restricted", "removed"], "access result");
    label(c.owner, "retry owner", 80);
    requireThat(
      day(c.due) >= when,
      "Retry deadline precedes the failed access check.",
    );
    const previous = openAccess(item, c.sourceId);
    if (previous) previous.supersededBy = c.attemptId;
    item.accessAttempts.push({
      ...record,
      supersededBy: null,
      retiredBy: null,
      recovery: null,
    });
  } else if (c.type === "escalate") {
    id(c.issueId, "escalation");
    requireThat(
      !item.issues.some((i) => i.issueId === c.issueId),
      "Escalation ID already exists.",
    );
    choice(c.severity, ["normal", "high", "critical"], "severity");
    label(c.owner, "escalation owner", 80);
    requireThat(
      day(c.due) >= when,
      "Escalation deadline precedes registration.",
    );
    item.issues.push({
      ...record,
      currentSourceId: c.sourceId,
      followUpFrom: { seq, at },
      resolution: null,
    });
  } else if (c.type === "transfer-duty" || c.type === "respond-duty") {
    choice(c.kind, ["escalation", "access-retry"], "duty type");
    id(c.dutyId, "duty");
    const duty =
      c.kind === "escalation"
        ? item.issues.find((i) => i.issueId === c.dutyId && !i.resolution)
        : item.accessAttempts.find(
            (a) =>
              a.attemptId === c.dutyId &&
              !a.recovery &&
              !a.supersededBy &&
              !a.retiredBy,
          );
    requireThat(duty, "No open duty with this type and ID.");
    const row = dutyRow(item, c.kind, duty);
    requireThat(
      c.fromRef === row.fromRef,
      "The assignment or source changed. Select the current duty.",
    );
    if (c.type === "respond-duty") {
      requireThat(
        row.transferred,
        "This duty has no shift handoff to respond to.",
      );
      requireThat(
        person(c.actor) === row.ownerKey,
        "The response must name the assigned recipient.",
      );
      choice(c.outcome, ["acknowledged", "needs-cover"], "recipient response");
      requireThat(
        c.previousResponse === (row.response?.tip ?? null),
        "The recipient response changed. Read the latest response first.",
      );
      requireThat(
        c.outcome !== row.response?.outcome,
        "This response is already recorded.",
      );
      // Use the original event time so a delayed recipient can verify the reply chain.
      duty.response = {
        ...record,
        sourceId: row.sourceId,
        owner: duty.owner,
        due: duty.due,
        tip: sha256(canonical(["stable-desk-duty-response/1", c, at])),
      };
      item.dutyResponses.push(duty.response);
      return;
    }
    label(c.owner, "new duty owner", 80);
    requireThat(
      person(c.owner) !== row.ownerKey,
      "Choose a different duty owner.",
    );
    item.dutyTransfers.push({
      ...record,
      previousOwner: duty.owner,
      sourceId: row.sourceId,
      due: duty.due,
    });
    duty.owner = c.owner;
    duty.assignmentTip = sha256(canonical([c, at]));
    return;
  } else if (c.type === "resolve") {
    const issue = item.issues.find((i) => i.issueId === c.issueId);
    requireThat(issue && !issue.resolution, "No open escalation with this ID.");
    requireThat(
      person(c.actor) !== person(issue.actor),
      "Resolution requires a reviewer other than the escalator.",
    );
    const capture = item.captures.findLast(
      (row) => row.sourceId === issue.currentSourceId,
    );
    requireThat(
      capture &&
        capture.seq > issue.followUpFrom.seq &&
        capture.observed >= issue.followUpFrom.at.slice(0, 10),
      "Record follow-up evidence for the escalated source first.",
    );
    issue.resolution = { ...record, evidenceSeq: capture.seq };
  } else if (c.type === "replace") {
    const index = item.sources.findIndex((source) => source.id === c.sourceId);
    const previousSource = item.sources[index];
    // Old journal commands must keep their original source arrays and metadata.
    const nextScope = item.sources.map((source, i) =>
      i === index ? c.source : source,
    );
    validateScope(nextScope, item.minPublishers);
    requireThat(
      c.source.id !== previousSource.id &&
        !item.replacements.some((change) => change.sourceId === c.source.id),
      "Use a new source ID. Retired IDs remain reserved for historical citations.",
    );
    requireThat(
      sourceURL(c.source).href !== sourceURL(previousSource).href,
      "Choose a different source URL. Record a new capture for revisions at the same URL.",
    );
    const transferredIssues = [];
    for (const issue of item.issues) {
      if (!issue.resolution && issue.currentSourceId === c.sourceId) {
        issue.currentSourceId = c.source.id;
        issue.followUpFrom = { seq, at };
        transferredIssues.push(issue.issueId);
      }
    }
    const pendingAccess = openAccess(item, c.sourceId);
    if (pendingAccess)
      pendingAccess.retiredBy = { sourceId: c.source.id, seq, at };
    item.sources = nextScope;
    item.replacements.push({ ...record, previousSource, transferredIssues });
  } else if (["dispute", "adjudicate", "reconsider"].includes(c.type)) {
    const scoped = scopedPrefix(history, item.id, seq - 1, scopes);
    charge(budget, scoped.events.length);
    if (c.type === "dispute") {
      openDispute(
        item,
        record,
        scoped,
        (incoming) =>
          project(incoming, incoming.events.length, budget, depth + 1),
        MAX_BYTES,
      );
    } else {
      const signed = signNext(scoped.events, { at, command: c });
      if (c.type === "reconsider")
        reconsiderDispute(item, record, scoped, signed);
      else closeDispute(item, record, scoped, person, signed);
    }
  } else if (c.type === "archive") {
    id(c.retirementId, "retirement");
    requireThat(
      !item.retirements.some((r) => r.retirementId === c.retirementId),
      "Retirement ID already exists.",
    );
    choice(c.kind, ["concluded", "withdrawn"], "retirement outcome");
    const duties = archiveBlockers(item);
    requireThat(
      !duties.length,
      `Finish outstanding work before archiving. ${duties.join(" · ")}`,
    );
    requireThat(
      c.kind !== "concluded" || assess(item, when).status === "current",
      "Concluding a case requires a current accepted decision.",
    );
    const retirement = {
      ...record,
      owner: item.owner,
      due: item.due,
      decisionSeq: item.decisions.at(-1)?.seq ?? null,
      reactivation: null,
    };
    item.retirements.push(retirement);
    item.archived = retirement;
    return;
  } else if (c.type === "reactivate") {
    requireThat(
      item.archived && item.archived.retirementId === c.retirementId,
      "Choose the current retirement record to reactivate this case.",
    );
    label(c.owner, "case owner", 80);
    requireThat(
      day(c.due) >= when,
      "New review deadline precedes reactivation.",
    );
    item.archived.reactivation = record;
    item.archived = null;
    item.owner = c.owner;
    item.due = c.due;
  } else if (c.type === "reschedule") {
    label(c.owner, "case owner", 80);
    requireThat(
      day(c.due) >= when,
      "New review deadline precedes reassignment.",
    );
    requireThat(
      person(c.owner) !== person(item.owner) || c.due !== item.due,
      "Change the owner or review date.",
    );
    item.assignments.push({
      ...record,
      previousOwner: item.owner,
      previousDue: item.due,
    });
    item.owner = c.owner;
    item.due = c.due;
  } else if (c.type === "decide") {
    choice(c.disposition, ["accept", "hold"], "disposition");
    const result = assess(item, when);
    if (c.disposition === "accept") {
      requireThat(!result.blockers.length, result.blockers.join(" "));
      const authors = [
        item.owner,
        ...result.coverage.map((r) => r.latest.actor),
      ].map(person);
      requireThat(
        !authors.includes(person(c.actor)),
        "Acceptance requires a reviewer other than the case owner and current evidence authors.",
      );
    }
    item.decisions.push({
      ...record,
      basis: result.coverage.map((r) => ({
        sourceId: r.source.id,
        seq: r.latest?.seq ?? null,
      })),
      blockers: result.blockers,
    });
    return;
  }
  item.lastBasis = seq;
}

// Bound nested branch proofs as well as stored bytes. The same budget is used
// when appending and reopening, so a successful save can always be replayed.
const replayBudget = () => ({ remaining: 25000 });
function charge(budget, work) {
  budget.remaining -= work;
  requireThat(
    budget.remaining >= 0,
    "Fork archive replay exceeds the verification work limit.",
  );
}
function project(book, through, budget = replayBudget(), depth = 0) {
  requireThat(depth <= 4, "Fork archive nesting exceeds four levels.");
  fields(book, ["format", "events"]);
  requireThat(
    [FORMAT, RECEIPT_FORMAT].includes(book.format) &&
      Array.isArray(book.events) &&
      book.events.length <= MAX_EVENTS,
    "Unsupported or oversized casebook.",
  );
  requireThat(
    Number.isSafeInteger(through) &&
      through >= 0 &&
      through <= book.events.length,
    "Invalid historical revision.",
  );
  charge(budget, through);
  const cases = new Map(),
    scopes = new Map();
  let previous = ROOT,
    lastAt = "";
  for (let i = 0; i < through; i++) {
    const e = book.events[i];
    const hasReceipt =
      book.format === RECEIPT_FORMAT && e && Object.hasOwn(e, "recordedAt");
    fields(e, [
      "seq",
      "at",
      "previous",
      "command",
      "hash",
      ...(hasReceipt ? ["recordedAt"] : []),
    ]);
    if (hasReceipt) {
      instant(e.recordedAt);
      requireThat(
        e.recordedAt <= e.at,
        "The source review time is after its receipt.",
      );
    }
    instant(e.at);
    requireThat(
      e.seq === i + 1 && e.at >= lastAt && e.previous === previous,
      "Casebook event sequence is broken.",
    );
    apply(cases, e, book.events, budget, depth, scopes);
    const { hash, ...body } = e;
    requireThat(hash === sha256(canonical(body)), "Casebook digest mismatch.");
    previous = hash;
    lastAt = e.at;
  }
  return cases;
}
export function replay(book, through = book.events.length) {
  return [...project(book, through).values()];
}
export function validateBook(raw) {
  requireThat(
    typeof raw === "string" && byteLength(raw) <= MAX_BYTES,
    "Casebook exceeds the backup size limit.",
  );
  const book = JSON.parse(raw);
  replay(book, book?.events?.length);
  return book;
}
function signNext(events, body) {
  const event = {
    seq: events.length + 1,
    previous: events.at(-1)?.hash ?? ROOT,
    ...body,
  };
  return { ...event, hash: sha256(canonical(event)) };
}
function writeEvent(events, body) {
  const signed = signNext(events, body);
  events.push(signed);
  return signed;
}

// Portable event numbers and hashes depend only on the selected case. None
// of the source journal's positions, receipt times or sibling tips carry over.
export function caseJournal(book, caseId) {
  project(book, book.events.length);
  return scopedPrefix(book.events, caseId, book.events.length);
}
function scopedPrefix(history, caseId, through, scopes) {
  // A case may carry several recorded forks. Reuse the case-local chain
  // within one replay instead of hashing the full prefix for every dispute.
  const cursor = scopes?.get(caseId) ?? { through: 0, journal: emptyBook() };
  const scoped = cursor.journal;
  for (let i = cursor.through; i < through; i++) {
    const entry = history[i];
    if (entry.command.caseId === caseId)
      writeEvent(scoped.events, {
        at: eventTime(entry),
        command: structuredClone(entry.command),
      });
  }
  if (!scopes) return scoped;
  cursor.through = through;
  scopes.set(caseId, cursor);
  return { format: scoped.format, events: [...scoped.events] };
}

function appendBatch(book, records, receivedAt) {
  const budget = replayBudget(),
    scopes = new Map();
  const cases = project(book, book.events.length, budget);
  charge(budget, records.length);
  requireThat(
    book.events.length + records.length <= MAX_EVENTS,
    "Casebook event limit reached.",
  );
  instant(receivedAt);
  const last = book.events.at(-1);
  requireThat(
    !last || receivedAt >= last.at,
    "Clock precedes the last recorded event.",
  );
  const events = [...book.events];
  let format = book.format;
  for (const { command, recordedAt } of records) {
    const body = { at: receivedAt, command: structuredClone(command) };
    if (recordedAt !== undefined) {
      instant(recordedAt);
      requireThat(
        recordedAt <= receivedAt,
        "Source review is ahead of the recipient clock.",
      );
      body.recordedAt = recordedAt;
      format = RECEIPT_FORMAT;
    }
    const event = writeEvent(events, body);
    apply(cases, event, events, budget, 0, scopes);
  }
  const next = { format, events };
  requireThat(
    byteLength(serializeBook(next)) <= MAX_BYTES,
    "Casebook size limit reached.",
  );
  return next;
}
export function append(book, command, at = new Date().toISOString()) {
  return appendBatch(book, [{ command }], at);
}
// Apply an entire local review action before returning a new immutable journal.
export function appendCommands(book, commands, at = new Date().toISOString()) {
  return appendBatch(
    book,
    commands.map((command) => ({ command })),
    at,
  );
}
export function appendCaseSuffix(book, suffix, receivedAt) {
  return appendBatch(
    book,
    suffix.map((e) => ({ command: e.command, recordedAt: e.at })),
    receivedAt,
  );
}
export function changes(item, sourceId) {
  const captures = item.captures.filter((c) => c.sourceId === sourceId);
  return captures.slice(1).map((after, i) => {
    const before = captures[i];
    return {
      before,
      after,
      fields: ["observed", "locator", "excerpt", "stance"].filter(
        (k) => before[k] !== after[k],
      ),
    };
  });
}
export function queue(book, on = today()) {
  day(on);
  const rows = [];
  for (const item of replay(book)) {
    if (item.archived) continue;
    const common = { caseId: item.id, title: item.title };
    for (const issue of item.issues.filter((i) => !i.resolution))
      rows.push({
        ...common,
        owner: issue.owner,
        due: issue.due,
        reason: `${issue.severity} escalation ${issue.issueId} · ${issue.currentSourceId}: ${issue.reason}${queuedResponse(item, "escalation", issue)}`,
        priority:
          issue.severity === "critical" ? 0 : issue.severity === "high" ? 1 : 2,
      });
    const result = assess(item, on);
    for (const { source, access } of result.coverage) {
      if (access)
        rows.push({
          ...common,
          kind: "access-retry",
          sourceId: source.id,
          attemptId: access.attemptId,
          owner: access.owner,
          due: access.due,
          reason: `Retry source access: ${source.id} · ${access.kind} · ${access.reason}${queuedResponse(item, "access-retry", access)}`,
          priority: access.due <= on ? 2 : 3,
        });
    }
    if (result.status !== "current" || item.due <= on)
      rows.push({
        ...common,
        owner: item.owner,
        due: item.due,
        reason: [result.status, ...result.blockers].join(" · "),
        priority: item.due <= on ? 2 : 3,
      });
  }
  return rows.sort(
    (a, b) =>
      a.priority - b.priority ||
      a.due.localeCompare(b.due) ||
      a.caseId.localeCompare(b.caseId),
  );
}
export function brief(book, caseId, on = today()) {
  const scoped = caseJournal(book, caseId);
  const [item] = replay(scoped);
  requireThat(item, "Unknown case.");
  const result = assess(item, on);
  const lines = [
    item.title,
    item.question,
    `Case ${item.id} · ${result.status} on ${on}`,
    `Owner: ${item.owner} · due ${item.due} · evidence window ${item.maxAge} days · minimum publishers and hosts ${item.minPublishers}`,
    `Case-local journal through event ${scoped.events.length}: ${scoped.events.at(-1)?.hash}`,
    "",
    "Source coverage",
  ];
  for (const { source, latest, condition } of result.coverage) {
    lines.push(
      `${source.id} · ${source.publisher} · ${source.title} · ${condition}`,
      source.url,
    );
    if (latest)
      lines.push(
        `#${latest.seq} · observed ${latest.observed} · ${latest.actor} · ${latest.locator}`,
        latest.excerpt,
      );
  }
  lines.push(
    "",
    "Open review requirements",
    ...(result.blockers.length ? result.blockers : ["None"]),
  );
  if (item.retirements.length) {
    lines.push("", "Case retirement history");
    for (const r of item.retirements) {
      lines.push(
        `#${r.seq} · ${r.at} · ${r.actor} · ${r.kind} · ${r.retirementId}: ${r.reason}`,
        `Owner at retirement: ${r.owner} · review due ${r.due} · last decision ${r.decisionSeq === null ? "none" : "#" + r.decisionSeq}`,
      );
      if (r.reactivation) {
        const resumed = r.reactivation;
        lines.push(
          `Reactivated at #${resumed.seq} · ${resumed.at} · ${resumed.actor}: ${resumed.reason}`,
          `Assigned to ${resumed.owner} · due ${resumed.due}`,
        );
      } else lines.push("Case remains archived.");
    }
  }
  if (item.dutyTransfers.length) {
    lines.push("", "Duty handoff history");
    for (const transfer of item.dutyTransfers)
      lines.push(
        `#${transfer.seq} · ${transfer.at} · ${transfer.actor} · ${transfer.kind} ${transfer.dutyId} · ${transfer.sourceId}`,
        `${transfer.previousOwner} → ${transfer.owner} · due ${transfer.due} · ${transfer.reason}`,
      );
  }
  if (item.dutyResponses.length) {
    lines.push("", "Recipient response history");
    for (const reply of item.dutyResponses)
      lines.push(
        `#${reply.seq} · ${reply.at} · ${reply.actor} · ${reply.kind} ${reply.dutyId} · ${reply.sourceId} · ${reply.outcome} · ${reply.reason}`,
      );
  }
  const assigned = openDutyRows([item]).filter((row) => row.transferred);
  if (assigned.length) {
    lines.push("", "Current transferred duties");
    for (const row of assigned)
      lines.push(
        `${row.dutyId} · ${row.sourceId} · ${row.owner} · due ${row.due} · ${responseLabel(row.response)}`,
      );
  }
  const renewals = item.captures.filter((c) => c.renewalOf);
  if (renewals.length) {
    lines.push("", "Evidence renewals");
    const bySeq = new Map(item.captures.map((c) => [c.seq, c]));
    for (const current of renewals) {
      const prior = bySeq.get(current.renewedFrom);
      lines.push(
        `#${current.seq} · ${current.sourceId} · ${current.actor} · observed ${current.observed} · ${current.stance}`,
        `Renewed capture #${prior.seq} · observed ${prior.observed} · ${prior.locator} · ${prior.excerpt}`,
        `Reread · ${current.locator} · ${current.excerpt}`,
        `Predecessor reference · ${current.renewalOf}`,
      );
    }
  }
  if (item.accessAttempts.length) {
    lines.push("", "Source access checks");
    const sources = new Map(
      [...item.sources, ...item.replacements.map((r) => r.previousSource)].map(
        (source) => [source.id, source],
      ),
    );
    for (const check of item.accessAttempts) {
      const source = sources.get(check.sourceId);
      lines.push(
        `#${check.seq} · ${check.at} · ${check.actor} · ${check.sourceId} · ${source.url} · ${check.kind}: ${check.reason}`,
        `Attempt ${check.attemptId} · retry owner ${check.owner} · due ${check.due}`,
      );
      if (check.recovery) {
        const r = check.recovery;
        lines.push(
          `Access restored by capture #${r.seq} · ${r.at} · ${r.actor} · observed ${r.observed} · ${r.stance} · ${r.locator}: ${r.excerpt}`,
        );
      } else if (check.supersededBy)
        lines.push(`Superseded by attempt ${check.supersededBy}`);
      else if (check.retiredBy)
        lines.push(
          `Source retired at #${check.retiredBy.seq}; successor ${check.retiredBy.sourceId}`,
        );
      else lines.push("Retry pending");
    }
  }
  lines.push("", "Escalations");
  for (const issue of item.issues) {
    lines.push(
      `${issue.issueId} · ${issue.sourceId} · ${issue.severity} · assigned to ${issue.owner} · due ${issue.due} · raised by ${issue.actor}: ${issue.reason}`,
    );
    if (issue.currentSourceId !== issue.sourceId)
      lines.push(
        `Follow-up source: ${issue.currentSourceId} (transferred at #${issue.followUpFrom.seq})`,
      );
    if (issue.resolution)
      lines.push(
        `Resolved by ${issue.resolution.actor} against evidence #${issue.resolution.evidenceSeq}: ${issue.resolution.reason}`,
      );
  }
  if (item.replacements.length) {
    lines.push("", "Source succession");
    for (const change of item.replacements) {
      const previous = change.previousSource,
        next = change.source;
      lines.push(
        `#${change.seq} · ${change.at} · ${change.actor}: ${change.reason}`,
        `Retired: ${previous.id} · ${previous.publisher} · ${previous.title} · ${previous.url}`,
        `Successor: ${next.id} · ${next.publisher} · ${next.title} · ${next.url}`,
      );
      if (change.transferredIssues.length)
        lines.push(
          `Transferred escalations: ${change.transferredIssues.join(", ")}`,
        );
    }
  }
  if (item.assignments.length) {
    lines.push("", "Assignment history");
    for (const a of item.assignments)
      lines.push(
        `#${a.seq} · ${a.previousOwner} (${a.previousDue}) → ${a.owner} (${a.due}) · ${a.actor}: ${a.reason}`,
      );
  }
  if (item.disputes.length) {
    lines.push("", "Contested branch reviews");
    for (const dispute of item.disputes) {
      lines.push(
        `#${dispute.seq} · ${dispute.actor} · ${dispute.at} · ${dispute.reason}`,
        `Common case events: ${dispute.common} · local tip ${dispute.localTip} · peer tip ${dispute.incomingTip}`,
      );
      for (const challenge of dispute.reconsiderations) {
        const r = challenge.prior;
        const evidence = scoped.events[challenge.evidenceRef - 1];
        lines.push(
          `Prior ruling #${r.caseRef} · ${r.caseHash} · ${r.outcome} · ${r.actor} · ${r.at}: ${r.reason}`,
          `Original citations: local #${r.localRef} ${r.localHash}, incoming #${r.incomingRef} ${r.incomingHash}`,
          `Local: ${JSON.stringify(dispute.localJournal.events[r.localRef - 1].command)}`,
          `Incoming: ${JSON.stringify(dispute.incomingJournal.events[r.incomingRef - 1].command)}`,
        );
        if (r.followUpHash)
          lines.push(
            `Prior follow-up #${r.followUp} · ${r.followUpHash}: ${scoped.events[r.followUp - 1].command.excerpt}`,
          );
        lines.push(
          `Reconsidered at #${challenge.caseRef} · ${challenge.caseHash} · ${challenge.at} · ${challenge.actor}: ${challenge.reason}`,
          `New evidence #${challenge.evidenceRef} · ${challenge.evidenceHash} · ${evidence.command.sourceId} · observed ${evidence.command.observed} · ${evidence.command.locator}: ${evidence.command.excerpt}`,
        );
      }
      const resolution = dispute.resolution;
      if (!resolution) {
        lines.push("Open dispute");
        continue;
      }
      lines.push(
        `${resolution.outcome} · ${resolution.actor} · ${resolution.at}: ${resolution.reason}`,
      );
      for (const [name, journal, ref] of [
        ["Local", dispute.localJournal, resolution.localRef],
        ["Peer", dispute.incomingJournal, resolution.incomingRef],
      ]) {
        const cited = journal.events[ref - 1],
          command = cited.command;
        lines.push(
          `${name} #${ref} · ${cited.hash} · ${cited.at} · ${command.actor} · ${command.type}`,
          command.excerpt ?? command.reason ?? command.title ?? "",
        );
      }
      if (resolution.followUpHash)
        lines.push(
          `Follow-up case event #${resolution.followUp} · ${resolution.followUpHash}`,
        );
    }
  }
  lines.push("", "Decision history");
  for (const d of item.decisions)
    lines.push(
      `#${d.seq} · ${d.at} · ${d.actor} · ${d.disposition}: ${d.reason}`,
      `Evidence basis: ${d.basis.map((b) => b.sourceId + "@" + (b.seq ?? "missing")).join(", ")}`,
      ...d.blockers,
    );
  // A handover must stand alone when a later capture or source has replaced
  // the one cited by an earlier decision. Include each referenced passage once.
  const cited = new Set();
  for (const decision of item.decisions)
    for (const reference of decision.basis)
      if (reference.seq !== null) cited.add(reference.seq);
  for (const issue of item.issues)
    if (issue.resolution) cited.add(issue.resolution.evidenceSeq);
  if (cited.size) {
    const sources = new Map(
      [...item.sources, ...item.replacements.map((r) => r.previousSource)].map(
        (source) => [source.id, source],
      ),
    );
    lines.push("", "Evidence cited in decisions and escalation closures");
    for (const capture of item.captures.filter((row) => cited.has(row.seq))) {
      const source = sources.get(capture.sourceId);
      lines.push(
        `#${capture.seq} · ${source.id} · ${source.publisher} · ${source.title} · ${source.url}`,
        `Observed ${capture.observed} · ${capture.locator} · ${capture.actor} · ${capture.stance}`,
        capture.excerpt,
      );
    }
  }
  return lines.join("\n") + "\n";
}
