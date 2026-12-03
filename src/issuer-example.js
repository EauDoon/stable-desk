// These two training cases use the ordinary case, capture and decision records.
// Freeze document dates on first open, including when replaying a received case.
import {
  append,
  appendCommands,
  assess,
  eventTime,
  replay,
} from "./casebook.js";

export const examples = [
  {
    key: "current",
    id: "example-cedar-quay-current",
    label: "Current-evidence example",
  },
  {
    key: "stale",
    id: "example-cedar-quay-stale",
    label: "Stale-evidence example",
  },
];

const sources = [
  {
    id: "issuer-statement",
    title: "Issuer operating statement",
    publisher: "Cedar Quay Example Office",
    url: "https://cedar-quay.example/statement",
  },
  {
    id: "review-memo",
    title: "Independent review memo",
    publisher: "Quayside Example Review",
    url: "https://quayside-review.example/memo",
  },
];
const passages = [
  {
    locator: "Section 1 · review process",
    excerpt:
      "The fictional issuer records a two-person check before updating its operating statement.",
  },
  {
    locator: "Section 2 · sample check",
    excerpt:
      "The fictional reviewer observed both sign-offs in the example operating register.",
  },
];
const owner = "Example case editor";
const utcOffset = (day, days) =>
  new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);

function intake(example, day) {
  return {
    type: "open",
    caseId: example.id,
    actor: owner,
    owner,
    title: "Cedar Quay USD · " + example.label,
    question:
      "Does current evidence from both required fictional documents support the two-person check?",
    due: utcOffset(day, 30),
    maxAge: 30,
    minPublishers: 2,
    sources,
  };
}

export function issuerExample(book, id) {
  const example = examples.find((entry) => entry.id === id);
  if (!example) return null;
  const first = book.events.find((event) => event.command.caseId === id);
  if (!first) return null;
  const day = eventTime(first).slice(0, 10);
  const { sources: expectedSources, ...expected } = intake(example, day);
  const actual = first.command;
  if (
    !Object.entries(expected).every(([k, v]) => actual[k] === v) ||
    actual.sources.length !== expectedSources.length ||
    !expectedSources.every((s, i) =>
      Object.entries(s).every(([k, v]) => actual.sources[i][k] === v),
    )
  )
    return null;
  const documents = sources.map((source, i) => ({
    source,
    ...passages[i],
    observed: utcOffset(
      day,
      i === 0 ? -1 : example.key === "current" ? -2 : -31,
    ),
  }));
  return { ...example, day, documents };
}

export function openIssuerExample(book, key, at = new Date().toISOString()) {
  const example = examples.find((entry) => entry.key === key);
  if (!example) throw Error("Choose a listed issuer example.");
  if (issuerExample(book, example.id)) return book;
  if (book.events.some((event) => event.command.caseId === example.id))
    throw Error(
      "A different case already uses this example ID. Its history has been preserved.",
    );
  return append(book, intake(example, at.slice(0, 10)), at);
}

export function recordIssuerEvidence(
  book,
  id,
  selection,
  at = new Date().toISOString(),
) {
  const example = issuerExample(book, id);
  if (
    !example ||
    !selection.length ||
    selection.some((s) => !example.documents.some((doc) => doc.source.id === s))
  )
    throw Error("Select at least one of this example’s documents.");
  const item = replay(book).find((c) => c.id === id);
  if (item.archived) throw Error("This case is archived.");
  const commands = [];
  for (const doc of example.documents.filter((entry) =>
    selection.includes(entry.source.id),
  )) {
    if (!item.sources.some((s) => s.id === doc.source.id))
      throw Error(
        "A selected document was replaced. Review the case record for its successor.",
      );
    if (item.captures.some((c) => c.sourceId === doc.source.id)) continue;
    commands.push({
      type: "capture",
      caseId: id,
      actor: "Example evidence editor",
      sourceId: doc.source.id,
      observed: doc.observed,
      locator: doc.locator,
      excerpt: doc.excerpt,
      stance: "supports",
    });
  }
  return commands.length ? appendCommands(book, commands, at) : book;
}

// Apply the ordinary decision checks before treating a matching submission as
// a retry. Prior-format journals remain readable, including repeated old rows.
export function saveIssuerDecision(
  book,
  command,
  at = new Date().toISOString(),
) {
  if (command.type !== "decide" || !issuerExample(book, command.caseId))
    throw Error("Choose an open issuer example before recording a decision.");
  const item = replay(book).find((c) => c.id === command.caseId);
  const previous = item.decisions.at(-1);
  const candidate = append(book, command, at);
  if (
    previous &&
    previous.seq >= item.lastBasis &&
    previous.disposition === command.disposition &&
    previous.reason === command.reason &&
    previous.actor === command.actor &&
    JSON.stringify(previous.blockers) ===
      JSON.stringify(assess(item, at.slice(0, 10)).blockers)
  )
    return book;
  return candidate;
}
