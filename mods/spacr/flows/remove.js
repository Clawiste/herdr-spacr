import { COMMIT_FORMAT, parseCommits } from "../core/git.js";
import { fail, ok } from "../core/result.js";
import { closeSpace, git, stepRunner } from "./host.js";
import { readChanges } from "./load.js";

const LISTED_COMMITS = 10;
// Run by git in each submodule: its path, and a commit of its own that is on no remote and is not the one the repo above pins.
const SUBMODULE_PROBE = 'printf "%s\\t%s\\n" "$sm_path" "$(git rev-list -n1 --all --not --remotes "$sha1")"';

/** @typedef {"close" | "remove" | "branch"} RemoveStep */

/** @typedef {import("./host.js").StepFailure<RemoveStep>} RemoveFailure */

/** @typedef {{ total: number, commits: import("../core/git.js").Commit[] }} CommitList  How many there are, and the newest few. */

/**
 * What removing a checkout would lose.
 *
 * @typedef {object} RemoveChecks
 * @property {import("../core/git.js").Changes} changes
 * @property {CommitList} unpushed  Its commits that are on no remote.
 * @property {CommitList} unmerged  Its commits that the default branch lacks, or that keep `git branch -d` from deleting the branch: lost when the branch is deleted too.
 * @property {string[]} submodules  The submodules checked out in it; git removes a checkout that has any only when forced.
 * @property {string[]} unpushedSubmodules  Those with commits of their own on no remote.
 * @property {import("../core/worktrunk.js").Hook[]} unapproved  The repo's own commands the engine would run that the person has not approved; until they are, it removes nothing.
 * @property {import("../core/worktrunk.js").Hook[]} hooks  The repo's own commands the engine runs while it removes, which the person approved.
 */

/**
 * @typedef {object} RemoveRequest
 * @property {import("../core/git.js").Repo} repo
 * @property {{ path: string, branch: string | null }} checkout
 * @property {string[]} spaces  Every space that shows the checkout; all are closed first.
 * @property {boolean} gone  An earlier try already took the checkout away: only its branch is left to delete.
 * @property {boolean} force Throw away what is not committed. Only for a loss the person has confirmed.
 * @property {"keep" | "delete" | "delete-unmerged"} branch  `delete` leaves a branch with unmerged commits alone; `delete-unmerged` is only for a loss the person has confirmed.
 */

/**
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {string} cwd
 * @param {string[]} range  The revisions, as `git rev-list` takes them.
 * @returns {Promise<import("../core/result.js").Result<CommitList, import("./host.js").Failure>>}
 */
async function listCommits(host, repo, cwd, range) {
  const count = await git(host, repo, cwd, ["rev-list", "--count", ...range]);
  if (!count.ok) {
    return count;
  }
  const log = await git(host, repo, cwd, ["log", "-n", String(LISTED_COMMITS), COMMIT_FORMAT, ...range]);
  return log.ok ? ok({ total: Number(count.value), commits: parseCommits(log.value) }) : log;
}

/**
 * Reads what removing a checkout would lose, before the person is asked.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("./git-engine.js").Engine} engine
 * @param {import("../core/git.js").Repo} repo
 * @param {import("../core/git.js").Checkout} checkout
 * @returns {Promise<import("../core/result.js").Result<RemoveChecks, import("./host.js").Failure>>}
 */
export async function readRemoveChecks(host, engine, repo, checkout) {
  const hooks = await engine.hooks(host, repo, "remove");
  if (!hooks.ok) {
    return hooks;
  }
  /** @type {RemoveChecks} */
  const checks = {
    changes: { changed: 0, untracked: 0 },
    unpushed: { total: 0, commits: [] },
    unmerged: { total: 0, commits: [] },
    submodules: [],
    unpushedSubmodules: [],
    unapproved: hooks.value.unapproved,
    hooks: hooks.value.approved,
  };
  if (!checkout.missing) {
    const changes = await readChanges(host, repo, checkout.path);
    if (!changes.ok) {
      return changes;
    }
    checks.changes = changes.value;
    const probed = await git(host, repo, checkout.path, ["submodule", "--quiet", "foreach", "--recursive", SUBMODULE_PROBE]);
    if (!probed.ok) {
      return probed;
    }
    for (const line of probed.value.split("\n")) {
      const [path = "", local] = line.split("\t");
      if (path !== "") {
        checks.submodules.push(path);
        checks.unpushedSubmodules.push(...(local === "" ? [] : [path]));
      }
    }
  }
  if (checkout.branch !== null || !checkout.missing) {
    const [cwd, tip] = checkout.branch === null ? [checkout.path, "HEAD"] : [repo.main, `refs/heads/${checkout.branch}`];
    const unpushed = await listCommits(host, repo, cwd, [tip, "--not", "--remotes"]);
    if (!unpushed.ok) {
      return unpushed;
    }
    checks.unpushed = unpushed.value;
  }
  if (checkout.branch !== null) {
    const tip = `refs/heads/${checkout.branch}`;
    const followed = await git(host, repo, repo.main, ["for-each-ref", "--format=%(upstream)%09%(upstream:track)", tip]);
    if (!followed.ok) {
      return followed;
    }
    const [upstream = "", track = ""] = followed.value.trim().split("\t");
    // `git branch -d` deletes a branch only when it is merged into the branch it follows or, when it follows none
    // or that one is gone, into what is checked out where git runs.
    const judge = upstream === "" || track === "[gone]" ? "HEAD" : upstream;
    const args = ["merge-base", "--all", repo.defaultBranch ?? "HEAD", judge];
    const shared = await host.exec("git", args, { cwd: repo.main, machine: repo.machine });
    // Exit 1 is git's "no commit in common": then every commit of the branch is missing from one of the two.
    if (shared.kind !== "exited" || shared.code > 1) {
      return fail({ kind: "program", invocation: { program: "git", args, machine: repo.machine }, outcome: shared });
    }
    const inBoth = shared.stdout.split("\n").flatMap((commit) => (commit === "" ? [] : [`^${commit}`]));
    const unmerged = await listCommits(host, repo, repo.main, [tip, ...inBoth]);
    if (!unmerged.ok) {
      return unmerged;
    }
    checks.unmerged = unmerged.value;
  }
  return ok(checks);
}

/**
 * Closes every space on a checkout, removes the checkout, and deletes its
 * branch when asked to. The repo's main checkout is never removed.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("./git-engine.js").Engine} engine
 * @param {RemoveRequest} request
 * @param {(step: RemoveStep, done: RemoveStep[]) => void} onStep  Told each step as it starts, and the ones that finished before it.
 * @param {() => boolean} stopped  Asked before each step; true ends the work there.
 * @returns {Promise<import("../core/result.js").Result<null, RemoveFailure>>}
 */
export async function removeSpace(host, engine, { repo, checkout, spaces, gone, force, branch }, onStep, stopped) {
  if (checkout.path === repo.main) {
    return fail({ step: "remove", done: [], failure: { kind: "main-checkout" } });
  }
  const run = stepRunner(onStep, stopped);

  if (spaces.length > 0 && !gone) {
    const closed = await run("close", async () => {
      for (const space of spaces) {
        const shut = await closeSpace(host, space);
        if (!shut.ok) {
          return shut;
        }
      }
      return ok(null);
    });
    if (!closed.ok) {
      return closed;
    }
  }

  if (!gone) {
    const removed = await run("remove", () => engine.remove(host, repo, checkout, force));
    if (!removed.ok) {
      return removed;
    }
  }

  if (branch !== "keep" && checkout.branch !== null) {
    const args = ["branch", branch === "delete" ? "-d" : "-D", "--", checkout.branch];
    const deleted = await run("branch", () => git(host, repo, repo.main, args));
    if (!deleted.ok) {
      return deleted;
    }
  }
  return ok(null);
}
