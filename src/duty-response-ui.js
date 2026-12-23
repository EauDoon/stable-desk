import { openDutyRows, responseLabel } from "./casebook.js";
import { saveCommand } from "./casebook-store.js";
import { showDay, showTime } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

export function recipientHistory(item) {
  if (!item.dutyTransfers.length) return "";
  const current = openDutyRows([item]).filter((r) => r.transferred);
  const states = current.map(
    (r) =>
      `<li>${esc(r.dutyId)} · ${esc(r.sourceId)} · ${esc(r.owner)} · due ${esc(showDay(r.due))} · ${esc(responseLabel(r.response))}</li>`,
  );
  const replies = item.dutyResponses.map(
    (r) =>
      `<li><strong>${esc(r.dutyId)} · ${esc(r.sourceId)} · ${esc(responseLabel(r))}</strong>
    <p>${esc(r.reason)}</p><p class="cb-meta">#${esc(r.seq)} · ${esc(showTime(r.at))} · ${esc(r.actor)}</p></li>`,
  );
  return `<section aria-label="Recipient response record"><h3>Recipient responses</h3>
    <p>Open transferred duties at this point in the record</p>${states.length ? `<ul>${states.join("")}</ul>` : "<p>None</p>"}
    ${replies.length ? `<h4>Responses recorded</h4><ol>${replies.join("")}</ol>` : ""}</section>`;
}

export function createDutyResponses(run, saved) {
  const element = document.createElement("details");
  element.innerHTML = `<summary>Incoming shift responses</summary>
    <p data-duty-response-summary></p><p>Record whether you can take a transferred duty. It remains assigned until the next handoff.</p>
    <form aria-label="Recipient response"><label>Transferred duty<select name="duty"></select></label>
    <p data-duty-response-current></p><label>Your response<select name="outcome"></select></label>
    <label>Next action or coverage constraint<textarea name="reason" required maxlength="2500"></textarea></label>
    <label>Responding assignee<input name="actor" required maxlength="80" autocomplete="off"></label>
    <button type="submit" class="button primary">Record recipient response</button></form>`;
  const form = element.querySelector("form");
  const choose = form.elements.duty;
  let book,
    rows = [],
    disabled = false;
  const selected = () => rows.find((r) => r.fromRef === choose.value);
  function showDuty() {
    const r = selected();
    form.hidden = !r;
    if (!r) return;
    const last = r.response;
    element.querySelector("[data-duty-response-current]").textContent =
      `${r.title} · ${r.kind} · ${r.source.url} · due ${showDay(r.due)}. ` +
      (last
        ? `${responseLabel(r.response)} by ${last.actor} at ${showTime(last.at)}. ${last.reason}`
        : "Awaiting the assigned recipient’s response.");
    const choices = [
      ["acknowledged", "Acknowledge duty"],
      ["needs-cover", "Request cover"],
    ];
    form.elements.outcome.innerHTML = choices
      .filter(([v]) => last?.outcome !== v)
      .map(([v, label]) => `<option value="${v}">${label}</option>`)
      .join("");
    form.elements.actor.value = "";
    form.elements.reason.value = "";
  }
  choose.addEventListener("change", showDuty);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const row = selected();
    if (!row || disabled || element.hidden) return;
    const expected = book;
    const command = {
      type: "respond-duty",
      caseId: row.caseId,
      kind: row.kind,
      dutyId: row.dutyId,
      fromRef: row.fromRef,
      previousResponse: row.response?.tip ?? null,
      outcome: form.elements.outcome.value,
      actor: form.elements.actor.value.trim(),
      reason: form.elements.reason.value.trim(),
    };
    run(async () =>
      saved(
        await saveCommand(expected, command),
        `Recorded recipient response for ${row.dutyId}.`,
      ),
    );
  });
  return {
    element,
    render(next, duties, historical, stale) {
      element.hidden = historical;
      disabled = stale || historical;
      form.querySelector("button").disabled = disabled;
      if (next === book) return;
      book = next;
      rows = duties.filter((row) => row.transferred);
      const previous = choose.value;
      choose.innerHTML = rows
        .map(
          (r) =>
            `<option value="${esc(r.fromRef)}">${esc(responseLabel(r.response))} · ${esc(r.owner)} · ${esc(r.caseId)} · ${esc(r.dutyId)} · ${esc(r.sourceId)}</option>`,
        )
        .join("");
      if (rows.some((r) => r.fromRef === previous)) choose.value = previous;
      const pending = rows.filter((r) => !r.response).length;
      const cover = rows.filter(
        (r) => r.response?.outcome === "needs-cover",
      ).length;
      element.querySelector("[data-duty-response-summary]").textContent = rows.length
        ? `${pending} awaiting response · ${cover} requesting cover · ${rows.length - pending - cover} acknowledged`
        : "No open transferred duties.";
      showDuty();
    },
  };
}
