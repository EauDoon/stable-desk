import { openDutyRows } from "./casebook.js";
import { createDutyResponses } from "./duty-response-ui.js";
import { saveDutyHandoff } from "./casebook-store.js";
import { showDay, showTime } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

export function dutyHistory(item) {
  if (!item.dutyTransfers.length) return "";
  const rows = [...item.dutyTransfers].reverse().map(
    (t) =>
      `<li><strong>${esc(t.kind)} ${esc(t.dutyId)} · ${esc(t.sourceId)}</strong>
     <p>${esc(t.previousOwner)} → ${esc(t.owner)} · due ${esc(showDay(t.due))}</p><p>${esc(t.reason)}</p>
     <p class="cb-meta">#${esc(t.seq)} · ${esc(showTime(t.at))} · ${esc(t.actor)}</p></li>`,
  );
  return `<section aria-label="Duty handoff history"><h3>Duty handoff history</h3><ul class="cb-list">${rows.join("")}</ul></section>`;
}

export function createDutyHandoff(run, saved) {
  const element = document.createElement("section");
  element.className = "cb-card";
  element.setAttribute("aria-label", "Duty handoff");
  element.innerHTML = `<h2>Duty handoff</h2><p class="cb-help" data-duty-scope></p>
    <details><summary>Hand off open duties</summary><label>Current duty owner<select data-duty-owner></select></label>
    <form aria-label="Transfer open duties"><fieldset><legend>Select duties to transfer</legend><div data-duty-list></div></fieldset>
    <label>New duty owner<input required maxlength="80" name="owner"></label>
    <label>Reason for handoff<textarea name="reason" required maxlength="2500"></textarea></label>
    <label>Recorded by<input required maxlength="80" name="actor"></label>
    <button class="button primary" type="submit" disabled>Transfer selected duties</button></form>
    <p class="cb-help" data-duty-message aria-live="polite"></p></details>`;
  const form = element.querySelector("form"),
    choose = element.querySelector("[data-duty-owner]"),
    list = element.querySelector("[data-duty-list]"),
    message = element.querySelector("[data-duty-message]"),
    button = form.querySelector("button"),
    details = element.querySelector("details");
  const responses = createDutyResponses(run, saved);
  element.append(responses.element);
  let book,
    rows = [],
    stale = false;
  function selected() {
    return [...form.querySelectorAll('input[name="duty"]:checked')].map(
      (input) => input.value,
    );
  }
  function selection() {
    const count = selected().length;
    button.disabled = stale || !count || details.hidden;
    message.textContent = stale
      ? "The saved casebook changed. Load the latest saved casebook and select the current duties."
      : !rows.length
        ? "There are no open escalations or access retries."
        : count
          ? `${count} selected for transfer.`
          : "Choose the open duties for this handoff.";
  }
  function showOwner() {
    const duties = rows.filter((r) => r.ownerKey === choose.value);
    list.innerHTML = duties
      .map(
        (
          r,
        ) => `<label class="cb-choice"><input type="checkbox" name="duty" value="${esc(r.fromRef)}">
      <span><strong>${esc(r.title)} (${esc(r.caseId)}) · ${esc(r.dutyId)}</strong><br>
      ${esc(r.kind === "escalation" ? r.level + " escalation" : r.level + " access retry")} · ${esc(r.sourceId)} · due ${esc(showDay(r.due))}<br>
      ${esc(r.source.url)}<br>${esc(r.reason)}</span></label>`,
      )
      .join("");
    form.hidden = !duties.length;
    selection();
  }
  choose.addEventListener("change", () => {
    form.reset();
    showOwner();
  });
  form.addEventListener("change", selection);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (stale || details.hidden || button.disabled) return;
    const owner = choose.selectedOptions[0].textContent,
      pins = selected(),
      expected = book;
    const fields = Object.fromEntries(
      ["owner", "reason", "actor"].map((k) => [
        k,
        form.elements[k].value.trim(),
      ]),
    );
    run(async () => {
      const next = await saveDutyHandoff(expected, owner, pins, fields);
      saved(
        next,
        `Transferred ${pins.length} open ${pins.length === 1 ? "duty" : "duties"} to ${fields.owner}.`,
      );
    });
  });
  return {
    element,
    markStale() {
      stale = true;
      responses.render(book, rows, details.hidden, stale);
      selection();
    },
    refresh(next, historical, cases) {
      details.hidden = historical;
      element.querySelector("[data-duty-scope]").textContent = historical
        ? "Return to Current record to view and transfer open duties."
        : "Current workspace. Transfer selected escalations and source access retries. Their due dates and evidence requirements stay attached to each duty.";
      if (next === book) {
        responses.render(book, rows, historical, stale);
        selection();
        return;
      }
      book = next;
      stale = false;
      rows = openDutyRows(cases);
      responses.render(book, rows, historical, stale);
      const previous = choose.value,
        owners = new Map();
      for (const r of rows)
        if (!owners.has(r.ownerKey)) owners.set(r.ownerKey, r.owner);
      choose.innerHTML = [...owners]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`)
        .join("");
      if (owners.has(previous)) choose.value = previous;
      form.reset();
      showOwner();
    },
  };
}
