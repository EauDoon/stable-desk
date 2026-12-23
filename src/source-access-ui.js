import { openAccess } from "./casebook.js";
import { showDay, showTime } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

export function accessAtSignoff(access) {
  if (!access) return "";
  return `<section aria-label="Access at sign-off"><h5>Access at sign-off</h5>
    <p>${esc(access.kind)} · attempt ${esc(access.attemptId)}</p><p>${esc(access.reason)}</p>
    <p class="cb-meta">Checked by ${esc(access.actor)} · ${esc(showTime(access.at))}</p>
    <p class="cb-meta">Retry owner · ${esc(access.owner)} · due ${esc(showDay(access.due))} UTC</p></section>`;
}

export function failureTarget(item, sourceId) {
  const source = item.sources.find((s) => s.id === sourceId);
  if (!source) return "";
  const pending = openAccess(item, sourceId);
  return `<p>Source to check · ${esc(source.id)} · ${esc(source.url)}</p>
    ${pending ? `<p class="cb-block">A new failure supersedes open attempt ${esc(pending.attemptId)}.</p>` : ""}`;
}

export function accessHistory(item, historical, retryForm) {
  if (!item.accessAttempts.length)
    return '<p class="cb-meta">No failed access checks recorded.</p>';
  const sources = new Map(
    [...item.sources, ...item.replacements.map((r) => r.previousSource)].map(
      (s) => [s.id, s],
    ),
  );
  const active = new Set(item.sources.map((s) => s.id));
  const open = new Set(
    item.sources.map((s) => openAccess(item, s.id)?.attemptId).filter(Boolean),
  );
  const rows = [...item.accessAttempts].reverse().map((a) => {
    const source = sources.get(a.sourceId);
    const restored = a.recovery;
    let status = "Awaiting linked recovery";
    if (restored) status = "Recovered";
    else if (a.supersededBy) status = "Superseded by " + a.supersededBy;
    else if (a.retiredBy) status = "Retired with original source";
    return `<li data-attempt-id="${esc(a.attemptId)}">
      <h4>${esc(source.title)} · ${esc(a.kind)}</h4><p>Attempt status · <strong>${esc(status)}</strong></p>
      <p>Original source · ${esc(source.id)} · ${esc(source.url)}</p>
      <p class="cb-meta">Attempt ${esc(a.attemptId)} · journal event #${esc(a.seq)} · ${esc(showTime(a.at))} · checked by ${esc(a.actor)}</p>
      <p class="cb-snapshot">${esc(a.reason)}</p><p>Retry owner · ${esc(a.owner)} · due ${esc(showDay(a.due))} UTC</p>
      ${!active.has(a.sourceId) ? `<p class="cb-meta">This source is retired.${a.retiredBy ? ` Replacement ${esc(a.retiredBy.sourceId)} · journal event #${esc(a.retiredBy.seq)} · ${esc(showTime(a.retiredBy.at))}.` : ""}</p>` : ""}
      ${
        restored
          ? `<details><summary>Linked recovery evidence</summary><p class="cb-snapshot">${esc(restored.excerpt)}</p>
        <p>Stance · ${esc(restored.stance)} · observed ${esc(showDay(restored.observed))} · ${esc(restored.locator)}</p>
        <p class="cb-meta">Recovery event #${esc(restored.seq)} · ${esc(showTime(restored.at))} · recorded by ${esc(restored.actor)}</p></details>`
          : ""
      }
      ${!historical && open.has(a.attemptId) ? retryForm(a, source) : ""}
    </li>`;
  });
  return `<ul class="cb-list">${rows.join("")}</ul>`;
}
