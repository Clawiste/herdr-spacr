import { isRecord } from "./config.js";

/**
 * What spacr last read about a repo, kept so the next open can draw its list
 * before any program has run. It is a cache: losing it costs a cold start.
 *
 * @typedef {object} Snapshot
 * @property {import("./git.js").Repo} repo
 * @property {number} readAt  When it was read, in milliseconds.
 * @property {number | null} fetchedAt  When the repo was last fetched; null when spacr never did.
 * @property {number} branchRows  The config's row caps and scope, so the first frame draws the list as the later ones do.
 * @property {number} pullRows
 * @property {"auto" | import("./github.js").Scope} pullScope
 * @property {import("./github.js").Pulls | null} pulls  null when they were never read.
 */

/**
 * @typedef {object} IndexEntry
 * @property {string} key  Where the repo's snapshot is stored.
 * @property {string | null} machine
 * @property {string} main
 * @property {string} name
 * @property {string | null} defaultBranch
 * @property {number} readAt  When the snapshot was read, in milliseconds.
 * @property {string[]} folders  The repo's checkouts: a space in any of them opens on this snapshot.
 */

const VERSION = 4;
const KEPT_REPOS = 20;
// A stored value may be 1 MiB at most; a repo with thousands of branches or pull requests keeps its newest.
const KEPT_BRANCHES = 200;
const KEPT_PULLS = 100;
/** @type {unknown[]} */
const REVIEWS = [null, "approved", "changes", "required"];
/** @type {unknown[]} */
const CHECK_STATES = [null, "passed", "failed", "running"];

/** The storage key of the list of saved repos, newest first. */
export const INDEX_KEY = "repos";
/** The storage key of the projects config.json listed when it was last read. */
export const PROJECTS_KEY = "projects";

/**
 * A project as the repo page lists it before the config is read.
 *
 * @typedef {Pick<import("./config.js").Project, "name" | "folder" | "machine" | "description"> & { layout: string }} SavedProject
 *   `layout`: its layout's name.
 */

/** @param {unknown} value */
function isTextOrNull(value) {
  return typeof value === "string" || value === null;
}

/**
 * @param {unknown} value
 * @param {(item: Record<string, unknown>) => boolean} isItem
 */
function isListOf(value, isItem) {
  return Array.isArray(value) && value.every((/** @type {unknown} */ item) => isRecord(item) && isItem(item));
}

/** @param {unknown} value */
function isTracking(value) {
  return isRecord(value) && typeof value["remote"] === "string" && typeof value["merge"] === "string";
}

/** @param {unknown} value */
function isGitHub(value) {
  return (
    isRecord(value) &&
    typeof value["owner"] === "string" &&
    typeof value["name"] === "string" &&
    typeof value["remote"] === "string" &&
    typeof value["ssh"] === "boolean" &&
    isRecord(value["remotes"]) &&
    Object.values(value["remotes"]).every((url) => typeof url === "string")
  );
}

/** @param {unknown} value */
function isNumberList(value) {
  return Array.isArray(value) && value.every((/** @type {unknown} */ item) => typeof item === "number");
}

/**
 * @param {unknown} value
 * @returns {value is import("./github.js").Pulls}
 */
function isPulls(value) {
  if (!isRecord(value) || typeof value["readAt"] !== "number") {
    return false;
  }
  if (value["status"] === "off") {
    const { off } = value;
    return (
      isRecord(off) &&
      (off["reason"] === "not-github" ||
        (off["reason"] === "missing" && isTextOrNull(off["machine"])) ||
        (off["reason"] === "signed-out" && isTextOrNull(off["machine"]) && (typeof off["code"] === "number" || off["code"] === null)))
    );
  }
  const { lists } = value;
  return (
    value["status"] === "on" &&
    isTextOrNull(value["via"]) &&
    isTextOrNull(value["account"]) &&
    isRecord(lists) &&
    ["mine", "review", "all"].every((scope) => {
      const list = lists[scope];
      return isRecord(list) && isNumberList(list["numbers"]) && typeof list["full"] === "boolean";
    }) &&
    isListOf(
      value["pulls"],
      (pull) =>
        typeof pull["number"] === "number" &&
        typeof pull["title"] === "string" &&
        typeof pull["url"] === "string" &&
        typeof pull["author"] === "string" &&
        typeof pull["head"] === "string" &&
        isTextOrNull(pull["headOwner"]) &&
        isTextOrNull(pull["headRepo"]) &&
        typeof pull["fork"] === "boolean" &&
        typeof pull["maintainerCanModify"] === "boolean" &&
        typeof pull["base"] === "string" &&
        typeof pull["draft"] === "boolean" &&
        REVIEWS.includes(pull["review"]) &&
        CHECK_STATES.includes(pull["checks"]) &&
        typeof pull["updatedAt"] === "number",
    )
  );
}

/**
 * @param {unknown} value
 * @returns {value is import("./git.js").Repo}
 */
function isRepo(value) {
  return (
    isRecord(value) &&
    isTextOrNull(value["machine"]) &&
    typeof value["main"] === "string" &&
    typeof value["name"] === "string" &&
    isTextOrNull(value["defaultBranch"]) &&
    (value["github"] === null || isGitHub(value["github"])) &&
    isListOf(
      value["checkouts"],
      (checkout) =>
        typeof checkout["path"] === "string" &&
        isTextOrNull(checkout["branch"]) &&
        typeof checkout["missing"] === "boolean" &&
        isTextOrNull(checkout["locked"]),
    ) &&
    isListOf(
      value["branches"],
      (branch) =>
        typeof branch["name"] === "string" &&
        isTextOrNull(branch["remote"]) &&
        typeof branch["committedAt"] === "number" &&
        typeof branch["author"] === "string" &&
        typeof branch["ahead"] === "number" &&
        typeof branch["behind"] === "number" &&
        (branch["tracking"] === null || isTracking(branch["tracking"])),
    )
  );
}

/**
 * @param {string | null} text  The stored list of saved repos.
 * @returns {{ entries: IndexEntry[], current: boolean, keys: string[] }}  `current`: this version wrote it. `keys`: of every entry, also one another version wrote, whose snapshot this one cannot read.
 */
function parseIndex(text) {
  /** @type {unknown} */
  let stored;
  try {
    stored = JSON.parse(text ?? "null");
  } catch {
    return { entries: [], current: false, keys: [] };
  }
  if (!isRecord(stored) || !Array.isArray(stored["repos"])) {
    return { entries: [], current: false, keys: [] };
  }
  /** @type {unknown[]} */
  const repos = stored["repos"];
  const keys = repos.flatMap((entry) => (isRecord(entry) && typeof entry["key"] === "string" ? [entry["key"]] : []));
  const entries = repos.flatMap((entry) => {
    if (!isRecord(entry)) {
      return [];
    }
    const { key, machine, main, name, defaultBranch, readAt, folders } = entry;
    return typeof key === "string" &&
      isTextOrNull(machine) &&
      typeof main === "string" &&
      typeof name === "string" &&
      isTextOrNull(defaultBranch) &&
      typeof readAt === "number" &&
      Array.isArray(folders)
      ? [
          {
            key,
            machine,
            main,
            name,
            defaultBranch,
            readAt,
            folders: folders.filter((/** @type {unknown} */ folder) => typeof folder === "string"),
          },
        ]
      : [];
  });
  return { entries, current: stored["version"] === VERSION, keys };
}

/**
 * @param {string | null} indexText  What is stored under INDEX_KEY.
 * @param {string | null} machine
 * @param {string} folder
 * @returns {string | null}  The storage key of the snapshot of the repo that folder is in: the one with the deepest checkout around it.
 */
export function savedKey(indexText, machine, folder) {
  /** @type {{ key: string, depth: number } | null} */
  let best = null;
  const { entries, current } = parseIndex(indexText);
  for (const entry of current ? entries : []) {
    for (const checkout of entry.machine === machine ? entry.folders : []) {
      if ((folder === checkout || folder.startsWith(`${checkout}/`)) && checkout.length > (best?.depth ?? -1)) {
        best = { key: entry.key, depth: checkout.length };
      }
    }
  }
  return best?.key ?? null;
}

/**
 * @param {string | null} indexText  What is stored under INDEX_KEY.
 * @returns {import("./repos.js").KnownRepo[]}  The repos with a saved list, the one saved last first.
 */
export function savedRepos(indexText) {
  const { entries, current } = parseIndex(indexText);
  return (current ? entries : []).map(({ machine, main, name, defaultBranch, readAt, folders }) => ({
    machine,
    main,
    name,
    defaultBranch,
    readAt,
    folders,
  }));
}

/**
 * @param {SavedProject[]} projects
 * @returns {string | null}  What to store under PROJECTS_KEY; null to remove it, as there are none.
 */
export function storedProjects(projects) {
  return projects.length === 0 ? null : JSON.stringify({ version: VERSION, projects });
}

/**
 * @param {string | null} text  What is stored under PROJECTS_KEY.
 * @returns {SavedProject[]}  None when nothing is stored, or another version stored it.
 */
export function parseProjects(text) {
  /** @type {unknown} */
  let stored;
  try {
    stored = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!isRecord(stored) || stored["version"] !== VERSION || !Array.isArray(stored["projects"])) {
    return [];
  }
  /** @type {unknown[]} */
  const projects = stored["projects"];
  return projects.flatMap((project) => {
    if (!isRecord(project)) {
      return [];
    }
    const { name, folder, machine, description, layout } = project;
    return typeof name === "string" &&
      typeof folder === "string" &&
      isTextOrNull(machine) &&
      isTextOrNull(description) &&
      typeof layout === "string"
      ? [{ name, folder, machine, description, layout }]
      : [];
  });
}

/**
 * @param {string | null} text  A stored snapshot.
 * @returns {Snapshot | null}  null when there is none or it is not one this version wrote.
 */
export function parseSnapshot(text) {
  /** @type {unknown} */
  let stored;
  try {
    stored = JSON.parse(text ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(stored) || stored["version"] !== VERSION) {
    return null;
  }
  const { repo, readAt, fetchedAt, branchRows, pullRows, pullScope, pulls } = stored;
  return isRepo(repo) &&
    typeof readAt === "number" &&
    (typeof fetchedAt === "number" || fetchedAt === null) &&
    typeof branchRows === "number" &&
    typeof pullRows === "number" &&
    (pullScope === "auto" || pullScope === "mine" || pullScope === "review" || pullScope === "all") &&
    (pulls === null || isPulls(pulls))
    ? { repo, readAt, fetchedAt, branchRows, pullRows, pullScope, pulls }
    : null;
}

/**
 * @param {Snapshot} snapshot
 * @param {string | null} indexText  What is stored under INDEX_KEY now.
 * @returns {{ key: string, text: string, indexText: string, dropped: string[] }}  What to store under the key and under INDEX_KEY, and the keys of the repos that fell off the end of the list or were saved by another version.
 */
export function storedSnapshot(snapshot, indexText) {
  const { repo, pulls } = snapshot;
  const key = `repo:${JSON.stringify([repo.machine, repo.main])}`;
  const checkedOut = new Set(repo.checkouts.map((checkout) => checkout.branch));
  const others = repo.branches
    .filter((branch) => !checkedOut.has(branch.name))
    .sort((a, b) => b.committedAt - a.committedAt)
    .slice(0, KEPT_BRANCHES);
  const branches = repo.branches.filter((branch) => checkedOut.has(branch.name) || others.includes(branch));
  /** @param {import("./github.js").PullList} list */
  const cut = (list) => ({ numbers: list.numbers.slice(0, KEPT_PULLS), full: list.full || list.numbers.length > KEPT_PULLS });
  /** @type {import("./github.js").Pulls | null} */
  let savedPulls = pulls;
  if (pulls?.status === "on") {
    const lists = { mine: cut(pulls.lists.mine), review: cut(pulls.lists.review), all: cut(pulls.lists.all) };
    const listed = new Set([...lists.mine.numbers, ...lists.review.numbers, ...lists.all.numbers]);
    savedPulls = { ...pulls, lists, pulls: pulls.pulls.filter((pull) => listed.has(pull.number)) };
  }
  const index = parseIndex(indexText);
  const entries = [
    {
      key,
      machine: repo.machine,
      main: repo.main,
      name: repo.name,
      defaultBranch: repo.defaultBranch,
      readAt: snapshot.readAt,
      folders: repo.checkouts.map((checkout) => checkout.path),
    },
    ...(index.current ? index.entries : []).filter((entry) => entry.key !== key),
  ];
  const unreadable = index.current ? [] : index.keys.filter((each) => each !== key);
  return {
    key,
    text: JSON.stringify({ version: VERSION, ...snapshot, repo: { ...repo, branches }, pulls: savedPulls }),
    indexText: JSON.stringify({ version: VERSION, repos: entries.slice(0, KEPT_REPOS) }),
    dropped: [...entries.slice(KEPT_REPOS).map((entry) => entry.key), ...unreadable],
  };
}
