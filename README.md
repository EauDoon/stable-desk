<p align="center"><img src=".github/assets/banner.svg" alt="Stable Desk. A public, self-contained stablecoin research desk that runs in the browser with a fictional baseline asset, public sources and human-written decisions. It needs no account, no database and no credentials. Shown as a ball that keeps settling back to the centre ring of a dish." width="100%"></p>

# Stable Desk

Review a stablecoin before you hold, list or integrate it. The desk gives you six questions, keeps the passage and date behind each answer, and shows which answers need another look when the evidence ages or changes. It runs in your browser. No account, database or credentials are required.

<p align="center"><img src=".github/assets/issuer-board.png" alt="The issuer review board. Two fictional stablecoins, Harbour Example USD and Tern Example SGD, each have one row. Six columns show the state of the review: reserves, redemption, authorisation, token control, liquidity and holder rights." width="100%"></p>

## Review an issuer

1. Open [Stable Desk](https://stable-desk.vercel.app) and choose **Review an issuer**, then **Start an issuer review**.
2. Name the token, pick the questions you can start now, and give the page you will read for each one. Each question opens with a suggested number of publishers and a limit on evidence age. You can change both.
3. Read each page. Record the passage, where it is and the date you read it. The evidence guide beside the question says what to look for and when to stop.
4. Ask a second person to sign. The case owner and the person who recorded the evidence cannot accept it.
5. Choose **Download summary** for one Markdown file with every question, passage, date and sign-off.

| Question | It asks | Default evidence |
| --- | --- | --- |
| Reserves | Do current, dated reports cover all tokens in circulation? | 2 publishers, 35 days |
| Redemption | Who can redeem at par, with what fee, minimum and time limit? | 1 publisher, 90 days |
| Authorisation | Which entity issues it, and does the regulator's register agree? | 2 publishers, 90 days |
| Token control | Who can mint, freeze, pause or upgrade it? | 2 publishers, 30 days |
| Liquidity | What amount can be sold near par today, and where? | 2 publishers, 7 days |
| Holder rights | What claim does a holder have if the issuer or custodian fails? | 1 publisher, 90 days |

The board reports the state of your review. It gives no verdict on an issuer.

To see a filled board, download [example-casebook.json](data/example-casebook.json), open the casebook in a fresh browser profile and choose the file under **Files and backup**. Every name and passage in it is fictional.

## Learn the sign-off with a worked example

1. On the casebook page, go to **Worked example**.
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

Use Node.js 22.13 or newer:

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

To check issuer reviews from a script or a scheduled job, export a casebook backup and run:

```sh
npm run review:status -- data/example-casebook.json --on 2026-12-23 --started
```

The command prints JSON, or Markdown with `--format md`. It exits 0 when every question is signed off and in date, 1 when one is not, and 2 when the command or the file is wrong. `--started` leaves out the questions that you have not opened.

## Reference

[Research workflow](docs/UPDATING.md) · [Source review](docs/V4_REVIEW.md) · [Architecture](docs/ARCHITECTURE.md) · [Verification](docs/VERIFICATION.md) · [Deployment record](docs/DEPLOYMENT.md) · [Changelog](CHANGELOG.md)

## License

Stable Desk is available under the [MIT License](LICENSE). You can use, change and share it if you keep the copyright notice. The fonts and icons keep their own [licenses](src/fonts/LICENSES.md). Linked public sources belong to their publishers.
