// This verifier reads bounded local files. It never imports a case.
import { parseArgs } from "node:util";
import { readBoundedUtf8 } from "./read-bounded.mjs";
import { MAX_BYTES, validateBook } from "../src/casebook.js";
import {
  inspectDecision,
  matchDecisionPin,
  MAX_DECISION_BYTES,
  parseDecisionPacket,
} from "../src/decision-packet.js";
const usage =
  "Usage: node scripts/verify-decision.mjs PACKET.json [--expect SHA256] [--against WORKSPACE.json]";
try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      expect: { type: "string" },
      against: { type: "string" },
    },
  });
  if (values.help) console.log(usage);
  else if (positionals.length !== 1) {
    console.error(usage);
    process.exitCode = 2;
  } else {
    const packet = parseDecisionPacket(
      await readBoundedUtf8(positionals[0], MAX_DECISION_BYTES),
    );
    if (
      values.expect !== undefined &&
      !matchDecisionPin(packet.decisionHash, values.expect)
    )
      throw Error(
        "Expected decision SHA-256 does not match the verified packet.",
      );
    const local =
      values.against === undefined
        ? undefined
        : validateBook(await readBoundedUtf8(values.against, MAX_BYTES));
    console.log(
      JSON.stringify(
        {
          selfConsistent: true,
          pin: values.expect === undefined ? "not supplied" : "matched",
          ...inspectDecision(packet, local),
        },
        null,
        2,
      ),
    );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
