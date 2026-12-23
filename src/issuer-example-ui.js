import { examples } from "./issuer-example.js";
import { showDay } from "./dates.js";
import { escapeHTML as esc } from "./workflow-ui.js";

export function issuerConditions(assessment, today, maxAge) {
  return assessment.coverage
    .map(({ source, latest, condition }) => {
      const age = latest
        ? (Date.parse(today) - Date.parse(latest.observed)) / 86400000
        : null;
      const result =
        condition === "missing"
          ? "missing observation"
          : condition === "stale"
            ? `stale · ${age} days old, limit ${maxAge} days`
            : condition;
      return `<li>${esc(source.title)} · ${esc(result)}</li>`;
    })
    .join("");
}

export function issuerRefusal(assessment, today, maxAge) {
  const messages = [];
  const sourceBlockers = new Set();
  for (const { source, latest, condition } of assessment.coverage) {
    if (condition === "supports") continue;
    sourceBlockers.add(source.id + ": " + condition);
    if (condition === "missing") {
      messages.push(source.title + " has no recorded observation.");
    } else if (condition === "stale") {
      const age = (Date.parse(today) - Date.parse(latest.observed)) / 86400000;
      const when =
        source.title + " was observed on " + showDay(latest.observed) + " UTC. ";
      messages.push(
        when +
          (age < 0
            ? "That date is ahead of this device’s review date."
            : "It is " +
              age +
              " days old, beyond the " +
              maxAge +
              "-day limit."),
      );
    } else {
      messages.push(
        source.title + " does not support sign-off (" + condition + ").",
      );
    }
  }
  for (const blocker of assessment.blockers) {
    if (
      !sourceBlockers.has(blocker) &&
      !(sourceBlockers.size && blocker.startsWith("Needs "))
    )
      messages.push(blocker);
  }
  return (
    "Acceptance blocked. " +
    messages.join(" ") +
    " Record any missing observations, or choose Hold for review and explain what needs updating."
  );
}

export function issuerPanel(example, item, assessment, today, decisionFields) {
  const choices = examples
    .map(
      ({ key, label }) =>
        `<button class="button" type="button" data-action="issuer-open" data-example="${key}">Open ${label.toLowerCase()}</button>`,
    )
    .join(" ");
  let body = "";
  if (example && item.archived) {
    body = `<p>${esc(item.title)} is archived. Its case record and decisions are available below.</p>`;
  } else if (example) {
    let hasUnrecorded = false;
    const documents = example.documents
      .map((doc) => {
        const active = item.sources.some((s) => s.id === doc.source.id);
        const recorded = item.captures.some(
          (row) => row.sourceId === doc.source.id,
        );
        const available = active && !recorded;
        if (available) hasUnrecorded = true;
        return `<li><label class="cb-check"><input type="checkbox" name="source" value="${esc(doc.source.id)}" ${available ? "checked" : "disabled"}><strong>${esc(doc.source.title)}</strong></label>
        <p class="cb-meta">${esc(doc.source.publisher)} · observed ${esc(showDay(doc.observed))} UTC · ${esc(doc.locator)}</p>
        <p>${esc(doc.excerpt)}</p><p class="cb-meta">${esc(doc.source.url)} · ${!active ? "replaced" : recorded ? "observation on file" : "ready to record"}</p></li>`;
      })
      .join("");
    const latest = item.decisions.at(-1);
    body = `<h3>${esc(item.title)}</h3><p>${esc(item.question)} Both sources are required. Each observation is valid for ${esc(item.maxAge)} days.</p>
      <form aria-label="Example source observations" data-issuer-evidence><fieldset class="cb-wide"><legend>Original example documents</legend><ul class="cb-list">${documents}</ul>
      <button class="button" type="submit" ${hasUnrecorded ? "" : "disabled"}>Record selected evidence</button></fieldset></form>
      <h4>Required evidence on file</h4><ul data-issuer-conditions>${issuerConditions(assessment, today, item.maxAge)}</ul>
      <form data-type="decide" aria-label="Issuer decision">${decisionFields}<p data-issuer-feedback class="cb-wide" hidden></p></form>
      ${latest ? `<p>Last recorded decision · <strong>${esc(latest.disposition)}</strong> · ${esc(latest.reason)}</p><button class="button" type="button" data-action="decision-export" data-decision-ref="${esc(latest.seq)}">Download issuer decision</button>` : ""}`;
  }
  return `<section class="cb-card" id="issuer-review" aria-label="Fictional issuer review"><h2>Review a fictional issuer</h2>
    <p>Compare two evidence sets for Cedar Quay USD. All documents, people and findings in the examples are fictional. Opening an example saves its case in this browser.</p>
    <div class="cb-controls">${choices}</div>${body}</section>`;
}
