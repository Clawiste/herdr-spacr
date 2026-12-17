import { fail, ok } from "../core/result.js";
import { checkoutPath, worktreesDirectory } from "../core/worktrees.js";
import { git, homeFolder, succeeded } from "./host.js";

export const WORKTREE_TIMEOUT_MS = 600_000;
/** Prints `$1` with the symlinks in the part of it that exists resolved; the rest may not be made yet. */
export const REAL_PATH =
  'p=$1; t=; while [ -n "$p" ] && [ ! -d "$p" ]; do t=/${p##*/}$t; p=${p%/*}; done; r=$(cd "${p:-/}" && pwd -P) && printf %s "${t:+${r%/}}${t:-$r}"';
/**
 * Each repo's worktrees directory as it was last worked out.
 *
 * @type {Map<string, string>}
 */
const directories = new Map();

/**
 * An engine only puts a checkout on disk and takes it away. Everything around
 * it (fetching, the space, the layout, focus, deleting a branch) is the same
 * for every engine and lives in the flows.
 *
 * @typedef {object} Engine
 * @property {(host: import("./host.js").FlowHost, repo: import("../core/git.js").Repo, branch: string, remembered: boolean) => Promise<import("../core/result.js").Result<string, import("./host.js").Failure>>} plannedPath
 *   Where a checkout of the branch goes. `remembered`: work it out as last time, if there was one, for a preview that asks on every letter of a new name.
 * @property {(host: import("./host.js").FlowHost, repo: import("../core/git.js").Repo, request: { branch: string, newFrom: string | null, path: string }) => Promise<import("../core/result.js").Result<{ path: string }, import("./host.js").Failure>>} create
 *   `newFrom`: the branch does not exist yet and starts there. `path`: where the plan put it.
 * @property {(host: import("./host.js").FlowHost, repo: import("../core/git.js").Repo, target: { path: string, branch: string | null }, force: boolean) => Promise<import("../core/result.js").Result<null, import("./host.js").Failure>>} remove
 *   Never deletes the branch. `force` throws away what is not committed.
 * @property {(host: import("./host.js").FlowHost, repo: import("../core/git.js").Repo, operation: "create" | "remove") => Promise<import("../core/result.js").Result<{ approved: import("../core/worktrunk.js").Hook[], unapproved: import("../core/worktrunk.js").Hook[] }, import("./host.js").Failure>>} hooks
 *   The repo's own commands the engine would run for the operation: those the person approved, and those they have not, which the engine runs none of without.
 */

/**
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {boolean} remembered  Take the directory worked out last time, if there is one: for the preview, which asks on every letter of a new name. Making a checkout reads the app's setting again.
 * @returns {Promise<import("../core/result.js").Result<string, import("./host.js").Failure>>}  The app's own worktrees directory, as a full path on the repo's machine, with each symlink on the way resolved, as git lists the checkouts in it.
 */
async function worktreesFolder(host, repo, remembered) {
  const key = JSON.stringify([repo.machine, repo.main]);
  const known = remembered ? directories.get(key) : undefined;
  if (known !== undefined) {
    return ok(known);
  }
  const settings = await host.readAppFile("settings.json");
  if (!settings.ok) {
    return settings;
  }
  const setting = worktreesDirectory(settings.value);
  if (!setting.ok) {
    return fail({ kind: "setting", ...setting.error });
  }
  let directory = setting.value;
  if (directory.startsWith("~")) {
    const home = await homeFolder(host, repo.machine);
    if (!home.ok) {
      return home;
    }
    directory = home.value + directory.slice(1);
  }
  const args = ["-c", REAL_PATH, "sh", directory];
  const real = succeeded({ program: "sh", args, machine: repo.machine }, await host.exec("sh", args, { cwd: null, machine: repo.machine }));
  if (real.ok) {
    directories.set(key, real.value);
  }
  return real;
}

/**
 * Plain `git worktree`, into the app's own worktrees directory.
 *
 * @type {Engine}
 */
export const gitEngine = {
  async plannedPath(host, repo, branch, remembered) {
    const folder = await worktreesFolder(host, repo, remembered);
    return folder.ok ? ok(checkoutPath(folder.value, repo.name, branch)) : folder;
  },

  async create(host, repo, { branch, newFrom, path: planned }) {
    const args = newFrom === null ? ["worktree", "add", planned, branch] : ["worktree", "add", "-b", branch, planned, newFrom];
    const added = await git(host, repo, repo.main, args, WORKTREE_TIMEOUT_MS);
    if (!added.ok) {
      return added;
    }
    // Git lists a checkout by its real path, which is not the planned one when a folder on the way is a symlink.
    const top = await git(host, repo, planned, ["rev-parse", "--show-toplevel"]);
    return top.ok ? ok({ path: top.value.replace(/\n$/, "") }) : top;
  },

  async remove(host, repo, { path }, force) {
    const removed = await git(host, repo, repo.main, ["worktree", "remove", ...(force ? ["--force"] : []), path], WORKTREE_TIMEOUT_MS);
    return removed.ok ? ok(null) : removed;
  },

  hooks() {
    return Promise.resolve(ok({ approved: [], unapproved: [] }));
  },
};
