import { approvalOf, approvalsText, fingerprint, parseApprovals } from "../core/approval.js";
import { parseConfig } from "../core/config.js";
import { ok } from "../core/result.js";

export const CONFIG_FILE = "spacr/config.json";
const APPROVALS_FILE = "spacr/approvals.json";
const REPO_FILE = ".spacr.json";

/**
 * A repo's .spacr.json as it was read, and the person's latest approval of it.
 *
 * @typedef {object} RepoFile
 * @property {string} path
 * @property {string | null} machine  The repo's machine.
 * @property {string} text
 * @property {string} sha256
 * @property {import("../core/approval.js").Approval | null} approval  Of this text, or of an earlier one when the file has changed since.
 */

/**
 * @typedef {object} ConfigRead
 * @property {import("../core/config.js").Config} config
 * @property {import("../core/config.js").ConfigProblem[]} problems  Including a file that could not be read.
 * @property {RepoFile | null} repoFile  null when the repo has none, or it was skipped.
 */

/**
 * @param {RepoFile} file
 * @returns {boolean}  Whether the person approved the file as it is now.
 */
export function approved(file) {
  return file.approval?.sha256 === file.sha256;
}

/**
 * Reads the person's config.json and, unless it is skipped, the repo's
 * .spacr.json on the repo's machine, with whether that is approved. A file
 * that cannot be read is a problem, and spacr goes on without it.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {{ machine: string | null, main: string, name?: string }} repo  Without a name when the folder is no repo.
 * @param {boolean} withRepoFile
 * @returns {Promise<ConfigRead>}
 */
export async function readConfig(host, { machine, main, name }, withRepoFile) {
  const path = `${main}/${REPO_FILE}`;
  const [user, repo, approvals] = await Promise.all([
    host.readAppFile(CONFIG_FILE),
    withRepoFile ? host.readFile(path, machine) : Promise.resolve(ok(null)),
    host.readAppFile(APPROVALS_FILE),
  ]);
  /** @type {import("../core/config.js").ConfigProblem[]} */
  const unread = [];
  if (!user.ok) {
    unread.push({
      file: "user",
      place: "",
      problem: "could not be read",
      fix: "make it a plain JSON text file of at most 1 MiB, or remove it; until then spacr uses its built-in settings",
    });
  }
  if (!repo.ok) {
    unread.push({
      file: "repo",
      place: "",
      problem: `could not be read${machine === null ? "" : ` on ${machine}`}`,
      fix: "make it a plain JSON text file, or remove it; until then spacr skips it",
    });
  }
  const userText = user.ok ? user.value : null;
  const repoText = repo.ok ? repo.value : null;
  const { config, problems } = parseConfig(userText, repoText, name === undefined ? null : { repo: name, machine });
  return {
    config,
    problems: [...unread, ...problems],
    repoFile:
      repoText === null
        ? null
        : {
            path,
            machine,
            text: repoText,
            sha256: fingerprint(repoText),
            approval: approvalOf(parseApprovals(approvals.ok ? approvals.value : null), machine, path),
          },
  };
}

/**
 * Remembers that the person approved the repo file as it was read.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {RepoFile} file
 * @param {number} now  In milliseconds.
 * @returns {Promise<import("../core/result.js").Result<RepoFile, import("./host.js").Failure>>}  The file, approved.
 */
export async function approve(host, file, now) {
  const before = await host.readAppFile(APPROVALS_FILE);
  if (!before.ok) {
    return before;
  }
  const { path, machine, text, sha256 } = file;
  const approval = { machine, path, sha256, approvedAt: now, text };
  const written = await host.writeAppFile(APPROVALS_FILE, approvalsText(parseApprovals(before.value), approval), before.value);
  return written.ok ? ok({ ...file, approval }) : written;
}
