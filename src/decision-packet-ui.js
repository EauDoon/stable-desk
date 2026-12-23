import { accessAtSignoff } from "./source-access-ui.js";
import { showDay, showTime } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

const relations = {
  absent: "This browser has no saved copy of this case.",
  same: "The local case matches the packet through sign-off.",
  "local-later": "The local case continues past the packet.",
  "local-earlier": "The local case ends before the packet.",
  fork: "The local case and the packet have diverged.",
};

export function recipientComparison(comparison, decisionDigest) {
  if (!comparison) return "<p>Recipient comparison unavailable.</p>";
  const latest = comparison.latestDecision;
  const precedence = latest
    ? latest.digest === decisionDigest
      ? "The packet decision is the latest local decision."
      : `A later local decision #${latest.ref} supersedes this sign-off (${latest.disposition}, ${showTime(latest.at)}).`
    : "";
  return `<p><strong>${esc(relations[comparison.relation])}</strong></p>
    <p class="cb-meta">Compared on ${esc(showDay(comparison.on))} UTC · local events ${esc(comparison.localCount)} · packet events ${esc(comparison.packetCount)} · shared events ${esc(comparison.common)}</p>
    ${precedence ? `<p>${esc(precedence)}</p>` : ""}
    ${comparison.status ? `<p>Local assessment on that date · <strong>${esc(comparison.status)}</strong></p>` : ""}`;
}

function passage(row) {
  const { source, capture } = row;
  return `<li><strong>${esc(source.title)}</strong><p class="cb-meta">${esc(source.publisher)} · ${esc(source.id)}</p>
    ${accessAtSignoff(row.access)}
    <p><a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.url)}</a></p>
    ${
      capture
        ? `<p class="cb-snapshot">${esc(capture.excerpt)}</p>
      <p>Locator · ${esc(capture.locator)}</p><p>Stance · ${esc(capture.stance)}</p>
      <p class="cb-meta">Observed ${esc(showDay(capture.observed))} · recorded ${esc(showTime(capture.at))} by ${esc(capture.actor)}</p>
      <p class="cb-meta">Cited case event #${esc(capture.ref)} · ${esc(capture.digest)}</p>`
        : "<p>No capture was recorded for this source at sign-off.</p>"
    }</li>`;
}

export function decisionInspector(preview) {
  let details = "";
  if (preview?.kind === "decision") {
    const { report } = preview;
    const d = report.decision;
    details = `<section aria-label="Decision at sign-off"><h3 data-decision-heading tabindex="-1">Decision at sign-off</h3>
      <p><strong>${esc(report.title)}</strong> · ${esc(report.caseId)}</p><p>${esc(report.question)}</p>
      <p>Disposition · <strong>${esc(d.disposition)}</strong> · assessment at sign-off · <strong>${esc(d.status)}</strong></p>
      <p>Recorded by ${esc(d.actor)} · sign-off time <time datetime="${esc(d.at)}">${esc(showTime(d.at))}</time></p>
      <p class="cb-snapshot">${esc(d.reason)}</p>
      <p class="cb-meta">Cutoff case event #${esc(d.ref)} · decision SHA-256 · ${esc(d.digest)}</p>
      <h4>Blockers at sign-off</h4>${d.blockers.length ? `<ul>${d.blockers.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : "<p>None recorded.</p>"}
      <h4>Evidence cited at sign-off</h4><ul class="cb-list">${d.basis.map(passage).join("")}</ul></section>
      <section aria-label="Recipient comparison"><h3>Recipient comparison</h3><div data-recipient-comparison>${recipientComparison(report.comparison, d.digest)}</div></section>
      <p class="cb-help">To compare with a digest received separately, enter its 64 hexadecimal characters.</p>
      <form data-check-pin aria-label="Verify decision digest">
        <label>Expected decision SHA-256<input name="pin" required maxlength="128" spellcheck="false" autocomplete="off" value="${esc(preview.pin)}"></label>
        <button class="button" type="submit">Check decision digest</button></form>
      <p aria-live="polite" data-pin-result>${esc(preview.pinMessage)}</p>
      <button class="button" type="button" data-action="cancel">Dismiss decision packet</button>`;
  }
  return `<section class="cb-card"><h2>Inspect a decision packet</h2><p class="cb-help">Read a single decision and the evidence available when it was recorded. Inspection leaves the saved journal unchanged.</p>
    <label>Inspect decision packet<input type="file" accept=".json,application/json" data-decision-file></label>${details}</section>`;
}
