# Review a question across sources

Open **Review casebook** from the research desk or Source review. This workspace records a human review of a specific question. Every change is local to the browser. Use synthetic data for practice.

## Review a stablecoin issuer

**Issuer reviews** at the top of the casebook turns the six usual questions about a stablecoin into cases. Choose **Start an issuer review**, name the token, and pick the questions you can start now. Each one becomes a normal case with its own sources, evidence age limit, history and sign-off, so everything below applies to it.

The board shows one row for each issuer and one cell for each question:

| Cell | Meaning |
| --- | --- |
| Start | No case is open for this question. Choose the cell to add it. |
| Evidence needed | A source has no current supporting passage. |
| Contradicted | The latest passage from a source contradicts the answer. |
| Ready to sign | The evidence meets the requirement. A second person can sign. |
| Signed off | The answer was accepted and its evidence is in date. The cell shows the last valid day. |
| Review due | The answer was accepted, and its review date has arrived. |
| Reopened | The answer was accepted earlier. The evidence has since aged or changed. |
| On hold | The latest decision is a hold. |
| Archived | The case is retired. |

The evidence guide in each case lists what to look for, when to stop, and the text of rules that set a public standard, with the date those texts were read. It is a reading aid. Check which rules apply to the issuer.

**Download summary** writes one Markdown file with every question, source, passage, date, sign-off and decision digest. `npm run review:status -- casebook.json` reports the same states from an exported backup. Use `--on YYYY-MM-DD` to ask about another day.

A case belongs to a review through its ID, `kit.<review>.<question>`. The journal format is unchanged, and version 5.11.0 opens these cases as ordinary cases.

## First case

1. Open a case. Write a question that can be answered from the documents, choose its owner and review deadline, and set the evidence age limit. Select sources from the public catalogue or enter their HTTPS references. Specify how many distinct publisher labels and hosts must provide support. A question about one issuing authority can use one.
2. Record an observation for each source. Identify the passage, its observation date, the excerpt or note, the recorder and its relation to the question. Subsequent captures keep the earlier text. **Compare captures** shows which fields changed.
3. Use the coverage matrix to find missing passages, stale observations, uncertainties and contradictions. A high or critical escalation puts the source on the assigned owner’s queue. Record a later follow-up on the same source before a different named reviewer closes the issue with a rationale.
4. Record a hold while facts remain unresolved. To accept the evidence, every scoped source must have fresh supporting evidence, the stated corroboration minimum must be met, and every escalation must be resolved. The reviewer must differ from the case owner and the authors of the latest captures. Each decision records exact evidence revision numbers.
5. Check the case in the work queue. Changes to the evidence or escalation status reopen a prior finding. A decision that relied on expired evidence also reopens. Hand the case to a new owner or set the next review date with a reason. Inspect **View at event** to see what a reviewer knew on an earlier date.
6. Download the text handover for a colleague or the JSON backup for recovery. The brief identifies sources, evidence versions, responsibilities, unresolved conditions and decision history. Copy or share these files yourself when appropriate.

## Replace a source that moved

From the current case record, expand **Replace a required source** and select the outgoing reference. The impact preview shows the observations and prior decisions that cite it, plus the open escalations that will follow the new reference. Enter the successor’s title, publisher and HTTPS URL. Name the reviewer and explain why the document replaces the old one.

After saving, the successor starts with missing coverage. A previous decision reopens. Record an observation on the successor and review the decision again. Open escalations keep their original source, owner, severity and due date. Resolving one requires a later capture on its current successor, observed on or after the most recent transfer date. Closed escalations keep their original resolution evidence. This rule also applies if the document moves twice.

Use **Source replacement history** to inspect retired observations. Expand a past decision to see exactly which passage the reviewer used. **View at event** reconstructs the active source list before or after the move. A downloaded handover includes the history of replacements and an appendix with each passage cited by a decision or escalation closure.

The successor must have a different URL from the outgoing reference and satisfy the original publisher and host policy. For an updated passage at the same URL, record a capture. Returning to an older URL after an intervening move creates a fresh source identity and requires new evidence.

## Hand off one case

Open the current case and select **Download case package**. The compact JSON file contains that case’s original commands and UTC review times, including its signed decisions, citations, source replacements and escalation history. Its event numbers and digest chain start from the first event in this case. **Download handover** uses the same case-local numbering for the human-readable report.

On the recipient browser, use **Receive a case → Preview case package**. Inspect the case ID, event counts and digest. A new case can be added. If the recipient’s case is an exact prefix, confirm to append the missing events. A duplicate or older delivery leaves the local case intact. If the histories diverge, the preview shows the first contested event, including field differences and both records. Inspect both complete histories and register a dispute when the conflicting evidence needs a recorded decision. An unrelated registration with the same case ID must be inspected in a separate browser profile. An intervening edit in another tab invalidates the confirmation. Load the latest saved casebook and preview the package again.

The package contains no sibling case records, global event numbers or global journal hash. Text that a reviewer deliberately placed in the selected case travels with it. Check excerpts and notes before handing over the file. Confirmed imports retain existing local events and do not contact any source, issuer or recipient. The recipient’s local receipt clock must be at least as late as the latest incoming event. A package can still be verified and inspected before that time.

To verify the chain, schema and case transitions offline, run:

```sh
npm run case:verify -- selected-case.json
node scripts/verify-case.mjs selected-case.json --against recipient-backup.json
```

The JSON result identifies the case, digest, active source IDs, decisions, source moves and open escalations. With a recipient backup it also reports the proposed reconciliation. A well-formed divergent package is valid input and reports a fork. An invalid or oversized file exits 1; a usage error exits 2. These commands only read the files. The digest does not identify or authenticate a sender.

A fresh recipient can adopt a case-local chain exactly. A recipient with an existing journal appends incoming events at its local receipt time and keeps each original review time. Historical views assess the evidence on the original event’s date. The current view uses today. Re-exporting an unchanged case produces the same portable chain from either browser.

## Adjudicate diverging evidence

When **Receive a case** reports that two histories diverge, expand **Compare complete histories**. The first difference may precede the important evidence. Inspect later events in both branches, including passages that contradict a previous decision. Select **Register evidence dispute**, identify the reviewer and explain the question. Only histories that share the case’s original registration can be registered together.

Registration preserves the original local case package at its recorded tip and the exact supplied UTF-8 peer file. Existing observations and signed decisions keep their original basis. An open dispute appears in the case and reopens its current finding. A reviewer can put the case on hold while investigating. A dispute must be adjudicated before another acceptance.

Open the registered dispute to inspect or download either branch. A different named reviewer cites one case-local event after the divergence on **each** branch, gives a rationale and records a disposition:

- **Retain local evidence** records why the local branch remains appropriate after considering the cited peer evidence.
- **Reassess after follow-up** also cites a new, dated capture made after registration on the contested source or its current successor. At least one branch citation must identify a source. Where both do, their original source must match. A capture on a different source cannot settle the dispute.

A closed dispute records each citation's branch digest, event number and event digest. The case still requires a new decision before it returns to current. Historical replay restores the status as of each event. The text handover cites the resolution passages. A case package or full backup retains the original archives through receipt, restart and onward transfer.

**Raw evidence and acceptance plan.** The original 5.2.0 model at `345cb0db1544ac5b650f2ce4a75ad818e25ada58` produced these synthetic [local](../tests/compat/5.2-fork-local.json) and [peer](../tests/compat/5.2-fork-peer.json) files. Both begin with the same three events and a signed decision. The local branch has five events in total. The peer has six, including a contradiction at event 5 after the first changed excerpt at event 4.

| Observation | Untouched 5.2.0 | 5.3.0 acceptance |
| --- | --- | --- |
| What the comparison exposes | First difference only; the later contradictory passage is absent from the preview | Both complete branches can be inspected and downloaded. |
| Active case after inspecting a disagreement | Zero saved disputes; local decision still current | Explicit registration creates one dispute and blocks acceptance. Preview alone leaves the case intact. |
| Evidence identity | Separate package files are needed to recover the peer branch | Restored local and peer file SHA-256 values remain `8fb8efa30b29b2b86b6c24e07e74a95e426e28e1db0fde3b9e78a9fefcebf97f` and `0a2b8eae982dca9db0df9b3c6ef3c115d38302457f9ced2c979fa6aa61427398`, respectively. |
| Disconfirming inputs | An ordinary fork import is refused | Matching or unrelated roots cannot open a dispute. Shared-prefix-only references, a stale registration, an unrelated follow-up, duplicate JSON members, or unusable archives cannot change the case. |

The [model checks](../tests/case-dispute.test.mjs) compare the original file bytes, resolve and reopen decisions, trace a two-step successor, and forward a disputed case into a recipient with other records. The [browser checks](../tests/case-dispute.spec.js) exercise the normal intake, branch inspection, citations, reload and stale confirmation. Run `node --test tests/case-dispute.test.mjs` and `npx --no-install playwright test tests/case-dispute.spec.js`.

## Scope and acceptance ledger

The previous workflow supported individual desk updates, dependency reports, and a snapshot-diff inbox for one watched public page. It did not bind an independently reviewed, multi-source question to a reconstructible disposition. The following ledger names the test for each change. All examples in the casebook regression suites use local records.

| Capability | Acceptance evidence |
| --- | --- |
| Register a review question, scope and acceptance policy | Model test records a case, registers a sole authority and rejects an impossible threshold. |
| Capture dated observations for multiple sources | Model test retains the recorder and locator, rejects out-of-scope, backwards, future and duplicate captures. |
| Compare successive observations | Model test identifies changes to the excerpt and stance for one source among interleaved captures. |
| Evaluate required coverage and aging | Model test checks missing, contradicted, unclear and day-boundary conditions. |
| Route an escalation to an accountable owner | Model test preserves severity and deadline and blocks acceptance. |
| Resolve an escalation against new evidence | Model tests reject the original escalator, another source’s observation and backdated observations. Closure pins the evidence event. |
| Make and revisit a human decision | Model test rejects same-reviewer acceptance, records the basis, accepts a hold, and reopens a changed or expired finding. |
| Reconstruct a past case | Model and browser tests inspect an earlier event before reopening the current record. |
| Triage work across cases | Model test checks critical work, owners, deadlines and current-case exclusion. |
| Hand over a cited decision record | Text export test checks source references, observation dates, escalation closure, reviewer and decision basis. |
| Recover a casebook and reconcile concurrent writes | Backup model tests validate the event chain. Browser tests exercise download, restoration and stale writers. |
| Reassign and renew a case | Model test transfers the owner and due date, verifies the old assignment at its original revision, and reopens the case. |

The second release adds replacement, multi-hop escalation transfer, historical citation export and prior-release compatibility tests. Its [browser replacement tests](../tests/casebook-replacement.spec.js) cover retained evidence, history and concurrent workspace edits. The named model tests are in [casebook.test.mjs](../tests/casebook.test.mjs) and browser acceptance is in [casebook.spec.js](../tests/casebook.spec.js). Run `node --test tests/casebook.test.mjs` and `npx --no-install playwright test tests/casebook.spec.js` from the repository root.

The third release adds a [portable-package model suite](../tests/case-package.test.mjs) and [desktop/mobile recipient workflows](../tests/case-package.spec.js). They exercise selected-case privacy, re-export identity, late receipt, old decisions, source lineage, duplicates, forks, stale previews, discarded invalid files and size-limited reconciliation.

## Storage and migration

The casebook starts empty in a dedicated IndexedDB database on this browser origin. Existing desk profiles, v1/v2 workspace exports and v4 reviewed candidates retain their existing readers. There is no automatic conversion. To use earlier research in a new case, select or register its source references and record the relevant dated passages. Source catalogue selections copy the source metadata as it existed when the case was registered.

Each successful transaction checks the previous journal revision and commits the complete change. If another tab changes the journal first, reload the latest saved casebook and reconsider the draft. A validated backup can restore an empty browser profile or extend its matching history. The preview states how many events the backup would add. If the backup ends early or branches off, the preview identifies the first missing or different event and withholds confirmation. A compatible restore rechecks the saved journal when you confirm. Use a separate browser profile to inspect a different history. Download backups before clearing storage. The current journal supports 100 cases, 1,500 events, and two MiB of compact UTF-8 JSON, whichever limit is reached first. A new browser profile can start another journal while the original remains available through its export.

Dates use the device clock in UTC. The case question and evidence policy are pinned at intake. A source can be replaced one for one while retaining its lineage. Register a new case to change the question, required source count or corroboration policy. A capture is a reviewer's account of a source. The casebook does not retrieve the source, verify its authorship or authenticate a reviewer. Names are self-reported. Different publisher labels and hostnames satisfy a local counting rule and can share ownership or editorial control. Digests and replay detect accidental mutation within a backup. Someone able to rewrite the whole journal can recompute them. The accepted disposition concerns the case’s evidence only.

A journal from 5.0.0 opens in 5.1.0 with the original event hashes. Once a replacement has been recorded, use 5.1.0 or later to read that journal. Export before downgrading if an earlier installation must keep a pre-replacement copy. A valid backup ahead of the device clock stays readable, but new events must follow the newest recorded timestamp. Correct the device time if it is wrong. If a historical event was recorded in the future, keep its journal and export intact. Use a fresh browser profile for urgent new work until its timestamp passes.

Version 5.2.0 reads prior full backups. A full journal upgrades from `stable-desk-casebook/1` to `stable-desk-casebook/2` when case events are imported into a nonempty destination. Its existing prefix and hashes stay intact. Older applications cannot read a receipt-bearing full backup. Keep a pre-import backup if you need the earlier reader. The portable envelope is `stable-desk-case/1`. Its nested journal contains the selected case’s events with original timestamps and no receipt fields. Use the new package intake for that envelope and the existing full-backup intake for a complete journal. Full workspaces remain limited to two MiB; a case package allows another 1,024 bytes for the envelope. An extension that would exceed a recipient’s capacity is refused as a whole.


Version 5.3.0 reads existing journals and packages. Once a dispute is registered, use 5.3.0 or later for the resulting archive. The peer file is stored in full inside the case and travels with future exports. Its contents count against the existing two-MiB journal limit. Verification allows four nested peer archives and 25,000 event visits, including reconstructed local prefixes and archived branches. An over-limit save fails atomically. Duplicate JSON member names are rejected to prevent hidden values from entering the retained file. The archive preserves provenance and reviewer attribution as entered locally; the file digests do not authenticate people or publishers.

## Reconsider an adjudicated dispute

A new annex may change the meaning of a passage after two reviewers have already settled a disagreement. Record its date, locator and excerpt on the active source or its replacement. Under **Evidence disputes**, inspect the ruling and choose **Reconsider this ruling**. Select the new observation and explain how it changes the earlier reading. The open hearing blocks a new acceptance and preserves the prior ruling, its citations, both original branches and the earlier decision history.

The observation must be the latest capture on an active source identified by the earlier ruling. Its event must follow the ruling, its observation day must be on or after the ruling day, and its age must be within the case evidence window. When both branch citations concern the case as a whole, any active case source may substantiate reconsideration. The reviewer records why that source bears on the ruling. Fresh evidence can support, contradict or leave the question unclear.

A reviewer other than the dispute registrar, challenger and author of the challenged ruling must cite both branches and explain the new ruling. Reassessment also requires a later capture on the source under reconsideration, recorded after the hearing reopened. Retaining the local reading preserves the human explanation. A resolved hearing still requires a fresh case decision. Later hearings target the digest of the then-current ruling. Reviewer names and device dates remain locally asserted.

### Acceptance and reproduction

The unchanged 5.3 client produced [this nine-event ruled case](../tests/compat/5.3-ruled-case.json), SHA-256 `6f50948fcb9aaf0f8066d8f3479b4a7e831a33daa2c78c4f316ec92b4b056757`. It contains the original disputed peer package, a retained-local ruling at #7, fresh acceptance at #8 and a later contradictory annex at #9. The annex already reopens the *case decision* in 5.3. The *dispute ruling* remains adjudicated, and another delivery of the same peer branch cannot start a hearing.

The acceptance test is whether a reviewer can challenge #7 using #9, recover the exact old ruling and original files, see both historical states, and hand the outcome to another browser without changing the cited digests. A superseded ruling, retired source, unrelated observation or old evidence from a previous hearing must fail before the journal changes.

Run `node --test tests/case-reconsideration.test.mjs` for the dated fixture, two successive hearings, replacement lineage and interleaved case transfer. Run `npm run test:browser -- tests/case-dispute.spec.js` for the interactive path. Existing packages and backups open directly. A journal with a reconsideration requires a 5.4-or-later reader. Scoped packages and the existing 2 MiB workspace limit continue to apply.

## Verify a decision at sign-off

Use a decision packet when a reviewer needs to establish what a specific decision relied on, including a decision that has since reopened. From **Decision history**, download the packet for the chosen acceptance or hold. You can do this from the current case or a historical view. The decision's evidence disclosure gives its case-local SHA-256 for independent comparison.

The packet contains this case's entire history up to and including the selected decision. Earlier notes and any dispute archives already recorded in that prefix travel with it. Review those contents before sharing. Later observations, unrelated cases and this browser's receipt dates are excluded. Workspace event numbers can differ between browsers; the packet uses case-local positions, original review times and digests.

Use **Inspect decision packet** to read the signed-off disposition, reviewer, rationale and blockers, plus each cited source, passage, locator, observation date and capture digest. A missing observation in a held decision stays missing. An inspector compares the packet with the local journal when available. Matching, later, shorter, divergent and absent local histories are distinguished by their actual case-local digests. Only a local history containing that decision can supply its current case status. A case may now be reopened even though the packet records acceptance on its original date. The comparison also identifies the latest local decision so a later acceptance cannot be mistaken for the selected sign-off.

For an independent comparison, obtain the decision SHA-256 from a trusted original record or separate channel, enter it under **Expected decision SHA-256**, and choose **Check decision digest**. Successful replay establishes internal consistency. A matching external digest establishes agreement with that reference. A person who changes an entire history can compute a new internally consistent chain; reviewer names are self-reported. A digest copied from the packet itself supplies no independent reference.

The CLI reads a packet and can compare it against an exported workspace:

```shell
npm run decision:verify -- decision.json
npm run decision:verify -- decision.json --expect EXPECTED_SHA256 --against workspace.json
```

The CLI exits 0 after printing verified JSON, 1 if the input cannot be verified or the pin differs, and 2 for incorrect command usage. Failures go to stderr. Both commands leave their inputs unchanged. Importable case packages, workspace backups and decision packets have different format identifiers. Existing casebooks and backups require no migration. The inspector is available in 5.5 and later.

### Verify several decision packets offline

Put up to 20 packets in a review folder and save a manifest alongside them. Use each decision SHA-256 from a separate trusted record, not the packet it is meant to check. Packet paths are relative to the manifest folder; use forward slashes for subfolders.

```json
{
  "format": "stable-desk-decision-batch/1",
  "decisions": [
    {
      "id": "case-8",
      "packet": "packets/decision.json",
      "expected": "e1b77022bde595d8bb9c503f24b6bd2d1543e9c0cf20b7bc8b188a0fba9a3f74"
    }
  ]
}
```

Run `npm run decision:verify -- --batch manifest.json`. Add `--against workspace.json` to report the history relation for each readable, valid decision. The relation describes local history only. The batch pass condition still requires every supplied decision pin to match. Save stdout as JSON if you need a receipt. It lists rows in manifest order: `matched`, `mismatch`, `invalid` or `unreadable`. It contains IDs and digests, not file paths or case passages. A mixed batch prints the full receipt and exits 1; it exits 0 only if every row matches. A malformed manifest exits 1 without a receipt. This checks the supplied decisions at sign-off, not whether they are still current or whether the expected digests came from a trusted person. Use the single-packet command to compare against a saved workspace.

### Reproduce the cutoff

Use the [nine-event fixture](../tests/compat/5.3-ruled-case.json) in a disposable browser. Its original 7,534-byte case package includes a reviewed edition at decision #8 and a later contradictory observation at #9. On 5.4 the historical decision was visible, but both export controls disappeared there; exporting from the current view included #9. The acceptance threshold was to export the actual #8 basis, verify it independently and recover the same file after interleaved transfer without exposing #9 or changing the receiving case.

The compact #8 packet is 7,206 UTF-8 bytes. The decision digest is `e1b77022bde595d8bb9c503f24b6bd2d1543e9c0cf20b7bc8b188a0fba9a3f74`. Its source S points to capture #4, “Local copy” in App. A. A different rationale can produce the same case title and decision number while failing that external pin and comparing as a fork. Run `node --test tests/decision-packet.test.mjs` for these controls and `npm run test:browser -- tests/decision-packet.spec.js` for both viewports.

## Triage a source correction

When a publisher issues an erratum or you discover a changed passage, open **Source correction notices** in the casebook. Enter the document URL used by your cases and a stable notice reference, such as a publisher's erratum number. **Preview notice impact** lists the cases that registered that document. The lookup reads only this browser’s journal. The notice panel always describes the current portfolio, including while an individual case displays a historical cutoff. Return to the current case record to file follow-ups.

An **active** reference identifies a required source in the case today. A **retired** reference gives its current successor and any earlier decision that cited the retired edition. The latest observation may differ from the passage originally cited. Inspect the decision date, reviewer, citation and source locator before selecting cases. If a decision had no observation for that source, it contributes no signed passage. Workspace event numbers refer to the currently open journal.

Only active cases with an unfiled notice can be selected. Enter the follow-up reason, reviewer, due date and severity, then choose **File selected follow-ups**. One local transaction creates an ordinary source escalation for each chosen case, assigned to that case's owner. New work reopens a current finding. The earlier sign-off and its decision packet keep their original evidence. The reviewer can inspect the work queue, record a fresh capture and have another reviewer resolve the escalation in the case. Filing and resolution do not replace the existing decision.

Use the same URL and case-sensitive notice reference when resuming work. The preview distinguishes open and resolved tickets; another delivery does not duplicate or reopen either. A different correction should get its own reference. The app follows ordinary URL parsing, including host case and default port normalization, and drops the fragment. The path and query remain part of the document identity. An alias URL or different edition at another address requires a separate lookup. A prior URL that returns to scope remains the same document for notice tracking.

A concurrent edit requires refreshing the preview before filing. Invalid selections, identifier conflicts and journal limits leave the whole selection unsaved. The original URL comes from the source recorded on each case; the notice reference and follow-up instruction remain in the ticket. Filing records a human review request. It does not verify the correction's content or contact the publisher. Full backups restore the portfolio view. A single-case package carries only that case and its ticket. Existing 5.5 readers can load and act on these ordinary escalations.

### Reproduce the impact review

The [5.5 fixture](../tests/compat/5.5-source-notice.json) has five independent cases and 19 events. SHA-256 is `2dca8f213e5647447d36bea558df59cd514e7262554871d881888698e1cd9eb7`. Preview `https://fixture.example/operating-rules?edition=2` under reference `CORR-17`. The test oracle uses original journal positions:

| Case | Expected evidence |
|---|---|
| A | Active SRC-A; latest observation #19, while decision #11 cites #6 |
| B | Active SRC-B; decision #12 cites observation #7 |
| C | Retired SRC-C; decision #13 cites #8, and newer decision #18 uses C-NEXT |
| D, E | Different path and different edition query respectively; neither appears |

On 5.5 a browser could file an escalation only inside an individual case. Filing inside B added one B event; A received none and no portfolio notice lookup existed. The acceptance threshold was to find the two active dependencies and one retired citation from the source URL, let the reviewer select B and later A, preserve independent sign-offs, and recover the resulting tickets in a clean profile. Reusing the closed B ticket, accidentally selecting C, changing the saved journal in another tab, or exceeding capacity must never create a partial or duplicate filing.

Run `node --test tests/source-notice.test.mjs` for the raw event comparison, replacement lineage and transaction boundaries. Run `npm run test:browser -- tests/source-notice.spec.js` for the desktop and mobile workflow.


## Record and recover a failed source check

Open the current case and expand **Record a failed access check**. Choose the exact required source and describe what happened on this check. Assign a retry owner and UTC due date. The case keeps the last dated passage, its relation to the question and every signed citation. The current coverage row shows the failed check separately. Its own queue item identifies the retry owner. An open attempt prevents acceptance even when the most recent passage supported the question.

Use **Source access history** to inspect the URL, check time, recorder, reason and retry. A second failed check of that edition supersedes the first. The queue keeps only the latest assignment for each affected source. To finish it, choose **Record recovery for** that source and enter a dated passage, locator, stance and reviewer. A recovery must target the currently pending attempt and use fresh evidence observed on or after its check day. An ordinary capture, an earlier attempt or a capture of another source leaves that retry pending. A linked contradictory reread restores access and keeps acceptance blocked. A supporting reread makes the case eligible for a fresh sign-off when the other requirements are met.

Replacing the source retires its pending retry on the old URL. The successor starts with missing evidence. **View at event** reconstructs access and passages through the selected event. A text handover and a case package retain the attempt and its outcome. Held decision packets show failing access as it stood at sign-off.

### Evidence, dates and compatibility

These records describe checks entered by a human. Stable Desk makes no request to the source URL. The device's UTC save time is the check time. Enter a new check when reporting late. Supersession and recovery apply from their saved events. A later package import preserves those original event times even in a receiving journal containing other cases. Observation dates are whole UTC days, and same-day passages can predate a failed check within that day. The explicit link is the reviewer's assertion that they reread the document for this retry. Reviewer names and access findings are self-reported.

The unchanged 5.6 client produced the [nine-event casebook](../tests/compat/5.6-access-casebook.json), SHA-256 `30687692530b1c1db749df01dad519ec1c3c8d32ecd7a72d0deed4ead4bdad79`. The later accepted decision at workspace event #9 cited MANUAL #7 and ANNEX #4. Existing generic escalation reopened the decision but left both sources supporting in the matrix. The source-access tests check those raw references through failures, replacement, restoration and transfer. One-case packages and text handovers use case-local numbering, which omits the interleaved sibling event.

Open earlier journals directly in 5.7. The first access failure or linked retry requires a 5.7-or-later reader for that journal or package. Keep an older backup if it must open in an older client. The casebook uses the existing transaction, size limits and recovery rules. Reproduce with `node --test tests/source-access.test.mjs` and `npx --no-install playwright test tests/source-access.spec.js`.

## Plan evidence renewals

A case's review deadline can be months away even though its evidence expires next week. Open **Evidence renewals** in the current casebook. The default window includes overdue supporting observations and those that first become stale within the next seven UTC days. Choose 0 to 90 days and **Update renewal window**. Zero includes observations first stale today and those already overdue. Each row identifies the case, responsible owner, registered source, prior passage and its first stale date. The planner uses the loaded workspace and the device's current UTC day. Historical case views preserve their saved cutoffs.

The evidence window includes its last valid day. For an observation on November 25 with a 30-day window, December 25 remains valid and December 26 is the first stale day. The due date of the case has no bearing on that calculation. Sources lacking a supporting observation stay in ordinary case review. An edition with an open access retry goes through **Source access history**. Replacing a source retires that edition from the renewal list.

Choose **Review renewal** on a row. Inspect the pinned source and passage, then enter the date, locator, reread, stance and recorder. **Save evidence renewal** appends an observation against that exact predecessor. The new observation needs a later UTC observation day and must be fresh on the day it is saved. A note based on today's first observation can be recorded normally on the same day. A concurrent edit which changes the stored journal requires the reviewer to reload and select the current target. A contradictory or unclear renewal leaves the case blocked. A supporting renewal still requires an independent reviewer to sign again.

The text handover includes the earlier and new passages, capture references and the recorder. Full backups and single-case packages retain the link after receipt in a different workspace. The reference covers the registered source, case-local capture ordinal, original review instant and typed capture. A later observation with the same text has its own reference. These records describe human observations. The planner runs locally when opened or refreshed and sends no scheduled notifications. Dates and reviewer names are supplied by the device and its operator.

### Fixture and compatibility

The unchanged 5.7 client produced the [13-event synthetic casebook](../tests/compat/5.7-renewal-casebook.json), SHA-256 `38c64b7a4135635ac0da73b5de023ad2f355bfe80511d1e9de64092acf23dca4`. Its signed FIELD case (#13) cites ANNEX #4 and the recovered MANUAL #11, with a case deadline of February 15. On December 25 it has zero ordinary work-queue rows. A one-day renewal window shows only ANNEX, first stale December 26. A three-day window also shows MANUAL, first stale December 28. Workspace event numbers include the unrelated case registration. Case packages and handovers renumber the selected case's events while retaining exact renewal references.

Version 5.8 opens older journals and packages directly. A journal or case package containing a linked renewal needs a 5.8-or-later reader. Keep a backup from before the first renewal if earlier clients need to read it. Run `node --test tests/evidence-renewal.test.mjs` for the fixture, calendar, stale-target and portability checks. Run `npx --no-install playwright test tests/evidence-renewal.spec.js` for the operator workflow.

## Archive and reactivate a case

When a question leaves the team's active work, select the case and open **Case lifecycle → Archive this case**. Choose **Concluded** if the case has a current accepted decision. Choose **Withdrawn** if the question was dropped, including before sign-off. Record who made the change and why. Both outcomes require the case's open escalations, failed-access retries and evidence disputes to be resolved. The lifecycle panel identifies outstanding duties.

An archived case stays in the case list. Open its history, view retained passages and decisions, inspect a package or download a handover. The work queue and evidence renewal planner omit archived cases. A correction lookup still shows each relevant document and its previously signed citation. The archived case cannot be selected for a follow-up. Use **View at event** to see which lifecycle and decision state applied at the original review time.

When the question returns, open **Reactivate this case**. Review the current retirement, name the new owner, set a UTC review deadline and record the reason and reviewer. Reactivation is tied to that retirement ID. An old form cannot reactivate a subsequent retirement. Review any expired or contradictory evidence and obtain a fresh independent sign-off to make a prior accepted finding current again. A previously unsigned question still needs its first decision. The lifecycle history records each cycle's original timestamps and attribution. Reviewer names remain self-reported.

A single-case export reflects the complete history at export time. Archiving extends its journal by one event. Earlier decision packets continue to contain exactly the evidence and events through their original decisions. Full backups and scoped transfers preserve whether the case is archived and its retirement history, including after receipt in a workspace with other cases. When an older delivery matches a prefix of an archived journal, receiving it leaves the retirement intact. Inspect a divergent delivery through the existing case-package workflow. Registering an evidence dispute is an active review action and requires reactivation first.

### Reproduce the change

The unchanged 5.8 client produced the [15-event casebook](../tests/compat/5.8-retirement-casebook.json), SHA-256 `951937c4dec8952ed77ea8fab2843f43e33f7f644c79981d3983a17262d9fa7a`. It contains a renewed ANNEX passage at workspace event #14 and a second signatory's acceptance at #15. If the team stops investigating after that sign-off, the older client still shows one FIELD work-queue entry, two overdue renewals and an actionable correction match on January 30. After a December 25 retirement, those counts become zero, zero and zero. The notice lookup continues to show the original ANNEX citation. The sibling case remains active.

Version 5.9 reads earlier full journals and case packages directly. Keep an earlier backup if it needs to open in an older client. A journal or package containing a retirement or reactivation requires a 5.9-or-later reader. Reproduce the archive, notice, handoff and repeated-reactivation controls with `node --test tests/case-retirement.test.mjs` and `npx --no-install playwright test tests/case-retirement.spec.js`.

## Hand off open review duties

Open **Duty handoff → Hand off open duties** in the current casebook. Choose the outgoing duty owner. The roster lists that assignee’s unresolved escalations and pending source access retries across cases, including source URL, severity or access result, deadline and reason. Select the duties changing hands. Enter the incoming owner, reviewer and reason, then select **Transfer selected duties**. The work queue and the affected case records show the new assignee.

Use this workflow for an individual without changing the case owner. Use the existing case reassignment form when responsibility for the question itself changes. Each selected duty keeps its deadline, severity or access result and evidence requirements. The original escalator still cannot resolve their own issue. An access retry still needs a linked fresh reread of its exact edition. A subsequent failed access check has its own assignment. Archive restrictions continue to apply to every outstanding duty.

Each case keeps its own **Duty handoff history**. A case-scoped package and text handover contain only that case’s recorded transfers. The earlier decision packet stays fixed at sign-off. The current roster is hidden in historical views. At an earlier event the case history shows only handoffs known then. Local reviewer names are self-reported. Owner matching normalizes case, Unicode compatibility forms and repeated whitespace. Transferring to an equivalent owner label is refused.

One confirmation saves the complete selection together. If another tab changes the journal, load the latest saved casebook and select the duties again. Changed owners, superseded or recovered retries, resolved escalations and retired source editions invalidate the old selection. An escalation that follows a replacement edition can be selected again for that new edition. When a duty returns to an earlier owner, its previous selection remains stale. An ownership change does not send messages or authenticate the incoming reviewer.

### Compatibility and reproduction

The [22-event synthetic fixture](../tests/compat/5.9-duty-handoff.json), SHA-256 `7dbcf16af9a969d2a334254ecaf55928b866f76a93e7f25a232070d0f1d11d64`, was created by the unchanged 5.9 client. It records a conclusion, reactivation and case reassignment. Night desk still owns three open duties across two cases. Transferring FIELD retry RETRY-1 and PRIVATE escalation SIBLING-1 leaves FIELD escalation ISSUE-1 with Night desk and OTHER-1 with Other team. See `tests/duty-handoff.test.mjs` for raw-event, stale-selection and restore checks, and `tests/duty-handoff.spec.js` for the browser workflow.

The minimum reader for a journal or scoped package containing a `transfer-duty` event is **Stable Desk 5.10.0**. Version 5.9.0 rejects the unknown operation. Save an earlier backup before the first handoff if an older installation still needs to read it. Version 5.10.0 reads older journals directly. A decision packet signed before the first transfer keeps its original reading requirements.

## Respond to a shift handoff

After the outgoing shift transfers a duty, open **Duty handoff → Incoming shift responses**. Select the duty by assignee, case, duty ID and source edition. The form shows its due date and any previous response. Choose **Acknowledge duty** when you can take it, or **Request cover** when you need a new assignee. Enter the next action or coverage constraint, then enter your assignee label and save. The portfolio counts and work queue show the result. You can change your response later, with a new reason. Each save adds a dated record.

A request for cover keeps the current assignee and deadline in force. A coordinator can use **Hand off open duties** to appoint someone else. The next assignee starts with an unanswered handoff even if the same person owned the duty before. A carried escalation on a successor source also needs a new response. Closing an escalation or replacing, recovering or superseding a failed retry removes it from the response roster. Evidence and independent sign-off still follow their existing rules.

Historical case views show what the recipient had recorded by that point. Case packages and full backups preserve the recorded dates and the links between responses after import. A stale tab prompts a reload before a new response can be saved. The assignee label is self-reported and normalized like the other local identities. The journal does not authenticate individuals or send notifications.

### Reproduce the recipient responses

The synthetic compatibility fixture combines the 22 events in `tests/compat/5.9-duty-handoff.json` and the original two transfer events in `tests/compat/5.10-duty-transfer-suffix.json`. Both duties belong to Cover desk. Acknowledge FIELD’s RETRY-1, then request cover for PRIVATE’s SIBLING-1. The expected result is one acknowledged, one needing cover, zero awaiting a response. Both original deadlines and the signed FIELD decision packet remain intact. Reassign a duty away and back, or move the source of the carried escalation. Its old response remains visible in history and the active duty awaits a response.

Use `node --test tests/duty-response.test.mjs` and `npm run test:browser -- tests/duty-response.spec.js` for the journal and desktop/mobile operator checks. Version 5.11.0 reads existing 5.10.0 assignments as awaiting response. The minimum reader for a case or backup containing a `respond-duty` event is **5.11.0**. Version 5.10.0 refuses that event. An original decision packet exported at an earlier cutoff retains its original bytes and reader requirements.
