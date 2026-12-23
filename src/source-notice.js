import { appendCommands, assess, replay, sourceURL } from "./casebook.js";
import { sha256 } from "./sha256.js";

function noticeIdentity(notice) {
  const document = sourceURL({ url: notice?.url }).href;
  const reference = notice.reference;
  if (
    typeof reference !== "string" ||
    reference !== reference.trim() ||
    !reference ||
    reference.length > 100 ||
    /[\p{Cc}\u2028\u2029]/u.test(reference)
  )
    throw Error("Enter a single-line notice reference of 1 to 100 characters.");
  return { document, reference };
}

function issueKey(caseId, identity) {
  // Reserve room for a human-readable prefix within the existing 64-character ID.
  return (
    "N-" +
    sha256(
      JSON.stringify([caseId, identity.document, identity.reference]),
    ).slice(0, 60)
  );
}

function heading(identity) {
  return "Source notice " + identity.reference + "\n";
}

function impactRows(item, identity, on) {
  const retired = item.replacements.map((r) => r.previousSource);
  const sources = [...item.sources, ...retired];
  const matched = sources.filter(
    (s) => sourceURL(s).href === identity.document,
  );
  if (!matched.length) return [];
  const activeIds = new Set(item.sources.map((s) => s.id)),
    successors = new Map();
  for (let i = item.replacements.length - 1; i >= 0; i--) {
    const change = item.replacements[i];
    successors.set(
      change.sourceId,
      successors.get(change.source.id) ?? change.source,
    );
  }
  const mostRecent = new Map(),
    bySeq = new Map();
  for (const c of item.captures) {
    mostRecent.set(c.sourceId, c);
    bySeq.set(c.seq, c);
  }
  const cited = new Map(),
    lastDecision = item.decisions.at(-1);
  for (const decision of item.decisions) {
    for (const row of decision.basis)
      if (row.seq !== null)
        cited.set(row.sourceId, {
          seq: decision.seq,
          at: decision.at,
          actor: decision.actor,
          disposition: decision.disposition,
          reason: decision.reason,
          isLatest: decision === lastDecision,
          basisCapture: bySeq.get(row.seq),
        });
  }
  const key = issueKey(item.id, identity);
  const issue = item.issues.find((i) => i.issueId === key) ?? null;
  let noticeState = "unfiled";
  if (issue) {
    const matchesNotice =
      issue.reason.startsWith(heading(identity)) &&
      matched.some((s) => s.id === issue.sourceId);
    noticeState = matchesNotice
      ? issue.resolution
        ? "resolved"
        : "open"
      : "conflict";
  }
  const status = assess(item, on).status;
  return matched.map((source) => ({
    caseId: item.id,
    title: item.title,
    owner: item.owner,
    status,
    archived: Boolean(item.archived),
    source,
    role: activeIds.has(source.id) ? "active" : "retired",
    latestCapture: mostRecent.get(source.id) ?? null,
    decision: cited.get(source.id) ?? null,
    successor: successors.get(source.id) ?? null,
    noticeState,
    issue,
  }));
}

export function previewNotice(
  book,
  notice,
  on = new Date().toISOString().slice(0, 10),
) {
  const identity = noticeIdentity(notice);
  return {
    ...identity,
    matches: replay(book).flatMap((item) => impactRows(item, identity, on)),
  };
}

export function fileNotice(
  book,
  notice,
  selected,
  details,
  at = new Date().toISOString(),
) {
  if (
    !Array.isArray(selected) ||
    !selected.length ||
    selected.length > 100 ||
    new Set(selected).size !== selected.length
  )
    throw Error("Choose one or more distinct active cases.");
  if (
    typeof details?.reason !== "string" ||
    !details.reason.trim() ||
    details.reason !== details.reason.trim() ||
    details.reason.length > 800
  )
    throw Error("Explain the required follow-up in 1 to 800 characters.");
  const impact = previewNotice(book, notice, at.slice(0, 10));
  const active = new Map(
    impact.matches
      .filter((m) => m.role === "active" && !m.archived)
      .map((m) => [m.caseId, m]),
  );
  const commands = [];
  for (const caseId of selected) {
    const row = active.get(caseId);
    if (!row) {
      if (impact.matches.some((m) => m.caseId === caseId && m.archived))
        throw Error(
          "A selected case is archived. Reactivate it before filing a follow-up.",
        );
      throw Error("A selected case has no active reference to this document.");
    }
    if (row.noticeState === "conflict")
      throw Error(
        "A different escalation already uses this notice ID. Review the case.",
      );
    if (row.noticeState !== "unfiled") continue;
    commands.push({
      type: "escalate",
      caseId,
      sourceId: row.source.id,
      issueId: issueKey(caseId, impact),
      owner: row.owner,
      due: details.due,
      severity: details.severity,
      actor: details.actor,
      reason: heading(impact) + details.reason,
    });
  }
  return commands.length ? appendCommands(book, commands, at) : book;
}
