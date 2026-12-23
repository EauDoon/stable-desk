import { previewNotice } from "./source-notice.js";
import { saveNotice } from "./casebook-store.js";
import { showDay, showTime } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

const eligible = (m) =>
  !m.archived && m.role === "active" && m.noticeState === "unfiled";
const noticeStates = {
  unfiled: "Unfiled",
  open: "Open follow-up",
  resolved: "Resolved follow-up",
  conflict: "Conflicting escalation ID",
};

function citation(c) {
  return `<p class="cb-snapshot">${esc(c.excerpt)}</p><p class="cb-meta">Journal event #${esc(c.seq)} · observed ${esc(showDay(c.observed))} · ${esc(c.stance)} · ${esc(c.locator)}</p><p class="cb-meta">Recorded by ${esc(c.actor)} · ${esc(showTime(c.at))}</p>`;
}
function source(s) {
  return `<strong>${esc(s.title)}</strong> · ${esc(s.publisher)} · ${esc(s.id)}<br><span class="cb-meta">${esc(s.url)}</span>`;
}
function impactRow(m) {
  const issue = m.issue;
  const resolution = issue?.resolution;
  return `<li data-notice-case="${esc(m.caseId)}" data-notice-source="${esc(m.source.id)}">
    <h4>${esc(m.title)} · ${esc(m.caseId)}</h4>
    ${m.archived ? "<p><strong>Archived case · historical reference only</strong></p>" : ""}
    <p>Owner · ${esc(m.owner)} · case status · ${esc(m.status)}</p>
    <p>${m.role === "active" ? "Active source" : "Retired source"} · ${source(m.source)}</p>
    ${m.successor ? `<p>Active successor · ${source(m.successor)}</p>` : ""}
    <p>Notice status · <strong>${esc(noticeStates[m.noticeState])}</strong></p>
    ${issue ? `<p class="cb-meta">Escalation ${esc(issue.issueId)} · ${esc(issue.owner)} · ${esc(issue.severity)} · due ${esc(showDay(issue.due))} UTC</p>` : ""}
    ${resolution ? `<p class="cb-meta">Resolved by ${esc(resolution.actor)} · ${esc(showTime(resolution.at))} · ${esc(resolution.reason)}</p>` : ""}
    <details data-notice-evidence><summary>Source evidence and decisions</summary><div></div></details>
    ${eligible(m) ? `<label class="cb-check"><input type="checkbox" name="selected" value="${esc(m.caseId)}">Select ${esc(m.caseId)}</label>` : ""}
  </li>`;
}
function evidence(m) {
  const d = m.decision;
  return `<h5>Latest observation on this source</h5>${m.latestCapture ? citation(m.latestCapture) : "<p>No capture recorded for this source.</p>"}
    <h5>Latest decision citing this source</h5>${
      d
        ? `<p>Journal event #${esc(d.seq)} · ${esc(d.disposition)} · ${esc(d.actor)} · ${esc(showTime(d.at))}</p>
    <p>${d.isLatest ? "Latest decision in this case." : "A later case decision cites different evidence."}</p><p>${esc(d.reason)}</p>
    <h5>Original passage cited at sign-off</h5>${d.basisCapture ? citation(d.basisCapture) : "<p>No original capture recorded.</p>"}`
        : "<p>No decision cites a capture from this source.</p>"
    }`;
}

// Keep the notice form mounted across case switches. A change in its identity,
// review date or journal requires a new impact preview and fresh selections.
export function createNoticeTool({ current, today, run, saved }) {
  const element = document.createElement("section");
  element.className = "cb-card";
  element.setAttribute("aria-label", "Source correction notices");
  element.innerHTML = `<h2>Source correction notices</h2>
    <p class="cb-help">Look up a correction across saved cases using its document URL and case-sensitive notice reference. Filing assigns one follow-up to each selected case’s owner.</p>
    <p class="cb-meta" data-notice-scope></p>
    <form aria-label="Look up a source notice" data-notice-lookup>
      <label>Document URL<input name="url" type="url" required maxlength="1500" placeholder="https://"></label>
      <label>Notice reference<input name="reference" required maxlength="100" spellcheck="false"></label>
      <button class="button" type="submit">Preview notice impact</button>
    </form><p data-notice-feedback aria-live="polite"></p>
    <section aria-label="Notice impact" hidden data-notice-impact>
      <h3 tabindex="-1">Notice impact</h3><p data-notice-identity></p><p data-notice-summary></p>
      <form aria-label="File notice follow-ups" data-notice-file>
        <ul class="cb-list cb-wide" data-notice-matches></ul>
        <fieldset class="cb-wide" data-notice-fields><legend>Follow-up details</legend>
          <div class="cb-controls"><label><span id="cb-notice-severity">Severity</span><select name="severity" aria-labelledby="cb-notice-severity"><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option></select></label>
          <label>Follow-up due (UTC)<input type="date" name="due" required></label><label>Reviewed by<input name="actor" maxlength="80" required></label>
          <label class="cb-wide">Reason for follow-up<textarea name="reason" rows="2" maxlength="800" required></textarea></label></div>
          <p data-notice-selection aria-live="polite"></p>
          <button class="button primary" type="submit" disabled>File selected follow-ups</button>
        </fieldset>
      </form>
    </section>`;
  const lookup = element.querySelector("[data-notice-lookup]");
  const form = element.querySelector("[data-notice-file]");
  const impact = element.querySelector("[data-notice-impact]");
  const matches = element.querySelector("[data-notice-matches]");
  const feedback = element.querySelector("[data-notice-feedback]");
  const fields = element.querySelector("[data-notice-fields]");
  const button = form.querySelector("button");
  let snapshot = null;
  let historical = false;
  const identity = () => ({
    url: lookup.elements.url.value,
    reference: lookup.elements.reference.value,
  });
  const selected = () =>
    Array.from(
      form.querySelectorAll('[name="selected"]:checked'),
      (node) => node.value,
    );
  function clear(message) {
    snapshot = null;
    matches.replaceChildren();
    impact.hidden = true;
    button.disabled = true;
    feedback.textContent = message;
  }
  function controls() {
    if (!snapshot) return;
    for (const input of matches.querySelectorAll("input"))
      input.disabled = historical;
    const ids = selected();
    fields.disabled = historical;
    button.disabled = historical || !ids.length;
    element.querySelector("[data-notice-selection]").textContent = historical
      ? "Return to Current record to file follow-ups."
      : ids.length
        ? "Selected cases · " + ids.join(", ")
        : "Select the active cases that need follow-up.";
  }
  function preview(expected, notice, on) {
    clear("");
    const result = previewNotice(expected, notice, on);
    snapshot = { expected, notice, on, result };
    element.querySelector("[data-notice-identity]").textContent =
      result.reference + " · " + result.document;
    const count = result.matches.length;
    const distinct = new Set(result.matches.map((m) => m.caseId)).size;
    element.querySelector("[data-notice-summary]").textContent = count
      ? count +
        " matching source " +
        (count === 1 ? "record" : "records") +
        " across " +
        distinct +
        " " +
        (distinct === 1 ? "case" : "cases") +
        " on " +
        showDay(on) +
        " UTC."
      : "No saved case references this document.";
    matches.innerHTML = result.matches.map(impactRow).join("");
    fields.hidden = !result.matches.some(eligible);
    impact.hidden = false;
    controls();
  }
  lookup.addEventListener("input", () =>
    clear("Preview the updated notice to review matching cases."),
  );
  lookup.addEventListener("change", () => {
    if (
      snapshot &&
      (snapshot.notice.url !== lookup.elements.url.value ||
        snapshot.notice.reference !== lookup.elements.reference.value)
    )
      clear("Preview the updated notice to review matching cases.");
  });
  element.addEventListener(
    "toggle",
    (event) => {
      if (!event.target.matches("details[data-notice-evidence]") || !snapshot)
        return;
      const node = event.target,
        holder = node.querySelector("div");
      if (!node.open) {
        holder.replaceChildren();
        return;
      }
      const row = node.closest("[data-notice-case]");
      const match = snapshot.result.matches.find(
        (m) =>
          m.caseId === row.dataset.noticeCase &&
          m.source.id === row.dataset.noticeSource,
      );
      if (match) holder.innerHTML = evidence(match);
    },
    true,
  );
  form.addEventListener("change", (event) => {
    if (event.target.name === "selected") controls();
  });
  lookup.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    run(async () => preview(current(), identity(), today())).then(() => {
      if (snapshot) impact.querySelector("h3").focus();
    });
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    run(async () => {
      if (!snapshot || historical)
        throw Error("Preview the notice in the current record first.");
      const notice = identity();
      if (
        notice.url !== snapshot.notice.url ||
        notice.reference !== snapshot.notice.reference ||
        snapshot.on !== today()
      ) {
        clear(
          "The notice or UTC review date changed. Preview the impact again.",
        );
        throw Error(feedback.textContent);
      }
      const ids = selected();
      const details = Object.fromEntries(
        ["actor", "reason", "due", "severity"].map((name) => [
          name,
          form.elements[name].value,
        ]),
      );
      const next = await saveNotice(
        snapshot.expected,
        snapshot.notice,
        ids,
        details,
      );
      saved(next);
      preview(next, notice, today());
      feedback.textContent = "Filed follow-ups for " + ids.join(", ") + ".";
    }).then(() => {
      if (snapshot && !button.disabled) return;
      if (!impact.hidden) impact.querySelector("h3").focus();
    });
  });
  return {
    element,
    refresh(on, readOnly) {
      historical = readOnly;
      element.querySelector("[data-notice-scope]").textContent = readOnly
        ? "Current workspace. Source evidence and decisions below use the current workspace, including events after the displayed case cutoff. Return to Current record to file follow-ups."
        : "Current workspace. Impact is evaluated across all cases in the loaded journal.";
      fields.querySelector('[name="due"]').min = on;
      if (snapshot && (snapshot.expected !== current() || snapshot.on !== on))
        clear(
          "The casebook or UTC review date changed. Preview the impact again.",
        );
      controls();
    },
  };
}
