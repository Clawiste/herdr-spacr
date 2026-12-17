import { isRecord } from "./config.js";

/**
 * A command a repo's own worktrunk config runs, which worktrunk runs only once
 * the person has approved it in a terminal.
 *
 * @typedef {{ phase: string, command: string }} Hook
 */

/** The hooks worktrunk runs while it makes a checkout, and while it removes one (https://worktrunk.dev/hook/). */
const HOOK_PHASES = {
  create: ["pre-switch", "post-switch", "pre-start", "post-start"],
  remove: ["pre-remove", "post-remove"],
};

/**
 * @param {string} text
 * @returns {string}  The text as a string literal of worktrunk's templates, which are Jinja's: in single quotes, with each backslash and single quote escaped.
 */
export function templateString(text) {
  return `'${text.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
}

/**
 * @param {string} stdout  What `wt switch --format=json` printed.
 * @returns {string | null}  The checkout's path; null when that is not what it printed.
 */
export function parseSwitched(stdout) {
  /** @type {unknown} */
  let switched;
  try {
    switched = JSON.parse(stdout);
  } catch {
    return null;
  }
  return isRecord(switched) && typeof switched["path"] === "string" && switched["path"] !== "" ? switched["path"] : null;
}

/**
 * @param {string} stdout  What `wt config approvals list --format=json` printed.
 * @param {"create" | "remove"} operation
 * @returns {{ approved: Hook[], unapproved: Hook[] } | null}  The repo's own commands that worktrunk would run for the operation, those the person approved and those they have not; null when that is not what it printed.
 */
export function parseHooks(stdout, operation) {
  /** @type {unknown} */
  let listed;
  try {
    listed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isRecord(listed) || !Array.isArray(listed["commands"])) {
    return null;
  }
  /** @type {unknown[]} */
  const commands = listed["commands"];
  /** @type {{ approved: Hook[], unapproved: Hook[] }} */
  const hooks = { approved: [], unapproved: [] };
  for (const each of commands) {
    if (
      !isRecord(each) ||
      typeof each["phase"] !== "string" ||
      typeof each["template"] !== "string" ||
      typeof each["approved"] !== "boolean"
    ) {
      return null;
    }
    if (HOOK_PHASES[operation].includes(each["phase"])) {
      hooks[each["approved"] ? "approved" : "unapproved"].push({ phase: each["phase"], command: each["template"] });
    }
  }
  return hooks;
}
