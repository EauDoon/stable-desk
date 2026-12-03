<p align="center"><img src=".github/assets/banner.svg" alt="Stable Desk. A public, self-contained stablecoin research desk that runs in the browser with a fictional baseline asset, public sources and human-written decisions. It needs no account, no database and no credentials. Shown as a ball that keeps settling back to the centre ring of a dish." width="100%"></p>

# Stable Desk

## What it is

Stable Desk is a stablecoin research desk that runs in your browser. It keeps public sources, the claims taken from them, the assumptions that depend on those claims and the decisions that depend on those assumptions, and it shows which of them need review when something changes. It is a static web app: no account, no database and no credentials to deploy or use. Research is stored in the browser and leaves it only when you export a file.

It starts with **Generic Stablecoin (STABLE)**, a fictional placeholder with no real issuer, deployed token, reserves, listings or partners. Thirteen organizations and sixteen primary public sources provide market context, including US and Singapore issuer rules; three synthetic investigations demonstrate the workflow. They are not commercial leads for a real asset.

## Who it is for

- Researchers and analysts who track stablecoin distribution, issuer partnerships or liquidity and want every conclusion tied to a dated public source.
- Reviewers who need to see what changed, who changed it and why before they rely on a decision.
- Developers who want a small, dependency-light example of an auditable, browser-local workflow with a strict Content-Security-Policy.

It is not a data feed, a trading tool or a shared database. Nothing is collected automatically and nothing syncs between devices.

## Quick start

Use the hosted copy at [stable-desk.vercel.app](https://stable-desk.vercel.app), or run it locally with Node.js 22.13 or newer:

```sh
git clone https://github.com/EauDoon/stable-desk.git
cd stable-desk
npm ci --ignore-scripts
npm run dev
```

Open **http://localhost:4173** for the research desk, **http://localhost:4173/review.html** for source review, or **http://localhost:4173/atlas.html** for the evidence atlas. If the port is busy, run `npm run dev -- --port 4174`. [Run options](#run-options) lists the other flags.

### Review a fictional issuer

1. From the research desk home, choose **Review a fictional issuer**, then **Open current-evidence example**. Cedar Quay USD is fictional. Read the operating statement and review memo, including their publishers, observation dates and quoted passages.
2. Leave both documents selected and choose **Record selected evidence**. Under **Required evidence on file**, check that both support the review question. The age limit is 30 UTC days.
3. Under **Disposition**, choose **Accept evidence**. Enter your reasoning under **Decision rationale** and your reviewer name under **Recorded by**, then choose **Save issuer decision**. For example, a reviewer named `Training reviewer` might record `Both dated passages describe the two-person check.` The reviewer must differ from the case owner and evidence editor.
4. Choose **Download issuer decision**. In a fresh browser profile open **Review a fictional issuer** again. Under **Inspect a decision packet**, select your downloaded JSON with **Inspect decision packet**. Check the disposition, rationale and both cited passages and dates at sign-off. The file contains the history of this case through this decision. It can be inspected without importing any workspace.
5. Choose **Open stale-evidence example**. Record both documents and inspect the review memo: it was observed 31 days before the case opened. **Accept evidence** is blocked. Choose **Hold for review**, enter the reason and reviewer, save and download the hold. Leaving a required document unrecorded also blocks acceptance.

The examples use the same two fictional sources. Their observations are dated from each example’s first opening using the device’s UTC date. Reopening or restoring it keeps those dates. Returning later can turn the current-evidence example stale. Repeating the same decision against unchanged evidence and conditions preserves the existing entry. Names are self-reported. For the underlying workspace, **Download casebook backup** saves the full journal.

### Explore the market research desk


1. **Opportunities:** open a synthetic investigation and follow its lineage from source to recommendation.
2. **Evidence:** work the review queue. Record a manual source check or revise a claim, and see which assumptions and decisions it affects.
3. **Decisions:** save a local assessment against the current evidence revisions.
4. **Workspace & data:** export the workspace. The export is your backup and the only way to move work to another device.

The current source version is 5.11.0. Release notes for every version are in the [changelog](CHANGELOG.md).

## Using the desk

In **Evidence**, filter the review queue by sources, assumptions or decisions. Blocked evidence and unresolved coverage come first, followed by changed review bases and the oldest deadlines, including work due today (UTC). Each row opens the relevant editor. A source check never clears an assumption or decision review, and an empty queue does not establish commercial readiness.

After adopting evidence in **Source review**, open **Research desk > Workspace & data (the Workspace backup and import button) > Preview adopted source review**. Inspect the snapshot, then choose **Use in this browser**. Pending candidates stay in Source review. Both stores remain separate, later changes require another import, and exports remain the backup and cross-device path. Stale previews and cross-profile draft rebases cannot silently replace newer work.

The public baseline is dated **November 27, 2026** (`2026-11-27.generic.3`). It adds a Regulation lane (the OCC final rule implementing the GENIUS Act, effective January 18, 2027, and MAS's stablecoin consultation) and dated releases on Tempo, Visa settlement, Mastercard and BVNK, and Circle Arc. PayPal's PYUSD page could not be reread on that date, so its source check shows as overdue in the review queue. A workspace saved on the earlier `2026-09-30.generic.2` baseline keeps that baseline, because every saved workspace carries its own copy. The desk labels it **Earlier baseline** and says what changed since; export it, then use **Reset local workspace** to start on the new one. Real product names, source titles, URLs and historical dates remain original. Sources about USDC, PYUSD or Open USD never prove STABLE acceptance. Token supply and aggregate transfers do not establish payment adoption.

## Review a question across sources

Open **Review casebook** from the research desk or Source review, or visit [casebook.html](casebook.html). Register the question, sources, owner and review policy. Record dated observations and compare revisions. Route contradictions to a named reviewer with a deadline. Resolving an escalation requires follow-up evidence on the same source. A second named reviewer can accept the evidence when all of the case’s conditions are met.

Use the queue for overdue work and escalations. An accepted finding reopens when its evidence changes or expires. Inspect its earlier basis, hand over the case with a reason, or export a cited text brief. When a document moves, **Replace a required source** previews affected observations, decisions and open escalations. The successor needs fresh evidence and past decisions keep their exact original citations. Use **Download case package** to transfer just the current case and its evidence. The recipient can preview the incoming history, append a matching extension or inspect a fork. A reviewer can register conflicting evidence, preserve both originals, and have another reviewer adjudicate the disagreement against exact citations from each branch. When new evidence calls a ruling into question, open **Reconsider this ruling**, cite the new passage and record why it matters. The original ruling stays available alongside subsequent hearings.

When a publisher corrects a document shared by several cases, use **Source correction notices** to find active references and earlier citations. Select the cases that need follow-up. Each owner receives a local work-queue item tied to their case’s source. [Source notice workflow](docs/CASEBOOK.md#triage-a-source-correction).

If a required document becomes inaccessible, record the failed check, assign its retry and keep the previously cited passage. A linked reread restores access and records what the document now says. [Source access workflow](docs/CASEBOOK.md#record-and-recover-a-failed-source-check).

Use **Evidence renewals** to see which dated passages need a fresh read before the case deadline. Select a source to compare its previous observation with a new one and return it for sign-off. [Plan evidence renewals](docs/CASEBOOK.md#plan-evidence-renewals).

When a research question is concluded or withdrawn, archive the case to remove its routine work while retaining its signed evidence. Reactivate the same case if the question returns. [Case lifecycle](docs/CASEBOOK.md#archive-and-reactivate-a-case).

At a shift change, use **Duty handoff** to transfer selected open escalations and access retries from one assignee across cases. The existing deadlines, evidence requirements and case owners stay in place. [Hand off open review duties](docs/CASEBOOK.md#hand-off-open-review-duties). The incoming assignee can acknowledge a duty or flag that it needs cover. [Respond to a shift handoff](docs/CASEBOOK.md#respond-to-a-shift-handoff).

To review exactly what was known at sign-off, download a decision packet from its decision history. The recipient can inspect the cited passages, check a separately recorded digest, and compare the packet with local history without saving anything. Verify a decision packet offline with `npm run decision:verify -- decision.json`. [Decision-time evidence](docs/CASEBOOK.md#verify-a-decision-at-sign-off).

Verify an importable case package offline with `npm run case:verify -- selected-case.json`. Download the full JSON journal to recover every case in a new browser profile. [Workflow, scope ledger, trust boundaries and migration](docs/CASEBOOK.md).

## Trace source dependencies
In **Changes**, download the current profile’s source dependency report. To model an outage without touching your workspace, pass the same baseline or exported workspace to the offline tool:
```sh
node scripts/dependency-review.mjs data/baseline.json --on 2026-11-30 --without-publisher Circle --without-source S-G03 --days 60
```
The JSON inventories active single-citation claims, publisher-only coverage, uncited sources and sources per investigation. Repeat either exclusion to simulate combined outages. It traces affected claims to assumptions and decisions, separates contextual citations from active support, lists the existing review queue and previews the upcoming source-check calendar. Use `--profile ID` for another profile. Dates change the deadline calculation, not the snapshot. The model counts links, not independent corroboration; it does not re-score a claim, accept a decision, fetch sources or modify records.

## Run options

The local server needs Node.js 22.13 or newer: no runtime packages beyond the bounded HTML extractor, no credentials and no paid services:

```sh
cd stable-desk
npm ci --ignore-scripts
npm run dev
```

The default binds to `127.0.0.1` and accepts only local hosts on the listening port. `--host 0.0.0.0` explicitly opens a public cloud preview and accepts its public host; use the built `preview` surface when exposing it. Both modes refuse hidden paths, links outside the serving root and cross-origin source checks. Choose another port with `--port 4174`. `node scripts/server.mjs --help` lists the options and `--version` prints the app version; a missing or invalid value or an unknown flag exits 2 with the usage instead of starting. Serve over HTTP; `file://` cannot load the JSON dataset. System fonts keep the build self-contained.

## Evidence atlas

Open **Evidence atlas** from the research desk footer, or visit [the atlas page](atlas.html) in the static build. Select Desk architecture to trace modules, or pick one of the three synthetic investigations to follow its dated public sources, recorded claims and proposed decision. Search by record ID, publisher or claim text. Select a connection to read its scope or open its source. The link to selection restores the same record on another device. Download map JSON exports the displayed public map as `data.evidenceAtlas`. Compare any two investigations to identify shared sources, publishers unique to each case and claim counts. The case brief pairs the next research action with the baseline assumptions and disproof criteria. Its Markdown download includes the dated baseline identifier, exact claim text, source roles and original source links. The atlas reads the versioned baseline and never opens a saved workspace.

Rotate the map with a horizontal drag or the two rotation buttons. Keyboard users can follow every connection in the record index. Without JavaScript the six-component reference, dataset and research brief remain available.

## What the working release includes

- **Opportunities:** synthetic investigation cards, source-to-recommendation lineage, real organization context, search/filters, details and comparisons of two or three organizations.
- **Evidence:** manually recorded unchanged/revised/unreachable source checks, separate freshness dates, claim search, new source/evidence forms, active/unknown/withdrawn status, field-level before/after previews and exact affected assumptions/decisions.
- **Decisions:** reasoned local assessments, individual assumption reviews, current revision references, stale-decision flags and inspectable earlier revisions. Unknown or withdrawn dependencies block endorsement. A passed review date is replaced by a suggested one (today plus 30 days), because an assumption review must be dated on or after the day it is recorded (UTC).
- **Changes:** genuine repository baselines and committed local events with reviewer, time, rationale and old/new values, and **Download change report**: a Markdown record of the active profile's committed changes and of the records that now differ from the repository baseline. No fabricated monitoring history.
- **Source review (new in v4):** one watched official public page, dated snapshots, SHA-256 before/after diffs, a review inbox that requires a human-written claim and rationale, one adopted v2 revision per acceptance, affected-assumption flags, a seven-day change brief, a history of every reviewed candidate (text diff, reviewer, rationale and adopted claim, readable after the brief's window), a new review period that continues past the 60-operation bound with the latest snapshot and any pending candidate, validated v4 backup restoration and retained recovery copies. Stored in the browser; export is the backup.
- **Profiles and recovery:** independent profile states, explicit confirmation for real research mode, autosaved local drafts, conflict/rebase handling, full-history exports, validated v1/v2 imports and recovery copies before replacement/reset.

A configured real research subject remains unverified. Intended markets, currency or networks establish no issuance, acceptance or commercial relationship. All seeded opportunity fit stays synthetic. New profiles start from shared public baseline context without inheriting another profile's notes, checks or local reviews.

## Status and limits

The hosted-release entry below is a historical observation from November 27. The current source includes the casebook.

| Status on 27-11-2026 | Evidence |
| --- | --- |
| Hosted release | v4.3.0 (refreshed 27-11-2026 public baseline with a Regulation lane, earlier-baseline notice, evidence atlas, new review periods, reviewed candidates, export status and the change report) is tagged on `main` and published as the [v4.3.0 release](https://github.com/EauDoon/stable-desk/releases/tag/v4.3.0). A merge to `main` deploys production at [stable-desk.vercel.app](https://stable-desk.vercel.app). The last recorded hosted check is in the [deployment notes](docs/DEPLOYMENT.md). Hosted interaction acceptance, every flow run on the live URL, remains unverified |
| Versions and releases | `package.json` holds the app version and `npm run check:version` keeps every copy in agreement. Changes are recorded in the [changelog](CHANGELOG.md). Pushing a `vX.Y.Z` tag on `main` publishes a GitHub Release with the static ZIP; the dataset and storage formats version separately |
| Deterministic validation | Model/store/HTTP adapter and Chromium desktop/mobile checks, under the production security headers; see [verification](docs/VERIFICATION.md) |
| Storage | Manual exports are backups. Recovery copies are bounded (the newest is always kept, then up to ten within 2 MB) and may be evicted. No cross-device synchronization. v2/v4 storage formats are retained |
| Reuse terms | All rights reserved: the source is public for reading only and no reuse permission is granted. See [LICENSE](LICENSE) |

Read the [changelog](CHANGELOG.md), the [v4 review contract and its limits](docs/V4_REVIEW.md), [manual workflow guide](docs/UPDATING.md), [architecture and evidence coverage](docs/ARCHITECTURE.md), [synthetic priority brief](docs/PRIORITIES.md) and [verification record](docs/VERIFICATION.md). Versioned public context lives in [data/baseline.json](data/baseline.json); browser work is separate and is never written to GitHub.

## Build and verify

The checks CI runs:

```sh
npm ci --ignore-scripts
npm run validate
npm test
npm run test:clock
npm run check:version
npx --no-install playwright install chromium
npm run test:browser
npm run build
npm run package
npm run test:smoke
npm run audit:content
npm run preview -- --host 0.0.0.0 --port 4174
```

`dist/` is the complete static app: `index.html` for the research desk and `review.html` for source review, `atlas.html` for the evidence atlas and `casebook.html` for multi-source cases. The only server-side piece is `api/check.js`, a function that fetches one fixed public URL with a short per-process cooldown. It stores no research records and needs no environment variables. `npm run test:clock` reruns the unit suite with the wall clock moved to `SHIFT_NOW` (default 2030-01-01), so a test that reads today's date instead of `tests/clock.js` fails at once. Browser tests use Playwright's installed Chromium, or set `CHROMIUM_PATH`; packaging/audit use Python 3. New reports, screenshots and ZIPs go to ignored `test-results/`; checked-in `artifacts/` are historical. On Windows use `npm.cmd`. Packaging and the audit run through `scripts/python.mjs`, which uses the first working Python 3 among `PYTHON`, `python3`, `python` and (on Windows) `py -3`, skipping an app-alias stub or a Python 2; set `PYTHON` to an interpreter's path to choose one. Current files, build and unpacked ZIP are scanned; Git history is deliberately excluded. The audit's guarded terms are never stored in the repository: it reads them from a local file outside the tree, named by `STABLE_DESK_AUDIT_TERMS` or by default `stable-desk-audit-terms.txt` beside the repository folder, reports findings by term number only, and exits 2 with its structural checks still run when that file is absent.

`npm run report:changes -- <export.json> [--profile <id>]` prints the same change report for any file the desk imports (a v1 or v2 workspace export, a generic baseline or Source review's adopted workspace) without writing anything; `--help` lists the options, and it exits 1 for an unreadable or invalid file and 2 for a usage error.

`npm run check:links` tests unauthenticated public GET requests, separately from research. Exit 1 means 404/410; exit 2 means unresolved/restricted responses. The original public pages were reviewed through the research tool on the baseline date. New runs write `test-results/artifacts/source-links.json`; the checked-in [artifacts/source-links.json](artifacts/source-links.json) is the historical record and is not rewritten.

Local storage is not a shared database or automatic backup. Export after useful work and before switching devices or clearing browser data. Under **Export workspace**, and in Workspace & data, the desk shows whether its committed work has been exported from this browser and how many committed changes followed; the Source review footer does the same for review operations. Exports include committed profiles and events, not drafts or recovery copies. Generic v1 notes and original activity migrate without inferring a v2 endorsement; the old storage key is retained. Earlier issuer-specific browser content remains isolated and unsupported. Earlier Git commits still retain prior project content; no history rewriting or deletion occurred.

Delivery is through [EauDoon/stable-desk](https://github.com/EauDoon/stable-desk). The hosted v3 pilot design, which required a Supabase project that was never provisioned, is preserved unmerged on the `v3-pilot` branch; v4 supersedes it for public use. No hosted database, access change, weighted ranking, paid API, automatic collection, live AI chat, payments, subscriptions or outreach is included.

The next research step is two manual review cycles on one selected use case before choosing a prioritization rubric or collector. Hosted deployment status and the resume guide are in [the deployment notes](docs/DEPLOYMENT.md).
