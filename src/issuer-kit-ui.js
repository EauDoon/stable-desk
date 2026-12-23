import { startReview } from "./casebook-store.js";
import { showDay } from "./dates.js";
import { icon } from "./icons.js";
import {
  issuerBoard,
  issuerSummary,
  LANES,
  MAX_NAME,
  RULES_AS_OF,
  STATES,
} from "./issuer-kit.js";
import { uuid } from "./workspace.js";
import { escapeHTML as esc } from "./workflow-ui.js";

// The date a finished answer comes back for review. Someone can change it.
const REVIEW_DAYS = 30;
const later = (day, days) =>
  new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
const items = (rows) => `<ul>${rows.map((row) => `<li>${esc(row)}</li>`).join("")}</ul>`;

/** What to look for, shown in the record of a case that the kit opened. */
export function laneGuide({ lane }, signed) {
  const rules = lane.rules.length
    ? `<div class="kit-rules"><h4>What the rules say</h4><ul>${lane.rules
        .map(
          (rule) =>
            `<li>${esc(rule.text)} <a href="${esc(rule.url)}" target="_blank" rel="noopener noreferrer">${esc(rule.label)}</a></li>`,
        )
        .join("")}</ul><p class="cb-meta">Rule texts as of ${esc(showDay(RULES_AS_OF))}. Check which rules apply to this issuer.</p></div>`
    : "";
  return `<details class="kit-guide"${signed ? "" : " open"}><summary>Evidence guide for ${esc(lane.label.toLowerCase())}</summary>
    <div class="kit-guide-body"><div><h4>Look for</h4>${items(lane.lookFor)}</div>
    <div><h4>Stop and check when</h4>${items(lane.reject)}</div>${rules}</div></details>`;
}

function cellHTML(cell, reviewId, activeCase) {
  const state = STATES[cell.state];
  const lane = `<span class="kit-lane">${esc(cell.label)}</span>`;
  if (cell.state === "none")
    return `<td><button type="button" class="kit-cell quiet" data-kit-add="${esc(reviewId)}" data-lane="${esc(cell.lane)}">${lane}<span class="kit-state">Start</span></button></td>`;
  const detail = cell.validUntil
    ? `In date until ${showDay(cell.validUntil)}`
    : cell.detail;
  return `<td><button type="button" class="kit-cell ${state.tone}" data-kit-case="${esc(cell.caseId)}"${cell.caseId === activeCase ? ' aria-current="true"' : ""}>${lane}<span class="kit-state">${esc(state.label)}</span><small>${esc(detail)}</small></button></td>`;
}

function rowHTML(row, activeCase) {
  const marks = row.cells
    .map((cell) => `<i class="${STATES[cell.state].tone}"></i>`)
    .join("");
  const next = row.next
    ? `Next: ${row.next.label}, ${STATES[row.next.state].label.toLowerCase()}`
    : "No open work";
  return `<tr data-review="${esc(row.reviewId)}"><th scope="row"><span class="kit-name">${esc(row.name)}</span>
    <span class="kit-marks" aria-hidden="true">${marks}</span>
    <span class="kit-count">${row.signedOff} of ${LANES.length} signed off</span>
    <span class="kit-next">${esc(next)}</span>
    <button type="button" class="text-button" data-kit-summary="${esc(row.reviewId)}">${icon("download", 14)} Download summary</button></th>
    ${row.cells.map((cell) => cellHTML(cell, row.reviewId, activeCase)).join("")}</tr>`;
}

function boardHTML(board, activeCase) {
  if (!board.length)
    return `<ol class="kit-questions">${LANES.map(
      (lane) =>
        `<li><strong>${esc(lane.label)}</strong><span>${esc(lane.question("the token"))}</span></li>`,
    ).join("")}</ol>`;
  return `<div class="kit-scroll"><table class="kit-board"><thead><tr><th scope="col">Issuer</th>${LANES.map((lane) => `<th scope="col">${esc(lane.label)}</th>`).join("")}</tr></thead>
    <tbody>${board.map((row) => rowHTML(row, activeCase)).join("")}</tbody></table></div>`;
}

function sourceFields(lane, i) {
  const title = lane.sources[i] ?? "";
  return `<fieldset class="kit-source" data-source${i < lane.minPublishers ? "" : " hidden disabled"}><legend>Source ${i + 1}</legend>
    <label>Document<input name="title" maxlength="400" value="${esc(title)}" required></label>
    <label>Link (HTTPS)<input name="url" type="url" maxlength="1500" placeholder="https://" required></label>
    <label>Publisher (optional)<input name="publisher" maxlength="140" placeholder="Site name if blank"></label></fieldset>`;
}

function laneFields(lane, chosen) {
  return `<fieldset class="kit-choice" data-lane-choice="${lane.key}"><legend class="sr-only">${esc(lane.label)}</legend>
    <label class="cb-check"><input type="checkbox" name="lane" value="${lane.key}"${chosen ? " checked" : ""}><span><strong>${esc(lane.label)}</strong><br>${esc(lane.question("the token"))}</span></label>
    <fieldset class="kit-fields" data-lane-fields${chosen ? "" : " hidden disabled"}>
      <div class="kit-limits"><label>Sources required<select name="minPublishers"><option value="1"${lane.minPublishers === 1 ? " selected" : ""}>1 source</option><option value="2"${lane.minPublishers === 2 ? " selected" : ""}>2 separate publishers</option></select></label>
      <label>Evidence valid for (days)<input name="maxAge" type="number" min="1" max="365" value="${lane.maxAge}" required></label></div>
      ${sourceFields(lane, 0)}${sourceFields(lane, 1)}</fieldset></fieldset>`;
}

function formHTML(row, chosen, day) {
  const open = new Set(
    row?.cells.filter((cell) => cell.state !== "none").map((cell) => cell.lane),
  );
  const nameField = row
    ? `<p class="cb-wide kit-target">Add questions to <strong>${esc(row.name)}</strong></p>`
    : `<label class="cb-wide">Issuer or token name<input name="name" maxlength="${MAX_NAME}" required autocomplete="off"></label>`;
  return `<form class="kit-form" aria-label="Issuer review">
    <h3 tabindex="-1">${row ? "Add questions" : "Start an issuer review"}</h3><p class="cb-block cb-wide" data-kit-note role="status" hidden></p>${nameField}
    <label>Case owner<input name="owner" maxlength="80" required></label>
    <label>Review again by (UTC)<input name="due" type="date" min="${day}" value="${later(day, REVIEW_DAYS)}" required></label>
    <label>Recorded by<input name="actor" maxlength="80" required></label>
    <div class="cb-wide"><h4>Questions</h4><p class="cb-help">Choose the questions you can start now, and give the page you will read for each one. You can add the others later.</p>
    ${LANES.filter((lane) => !open.has(lane.key))
      .map((lane) => laneFields(lane, chosen.includes(lane.key)))
      .join("")}</div>
    <p class="cb-help cb-wide">To accept evidence, a second person signs. The case owner and the person who recorded the evidence cannot accept it.</p>
    <button class="button primary" type="submit">Open the chosen questions</button>
    <button class="button" type="button" data-kit-cancel>Close without saving</button></form>`;
}

function readLane(choice) {
  const fields = choice.querySelector("[data-lane-fields]");
  const value = (scope, name) => scope.querySelector(`[name="${name}"]`).value;
  return {
    key: choice.dataset.laneChoice,
    maxAge: Number(value(fields, "maxAge")),
    minPublishers: Number(value(fields, "minPublishers")),
    sources: [...fields.querySelectorAll("[data-source]:not([hidden])")].map(
      (source) => ({
        title: value(source, "title"),
        publisher: value(source, "publisher"),
        url: value(source, "url"),
      }),
    ),
  };
}

// The form stays mounted while the user reads other cases, so a half-filled
// review survives a case switch. Only saving or closing removes it.
export function createIssuerKit({ current, today, run, saved, open, download }) {
  const element = document.createElement("section");
  element.className = "cb-card kit";
  element.id = "issuer-reviews";
  element.setAttribute("aria-label", "Issuer reviews");
  element.innerHTML = `<div class="kit-heading"><div><h2>Issuer reviews</h2>
      <p class="cb-help">Six questions to settle before you hold, list or integrate a stablecoin. Each cell shows the state of your review. It gives no verdict on the issuer.</p></div>
      <button class="button primary" type="button" data-kit-new>Start an issuer review</button></div>
    <p class="cb-block" data-kit-historical hidden>The board shows the current record. Return to Current record to start a review.</p>
    <div data-kit-form></div><div data-kit-board></div>`;
  const holder = element.querySelector("[data-kit-form]");
  const boardHolder = element.querySelector("[data-kit-board]");
  const start = element.querySelector("[data-kit-new]");
  let board = [];
  let target = null;

  function showForm(row, chosen) {
    target = row;
    holder.innerHTML = formHTML(row, chosen, today());
    start.hidden = true;
    holder.querySelector(row ? '[name="owner"]' : '[name="name"]').focus();
  }
  // A second Start adds to an open form. It never discards what was typed.
  function addLane(row, key) {
    const form = holder.querySelector("form");
    if (!form) return showForm(row, [key]);
    const note = form.querySelector("[data-kit-note]");
    if (target?.reviewId !== row.reviewId) {
      note.textContent = `Save or close this form before you add a question to ${row.name}.`;
      note.hidden = false;
      form.querySelector("h3").focus();
      return;
    }
    note.hidden = true;
    const box = form.querySelector(`[name="lane"][value="${key}"]`);
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    box.focus();
  }
  function closeForm() {
    holder.replaceChildren();
    target = null;
    start.hidden = false;
  }

  element.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const { kitCase, kitAdd, kitSummary } = button.dataset;
    if (button === start) showForm(null, ["reserves"]);
    else if (button.hasAttribute("data-kit-cancel")) {
      closeForm();
      start.focus();
    } else if (kitCase) open(kitCase);
    else if (kitAdd)
      addLane(
        board.find((row) => row.reviewId === kitAdd),
        button.dataset.lane,
      );
    else if (kitSummary) {
      const row = board.find((entry) => entry.reviewId === kitSummary);
      download(
        issuerSummary(current(), row.reviewId, today()),
        `issuer-review-${row.reviewId}-${today()}.md`,
        "text/markdown",
      );
    }
  });
  element.addEventListener("change", (event) => {
    const field = event.target;
    const choice = field.closest("[data-lane-choice]");
    if (!choice) return;
    if (field.name === "lane") {
      const fields = choice.querySelector("[data-lane-fields]");
      fields.hidden = fields.disabled = !field.checked;
    }
    if (field.name === "minPublishers") {
      const second = choice.querySelectorAll("[data-source]")[1];
      second.hidden = second.disabled = field.value === "1";
    }
  });
  element.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const form = event.target;
    const value = (name) => form.elements[name].value.trim();
    const review = {
      reviewId: target?.reviewId ?? uuid().replaceAll("-", "").slice(0, 8),
      name: target?.name ?? value("name"),
      owner: value("owner"),
      actor: value("actor"),
      due: value("due"),
      lanes: [...form.querySelectorAll("[data-lane-choice]")]
        .filter((choice) => choice.querySelector('[name="lane"]').checked)
        .map(readLane),
    };
    run(async () => {
      const next = await startReview(current(), review);
      closeForm();
      const count = review.lanes.length;
      saved(
        next,
        `kit.${review.reviewId}.${review.lanes[0].key}`,
        `Opened ${count} question${count === 1 ? "" : "s"} for ${review.name}.`,
      );
    });
  });

  return {
    element,
    refresh(book, day, historical, activeCase) {
      board = issuerBoard(book, day);
      boardHolder.innerHTML = boardHTML(board, activeCase);
      element.querySelector("[data-kit-historical]").hidden = !historical;
      start.disabled = historical;
      holder.hidden = historical;
      for (const button of boardHolder.querySelectorAll("[data-kit-add]"))
        button.disabled = historical;
      const due = holder.querySelector('[name="due"]');
      if (due) due.min = day;
    },
  };
}
