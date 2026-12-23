# Changelog

All notable changes to Stable Desk are recorded here. The format follows
[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and the
application version follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

The application version lives in `package.json` and is mirrored in
`src/version.js`; `npm run check:version` keeps them, the lockfile, this file
and any release tag in agreement. The formats the app reads and writes are
versioned separately and change only when the format itself changes: the
public dataset carries `meta.version` (`2026-11-27.generic.3`), workspace
exports carry `schemaVersion` 2 and source-review state carries
`schemaVersion` 4.

Version 3 was never released. Its hosted pilot is preserved, unmerged, on the
`v3-pilot` branch.

## [Unreleased]

## [5.12.0] - 2026-12-23

### Added

- Review a stablecoin issuer with six ready questions: reserves, redemption, authorisation, token control, liquidity and holder rights. Each one opens as a normal case with suggested evidence rules and a guide to what to look for. A board shows the state of every question for every issuer.
- Download one Markdown summary of an issuer review, with its passages, dates, sign-offs and decision digests.
- `npm run review:status` reports the same states from a casebook backup and returns an exit code for scripts. `data/example-casebook.json` is a fictional file to try it on.
- Dark theme on all four pages. It follows the system until the reader chooses.
- Browser tests check all four pages against the WCAG A and AA rules in both themes.
- Review all profiles from an exported workspace in one Markdown report with `report:changes -- export.json --all-profiles`.
- Casebook backup previews show how many events a restore would add and identify the first missing or different event before confirmation.
- Verify up to 20 independently pinned decision packets offline, compare them with a saved casebook, and export one JSON receipt without case passages or file paths.
- Return a distinct usage exit status for mistyped decision-verifier commands.

### Changed

- Stable Desk is now available under the MIT License. Earlier versions reserved all rights.
- All four pages share one header, one navigation and one visual system, with larger text. The casebook starts with the issuer board, and keeps the actions for a case above its history.
- Dates read as `23 Dec 2026` on every page. Files, journals and date inputs keep ISO dates.
- The pages serve their own fonts, Schibsted Grotesk and IBM Plex Mono.
- The test suite uses `@playwright/test` 1.66.0, and the workflows use `actions/setup-node` 7.2.0.

### Fixed

- Clear outdated restore previews and reset or rollover confirmations after a review changes. A refused restore keeps the current review and its pending choices.
- The review page no longer offers to start again when the saved review is unreadable. That button could only fail; the page now shows the recovery step alone.
- The atlas no longer states an old count of public sources.
- The source review and atlas pages link to every other page.
- Source buttons in the evidence list no longer sit inside the control that opens the record, which hid them from some assistive technology.
- Opening a case moves the page and the keyboard focus to that case. Before, the focus went back to the top of the page.
- Long values in the event history wrap inside the dialog.

## [5.11.0] - 2026-12-03

### Added

- Incoming assignees can acknowledge a transferred escalation or source retry, request cover and revise their response if circumstances change. The queue shows the response against the active assignment and source edition.
- Case history, text handovers and scoped packages preserve each response with its original reviewer, time and reason. A subsequent transfer or a successor source requires a fresh response.

## [5.10.0] - 2026-12-02

### Added

- Transfer selected open escalations and source access retries between assignees across cases in one local transaction. The operator records the reason and reviewer. Tasks keep their original deadlines, severity or access result, and required evidence.
- Inspect duty ownership history in a case or text handover and retain it across scoped transfers and full recovery. Previously signed decision packets keep their exact contents.

## [5.9.0] - 2026-12-01

### Added

- Archive a concluded review or withdraw an obsolete question. The case leaves the work queue and evidence renewal list. Its notice citations, evidence, decisions and exports remain available. Open escalations, access retries and disputes must be resolved before either kind of retirement.
- Reactivate the current retirement record with an owner, deadline and reason. Each retirement and reactivation stays in the history and travels with the case. A reactivated finding requires fresh sign-off against the evidence available at that time.

## [5.8.0] - 2026-12-01

### Added

- Plan rereads of supporting passages across cases. The renewal list shows the first UTC day each observation becomes stale, its case owner and the cited edition. Reviewers can look up to 90 days ahead or catch up on overdue work.
- Renew the exact preceding capture with a dated observation. A new reading can support, contradict or leave the question open. The case reopens for independent sign-off, and its handover preserves both dated passages and the predecessor reference.

## [5.7.0] - 2026-12-01

### Added

- Record a failed human access check against a required source, assign a retry owner and due date, and retain the earlier cited passage. Current coverage and acceptance show the failure. A later failed check supersedes the prior retry.
- Recover an open attempt with a dated reread of that edition. Coverage then reflects the new passage, including contradictory findings. Held decision packets, handovers and one-case transfers preserve the access history.

## [5.6.0] - 2026-12-01

### Added

- Look up a document correction across the casebook. Inspect its active and retired references, the latest observation and the original passage cited by the last decision that used each source.
- File source-specific follow-ups for selected cases in one local transaction. The queue uses the case owners and selected deadline. A repeated notice shows its open or resolved work and preserves prior decisions and earlier packets.

## [5.5.0] - 2026-12-01

### Added

- Export a decision with the case history through its original sign-off. Inspect exact dated passages and open blockers from a file, even in an empty browser profile.
- Compare a decision packet with the receiving browser's case and a separately recorded decision digest. The same read-only checks are available offline with `npm run decision:verify`.

## [5.4.0] - 2026-11-30

### Added

- Reopen a specific adjudication when a fresh, current observation on a contested source changes its basis. The case records the reviewer’s reason, the original ruling and the exact capture. Another reviewer can adjudicate again, and a fresh decision is required before acceptance is current.
- Prior rulings and reconsideration evidence survive historical inspection, backups, scoped transfers and cited text handovers. Version 5.4 reads existing casebooks. Use 5.4 or later for a journal containing a reconsideration.

## [5.3.0] - 2026-11-30

### Added

- Register a genuine fork as an evidence dispute, inspect and download both original branches, and block acceptance until another reviewer cites and adjudicates the divergent records. A reassessment requires a new observation on the contested source lineage.
- Review handovers, case packages and full backups carry the contested evidence and resolution through historical replay, late receipt and forwarding.

### Changed

- Case package intake rejects duplicate JSON member names before original file bytes can be retained. Fork archives share the existing workspace capacity and have explicit verification bounds. [Raw evidence, acceptance and compatibility](docs/CASEBOOK.md#adjudicate-diverging-evidence).

## [5.2.0] - 2026-11-30

### Added

- Export and verify one case, including its decisions, source lineage and escalations, without disclosing other cases or full-journal digests. The browser and offline verifier compare the incoming history with a recipient copy.
- Receive a new case or a matching history extension atomically. Duplicate and older deliveries preserve local work. Divergent histories show the contested fields for inspection. Original review dates determine historical freshness after a later receipt.

### Changed

- Text handovers now use case-local event numbers and digests that match the portable package. Full backups carrying received events preserve both the local receipt time and original review time. [Compatibility details](docs/CASEBOOK.md#storage-and-migration).

## [5.1.0] - 2026-11-30

### Added

- Reviewers can replace a source after inspecting its evidence, decision and escalation impact. The case reopens, the successor starts with missing coverage, and past decisions retain their original references. Open escalations follow successive moves until a reviewer resolves them with evidence from the current reference.

### Fixed

- Decision handovers now include the exact historical passages cited in decisions and escalation closures. Earlier handovers showed the latest source text and a revision number for the old passage.

## [5.0.0] - 2026-11-30

### Added

- Added the browser-local source casebook for questions that require a documented evidence review across sources. Its journal retains the question, ownership, deadlines, dated observations and diffs, escalation and closure evidence, decision basis, and later reassignment or reopening.
- Added historical replay, an owner and severity queue, a cited handover and validated portable backups. IndexedDB transactions reject stale writers and protect existing history during restore.
- The casebook uses a separate store. Existing research-desk exports and source review backups keep their original formats. See the [workflow, scope ledger and migration notes](docs/CASEBOOK.md).

- Added a browser and offline source dependency report, with publisher and source outage scenarios. Workspace text imports now enforce the documented limit in UTF-8 bytes.

## [4.3.0] - 2026-11-27

### Added

- **Earlier baseline notice.** A saved workspace keeps the dataset it was
  created on, so after a baseline refresh it reopened labelled "Imported
  baseline", the same label as an unrelated file, with no word about the
  newer repository baseline. When the repository change log lists the
  workspace's dataset as an earlier step, the desk now labels it "Earlier
  baseline" and shows both versions and dates, how many sources were added,
  the change titles since, and the export-then-reset path. The label is now
  also recomputed when another tab's saved workspace is loaded.

- **Public baseline 2026-11-27.generic.3.** The context was frozen at
  30 September 2026, before the OCC's final rule implementing the GENIUS Act
  (published 23 October 2026, effective 18 January 2027) and with no
  regulatory records at all. A fourth lane, Regulation, now holds that rule
  and MAS's September 2026 consultation on its stablecoin law. Dated primary
  releases add Tempo's mainnet, Visa's April 2026 settlement update,
  Mastercard's completed BVNK acquisition and Circle's Arc mainnet, and the
  new assumption A-P-G02-3 asks whether a real issuer could meet its market's
  licensing, reserve and redemption rules. Every earlier source was reopened
  on 27 November 2026 and still supports its claim, except PayPal's PYUSD
  page, which returned a security challenge: it keeps its 30 September access
  date and shows as an overdue check in the review queue. Saved workspaces
  keep the baseline they were created on.

- An evidence atlas with a 3D architecture map, case-specific public source lineage, pairwise coverage comparisons, a cited Markdown brief with assumptions and disproof criteria, record search, shareable selections and local JSON downloads. With scripts disabled, the desk and source review now offer working skip links and a readable atlas.

- **Reviewed candidates** in Source review's Checks & review history. Once
  a candidate was accepted, rejected or superseded, the page could not show
  it again: its rationale, page text and adopted claim were readable only in
  the seven-day brief or the raw backup, and a superseded candidate was never
  shown at all. The history now lists each one, newest first in journal
  order, with its status, fetch and review times, the unauthenticated
  reviewer label, the rationale, the adopted claim for an acceptance and both
  page texts with short hashes. It reads fields v4.1 already stores, so
  existing reviews and backups show their full history.

- **Start new review period** in Source review. The live review stops at 60
  operations (every check, acceptance and rejection counts), so one check a
  day ends it in about two months, and the refusal pointed at a retention
  feature that did not exist. The only way on was Reset, which discards the
  snapshot: the next capture became a new baseline and any page change since
  the last check never reached the inbox. When the 60th operation was a
  changed check, its candidate could be neither accepted nor rejected. The new
  action downloads the whole period first, then on a second confirmation
  starts a period that keeps the adopted workspace, the latest snapshot and
  any pending candidate, which stays reviewable. Carried checks name the
  period they came from (`carriedFrom`, inside the hash chain) and are
  labelled as carried in the history and the weekly brief, which no longer
  counts them as source checks. A backup of the new period restores over
  the period it continues, so another browser can follow. The footer now
  counts operations used out of 60, and both bound refusals name the action.
  The schema stays 4: version 4.2.0 validates and continues a rolled-over
  state, proven against `tests/compat/v4.3-rolled-over-review.json`.

- Export status on both pages. The repository's most repeated limitation is
  that browser storage is not a backup, yet neither page showed whether the
  current work had ever been exported. The desk now shows, under **Export
  workspace** and in Workspace & data, "Not exported from this browser
  yet", that nothing changed since the last export, or how many committed
  changes followed it; Source review's footer shows the version last
  exported and the operations since, and a new review period reads as not
  exported. Two new keys (`stable-desk:last-export`,
  `stable-desk:review-export`) record each download; only this status reads
  them, and exports, imports and every format are unchanged.

- A change report. To promote reviewed public context, `docs/UPDATING.md`
  asks a maintainer to review an export's claims and dependency changes and
  then hand-edit `data/baseline.json`, but the record could only be read one
  event at a time in a dialog or as raw JSON. **Changes > Download change
  report** now writes a Markdown record of the active profile: every
  committed change with reviewer, time, rationale and before and after
  values, then each profile, source, evidence and assumption record that
  differs from the repository baseline, with its changed fields. `npm run
  report:changes -- <export.json> [--profile <id>]` prints the same report for
  any file the desk imports (`--help`; exit 1 for an invalid file, 2 for a
  usage error). Reviewer text and values stay inert Markdown.

### Changed

- The change report keeps local assessments out of the public-context
  promotion checklist. Decisions that differ from the baseline, with their
  current status and changed fields, now have their own section. Review that
  section before handing off a workspace; a clean public-context checklist
  does not mean decisions are unchanged.

- The README opens with what Stable Desk is, who it is for and a quick start,
  under section headings. The per-release summary that used to open it lives
  in this file only.

- `npm run test:clock` runs the unit suite with the wall clock moved to
  `SHIFT_NOW` (default 2030-01-01) through the `tests/shift-clock.mjs`
  preload, and CI runs it on every unit job. A test that reads today's date
  instead of `tests/clock.js` now fails in CI, not on a future calendar day.
  At 2026-12-31, 2027-06-15 and 2030-01-01 the whole unit suite passes.

### Removed

- The unused v1 decision helper `decisionFor` in `src/model.js`. The desk
  reads decisions from the v2 workspace state (`src/app.js` uses its own
  local helper), and no other file in the repository imported it.
- The orphaned `docs/V2_PLAN.md` release plan. The v4 port had already
  retargeted the desk's method-panel link to `docs/V4_REVIEW.md` and the
  document described a v2 release state the app has moved past, so no
  document or screen linked to it. The three historical mentions in
  `docs/VERIFICATION.md` are corrected to describe the orphan accurately.

### Fixed

- Change-report CLI reads at most the import byte limit plus one byte, rejects non-file inputs and invalid UTF-8, and closes its file on every exit.

- `npm run report:changes` reads an export that an editor saved with a UTF-8
  byte order mark. The browser import already dropped the mark, so the same
  file opened in the desk but the CLI rejected it as invalid JSON.

- `npm run package` and `npm run audit:content` work on a standard Windows
  Python install. Both called `python3`, which Windows does not provide, so
  the README told Windows users to run the Python scripts by hand. They now
  run through `scripts/python.mjs`, which uses the first working Python 3
  among `PYTHON`, `python3`, `python` and `py -3`, skips an app-alias stub or a
  Python 2 by probing it, passes the script's exit code through and names the
  `PYTHON` override when none is found. CI now builds and packages on Linux
  and Windows.
- Decision reviews work again after the seeded review dates pass. Every
  seeded review date is `2026-10-30`, the decision form pre-filled the stored
  date, and an assumption review must be dated on or after the day it is
  recorded (UTC). So from 31-10-2026 (UTC) ticking the reviewed assumptions
  and saving with the pre-filled date was refused with "Assumption review does
  not match the current revision or date." next to a "Use latest basis and
  preview again" button, a stale-basis remedy that could not help. The form
  now suggests today plus the dataset's 30-day cadence when the saved date has
  passed and says so; a past date with an assumption review is refused in the
  form with "Assumption reviews need a Review by date on or after <today>
  (UTC).", without the rebase button; and replay reports a past review date
  with its own message. Replay and imports accept and refuse exactly the
  events v4.2.0 did, and a decision-only save may still keep an older date.
- The test suite no longer fails once the seeded review deadlines pass. The
  unit tests, the browser tests and the build smoke read the wall clock, so
  from 2026-10-31 (UTC) a review that kept a seeded `2026-10-30` deadline was
  refused and 3 unit tests, 24 browser tests and the build smoke failed. They
  now run on one fixed date inside the baseline window (`tests/clock.js`).
  The app and the dataset are unchanged.
- The dev and preview server no longer crashes with a stack trace when it
  cannot start. A `--host` this machine cannot bind (`192.0.2.1`,
  `999.1.1.1`) exits 2 with the usage, as the README already said an invalid
  value does; a port already in use exits 1 and says to choose another
  `--port`; and `--dist` before a build exits 1 and says to run
  `npm run build` first.
- The README status table and the deployment notes still named v4.1 as the
  hosted release three weeks after v4.2.0 went live. They now record v4.2.0,
  with the version and security headers checked on the live site on
  30-10-2026.
- CI on `main` no longer drops a commit's run when merges land close
  together. All `main` pushes shared one concurrency group, and GitHub
  cancels a pending run when a newer one joins its group, even with
  `cancel-in-progress` off: on 30-10-2026 the run for `f806f35`, which was
  deployed to production, was cancelled before any job started. Each `main`
  commit now gets its own group; pull requests still cancel superseded runs.

### Security

- `package-lock.json` moves the transitive `undici` (required by `cheerio`)
  from 7.30.0 to 7.30.1, the first release outside the vulnerable range of
  the eight advisories `npm audit` reported as high severity. `cheerio`
  imports it when the check function loads, but the app never calls its
  client, so no exploitable path was found. `cheerio` 1.2.0 is already the
  latest release, so Dependabot's version updates would not have moved it.

## [4.2.0] - 2026-10-09

A hardening release. Every persisted format is unchanged: storage keys,
workspace `schemaVersion` 2, review `schemaVersion` 4, the fingerprints, the ID
format and dataset `2026-09-30.generic.2`, so data already saved in browsers
and in exports still loads; fixtures written by v4.1.0 are now part of the
test suite to prove it.

### Added

- One application version source (`src/version.js`, mirroring `package.json`)
  shown in the desk footer and the source-review header and sent in both
  User-Agent strings, a `npm run check:version` consistency check and this
  changelog.
- A tag-driven release workflow (`.github/workflows/release.yml`): a `vX.Y.Z`
  tag on `main` is checked against every version surface, tested, built and
  published as a GitHub Release with the static ZIP and this changelog's
  section as notes (`npm run release:notes`); a manual run is a dry run.
- `--help` and `--version` for the dev and preview server
  (`scripts/server.mjs`).
- **Delete copy** for each desk recovery copy in Workspace & data, with a
  confirming second click.
- Continuous integration on Node 22.13 (the engines floor) and 24 on Linux
  and Windows, a version-consistency step, and Dependabot for npm packages
  and the SHA-pinned actions.
- The static build and its ZIP include `LICENSE`, and `package.json` declares
  `"license": "UNLICENSED"`, so the published files carry their reuse terms.

### Changed

- Desk recovery copies are bounded: after a successful import or reset the
  newest copy is always kept, then older copies while there are at most ten
  within 2 MB of storage. The recovery list labels copies from a plain parse
  instead of replaying every copy each time it opens.
- Fewer full event-history replays: views and dialogs reuse the projection
  computed once per change (saving a decision drops from 9 replays to 5, and
  switching to Decisions from 3 to 0), and Source review decodes the adopted
  desk once per saved review instead of twice per render.
- Keyboard and screen-reader focus: a desk view change moves focus to the new
  view's heading and names the view in the page title; Source review keeps
  focus on the control that was used (or the current panel heading when it
  is gone), opens a candidate at its heading, exposes the selected tab with
  `aria-pressed` and announces the export guidance as a status, not an alert.
- Source review's file pickers are visible labelled inputs instead of hidden
  inputs inside button-styled labels, the restore panel has a heading, and
  `review.html` gains a description and a no-JavaScript fallback.
- The dev and preview server parses its arguments strictly: a missing or
  invalid `--port` or `--host` value or an unknown flag prints the usage to
  stderr and exits 2, instead of crashing with a stack trace or binding every
  interface while refusing every request.
- `npm run check:links` writes its report to the ignored
  `test-results/artifacts/source-links.json` instead of overwriting the
  tracked historical `artifacts/source-links.json`.
- `npm run audit:content` reads its guarded terms from a local file outside
  the repository (`STABLE_DESK_AUDIT_TERMS`), reports findings by term number
  only, and exits 2 when that file is absent while still running its
  structural checks.
- CI runs once per pull-request update instead of twice (branch pushes outside
  a pull request no longer run it), cancels superseded pull-request runs,
  never cancels `main` runs, can be started by hand, and no longer leaves the
  job token in the checkout.

### Fixed

- A malformed JSON body, or any unexpected adapter failure, now answers the
  check endpoint's JSON contract with no-store and nosniff headers instead of
  a platform error page.
- The collector releases unread upstream bodies on redirect, error and
  wrong-media-type responses, and `checkedAt` uses the injected clock.
- The desk and source review open on a plain-HTTP preview reached by LAN or VM
  address. IDs fall back to `crypto.getRandomValues` where the secure-context
  `crypto.randomUUID` is missing; the stored ID format is unchanged.
- Choosing a wrong or malformed JSON file reports a validation message
  ("Dataset meta must be an object.", "Import is not valid JSON.") instead
  of an internal TypeError, and a recovery copy that vanished reports that
  it is no longer available instead of a size error.
- Desk imports, desk file picks and both review file picks share one 4 MiB
  limit (`IMPORT_LIMIT_BYTES`), which only loosens the earlier
  4,000,000-character desk limit.
- A change that would make the saved workspace too large to reopen is refused
  with a clear message before anything is written, instead of saving a
  workspace the desk could no longer load.
- A full storage quota no longer blocks import and reset with a raw
  DOMException: the oldest recovery copies are evicted first (never the live
  workspace, drafts, legacy or review keys), and if the replacement still
  cannot fit, nothing is replaced and a clear message explains what to do.
- Restoring a malformed review backup (null or non-object journal, check,
  candidate or snapshot entries) reports a review validation error instead of
  an internal TypeError. Valid schema-4 states are unaffected.
- The weekly change brief keeps reviewer labels and rationales on one inert
  Markdown line (no headings, links, emphasis, code or HTML), no longer
  doubles a trailing period, and rejects an invalid brief date.
- Documentation no longer says v4.1 is an unpublished candidate: it was merged
  through PR #3 and is live. The README states the license terms instead of
  "no license selected", one menu name is used throughout, the architecture
  map covers every module and script, a stale 320 px overflow limit is
  corrected, and the public deployment guide uses placeholders instead of
  hosting-account identifiers.

### Security

- The hosted source check refuses browser requests initiated by another site
  (`Sec-Fetch-Site` cross-site or same-site, or an `Origin` matching neither
  `Host` nor `X-Forwarded-Host`) with 403 before any upstream fetch or
  cooldown, as the local server already did.
- A strict Content-Security-Policy and hardening headers (`nosniff`,
  `Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy`,
  `X-Frame-Options: DENY`) for every hosted path, defined once in
  `vercel.json` and served identically by the local server, with browser
  tests and the build smoke failing on any policy violation.
- The content-audit script no longer reconstructs, from split string
  literals, the former identifiers the repository was genericized to remove;
  its terms now live only in a local file outside the tree. Earlier Git
  history is unchanged.

## [4.1.0] - 2026-10-05

### Added

- An actionable review queue in Evidence, filterable by sources, assumptions
  and decisions, ordered by blocked coverage, changed review bases and the
  oldest deadlines (UTC).
- A direct browser-local handoff from Source review into the research desk
  (Workspace & data > Preview adopted source review), with guarded draft and
  import recovery so stale previews cannot replace newer work. Merged as PR #3.

## [4.0.0] - 2026-10-01

### Added

- A self-contained source review page (`review.html`): one watched official
  page, dated snapshots, SHA-256 before/after differences, a human-written claim
  and rationale per adoption, a seven-day change brief and recovery copies.
- One stateless serverless check (`api/check.js`) that fetches one allowlisted
  public page and refuses caller-supplied URLs. No account or database.

### Fixed

- Review history preservation, complete backup restore and desk handoff
  (PR #1), and preserved current imports with contained local preview reads
  (PR #2). Both merged on 2026-10-02 under the same version.

### Removed

- The unreleased hosted v3 path, which needed an account service and database
  that were never provisioned.

## [0.2.0] - 2026-09-30

### Added

- The release the docs call "v2": the manual evidence workflow, with research
  profiles, manual source checks, evidence revisions, assumption reviews,
  revision-bound decisions, full-history export and import, drafts and recovery
  copies, plus static deployment on Vercel.

## [0.1.1] - 2026-09-30

- Initial desk and genericized demo checkpoints ([0.1.0] and 0.1.1).

[Unreleased]: https://github.com/EauDoon/stable-desk/commits/main/
[5.10.0]: docs/CASEBOOK.md#hand-off-open-review-duties
[5.9.0]: docs/CASEBOOK.md#archive-and-reactivate-a-case
[5.8.0]: docs/CASEBOOK.md#plan-evidence-renewals
[5.7.0]: docs/CASEBOOK.md#record-and-recover-a-failed-source-check
[5.6.0]: docs/CASEBOOK.md#triage-a-source-correction
[5.5.0]: docs/CASEBOOK.md#verify-a-decision-at-sign-off
[5.4.0]: docs/CASEBOOK.md#reconsider-an-adjudicated-dispute
[5.3.0]: docs/CASEBOOK.md#adjudicate-diverging-evidence
[5.2.0]: docs/CASEBOOK.md#hand-off-one-case
[5.1.0]: docs/CASEBOOK.md#replace-a-source-that-moved
[5.0.0]: docs/CASEBOOK.md
[4.3.0]: https://github.com/EauDoon/stable-desk/compare/v4.2.0...v4.3.0
[4.2.0]: https://github.com/EauDoon/stable-desk/compare/v4.1.0...v4.2.0
[4.1.0]: https://github.com/EauDoon/stable-desk/releases/tag/v4.1.0
[4.0.0]: https://github.com/EauDoon/stable-desk/commit/780d4070c331555ffc2718bb54d2d0508bd02f3f
[0.2.0]: https://github.com/EauDoon/stable-desk/commit/224846c6ce03faadd54d9b6b2c0a397befa928f8
[0.1.1]: https://github.com/EauDoon/stable-desk/commit/434aac996748482fb4d825b4cb667d11c4e8e324
[0.1.0]: https://github.com/EauDoon/stable-desk/commit/ecde585cc17b92a9120232cac7f87a9871851ee1
