import { renewalPlan } from "./casebook.js";
import { saveCommand } from "./casebook-store.js";
import { showDay } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

function sourceRecord(row) {
  const c = row.capture;
  return `<p>${esc(row.source.publisher)} · ${esc(row.sourceId)} · ${esc(row.source.url)}</p>
    <p class="cb-snapshot">${esc(c.excerpt)}</p>
    <p class="cb-meta">Observed ${esc(showDay(row.observed))} UTC · ${esc(c.locator)} · ${esc(c.stance)} · recorded by ${esc(c.actor)}</p>
    <p class="cb-meta">Renewal reference (SHA-256) · <code data-renewal-pin>${esc(row.captureRef)}</code></p>`;
}

function dueLabel(days) {
  if (days < 0)
    return (
      "Overdue by " + Math.abs(days) + " " + (days === -1 ? "day" : "days")
    );
  return days === 0
    ? "Overdue today"
    : "Upcoming in " + days + " " + (days === 1 ? "day" : "days");
}

function rowHTML(row) {
  return `<li data-renewal-case="${esc(row.caseId)}" data-renewal-source="${esc(row.sourceId)}">
    <h4>${esc(row.source.title)} · ${esc(row.title)}</h4>
    <p>${esc(dueLabel(row.daysUntil))} · first stale ${esc(showDay(row.expiresOn))} UTC</p>
    <p>Owner · ${esc(row.owner)} · case ${esc(row.caseId)}</p>
    ${sourceRecord(row)}
    <button class="button" type="button" data-open-renewal>Review renewal</button></li>`;
}

function dayAfter(day) {
  return new Date(Date.parse(day + "T00:00:00Z") + 86400000)
    .toISOString()
    .slice(0, 10);
}

function editorHTML(row, on) {
  return `<h3 tabindex="-1">Reread ${esc(row.source.title)}</h3>
    <p>Case · ${esc(row.title)} (${esc(row.caseId)}) · owner ${esc(row.owner)}</p>
    ${sourceRecord(row)}
    <form data-renewal-save aria-label="Pinned evidence renewal">
    <p class="cb-help cb-wide">Record a fresh reading of this source. Choose the stance its content supports. A new capture reopens the case for sign-off.</p>
    <label>Observed on (UTC)<input name="observed" type="date" required min="${esc(dayAfter(row.observed))}" max="${esc(on)}" value="${esc(on)}"></label>
    <label>Page or section locator<input name="locator" maxlength="400" required></label>
    <label class="cb-wide">Dated excerpt or observation<textarea name="excerpt" maxlength="4000" required></textarea></label>
    <label>Relation to the question<select name="stance" required><option value="">Select a stance</option><option value="supports">Supports</option><option value="contradicts">Contradicts</option><option value="unclear">Unclear</option></select></label>
    <label>Recorded by<input name="actor" required maxlength="80"></label>
    <button class="button primary" type="submit">Save evidence renewal</button>
    <button class="button" type="button" data-renewal-failure>Record failed access instead</button>
    <button class="button" type="button" data-cancel-renewal>Dismiss reread</button></form>`;
}

export function createRenewals({ current, today, run, saved, openFailure }) {
  const element = document.createElement("section");
  element.className = "cb-card";
  element.setAttribute("aria-label", "Evidence renewals");
  element.innerHTML = `<h2>Evidence renewals</h2><p data-renewal-scope class="cb-help"></p>
    <div data-renewal-live><form data-horizon aria-label="Renewal window">
      <label>Look ahead (UTC days)<input name="days" type="number" min="0" max="90" step="1" required value="7"></label>
      <button class="button" type="submit">Update renewal window</button></form>
    <p data-renewal-total></p><ul class="cb-list" data-renewal-rows></ul><div data-renewal-editor></div></div>
    <p aria-live="polite" data-renewal-message></p>`;
  const rows = element.querySelector("[data-renewal-rows]"),
    editor = element.querySelector("[data-renewal-editor]"),
    message = element.querySelector("[data-renewal-message]"),
    total = element.querySelector("[data-renewal-total]");
  let book,
    day,
    horizon = 7,
    plan = [],
    pin = null,
    readOnly = false,
    stale = false;
  function close() {
    pin = null;
    editor.replaceChildren();
  }
  function controls() {
    for (const button of rows.querySelectorAll("button"))
      button.disabled = Boolean(pin) || stale;
    const f = editor.querySelector("form");
    if (f) {
      f.elements.observed.max = day;
      f.querySelector('[type="submit"]').disabled =
        stale || day <= pin.row.observed;
      f.querySelector("[data-renewal-failure]").disabled = stale;
    }
    element.querySelector("[data-horizon] button").disabled = stale;
  }
  function draw() {
    plan = renewalPlan(book, day, horizon);
    rows.innerHTML = plan.map(rowHTML).join("");
    total.textContent =
      plan.length +
      " renewal" +
      (plan.length === 1 ? "" : "s") +
      " overdue or due within " +
      horizon +
      " UTC days of " +
      showDay(day) +
      ".";
    controls();
  }
  function markStale() {
    if (stale) return;
    stale = true;
    plan = [];
    rows.replaceChildren();
    total.textContent = "";
    message.textContent =
      "Another tab changed the journal. Load the latest saved casebook before reviewing renewals. Any open reread is out of date.";
    controls();
  }
  element.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || readOnly) return;
    if (button.hasAttribute("data-cancel-renewal")) {
      close();
      controls();
      message.textContent = stale
        ? "Load the latest saved casebook to continue."
        : "Reread dismissed.";
      return;
    }
    if (stale) return;
    if (button.hasAttribute("data-open-renewal") && !pin) {
      const node = button.closest("[data-renewal-case]");
      const row = plan.find(
        (r) =>
          r.caseId === node.dataset.renewalCase &&
          r.sourceId === node.dataset.renewalSource,
      );
      if (!row) return;
      pin = { row, expected: book };
      editor.innerHTML = editorHTML(row, day);
      controls();
      message.textContent =
        day <= row.observed
          ? "A renewal needs an observation from a later UTC day."
          : "";
      editor.querySelector("h3").focus();
    } else if (button.hasAttribute("data-renewal-failure") && pin) {
      const { row } = pin;
      close();
      controls();
      message.textContent = "";
      openFailure(row.caseId, row.sourceId);
    }
  });
  element.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (readOnly || stale) return;
    const f = event.target;
    if (f.matches("[data-horizon]")) {
      const size = f.elements.days.valueAsNumber;
      if (Number.isInteger(size) && size >= 0 && size <= 90) {
        horizon = size;
        draw();
      }
    } else if (f.matches("[data-renewal-save]") && pin) {
      const { row, expected } = pin,
        fields = Object.fromEntries(new FormData(f));
      run(async () => {
        const next = await saveCommand(expected, {
          ...fields,
          type: "capture",
          caseId: row.caseId,
          sourceId: row.sourceId,
          renewalOf: row.captureRef,
        });
        close();
        saved(next, row);
        message.textContent =
          "Renewed " + row.sourceId + " for case " + row.caseId + ".";
      });
    }
  });
  return {
    element,
    markStale,
    refresh(on, historical) {
      readOnly = historical;
      element.querySelector("[data-renewal-live]").hidden = readOnly;
      element.querySelector("[data-renewal-scope]").textContent = readOnly
        ? "Current workspace. Return to Current record to view and act on portfolio renewals."
        : "Current workspace. Review overdue and upcoming source observations across saved cases.";
      const next = current(),
        changed = book !== next;
      if (changed) {
        if (pin) {
          close();
          message.textContent =
            "The casebook changed. Select the source again to start a fresh reread.";
        } else message.textContent = "";
        stale = false;
      }
      if (changed || day !== on) {
        book = next;
        day = on;
        if (!stale) draw();
      }
    },
  };
}
