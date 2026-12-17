import { WORKTREES_ARGS, parseWorktrees } from "../core/git.js";
import { fail, ok } from "../core/result.js";
import { parseFound } from "../core/repos.js";
import { git, homeFolder, succeeded } from "./host.js";

const SCAN_TIMEOUT_MS = 60_000;
/**
 * Prints, each ended by a NUL, the `.git` or `.bare` folder of every repo
 * under the roots given after the depth, each root with its symlinks resolved,
 * as git names a repo. A repo's own folders are not searched. A root that is
 * not there, and a folder under one that cannot be read, are left out rather
 * than failing the rest. A `find` that cannot run the search at all, tried
 * first on `/` alone, fails it with exit code 2 and what `find` said.
 */
const FIND_REPOS =
  'd=$1; shift; s() { find "$1" -maxdepth "$2" -type d \\( -exec test -d {}/.git \\; -prune -exec printf "%s/.git\\000" {} \\; -o -exec test -d {}/.bare \\; -prune -exec printf "%s/.bare\\000" {} \\; \\); }; e=$(s / 0 2>&1 >/dev/null) || { printf "%s\\n" "$e" >&2; exit 2; }; for r do r=$(cd "$r" 2>/dev/null && pwd -P) || continue; s "$r" "$d" 2>/dev/null; done; exit 0';

/**
 * Finds the repos under a machine's root folders.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {string | null} machine
 * @param {string[]} roots  Full paths, or `~` and paths under it.
 * @param {number} depth  How many folders deep under a root a repo may be.
 * @returns {Promise<import("../core/result.js").Result<string[], import("./host.js").Failure>>}  Each repo's folder.
 */
export async function findRepos(host, machine, roots, depth) {
  let folders = roots;
  if (roots.some((root) => root.startsWith("~"))) {
    const home = await homeFolder(host, machine);
    if (!home.ok) {
      return home;
    }
    folders = roots.map((root) => (root.startsWith("~") ? home.value + root.slice(1) : root));
  }
  const args = ["-c", FIND_REPOS, "sh", String(depth), ...folders];
  const found = succeeded({ program: "sh", args, machine }, await host.exec("sh", args, { cwd: null, machine, timeout: SCAN_TIMEOUT_MS }));
  return found.ok ? ok(parseFound(found.value)) : found;
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {string | null} machine
 * @param {string} folder  A folder a space was made in.
 * @returns {Promise<import("../core/result.js").Result<string, import("./host.js").Failure>>}  The main checkout of the repo the folder is in.
 */
export async function repoOfFolder(host, machine, folder) {
  const listed = await git(host, { machine }, folder, WORKTREES_ARGS);
  if (!listed.ok) {
    return listed;
  }
  const repo = parseWorktrees(listed.value);
  return repo === null
    ? fail({ kind: "unreadable-output", invocation: { program: "git", args: WORKTREES_ARGS, machine }, stdout: listed.value })
    : ok(repo.main);
}
