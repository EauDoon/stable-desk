import { archiveBlockers } from "./casebook.js";
import { showDay, showTime } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

const reasonField = (label) =>
  `<label class="cb-wide">${label}<textarea name="reason" maxlength="2500" rows="2" required></textarea></label>`;
const actor =
  '<label>Recorded by<input name="actor" required maxlength="80"></label>';

function recording(item, status) {
  const blockers = archiveBlockers(item);
  return `<details><summary>Archive this case</summary><form data-type="archive" aria-label="Archive case">
 <p class="cb-help cb-wide">Conclude a case with a current accepted decision, or withdraw it from review. Archiving preserves the evidence and removes the case from active work.</p>
 ${blockers.length ? `<div class="cb-block cb-wide"><strong>Resolve before archiving</strong><ul>${blockers.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></div>` : ""}
 <p class="cb-meta cb-wide" data-conclusion-status aria-live="polite">${conclusionStatus(status)}</p>
 <label><span id="retirement-outcome">Archive outcome</span><select name="kind" aria-labelledby="retirement-outcome" required>
 <option value="">Choose an outcome</option><option value="concluded"${status === "current" ? "" : " disabled"}>Concluded</option><option value="withdrawn">Withdrawn</option></select></label>
 ${reasonField("Archive reason")}${actor}<button class="button primary" type="submit"${blockers.length ? " disabled" : ""}>Archive case</button>
 </form></details>`;
}

const conclusionStatus = (status) =>
  status === "current"
    ? "Current accepted decision available for conclusion."
    : "Conclusion requires a current accepted decision. Withdrawal remains available once all outstanding duties are closed.";

function reactivate(a, on) {
  return `<details><summary>Reactivate this case</summary><form data-type="reactivate" aria-label="Reactivate case">
 <p class="cb-help cb-wide">Reopen this archived case, assign responsibility and set its next review date. A fresh sign-off is required after reactivation.</p>
 <p class="cb-meta cb-wide">Archive to reactivate · ${esc(a.retirementId)}</p>
 <input type="hidden" name="retirementId" value="${esc(a.retirementId)}">
 <label>New case owner<input name="owner" maxlength="80" required></label>
 <label>New review due (UTC)<input type="date" name="due" min="${esc(on)}" required></label>
 ${reasonField("Reactivation reason")}${actor}<button class="button primary" type="submit">Reactivate case</button>
 </form></details>`;
}

function cycle(a, current) {
  const r = a.reactivation;
  return `<li data-retirement-id="${esc(a.retirementId)}" ${current ? "data-current-retirement" : ""}>
 <strong>${a.kind === "concluded" ? "Concluded" : "Withdrawn"} · archive event #${esc(a.seq)}</strong>
 <p>Owner at archive · ${esc(a.owner)} · review due ${esc(showDay(a.due))} UTC</p>
 ${a.decisionSeq ? `<p>Last decision at archive · event #${esc(a.decisionSeq)}</p>` : "<p>No decision recorded at archive.</p>"}
 <p class="cb-snapshot">${esc(a.reason)}</p><p class="cb-meta">Archived by ${esc(a.actor)} · ${esc(showTime(a.at))} · ${esc(a.retirementId)}</p>
 ${
   r
     ? `<p><strong>Reactivated · event #${esc(r.seq)}</strong></p><p class="cb-snapshot">${esc(r.reason)}</p>
 <p>Owner · ${esc(r.owner)} · review due ${esc(showDay(r.due))} UTC</p><p class="cb-meta">Reactivated by ${esc(r.actor)} · ${esc(showTime(r.at))}</p>`
     : ""
 }
 </li>`;
}

export function retirementPanel(item, status, historical, on) {
  const a = item.archived;
  return `<section aria-label="Case lifecycle"><h3>Case lifecycle</h3>
 ${a ? '<p class="cb-block">Archived case. Its record, signed evidence and exports remain available. Reactivate the case to resume work.</p>' : ""}
 ${
   item.retirements.length
     ? `<ul class="cb-list">${[...item.retirements]
         .reverse()
         .map((r) => cycle(r, r.retirementId === a?.retirementId))
         .join("")}</ul>`
     : ""
 }
 ${historical ? "" : a ? reactivate(a, on) : recording(item, status)}</section>`;
}

export function refreshRetirement(panel, status, on) {
  const f = panel.querySelector('form[data-type="archive"]');
  if (f) {
    f.elements.kind.querySelector('[value="concluded"]').disabled =
      status !== "current";
    if (status !== "current" && f.elements.kind.value === "concluded")
      f.elements.kind.value = "";
    f.querySelector("[data-conclusion-status]").textContent =
      conclusionStatus(status);
  }
  const due = panel.querySelector('form[data-type="reactivate"] [name="due"]');
  if (due) due.min = on;
}
