// Verify a case handoff and optionally compare it with an exported recipient journal.
import { readBoundedUtf8 } from "./read-bounded.mjs";
import { MAX_BYTES, validateBook } from "../src/casebook.js";
import {
  inspectCase,
  MAX_PACKAGE_BYTES,
  parseCasePackage,
  previewCase,
} from "../src/case-package.js";
const args = process.argv.slice(2);
const usage =
  "Usage: node scripts/verify-case.mjs CASE.json [--against WORKSPACE.json]";
if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
  console.log(usage);
} else if (
  ![1, 3].includes(args.length) ||
  args[0].startsWith("-") ||
  (args.length === 3 && (args[1] !== "--against" || args[2].startsWith("-")))
) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    const pack = parseCasePackage(
      await readBoundedUtf8(args[0], MAX_PACKAGE_BYTES),
    );
    const report = { verified: true, ...inspectCase(pack) };
    if (args.length === 3) {
      const local = validateBook(await readBoundedUtf8(args[2], MAX_BYTES));
      report.comparison = previewCase(local, pack);
    }
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
