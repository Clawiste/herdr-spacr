import { branchNameProblem } from "../core/branch-name.js";
import { WORKTREES_ARGS, parseWorktrees } from "../core/git.js";
import {
  ACCOUNTS_ARGS,
  AUTH_ARGS,
  CONFIG_ARGS,
  DETAIL_FIELDS,
  LIST_FIELDS,
  PERMISSION_FIELDS,
  PULL_FIELDS,
  parseAccounts,
  parseDefaultBranch,
  parsePermission,
  parsePullDetails,
  parsePullHead,
  parsePullList,
  parseRemoteConfig,
  pickAccount,
  signInAs,
} from "../core/github.js";
import { planPull } from "../core/pull-plan.js";
import { fail, ok } from "../core/result.js";
import { git, succeeded } from "./host.js";

const GH_TIMEOUT_MS = 60_000;
const FETCH_TIMEOUT_MS = 120_000;
const LIST_ARGS = { mine: ["--author", "@me"], review: ["--search", "review-requested:@me"], all: [] };
/**
 * Runs gh with the arguments after `$1` as the account `$1`, whose token is made and used in this shell alone.
 * It stops when gh gives no token: going on would run gh as the active account, without a word.
 */
const GH_AS_ACCOUNT = 'GH_TOKEN=$(gh auth token --hostname github.com --user "$1") || exit; export GH_TOKEN; shift; exec gh "$@"';

/**
 * @template T
 * @param {import("./host.js").FlowHost} host
 * @param {string | null} machine
 * @param {string | null} account  The account gh runs as; null for its active one.
 * @param {string[]} args
 * @param {(stdout: string) => T | null} parse
 * @returns {Promise<import("../core/result.js").Result<T, import("./host.js").Failure>>}  What gh printed, read; a failure when gh failed or printed something else.
 */
async function gh(host, machine, account, args, parse) {
  const invocation = account === null ? { program: "gh", args, machine } : { program: "gh", args, machine, account };
  const options = { cwd: null, machine, timeout: GH_TIMEOUT_MS };
  const printed = succeeded(
    invocation,
    await (account === null ? host.exec("gh", args, options) : host.exec("sh", ["-c", GH_AS_ACCOUNT, "sh", account, ...args], options)),
  );
  if (!printed.ok) {
    return printed;
  }
  const value = parse(printed.value);
  return value === null ? fail({ kind: "unreadable-output", invocation, stdout: printed.value }) : ok(value);
}

/** @param {import("../core/github.js").GitHubRepo} github */
function repoArgs(github) {
  return ["-R", `${github.owner}/${github.name}`];
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {{ machine: string | null, main: string }} repo
 * @returns {Promise<import("../core/result.js").Result<ReturnType<typeof parseRemoteConfig>, import("./host.js").Failure>>}
 *   The repo on GitHub and what its local branches follow.
 */
export async function readRemoteConfig(host, { machine, main }) {
  const read = await host.exec("git", CONFIG_ARGS, { cwd: main, machine });
  // Exit 1 is git's "no such key": a repo with no remote and no branch that follows one.
  if (read.kind === "exited" && read.code === 1 && read.stdout === "") {
    return ok(parseRemoteConfig(""));
  }
  const config = succeeded({ program: "git", args: CONFIG_ARGS, machine }, read);
  return config.ok ? ok(parseRemoteConfig(config.value)) : config;
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {string | null} machine
 * @returns {Promise<import("../core/result.js").Result<{ kind: "on", accounts: import("../core/github.js").SignedIn | null } | { kind: "missing" } | { kind: "signed-out", code: number | null }, import("./host.js").Failure>>}
 *   Whether the GitHub CLI on the machine is there and signed in to github.com, and as whom; `accounts` is null for a gh
 *   too old to say.
 */
async function signedIn(host, machine) {
  const listed = await host.exec("gh", ACCOUNTS_ARGS, { cwd: null, machine, timeout: GH_TIMEOUT_MS });
  if (listed.kind === "exited" && listed.code === 0) {
    const invocation = { program: "gh", args: ACCOUNTS_ARGS, machine };
    const accounts = parseAccounts(listed.stdout);
    if (accounts === null) {
      return fail({ kind: "unreadable-output", invocation, stdout: listed.stdout });
    }
    if (accounts.usable.length > 0) {
      return ok({ kind: "on", accounts });
    }
    return accounts.timedOut
      ? fail({ kind: "program", invocation, outcome: { kind: "not-run", reason: "timeout" } })
      : ok({ kind: "signed-out", code: null });
  }
  // A gh that exits with an error here is older than 2.81, which has no `--json` for this; it is asked as before.
  const args = listed.kind === "exited" ? AUTH_ARGS : ACCOUNTS_ARGS;
  const outcome = listed.kind === "exited" ? await host.exec("gh", args, { cwd: null, machine, timeout: GH_TIMEOUT_MS }) : listed;
  if (outcome.kind === "exited") {
    return ok(outcome.code === 0 ? { kind: "on", accounts: null } : { kind: "signed-out", code: outcome.code });
  }
  // Run in the home folder, which is there: a program that cannot start is not installed.
  return outcome.reason === "not-started"
    ? ok({ kind: "missing" })
    : fail({ kind: "program", invocation: { program: "gh", args, machine }, outcome });
}

/**
 * Reads the repo's open pull requests in every scope, with the GitHub CLI on
 * the repo's machine, or on this computer when the one there is missing or
 * not signed in. When gh is signed in to several accounts, it runs as the one
 * with the most access to the repo, or as the one it ran as before.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/github.js").GitHubRepo} github
 * @param {string | null} machine  The repo's machine.
 * @param {number} limit  How many pull requests to read per scope.
 * @param {{ via: string | null, account: string } | null} remembered  The machine gh ran on and the account it ran as last time;
 *   null to choose the account again.
 * @returns {Promise<import("../core/result.js").Result<import("../core/github.js").PullsRead, import("./host.js").Failure>>}
 */
export async function loadPulls(host, github, machine, limit, remembered) {
  const there = await signedIn(host, machine);
  if (!there.ok) {
    return there;
  }
  let via = machine;
  let signed = there.value;
  if (signed.kind !== "on" && machine !== null) {
    const here = await signedIn(host, null);
    if (here.ok && here.value.kind === "on") {
      via = null;
      signed = here.value;
    }
  }
  if (signed.kind !== "on") {
    return ok({
      status: "off",
      off: signed.kind === "missing" ? { reason: "missing", machine } : { reason: "signed-out", machine, code: signed.code },
    });
  }
  const { accounts } = signed;
  /** @type {string | null} */
  let account = null;
  if (accounts !== null && !accounts.environment && accounts.usable.length > 1) {
    if (remembered?.via === via && accounts.usable.includes(remembered.account)) {
      account = remembered.account;
    } else {
      const probes = await Promise.all(
        accounts.usable.map(async (login) => ({
          login,
          probe: await gh(host, via, login, ["repo", "view", ...repoArgs(github).slice(1), "--json", PERMISSION_FIELDS], parsePermission),
        })),
      );
      account = pickAccount(new Map(probes.map(({ login, probe }) => [login, probe.ok ? probe.value : null])), accounts.active, github);
      const shown = probes.find(({ login }) => login === accounts.active) ?? probes[0];
      if (account === null && shown !== undefined && !shown.probe.ok) {
        return shown.probe;
      }
    }
  }
  /** @param {import("../core/github.js").Scope} scope */
  const list = (scope) =>
    gh(
      host,
      via,
      account,
      ["pr", "list", ...repoArgs(github), "--state", "open", "--limit", String(limit), ...LIST_ARGS[scope], "--json", LIST_FIELDS],
      parsePullList,
    );
  const [mine, review, all] = await Promise.all([list("mine"), list("review"), list("all")]);
  if (!mine.ok) {
    return mine;
  }
  if (!review.ok) {
    return review;
  }
  if (!all.ok) {
    return all;
  }
  /** @param {import("../core/github.js").PullRequest[]} read */
  const numbered = (read) => ({ numbers: read.map((pull) => pull.number), full: read.length >= limit });
  const pulls = new Map([...mine.value, ...review.value, ...all.value].map((pull) => [pull.number, pull]));
  return ok({
    status: "on",
    via,
    account,
    lists: { mine: numbered(mine.value), review: numbered(review.value), all: numbered(all.value) },
    pulls: [...pulls.values()],
  });
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/github.js").GitHubRepo} github
 * @param {string | null} via  The machine gh runs on.
 * @param {string | null} account  The account gh runs as; null for its active one.
 * @param {number} number
 */
export function readPullDetails(host, github, via, account, number) {
  return gh(host, via, account, ["pr", "view", String(number), ...repoArgs(github), "--json", DETAIL_FIELDS], parsePullDetails);
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {string} branch  A local branch.
 * @param {string} source  Where the pull request's commits are now.
 * @param {number} number
 * @returns {Promise<import("../core/result.js").Result<string, import("./host.js").Failure>>}
 *   Fails with `pull-diverged` when the branch has commits the pull request does not, so moving it would lose them.
 */
async function movesForward(host, repo, branch, source, number) {
  const args = ["merge-base", "--is-ancestor", `refs/heads/${branch}`, source];
  const checked = await host.exec("git", args, { cwd: repo.main, machine: repo.machine });
  // Exit 1 is git's "not an ancestor".
  return checked.kind === "exited" && checked.code === 1
    ? fail({ kind: "pull-diverged", branch, number })
    : succeeded({ program: "git", args, machine: repo.machine }, checked);
}

/**
 * How a pull request's branch is to be set up, read before anything is changed.
 *
 * @typedef {object} PullSetup
 * @property {import("../core/github.js").PullHead} head
 * @property {import("../core/github.js").GitHubRepo} github
 * @property {import("../core/pull-plan.js").PullPlan} plan
 * @property {boolean} checkedOut  Its branch is checked out already, and may hold work under way: nothing is fetched or moved.
 * @property {string | null} account  The account git signs in to GitHub as to fetch it; null when git signs in as it would.
 */

/**
 * Reads what setting up a pull request's branch takes, changing nothing.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {{ number: number, github: import("../core/github.js").GitHubRepo, via: string | null, account: string | null }} pull
 *   `via`: the machine gh runs on. `account`: the account gh runs as, and git fetches as when gh runs on the repo's machine.
 * @returns {Promise<import("../core/result.js").Result<PullSetup, import("./host.js").Failure>>}
 */
export async function readPull(host, repo, { number, github, via, account }) {
  const head = await gh(host, via, account, ["pr", "view", String(number), ...repoArgs(github), "--json", PULL_FIELDS], parsePullHead);
  if (!head.ok) {
    return head;
  }
  const problem = branchNameProblem(head.value.head);
  if (problem !== null) {
    return fail({ kind: "bad-branch-name", name: head.value.head, problem });
  }
  const defaultBranch = head.value.fork
    ? await gh(host, via, account, ["repo", "view", ...repoArgs(github).slice(1), "--json", "defaultBranchRef"], parseDefaultBranch)
    : ok(null);
  if (!defaultBranch.ok) {
    return defaultBranch;
  }
  const [refs, config, listed] = await Promise.all([
    git(host, repo, repo.main, ["for-each-ref", "--format=%(refname)", "refs/heads"]),
    readRemoteConfig(host, repo),
    git(host, repo, repo.main, WORKTREES_ARGS),
  ]);
  if (!refs.ok) {
    return refs;
  }
  if (!config.ok) {
    return config;
  }
  if (!listed.ok) {
    return listed;
  }
  const local = new Set(refs.value.split("\n").map((ref) => ref.slice("refs/heads/".length)));
  const planned = planPull(head.value, github, defaultBranch.value, (branch) =>
    local.has(branch) ? (config.value.tracking.get(branch) ?? null) : undefined,
  );
  if (!planned.ok) {
    return planned;
  }
  const { branch, exists } = planned.value;
  return ok({
    head: head.value,
    github,
    plan: planned.value,
    checkedOut: exists && parseWorktrees(listed.value)?.checkouts.some((checkout) => checkout.branch === branch) === true,
    account: via === repo.machine ? account : null,
  });
}

/**
 * Sets up a pull request's branch as `gh pr checkout` would, without
 * checking it out: fetches its commits into a local branch and makes the
 * branch follow where they come from. A local branch set up for it before is
 * moved forward to the pull request's latest commits, unless it is checked
 * out. It can be run again after it stopped part-way.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {PullSetup} setup
 * @returns {Promise<import("../core/result.js").Result<string, import("./host.js").Failure>>}  The local branch.
 */
export async function preparePull(host, repo, { head: { number }, github, plan, checkedOut, account }) {
  const { branch, exists, fetch, start, tracking } = plan;
  if (checkedOut) {
    return ok(branch);
  }
  if (start === null && exists) {
    const args = ["fetch", github.remote, `refs/pull/${String(number)}/head`, "--no-tags"];
    const pulled = await git(host, repo, repo.main, args, FETCH_TIMEOUT_MS, signInAs(account, github.remotes, github.remote));
    if (!pulled.ok) {
      return pulled;
    }
    const movable = await movesForward(host, repo, branch, "FETCH_HEAD", number);
    if (!movable.ok) {
      return movable;
    }
  } else if (start === null) {
    // Written before the fetch makes the branch, so a fetch cut short leaves no branch that follows nothing.
    const settings = [
      ["remote", tracking.remote],
      ...(tracking.fork ? [["pushRemote", tracking.remote]] : [["pushRemote", github.remote]]),
      ["merge", tracking.merge],
    ];
    for (const [key = "", value = ""] of settings) {
      const set = await git(host, repo, repo.main, ["config", `branch.${branch}.${key}`, value]);
      if (!set.ok) {
        return set;
      }
    }
  }
  const [, from] = fetch;
  const fetched = await git(host, repo, repo.main, fetch, FETCH_TIMEOUT_MS, signInAs(account, github.remotes, from));
  if (!fetched.ok) {
    return fetched;
  }
  if (start === null) {
    return ok(branch);
  }
  if (!exists) {
    const made = await git(host, repo, repo.main, ["branch", "--track", branch, start]);
    return made.ok ? ok(branch) : made;
  }
  const forward = await movesForward(host, repo, branch, start, number);
  if (!forward.ok) {
    return forward;
  }
  const moved = await git(host, repo, repo.main, ["fetch", ".", `${start}:refs/heads/${branch}`]);
  return moved.ok ? ok(branch) : moved;
}
