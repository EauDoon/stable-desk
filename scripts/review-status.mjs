// Report issuer reviews from an exported casebook. The exit code lets a
// scheduled job stop when a sign-off lapses.
import { parseArgs } from "node:util";
import { readBoundedUtf8 } from "./read-bounded.mjs";
import { MAX_BYTES, validateBook } from "../src/casebook.js";
import { bookOn, issuerBoard, issuerSummary, STATES } from "../src/issuer-kit.js";

const usage = `Usage: node scripts/review-status.mjs CASEBOOK.json [--on YYYY-MM-DD] [--format json|md] [--started]

Reports each issuer review in a downloaded casebook backup.

  --on <day>       report the casebook as it stood at the end of this UTC
                   day (default today)
  --format <type>  json (default) or md
  --started        check only the questions that are open

Exit code 0: every checked question is signed off and in date.
Exit code 1: a question needs work, or the file has no issuer review.
Exit code 2: the command or the file is not valid.`;

function options(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      on: { type: "string", default: new Date().toISOString().slice(0, 10) },
      format: { type: "string", default: "json" },
      started: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) return values;
  if (positionals.length !== 1) throw Error("Give one casebook file.");
  const day = new Date(`${values.on}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || !day.toISOString().startsWith(`${values.on}T`))
    throw Error("Give --on a real day as YYYY-MM-DD.");
  if (!["json", "md"].includes(values.format))
    throw Error("Use --format json or --format md.");
  return { ...values, file: positionals[0] };
}

try {
  const choice = options(process.argv.slice(2));
  if (choice.help) console.log(usage);
  else {
    const book = bookOn(
      validateBook(await readBoundedUtf8(choice.file, MAX_BYTES)),
      choice.on,
    );
    const board = issuerBoard(book, choice.on);
    const checked = board.flatMap((row) =>
      row.cells.filter(
        (cell) =>
          !choice.started || !["none", "archived"].includes(cell.state),
      ),
    );
    const passed =
      checked.length > 0 && checked.every((cell) => cell.state === "current");
    if (choice.format === "md")
      console.log(
        board.length
          ? board
              .map((row) => issuerSummary(book, row.reviewId, choice.on))
              .join("\n")
          : "No issuer review in this casebook.",
      );
    else
      console.log(
        JSON.stringify(
          {
            on: choice.on,
            passed,
            reviews: board.map((row) => ({
              reviewId: row.reviewId,
              name: row.name,
              signedOff: row.signedOff,
              questions: row.cells.map((cell) => ({
                ...cell,
                status: STATES[cell.state].label,
              })),
            })),
          },
          null,
          2,
        ),
      );
    if (!passed) process.exitCode = 1;
  }
} catch (error) {
  console.error(`${error.message}\n\n${usage}`);
  process.exitCode = 2;
}
