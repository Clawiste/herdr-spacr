import { branchNameProblem } from "./branch-name.js";
import { pullTracking, sameTracking } from "./github.js";
import { fail, ok } from "./result.js";

/**
 * How a pull request's branch is set up, the way `gh pr checkout` does it
 * (cli/cli pkg/cmd/pr/checkout), but without checking anything out.
 *
 * @typedef {object} PullPlan
 * @property {string} branch  The local branch.
 * @property {boolean} exists  The local branch is there already, following the pull request.
 * @property {["fetch", string, string, "--no-tags"]} fetch  The arguments of the `git fetch` that brings its commits: the remote
 *   second, then what is fetched into what.
 * @property {string | null} start  The remote-tracking ref the fetch fills, which the branch is made from or moved to; null when the fetch brings the commits into the branch itself.
 * @property {import("./github.js").Tracking & { fork: boolean }} tracking  What the branch follows; `fork`: it is pushed to the fork too.
 */

/**
 * A pull request from the repo itself, or from a fork the clone has a remote
 * for, gets the branch of its head branch's name, following that remote. One
 * from any other fork is fetched from the pull request's ref on the repo's
 * remote into a branch named after its head branch, or `<owner>/<head
 * branch>` when that is the base repo's default branch. A local branch of the
 * name that follows something else is never touched: the branch is
 * `<owner>/<head branch>` then. One that follows nothing is the branch of a
 * pull request from the repo itself.
 *
 * @param {import("./github.js").PullHead} pull
 * @param {import("./github.js").GitHubRepo} github
 * @param {string | null} defaultBranch  The base repo's default branch on GitHub; only a fork's needs it.
 * @param {(branch: string) => import("./github.js").Tracking | null | undefined} local  What a local branch follows: undefined when there is no such branch, null when it follows nothing.
 * @returns {import("./result.js").Result<PullPlan, { kind: "bad-branch-name", name: string, problem: string } | { kind: "branch-taken", names: string[] }>}
 *   Fails when the branch it would take is not a name git takes, or when every name it may take is taken.
 */
export function planPull(pull, github, defaultBranch, local) {
  const tracking = pullTracking(pull, github);
  const start =
    Object.hasOwn(github.remotes, tracking.remote) && tracking.merge === `refs/heads/${pull.head}`
      ? `refs/remotes/${tracking.remote}/${pull.head}`
      : null;
  const prefixed = `${pull.headOwner ?? github.owner}/${pull.head}`;
  const names = start === null && pull.head === defaultBranch ? [prefixed] : [pull.head, prefixed];
  for (const branch of names) {
    const follows = local(branch);
    if (follows === undefined || (follows === null ? !pull.fork : sameTracking(follows, tracking, github.remotes))) {
      const problem = branchNameProblem(branch);
      if (problem !== null) {
        return fail({ kind: "bad-branch-name", name: branch, problem });
      }
      /** @type {PullPlan["fetch"]} */
      const fetch =
        start === null
          ? ["fetch", github.remote, `refs/pull/${String(pull.number)}/head:refs/heads/${branch}`, "--no-tags"]
          : ["fetch", tracking.remote, `+refs/heads/${pull.head}:${start}`, "--no-tags"];
      return ok({ branch, exists: follows !== undefined, fetch, start, tracking });
    }
  }
  return fail({ kind: "branch-taken", names });
}
