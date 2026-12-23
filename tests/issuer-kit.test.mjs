import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  append,
  appendCommands,
  emptyBook,
  replay,
  serializeBook,
  validateBook,
} from "../src/casebook.js";
import { exportCase, reconcileCase } from "../src/case-package.js";
import { showDay, showDaysIn, showTime } from "../src/dates.js";
import { exportDecision } from "../src/decision-packet.js";
import {
  issuerBoard,
  issuerSummary,
  kitCase,
  LANES,
  openReview,
  STATES,
} from "../src/issuer-kit.js";

const at = "2027-03-01T09:00:00.000Z";
const reviewId = "0a1b2c3d";
const lane = (key, extra = {}) => {
  const spec = LANES.find((entry) => entry.key === key);
  return {
    key,
    maxAge: spec.maxAge,
    minPublishers: spec.minPublishers,
    sources: spec.sources.map((title, i) => ({
      title,
      publisher: "",
      url: `https://${key}-${i + 1}.example/page`,
    })),
    ...extra,
  };
};
const review = (keys, extra = {}) => ({
  reviewId,
  name: "Harbour Example Dollar",
  owner: "Case owner",
  actor: "Case owner",
  due: "2027-06-01",
  lanes: keys.map((key) => lane(key)),
  ...extra,
});
const capture = (key, n, extra = {}) => ({
  type: "capture",
  caseId: `kit.${reviewId}.${key}`,
  sourceId: `${key}-${n}`,
  observed: "2027-02-25",
  locator: "Page 1",
  excerpt: "Synthetic passage for the test.",
  stance: "supports",
  actor: "Evidence author",
  ...extra,
});
const decide = (key, disposition, extra = {}) => ({
  type: "decide",
  caseId: `kit.${reviewId}.${key}`,
  disposition,
  reason: "Read both sources.",
  actor: "Second reviewer",
  ...extra,
});
const stateOf = (book, key, on = "2027-03-01") =>
  issuerBoard(book, on)[0].cells.find((cell) => cell.lane === key);

test("each question has the guidance a reviewer needs and meets its own source minimum", () => {
  assert.deepEqual(
    LANES.map((entry) => entry.key),
    ["reserves", "redemption", "authorisation", "control", "liquidity", "custody"],
  );
  for (const entry of LANES) {
    assert.match(entry.question("Harbour"), /Harbour.*\?$/);
    assert.ok(entry.lookFor.length >= 3 && entry.reject.length >= 3, entry.key);
    assert.ok(entry.sources.length >= entry.minPublishers, entry.key);
    for (const rule of entry.rules) assert.match(rule.url, /^https:\/\//);
  }
  // The visible copy never uses an em dash or an en dash.
  assert.doesNotMatch(JSON.stringify(LANES), /[\u2013\u2014]/);
});

test("a review opens every chosen question as an ordinary case in one step", () => {
  const book = openReview(emptyBook(), review(LANES.map((l) => l.key)), at);
  assert.equal(book.events.length, 6);
  assert.deepEqual(validateBook(serializeBook(book)), book);
  const [first] = replay(book);
  assert.equal(first.title, "Harbour Example Dollar · Reserves");
  assert.equal(first.maxAge, 35);
  assert.equal(first.minPublishers, 2);
  // A blank publisher takes the host name of the source.
  assert.equal(first.sources[0].publisher, "reserves-1.example");
  assert.equal(kitCase(first).name, "Harbour Example Dollar");
  const [row] = issuerBoard(book, "2027-03-01");
  assert.equal(row.signedOff, 0);
  assert.deepEqual(new Set(row.cells.map((cell) => cell.state)), new Set(["missing"]));
  assert.equal(row.cells[0].detail, "0 of 2 sources in support, 2 not read");
  assert.equal(row.cells[1].detail, "0 of 1 source in support, 1 not read");
});

test("an invalid question names itself and leaves the journal unchanged", () => {
  const book = emptyBook();
  const refuse = (change, message) =>
    assert.throws(() => openReview(book, { ...review(["reserves"]), ...change }, at), message);
  refuse({ name: "  " }, /name/);
  refuse({ name: "x".repeat(81) }, /80 characters/);
  refuse({ lanes: [] }, /at least one/);
  refuse({ lanes: [lane("reserves"), lane("reserves")] }, /once/);
  refuse({ lanes: [{ ...lane("reserves"), key: "verdict" }] }, /once/);
  refuse({ reviewId: "not-hex" }, /reference/);
  const one = { title: "", publisher: "", url: "https://one.example/a" };
  refuse(
    { lanes: [lane("redemption"), lane("reserves", { sources: [one, { ...one, url: "http://two.example" }] })] },
    /Reserves, source 2: Use an HTTPS/,
  );
  // Two pages on one host cannot meet a two-publisher minimum.
  refuse(
    { lanes: [lane("reserves", { sources: [one, { ...one, url: "https://one.example/b" }] })] },
    /Reserves: two sources are on one\.example/,
  );
  // Names do not help on one host, so the message does not ask for them.
  refuse(
    { lanes: [lane("reserves", { sources: [{ ...one, publisher: "A" }, { ...one, publisher: "B", url: "https://one.example/b" }] })] },
    /Reserves: two sources are on one\.example/,
  );
  refuse({ owner: "" }, /Reserves: Invalid case owner|Reserves: Invalid/);
  assert.equal(book.events.length, 0);
});

test("a second review of the same issuer is refused, and a missing question joins the first review", () => {
  let book = openReview(emptyBook(), review(["reserves"]), at);
  assert.throws(
    () => openReview(book, review(["liquidity"], { reviewId: "ffffffff", name: "HARBOUR  example dollar" }), at),
    /Add questions to that review/,
  );
  assert.throws(() => openReview(book, review(["reserves"]), at), /already open/);
  assert.throws(() => openReview(book, review(["liquidity"], { name: "Other" }), at), /different name/);
  book = openReview(book, review(["liquidity"]), at);
  const board = issuerBoard(book, "2027-03-01");
  assert.equal(board.length, 1);
  assert.equal(board[0].cells.filter((cell) => cell.state === "none").length, 4);
});

test("the board follows evidence, sign-off, expiry, contradiction and archive", () => {
  let book = openReview(emptyBook(), review(["reserves", "liquidity"]), at);
  book = append(book, capture("reserves", 1), at);
  assert.equal(stateOf(book, "reserves").state, "missing");
  book = append(book, capture("reserves", 2, { observed: "2027-02-20" }), at);
  assert.equal(stateOf(book, "reserves").state, "ready");
  assert.equal(issuerBoard(book, "2027-03-01")[0].next.lane, "reserves");
  book = append(book, decide("reserves", "accept"), at);
  const signed = stateOf(book, "reserves");
  assert.equal(signed.state, "current");
  // 20 Feb 2027 plus a 35-day window is 27 Mar 2027. The next day is stale.
  assert.equal(signed.validUntil, "2027-03-27");
  assert.equal(stateOf(book, "reserves", "2027-03-27").state, "current");
  assert.equal(stateOf(book, "reserves", "2027-03-28").state, "reopened");
  assert.equal(
    stateOf(book, "reserves", "2027-03-28").detail,
    "1 of 2 sources in support, 1 out of date",
  );
  assert.equal(issuerBoard(book, "2027-03-01")[0].signedOff, 1);

  book = append(book, capture("liquidity", 1, { stance: "contradicts" }), at);
  assert.equal(stateOf(book, "liquidity").state, "contradicted");
  // Age does not answer a contradiction.
  const old = stateOf(book, "liquidity", "2027-04-01");
  assert.equal(old.state, "contradicted");
  assert.match(old.detail, /1 against/);
  assert.match(issuerSummary(book, reviewId, "2027-04-01"), /contradicts \(stale\), observed 25 Feb 2027/);
  assert.equal(issuerBoard(book, "2027-03-01")[0].next.lane, "liquidity");
  book = append(book, decide("liquidity", "hold"), at);
  assert.equal(stateOf(book, "liquidity").state, "held");
  assert.match(stateOf(book, "liquidity").detail, /1 against/);
  book = append(
    book,
    {
      type: "archive",
      caseId: `kit.${reviewId}.liquidity`,
      retirementId: "R-1",
      kind: "withdrawn",
      reason: "Out of scope.",
      actor: "Case owner",
    },
    at,
  );
  assert.equal(stateOf(book, "liquidity").state, "archived");
  // Every state the board can return has a label.
  for (const cell of issuerBoard(book)[0].cells) assert.ok(STATES[cell.state]);
});

test("a signed question whose review date has come reads as due", () => {
  let book = openReview(emptyBook(), review(["redemption"], { due: "2027-03-10" }), at);
  book = appendCommands(book, [capture("redemption", 1), decide("redemption", "accept")], at);
  assert.equal(stateOf(book, "redemption", "2027-03-09").state, "current");
  assert.equal(stateOf(book, "redemption", "2027-03-10").state, "due");
  assert.equal(issuerBoard(book, "2027-03-10")[0].signedOff, 0);
});

test("only a matching ID and title make a kit case", () => {
  assert.equal(kitCase({ id: "C-1", title: "Harbour · Reserves" }), null);
  assert.equal(kitCase({ id: "kit.0a1b2c3d.reserves", title: "Unrelated" }), null);
  assert.equal(kitCase({ id: "kit.0a1b2c3d.reserves", title: " · Reserves" }), null);
  assert.equal(kitCase({ id: "kit.0a1b2c3d.other", title: "Harbour · Reserves" }), null);
  assert.equal(kitCase(undefined), null);
});

test("a question keeps its place on the board when a colleague receives its package", () => {
  let book = openReview(emptyBook(), review(["redemption"]), at);
  book = appendCommands(book, [capture("redemption", 1), decide("redemption", "accept")], at);
  const pack = exportCase(book, `kit.${reviewId}.redemption`);
  const received = reconcileCase(emptyBook(), pack, "2027-03-02T09:00:00.000Z");
  assert.equal(stateOf(received, "redemption", "2027-03-02").state, "current");
});

test("the summary carries sources, dates, blockers and a digest that matches the decision packet", () => {
  let book = openReview(
    emptyBook(),
    review(["redemption", "reserves"], { name: "Harbour [link](x) <b>" }),
    at,
  );
  book = appendCommands(book, [capture("redemption", 1), decide("redemption", "accept")], at);
  const text = issuerSummary(book, reviewId, "2027-03-01");
  assert.match(text, /^# Issuer review: Harbour \\\[link\\\]\(x\) \\<b\\>$/m);
  assert.match(text, /Status on 01 Mar 2027 \(UTC\)\. 1 of 6 questions signed off\./);
  assert.match(text, /gives no verdict on the issuer/);
  assert.match(text, /## Redemption: Signed off/);
  assert.match(text, /Evidence in date until 26 May 2027/);
  assert.match(text, /observed 25 Feb 2027 at Page 1, recorded by Evidence author/);
  assert.match(text, /## Reserves: Evidence needed[\s\S]*- Open: reserves-1: missing/);
  assert.match(text, /## Liquidity: Not started/);
  const seq = replay(book).find((c) => c.id.endsWith("redemption")).decisions[0].seq;
  const packet = exportDecision(book, `kit.${reviewId}.redemption`, seq);
  assert.ok(text.includes(packet.decisionHash));
  assert.throws(() => issuerSummary(book, "ffffffff"), /Choose/);
});

test("dates read as day, month, year", () => {
  assert.equal(showDay("2026-01-05"), "05 Jan 2026");
  assert.equal(showDay("2026-12-31T23:59:59.000Z"), "31 Dec 2026");
  assert.equal(showTime("2026-12-31T23:59:59.000Z"), "31 Dec 2026, 23:59 UTC");
  assert.equal(showDay("2026-09"), "Sep 2026");
  assert.equal(showDaysIn("Due 2026-10-30, seen 2026-09-01."), "Due 30 Oct 2026, seen 01 Sep 2026.");
  assert.equal(showDaysIn("2026-11-27.generic.3"), "2026-11-27.generic.3");
  assert.equal(showDay(null), "");
  assert.equal(showDay("unknown"), "unknown");
});

test("review:status reports each review and exits 0 only when the checked questions are signed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stable-desk-kit-"));
  const cwd = new URL("..", import.meta.url);
  const run = (...args) =>
    spawnSync(process.execPath, ["scripts/review-status.mjs", ...args], { cwd, encoding: "utf8" });
  try {
    const file = join(dir, "book.json");
    const blank = join(dir, "blank.json");
    let book = openReview(emptyBook(), review(["redemption"]), at);
    book = appendCommands(book, [capture("redemption", 1), decide("redemption", "accept")], at);
    await writeFile(file, serializeBook(book));
    await writeFile(blank, serializeBook(emptyBook()));
    const all = run(file, "--on", "2027-03-01");
    assert.equal(all.status, 1, all.stderr);
    const report = JSON.parse(all.stdout);
    assert.equal(report.passed, false);
    assert.equal(report.reviews[0].signedOff, 1);
    assert.equal(report.reviews[0].questions[1].status, "Signed off");
    assert.equal(run(file, "--on", "2027-03-01", "--started").status, 0);
    // The 90-day window from 25 Feb 2027 ends on 26 May 2027.
    assert.equal(run(file, "--on", "2027-05-27", "--started").status, 1);
    // An earlier day reports the casebook as it stood, before any sign-off.
    const before = run(file, "--on", "2027-02-28", "--started");
    assert.equal(before.status, 1);
    assert.deepEqual(JSON.parse(before.stdout).reviews, []);
    const md = run(file, "--on", "2027-03-01", "--format", "md");
    assert.match(md.stdout, /^# Issuer review: Harbour Example Dollar/);
    assert.equal(run(blank).status, 1);
    assert.equal(run("--help").status, 0);
    for (const args of [[], [file, "extra"], [file, "--format", "xml"], [file, "--on", "2027-02-30"], [join(dir, "none.json")], [file, "--bad"]])
      assert.equal(run(...args).status, 2, args.join(" "));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("two pages of one site need named publishers to count as two", () => {
  const sources = (publishers) => [
    { title: "Report", publisher: publishers[0], url: "https://docs.tern.example/report" },
    { title: "Attestation", publisher: publishers[1], url: "https://tern.example/attestation" },
  ];
  const open = (publishers, extra = {}) =>
    openReview(
      emptyBook(),
      review([], { lanes: [lane("reserves", { sources: sources(publishers), ...extra })] }),
      at,
    );
  for (const blank of [["", ""], ["Tern", ""], ["", "Tern"]])
    assert.throws(() => open(blank), /Reserves: these sources are on one site, tern\.example/);
  assert.equal(open(["Tern", "Quayside"]).events.length, 1);
  assert.equal(open(["", ""], { minPublishers: 1 }).events.length, 1);
});

test("a summary keeps the exact address of each source", () => {
  const url = "https://docs.tern.example/a_b_c?x=[1]*2#part_3";
  const book = openReview(
    emptyBook(),
    review([], { lanes: [lane("redemption", { sources: [{ title: "Terms", publisher: "", url }] })] }),
    at,
  );
  assert.ok(issuerSummary(book, reviewId, "2027-03-01").includes(`<${url}>`));
});

test("the example casebook in the repository opens and shows the board in the README", async () => {
  const book = validateBook(
    await readFile(new URL("../data/example-casebook.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(
    issuerBoard(book, "2026-12-23").map((row) => [row.name, ...row.cells.map((c) => c.state)]),
    [
      ["Harbour Example USD", "current", "current", "ready", "contradicted", "missing", "missing"],
      ["Tern Example SGD", "current", "held", "none", "none", "missing", "none"],
    ],
  );
});
