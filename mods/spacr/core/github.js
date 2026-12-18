import { isRecord } from "./config.js";

/**
 * @typedef {object} GitHubRepo
 * @property {string} owner
 * @property {string} name
 * @property {string} remote  The repo's own remote for it, which fetches go through.
 * @property {boolean} ssh  That remote is reached over ssh, so a fork's address is written that way too.
 * @property {Record<string, string>} remotes  Every remote of the clone by name, with its address as written in the config.
 */

/** @typedef {{ remote: string, merge: string }} Tracking  A local branch's `branch.<name>.remote` and `.merge`. */

/** @typedef {"mine" | "review" | "all"} Scope */

/** @typedef {"passed" | "failed" | "running"} CheckState */

/** @typedef {"approved" | "changes" | "required"} Review  GitHub's review decision. */

/**
 * What `gh pr view` says about a pull request, enough to check it out.
 *
 * @typedef {object} PullHead
 * @property {number} number
 * @property {string} title
 * @property {string} url
 * @property {string} author
 * @property {string} head  The branch it comes from.
 * @property {string | null} headOwner
 * @property {string | null} headRepo  null when its repo is gone.
 * @property {boolean} fork  It comes from another repo than the one it is for.
 * @property {boolean} maintainerCanModify  Its fork lets the base repo's maintainers push to it.
 * @property {string} base  The branch it is for.
 */

/**
 * A pull request as a list shows it.
 *
 * @typedef {PullHead & { draft: boolean, review: Review | null, checks: CheckState | null, updatedAt: number }} PullRequest
 *   `checks` sums up its checks: failed when one failed, running when one runs, null when it has none. `updatedAt` is in milliseconds.
 */

/** @typedef {{ name: string, state: CheckState | null }} Check  null: the check ended in a way that is neither, such as skipped. */

/**
 * Why pull requests are off for a repo: no remote of it is on GitHub, or the
 * GitHub CLI on its machine is not installed or not signed in (and, for a
 * repo on another machine, on this computer neither).
 *
 * @typedef {{ reason: "not-github" }
 *   | { reason: "missing", machine: string | null }
 *   | { reason: "signed-out", machine: string | null, code: number | null }} PullsOff
 *   `code`: what `gh auth status` exited with; null when it answered in JSON with no account of github.com it can use.
 */

/** @typedef {{ numbers: number[], full: boolean }} PullList  One scope's pull requests, newest first; `full` when the limit cut it. */

/**
 * The repo's open pull requests in every scope, or why there are none.
 *
 * @typedef {{ status: "on", via: string | null, account: string | null, lists: Record<Scope, PullList>, pulls: PullRequest[] }
 *   | { status: "off", off: PullsOff }} PullsRead
 *   `via`: the machine gh runs on, null for this computer. `account`: the login gh runs as; null for gh's active account,
 *   with no choice made: one account it can use, a gh older than 2.81, or a token from the environment.
 */

/**
 * Who `gh auth status --json hosts` says is signed in to github.com.
 *
 * @typedef {object} SignedIn
 * @property {string[]} usable  The accounts gh can run as, in gh's order.
 * @property {string | null} active  The account gh runs as when told none; null when it cannot be used.
 * @property {boolean} environment  The active account's token comes from GH_TOKEN or GITHUB_TOKEN, which chose it already.
 * @property {boolean} timedOut  gh knows accounts, and checking each of them took too long.
 */

/** @typedef {PullsRead & { readAt: number }} Pulls  `readAt`: when they were read, in milliseconds. */

export const SCOPES = /** @type {const} */ (["mine", "review", "all"]);

// Remote URLs as written in the config: `git remote -v` shows them after `url.<base>.insteadOf`, and the address the
// person wrote is the one that names the repo on GitHub.
export const CONFIG_ARGS = ["config", "--get-regexp", "^(remote\\..+\\.(url|gh-resolved)|branch\\..+\\.(remote|merge))$"];
export const AUTH_ARGS = ["auth", "status", "--hostname", "github.com"];
export const ACCOUNTS_ARGS = [...AUTH_ARGS, "--json", "hosts"];
export const PERMISSION_FIELDS = "viewerPermission";
/** The git setting of the credential helpers git asks for https://github.com. */
export const GITHUB_HELPER = "credential.https://github.com.helper";
export const PULL_FIELDS =
  "number,title,url,author,headRefName,headRepository,headRepositoryOwner,isCrossRepository,maintainerCanModify,baseRefName";
export const LIST_FIELDS = `${PULL_FIELDS},isDraft,reviewDecision,statusCheckRollup,updatedAt`;
export const DETAIL_FIELDS = "body,statusCheckRollup";

// gh's JSON spells these as the GitHub API does: a check run's conclusion, a commit status's state, a review decision.
const FAILED_CONCLUSIONS = ["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE"];
/** @type {Map<string, CheckState>} */
const STATUS_STATES = new Map([
  ["SUCCESS", "passed"],
  ["PENDING", "running"],
  ["EXPECTED", "running"],
  ["FAILURE", "failed"],
  ["ERROR", "failed"],
]);
/** @type {Map<string, Review>} */
const REVIEWS = new Map([
  ["APPROVED", "approved"],
  ["CHANGES_REQUESTED", "changes"],
  ["REVIEW_REQUIRED", "required"],
]);
const PERMISSIONS_LEAST_FIRST = ["READ", "TRIAGE", "WRITE", "MAINTAIN", "ADMIN"];
const ENVIRONMENT_TOKENS = ["GH_TOKEN", "GITHUB_TOKEN"];
const SCP_LIKE = /^(?:[^@/]+@)?github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/i;
const WITH_SCHEME = /^(https?|ssh|git|git\+ssh|ssh\+git):\/\/(?:[^@/]+@)?github\.com(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i;
// gh's own order for the remote that stands for the repo (cli/cli context/remote.go): upstream, github, origin, the rest.
const REMOTE_RANKS = ["upstream", "github", "origin"];

/**
 * @param {string} remote  A remote's name.
 * @returns {number}  Where gh puts it in its order of remotes; lower comes first.
 */
function remoteRank(remote) {
  const named = REMOTE_RANKS.indexOf(remote.toLowerCase());
  return named === -1 ? REMOTE_RANKS.length : named;
}

/**
 * @param {string} url
 * @returns {{ owner: string, name: string, ssh: boolean } | null}  The GitHub repo the address is of; null when it is not on github.com.
 */
export function parseGitHubUrl(url) {
  const scp = SCP_LIKE.exec(url);
  if (scp?.[1] !== undefined && scp[2] !== undefined) {
    return { owner: scp[1], name: scp[2], ssh: true };
  }
  const full = WITH_SCHEME.exec(url);
  if (full?.[1] !== undefined && full[2] !== undefined && full[3] !== undefined) {
    return { owner: full[2], name: full[3], ssh: full[1].toLowerCase().includes("ssh") };
  }
  return null;
}

/**
 * @param {string | null} account  The account gh runs as; null for its active one.
 * @param {Record<string, string>} remotes  The clone's remotes by name, with their addresses as written in the config.
 * @param {string} remote  A remote's name, or an address.
 * @returns {string | null}  The account git signs in to GitHub as to fetch from the remote: the given one when the remote is
 *   written as an https address on github.com; else null, for signing in as git would.
 */
export function signInAs(account, remotes, remote) {
  const address = new Map(Object.entries(remotes)).get(remote) ?? remote;
  return isGitHubHttps(address) ? account : null;
}

/**
 * @param {string} address  A remote's address, as written in the config.
 * @returns {boolean}  Whether it is an https address on github.com, which git signs in to as the chosen account.
 */
export function isGitHubHttps(address) {
  return WITH_SCHEME.exec(address)?.[1]?.toLowerCase() === "https";
}

/**
 * The address of another repo on GitHub, written the way gh writes it, over
 * the same transport as the repo's own remote.
 *
 * @param {GitHubRepo} github
 * @param {string} owner
 * @param {string} name
 */
function forkUrl(github, owner, name) {
  return github.ssh ? `git@github.com:${owner}/${name}.git` : `https://github.com/${owner}/${name}.git`;
}

/**
 * @param {string} stdout  What `git config` printed with CONFIG_ARGS.
 * @returns {{ github: GitHubRepo | null, tracking: Map<string, Tracking> }}
 *   The repo on GitHub, from the remote gh would take (the one marked `gh-resolved = base`, else by gh's order of
 *   names), and what each local branch follows.
 */
export function parseRemoteConfig(stdout) {
  /** @type {Map<string, string>} */
  const urls = new Map();
  /** @type {Map<string, Partial<Tracking>>} */
  const branches = new Map();
  /** @type {string | null} */
  let resolved = null;
  for (const line of stdout.split("\n")) {
    const space = line.indexOf(" ");
    const key = space === -1 ? line : line.slice(0, space);
    const value = space === -1 ? "" : line.slice(space + 1);
    const dot = key.lastIndexOf(".");
    const variable = key.slice(dot + 1);
    if (key.startsWith("remote.")) {
      const remote = key.slice("remote.".length, dot);
      if (variable === "url" && !urls.has(remote)) {
        urls.set(remote, value);
      } else if (variable === "gh-resolved" && value === "base") {
        resolved = remote;
      }
    } else if (key.startsWith("branch.") && (variable === "remote" || variable === "merge")) {
      const branch = key.slice("branch.".length, dot);
      branches.set(branch, { ...branches.get(branch), [variable]: value });
    }
  }
  /** @param {string} remote */
  const rank = (remote) => (remote === resolved ? -1 : remoteRank(remote));
  const remotes = Object.fromEntries(urls);
  const [github = null] = [...urls]
    .flatMap(([remote, url]) => {
      const parsed = parseGitHubUrl(url);
      return parsed === null ? [] : [{ remote, ...parsed, remotes }];
    })
    .sort((a, b) => rank(a.remote) - rank(b.remote));
  /** @type {Map<string, Tracking>} */
  const tracking = new Map();
  for (const [branch, { remote, merge }] of branches) {
    if (remote !== undefined && merge !== undefined) {
      tracking.set(branch, { remote, merge });
    }
  }
  return { github, tracking };
}

/**
 * @param {string} stdout
 * @returns {unknown}  The JSON gh printed; undefined when it is not JSON.
 */
function json(stdout) {
  try {
    /** @type {unknown} */
    const value = JSON.parse(stdout);
    return value;
  } catch {
    return undefined;
  }
}

/**
 * @param {unknown} value  One entry of gh's `statusCheckRollup`: a check run, or a commit status.
 * @returns {Check | null}  null when it is neither.
 */
function checkOf(value) {
  if (!isRecord(value)) {
    return null;
  }
  const { name, context, status, conclusion, state } = value;
  if (typeof name === "string" && typeof status === "string") {
    if (status !== "COMPLETED") {
      return { name, state: "running" };
    }
    if (conclusion === "SUCCESS") {
      return { name, state: "passed" };
    }
    return { name, state: typeof conclusion === "string" && FAILED_CONCLUSIONS.includes(conclusion) ? "failed" : null };
  }
  if (typeof context === "string" && typeof state === "string") {
    return { name: context, state: STATUS_STATES.get(state) ?? null };
  }
  return null;
}

/**
 * @param {unknown} rollup  gh's `statusCheckRollup`.
 * @returns {Check[]}
 */
function checksOf(rollup) {
  return Array.isArray(rollup) ? rollup.flatMap((/** @type {unknown} */ entry) => checkOf(entry) ?? []) : [];
}

/**
 * @param {Check[]} checks
 * @returns {CheckState | null}
 */
function checksSummary(checks) {
  const states = checks.map((check) => check.state);
  if (states.includes("failed")) {
    return "failed";
  }
  if (states.includes("running")) {
    return "running";
  }
  return states.includes("passed") ? "passed" : null;
}

/**
 * @param {unknown} value
 * @returns {PullHead | null}
 */
function headOf(value) {
  if (!isRecord(value)) {
    return null;
  }
  const {
    number,
    title,
    url,
    author,
    headRefName,
    headRepository,
    headRepositoryOwner,
    isCrossRepository,
    maintainerCanModify,
    baseRefName,
  } = value;
  if (
    typeof number !== "number" ||
    typeof title !== "string" ||
    typeof url !== "string" ||
    typeof headRefName !== "string" ||
    typeof isCrossRepository !== "boolean" ||
    typeof maintainerCanModify !== "boolean" ||
    typeof baseRefName !== "string"
  ) {
    return null;
  }
  /** @param {unknown} record @param {string} key */
  const text = (record, key) => (isRecord(record) && typeof record[key] === "string" ? record[key] : null);
  return {
    number,
    title,
    url,
    author: text(author, "login") ?? "",
    head: headRefName,
    headOwner: text(headRepositoryOwner, "login"),
    headRepo: text(headRepository, "name"),
    fork: isCrossRepository,
    maintainerCanModify,
    base: baseRefName,
  };
}

/**
 * @param {string} stdout  What `gh pr view --json` printed with PULL_FIELDS.
 * @returns {PullHead | null}  null when it is not what gh prints.
 */
export function parsePullHead(stdout) {
  return headOf(json(stdout));
}

/**
 * @param {string} stdout  What `gh pr list --json` printed with LIST_FIELDS.
 * @returns {PullRequest[] | null}  Most recently updated first; null when it is not what gh prints.
 */
export function parsePullList(stdout) {
  const list = json(stdout);
  if (!Array.isArray(list)) {
    return null;
  }
  /** @type {unknown[]} */
  const values = list;
  /** @type {PullRequest[]} */
  const pulls = [];
  for (const value of values) {
    const head = headOf(value);
    if (head === null || !isRecord(value)) {
      return null;
    }
    const { isDraft, reviewDecision, statusCheckRollup, updatedAt } = value;
    const updated = typeof updatedAt === "string" ? Date.parse(updatedAt) : Number.NaN;
    pulls.push({
      ...head,
      draft: isDraft === true,
      review: typeof reviewDecision === "string" ? (REVIEWS.get(reviewDecision) ?? null) : null,
      checks: checksSummary(checksOf(statusCheckRollup)),
      updatedAt: Number.isNaN(updated) ? 0 : updated,
    });
  }
  return pulls.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * @param {string} stdout  What `gh pr view --json` printed with DETAIL_FIELDS.
 * @returns {{ body: string, checks: Check[] } | null}
 */
export function parsePullDetails(stdout) {
  const value = json(stdout);
  return isRecord(value) && typeof value["body"] === "string"
    ? { body: value["body"], checks: checksOf(value["statusCheckRollup"]) }
    : null;
}

/**
 * @param {string} stdout  What `gh repo view --json defaultBranchRef` printed.
 * @returns {string | null}
 */
export function parseDefaultBranch(stdout) {
  const value = json(stdout);
  const ref = isRecord(value) ? value["defaultBranchRef"] : null;
  return isRecord(ref) && typeof ref["name"] === "string" && ref["name"] !== "" ? ref["name"] : null;
}

/**
 * @param {Pulls | null} pulls
 * @param {string | null} machine  The repo's machine.
 * @returns {string | null}  The account git fetches from GitHub as: the one gh read the pull requests as, when gh runs on
 *   the repo's machine, as an account of another machine's gh is not one git there can sign in as; else null, for signing in
 *   as git would.
 */
export function fetchAccount(pulls, machine) {
  return pulls?.status === "on" && pulls.via === machine ? pulls.account : null;
}

/**
 * @param {string} stdout  What `gh auth status` printed with ACCOUNTS_ARGS.
 * @returns {SignedIn | null}  null when it is not what gh prints.
 */
export function parseAccounts(stdout) {
  const value = json(stdout);
  const hosts = isRecord(value) ? value["hosts"] : null;
  if (!isRecord(hosts)) {
    return null;
  }
  const listed = hosts["github.com"] ?? [];
  if (!Array.isArray(listed)) {
    return null;
  }
  /** @type {unknown[]} */
  const values = listed;
  const entries = values.flatMap((entry) =>
    isRecord(entry) && typeof entry["login"] === "string" && typeof entry["state"] === "string"
      ? [{ login: entry["login"], state: entry["state"], active: entry["active"] === true, source: entry["tokenSource"] }]
      : [],
  );
  if (entries.length !== values.length) {
    return null;
  }
  const usable = entries.filter((entry) => entry.state === "success");
  const active = usable.find((entry) => entry.active);
  return {
    usable: usable.map((entry) => entry.login),
    active: active?.login ?? null,
    environment: entries.some((entry) => entry.active && typeof entry.source === "string" && ENVIRONMENT_TOKENS.includes(entry.source)),
    timedOut: entries.length > 0 && entries.every((entry) => entry.state === "timeout"),
  };
}

/**
 * @param {string} stdout  What `gh repo view --json` printed with PERMISSION_FIELDS.
 * @returns {string | null}  What the account may do in the repo, as GitHub names it.
 */
export function parsePermission(stdout) {
  const value = json(stdout);
  return isRecord(value) && typeof value["viewerPermission"] === "string" ? value["viewerPermission"] : null;
}

/**
 * The account with the most access to the repo. Of several with the same, the
 * one that owns a remote of the clone, else the active one.
 *
 * @param {Map<string, string | null>} permissions  What each account may do in the repo, by login; null when it cannot see it.
 * @param {string | null} active  The account gh runs as when told none.
 * @param {GitHubRepo} github
 * @returns {string | null}  null when no account can see the repo.
 */
export function pickAccount(permissions, active, github) {
  const owners = new Set(
    Object.values(github.remotes).flatMap((url) => {
      const parsed = parseGitHubUrl(url);
      return parsed === null ? [] : [parsed.owner.toLowerCase()];
    }),
  );
  const seeing = [...permissions].flatMap(([login, permission]) =>
    permission === null ? [] : [{ login, rank: PERMISSIONS_LEAST_FIRST.indexOf(permission) }],
  );
  const best = Math.max(...seeing.map((each) => each.rank));
  const tied = seeing.filter((each) => each.rank === best).map((each) => each.login);
  return tied.find((login) => owners.has(login.toLowerCase())) ?? tied.find((login) => login === active) ?? tied[0] ?? null;
}

/**
 * What a local branch checked out from a pull request follows, as
 * `gh pr checkout` sets it up: the repo's remote for a branch of the repo
 * itself; for a fork, the clone's remote of the fork when it has one, else
 * the fork's address when it lets maintainers push, else the pull request's
 * own ref on the repo's remote.
 *
 * @param {PullHead} pull
 * @param {GitHubRepo} github
 * @returns {Tracking & { fork: boolean }}  `fork`: the branch follows the fork, so it is pushed there too.
 */
export function pullTracking(pull, github) {
  if (!pull.fork) {
    return { remote: github.remote, merge: `refs/heads/${pull.head}`, fork: false };
  }
  const { headOwner, headRepo } = pull;
  if (headOwner !== null && headRepo !== null) {
    const named = Object.entries(github.remotes)
      .sort(([a], [b]) => remoteRank(a) - remoteRank(b))
      .find(([, url]) => {
        const parsed = parseGitHubUrl(url);
        return parsed?.owner.toLowerCase() === headOwner.toLowerCase() && parsed.name.toLowerCase() === headRepo.toLowerCase();
      });
    if (named !== undefined) {
      return { remote: named[0], merge: `refs/heads/${pull.head}`, fork: true };
    }
    if (pull.maintainerCanModify) {
      return { remote: forkUrl(github, headOwner, headRepo), merge: `refs/heads/${pull.head}`, fork: true };
    }
  }
  return { remote: github.remote, merge: `refs/pull/${String(pull.number)}/head`, fork: false };
}

/**
 * @param {Tracking} tracking  What a local branch follows.
 * @param {Tracking} wanted
 * @param {Record<string, string>} remotes  The clone's remotes by name, with their addresses.
 * @returns {boolean}  Whether they are the same. A remote's name stands for its address, and two addresses of one GitHub
 *   repo are the same over https or ssh alike.
 */
export function sameTracking(tracking, wanted, remotes) {
  if (tracking.merge !== wanted.merge) {
    return false;
  }
  const named = new Map(Object.entries(remotes));
  const [address, wantedAddress] = [named.get(tracking.remote) ?? tracking.remote, named.get(wanted.remote) ?? wanted.remote];
  const [one, other] = [parseGitHubUrl(address), parseGitHubUrl(wantedAddress)];
  return one === null || other === null
    ? address === wantedAddress
    : one.owner.toLowerCase() === other.owner.toLowerCase() && one.name.toLowerCase() === other.name.toLowerCase();
}

/**
 * Whether a branch of the repo holds a pull request's commits: a local branch
 * that follows it as `gh pr checkout` sets one up; the branch of its head
 * branch's name on the remote it is fetched from; or, for a pull request
 * from the repo itself, the local branch of that name that follows nothing.
 *
 * @param {PullHead} pull
 * @param {GitHubRepo} github
 * @param {import("./git.js").Branch} branch
 */
export function isPullBranch(pull, github, branch) {
  const tracking = pullTracking(pull, github);
  if (branch.tracking !== null) {
    return branch.remote === null && sameTracking(branch.tracking, tracking, github.remotes);
  }
  if (branch.name !== pull.head) {
    return false;
  }
  return branch.remote === null ? !pull.fork : branch.remote === tracking.remote && tracking.merge === `refs/heads/${pull.head}`;
}
