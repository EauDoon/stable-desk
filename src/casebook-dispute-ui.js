import { replay } from "./casebook.js";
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
    return `<li><strong>${resolved ? "Adjudicated" : "Open"} · registered by ${esc(d.actor)}</strong>
      <p>${esc(d.reason)}</p><p class="cb-meta">Recorded ${esc(d.at)} · journal event #${d.seq}</p>
      <details data-dispute="${esc(d.incomingTip)}"><summary>Inspect dispute recorded at #${d.seq}</summary><div></div></details></li>`;
  });
  return `<section aria-label="Evidence disputes"><h3>Evidence disputes</h3><ul class="cb-list">${rows.join("")}</ul></section>`;
}

function resolutionForm(d, followUps) {
  return `<form data-type="adjudicate" aria-label="Adjudicate dispute">
    <input type="hidden" name="incomingTip" value="${esc(d.incomingTip)}">
    <p class="cb-help cb-wide">Cite a divergent event from each branch and explain the disposition. For reassessment, cite a contested source and a later capture on its active successor or original document. A single follow-up must address the source lineage of both source-bearing citations.</p>
    <label>Local cited event<select name="localRef" required><option value="">Choose local event</option>${options(d.localJournal.events.slice(d.common))}</select></label>
    <label>Incoming cited event<select name="incomingRef" required><option value="">Choose incoming event</option>${options(d.incomingJournal.events.slice(d.common))}</select></label>
    <label>Disposition<select name="outcome" required><option value="">Choose disposition</option><option value="retain-local">Retain local evidence</option><option value="reassessed">Reassessed after follow-up</option></select></label>
    <label hidden data-followup>Follow-up case event<select disabled name="followUp"><option value="">Choose follow-up capture</option>${options(followUps)}</select></label>
    ${followUps.length ? "" : '<p class="cb-help cb-wide">To use reassessment, first record a follow-up capture on an active source.</p>'}
    <label class="cb-wide">Adjudication rationale<textarea name="reason" maxlength="2500" required></textarea></label>
    <label>Reviewed by<input name="actor" maxlength="80" required></label>
    <button class="button primary" type="submit">Record adjudication</button></form>`;
}

export function disputeDetail(item, d, history, historical) {
  const activeIds = new Set(item.sources.map((s) => s.id));
  const followUps = history.flatMap((event, i) =>
    event.seq > d.seq &&
    event.command.type === "capture" &&
    activeIds.has(event.command.sourceId)
      ? [{ ...event, seq: i + 1, at: event.recordedAt ?? event.at }]
      : [],
  );
  const r = d.resolution;
  const result = r
    ? `<h4>Recorded adjudication</h4><p>${r.outcome === "retain-local" ? "Retained local evidence" : "Reassessed after follow-up"} · ${esc(r.actor)} · ${esc(r.at)}</p>
      <p>${esc(r.reason)}</p>
      <p class="cb-meta">Local citation #${r.localRef} · incoming citation #${r.incomingRef}${r.followUp ? " · follow-up case event #" + r.followUp : ""}</p>
      <details data-resolution-citations><summary>Inspect adjudication citations</summary><div></div></details>`
    : historical
      ? "<p>Open at this historical revision.</p>"
      : resolutionForm(d, followUps);
  return `<p>Shared history through case event #${d.common}.</p>
    <p class="cb-meta">Local tip · ${esc(d.localTip)}<br>Incoming tip · ${esc(d.incomingTip)}</p>
    <div class="cb-controls"><button type="button" class="button" data-side="local" data-action="download-branch">Download archived local package</button>
      <button type="button" class="button" data-side="incoming" data-action="download-branch">Download original incoming package</button></div>
    <details data-archived-branches><summary>Inspect archived branch events</summary><div></div></details>${result}`;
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

export function resolutionCitations(d, history) {
  const r = d.resolution;
  const follow = r.followUp ? history[r.followUp - 1] : null;
  return `<h4>Local citation</h4>${commandDetails(d.localJournal.events[r.localRef - 1], d.localJournal)}
    <h4>Incoming citation</h4>${commandDetails(d.incomingJournal.events[r.incomingRef - 1], d.incomingJournal)}
    ${follow ? "<h4>Follow-up citation</h4>" + commandDetails({ ...follow, seq: r.followUp, at: follow.recordedAt ?? follow.at, hash: r.followUpHash }, null, "Adjudicated case event digest") : ""}`;
}
