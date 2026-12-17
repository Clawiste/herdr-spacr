import { parseConfig } from "../../mods/spacr/core/config.js";
import { INITIAL_STATE } from "../../mods/spacr/state/reducer.js";

/** A fixed "now" for tests, in milliseconds: 1000 s after the samples' newest commit. */
export const NOW = 1_500_000;

/** @type {import("../../mods/spacr/ui/palette.js").Palette} */
export const PALETTE = {
  popover: "#popover",
  background: "#background",
  canvas: "#canvas",
  foreground: "#foreground",
  muted: "#muted",
  dim: "#dim",
  accent: "#accent",
  border: "#border",
  input: "#input",
  selected: "#selected",
  hover: "#hover",
  solid: "#solid",
  solid_foreground: "#solid_foreground",
  raised: "#raised",
  working: "#working",
  blocked: "#blocked",
  done: "#done",
  idle: "#idle",
  ansi1: "#ansi1",
  ansi2: "#ansi2",
  ansi3: "#ansi3",
  ansi4: "#ansi4",
};

/**
 * @param {string} name
 * @param {number} committedAt
 * @param {string | null} [remote]
 * @returns {import("../../mods/spacr/core/git.js").Branch}
 */
export function branch(name, committedAt, remote = null) {
  return { name, remote, committedAt, author: "Ada", ahead: 0, behind: 0, tracking: null };
}

/**
 * A repo with its main checkout (the space the person is in), one more
 * checkout with a space, one checkout with no space, two local branches that
 * have no checkout, and one branch that is only on the remote.
 *
 * @type {import("../../mods/spacr/core/git.js").Repo}
 */
export const REPO = {
  machine: null,
  main: "/code/app",
  name: "app",
  checkouts: [
    { path: "/code/app", branch: "main", missing: false, locked: null },
    { path: "/w/app/feat-export", branch: "feat/export", missing: false, locked: null },
    { path: "/w/app/old", branch: "old", missing: false, locked: null },
  ],
  branches: [
    branch("main", 500),
    { ...branch("feat/export", 400), ahead: 2, behind: 1 },
    branch("old", 100),
    branch("fix/login", 300),
    branch("feat/index", 200),
    branch("paging", 250, "origin"),
  ],
  defaultBranch: "main",
  github: null,
};

/** @type {import("../../mods/spacr/core/github.js").GitHubRepo} */
export const GITHUB = { owner: "acme", name: "app", remote: "origin", ssh: true, remotes: { origin: "git@github.com:acme/app.git" } };

/**
 * @param {number} number
 * @param {string} title
 * @param {string} head
 * @param {Partial<import("../../mods/spacr/core/github.js").PullRequest>} [facts]
 * @returns {import("../../mods/spacr/core/github.js").PullRequest}  From the repo itself unless the facts say otherwise.
 */
export function pull(number, title, head, facts = {}) {
  return {
    number,
    title,
    url: `https://github.com/acme/app/pull/${String(number)}`,
    author: "lee",
    head,
    headOwner: "acme",
    headRepo: "app",
    fork: false,
    maintainerCanModify: false,
    base: "main",
    draft: false,
    review: null,
    checks: null,
    updatedAt: NOW - number * 1000,
    ...facts,
  };
}

/**
 * The sample repo on GitHub, with four open pull requests: one for the
 * checked-out `feat/export`, one for the local `fix/login`, one for
 * `paging`, which is only on the remote, and one from a fork that is not
 * checked out. Two are the person's own; two wait for their review.
 *
 * @type {import("../../mods/spacr/core/github.js").Pulls & { status: "on" }}
 */
export const PULLS = {
  status: "on",
  via: null,
  account: null,
  lists: {
    mine: { numbers: [398, 412], full: false },
    review: { numbers: [401, 409], full: false },
    all: { numbers: [398, 401, 409, 412], full: false },
  },
  pulls: [
    pull(412, "Export to CSV", "feat/export", { checks: "failed", review: "approved" }),
    pull(409, "Paging for search", "paging", { checks: "passed", review: "required" }),
    pull(401, "Offline cache", "offline", {
      author: "mkay",
      headOwner: "mkay",
      fork: true,
      maintainerCanModify: true,
      draft: true,
      checks: "running",
    }),
    pull(398, "Fix login crash", "fix/login", { author: "ada" }),
  ],
  readAt: NOW,
};

/** @type {import("../../mods/spacr/core/git.js").Repo} */
export const GITHUB_REPO = { ...REPO, github: GITHUB };

/** @type {import("../../mods/spacr/core/live.js").Live} */
export const LIVE = {
  spaces: [
    { id: "s-main", name: "app", machine: null, folder: "/code/app", branch: "main", active: true, status: null, tabs: [{ id: "t-main" }] },
    {
      id: "s-export",
      name: "feat-export",
      machine: null,
      folder: "/w/app/feat-export",
      branch: "feat/export",
      active: false,
      status: "working",
      tabs: [{ id: "t-export" }],
    },
  ],
  panes: [
    { pane: "p-main", tab: "t-main", terminal: "t1", cwd: "/code/app/web", name: null, focused: true },
    { pane: "p-export", tab: "t-export", terminal: "t2", cwd: "/w/app/feat-export", name: null, focused: false },
  ],
  agents: [{ space: "s-export", name: "Claude Code", status: "working" }],
  running: ["t1", "t2"],
  focused: { space: "s-main" },
  machines: [{ name: null, away: false }],
};

export const { config: CONFIG } = parseConfig(null);

/**
 * The list as git gave it a moment ago.
 *
 * @type {import("../../mods/spacr/state/reducer.js").State & { source: { status: "ready" } }}
 */
export const READY = {
  ...INITIAL_STATE,
  source: {
    status: "ready",
    repo: REPO,
    config: CONFIG,
    readAt: NOW,
    branchRows: CONFIG.branchRows,
    pullRows: CONFIG.pullRows,
    pullScope: CONFIG.pullScope,
  },
  pulls: { status: "off", off: { reason: "not-github" }, readAt: NOW },
  fetchedAt: NOW,
  now: NOW,
};

/**
 * The list as it was saved last time, before git has answered.
 *
 * @type {import("../../mods/spacr/state/reducer.js").State}
 */
export const SAVED = { ...READY, source: { ...READY.source, config: null, readAt: NOW - 240_000 }, reading: NOW };

/**
 * The sample repo on GitHub with its pull requests read a moment ago.
 *
 * @type {import("../../mods/spacr/state/reducer.js").State & { source: { status: "ready" } }}
 */
export const WITH_PULLS = {
  ...READY,
  source: { ...READY.source, repo: GITHUB_REPO },
  pulls: PULLS,
  pullsAt: NOW,
  scope: "review",
};

/** @type {import("../../mods/spacr/flows/remove.js").RemoveChecks} */
export const CLEAN = {
  changes: { changed: 0, untracked: 0 },
  unpushed: { total: 0, commits: [] },
  unmerged: { total: 0, commits: [] },
  submodules: [],
  unpushedSubmodules: [],
  unapproved: [],
  hooks: [],
};
