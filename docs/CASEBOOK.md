# Review a question across sources

Open **Review casebook** from the research desk or Source review. This workspace records a human review of a specific question. Every change is local to the browser. Use synthetic data for practice.

## First case

1. Open a case. Write a question that can be answered from the documents, choose its owner and review deadline, and set the evidence age limit. Select sources from the public catalogue or enter their HTTPS references. Specify how many distinct publisher labels and hosts must provide support. A question about one issuing authority can use one.
2. Record an observation for each source. Identify the passage, its observation date, the excerpt or note, the recorder and its relation to the question. Subsequent captures keep the earlier text. **Compare captures** shows which fields changed.
3. Use the coverage matrix to find missing passages, stale observations, uncertainties and contradictions. A high or critical escalation puts the source on the assigned owner’s queue. Record a later follow-up on the same source before a different named reviewer closes the issue with a rationale.
4. Record a hold while facts remain unresolved. To accept the evidence, every scoped source must have fresh supporting evidence, the stated corroboration minimum must be met, and every escalation must be resolved. The reviewer must differ from the case owner and the authors of the latest captures. Each decision records exact evidence revision numbers.
5. Check the case in the work queue. Changes to the evidence or escalation status reopen a prior finding. A decision that relied on expired evidence also reopens. Hand the case to a new owner or set the next review date with a reason. Inspect **View at event** to see what a reviewer knew on an earlier date.
6. Download the text handover for a colleague or the JSON backup for recovery. The brief identifies sources, evidence versions, responsibilities, unresolved conditions and decision history. Copy or share these files yourself when appropriate.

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

The named model tests are in [casebook.test.mjs](../tests/casebook.test.mjs) and browser acceptance is in [casebook.spec.js](../tests/casebook.spec.js). Run `node --test tests/casebook.test.mjs` and `npx --no-install playwright test tests/casebook.spec.js` from the repository root.

## Storage and migration

The casebook starts empty in a dedicated IndexedDB database on this browser origin. Existing desk profiles, v1/v2 workspace exports and v4 reviewed candidates retain their existing readers. There is no automatic conversion. To use earlier research in a new case, select or register its source references and record the relevant dated passages. Source catalogue selections copy the source metadata as it existed when the case was registered.

Each successful transaction checks the previous journal revision and commits the complete change. If another tab changes the journal first, reload the latest saved casebook and reconsider the draft. A validated backup can restore an empty browser profile or extend its matching history. A shorter or divergent backup is refused. Use a separate browser profile to inspect a different history. Download backups before clearing storage. The current journal supports 100 cases, 1,500 events, and two MiB of compact UTF-8 JSON, whichever limit is reached first. A new browser profile can start another journal while the original remains available through its export.

Dates use the device clock in UTC. The case question, evidence policy and source scope are pinned at intake. Register a new case when the question or required sources change. A capture is a reviewer's account of a source. The casebook does not retrieve the source, verify its authorship or authenticate a reviewer. Names are self-reported. Different publisher labels and hostnames satisfy a local counting rule and can share ownership or editorial control. Digests and replay detect accidental mutation within a backup. Someone able to rewrite the whole journal can recompute them. The accepted disposition concerns the case’s evidence only.
