<p align="center"><img src=".github/assets/banner.svg" alt="Stable Desk. A public, self-contained stablecoin research desk that runs in the browser with a fictional baseline asset, public sources and human-written decisions. It needs no account, no database and no credentials. Shown as a ball that keeps settling back to the centre ring of a dish." width="100%"></p>

# Stable Desk

Follow a stablecoin research claim back to its source and see which decisions need another look when the evidence changes. The desk runs in your browser. No account, database or credentials are required.

## Quick start

1. Open [Stable Desk](https://stable-desk.vercel.app) and choose **Review a fictional issuer**.
2. Choose **Open current-evidence example**. Read the two dated passages, then choose **Record selected evidence**.
3. A reviewer other than the owner or evidence editor can choose **Accept evidence**, give a reason and save the decision. Choose **Download issuer decision** for a packet another reviewer can inspect without importing the workspace.
4. Try **Open stale-evidence example**. One passage is outside the 30-day limit: acceptance is blocked, but you can record **Hold for review** and explain why.

## Use it for your research

- **Evidence:** Record a source check or revise a claim. Follow the links to the assumptions and decisions that rely on it. Checking a source does not approve a decision.
- **Review casebook:** Keep the question, owner, cited passages and decision history together. New or expired evidence can reopen an accepted finding. See the [casebook guide](docs/CASEBOOK.md).
- **Workspace & data:** Export committed work before clearing your browser or changing devices. Drafts are not included. There is no account sync, shared database, or automatic backup.
- **Evidence atlas:** Follow a sample investigation from sources to a decision. The atlas shows the public baseline, not your private workspace.

**What the examples mean:** Generic Stablecoin (STABLE) and the sample issuer are fictional. Real sources provide market context; they do not establish reserves, acceptance, commercial partnerships or payment adoption. Reviewer names are self-reported. The desk does not trade, contact issuers or make decisions for you.

## Run locally

For an authorized local checkout, use Node.js 22.13 or newer:

```sh
npm ci --ignore-scripts
npm run dev
```

Open `http://localhost:4173`. Use `npm run dev -- --port 4174` if needed. Opening the files directly will not load the dataset. The optional source-check endpoint fetches one fixed public URL and stores no research records.

To check the source or an exported packet:

```sh
npm run validate
npm test
npm run decision:verify -- decision.json
npm run case:verify -- selected-case.json
```

## Reference

[Research workflow](docs/UPDATING.md) · [Source review](docs/V4_REVIEW.md) · [Architecture](docs/ARCHITECTURE.md) · [Verification](docs/VERIFICATION.md) · [Deployment record](docs/DEPLOYMENT.md) · [Changelog](CHANGELOG.md)

**All rights reserved.** Public source is provided for reading and personal reference, not reuse. See the [license](LICENSE). For permission, contact [EauDoon](https://github.com/EauDoon).
