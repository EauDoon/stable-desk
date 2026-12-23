import { fetchSource } from "./review-client.js";
import { reviewStore } from "./review-store.js";
import {
  applyReview,
  initialReview,
  validateReview,
  parseV2Import,
  activeState,
  prepareDataset,
  weeklyBrief,
  reviewedCandidates,
  rolloverReview,
  REVIEW_MAX_EVENTS,
  WATCH,
  uuid,
  IMPORT_LIMIT_BYTES,
} from "./index-review.js";
import { escapeHTML as esc } from "./workflow-ui.js";
import { showTime } from "./dates.js";
import { icon } from "./icons.js";
import { VERSION } from "./version.js";
import {
  REVIEW_EXPORT_KEY,
  browserExportStorage,
  recordExport,
  readExport,
  exportStatus,
  reviewIdentity,
  reviewMarker,
  reviewExportLabel,
} from "./export-status.js";
const app = document.querySelector("#review-app");
let review = null,
  message = "",
  notice = "",
  pendingFocus = null,
  busy = false,
  selected = null,
  draft = {},
  importPreview = null,
  tab = "inbox",
  recoveryVersions = null,
  confirmReset = false,
  resetRaw = null,
  confirmRollover = false,
  rolloverRaw = null,
  unreadable = false,
  restorePreview = null,
  restoreExpected = null;
try { review = reviewStore.read(); }
catch (error) { message = error.message; unreadable = true; }
const op = () => `REVIEW-${uuid()}`;
const ACTOR = "local-reviewer";
let seed = null;
function download(value, name, type = "application/json") {
  const a = document.createElement("a"),
    url = URL.createObjectURL(
      new Blob(
        [typeof value === "string" ? value : JSON.stringify(value)],
        { type },
      ),
    );
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Decoding the adopted desk replays its whole history twice. `review` is
// replaced, never mutated, on every commit, restore and reset, so the decoded
// state is cached against that object's identity.
let decoded = { review: undefined, state: null };
function deskState() {
  if (decoded.review !== review) {
    const parsed = review ? parseV2Import(JSON.stringify(review.desk)) : null;
    decoded = {
      review,
      state: parsed ? activeState(parsed.seed, parsed.workspace) : null,
    };
  }
  return decoded.state;
}
// render() replaces the whole page, which would drop keyboard focus on every
// action. Remember what had focus by a stable selector and restore it; if it
// is disabled while busy, restore it on the next render; if it is gone, focus
// the current panel's heading.
const FOCUSABLE = "a[href], button, input, select, textarea";
function focusKey(element) {
  if (!element || !app.contains(element)) return undefined;
  for (const attr of ["data-tab", "data-action", "data-candidate"])
    if (element.hasAttribute(attr))
      return `[${attr}="${CSS.escape(element.getAttribute(attr))}"]`;
  if (element.id) return `#${CSS.escape(element.id)}`;
  const form = element.closest("form[id]");
  if (form && element.name)
    return `#${CSS.escape(form.id)} [name="${CSS.escape(element.name)}"]${element.value && element.type === "submit" ? `[value="${CSS.escape(element.value)}"]` : ""}`;
  return "";
}
function focusTarget(target) {
  if (!target.matches(FOCUSABLE)) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}
function render() {
  const key = focusKey(document.activeElement) ?? pendingFocus;
  paint();
  const localImport = app.querySelector('[data-action="preview-local"]');
  if (localImport) localImport.disabled = busy;
  pendingFocus = null;
  if (key === undefined || key === null) return;
  const target = (key && app.querySelector(key)) || app.querySelector("#panel-title");
  if (!target) return;
  if (target.disabled) pendingFocus = key;
  else focusTarget(target);
}
function paint() {
  const state = deskState();
  const pending =
      review?.candidates.filter((c) => c.status === "pending") ?? [],
    candidate = review?.candidates.find((c) => c.id === selected);
  const alerts = `${message ? `<div class="banner bad storage-banner" role="alert">${esc(message)}</div>` : ""}${notice ? `<div class="banner storage-banner" role="status">${esc(notice)}</div>` : ""}`;
  const main = unreadable
    ? recoverPanel()
    : `${review ? workPanels(state, pending, candidate) : startPanel()}${restorePanel()}`;
  app.innerHTML = `<main id="review-main" class="page review-shell"><div class="page-heading review-header"><div><h1>Keep the evidence current.</h1><p>One source, dated snapshots, and an explicit decision before any claim changes.</p></div><span class="pill">v${VERSION} · bounded source review</span></div>${alerts}${main}<aside class="banner demo-banner"><strong>Generic Stablecoin (STABLE) is fictional.</strong><span>No issuer, deployed token or partners. Public product context never proves STABLE acceptance.</span></aside><footer class="footer"><span>${review ? `Version ${review.version} · ${review.version} of ${REVIEW_MAX_EVENTS} operations used · <span data-export-status>${esc(reviewExportLabel(exportStatus(readExport(browserExportStorage, REVIEW_EXPORT_KEY), reviewIdentity(review))))}</span> · ` : ""}Stored in this browser. No account, server storage or automatic collection.</span><a href="./docs/V4_REVIEW.md">Review contract &amp; limitations</a></footer></main>`;
}
function recoverPanel() {
  return `<section class="panel"><h2>Recover unreadable review</h2><p>The saved bytes are preserved. Download them before explicitly discarding this record.</p><div class="button-row"><button class="button" data-action="backup-raw">Download raw review</button>${confirmReset ? '<button class="button danger" data-action="confirm-discard">Confirm discard unreadable review</button>' : ""}</div></section>`;
}
function restorePanel() {
  return `<section class="panel"><h2>Restore a review backup</h2><label class="file-label">Restore v4 review backup<input id="restore-file" type="file" accept="application/json,.json" ${busy ? "disabled" : ""}></label>${restorePreview ? `<h2>Restore preview</h2><p>Version ${restorePreview.version}: ${restorePreview.checks.length} checks, ${restorePreview.candidates.length} candidates, ${restorePreview.desk.workspace.events.length} desk events.</p><p>A different or older history requires an explicit reset after export. This does not change the separate research desk.</p><div class="button-row"><button class="button" data-action="backup-restore">Download backup before restore</button><button class="button primary" data-action="confirm-restore" ${draft.restoreBackedUp ? "" : "disabled"}>Confirm restore</button></div>` : ""}</section>`;
}
function startPanel() {
  return `<section class="panel"><h2 id="panel-title">Choose a safe starting point</h2><p>Review work is stored in this browser only. Nothing is uploaded. Export the file to keep a copy or move it to another device.</p><div class="button-row"><button class="button primary" data-action="create">Start from public baseline</button><button class="button" data-action="preview-local">Import local v2 export</button></div><label class="file-label">Choose exported v2 file<input id="import-file" type="file" accept="application/json,.json" ${busy ? "disabled" : ""}></label>${importPreview ? `<div class="detail-section"><h3>Import preview</h3><p>${esc(importPreview.workspace.id)} · ${esc(importPreview.workspace.events.length)} preserved v2 events. Reviewer labels are local, not authenticated.</p><p>Download the original first, then confirm the copy into this browser.</p><div class="button-row"><button class="button" data-action="backup-import">Download original v2 backup</button><button class="button primary" data-action="confirm-import" ${draft.backedUp ? "" : "disabled"}>Confirm import</button></div></div>` : ""}</section>`;
}
function workPanels(state, pending, candidate) {
  const tabButton = (id, label) =>
    `<button class="tab-button" data-tab="${id}" aria-pressed="${tab === id}">${label}</button>`;
  const rollover = confirmRollover
    ? `<section class="panel"><h2>Start a new review period</h2><p>The current period was downloaded first. The new period keeps the adopted workspace, the latest snapshot and any pending candidate, so the next check is still compared with the last capture. The ${review.version} recorded operations and reviewed candidates stay in that file and in the recovery copies, not in the new period.</p></section>`
    : "";
  const recovery = recoveryVersions
    ? `<section class="panel"><h2>Prior committed recovery copies</h2><p>Download a prior state for inspection. This never replaces live state or erases history.</p>${recoveryVersions.length ? `<label>Prior version<select id="recovery-version">${recoveryVersions.map((v) => `<option value="${v.key}">Version ${v.version} (${v.key.slice(0, 8)})</option>`).join("")}</select></label><button class="button" data-action="download-recovery">Download selected recovery copy</button>` : "<p>No earlier commits.</p>"}</section>`
    : "";
  const files = `<div class="review-toolbar"><button class="button" data-action="export">Export review backup</button><button class="button" data-action="export-desk">Export adopted workspace</button><button class="button" data-action="recovery">Download recovery manifest</button><button class="button" data-action="brief">Weekly change brief</button>${review.version > 0 ? `<button class="button" data-action="rollover">Start new review period</button>${confirmRollover ? '<button class="button primary" data-action="confirm-rollover">Confirm new review period</button>' : ""}` : ""}<button class="button" data-action="reset">Reset local review</button>${confirmReset ? '<button class="button danger" data-action="confirm-reset">Confirm erase local review</button>' : ""}</div>`;
  return `<section class="panel review-source"><div><h2>${esc(WATCH.title)}</h2><p><a href="${esc(WATCH.url)}" target="_blank" rel="noopener noreferrer">Original public page ${icon("external", 14)}</a></p><p class="muted small">Checks are manually triggered. The first successful capture establishes a monitoring baseline; it does not endorse a claim. Navigation and scripts are excluded. Layout failures remain unresolved.</p></div><button class="button primary" data-action="check" ${busy ? "disabled" : ""}>Check source now</button></section>${files}${rollover}${recovery}<div class="tab-row">${tabButton("inbox", `Review inbox (${pending.length})`)}${tabButton("history", "Checks & review history")}</div>${tab === "history" ? historyPanel() : inboxPanel(state, pending, candidate)}`;
}
function historyPanel() {
  const checks = review.checks
    .toReversed()
    .map(
      (c) =>
        `<article class="review-event"><strong>${esc(c.outcome)}</strong>${c.carriedFrom ? ' <span class="pill">carried</span>' : ""} · ${esc(showTime(c.at))}<p class="small">${esc(c.note)} <span class="mono">${c.hash ? `SHA-256 ${esc(c.hash)}` : `HTTP ${esc(c.status ?? "unresolved")}`}</span></p></article>`,
    )
    .join("");
  const journal = review.journal
    .toReversed()
    .map(
      (e) =>
        `<article class="review-event journal-event"><strong>${esc(e.type)}</strong>${e.carriedFrom ? ` <span class="pill">carried from version ${esc(e.carriedFrom.version)}</span>` : ""} · ${esc(showTime(e.at))}<p class="small">${esc(e.actor)} · operation ${esc(e.opId)} · ${esc(e.candidateId ?? "")}<br><span class="mono">SHA-256 ${esc(e.eventHash)}</span></p></article>`,
    )
    .join("");
  return `<section class="panel"><h2 id="panel-title">Actual recorded checks</h2>${checks || "<p>No checks have run.</p>"}<h2>Review &amp; save history</h2>${journal || "<p>No changes recorded.</p>"}${reviewedMarkup(review)}</section>`;
}
function inboxPanel(state, pending, candidate) {
  const rows = pending
    .map(
      (c) =>
        `<button class="review-candidate" data-candidate="${esc(c.id)}"><strong>Official source text changed</strong><span>Fetched ${esc(showTime(c.fetchedAt))} · ${esc(c.id)}</span></button>`,
    )
    .join("");
  const detail =
    candidate && candidate.status === "pending"
      ? `<section class="panel" id="candidate-detail"><p class="mono muted">${esc(candidate.id)} · ${esc(candidate.status)}</p><h2>Inspect before adopting</h2><p>Previous fetch ${esc(showTime(candidate.previousFetchedAt))}. Current fetch ${esc(showTime(candidate.fetchedAt))}. <a href="${esc(candidate.url)}" target="_blank" rel="noopener noreferrer">Dated source citation ${icon("external", 14)}</a></p><div class="review-diff"><details open><summary>Previous source text · ${esc(candidate.beforeHash.slice(0, 12))}</summary><pre>${esc(candidate.beforeText)}</pre></details><details open><summary>Current source text · ${esc(candidate.afterHash.slice(0, 12))}</summary><pre>${esc(candidate.afterText)}</pre></details></div><p><strong>Currently adopted claim:</strong> ${esc(state.evidence[candidate.evidenceId].value.statement)}</p><form id="review-form"><label>Reviewed replacement claim<textarea name="statement" maxlength="3000">${esc(draft.statement ?? "")}</textarea></label><label>Classification<select name="classification"><option value="company_claim">Company claim</option><option value="analyst_inference" ${draft.classification === "analyst_inference" ? "selected" : ""}>Analyst inference</option></select></label><label>Review rationale<textarea name="rationale" required minlength="8" maxlength="2000">${esc(draft.rationale ?? "")}</textarea></label><p class="small muted">Acceptance records this source snapshot and invalidates affected assumption reviews. It never endorses decisions or relationships. A stale evidence basis blocks acceptance.</p><div class="button-row"><button class="button primary" name="choice" value="accepted" type="submit" ${busy ? "disabled" : ""}>Accept reviewed revision</button><button class="button" name="choice" value="rejected" type="submit" ${busy ? "disabled" : ""}>Reject candidate</button></div></form></section>`
      : "";
  return `<section class="panel"><h2 id="panel-title">Review inbox</h2><p class="muted">Page-text differences are review candidates, not verified facts or automated recommendations.</p>${rows || '<div class="review-empty">No candidates pending. Adopted evidence is unchanged.</div>'}</section>${detail}`;
}
// Candidates that left the inbox stay inspectable: what changed, who decided,
// why, and the claim adopted. Reviewer labels are local and unauthenticated.
const STATUS_TONE = { accepted: "good", rejected: "", superseded: "warn" };
function reviewedMarkup(review) {
  const list = reviewedCandidates(review);
  return `<h2>Reviewed candidates</h2>${
    list
      .map(
        (c) =>
          `<article class="review-event reviewed-candidate" data-reviewed="${esc(c.id)}"><div><span class="pill ${STATUS_TONE[c.status] ?? ""}">${esc(c.status)}</span> · fetched ${esc(showTime(c.fetchedAt))}${c.reviewedAt ? ` · reviewed ${esc(showTime(c.reviewedAt))}` : ""}</div>${
            c.status === "superseded"
              ? '<p class="small">Superseded by a later source change before review.</p>'
              : `<p class="small">Reviewer ${esc(c.reviewedBy)} (local label, not authenticated). Rationale: ${esc(c.rationale)}</p>`
          }${c.adoptedStatement ? `<p class="small"><strong>Adopted claim:</strong> ${esc(c.adoptedStatement)}</p>` : ""}<details><summary>Source text: previous fetch ${esc(showTime(c.previousFetchedAt))} and this fetch</summary><div class="review-diff"><div><p class="small">Previous · SHA-256 ${esc(c.beforeHash.slice(0, 12))}</p><pre>${esc(c.beforeText)}</pre></div><div><p class="small">This fetch · SHA-256 ${esc(c.afterHash.slice(0, 12))}</p><pre>${esc(c.afterText)}</pre></div></div></details><p class="small muted">Candidate ${esc(c.id)}</p></article>`,
      )
      .join("") || "<p>No candidates reviewed yet.</p>"
  }`;
}
// The model runs synchronously, then the commit is persisted under the store's
// cross-tab lock. A rejected commit throws, so no caller can mistake a failure
// for a saved revision.
async function commit(input) {
  const result = applyReview(review, input, ACTOR);
  if (result.duplicate) return result;
  const saved = await reviewStore.write(review, result.state);
  review = saved;
  retireReviewActions();
  return result;
}
// A backup download applies only to its own preview. Invalidate both
// choices before reading a replacement, even if that read fails.
function clearTransferPreviews() {
  importPreview = null;
  restorePreview = null;
  restoreExpected = null;
  delete draft.raw;
  delete draft.backedUp;
  delete draft.restoreBackedUp;
}
// Downloads and confirmations refer to one saved review. Retire them
// only after a successful write, so a refused change preserves the draft.
function retireReviewActions() {
  clearTransferPreviews();
  confirmReset = false;
  resetRaw = null;
  confirmRollover = false;
  rolloverRaw = null;
  recoveryVersions = null;
}
async function run(fn) {
  if (busy) return;
  busy = true;
  notice = "";
  render();
  try {
    await fn();
    message = "";
  } catch (e) {
    message = e.message;
  } finally {
    busy = false;
    render();
  }
}
app.addEventListener("input", (event) => {
  if (event.target.closest("#review-form"))
    draft = {
      ...draft,
      ...Object.fromEntries(new FormData(event.target.closest("form"))),
    };
});
app.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target,
    values = Object.fromEntries(new FormData(form));
  if (form.id === "review-form") {
    const c = review.candidates.find((c) => c.id === selected),
      choice = event.submitter.value;
    draft = { ...draft, ...values };
    const intent = {
      type: choice,
      candidateId: c.id,
      expectedCandidateHash: c.afterHash,
      expectedVersion: review.version,
      statement: values.statement,
      classification: values.classification,
      rationale: values.rationale,
    };
    if (
      !draft.operation ||
      JSON.stringify(draft.operation.intent) !== JSON.stringify(intent)
    )
      draft.operation = { opId: op(), intent };
    run(async () => {
      await commit({ ...intent, opId: draft.operation.opId });
      selected = null;
      draft = {};
    });
  }
});
app.addEventListener("click", (event) => {
  const target = event.target.closest(
    "[data-action],[data-tab],[data-candidate]",
  );
  if (!target) return;
  if (target.dataset.tab) {
    tab = target.dataset.tab;
    render();
    return;
  }
  if (target.dataset.candidate) {
    selected = target.dataset.candidate;
    draft = {};
    render();
    const heading = app.querySelector("#candidate-detail h2");
    if (heading) focusTarget(heading);
    return;
  }
  const action = target.dataset.action;
  if (action === "check") return;
  if (action === "backup-raw") {
    run(() => {
      resetRaw = reviewStore.raw();
      download(resetRaw, "stable-desk-unreadable-review.txt", "text/plain");
      confirmReset = true;
    });
    return;
  }
  if (action === "confirm-discard") {
    run(async () => {
      await reviewStore.clear(resetRaw);
      unreadable = false;
      confirmReset = false;
    });
    return;
  }
  if (action === "export-desk") {
    download(review.desk, "stable-desk-adopted-workspace.json");
    message = "";
    notice = "Open Research desk > Workspace & data (the Workspace backup and import button) > Preview adopted source review to copy directly in this browser, or choose this exported file on another device. Review Decisions; review backups remain separate.";
    render();
    return;
  }
  if (action === "backup-restore") {
    download(restoreExpected ?? restorePreview, "stable-desk-before-restore.json");
    draft.restoreBackedUp = true;
    render();
    return;
  }
  if (action === "confirm-restore") {
    run(async () => {
      review = await reviewStore.replace(restoreExpected, restorePreview);
      retireReviewActions();
      draft = {};
      selected = null;
    });
    return;
  }
  if (action === "preview-local") {
    clearTransferPreviews();
    try {
      const raw = localStorage.getItem("stable-desk:v2");
      if (!raw)
        throw new Error(
          "No saved local v2 workspace. Choose its exported file instead.",
        );
      importPreview = parseV2Import(raw);
      draft = { raw, backedUp: false };
      message = "";
    } catch (e) {
      message = e.message;
    }
    render();
    return;
  }
  if (action === "backup-import") {
    download(draft.raw, "stable-desk-original-v2.json");
    draft.backedUp = true;
    render();
    return;
  }
  if (action === "export") {
    download(review, "stable-desk-v4-review-backup.json");
    recordExport(browserExportStorage, REVIEW_EXPORT_KEY, reviewMarker(review));
    render();
    return;
  }
  if (action === "reset") {
    // Reset is explicit and never automatic: the current state is downloaded
    // first, then the user must confirm in a second step.
    run(() => {
      reviewStore.assertCurrent(review);
      resetRaw = reviewStore.raw();
      download(resetRaw, "stable-desk-v4-review-before-reset.json");
      confirmReset = true;
    });
    return;
  }
  if (action === "rollover") {
    // Like reset: the current period is downloaded first, then the user must
    // confirm in a second step.
    run(() => {
      reviewStore.assertCurrent(review);
      rolloverRaw = reviewStore.raw();
      download(rolloverRaw, "stable-desk-v4-review-before-new-period.json");
      confirmRollover = true;
    });
    return;
  }
  if (action === "confirm-rollover") {
    run(async () => {
      if (reviewStore.raw() !== rolloverRaw) {
        confirmRollover = false;
        throw new Error("The review changed after it was downloaded. Choose Start new review period again so the downloaded file holds every operation.");
      }
      const previous = review.version;
      review = await reviewStore.rollover(review, rolloverReview(review, ACTOR));
      retireReviewActions();
      selected = null;
      draft = {};
      notice = `New review period started at version ${review.version}, carried from version ${previous}. The previous period is in the downloaded file and the recovery copies.`;
    });
    return;
  }
  if (action === "confirm-reset") {
    run(async () => {
      await reviewStore.clear(resetRaw);
      review = null;
      selected = null;
      draft = {};
      retireReviewActions();
    });
    return;
  }
  if (action === "create" || action === "confirm-import") {
    run(async () => {
      if (review) throw new Error("Review work already exists here.");
      const initial = initialReview(
        seed,
        action === "create" ? null : JSON.parse(draft.raw),
      );
      review = await reviewStore.replace(null, initial);
      clearTransferPreviews();
      draft = {};
    });
    return;
  }
  if (action === "download-recovery") {
    const version = document.querySelector("#recovery-version").value;
    run(async () => {
      const found = reviewStore.recovery(version);
      if (!found) throw new Error("That recovery copy is unavailable.");
      download(found, `stable-desk-recovery-${version}.json`);
    });
    return;
  }
  run(async () => {
    if (action === "brief")
      download(
        weeklyBrief(review),
        "stable-desk-weekly-brief.md",
        "text/markdown",
      );
    if (action === "recovery") {
      recoveryVersions = reviewStore.backups();
      download(
        { versions: recoveryVersions, at: new Date().toISOString() },
        "stable-desk-recovery-manifest.json",
      );
    }
  });
});
// The source fetch is the only async step. It is awaited before the model runs,
// so a network failure never produces a committed check.
app.addEventListener("click", async (event) => {
  if (!event.target.closest('[data-action="check"]') || busy) return;
  busy = true;
  notice = "";
  render();
  try {
    const result = await fetchSource();
    await commit({
      type: "check",
      opId: op(),
      expectedVersion: review.version,
      capture: result.capture,
    });
    message = "";
  } catch (e) {
    message = e.message;
  } finally {
    busy = false;
    render();
  }
});
app.addEventListener("change", (event) => {
  const { id, files } = event.target;
  if (busy || (id !== "restore-file" && id !== "import-file")) return;
  const file = files[0];
  if (!file) return;
  clearTransferPreviews();
  run(async () => {
    if (file.size > IMPORT_LIMIT_BYTES) throw new Error("Import exceeds 4 MB.");
    const expected = review;
    const raw = await file.text();
    if (id === "restore-file") {
      const parsed = validateReview(JSON.parse(raw));
      reviewStore.assertCurrent(expected);
      restoreExpected = expected;
      restorePreview = parsed;
    } else {
      importPreview = parseV2Import(raw);
      draft = { raw, backedUp: false };
    }
  });
});
try {
  const response = await fetch(new URL("../data/baseline.json", import.meta.url));
  if (!response.ok) throw new Error("Baseline could not be loaded.");
  seed = prepareDataset(await response.json());
} catch (error) {
  app.innerHTML = `<main class="load-error"><h1>Source review could not open</h1><p>${esc(error.message)}</p><p>Serve the repository over HTTP.</p><a href="./">Open the research desk</a></main>`;
  throw error;
}
render();
