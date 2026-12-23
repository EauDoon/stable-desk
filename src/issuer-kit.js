// A guided review of one stablecoin issuer: six ready questions, each kept as
// an ordinary case. The kit writes only "open" commands, so its reviews use the
// same journal format, evidence checks, exports and restores as any other case.
import { appendCommands, assess, replay, sourceURL } from "./casebook.js";
import { exportDecision } from "./decision-packet.js";
import { showDay } from "./dates.js";
import { mdInline } from "./review-model.js";

const DAY = 86_400_000;
export const MAX_NAME = 80;
// The rule texts linked below were read as they stood on this day.
export const RULES_AS_OF = "2026-12-19";

const GENIUS = {
  label: "12 U.S.C. 5903",
  url: "https://www.law.cornell.edu/uscode/text/12/5903",
};
const MICA = {
  label: "MiCA Article 49",
  url: "https://www.esma.europa.eu/publications-and-data/interactive-single-rulebook/mica/article-49-issuance-and-redeemability-e",
};
const MAS = {
  label: "MAS framework, 15 Aug 2023",
  url: "https://www.mas.gov.sg/news/media-releases/2023/mas-finalises-stablecoin-regulatory-framework",
};

export const LANES = Object.freeze([
  {
    key: "reserves",
    label: "Reserves",
    question: (name) =>
      `Do current, dated reports show that reserves cover the full supply of ${name}, in assets that can be sold at short notice?`,
    maxAge: 35,
    minPublishers: 2,
    sources: ["Reserve composition report", "Independent accountant's report"],
    lookFor: [
      "The report date, the tokens outstanding and the reserve total on that same date.",
      "The split by asset type, the average maturity and where the assets are held.",
      "The name of the accounting firm and the type of report: examination, review or agreed procedures.",
    ],
    reject: [
      "The reserve date and the token supply date differ.",
      "Assets are listed as a group, such as other investments, with no amounts.",
      "The only source is the issuer's own statement.",
    ],
    rules: [
      {
        ...GENIUS,
        text: "US permitted issuers publish the reserve composition each month, and a registered public accounting firm examines the previous month-end report.",
      },
      {
        ...MAS,
        text: "The Singapore framework sets requirements for reserve composition, valuation, custody and audit.",
      },
    ],
  },
  {
    key: "redemption",
    label: "Redemption",
    question: (name) =>
      `Can a holder redeem ${name} at par, and do the published terms state who qualifies, the fees, the minimum size and the time limit?`,
    maxAge: 90,
    minPublishers: 1,
    sources: ["Redemption policy and fees"],
    lookFor: [
      "Who can redeem directly with the issuer, and who must sell on a market instead.",
      "Every fee, minimum amount and cut-off time, with the date the policy took effect.",
      "The conditions that let the issuer delay or refuse a redemption.",
    ],
    reject: [
      "The page says redeemable 1:1 but gives no time limit.",
      "Redemption is open only to verified institutions and your question is about retail holders.",
      "The policy has no date and no version.",
    ],
    rules: [
      {
        ...GENIUS,
        text: "US permitted issuers publish the redemption policy and all purchase and redemption fees in plain language, and give at least 7 days' notice of a fee change.",
      },
      {
        ...MICA,
        text: "EU e-money token holders can redeem at any time and at par.",
      },
      {
        ...MAS,
        text: "The Singapore framework returns par value within five business days of a request.",
      },
    ],
  },
  {
    key: "authorisation",
    label: "Authorisation",
    question: (name) =>
      `Which legal entity issues ${name}, and does a regulator's own register show that entity as authorised to issue it?`,
    maxAge: 90,
    minPublishers: 2,
    sources: ["Regulator register entry", "Issuer legal page or white paper"],
    lookFor: [
      "The exact legal name and reference number, matched between the register and the token terms.",
      "The activity the permission covers, and the countries it covers.",
      "Conditions, expiry dates and any enforcement notice against the entity.",
    ],
    reject: [
      "The licence belongs to a parent or sister company.",
      "The permission covers payments or custody but does not cover issuance.",
      "The only evidence is a badge or a statement on the issuer's site.",
    ],
    rules: [],
  },
  {
    key: "control",
    label: "Token control",
    question: (name) =>
      `Who can mint, freeze, pause or upgrade ${name} on each network in scope, and what limits those powers?`,
    maxAge: 30,
    minPublishers: 2,
    sources: ["Verified contract on a block explorer", "Contract audit report"],
    lookFor: [
      "The contract address on each network, matched to the issuer's own list.",
      "The admin, minter and pauser addresses, and whether each one is a multisig.",
      "The upgrade path, any time delay, and the date and commit the audit covers.",
    ],
    reject: [
      "The contract source is not verified.",
      "The audit covers an earlier implementation.",
      "The token on this network is a bridged version from another party.",
    ],
    rules: [],
  },
  {
    key: "liquidity",
    label: "Liquidity",
    question: (name) =>
      `What amount of ${name} can be sold today near par, on which venues, and what happens if the largest venue closes?`,
    maxAge: 7,
    minPublishers: 2,
    sources: ["Order book or pool depth reading", "Second venue reading"],
    lookFor: [
      "The depth within a stated distance from par, with the time of the reading.",
      "The share held by the largest venue and the largest liquidity provider.",
      "The lowest traded price in the last stress event, and the time to recover.",
    ],
    reject: [
      "The figure is trading volume or pool value. Neither one is depth.",
      "Both readings use the same underlying data feed.",
      "The size you need is larger than the size measured.",
    ],
    rules: [],
  },
  {
    key: "custody",
    label: "Holder rights",
    question: (name) =>
      `What claim does a holder of ${name} have on the reserve if the issuer or its custodian fails?`,
    maxAge: 90,
    minPublishers: 1,
    sources: ["Token terms or holder agreement"],
    lookFor: [
      "The words that give the holder a claim, and the entity the claim is against.",
      "Whether the reserve is held apart from the issuer's own assets, and under which law.",
      "The named custodians and banks, and the largest share held by one of them.",
    ],
    reject: [
      "The terms call the reserve segregated but name no legal basis.",
      "Holders rank as general creditors and your question assumes priority.",
      "The terms changed after the date of your reading.",
    ],
    rules: [
      {
        ...MICA,
        text: "EU e-money token holders have a claim against the issuer.",
      },
    ],
  },
]);
const byKey = new Map(LANES.map((lane) => [lane.key, lane]));

export const STATES = Object.freeze({
  none: { label: "Not started", tone: "quiet" },
  missing: { label: "Evidence needed", tone: "warn" },
  contradicted: { label: "Contradicted", tone: "bad" },
  ready: { label: "Ready to sign", tone: "info" },
  current: { label: "Signed off", tone: "good" },
  due: { label: "Review due", tone: "warn" },
  held: { label: "On hold", tone: "warn" },
  reopened: { label: "Reopened", tone: "warn" },
  archived: { label: "Archived", tone: "quiet" },
});
// The order in which open work on one issuer is worth doing.
const URGENCY = [
  "contradicted",
  "reopened",
  "due",
  "ready",
  "missing",
  "held",
  "none",
];

const nameKey = (name) =>
  name.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
const today = () => new Date().toISOString().slice(0, 10);
const plural = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** The lane of a kit case, or null for any other case. */
export function kitCase(item) {
  const match = /^kit\.([0-9a-f]{8})\.([a-z]+)$/.exec(item?.id ?? "");
  const lane = match && byKey.get(match[2]);
  const suffix = lane && ` · ${lane.label}`;
  if (!lane || !item.title.endsWith(suffix)) return null;
  const name = item.title.slice(0, -suffix.length);
  return name.trim() ? { reviewId: match[1], lane, name } : null;
}

function reviews(cases) {
  const found = new Map();
  for (const item of cases) {
    const kit = kitCase(item);
    if (!kit) continue;
    if (!found.has(kit.reviewId))
      found.set(kit.reviewId, { name: kit.name, items: new Map() });
    found.get(kit.reviewId).items.set(kit.lane.key, item);
  }
  return found;
}

/** The casebook as it stood at the end of a UTC day. */
export function bookOn(book, day) {
  const later = book.events.findIndex((event) => event.at.slice(0, 10) > day);
  return later < 0 ? book : { ...book, events: book.events.slice(0, later) };
}

// A link target that keeps its exact address when the file is rendered.
const linkOf = (url) =>
  `<${url.replace(/[<>\s\\]/g, (character) => encodeURIComponent(character))}>`;
const hostOf = (url) => new URL(url).hostname.replace(/^www\./, "");

// The last two labels of a host are a cautious guess at its owner. It asks for
// a name when it groups two hosts that are in fact separate, such as x.co.uk.
const siteOf = (host) => host.split(".").slice(-2).join(".");

// Pages on one site do not count as two publishers just because the user left
// the names blank. Two hosts on one site can pass when the user names both
// publishers. One host never can, because the journal needs two hosts.
function requirePublishers(lane, choice, hosts) {
  if (choice.minPublishers < 2) return;
  const own = hosts.find((host, i) => hosts.indexOf(host) !== i);
  if (own)
    throw Error(
      `${lane.label}: two sources are on ${own}. Use a page from a separate publisher on a different site, or change Sources required to 1 source.`,
    );
  const seen = new Map();
  choice.sources.forEach((source, i) => {
    const site = siteOf(hosts[i]);
    const named = Boolean(source.publisher.trim());
    if (seen.has(site) && !(named && seen.get(site)))
      throw Error(
        `${lane.label}: these sources are on one site, ${site}. Use a page from a separate publisher, or name the publisher of each source.`,
      );
    seen.set(site, named);
  });
}

function laneCommand(reviewId, name, choice, common) {
  const lane = byKey.get(choice.key);
  const hosts = [];
  const sources = choice.sources.map((source, i) => {
    const url = source.url.trim();
    let host;
    try {
      host = hostOf(sourceURL({ url }).href);
    } catch (error) {
      throw Error(`${lane.label}, source ${i + 1}: ${error.message}`);
    }
    hosts.push(host);
    return {
      id: `${lane.key}-${i + 1}`,
      title: source.title.trim() || lane.sources[i] || `Source ${i + 1}`,
      // A blank publisher takes the host name, a fact the user can check.
      publisher: source.publisher.trim() || host,
      url,
    };
  });
  requirePublishers(lane, choice, hosts);
  return {
    type: "open",
    caseId: `kit.${reviewId}.${lane.key}`,
    actor: common.actor,
    owner: common.owner,
    due: common.due,
    title: `${name} · ${lane.label}`,
    question: lane.question(name),
    maxAge: choice.maxAge,
    minPublishers: choice.minPublishers,
    sources,
  };
}

/** Open the chosen lanes in one step. Nothing is saved when one is invalid. */
export function openReview(book, review, at = new Date().toISOString()) {
  const name = review.name.replace(/\s+/gu, " ").trim();
  if (!name || name.length > MAX_NAME)
    throw Error(`Enter an issuer or token name of up to ${MAX_NAME} characters.`);
  if (!/^[0-9a-f]{8}$/.test(review.reviewId))
    throw Error("The review reference is invalid. Reload the page.");
  const keys = review.lanes.map((lane) => lane.key);
  if (!keys.length) throw Error("Choose at least one question to start.");
  if (new Set(keys).size !== keys.length || keys.some((key) => !byKey.has(key)))
    throw Error("Choose each question once from the list.");
  const known = reviews(replay(book));
  const existing = known.get(review.reviewId);
  if (existing && existing.name !== name)
    throw Error("These questions belong to a review with a different name.");
  if (!existing)
    for (const other of known.values())
      if (nameKey(other.name) === nameKey(name))
        throw Error(
          `A review of ${other.name} is on the board. Add questions to that review.`,
        );
  for (const key of keys)
    if (existing?.items.has(key))
      throw Error(`${byKey.get(key).label} is already open for ${name}.`);
  const commands = review.lanes.map((choice) => {
    const command = laneCommand(review.reviewId, name, choice, review);
    // Name the lane in a refusal. The user can have six forms open at once.
    try {
      appendCommands(book, [command], at);
    } catch (error) {
      throw Error(`${byKey.get(choice.key).label}: ${error.message}`);
    }
    return command;
  });
  return appendCommands(book, commands, at);
}

// A contradiction stays one after it ages or its page goes offline. Only a new
// passage from that source can answer it.
const isAgainst = (row) => row.latest?.stance === "contradicts";
const conditionOf = (row) => (isAgainst(row) ? "contradicts" : row.condition);

function cellState(item, result, on) {
  if (item.archived) return "archived";
  if (result.status === "current") return item.due <= on ? "due" : "current";
  if (result.status === "held") return "held";
  if (result.coverage.some(isAgainst)) return "contradicted";
  if (result.status === "reopened") return "reopened";
  return result.blockers.length ? "missing" : "ready";
}

const CONDITIONS = [
  ["missing", "not read"],
  ["stale", "out of date"],
  ["contradicts", "against"],
  ["unclear", "unclear"],
  ["access-failed", "not reachable"],
];

function cellDetail(item, result, state) {
  const count = (condition) =>
    result.coverage.filter((row) => conditionOf(row) === condition).length;
  const parts = [
    `${count("supports")} of ${plural(result.coverage.length, "source")} in support`,
  ];
  for (const [condition, words] of CONDITIONS)
    if (count(condition)) parts.push(`${count(condition)} ${words}`);
  const issues = item.issues.filter((issue) => !issue.resolution).length;
  if (issues) parts.push(plural(issues, "open escalation"));
  if (state === "reopened" && !result.blockers.length)
    parts.push("sign again");
  return parts.join(", ");
}

function cell(lane, item, on) {
  if (!item)
    return { lane: lane.key, label: lane.label, state: "none", detail: "" };
  const result = assess(item, on);
  const state = cellState(item, result, on);
  // The last day on which every supporting observation is inside its window.
  const validUntil =
    result.status === "current"
      ? new Date(
          Math.min(
            ...result.coverage.map((row) => Date.parse(row.latest.observed)),
          ) +
            item.maxAge * DAY,
        )
          .toISOString()
          .slice(0, 10)
      : null;
  return {
    lane: lane.key,
    label: lane.label,
    state,
    detail: cellDetail(item, result, state),
    caseId: item.id,
    owner: item.owner,
    due: item.due,
    validUntil,
    blockers: result.blockers,
  };
}

/** One row for each issuer and one cell for each question, on a given day. */
export function issuerBoard(book, on = today()) {
  return [...reviews(replay(book))]
    .map(([reviewId, { name, items }]) => {
      const cells = LANES.map((lane) => cell(lane, items.get(lane.key), on));
      const next =
        URGENCY.map((state) => cells.find((c) => c.state === state)).find(
          Boolean,
        ) ?? null;
      return {
        reviewId,
        name,
        cells,
        next,
        signedOff: cells.filter((c) => c.state === "current").length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A Markdown record of one review that a colleague can check line by line. */
export function issuerSummary(book, reviewId, on = today()) {
  const row = issuerBoard(book, on).find((entry) => entry.reviewId === reviewId);
  if (!row) throw Error("Choose an issuer review from the board.");
  const items = reviews(replay(book)).get(reviewId).items;
  const lines = [
    `# Issuer review: ${mdInline(row.name)}`,
    "",
    `Status on ${showDay(on)} (UTC). ${row.signedOff} of ${LANES.length} questions signed off.`,
    "",
    "This file reports the state of the review. It gives no verdict on the issuer. Reviewer names are self-reported.",
  ];
  for (const c of row.cells) {
    lines.push("", `## ${c.label}: ${STATES[c.state].label}`, "");
    const item = items.get(c.lane);
    if (!item) {
      lines.push("- No case is open for this question.");
      continue;
    }
    lines.push(
      `- Question: ${mdInline(item.question)}`,
      `- Case: ${mdInline(item.id)}, owner ${mdInline(item.owner)}, review due ${showDay(item.due)}`,
      `- Requirement: ${item.minPublishers === 1 ? "1 publisher" : `${item.minPublishers} separate publishers`}, evidence no older than ${plural(item.maxAge, "day")}`,
    );
    if (c.validUntil)
      lines.push(`- Evidence in date until ${showDay(c.validUntil)}`);
    for (const { source, latest, condition } of assess(item, on).coverage) {
      lines.push(
        `- Source: ${mdInline(source.title)}, ${mdInline(source.publisher)}, ${linkOf(source.url)}`,
        latest
          ? `  - ${mdInline(condition === latest.stance ? condition : `${latest.stance} (${condition})`)}, observed ${showDay(latest.observed)} at ${mdInline(latest.locator)}, recorded by ${mdInline(latest.actor)}`
          : "  - No observation recorded",
      );
      if (latest) lines.push(`  - Excerpt: ${mdInline(latest.excerpt)}`);
    }
    if (c.blockers.length)
      for (const blocker of c.blockers)
        lines.push(`- Open: ${mdInline(blocker)}`);
    const decision = item.decisions.at(-1);
    lines.push(
      decision
        ? `- Last decision: ${mdInline(decision.disposition)} by ${mdInline(decision.actor)} on ${showDay(decision.at)}. ${mdInline(decision.reason)}`
        : "- Last decision: none recorded",
    );
    if (decision)
      lines.push(
        `- Decision digest (SHA-256): ${exportDecision(book, item.id, decision.seq).decisionHash}`,
      );
  }
  return lines.join("\n") + "\n";
}
