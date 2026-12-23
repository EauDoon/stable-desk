// IndexedDB serializes read/write transactions across every tab on the origin.
// Compare and append in a single transaction. Failed writes leave the prior
// journal intact; a stale reader must explicitly reload before retrying.
import {
  append,
  emptyBook,
  serializeBook,
  transferDuties,
  validateBook,
} from "./casebook.js";

import {
  issuerExample,
  openIssuerExample,
  recordIssuerEvidence,
  saveIssuerDecision,
} from "./issuer-example.js";
import { openReview } from "./issuer-kit.js";
import { fileNotice } from "./source-notice.js";
import { reconcileCase, recordDispute } from "./case-package.js";

const DB = "stable-desk-source-casebook";
const TABLE = "journals";
const KEY = "active";
function connect() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
async function access(update) {
  const db = await connect();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(TABLE, update ? "readwrite" : "readonly");
      const store = tx.objectStore(TABLE);
      const get = store.get(KEY);
      let result, failure;
      get.onsuccess = () => {
        try {
          const book =
            get.result === undefined ? emptyBook() : validateBook(get.result);
          result = update ? update(book) : book;
          if (update && result !== book) store.put(serializeBook(result), KEY);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(
          failure ??
            tx.error ??
            new Error("Casebook transaction was interrupted."),
        );
    });
  } finally {
    db.close();
  }
}
const tip = (book) => book.events.at(-1)?.hash ?? null;
function compare(current, expected) {
  if (
    tip(current) !== tip(expected) ||
    current.events.length !== expected.events.length
  )
    throw new Error(
      "The saved casebook changed. Reload the latest journal before retrying.",
    );
}
export const readBook = () => access();
export function saveCommand(expected, command) {
  return access((current) => {
    compare(current, expected);
    return command.type === "decide" && issuerExample(current, command.caseId)
      ? saveIssuerDecision(current, command)
      : append(current, command);
  });
}
// Both journals have already passed replay. Compare their ordered histories
// in the preview and again against the saved journal inside the transaction.
export function restorePlan(current, incoming) {
  const local = current.events;
  const backup = incoming.events;
  let shared = 0;
  while (shared < local.length && shared < backup.length &&
         local[shared].hash === backup[shared].hash) shared++;
  if (shared < local.length) {
    const reason = shared === backup.length
      ? `This backup ends before local event #${shared + 1}.`
      : `The histories differ at event #${shared + 1}.`;
    return { allowed: false, message: reason + " Use an empty browser profile to inspect this backup." };
  }
  const added = backup.length - shared;
  return {
    allowed: true,
    message: added
      ? `Restore will add ${added} new event${added === 1 ? "" : "s"}. Existing events stay unchanged.`
      : "These journals match. There are no new events to restore.",
  };
}

export function restoreBook(expected, replacement) {
  return access((current) => {
    compare(current, expected);
    const incoming = validateBook(serializeBook(replacement));
    const plan = restorePlan(current, incoming);
    if (!plan.allowed) throw new Error(plan.message);
    return incoming;
  });
}

export function importCase(expected, pack) {
  return access((current) => {
    compare(current, expected);
    return reconcileCase(current, pack);
  });
}

export function registerDispute(expected, pack, review) {
  return access((current) => {
    compare(current, expected);
    return recordDispute(current, pack, review);
  });
}

export function saveNotice(expected, notice, selected, details) {
  return access((current) => {
    compare(current, expected);
    return fileNotice(current, notice, selected, details);
  });
}

export function saveDutyHandoff(expected, fromOwner, pins, details) {
  return access((current) => {
    compare(current, expected);
    return transferDuties(current, fromOwner, pins, details);
  });
}

export function startIssuerExample(expected, key) {
  return access((current) => {
    compare(current, expected);
    return openIssuerExample(current, key);
  });
}

export function captureIssuerExample(expected, id, selection) {
  return access((current) => {
    compare(current, expected);
    return recordIssuerEvidence(current, id, selection);
  });
}

export function startReview(expected, review) {
  return access((current) => {
    compare(current, expected);
    return openReview(current, review);
  });
}
