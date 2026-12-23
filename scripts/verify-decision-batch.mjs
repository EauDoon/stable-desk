import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { inspectDecision, MAX_DECISION_BYTES, parseDecisionPacket } from "../src/decision-packet.js";
import { parseUnambiguousJSON } from "../src/dispute.js";
import { readBoundedUtf8 } from "./read-bounded.mjs";

const FORMAT = "stable-desk-decision-batch/1";
const LIMIT = 32 * 1024;
const MAX_DECISIONS = 20;
const exact = (value, keys) =>
  value !== null && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));

function checkedManifest(text) {
  const manifest = parseUnambiguousJSON(text);
  if (!exact(manifest, ["format", "decisions"]) || manifest.format !== FORMAT ||
      !Array.isArray(manifest.decisions) || manifest.decisions.length < 1 ||
      manifest.decisions.length > MAX_DECISIONS)
    throw Error("Expected 1 to 20 decisions in a version 1 manifest.");
  const ids = new Set();
  return manifest.decisions.map((row, index) => {
    if (!exact(row, ["id", "packet", "expected"]) ||
        typeof row.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(row.id) ||
        ids.has(row.id) ||
        typeof row.expected !== "string" || !/^[a-f\d]{64}$/i.test(row.expected) ||
        typeof row.packet !== "string" || row.packet.length > 240 ||
        row.packet.split("/").some((part) =>
          !part || part === "." || part === ".." || /[\\:\x00-\x1f\x7f]/.test(part)))
      throw Error(`Entry ${index + 1} needs a unique ID, a relative packet path and a 64-character expected SHA-256.`);
    ids.add(row.id);
    return { ...row, expected: row.expected.toLowerCase() };
  });
}

export async function verifyDecisionBatch(manifestPath, local) {
  let entries, folder;
  try {
    folder = await realpath(dirname(resolve(manifestPath)));
    entries = checkedManifest(await readBoundedUtf8(manifestPath, LIMIT));
  } catch {
    // A JSON parser may include raw input in errors. Do not echo it to logs.
    throw Error("Invalid decision batch manifest. Check its format, size and entries.");
  }
  const results = [];
  for (const { id, packet, expected } of entries) {
    let raw;
    try {
      const path = await realpath(resolve(folder, packet));
      const inside = relative(folder, path);
      if (!inside || isAbsolute(inside) || inside === ".." || inside.startsWith(".." + sep))
        throw Error("Packet is outside the review folder.");
      raw = await readBoundedUtf8(path, MAX_DECISION_BYTES);
    } catch {
      results.push({ id, status: "unreadable", expected });
      continue;
    }
    try {
      const decision = parseDecisionPacket(raw);
      const observed = decision.decisionHash;
      const row = { id, status: observed === expected ? "matched" : "mismatch", expected, observed };
      if (local) row.relation = inspectDecision(decision, local).comparison.relation;
      results.push(row);
    } catch {
      results.push({ id, status: "invalid", expected });
    }
  }
  return {
    format: "stable-desk-decision-batch-receipt/1",
    passed: results.every(({ status }) => status === "matched"),
    results,
  };
}
