import { examples, issuerExample } from "./issuer-example.js";
import {
  issuerPanel,
  issuerConditions,
  issuerRefusal,
} from "./issuer-example-ui.js";
import {
  assess,
  brief,
  changes,
  caseJournal,
  eventTime,
  MAX_BYTES,
  openAccess,
  queue,
  replay,
  serializeBook,
  validateBook,
} from "./casebook.js";
import {
  exportCase,
  MAX_PACKAGE_BYTES,
  parseCasePackage,
  previewCase,
} from "./case-package.js";
import {
  importCase,
  startIssuerExample,
  captureIssuerExample,
  readBook,
  registerDispute,
  restoreBook,
  restorePlan,
  saveCommand,
} from "./casebook-store.js";
import {
  archiveReader,
  disputeDetail,
  disputeLedger,
  observationDetail,
  reconsiderForm,
  refreshReviewEvidence,
  registration,
  resolutionCitations,
  updateArchive,
  updateOutcome,
} from "./casebook-dispute-ui.js";
import {
  exportDecision,
  inspectDecision,
  matchDecisionPin,
  MAX_DECISION_BYTES,
  parseDecisionPacket,
} from "./decision-packet.js";
import {
  decisionInspector,
  recipientComparison,
} from "./decision-packet-ui.js";
import {
  accessAtSignoff,
  accessHistory,
  failureTarget,
} from "./source-access-ui.js";
import { retirementPanel, refreshRetirement } from "./case-retirement-ui.js";
import { createRenewals } from "./evidence-renewal-ui.js";
import { recipientHistory } from "./duty-response-ui.js";
import { createDutyHandoff, dutyHistory } from "./duty-handoff-ui.js";
import { createNoticeTool } from "./source-notice-ui.js";
import { createIssuerKit, laneGuide } from "./issuer-kit-ui.js";
import { kitCase } from "./issuer-kit.js";
import { showDay, showTime } from "./dates.js";
import { uuid } from "./workspace.js";
import { escapeHTML as esc } from "./workflow-ui.js";

const app = document.querySelector("#cb-app");
const status = document.querySelector("#cb-status");
const alert = document.querySelector("#cb-alert");
const dateNow = () => new Date().toISOString().slice(0, 10);
let book;
let baseline = [];
let caseId = "";
let through = null;
let displayedCase;
let displayedTimeline;
let preview = null;
let busy = false;
let renderedDay;
let readingTip = false;
let tipQueued = false;
const external = document.querySelector("#cb-external");
const renewals = createRenewals({
  current: () => book,
  today: dateNow,
  run: act,
  saved(next, row) {
    book = next;
    preview = null;
    notifySaved();
    render();
    status.textContent =
      "Saved evidence renewal for " +
      row.sourceId +
      " in case " +
      row.caseId +
      ".";
  },
  openFailure(target, sourceId) {
    caseId = target;
    through = null;
    render();
    const form = app.querySelector('form[data-type="access-failure"]');
    form.closest("details").open = true;
    form.elements.sourceId.value = sourceId;
    form.elements.sourceId.dispatchEvent(
      new Event("change", { bubbles: true }),
    );
    form.elements.kind.focus();
  },
});
const handoff = createDutyHandoff(act, (next, message) => {
  book = next;
  preview = null;
  notifySaved();
  render();
  status.textContent = message;
});
const notices = createNoticeTool({
  current: () => book,
  today: dateNow,
  run: act,
  saved(next) {
    book = next;
    preview = null;
    notifySaved();
    render();
    status.textContent = "Source notice follow-ups filed.";
  },
});
const kit = createIssuerKit({
  current: () => book,
  today: dateNow,
  run: act,
  download,
  open: openCase,
  saved(next, opened, message) {
    book = next;
    caseId = opened;
    through = null;
    preview = null;
    notifySaved();
    render(true);
    status.textContent = message;
  },
});
let channel;
try {
  channel = new BroadcastChannel("stable-desk-casebook-updates");
} catch {
  /* Focus also checks the journal. */
}
const tip = (journal) => journal.events.at(-1)?.hash;
function notifySaved() {
  external.hidden = true;
  channel?.postMessage(tip(book));
}
function comparisonPending() {
  if (preview?.kind !== "decision") return;
  preview.comparedOn = null;
  preview.report.comparison = null;
  const region = app.querySelector("[data-recipient-comparison]");
  if (region) region.textContent = "Refreshing recipient comparison…";
}
async function checkTip() {
  if (!book) return;
  if (readingTip) {
    tipQueued = true;
    return;
  }
  readingTip = true;
  const seen = book;
  const inspected = preview;
  try {
    const latest = await readBook();
    if (book === seen) {
      external.hidden = tip(book) === tip(latest);
      if (!external.hidden) {
        renewals.markStale();
        handoff.markStale();
      }
    }
    const day = dateNow();
    if (
      !tipQueued &&
      inspected?.kind === "decision" &&
      preview === inspected &&
      (inspected.localTip !== tip(latest) || inspected.comparedOn !== day)
    ) {
      inspected.report = inspectDecision(inspected.packet, latest, day);
      inspected.localTip = tip(latest);
      inspected.comparedOn = day;
      const region = app.querySelector("[data-recipient-comparison]");
      if (region)
        region.innerHTML = recipientComparison(
          inspected.report.comparison,
          inspected.report.decision.digest,
        );
    }
  } catch (error) {
    alert.textContent = error.message;
    if (inspected?.kind === "decision" && preview === inspected) {
      inspected.comparedOn = null;
      inspected.report.comparison = null;
      const region = app.querySelector("[data-recipient-comparison]");
      if (region) region.innerHTML = recipientComparison(null);
    }
  } finally {
    readingTip = false;
    if (tipQueued) {
      tipQueued = false;
      checkTip();
    }
  }
}
channel?.addEventListener("message", () => {
  comparisonPending();
  checkTip();
});

function option(value, label, selected = false) {
  return `<option value="${esc(value)}" ${selected ? "selected" : ""}>${esc(label)}</option>`;
}

function input(
  label,
  name,
  { type = "text", value = "", maxLength = 140 } = {},
) {
  return `<label>${esc(label)}<input required name="${esc(name)}" type="${type}" value="${esc(value)}" maxlength="${maxLength}"></label>`;
}

function note(label, name, maxLength = 2500) {
  return `<label class="cb-wide">${esc(label)}<textarea required name="${esc(name)}" maxlength="${maxLength}" rows="2"></textarea></label>`;
}

const save = (label) =>
  `<button class="button primary" type="submit">${label}</button>`;
const actor = () => input("Recorded by", "actor", { maxLength: 80 });
const form = (id, label, fields) =>
  `<form data-type="${id}" aria-label="${label}">${fields}</form>`;
const section = (title, contents) =>
  `<details><summary>${title}</summary>${contents}</details>`;
const list = (rows, fallback) =>
  rows.length
    ? `<ul class="cb-list">${rows.map((row) => `<li>${row}</li>`).join("")}</ul>`
    : `<p class="cb-meta">${fallback}</p>`;

function customSource() {
  return `<fieldset class="cb-wide" data-custom><legend>Additional source</legend>
    ${input("Source title", "sourceTitle", { maxLength: 400 })}${input("Publisher", "publisher")}
    ${input("Source URL (HTTPS)", "url", { type: "url", maxLength: 1500 })}
    <button class="button" type="button" data-action="remove-source">Remove source</button></fieldset>`;
}

function intake() {
  const sourceChoices = baseline
    .map(
      (s) =>
        `<label class="cb-check"><input type="checkbox" name="baselineId" value="${esc(s.id)}">${esc(s.publisher)} · ${esc(s.title)}</label>`,
    )
    .join("");
  return `<section class="cb-card">${section(
    "Open a new case",
    form(
      "open",
      "New case",
      input("Case title", "title") +
        note("Review question", "question", 1000) +
        input("Case owner", "owner", { maxLength: 80 }) +
        input("Review due (UTC)", "due", { type: "date", value: dateNow() }) +
        '<label>Evidence validity (days)<input name="maxAge" type="number" min="1" max="365" value="30" required></label>' +
        `<label>Minimum distinct publishers and source hosts<input name="minPublishers" type="number" min="1" max="20" value="2" required></label><fieldset class="cb-wide"><legend>Required source coverage</legend><p class="cb-help">Choose public baseline sources or add source references. Set the minimum to one for a single-authority review. Publisher and host counts describe recorded sources.</p>${sourceChoices}
      <div data-custom-list></div><button class="button" type="button" data-action="add-source">Add source reference</button></fieldset>` +
        actor() +
        save("Open case"),
    ),
  )}</section>`;
}

function portfolio(cases) {
  const rows = queue(book);
  return `<aside><section class="cb-card"><h2>Work queue</h2>${list(
    rows.map(
      (item) =>
        `<button type="button" data-case="${esc(item.caseId)}">${esc(item.title)}</button>
     <p>${esc(item.reason)}</p><p class="cb-meta">${esc(item.owner)} · due ${esc(showDay(item.due))}</p>`,
    ),
    "No work is queued. Start an issuer review, or open a new case.",
  )}</section>
  <section class="cb-card"><h2>All cases</h2>${list(
    cases.map(
      (item) =>
        `<button type="button" data-case="${esc(item.id)}"${item.id === caseId ? ' aria-current="true"' : ""}>${esc(item.title)}</button>
      <p class="cb-meta">${esc(item.owner)} · ${esc(assess(item).status)}</p>`,
    ),
    "Open a case to start a review.",
  )}</section></aside>`;
}

function sourceSelect(item, label = "Source") {
  return `<label>${esc(label)}<select required name="sourceId">${item.sources
    .map((s) => option(s.id, s.publisher + " · " + s.title))
    .join("")}</select></label>`;
}

function sourceReference(source) {
  return `<a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a> · ${esc(source.publisher)} <span class="cb-meta">(${esc(source.id)})</span>`;
}

function captureRecord(capture) {
  return `<p class="cb-snapshot">${esc(capture.excerpt)}</p><p class="cb-meta">Event #${esc(capture.seq)} · observed ${esc(showDay(capture.observed))} · ${esc(capture.locator)} · ${esc(capture.stance)} · recorded by ${esc(capture.actor)}</p>`;
}

function counted(count, one, many = one + "s") {
  return count + " " + (count === 1 ? one : many);
}

function replacementImpact(item, sourceId) {
  const access = openAccess(item, sourceId);
  const source = item.sources.find((s) => s.id === sourceId);
  const captures = item.captures.filter((c) => c.sourceId === sourceId);
  const issues = item.issues.filter(
    (i) => !i.resolution && (i.currentSourceId ?? i.sourceId) === sourceId,
  );
  const decisions = item.decisions.filter((d) =>
    d.basis.some((row) => row.sourceId === sourceId),
  );
  return `<strong>Replacement impact</strong><p>Retiring ${sourceReference(source)}</p>
    <p>Retained · ${counted(captures.length, "capture")}, ${counted(decisions.length, "decision basis", "decision bases")}. The successor starts with missing coverage.</p>
    ${captures.length ? section("Inspect retained observations", list(captures.map(captureRecord), "")) : ""}
    ${access ? `<p>The open access retry ${esc(access.attemptId)} will retire with its original URL. Check the successor independently.</p>` : ""}
    <p>Transfers to the successor · ${counted(issues.length, "open escalation")}.</p>
    ${
      issues.length
        ? list(
            issues.map((i) => esc(i.issueId) + " · " + esc(i.reason)),
            "",
          )
        : ""
    }`;
}

function replacementForm(item) {
  return section(
    "Replace a required source",
    form(
      "replace",
      "Source replacement",
      sourceSelect(item, "Source to replace") +
        `<div class="cb-block cb-wide" data-impact aria-live="polite">${replacementImpact(item, item.sources[0].id)}</div>` +
        input("Successor title", "title", { maxLength: 400 }) +
        input("Successor publisher", "publisher") +
        input("Successor URL (HTTPS)", "url", {
          type: "url",
          maxLength: 1500,
        }) +
        note("Reason for replacement", "reason") +
        actor() +
        save("Save source replacement"),
    ),
  );
}

function replacementHistory(item) {
  if (!item.replacements.length) return "";
  const rows = item.replacements.map((change) => {
    const retired = item.captures.filter(
      (c) => c.sourceId === change.previousSource.id && c.seq < change.seq,
    );
    return `<p><strong>Event #${esc(change.seq)}</strong> · ${esc(showTime(change.at))} · ${esc(change.actor)}</p>
      <p>Retired · ${sourceReference(change.previousSource)}</p><p>Successor · ${sourceReference(change.source)}</p>
      <p>${esc(change.reason)}</p>
      ${change.transferredIssues.length ? `<p>Escalations transferred · ${change.transferredIssues.map(esc).join(", ")}</p>` : ""}
      ${retired.length ? section("Retired source observations", list(retired.map(captureRecord), "")) : ""}`;
  });
  return `<section aria-label="Source replacement history"><h3>Source replacement history</h3>${list(rows, "")}</section>`;
}

function coverage(item, assessment) {
  const rows = assessment.coverage.map(
    ({ source, latest, condition, contentCondition, access }) => {
      const revisions = changes(item, source.id);
      return `<strong>${esc(source.title)}</strong><p class="cb-meta">${esc(source.publisher)} · ${esc(condition)}</p>
      <p class="cb-meta"><a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.url)}</a></p>
      ${access ? `<p class="cb-block">Open access failure · ${esc(access.kind)} · attempt ${esc(access.attemptId)} · retry owner ${esc(access.owner)} · due ${esc(showDay(access.due))} UTC</p>` : ""}
      ${latest ? `<p>Last content capture · ${esc(latest.stance)}${latest.renewedFrom ? ` · Renewed evidence #${esc(latest.renewedFrom)}` : ""}${contentCondition === "stale" ? " · stale on this review date" : ""}</p><p class="cb-snapshot">${esc(latest.excerpt)}</p><p class="cb-meta">Observed ${esc(showDay(latest.observed))} · ${esc(latest.locator)} · recorded by ${esc(latest.actor)}</p>` : "<p>No content capture recorded.</p>"}
      ${
        revisions.length
          ? section(
              "Compare captures",
              list(
                revisions.map(
                  ({ before, after, fields }) =>
                    `<strong>Events ${esc(before.seq)} → ${esc(after.seq)}</strong><p>Changed fields · ${esc(fields.join(", ") || "none")}</p>
         ${fields.map((field) => `<p class="cb-snapshot"><b>${esc(field)}</b> · ${esc(before[field])} → ${esc(after[field])}</p>`).join("")}`,
                ),
                "",
              ),
            )
          : ""
      }`;
    },
  );
  return `<h3>Source coverage</h3>${list(rows, "No sources recorded.")}`;
}

function contentFields(earliest = "") {
  return (
    `<label>Observed on (UTC)<input name="observed" type="date" value="${esc(dateNow())}" ${earliest ? `min="${esc(earliest)}"` : ""} required></label>` +
    input("Page or section locator", "locator", { maxLength: 400 }) +
    note("Dated excerpt or observation", "excerpt", 4000) +
    '<label>Relation to the question<select name="stance"><option value="supports">Supports</option><option value="contradicts">Contradicts</option><option value="unclear">Unclear</option></select></label>' +
    actor()
  );
}

function sourceAccess(item, historical) {
  const failure = historical
    ? ""
    : section(
        "Record a failed access check",
        form(
          "access-failure",
          "Failed source access",
          '<p class="cb-help cb-wide">Record a check made now. The journal records the UTC time and keeps the previous content observation.</p>' +
            sourceSelect(item) +
            '<div class="cb-wide" data-access-target>' +
            failureTarget(item, item.sources[0].id) +
            "</div>" +
            '<label><span id="cb-access-result">Access result</span><select name="kind" aria-labelledby="cb-access-result"><option value="unavailable">Unavailable</option><option value="restricted">Restricted</option><option value="removed">Removed</option></select></label>' +
            input("Retry owner", "owner", {
              value: item.owner,
              maxLength: 80,
            }) +
            input("Retry due (UTC)", "due", {
              type: "date",
              value: dateNow(),
            }) +
            note("Access notes", "reason") +
            actor() +
            save("Save failed attempt"),
        ),
      );
  const history = accessHistory(item, historical, (attempt, source) =>
    section(
      "Record recovery for " + esc(source.id),
      form(
        "capture",
        "Recover access to " + esc(source.id),
        `<p class="cb-help cb-wide">Recover attempt ${esc(attempt.attemptId)} on ${esc(source.url)}. Record a new observation from this source. Its stance determines the content finding.</p>
      <input name="sourceId" type="hidden" value="${esc(source.id)}"><input name="retryOf" type="hidden" value="${esc(attempt.attemptId)}">` +
          contentFields(attempt.at.slice(0, 10)) +
          save("Save linked recovery"),
      ),
    ),
  );
  return `<section aria-label="Source access history"><h3>Source access history</h3>${failure}${history}</section>`;
}

function capturesAndIssues(item) {
  const openIssues = item.issues.filter((issue) => !issue.resolution);
  const capture = form(
    "capture",
    "New evidence capture",
    (item.sources.some((s) => openAccess(item, s.id))
      ? '<p class="cb-help cb-wide">This form records content. To close a failed access check, open the linked recovery form in Source access history.</p>'
      : "") +
      sourceSelect(item) +
      contentFields() +
      save("Save capture"),
  );
  const escalate = form(
    "escalate",
    "New escalation",
    sourceSelect(item) +
      '<label>Severity<select name="severity"><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option></select></label>' +
      input("Escalation owner", "owner", { maxLength: 80 }) +
      input("Resolution due (UTC)", "due", { type: "date", value: dateNow() }) +
      note("Escalation reason", "reason") +
      actor() +
      save("Open escalation"),
  );
  const resolve = openIssues.length
    ? form(
        "resolve",
        "Resolve escalation",
        `<p class="cb-help cb-wide">Record a follow-up capture on the current escalation source. After a replacement, observe its successor on or after the transfer date. Resolution requires a different reviewer from the person who opened the escalation.</p>
    <label>Open escalation<select name="issueId">${openIssues.map((i) => option(i.issueId, i.severity + " · " + i.reason)).join("")}</select></label>` +
          note("Resolution reason", "reason") +
          actor() +
          save("Resolve escalation"),
      )
    : "";
  return (
    section("Record a source capture", capture) +
    section("Open an escalation", escalate) +
    (resolve ? section("Resolve an escalation", resolve) : "")
  );
}

function decisionFields(saveLabel) {
  return (
    '<p class="cb-help cb-wide">Acceptance requires a reviewer distinct from the owner and current evidence authors. Reviewer names are self-reported. Dates use the local device clock in UTC.</p>' +
    '<label>Disposition<select name="disposition"><option value="hold">Hold for review</option><option value="accept">Accept evidence</option></select></label>' +
    note("Decision rationale", "reason") +
    actor() +
    save(saveLabel)
  );
}

function decisionForm() {
  return section(
    "Record a decision",
    form("decide", "Case decision", decisionFields("Save decision")),
  );
}

function assignmentForm(item) {
  return section(
    "Change case assignment or deadline",
    form(
      "reschedule",
      "Case reassignment",
      input("New case owner", "owner", { value: item.owner, maxLength: 80 }) +
        input("Next review due (UTC)", "due", {
          type: "date",
          value: item.due < dateNow() ? dateNow() : item.due,
        }) +
        note("Reason for assignment or deadline change", "reason") +
        actor() +
        save("Save assignment"),
    ),
  );
}

function decisionSummary(item, assessment) {
  return `<h3>Decision status</h3><p><strong data-assessment>${esc(assessment.status)}</strong></p>
    ${item.archived ? `<p class="cb-meta">Evidence assessment on the displayed review date · ${esc(assessment.evidenceStatus)}</p>` : ""}
    ${assessment.blockers.length ? `<div class="cb-block"><strong>${item.archived ? "Evidence conditions" : "Open review conditions"}</strong>${list(assessment.blockers.map(esc), "")}</div>` : ""}
    ${coverage(item, assessment)}`;
}

function casePanel(current) {
  displayedCase = null;
  displayedTimeline = null;
  if (!current)
    return '<section class="cb-card"><h2>Case record</h2><p>Start an issuer review above, or open a new case below.</p></section>';
  const history = book.events.filter((e) => e.command.caseId === current.id);
  const historical = through !== null;
  const item = historical
    ? replay(book, through).find((c) => c.id === current.id)
    : current;
  displayedCase = item;
  const readOnly = historical || Boolean(item.archived);
  const assessment = assess(
    item,
    historical ? eventTime(book.events[through - 1]).slice(0, 10) : dateNow(),
  );
  const kitItem = kitCase(item);
  const retirement = retirementPanel(
    item,
    assessment.status,
    historical,
    dateNow(),
  );
  const historySelect = `<label>View at event<select data-history>${option("", "Current record", !historical)}
    ${[...history]
      .reverse()
      .map((e) =>
        option(
          e.seq,
          "#" + e.seq + " · " + e.command.type + " · " + e.command.actor,
          e.seq === through,
        ),
      )
      .join("")}</select></label>`;
  const sourcesById = new Map(
    [...item.sources, ...item.replacements.map((r) => r.previousSource)].map(
      (s) => [s.id, s],
    ),
  );
  const issueRows = item.issues.map(
    (i) =>
      `<strong>${esc(i.severity)} · ${esc(i.reason)}</strong><p>${esc(i.owner)} · due ${esc(showDay(i.due))} · ${i.resolution ? "resolved" : "open"} · raised by ${esc(i.actor)}</p>
      <p class="cb-meta">${esc(i.issueId)} · opened on ${sourceReference(sourcesById.get(i.sourceId))}</p>
      ${i.currentSourceId && i.currentSourceId !== i.sourceId ? `<p>Follow-up source · ${sourceReference(sourcesById.get(i.currentSourceId))}</p>` : ""}
      ${i.resolution ? `<p>${esc(i.resolution.actor)} · ${esc(i.resolution.reason)} · evidence #${esc(i.resolution.evidenceSeq)}</p>` : ""}`,
  );
  const assignments = item.assignments.map(
    (assignment) =>
      `<strong>${esc(assignment.owner)} · due ${esc(showDay(assignment.due))}</strong><p>${esc(assignment.reason)}</p><p class="cb-meta">${esc(assignment.actor)} · ${esc(showTime(assignment.at))}</p>`,
  );
  const decisions = item.decisions.map(
    (d) =>
      `<strong>${esc(d.disposition)}</strong><p>${esc(d.reason)}</p><p class="cb-meta">${esc(d.actor)} · ${esc(showTime(d.at))} · event ${esc(d.seq)}</p>
    <p class="cb-meta">Evidence basis · ${d.basis.map((row) => esc(row.sourceId) + " #" + esc(row.seq ?? "missing")).join(", ")}</p>
    <button type="button" class="button" data-action="decision-export" data-decision-ref="${esc(d.seq)}">Download decision packet #${esc(d.seq)}</button>
    <details data-basis="${esc(d.seq)}"><summary>Evidence used for decision #${esc(d.seq)}</summary><div></div></details>`,
  );
  return `<section class="cb-card" aria-label="Case record"><h2 tabindex="-1" data-case-heading>${esc(item.title)}</h2>
    <p class="cb-question">${esc(item.question)}</p><p class="cb-meta">${item.archived ? "Last active owner" : "Owner"} ${esc(item.owner)} · ${item.archived ? "prior review due" : "due"} ${esc(showDay(item.due))} · evidence valid for ${esc(item.maxAge)} days · minimum ${esc(item.minPublishers ?? 2)} distinct publishers and hosts</p>
    <div class="cb-controls">${historySelect}${historical ? "" : '<button class="button" data-action="brief">Download handover</button> <button class="button" data-action="case-export">Download case package</button>'}</div>
    ${historical ? `<p class="cb-block">Read-only record at event ${esc(through)}, recorded ${esc(showTime(eventTime(book.events[through - 1])))} by ${esc(book.events[through - 1].command.actor)}.${book.events[through - 1].recordedAt ? " Received in this journal " + esc(showTime(book.events[through - 1].at)) + "." : ""} Return to Current record to continue reviewing.</p>` : ""}
    ${item.archived ? retirement : ""}
    ${kitItem && !readOnly ? laneGuide(kitItem, assessment.status === "current") : ""}
    <div data-summary>${decisionSummary(item, assessment)}</div>
    ${readOnly ? "" : `<section class="cb-actions" aria-label="Record your work"><h3>Record your work</h3>${capturesAndIssues(item) + decisionForm() + replacementForm(item) + assignmentForm(item)}${item.archived ? "" : retirement}</section>`}
    ${readOnly && !item.archived ? retirement : ""}${dutyHistory(item)}${recipientHistory(item)}${sourceAccess(item, readOnly)}<h3>Escalations</h3>${list(issueRows, "No escalations recorded.")}
    <h3>Decision history</h3>${list(decisions, "No decision recorded.")}
    ${replacementHistory(item)}
    ${disputeLedger(item)}
    ${assignments.length ? section("Assignment history", list(assignments, "")) : ""}</section>`;
}

const packageOutcomes = {
  new: "Add a new case",
  extend: "Extend matching case history",
  same: "This case is already up to date",
  older: "This package is older than the local case",
  fork: "Case histories diverge",
};

function firstConflict(result, pack) {
  const index = result.common;
  const local = book.events.filter(
    (event) => event.command.caseId === result.caseId,
  )[index];
  const incoming = pack.journal.events[index];
  const entry = (
    label,
    event,
    summary,
  ) => `<p><strong>${label}</strong> · ${esc(summary.type)} · ${esc(summary.actor)} · ${esc(showTime(summary.at))}</p>
    <pre class="cb-snapshot">${esc(JSON.stringify(event.command, null, 2))}</pre>`;
  return (
    entry("Local", local, result.localNext) +
    entry("Incoming", incoming, result.incomingNext)
  );
}

function forkDetails(result) {
  const fields = result.differences.map(
    (diff) =>
      `<strong>${esc(diff.field)}</strong><p class="cb-snapshot">Local · ${esc(diff.local)}</p><p class="cb-snapshot">Incoming · ${esc(diff.incoming)}</p>`,
  );
  const item = replay(book).find((c) => c.id === result.caseId);
  const alreadyRegistered = item.disputes.some(
    (d) => d.incomingTip === result.tip,
  );
  return `<p>First differing case event #${result.common + 1}</p>${list(fields, "The event records differ.")}
    <details data-first-conflict><summary>Inspect conflicting records</summary><div></div></details>
    ${item.archived ? "<p>Reactivate the archived case before registering a dispute.</p>" : through === null ? registration(result, alreadyRegistered) : "<p>Return to the current case record to register a dispute.</p>"}`;
}

function caseImport() {
  let detail = "";
  if (preview?.kind === "case") {
    const { result, pack } = preview;
    const canImport =
      !result.problem &&
      (result.status === "new" || result.status === "extend");
    detail = `<section class="cb-block" aria-label="Case package preview"><h3>${esc(packageOutcomes[result.status])}</h3>
      <p><strong>${esc(result.title)}</strong> · ${esc(result.caseId)}</p>
      <p>Case lifecycle · ${result.archived ? "archived" : "active"} (incoming package)</p>
      <p>Local events · ${esc(result.localCount)}. Incoming events · ${esc(result.incomingCount)}. Shared events · ${esc(result.common)}.</p>
      <p>Decisions · ${esc(result.decisions)}. Source replacements · ${esc(result.replacements)}. Open escalations · ${esc(result.openEscalations)}.${result.pendingAccess ? ` Pending access retries · ${esc(result.pendingAccess)}.` : ""}</p>
      <p class="cb-meta">Package digest · ${esc(result.tip)}</p>
      ${result.problem ? `<p><strong>Import unavailable</strong> · ${esc(result.problem)}</p>` : ""}
      ${result.status === "fork" ? forkDetails(result) : ""}
      ${
        canImport
          ? `<p>Confirm to add ${counted(result.additions, "event")} to this case.</p>
        <button class="button primary" data-action="case-import">Confirm case import</button>`
          : "<p>Your saved journal is unchanged.</p>"
      }
      <button class="button" data-action="cancel">Dismiss preview</button></section>`;
  }
  return `<section class="cb-card"><h2>Receive a case</h2>
    <p class="cb-help">Inspect a single-case package from another browser. Matching case histories can be extended while other cases stay in place.</p>
    <label>Preview case package<input type="file" accept=".json,application/json" data-case-file></label>${detail}</section>`;
}

function backup() {
  const cases = preview?.kind === "backup" ? replay(preview.book) : [];
  const count = (n, label) => n + " " + label + (n === 1 ? "" : "s");
  return `<section class="cb-card"><h2>Backup and recovery</h2><p class="cb-help">Download the full journal to move or recover this casebook. Preview a backup before restoring it. A restore can extend the current journal. To inspect an unrelated backup, use a fresh browser profile.</p>
    <div class="cb-controls"><button class="button" data-action="backup">Download casebook backup</button>
      <label>Preview casebook backup<input type="file" accept=".json,application/json" data-file></label>
      <button class="button" id="cb-reload" data-action="reload">Load latest saved casebook</button></div>
    ${
      preview?.kind === "backup"
        ? `<div class="cb-block"><strong>Restore preview</strong><p>${esc(preview.plan.message)}</p><p>${count(preview.book.events.length, "event")} · ${count(cases.length, "case")}. Current journal has ${count(book.events.length, "event")}.</p><p class="cb-meta">Last backup event · ${esc(showTime(preview.book.events.at(-1)?.at ?? "Empty journal"))}</p>
      ${list(
        cases.map(
          (item) => esc(item.title) + " · " + esc(item.owner),
        ),
        "No cases in this backup.",
      )}
      ${preview.plan.allowed ? '<button class="button" data-action="restore">Confirm restore</button>' : ""} <button class="button" data-action="cancel">Cancel restore</button></div>`
        : ""
    }</section>`;
}

function openCase(id) {
  caseId = id;
  through = null;
  alert.textContent = "";
  status.textContent = "";
  render(true);
}

const sections = [
  ["issuer-reviews", "Issuer reviews"],
  ["cases", "Cases"],
  ["due-work", "Due work"],
  ["files", "Files and backup"],
  ["issuer-review", "Worked example"],
];

function render(focus = false) {
  renderedDay = dateNow();
  const cases = replay(book);
  let current = cases.find((item) => item.id === caseId);
  if (!current) {
    current = cases[0];
    caseId = current?.id || "";
    through = null;
  }
  const example = through === null && issuerExample(book, caseId);
  const training =
    through === null
      ? issuerPanel(
          example,
          current,
          example && assess(current, renderedDay),
          renderedDay,
          decisionFields("Save issuer decision"),
        )
      : "";
  const links = sections
    .filter(([id]) => training || id !== "issuer-review")
    .map(([id, label]) => `<a href="#${id}">${label}</a>`)
    .join("");
  app.innerHTML =
    `<nav class="cb-sections" aria-label="Casebook sections">${links}</nav>` +
    `<div class="cb-grid" id="cases">${portfolio(cases)}<div>${casePanel(current)}${intake()}</div></div>` +
    '<div class="cb-group" id="due-work"></div>' +
    `<div class="cb-group" id="files">${decisionInspector(preview)}${caseImport()}${backup()}</div>` +
    training;
  app.querySelector(".cb-sections").after(kit.element);
  app
    .querySelector("#due-work")
    .append(renewals.element, notices.element, handoff.element);
  kit.refresh(book, renderedDay, through !== null, caseId);
  handoff.refresh(book, through !== null, cases);
  renewals.refresh(renderedDay, through !== null);
  notices.refresh(renderedDay, through !== null);
  if (focus) goTo(app.querySelector("[data-case-heading]"));
}

// The worked example sits at the end of the page. Its steps change the case
// record above it, so bring the panel back into view after each one.
const showExample = () => goTo(app.querySelector("#issuer-review h2"));

// A sleeping tab can cross a UTC deadline while an operator has a form open.
// Update the calculated sections without replacing their in-progress fields.
function refreshDay() {
  if (!book || renderedDay === dateNow() || document.hidden) return;
  const cases = replay(book);
  const current = cases.find((c) => c.id === caseId);
  const priorDay = renderedDay;
  renderedDay = dateNow();
  renewals.refresh(renderedDay, through !== null);
  notices.refresh(renderedDay, through !== null);
  if (preview?.kind === "decision") {
    comparisonPending();
    checkTip();
  }
  const sidebar = app.querySelector("aside");
  if (sidebar) sidebar.outerHTML = portfolio(cases);
  kit.refresh(book, renderedDay, through !== null, caseId);
  if (through === null && current) {
    const assessment = assess(current, renderedDay);
    refreshRetirement(app, assessment.status, renderedDay);
    const conditions = app.querySelector("[data-issuer-conditions]");
    if (conditions)
      conditions.innerHTML = issuerConditions(
        assessment,
        renderedDay,
        current.maxAge,
      );
    const summary = app.querySelector("[data-summary]");
    if (summary) summary.innerHTML = decisionSummary(current, assessment);
  }
  for (const form of app.querySelectorAll(
    'form[data-type="reconsider"], form[data-type="adjudicate"]',
  )) {
    const d = shownDispute(form);
    if (through === null && current && d)
      refreshReviewEvidence(form, current, d, timelineForDisplay().events);
  }
  for (const field of app.querySelectorAll('input[type="date"]')) {
    if (
      !field.closest("details[open]") &&
      field.value === priorDay &&
      field.defaultValue === priorDay
    ) {
      field.value = field.defaultValue = renderedDay;
    }
  }
}
function resume() {
  if (document.hidden) return;
  refreshDay();
  checkTip();
}
window.addEventListener("focus", resume);
window.addEventListener("pageshow", resume);
document.addEventListener("visibilitychange", resume);
setInterval(refreshDay, 30000);

function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The page is inert while a step runs, and an inert heading cannot take
// focus. Keep the destination until the step ends.
let destination = null;
function goTo(heading) {
  destination = heading;
  if (!busy) arrive();
}
function arrive() {
  const heading = destination;
  destination = null;
  if (!heading?.isConnected) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  // The sticky message bar would cover the heading, so stop below it.
  const bar = status.offsetHeight + alert.offsetHeight;
  heading.style.scrollMarginTop = `${bar}px`;
  heading.scrollIntoView({ block: "start" });
}

async function act(fn) {
  if (busy) return;
  busy = true;
  app.inert = true;
  alert.textContent = "";
  status.textContent = "";
  try {
    await fn();
  } catch (error) {
    alert.textContent = error.message;
  } finally {
    app.inert = false;
    busy = false;
    arrive();
  }
}

function readCommand(formElement) {
  const fields = new FormData(formElement);
  const type = formElement.dataset.type;
  if (type === "open") {
    const ids = new Set(fields.getAll("baselineId"));
    const sources = baseline
      .filter((s) => ids.has(s.id))
      .map(({ id, title, publisher, url }) => ({ id, title, publisher, url }));
    for (const row of formElement.querySelectorAll("[data-custom]")) {
      const val = (name) => row.querySelector(`[name="${name}"]`).value.trim();
      sources.push({
        id: "S-" + uuid(),
        title: val("sourceTitle"),
        publisher: val("publisher"),
        url: val("url"),
      });
    }
    return {
      type,
      caseId: "C-" + uuid(),
      actor: fields.get("actor"),
      title: fields.get("title"),
      question: fields.get("question"),
      owner: fields.get("owner"),
      due: fields.get("due"),
      maxAge: Number(fields.get("maxAge")),
      minPublishers: Number(fields.get("minPublishers")),
      sources,
    };
  }
  if (type === "replace") {
    return {
      type,
      caseId,
      sourceId: fields.get("sourceId"),
      actor: fields.get("actor"),
      reason: fields.get("reason"),
      source: {
        id: "S-" + uuid(),
        title: fields.get("title").trim(),
        publisher: fields.get("publisher").trim(),
        url: fields.get("url").trim(),
      },
    };
  }
  if (type === "reconsider") {
    return {
      type,
      caseId,
      incomingTip: fields.get("incomingTip"),
      rulingHash: fields.get("rulingHash"),
      actor: fields.get("actor"),
      reason: fields.get("reason"),
      evidenceRef: Number(fields.get("evidenceRef")),
    };
  }
  if (type === "adjudicate") {
    return {
      type,
      caseId,
      incomingTip: fields.get("incomingTip"),
      actor: fields.get("actor"),
      reason: fields.get("reason"),
      outcome: fields.get("outcome"),
      localRef: Number(fields.get("localRef")),
      incomingRef: Number(fields.get("incomingRef")),
      followUp: fields.get("followUp") ? Number(fields.get("followUp")) : null,
    };
  }
  const cmd = { ...Object.fromEntries(fields), caseId, type };
  if (type === "archive") cmd.retirementId = "R-" + uuid();
  if (type === "access-failure") cmd.attemptId = "A-" + uuid();
  if (type === "escalate") cmd.issueId = "I-" + uuid();
  return cmd;
}

function shownDispute(element) {
  const tip = element.closest("details[data-dispute]")?.dataset.dispute;
  return displayedCase?.disputes.find((d) => d.incomingTip === tip);
}

// Branch citations use portable case-local event numbers and hashes, including
// after receipt into a journal with unrelated cases or at an earlier revision.
function timelineForDisplay() {
  if (!displayedTimeline) {
    const visible =
      through === null
        ? book
        : { ...book, events: book.events.slice(0, through) };
    displayedTimeline = caseJournal(visible, displayedCase.id);
  }
  return displayedTimeline;
}

app.addEventListener(
  "toggle",
  (event) => {
    const node = event.target;
    if (!app.contains(node)) return;
    if (node.matches("details[data-first-conflict]")) {
      const holder = node.querySelector(":scope > div");
      if (!node.open) holder.replaceChildren();
      else if (preview?.kind === "case")
        holder.innerHTML = firstConflict(preview.result, preview.pack);
      return;
    }
    if (node.matches("details[data-dispute]") && node.open) {
      const holder = node.querySelector(":scope > div");
      if (!holder.hasChildNodes()) {
        const dispute = shownDispute(node);
        holder.innerHTML = disputeDetail(
          displayedCase,
          dispute,
          timelineForDisplay().events,
          through !== null || Boolean(displayedCase.archived),
        );
      }
    }
    if (
      node.matches(
        "details[data-reconsider-entry], details[data-challenge-evidence], details[data-resolution-citations]",
      )
    ) {
      const holder = node.querySelector(":scope > div");
      if (!node.open) {
        // Preserve a typed challenge while another disclosure is being read.
        if (!node.hasAttribute("data-reconsider-entry"))
          holder.replaceChildren();
        return;
      }
      const d = shownDispute(node);
      const journal = timelineForDisplay();
      if (node.hasAttribute("data-reconsider-entry")) {
        if (
          !holder.querySelector("form") &&
          through === null &&
          !displayedCase.archived &&
          d.resolution
        )
          holder.innerHTML = reconsiderForm(displayedCase, d, journal.events);
      } else if (node.hasAttribute("data-challenge-evidence")) {
        const challenge = d.reconsiderations.find(
          (c) => c.caseRef === Number(node.dataset.challengeEvidence),
        );
        if (challenge)
          holder.innerHTML = observationDetail(
            journal.events[challenge.evidenceRef - 1],
            journal,
          );
      } else {
        const hash = node.dataset.resolutionCitations;
        const ruling =
          d.resolution?.caseHash === hash
            ? d.resolution
            : d.reconsiderations.find((c) => c.prior.caseHash === hash)?.prior;
        if (ruling)
          holder.innerHTML = resolutionCitations(d, journal.events, ruling);
      }
      return;
    }
    if (
      !node.matches(
        "details[data-preview-branches], details[data-archived-branches]",
      )
    )
      return;
    const holder = node.querySelector(":scope > div");
    if (!node.open) {
      holder.replaceChildren();
      return;
    }
    if (node.matches("[data-preview-branches]") && preview?.kind === "case") {
      const local = exportCase(preview.expected, preview.result.caseId);
      holder.innerHTML = archiveReader(
        local.journal,
        preview.pack.journal,
        preview.result.common,
      );
    } else {
      const d = shownDispute(node);
      if (d)
        holder.innerHTML = archiveReader(
          d.localJournal,
          d.incomingJournal,
          d.common,
        );
    }
  },
  true,
);

// Materialize an inspected decision's exact passages only while expanded.
// A long journal can cite the same excerpt in hundreds of distinct decisions.
app.addEventListener(
  "toggle",
  (event) => {
    const details = event.target;
    if (
      !details.matches("details[data-basis]") ||
      !displayedCase ||
      !app.contains(details)
    )
      return;
    const body = details.querySelector("div");
    if (!details.open) {
      body.replaceChildren();
      return;
    }
    const decision = displayedCase.decisions.find(
      (d) => d.seq === Number(details.dataset.basis),
    );
    if (!decision) return;
    const sources = new Map(
      [
        ...displayedCase.sources,
        ...displayedCase.replacements.map((r) => r.previousSource),
      ].map((s) => [s.id, s]),
    );
    const passages = new Map(displayedCase.captures.map((c) => [c.seq, c]));
    const packet = exportDecision(book, displayedCase.id, decision.seq);
    const digest = packet.decisionHash;
    const accessBySource = new Map(
      inspectDecision(packet).decision.basis.map((row) => [
        row.source.id,
        row.access,
      ]),
    );
    body.innerHTML =
      `<p class="cb-meta">Decision SHA-256 · <code data-source-decision-digest>${esc(digest)}</code></p>` +
      list(
        decision.basis.map((row) => {
          const capture = passages.get(row.seq);
          return `<p>${sourceReference(sources.get(row.sourceId))}</p>
      ${accessAtSignoff(accessBySource.get(row.sourceId))}
      ${capture ? captureRecord(capture) : '<p class="cb-meta">No observation at this decision.</p>'}`;
        }),
        "",
      );
  },
  true,
);

app.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.matches("[data-check-pin]")) {
    if (preview?.kind !== "decision") return;
    preview.pin = event.target.elements.pin.value;
    try {
      preview.pinMessage = matchDecisionPin(
        preview.report.decision.digest,
        preview.pin,
      )
        ? "Expected digest matches this decision."
        : "Digest mismatch. The expected SHA-256 differs from this decision.";
    } catch (error) {
      preview.pinMessage =
        "Could not check the expected digest. " + error.message;
    }
    app.querySelector("[data-pin-result]").textContent = preview.pinMessage;
    return;
  }
  act(async () => {
    const formElement = event.target;
    if (formElement.matches("[data-dispute-register]")) {
      if (
        through !== null ||
        preview?.kind !== "case" ||
        preview.result.status !== "fork"
      )
        return;
      const fields = new FormData(formElement);
      book = await registerDispute(preview.expected, preview.pack, {
        actor: fields.get("actor"),
        reason: fields.get("reason"),
        raw: preview.raw,
      });
      caseId = preview.result.caseId;
      through = null;
      preview = null;
      notifySaved();
      render();
      status.textContent =
        "Dispute registered. Both source histories are available in the case.";
      return;
    }
    if (through !== null && formElement.dataset.type !== "open")
      throw Error("Select the current record before saving.");
    if (formElement.matches("[data-issuer-evidence]")) {
      const selected = new FormData(formElement).getAll("source");
      book = await captureIssuerExample(book, caseId, selected);
      notifySaved();
      preview = null;
      render();
      showExample();
      status.textContent = "Selected issuer evidence recorded.";
      return;
    }
    const command = readCommand(formElement);
    const inExample = Boolean(formElement.closest("#issuer-review"));
    try {
      book = await saveCommand(book, command);
    } catch (error) {
      const feedback = formElement.querySelector("[data-issuer-feedback]");
      if (feedback) {
        const day = dateNow();
        const assessment = assess(displayedCase, day);
        const message =
          command.disposition === "accept" &&
          error.message === assessment.blockers.join(" ")
            ? issuerRefusal(assessment, day, displayedCase.maxAge)
            : error.message;
        feedback.hidden = false;
        feedback.textContent = message;
        throw Error(message);
      }
      throw error;
    }
    notifySaved();
    caseId = command.caseId;
    through = null;
    preview = null;
    render();
    if (inExample) showExample();
    status.textContent = "Saved to this browser.";
  });
});

app.addEventListener("input", (event) => {
  if (
    preview?.kind === "decision" &&
    event.target.matches('[data-check-pin] input[name="pin"]')
  ) {
    preview.pin = event.target.value;
    preview.pinMessage = "";
    app.querySelector("[data-pin-result]").textContent = "";
  }
});

app.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || busy) return;
  if (button.dataset.case) {
    openCase(button.dataset.case);
    return;
  }
  if (!button.dataset.action) return;
  const action = button.dataset.action;
  if (action === "add-source") {
    const holder = app.querySelector("[data-custom-list]");
    if (holder.children.length >= 20) {
      alert.textContent = "A case can include up to 20 sources.";
      return;
    }
    holder.insertAdjacentHTML("beforeend", customSource());
    holder.lastElementChild.querySelector("input").focus();
    return;
  }
  if (action === "cancel" && preview?.kind === "decision") {
    preview = null;
    render();
    status.textContent = "Decision packet dismissed.";
    app.querySelector("[data-decision-file]").focus();
    return;
  }
  if (action === "remove-source") {
    button.closest("[data-custom]").remove();
    return;
  }
  act(async () => {
    if (action === "issuer-open") {
      const example = examples.find(
        (entry) => entry.key === button.dataset.example,
      );
      if (!example) throw Error("Choose a listed issuer example.");
      book = await startIssuerExample(book, example.key);
      caseId = example.id;
      through = null;
      preview = null;
      notifySaved();
      render();
      showExample();
      status.textContent = "Opened " + example.label.toLowerCase() + ".";
      return;
    }
    if (action === "download-branch") {
      const d = shownDispute(button);
      if (!d) return;
      const incoming = button.dataset.side === "incoming";
      const raw = incoming
        ? d.incomingRaw
        : JSON.stringify({
            format: "stable-desk-case/1",
            caseId: displayedCase.id,
            journal: d.localJournal,
          });
      download(
        raw,
        displayedCase.id +
          "-" +
          button.dataset.side +
          "-" +
          d.incomingTip.slice(0, 12) +
          ".json",
        "application/json",
      );
    }
    if (action === "backup")
      download(
        serializeBook(book),
        "stable-desk-casebook.json",
        "application/json",
      );
    if (action === "decision-export") {
      const ref = Number(button.dataset.decisionRef);
      if (!displayedCase?.decisions.some((d) => d.seq === ref))
        throw Error("Select a visible decision to export.");
      const packet = exportDecision(book, displayedCase.id, ref);
      download(
        JSON.stringify(packet),
        packet.caseId +
          "-decision-" +
          packet.decisionHash.slice(0, 12) +
          ".json",
        "application/json",
      );
    }
    if (action === "case-export") {
      const pack = exportCase(book, caseId);
      download(JSON.stringify(pack), caseId + "-case.json", "application/json");
    }
    if (action === "case-import" && preview?.kind === "case") {
      if (
        preview.result.problem ||
        !["new", "extend"].includes(preview.result.status)
      )
        return;
      book = await importCase(preview.expected, preview.pack);
      caseId = preview.result.caseId;
      through = null;
      preview = null;
      notifySaved();
      render();
      status.textContent = "Case imported into this browser.";
    }
    if (action === "brief")
      download(brief(book, caseId), caseId + "-handover.txt", "text/plain");
    if (action === "reload") {
      book = await readBook();
      external.hidden = true;
      through = null;
      preview = null;
      render();
      status.textContent = "Loaded the latest saved journal.";
    }
    if (action === "cancel") {
      preview = null;
      render();
    }
    if (action === "restore" && preview?.kind === "backup") {
      book = await restoreBook(preview.expected, preview.book);
      notifySaved();
      preview = null;
      through = null;
      render();
      status.textContent = "Casebook restored.";
    }
  });
});

app.addEventListener("change", (event) => {
  const field = event.target;
  if (field.matches('form[data-type="access-failure"] [name="sourceId"]')) {
    field.form.querySelector("[data-access-target]").innerHTML = failureTarget(
      displayedCase,
      field.value,
    );
    return;
  }
  if (field.matches('[data-type="adjudicate"] [name="outcome"]')) {
    updateOutcome(field);
    return;
  }
  if (field.matches('[data-type="reconsider"] [name="evidenceRef"]')) {
    const journal = timelineForDisplay();
    const capture = journal.events[Number(field.value) - 1];
    field.form.querySelector("[data-contested-observation]").innerHTML = capture
      ? observationDetail(capture, journal)
      : "";
    return;
  }
  if (field.matches("[data-archive-event]")) {
    const d = shownDispute(field);
    if (d) updateArchive(field, d.localJournal, d.incomingJournal);
    else if (preview?.kind === "case")
      updateArchive(
        field,
        exportCase(preview.expected, preview.result.caseId).journal,
        preview.pack.journal,
      );
    return;
  }
  if (event.target.matches("[data-history]")) {
    through = Number(event.target.value) || null;
    alert.textContent = "";
    status.textContent = "";
    render();
    app.querySelector("[data-history]").focus();
    return;
  }
  if (event.target.matches('form[data-type="replace"] [name="sourceId"]')) {
    const item = replay(book).find((c) => c.id === caseId);
    event.target.form.querySelector("[data-impact]").innerHTML =
      replacementImpact(item, event.target.value);
    return;
  }
  const packageFile = event.target.matches("[data-case-file]");
  const decisionFile = event.target.matches("[data-decision-file]");
  if (!packageFile && !decisionFile && !event.target.matches("[data-file]"))
    return;
  const file = event.target.files[0];
  if (!file) {
    preview = null;
    render();
    status.textContent = "";
    return;
  }
  act(async () => {
    const expected = book;
    preview = null;
    // Any previously previewed backup must become unavailable even if this file fails.
    render();
    if (
      file.size >
      (decisionFile
        ? MAX_DECISION_BYTES
        : packageFile
          ? MAX_PACKAGE_BYTES
          : MAX_BYTES)
    )
      throw Error(
        decisionFile
          ? "File exceeds the decision packet size limit."
          : packageFile
            ? "File exceeds the case package size limit."
            : "Backup exceeds the casebook size limit.",
      );
    // Reject non-UTF-8 and preserve input exactly for an archived peer file.
    const raw =
      packageFile || decisionFile
        ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
            await file.arrayBuffer(),
          )
        : await file.text();
    if (decisionFile) {
      const packet = parseDecisionPacket(raw);
      const latest = await readBook();
      const day = dateNow();
      preview = {
        kind: "decision",
        packet,
        report: inspectDecision(packet, latest, day),
        localTip: tip(latest),
        comparedOn: day,
        pin: "",
        pinMessage: "",
      };
      status.textContent = "Decision packet inspected.";
    } else if (packageFile) {
      const pack = parseCasePackage(raw);
      preview = {
        kind: "case",
        expected,
        pack,
        raw,
        result: previewCase(expected, pack),
      };
      status.textContent =
        "Case package validated. Inspect its history before importing.";
    } else {
      const incoming = validateBook(raw);
      const plan = restorePlan(expected, incoming);
      preview = { kind: "backup", expected, book: incoming, plan };
      status.textContent = plan.allowed
        ? "Backup validated. Inspect the preview before restoring."
        : "Backup cannot extend this journal. " + plan.message;
    }
    render();
    if (decisionFile) checkTip();
  }).then(() => {
    if (decisionFile) {
      const selector =
        preview?.kind === "decision"
          ? "[data-decision-heading]"
          : "[data-decision-file]";
      app.querySelector(selector)?.focus();
    }
  });
});

try {
  book = await readBook();
  try {
    const response = await fetch("./data/baseline.json");
    if (!response.ok) throw Error();
    baseline = (await response.json()).sources;
  } catch {
    status.textContent =
      "The public baseline could not load. Saved cases and manual source references are available.";
  }
  render();
  // The sections exist only now, so repeat the jump the browser could not make.
  if (location.hash.length > 1)
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
} catch (error) {
  app.textContent = "";
  alert.textContent =
    "Casebook could not open. " +
    error.message +
    " Keep this browser profile. To recover an exported journal, open the casebook in another browser profile and preview your backup.";
}
