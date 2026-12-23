import { hearingFollowUps, reconsiderationEvidence } from "./dispute.js";
import { replay } from "./casebook.js";
import { showTime } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

function reference(event) {
  const c = event.command;
  const source = c.sourceId ?? c.source?.id;
  return (
    "#" +
    event.seq +
    " · " +
    c.type +
    (source ? " · " + source : "") +
    " · " +
    c.actor +
    " · " +
    event.at
  );
}

function options(events, selected = 0) {
  return events
    .map(
      (e) =>
        `<option value="${e.seq}" ${e.seq === selected ? "selected" : ""}>${esc(reference(e))}</option>`,
    )
    .join("");
}

function commandDetails(event, journal, digestLabel = "Case event digest") {
  const command = event.command;
  let source;
  if (journal && (command.sourceId || command.issueId)) {
    const [item] = replay(journal, event.seq);
    const sourceId =
      command.sourceId ??
      item.issues.find((i) => i.issueId === command.issueId)?.currentSourceId;
    source =
      item.sources.find((s) => s.id === sourceId) ??
      item.replacements.find((r) => r.previousSource.id === sourceId)
        ?.previousSource;
  }
  return `<p><strong>${esc(reference(event))}</strong></p>
    ${source ? `<p>Source · <a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a> · ${esc(source.publisher)} · ${esc(source.id)}</p>` : ""}
    <p class="cb-meta">${esc(digestLabel)} · ${esc(event.hash)}</p>
    <pre class="cb-snapshot">${esc(JSON.stringify(event.command, null, 2))}</pre>`;
}

function branch(journal, side, common) {
  const first = journal.events[common];
  return `<section aria-label="${side} source history" data-branch="${side}">
    <h4>${side} source history</h4>
    <p class="cb-meta">${journal.events.length} case events · first difference at #${first.seq}</p>
    <label>${side} history event<select data-archive-event>${options(journal.events, first.seq)}</select></label>
    <div data-archive-command>${commandDetails(first, journal)}</div></section>`;
}

export function archiveReader(local, incoming, common) {
  return branch(local, "Local", common) + branch(incoming, "Incoming", common);
}

export function updateArchive(select, local, incoming) {
  const region = select.closest("[data-branch]");
  const journal = region.dataset.branch === "Local" ? local : incoming;
  const event = journal.events[Number(select.value) - 1];
  region.querySelector("[data-archive-command]").innerHTML = commandDetails(
    event,
    journal,
  );
}

export function registration(result, registered) {
  if (!result.common)
    return "<p>The histories have different opening records. Review their case identities separately.</p>";
  if (registered)
    return "<p>This incoming history is already registered in the case.</p>";
  return `<details data-preview-branches><summary>Compare complete histories</summary><div></div></details>
    <details><summary>Register this evidence dispute</summary>
      <form data-dispute-register aria-label="Register evidence dispute">
      <p class="cb-help cb-wide">Keep both original branches in this case. The open dispute blocks a new acceptance until another reviewer adjudicates it.</p>
      <label class="cb-wide">Reason for opening the dispute<textarea required name="reason" maxlength="2500"></textarea></label>
      <label>Registered by<input required name="actor" maxlength="80"></label>
      <button class="button primary" type="submit">Register dispute</button></form></details>`;
}

export function disputeLedger(item) {
  if (!item.disputes.length) return "";
  const rows = item.disputes.map((d) => {
    const resolved = d.resolution;
    return `<li><strong>${resolved ? "Adjudicated" : d.reconsiderations.length ? "Reopened" : "Open"} · registered by ${esc(d.actor)}</strong>
      <p>${esc(d.reason)}</p><p class="cb-meta">Recorded ${esc(showTime(d.at))} · journal event #${d.seq}</p>
      <details data-dispute="${esc(d.incomingTip)}"><summary>Inspect dispute recorded at #${d.seq}</summary><div></div></details></li>`;
  });
  return `<section aria-label="Evidence disputes"><h3>Evidence disputes</h3><ul class="cb-list">${rows.join("")}</ul></section>`;
}

function resolutionForm(d, followUps) {
  return `<form data-type="adjudicate" aria-label="Adjudicate dispute">
    <input type="hidden" name="incomingTip" value="${esc(d.incomingTip)}">
    <p class="cb-help cb-wide">Cite a divergent event from each branch and explain the disposition. For reassessment, cite a contested source and a later capture on its active successor or original document. A single follow-up must address the source lineage of both source-bearing citations.</p>
    ${d.reconsiderations.length ? `<p class="cb-help cb-wide">A new reviewer must adjudicate this reopened dispute. The registrar (${esc(d.actor)}), challenger (${esc(d.reconsiderations.at(-1).actor)}) and earlier adjudicator (${esc(d.reconsiderations.at(-1).prior.actor)}) have already participated.</p>` : ""}
    <label>Local cited event<select name="localRef" required><option value="">Choose local event</option>${options(d.localJournal.events.slice(d.common))}</select></label>
    <label>Incoming cited event<select name="incomingRef" required><option value="">Choose incoming event</option>${options(d.incomingJournal.events.slice(d.common))}</select></label>
    <label>Disposition<select name="outcome" required><option value="">Choose disposition</option><option value="retain-local">Retain local evidence</option><option value="reassessed">Reassessed after follow-up</option></select></label>
    <label hidden data-followup>Follow-up case event<select disabled name="followUp"><option value="">Choose follow-up capture</option>${options(followUps)}</select></label>
    ${followUps.length ? "" : '<p class="cb-help cb-wide">To use reassessment, first record a follow-up capture on an active source.</p>'}
    <label class="cb-wide">Adjudication rationale<textarea name="reason" maxlength="2500" required></textarea></label>
    <label>Reviewed by<input name="actor" maxlength="80" required></label>
    <button class="button primary" type="submit">Record adjudication</button></form>`;
}

function rulingSummary(r, prior = false) {
  return `<h4>${prior ? "Earlier ruling" : "Recorded adjudication"}</h4>
    <p>${r.outcome === "retain-local" ? "Retained local evidence" : "Reassessed after follow-up"} · ${esc(r.actor)} · ${esc(showTime(r.at))}</p>
    <p>${esc(r.reason)}</p><p class="cb-meta">Ruling case event #${r.caseRef} · ${esc(r.caseHash)}</p>
    <p class="cb-meta">Local citation #${r.localRef} · incoming citation #${r.incomingRef}${r.followUp ? " · follow-up case event #" + r.followUp : ""}</p>
    <details data-resolution-citations="${esc(r.caseHash)}"><summary>${prior ? "Inspect earlier ruling citations" : "Inspect adjudication citations"}</summary><div></div></details>`;
}

function reconsiderations(d) {
  if (!d.reconsiderations.length) return "";
  return `<section aria-label="Reconsideration history"><h4>Reconsideration history</h4>
    <ol class="cb-list">${d.reconsiderations
      .map(
        (challenge) => `<li>
      ${rulingSummary(challenge.prior, true)}
      <p><strong>Reopened by ${esc(challenge.actor)}</strong> · ${esc(showTime(challenge.at))} · case event #${challenge.caseRef}</p>
      <p>${esc(challenge.reason)}</p>
      <details data-challenge-evidence="${challenge.caseRef}"><summary>Inspect reopening evidence #${challenge.evidenceRef}</summary><div></div></details>
    </li>`,
      )
      .join("")}</ol></section>`;
}

export function reconsiderForm(item, d, events) {
  const choices = reconsiderationEvidence(item, d, events);
  if (!choices.length)
    return "<p>No eligible observation. Record fresh evidence after the ruling. Use an active source from the cited lineage when the ruling identifies one. Only the latest observation on that source is eligible.</p>";
  return `<form data-type="reconsider" aria-label="Reconsider adjudication">
    <input type="hidden" name="incomingTip" value="${esc(d.incomingTip)}">
    <input type="hidden" name="rulingHash" value="${esc(d.resolution.caseHash)}">
    <p class="cb-help cb-wide">Reopens ruling #${d.resolution.caseRef} by ${esc(d.resolution.actor)} and preserves its original citations.</p>
    <label>New evidence<select name="evidenceRef" required><option value="">Choose an observation</option>${options(choices)}</select></label>
    <p class="cb-help cb-wide" data-evidence-freshness></p><div class="cb-wide" data-contested-observation></div>
    <label class="cb-wide">Reason for reconsideration<textarea name="reason" maxlength="2500" required></textarea></label>
    <label>Challenged by<input name="actor" maxlength="80" required></label>
    <button class="button primary" type="submit">Reopen dispute</button></form>`;
}

export function refreshReviewEvidence(form, item, d, events) {
  const reopening = form.dataset.type === "reconsider";
  if (!reopening && !d.reconsiderations.length) return;
  const choices = reopening
    ? reconsiderationEvidence(item, d, events)
    : hearingFollowUps(item, d, events);
  const select = reopening ? form.elements.evidenceRef : form.elements.followUp;
  const selected = Number(select.value);
  const stillEligible = choices.some((e) => e.seq === selected);
  select.innerHTML =
    (reopening
      ? '<option value="">Choose an observation</option>'
      : '<option value="">Choose follow-up capture</option>') +
    options(choices, selected);
  if (reopening) {
    if (!stillEligible)
      form.querySelector("[data-contested-observation]").replaceChildren();
    form.querySelector("[data-evidence-freshness]").textContent = choices.length
      ? ""
      : "No cited observation is current. Record fresh evidence before reopening.";
  }
}

export function observationDetail(event, journal) {
  return commandDetails(event, journal, "Cited case event digest");
}

export function disputeDetail(item, d, events, historical) {
  const activeIds = new Set(item.sources.map((s) => s.id));
  const followUps =
    historical || d.resolution
      ? []
      : d.reconsiderations.length
        ? hearingFollowUps(item, d, events)
        : events.filter(
            (e) =>
              e.seq > d.localJournal.events.length + 1 &&
              e.command.type === "capture" &&
              activeIds.has(e.command.sourceId),
          );
  const r = d.resolution;
  const result = r
    ? rulingSummary(r) +
      (historical
        ? ""
        : "<details data-reconsider-entry><summary>Reconsider this ruling</summary><div></div></details>")
    : historical
      ? "<p>Open at this historical revision.</p>"
      : resolutionForm(d, followUps);
  return `<p>Shared history through case event #${d.common}.</p>
    <p class="cb-meta">Local tip · ${esc(d.localTip)}<br>Incoming tip · ${esc(d.incomingTip)}</p>
    <div class="cb-controls"><button type="button" class="button" data-side="local" data-action="download-branch">Download archived local package</button>
      <button type="button" class="button" data-side="incoming" data-action="download-branch">Download original incoming package</button></div>
    <details data-archived-branches><summary>Inspect archived branch events</summary><div></div></details>${reconsiderations(d)}${result}`;
}

export function updateOutcome(select) {
  const field = select.form.querySelector("[data-followup]");
  const followUp = field.querySelector("select");
  const needed = select.value === "reassessed";
  field.hidden = !needed;
  followUp.disabled = !needed;
  followUp.required = needed;
  if (!needed) followUp.value = "";
}

export function resolutionCitations(d, history, r) {
  const follow = r.followUp ? history[r.followUp - 1] : null;
  return `<h4>Local citation</h4>${commandDetails(d.localJournal.events[r.localRef - 1], d.localJournal)}
    <h4>Incoming citation</h4>${commandDetails(d.incomingJournal.events[r.incomingRef - 1], d.incomingJournal)}
    ${follow ? "<h4>Follow-up citation</h4>" + commandDetails({ ...follow, seq: r.followUp, at: follow.recordedAt ?? follow.at, hash: r.followUpHash }, null, "Adjudicated case event digest") : ""}`;
}
