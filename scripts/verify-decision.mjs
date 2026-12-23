// This verifier reads bounded local files. It never imports a case.
import { parseArgs } from "node:util";
import { readBoundedUtf8 } from "./read-bounded.mjs";
import { verifyDecisionBatch } from "./verify-decision-batch.mjs";
import { MAX_BYTES, validateBook } from "../src/casebook.js";
import {
  inspectDecision,
  matchDecisionPin,
  MAX_DECISION_BYTES,
  parseDecisionPacket,
} from "../src/decision-packet.js";
const usage =
  `Usage: node scripts/verify-decision.mjs PACKET.json [--expect SHA256] [--against WORKSPACE.json]
       node scripts/verify-decision.mjs --batch MANIFEST.json [--against WORKSPACE.json]`;
function parseCli(args) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        expect: { type: "string" },
        against: { type: "string" },
        batch: { type: "string" },
      },
    });
  } catch (error) {
    return { error: error.message };
  }
  if (parsed.values.help) return { help: true };
  if (parsed.values.batch !== undefined) {
    if (!parsed.values.batch.trim() || parsed.positionals.length ||
        parsed.values.expect !== undefined)
      return { error: "Use --batch MANIFEST.json with an optional --against WORKSPACE.json." };
    return { batch: parsed.values.batch, against: parsed.values.against };
  }
  if (parsed.positionals.length !== 1)
    return { error: "Give exactly one decision packet." };
  return { file: parsed.positionals[0], values: parsed.values };
}

const cli = parseCli(process.argv.slice(2));
if (cli.help) console.log(usage);
else if (cli.error) {
  console.error(`${cli.error}
${usage}`);
  process.exitCode = 2;
} else {
  try {
    if (cli.batch !== undefined) {
      const local = cli.against === undefined
        ? undefined
        : validateBook(await readBoundedUtf8(cli.against, MAX_BYTES));
      const receipt = await verifyDecisionBatch(cli.batch, local);
      console.log(JSON.stringify(receipt, null, 2));
      if (!receipt.passed) process.exitCode = 1;
    } else {
      console.log(JSON.stringify(await singleDecision(cli), null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

async function singleDecision({ file, values }) {
  const packet = parseDecisionPacket(
    await readBoundedUtf8(file, MAX_DECISION_BYTES),
  );
  if (values.expect !== undefined && !matchDecisionPin(packet.decisionHash, values.expect))
    throw Error("Expected decision SHA-256 does not match the verified packet.");
  const local = values.against === undefined
    ? undefined
    : validateBook(await readBoundedUtf8(values.against, MAX_BYTES));
  return {
    selfConsistent: true,
    pin: values.expect === undefined ? "not supplied" : "matched",
    ...inspectDecision(packet, local),
  };
}
