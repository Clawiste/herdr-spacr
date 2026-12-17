import {
  BRANCHES_ARGS,
  CHANGES_ARGS,
  COMMIT_FORMAT,
  NOT_A_REPOSITORY,
  REMOTES_ARGS,
  WORKTREES_ARGS,
  parseBranches,
  parseChanges,
  parseCommits,
  parseWorktrees,
} from "../core/git.js";
import { signInAs } from "../core/github.js";
import { ok } from "../core/result.js";
import { git, succeeded } from "./host.js";
import { readPullDetails, readRemoteConfig } from "./pulls.js";

const FETCH_TIMEOUT_MS = 120_000;
const SPACE_COMMITS = 5;
const BRANCH_COMMITS = 10;

/**
 * What the preview shows beside a row: a branch's recent history, where a
 * new branch's checkout will go, or a pull request's description and checks.
 *
 * @typedef {{ kind: "history", commits: import("../core/git.js").Commit[], ahead: number | null, behind: number | null, unpushed: number | null }
 *   | { kind: "planned", path: string | null }
 *   | { kind: "pull", body: string, checks: import("../core/github.js").Check[] }} Details
 *   `ahead` and `behind` compare with the repo's default branch and are null when it has none; `unpushed` is null for a branch without a checkout.
 */

/**
 * @typedef {{ kind: "checkout", path: string }
 *   | { kind: "branch", ref: string }
 *   | { kind: "new", branch: string }
 *   | { kind: "pull", number: number, github: import("../core/github.js").GitHubRepo, via: string | null, account: string | null }} DetailsOf
 *   `via`: the machine gh runs on. `account`: the account it runs as; null for its active one.
 */

/**
 * Reads the repo a folder belongs to: its checkouts and its branches, local
 * and remote.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {string} folder
 * @param {string | null} machine
 * @returns {Promise<import("../core/result.js").Result<import("../core/git.js").Repo | null, import("./host.js").Failure>>}  null when the folder is not in a git repository.
 */
export async function loadRepo(host, folder, machine) {
  const listed = await host.exec("git", WORKTREES_ARGS, { cwd: folder, machine });
  if (listed.kind === "exited" && listed.code !== 0 && listed.stderr.includes(NOT_A_REPOSITORY)) {
    return ok(null);
  }
  const worktrees = succeeded({ program: "git", args: WORKTREES_ARGS, machine }, listed);
  if (!worktrees.ok) {
    return worktrees;
  }
  const repo = parseWorktrees(worktrees.value);
  if (repo === null) {
    return ok(null);
  }
  const [refs, remotes, config] = await Promise.all([
    git(host, { machine }, repo.main, BRANCHES_ARGS),
    git(host, { machine }, repo.main, REMOTES_ARGS),
    readRemoteConfig(host, { machine, main: repo.main }),
  ]);
  if (!refs.ok) {
    return refs;
  }
  if (!remotes.ok) {
    return remotes;
  }
  if (!config.ok) {
    return config;
  }
  const { branches, defaultBranch } = parseBranches(
    refs.value,
    remotes.value.split("\n").filter((name) => name !== ""),
    config.value.tracking,
  );
  const [first] = repo.checkouts;
  return ok({
    machine,
    ...repo,
    branches,
    defaultBranch: defaultBranch ?? (first?.path === repo.main ? first.branch : null),
    github: config.value.github,
  });
}

/**
 * Brings the repo's remote branches up to date, and forgets the ones deleted
 * on their remote.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {string | null} account  The GitHub account git signs in to https://github.com as; null to sign in as git would.
 */
export function fetchRemotes(host, repo, account) {
  const { github } = repo;
  const signIn = github !== null && Object.keys(github.remotes).some((remote) => signInAs(account, github.remotes, remote) !== null);
  return git(host, repo, repo.main, ["fetch", "--all", "--prune"], FETCH_TIMEOUT_MS, signIn ? account : null);
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {string} path  One of the repo's checkouts.
 * @returns {Promise<import("../core/result.js").Result<import("../core/git.js").Changes, import("./host.js").Failure>>}
 */
export async function readChanges(host, repo, path) {
  const status = await git(host, repo, path, CHANGES_ARGS);
  return status.ok ? ok(parseChanges(status.value)) : status;
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {import("./git-engine.js").Engine} engine
 * @param {import("../core/git.js").Repo} repo
 * @param {DetailsOf} of
 * @returns {Promise<import("../core/result.js").Result<Details, import("./host.js").Failure>>}
 */
export async function readDetails(host, engine, repo, of) {
  if (of.kind === "new") {
    const path = await engine.plannedPath(host, repo, of.branch, true);
    return ok({ kind: "planned", path: path.ok ? path.value : null });
  }
  if (of.kind === "pull") {
    const pull = await readPullDetails(host, of.github, of.via, of.account, of.number);
    return pull.ok ? ok({ kind: "pull", ...pull.value }) : pull;
  }
  const [cwd, ref, count] = of.kind === "checkout" ? [of.path, "HEAD", SPACE_COMMITS] : [repo.main, of.ref, BRANCH_COMMITS];
  const log = await git(host, repo, cwd, ["log", "-n", String(count), COMMIT_FORMAT, ref]);
  if (!log.ok) {
    return log;
  }
  const sides =
    repo.defaultBranch === null
      ? null
      : await git(host, repo, cwd, ["rev-list", "--left-right", "--count", `${repo.defaultBranch}...${ref}`]);
  if (sides?.ok === false) {
    return sides;
  }
  const local = of.kind === "checkout" ? await git(host, repo, cwd, ["rev-list", "--count", ref, "--not", "--remotes"]) : null;
  if (local?.ok === false) {
    return local;
  }
  const [behind = null, ahead = null] = sides === null ? [] : sides.value.split("\t").map(Number);
  return ok({
    kind: "history",
    commits: parseCommits(log.value),
    ahead,
    behind,
    unpushed: local === null ? null : Number(local.value),
  });
}
