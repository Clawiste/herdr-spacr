/**
 * @typedef {object} Checkout
 * @property {string} path
 * @property {string | null} branch  null when the checkout is on a detached HEAD.
 * @property {boolean} missing  Git still lists it, but its folder is gone.
 * @property {string | null} locked  Why it is locked, empty when no reason was given; null when it is not locked.
 */

/**
 * @typedef {object} Branch
 * @property {string} name
 * @property {string | null} remote  The remote of a branch that has no local copy yet; null for a local branch.
 * @property {number} committedAt  Unix seconds of the branch's last commit.
 * @property {string} author  Who made that commit.
 * @property {number} ahead  How many commits its upstream lacks.
 * @property {number} behind  How many commits of its upstream it lacks.
 * @property {import("./github.js").Tracking | null} tracking  What a local branch follows, as its config says; null when it follows nothing or is only on a remote.
 */

/**
 * @typedef {object} Repo
 * @property {string | null} machine  The machine the repo is on; null for this computer.
 * @property {string} main  The main checkout, or the repo folder itself when it is bare.
 * @property {string} name
 * @property {Checkout[]} checkouts
 * @property {Branch[]} branches  Every local branch, checked out or not, and every branch that is only on a remote.
 * @property {string | null} defaultBranch  What a new branch starts from unless told otherwise; null when the repo does not say.
 * @property {import("./github.js").GitHubRepo | null} github  The repo on GitHub its remote names; null when no remote is on GitHub.
 */

/**
 * @typedef {object} Commit
 * @property {string} id  The short hash.
 * @property {number} committedAt  Unix seconds.
 * @property {string} subject
 */

/** @typedef {{ changed: number, untracked: number }} Changes  Files with uncommitted changes, and files git does not know. */

// Plain `--porcelain`: `-z` needs git 2.36. The `locked` and `prunable` lines need 2.31; an older git leaves both unmarked.
export const WORKTREES_ARGS = ["worktree", "list", "--porcelain"];
// The author goes last: it is the one field that may itself hold a tab.
export const BRANCHES_ARGS = [
  "for-each-ref",
  "--format=%(refname)%09%(committerdate:unix)%09%(upstream:track)%09%(symref)%09%(authorname)",
  "refs/heads",
  "refs/remotes",
];
export const REMOTES_ARGS = ["remote"];
export const CHANGES_ARGS = ["--no-optional-locks", "status", "--porcelain"];
export const COMMIT_FORMAT = "--format=%h%x09%ct%x09%s";

/** What git says, in English, when a folder is in no repository. Every other failure is a failure to show. */
export const NOT_A_REPOSITORY = "not a git repository";

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";

/**
 * A repo from `git worktree list --porcelain`. Git lists the main checkout
 * (or the bare repo) first: that is where the repo lives and what it is
 * called. A bare repo kept as `<project>/.bare` beside its worktrees is named
 * after the project. The checkouts are in git's order, without the bare repo
 * itself.
 *
 * @param {string} stdout
 * @returns {{ main: string, name: string, checkouts: Checkout[] } | null}  null when git listed nothing.
 */
export function parseWorktrees(stdout) {
  /** @type {string | null} */
  let main = null;
  /** @type {Checkout[]} */
  const checkouts = [];
  for (const record of stdout.split("\n\n")) {
    const fields = record.split("\n");
    const path = fields.find((field) => field.startsWith("worktree "))?.slice("worktree ".length);
    main ??= path ?? null;
    if (path !== undefined && !fields.includes("bare")) {
      const ref = fields.find((field) => field.startsWith(`branch ${HEADS}`));
      const lock = fields.find((field) => field === "locked" || field.startsWith("locked "));
      checkouts.push({
        path,
        branch: ref === undefined ? null : ref.slice(`branch ${HEADS}`.length),
        missing: fields.some((field) => field === "prunable" || field.startsWith("prunable ")),
        locked: lock === undefined ? null : lock.slice("locked ".length),
      });
    }
  }
  return main === null ? null : { main, name: repoName(main), checkouts };
}

/**
 * @param {string} main  The repo's main checkout, or the bare repo.
 * @returns {string}  What the repo is called: its folder's name, or for a bare repo kept as `<project>/.bare` beside its worktrees, the project's.
 */
export function repoName(main) {
  const segments = main.split("/");
  const last = segments.at(-1) ?? "";
  return last === ".bare" ? (segments.at(-2) ?? last) : last;
}

/**
 * The branches in `git for-each-ref` output made with BRANCHES_ARGS: every
 * local one, and each remote one that has no local branch of its name.
 *
 * @param {string} stdout
 * @param {string[]} remotes  The repo's remote names; one may contain a slash, so a ref alone does not say where its remote's name ends.
 * @param {Map<string, import("./github.js").Tracking>} tracking  What each local branch follows, by name.
 * @returns {{ branches: Branch[], defaultBranch: string | null }}  The default branch is the one a remote's HEAD points at: the local branch of that name, else the remote one.
 */
export function parseBranches(stdout, remotes, tracking) {
  const longestFirst = [...remotes].sort((a, b) => b.length - a.length);
  /** @type {Branch[]} */
  const local = [];
  /** @type {Branch[]} */
  const remote = [];
  /** @type {{ remote: string, name: string } | null} */
  let head = null;
  for (const line of stdout.split("\n")) {
    const [ref = "", committedAt, track = "", symref = "", ...author] = line.split("\t");
    const facts = {
      committedAt: Number(committedAt),
      author: author.join("\t"),
      ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0),
      behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
    };
    if (ref.startsWith(HEADS)) {
      const name = ref.slice(HEADS.length);
      local.push({ name, remote: null, ...facts, tracking: tracking.get(name) ?? null });
    } else if (ref.startsWith(REMOTES)) {
      const rest = ref.slice(REMOTES.length);
      const on = longestFirst.find((name) => rest.startsWith(`${name}/`));
      const name = on === undefined ? "" : rest.slice(on.length + 1);
      if (on !== undefined && name === "HEAD") {
        const target = `${REMOTES}${on}/`;
        head ??= symref.startsWith(target) ? { remote: on, name: symref.slice(target.length) } : null;
      } else if (on !== undefined) {
        remote.push({ name, remote: on, ...facts, tracking: null });
      }
    }
  }
  const pointedAt = head;
  return {
    branches: [...local, ...remote.filter((branch) => !local.some((mine) => mine.name === branch.name))],
    defaultBranch:
      pointedAt === null
        ? null
        : local.some((branch) => branch.name === pointedAt.name)
          ? pointedAt.name
          : `${pointedAt.remote}/${pointedAt.name}`,
  };
}

/**
 * @param {string} stdout  What `git status --porcelain` printed.
 * @returns {Changes}
 */
export function parseChanges(stdout) {
  const lines = stdout.split("\n").filter((line) => line !== "");
  const untracked = lines.filter((line) => line.startsWith("??")).length;
  return { changed: lines.length - untracked, untracked };
}

/**
 * @param {string} stdout  What `git log` printed with COMMIT_FORMAT.
 * @returns {Commit[]}
 */
export function parseCommits(stdout) {
  /** @type {Commit[]} */
  const commits = [];
  for (const line of stdout.split("\n")) {
    const [id = "", committedAt, ...subject] = line.split("\t");
    if (id !== "") {
      commits.push({ id, committedAt: Number(committedAt), subject: subject.join("\t") });
    }
  }
  return commits;
}
