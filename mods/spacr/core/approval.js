import { createHash } from "crypto";
import { isRecord, utf8Length } from "./config.js";

/**
 * A repo file the person approved: the file on its machine, and the content
 * approved, by its SHA-256 and in full, to show what changed since.
 *
 * @typedef {object} Approval
 * @property {string | null} machine  null for this computer.
 * @property {string} path
 * @property {string} sha256  Of the file's text as spacr read it, which is what it parses and runs.
 * @property {number} approvedAt  In milliseconds.
 * @property {string} text
 */

const VERSION = 1;
// The app reads at most 1 MiB of a file; the newest approvals are kept up to half that.
const KEPT_BYTES = 512 * 1024;
const MOST_LINE_PAIRS_COMPARED = 1_000_000;

/**
 * @param {string} text
 * @returns {string}  Its SHA-256, in hex.
 */
export function fingerprint(text) {
  const digest = createHash("sha256").update(text).digest("hex");
  return typeof digest === "string" ? digest : digest.toString("hex");
}

/**
 * @param {string | null} text  The approvals file; null when there is none.
 * @returns {Approval[]}  Newest first. Entries that are not what spacr writes are left out.
 */
export function parseApprovals(text) {
  /** @type {unknown} */
  let root;
  try {
    root = text === null ? null : JSON.parse(text);
  } catch {
    return [];
  }
  /** @type {unknown} */
  const list = isRecord(root) && root["version"] === VERSION ? root["approvals"] : null;
  if (!Array.isArray(list)) {
    return [];
  }
  /** @type {unknown[]} */
  const entries = list;
  return entries.flatMap((entry) => {
    if (!isRecord(entry)) {
      return [];
    }
    const { machine, path, sha256, text: approved } = entry;
    const approvedAt = typeof entry["approved_at"] === "string" ? Date.parse(entry["approved_at"]) : Number.NaN;
    return typeof machine === "string" &&
      typeof path === "string" &&
      typeof sha256 === "string" &&
      typeof approved === "string" &&
      !Number.isNaN(approvedAt)
      ? [{ machine: machine === "" ? null : machine, path, sha256, approvedAt, text: approved }]
      : [];
  });
}

/**
 * @param {Approval[]} approvals
 * @param {string | null} machine
 * @param {string} path
 * @returns {Approval | null}  The latest approval of the file.
 */
export function approvalOf(approvals, machine, path) {
  return approvals.find((approval) => approval.machine === machine && approval.path === path) ?? null;
}

/**
 * @param {Approval[]} approvals
 * @param {Approval} approval
 * @returns {string}  The approvals file with the approval first, in place of any earlier one of the same file; the oldest are dropped to keep it small.
 */
export function approvalsText(approvals, approval) {
  const entries = [];
  let bytes = 0;
  for (const { machine, path, sha256, approvedAt, text } of [
    approval,
    ...approvals.filter((other) => other.machine !== approval.machine || other.path !== approval.path),
  ]) {
    const entry = { machine: machine ?? "", path, sha256, approved_at: new Date(approvedAt).toISOString(), text };
    bytes += utf8Length(JSON.stringify(entry));
    if (entries.length > 0 && bytes > KEPT_BYTES) {
      break;
    }
    entries.push(entry);
  }
  return `${JSON.stringify({ version: VERSION, approvals: entries }, null, 2)}\n`;
}

/**
 * @param {string} before
 * @param {string} after
 * @returns {boolean[]}  For each line of `after`, whether it is not one of `before`'s lines kept in order.
 */
export function changedLines(before, after) {
  const old = before.split("\n");
  const now = after.split("\n");
  let start = 0;
  while (start < old.length && start < now.length && old[start] === now[start]) {
    start += 1;
  }
  let end = 0;
  while (end < old.length - start && end < now.length - start && old.at(-1 - end) === now.at(-1 - end)) {
    end += 1;
  }
  const oldMiddle = old.slice(start, old.length - end);
  const nowMiddle = now.slice(start, now.length - end);
  const marks = now.map(() => false);
  if (oldMiddle.length * nowMiddle.length > MOST_LINE_PAIRS_COMPARED) {
    nowMiddle.forEach((_line, index) => {
      marks[start + index] = true;
    });
    return marks;
  }
  const width = nowMiddle.length + 1;
  /** @param {number} i @param {number} j */
  const at = (i, j) => i * width + j;
  const longestCommonFrom = new Uint32Array((oldMiddle.length + 1) * width);
  for (let i = oldMiddle.length - 1; i >= 0; i -= 1) {
    for (let j = nowMiddle.length - 1; j >= 0; j -= 1) {
      longestCommonFrom[at(i, j)] =
        oldMiddle[i] === nowMiddle[j]
          ? (longestCommonFrom[at(i + 1, j + 1)] ?? 0) + 1
          : Math.max(longestCommonFrom[at(i + 1, j)] ?? 0, longestCommonFrom[at(i, j + 1)] ?? 0);
    }
  }
  let i = 0;
  let j = 0;
  while (j < nowMiddle.length) {
    if (i < oldMiddle.length && oldMiddle[i] === nowMiddle[j]) {
      i += 1;
      j += 1;
    } else if (i < oldMiddle.length && (longestCommonFrom[at(i + 1, j)] ?? 0) >= (longestCommonFrom[at(i, j + 1)] ?? 0)) {
      i += 1;
    } else {
      marks[start + j] = true;
      j += 1;
    }
  }
  return marks;
}
