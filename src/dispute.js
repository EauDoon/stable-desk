// The casebook projects these records in their original order. An archive is
// evidence of what the other browser contained, never a set of active commands.
export const CASE_PACKAGE_FORMAT = "stable-desk-case/1";

export function packageJournal(pack, expectedId = pack?.caseId) {
  if (
    !pack ||
    Array.isArray(pack) ||
    typeof pack !== "object" ||
    Object.keys(pack).length !== 3 ||
    !["format", "caseId", "journal"].every((k) => Object.hasOwn(pack, k)) ||
    pack.format !== CASE_PACKAGE_FORMAT ||
    typeof pack.caseId !== "string" ||
    pack.caseId !== expectedId ||
    pack.journal?.format !== "stable-desk-casebook/1" ||
    !Array.isArray(pack.journal.events) ||
    !pack.journal.events.length
  )
    throw Error("Expected a single-case handoff package.");
  if (pack.journal.events.some((e) => e?.command?.caseId !== expectedId))
    throw Error("Package contains an event outside its declared case.");
  return pack.journal;
}

// JSON.parse normally ignores earlier duplicate properties. Keeping the exact
// supplied bytes in a dispute would inadvertently retain those hidden values.
export function parseUnambiguousJSON(raw) {
  const value = JSON.parse(raw.startsWith("\uFEFF") ? raw.slice(1) : raw),
    objects = [];
  const tokens = /"(?:\\.|[^"\\])*"(\s*:)?|[{}\[\]]/gs;
  for (const match of raw.matchAll(tokens)) {
    const token = match[0];
    if (token === "{") objects.push(new Set());
    else if (token === "[") objects.push(null);
    else if (token === "}" || token === "]") objects.pop();
    else if (match[1]) {
      const key = JSON.parse(token.slice(0, -match[1].length)),
        keys = objects.at(-1);
      if (keys.has(key))
        throw Error("A case package contains a duplicate JSON property.");
      keys.add(key);
    }
  }
  return value;
}

export function openDispute(item, record, local, validateIncoming, maxBytes) {
  const { incomingRaw, common, localTip, incomingTip, at } = record;
  if (
    typeof incomingRaw !== "string" ||
    new TextEncoder().encode(incomingRaw).length > maxBytes
  )
    throw Error("Fork archive exceeds the casebook size limit.");
  const incoming = packageJournal(parseUnambiguousJSON(incomingRaw), item.id);
  if (
    local.events.at(-1)?.hash !== localTip ||
    incoming.events.at(-1)?.hash !== incomingTip
  )
    throw Error("The fork tips do not match the two supplied histories.");
  let shared = 0;
  while (
    shared < Math.min(local.events.length, incoming.events.length) &&
    local.events[shared].hash === incoming.events[shared].hash
  )
    shared++;
  if (
    !shared ||
    common !== shared ||
    shared === Math.min(local.events.length, incoming.events.length)
  )
    throw Error(
      "A dispute requires divergent histories from a shared case registration.",
    );
  if (incoming.events.at(-1).at > at)
    throw Error("Peer review is ahead of the recipient clock.");
  if (item.disputes.some((d) => d.incomingTip === incomingTip))
    throw Error("This peer history is already recorded.");
  validateIncoming(incoming);
  item.disputes.push({
    ...record,
    localJournal: local,
    incomingJournal: incoming,
    resolution: null,
  });
}

function cite(journal, ref, common) {
  if (!Number.isInteger(ref) || ref <= common || ref > journal.events.length)
    throw Error("Cite an event from each branch after the common prefix.");
  return journal.events[ref - 1];
}
// Replacements on separate branches may assign different successor IDs to
// the same registered document. Trace each citation in its own original branch.
function sourceOrigin(journal, ref) {
  let sourceId = journal.events[ref - 1]?.command.sourceId;
  if (!sourceId) return null;
  for (let i = ref - 1; i >= 0; i--) {
    const c = journal.events[i].command;
    if (c.type === "replace" && c.source.id === sourceId) sourceId = c.sourceId;
  }
  return sourceId;
}
export function closeDispute(item, record, current, person) {
  const dispute = item.disputes.find(
    (d) => d.incomingTip === record.incomingTip,
  );
  if (!dispute || dispute.resolution)
    throw Error("No open dispute with that peer tip.");
  if (person(record.actor) === person(dispute.actor))
    throw Error("A different named reviewer must adjudicate this dispute.");
  const local = cite(dispute.localJournal, record.localRef, dispute.common);
  const incoming = cite(
    dispute.incomingJournal,
    record.incomingRef,
    dispute.common,
  );
  let followUpHash = null;
  if (record.outcome === "retain-local") {
    if (record.followUp !== null)
      throw Error("Retaining local evidence takes no follow-up reference.");
  } else if (record.outcome === "reassessed") {
    const ref = record.followUp;
    const capture = Number.isInteger(ref) && current.events[ref - 1];
    if (
      !capture ||
      ref <= dispute.localJournal.events.length + 1 ||
      capture.command.type !== "capture" ||
      capture.command.observed < dispute.at.slice(0, 10) ||
      !item.sources.some((s) => s.id === capture.command.sourceId)
    )
      throw Error(
        "Cite an active-source capture observed and recorded after the dispute was opened.",
      );
    const subjects = new Set(
      [
        sourceOrigin(dispute.localJournal, record.localRef),
        sourceOrigin(dispute.incomingJournal, record.incomingRef),
      ].filter(Boolean),
    );
    if (subjects.size !== 1 || !subjects.has(sourceOrigin(current, ref)))
      throw Error(
        "Reassessment requires a follow-up on the source lineage identified by the branch citations. Cite at least one source-bearing event and one contested source.",
      );
    followUpHash = capture.hash;
  } else throw Error("Unknown dispute disposition.");
  dispute.resolution = {
    ...record,
    localHash: local.hash,
    incomingHash: incoming.hash,
    followUpHash,
  };
}
