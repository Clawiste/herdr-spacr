import { fetchAccount, isGitHubHttps } from "../core/github.js";
import { baseView, defaultScope, highlightedChild, homeView, layoutsView, moveHighlight, nameCheck, primaryAction } from "../core/home.js";
import { DIALOG_ONLY } from "../core/keys.js";
import { spaceValues } from "../core/layout-plan.js";
import { projectSpaces, spaceFolder, spacesShowing } from "../core/live.js";
import { machineKey, reposView, unlistedSpaces } from "../core/repos.js";
import { pickLayout, ruleFacts } from "../core/rules.js";
import { PROJECT_STEPS, createSteps } from "../flows/create.js";

const NARROW_BELOW = 760;
const MINUTE_MS = 60_000;
// The approval sheet comes up a moment after Enter, once the plan is read: an A or S typed ahead for the list must not answer it.
const APPROVAL_KEYS_AFTER_MS = 300;
const STILL_FINISHING = "The work you stopped is still finishing its last step.";
const NAME_SETTLES_MS = 500;
/** @type {import("../core/home.js").Kept} */
const NOTHING_KEPT = { pulls: [], branches: [] };
/** @type {Record<import("../core/github.js").Scope, import("../core/github.js").Scope>} */
const SCOPE_AFTER = { mine: "review", review: "all", all: "mine" };
/** @type {Record<import("../core/github.js").Scope, import("../core/github.js").Scope>} */
const SCOPE_BEFORE = { mine: "all", review: "mine", all: "review" };
/** @type {Record<Page["kind"], Field>} */
const PAGE_FIELDS = { base: "base", layouts: "layout", repos: "repos" };
/** @type {readonly import("../core/home.js").Move[]} */
const MOVES = ["up", "down", "page_up", "page_down", "first", "last", "section_next", "section_prev"];

/**
 * Where the list comes from: still being read, a repo, or nothing to show
 * (the reason is the notice, if there is one to give). A repo drawn from
 * what was saved last time has no config yet: its rows can be gone to, and
 * nothing can be made or removed until git has answered.
 *
 * @typedef {{ status: "reading" }
 *   | { status: "ready", repo: import("../core/git.js").Repo, config: import("../core/config.js").Config | null, readAt: number } & Shown
 *   | { status: "none", notice: string | null }} Source
 *   `notice` is null in a project's space, which the repo page shows highlighted instead.
 */

/**
 * The settings the list is drawn with, which the first frame takes from what was saved.
 *
 * @typedef {Pick<import("../core/config.js").Config, "branchRows" | "pullRows" | "pullScope">} Shown
 */

/** @typedef {import("../flows/create.js").Step | import("../flows/remove.js").RemoveStep | "read" | "fetch" | "pulls" | "checks"} Step */

/**
 * A space to make, as the person asked for it.
 *
 * @typedef {object} Wanted
 * @property {import("../core/home.js").Source} source
 * @property {string} title  What its progress is titled with.
 * @property {import("../core/github.js").PullHead | null} pull  The pull request its branch holds, as the list shows it.
 * @property {string | null} layout  The layout the person picked; null for the one the rules pick.
 * @property {boolean} repoFile  Whether the repo's .spacr.json is used; false when the person skipped it.
 * @property {boolean} basePicked  Whether the person picked a new branch's base, rather than taking the one the config gives.
 */

/**
 * What "Try again" on the failure sheet does. A create keeps what was asked
 * for. A remove keeps the branch it deletes after the checkout, whether the
 * person confirmed losing that branch's unmerged commits, and whether the
 * checkout is already gone, which leaves only the branch to delete. A
 * project's space is opened again from the config as it is then.
 *
 * @typedef {{ kind: "read" }
 *   | { kind: "create" } & Wanted
 *   | { kind: "remove", path: string, branch: { name: string, unmerged: boolean } | null, gone: boolean }
 *   | { kind: "project", name: string }} Again
 */

/**
 * @typedef {object} FailureSheet
 * @property {"failure"} kind
 * @property {Step} step  The step that stopped.
 * @property {Step[]} done  The steps that finished before it.
 * @property {import("../flows/host.js").Failure} failure
 * @property {Again | null} again
 * @property {string | null} made  The space a create made before it stopped; trying again closes it.
 */

/**
 * What the layout chooser picks a layout for: a space to make, which may
 * replace the half-made space of a create that stopped, or the new-branch
 * sheet under it.
 *
 * @typedef {{ kind: "create", wanted: Wanted, replace: string | null } | { kind: "new-branch" }} LayoutTarget
 */

/**
 * A page in place of the list: the base picker over the new-branch sheet, the layout chooser, or the repo page.
 *
 * @typedef {{ kind: "base", filter: string, highlight: string | null }
 *   | { kind: "layouts", filter: string, highlight: string | null, target: LayoutTarget }
 *   | { kind: "repos", filter: string, highlight: string | null }} Page
 */

/**
 * The repo's .spacr.json, as the last read found it.
 *
 * @typedef {{ path: string, approved: boolean }} RepoFileState
 */

/**
 * @typedef {object} RemoveSheet
 * @property {"remove"} kind
 * @property {string} path
 * @property {string | null} branch
 * @property {string} title
 * @property {string | null} space  The space that shows the checkout, if one does.
 * @property {string[]} spaces  Every space that shows it; all of them are closed.
 * @property {boolean} here  That space is the one the dialog was opened from.
 * @property {boolean} missing  The checkout's folder is already gone.
 * @property {string | null} locked
 * @property {import("../flows/remove.js").RemoveChecks | null} checks  null while they are being read.
 * @property {boolean} deleteBranch
 * @property {1 | 2} step  Step 2 lists the work that would be lost; Enter does nothing there.
 */

/**
 * A card over the list.
 *
 * @typedef {FailureSheet
 *   | { kind: "config", problems: import("../core/config.js").ConfigProblem[] }
 *   | { kind: "new-branch", name: string, base: string, layout: string | null, basePicked: boolean }
 *   | { kind: "pulls-off", off: import("../core/github.js").PullsOff, machine: string | null }
 *   | { kind: "approval", plan: import("../flows/create.js").CreatePlan, wanted: Wanted, whole: boolean, shownAt: number }
 *   | { kind: "keys", filter: string }
 *   | RemoveSheet} Sheet
 *   `new-branch`: `layout` is null for the one the rules pick; `basePicked` is whether the person picked `base`.
 *   `pulls-off`: why pull requests are off; `machine` is the repo's.
 *   `approval`: a create whose layout comes from a repo file not approved as it is; `whole` shows the file instead of what it runs;
 *   `shownAt` is when it came up, in milliseconds.
 */

/**
 * @typedef {object} Progress
 * @property {string} title
 * @property {Step[]} steps  Every step the work goes through, in order.
 * @property {Step} step  The one running now.
 * @property {Step[]} done  The steps the work says it has finished; it may skip some of `steps`.
 * @property {string | null} layout  The layout a create lays the space out with, once it is known.
 * @property {import("../core/worktrunk.js").Hook[]} hooks  The repo's own commands the engine runs on the way, which the person approved; shown before they run.
 * @property {number} startedAt
 * @property {string | null} machine
 * @property {boolean} asking  The person asked to stop and has not yet said yes or no.
 * @property {Again} again
 */

/**
 * One line above the list: the repo's machine cannot be used, or work done in
 * the background failed.
 *
 * @typedef {{ kind: "machine", machine: string, login: boolean, why: string | null }
 *   | { kind: "background", step: "fetch" | "read" | "pulls", failure: import("../flows/host.js").Failure }} Banner
 */

/**
 * @typedef {object} State
 * @property {Source} source
 * @property {string} filter
 * @property {string | null} highlight  The key of the row the person moved to; null for the best match.
 * @property {("pulls" | "branches")[]} expanded  The sections the person asked to see in full.
 * @property {import("../core/github.js").Pulls | null} pulls  null until they have been read or were saved.
 * @property {import("../core/github.js").Scope | null} scope  The pull request scope; null until the setting has been applied to what was read.
 * @property {import("../core/home.js").Kept} kept
 * @property {boolean} pullsReading
 * @property {number | null} pullsAt  When pull requests were last asked for, whether or not that worked.
 * @property {boolean} pullsAnswered  Whether gh has answered since the list was opened, switched to or refreshed. Until it has,
 *   a branch row waits under Branches only while highlighted: the first answer may move the others to Pull requests.
 * @property {boolean} accountDropped  The account the pull requests were read as is not to be reused: the person refreshed,
 *   or gh, or a space's download, failed as it. The next read chooses one again.
 * @property {Sheet | null} sheet
 * @property {Page | null} page
 * @property {Progress | null} progress  Set while a space is being created or removed.
 * @property {boolean} abandoned  Work the person stopped is still running the step it was in; until it ends nothing is started, tried again or undone.
 * @property {{ machine: string | null, folder: string } | null} home  The person's home folder on the machine last read from, which that
 *   machine's paths are shortened with; null until it is read.
 * @property {import("../core/keys.js").Command[]} held  Moves and Enter given before the list was there; they run on it once it is, except an Enter that would do more than go to a space.
 * @property {Record<string, import("../core/git.js").Changes>} changes  By checkout path.
 * @property {Record<string, import("../flows/load.js").Details | null>} details  By row key; null while being read.
 * @property {boolean | null} preview  Whether the person turned the preview on or off; null for what the width gives.
 * @property {number} width  The dialog's width in the points the screen is laid out in, whatever the person's zoom.
 * @property {Banner | null} banner
 * @property {import("../core/config.js").ConfigProblem[]} problems  What is wrong in the config files, as the last read found it.
 * @property {RepoFileState | null} repoFile  null when the repo has none.
 * @property {string | null} note  A short answer to a key that had nothing to act on.
 * @property {number | null} reading  Since when the repo is being read.
 * @property {boolean} fetching
 * @property {number | null} fetchedAt
 * @property {string | null} fetchedAs  The account the last background fetch signed in to GitHub as; null for as git would.
 * @property {import("../flows/host.js").Failure | null} fetchFailure  The last background fetch's failure, kept off the banner while
 *   the pull requests may still bring an account to fetch again as.
 * @property {number} now
 * @property {import("../core/home.js").Foldable[]} folded  The Home sections the person folded away.
 * @property {string | null} hovered  The key of the row under the pointer.
 * @property {{ folder: string, machine: string | null } | null} target  Where the repo the person switched to is read from, until git has said where it is; null for the repo of the space the dialog was opened from.
 * @property {import("../core/config.js").Config | null} settings  The config as it was last read, also outside a repo; null until then.
 * @property {import("../core/snapshot.js").SavedProject[]} savedProjects  The projects as saved last time, which the repo page lists until the config is read.
 * @property {Record<string, string | null>} homes  The person's home folder on this computer and on each machine a project is on, by the
 *   machine's key; null while it is being asked. A machine it could not be read on is left out.
 * @property {import("../core/repos.js").KnownRepo[]} known  The repos with a saved list, the one read last first.
 * @property {Record<string, import("../core/repos.js").Scan>} scans  What was found under each machine's root folders, by the machine's name; empty for this computer.
 * @property {Record<string, Record<string, string | null>>} repoOf  By machine name, then by a space's folder that no saved list has: the main checkout of the repo it is in, null while that is being asked.
 * @property {number} generation  Counts the repos switched to; an answer asked for before the last switch is of another repo.
 * @property {number | null} typedAt  When the filter or a new branch's name last changed.
 */

/**
 * What the reading done for the repo on screen finds.
 *
 * @typedef {{ kind: "read", repo: import("../core/git.js").Repo | null, folder: string, config: import("../core/config.js").Config, problems: import("../core/config.js").ConfigProblem[], repoFile: RepoFileState | null }
 *   | { kind: "read-failed", folder: string, failure: import("../flows/host.js").Failure }
 *   | { kind: "home", home: { machine: string | null, folder: string } }
 *   | { kind: "fetched" }
 *   | { kind: "fetch-failed" | "background-failed" | "pulls-failed", failure: import("../flows/host.js").Failure }
 *   | { kind: "pulls", pulls: import("../core/github.js").PullsRead }
 *   | { kind: "changes", path: string, changes: import("../core/git.js").Changes }
 *   | { kind: "details", key: string, details: import("../flows/load.js").Details }
 *   | { kind: "checks", path: string, checks: import("../flows/remove.js").RemoveChecks }
 *   | { kind: "checks-failed", path: string, failure: import("../flows/host.js").Failure }} Answer
 */

/**
 * @typedef {{ kind: "opened", saved: import("../core/snapshot.js").Snapshot | null, known: import("../core/repos.js").KnownRepo[], projects: import("../core/snapshot.js").SavedProject[], home: string }
 *   | { kind: "switched", folder: string, machine: string | null, saved: import("../core/snapshot.js").Snapshot | null }
 *   | { kind: "settings", config: import("../core/config.js").Config, problems: import("../core/config.js").ConfigProblem[] }
 *   | { kind: "scanned", machine: string | null, folders: string[] }
 *   | { kind: "scan-failed", machine: string | null, failure: import("../flows/host.js").Failure }
 *   | { kind: "rescan", machine: string | null }
 *   | { kind: "resolved", machine: string | null, folder: string, main: string }
 *   | { kind: "machine-home", machine: string, folder: string | null }
 *   | { kind: "answer", generation: number, answer: Answer }
 *   | { kind: "fold", section: import("../core/home.js").Foldable }
 *   | { kind: "hovered", key: string, inside: boolean }
 *   | { kind: "row-action", key: string, command: "remove" | "options" }
 *   | { kind: "scope", scope: import("../core/github.js").Scope }
 *   | { kind: "filter" | "name" | "base-filter" | "layout-filter" | "repos-filter" | "keys-filter", text: string }
 *   | { kind: "command", command: import("../core/keys.js").Command, fromScreen?: boolean, fromKey?: boolean }
 *   | { kind: "row-clicked", key: string, clicks: number }
 *   | { kind: "base-wanted" | "layout-wanted" | "whole-file" }
 *   | { kind: "approval", plan: import("../flows/create.js").CreatePlan }
 *   | { kind: "banner-details" }
 *   | { kind: "banner-retry" }
 *   | { kind: "step", step: Step, done: Step[], layout: string | null, hooks: import("../core/worktrunk.js").Hook[] | null }
 *   | { kind: "go-failed", failure: import("../flows/host.js").Failure, project?: string }
 *   | { kind: "create-failed", error: import("../flows/create.js").CreateFailure }
 *   | { kind: "removed" }
 *   | { kind: "remove-failed", error: import("../flows/remove.js").RemoveFailure }
 *   | { kind: "settled", error: import("../flows/create.js").CreateFailure | import("../flows/remove.js").RemoveFailure | null }
 *   | { kind: "resized", width: number, zoom: unknown }
 *   | { kind: "tick", visible: boolean }} Message
 *   `opened`: `projects` as saved last time, `home` the person's home folder on this computer. `machine-home`: the person's home
 *   folder on the machine; null when it could not be read. `go-failed`: `project` is the project whose space it was, when it was one.
 */

/** @typedef {"filter" | "name" | "base" | "layout" | "repos" | "keys"} Field  One of the dialog's text fields. */

/** @typedef {import("../core/config.js").Config["engine"]} EngineName */

/**
 * What `main.js` does after a message.
 *
 * @typedef {{ kind: "read", folder: string, machine: string | null }
 *   | { kind: "fetch", repo: import("../core/git.js").Repo, account: string | null }
 *   | { kind: "pulls", github: import("../core/github.js").GitHubRepo, machine: string | null, limit: number, remembered: { via: string | null, account: string } | null }
 *   | { kind: "changes", repo: import("../core/git.js").Repo, paths: string[] }
 *   | { kind: "details", repo: import("../core/git.js").Repo, key: string, of: import("../flows/load.js").DetailsOf, engine: EngineName }
 *   | { kind: "checks", repo: import("../core/git.js").Repo, checkout: import("../core/git.js").Checkout, engine: EngineName }
 *   | { kind: "create", request: import("../flows/create.js").CreateRequest, engine: EngineName }
 *   | { kind: "approve", plan: import("../flows/create.js").CreatePlan, engine: EngineName }
 *   | { kind: "project", project: import("../core/config.js").Project, replace: string | null }
 *   | { kind: "remove", request: import("../flows/remove.js").RemoveRequest, engine: EngineName }
 *   | { kind: "scan", machine: string | null, roots: string[], depth: number }
 *   | { kind: "resolve", machine: string | null, folders: string[] }
 *   | { kind: "machine-home", machine: string }
 *   | { kind: "settings" }
 *   | { kind: "switch", folder: string, machine: string | null }
 *   | { kind: "stop" }
 *   | { kind: "go", space: string, project?: string }
 *   | { kind: "reveal", child: number }
 *   | { kind: "fill", field: Field, text: string }
 *   | { kind: "focus", field: Field }
 *   | { kind: "save", snapshot: import("../core/snapshot.js").Snapshot }
 *   | { kind: "save-projects", projects: import("../core/snapshot.js").SavedProject[] }
 *   | { kind: "close" }} Effect
 */

/** @typedef {{ state: State, effects: Effect[] }} Outcome */

/** @type {State} */
export const INITIAL_STATE = {
  source: { status: "reading" },
  filter: "",
  highlight: null,
  expanded: [],
  pulls: null,
  scope: null,
  kept: NOTHING_KEPT,
  pullsReading: false,
  pullsAt: null,
  pullsAnswered: false,
  accountDropped: false,
  sheet: null,
  page: null,
  progress: null,
  abandoned: false,
  home: null,
  held: [],
  changes: {},
  details: {},
  preview: null,
  width: 960,
  banner: null,
  problems: [],
  repoFile: null,
  note: null,
  reading: null,
  fetching: false,
  fetchedAt: null,
  fetchedAs: null,
  fetchFailure: null,
  now: 0,
  folded: [],
  hovered: null,
  target: null,
  settings: null,
  savedProjects: [],
  homes: {},
  known: [],
  scans: {},
  repoOf: {},
  generation: 0,
  typedAt: null,
};

/** @param {State} state */
export function isNarrow(state) {
  return state.width < NARROW_BELOW;
}

/**
 * @param {number} pixels  The dialog's width as the window measures it.
 * @param {unknown} zoom  The person's zoom, as the app's settings give it; 1 when it is not a positive number.
 * @returns {number}  The width in the points the screen is laid out in.
 */
export function dialogWidth(pixels, zoom) {
  return pixels / (typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1);
}

/** @param {State} state */
export function previewShown(state) {
  return state.preview ?? !isNarrow(state);
}

/**
 * @param {State} state
 * @returns {string}  What a new branch starts from unless the person picks another base.
 */
function defaultBase(state) {
  return state.source.status === "ready" ? (state.source.config?.newBranchBase ?? state.source.repo.defaultBranch ?? "HEAD") : "HEAD";
}

/**
 * @param {State} state
 * @returns {import("../core/github.js").Scope}  The pull request scope the list shows.
 */
function scopeOf(state) {
  return state.scope ?? defaultScope(state.source.status === "ready" ? state.source.pullScope : "auto", state.pulls);
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @returns {import("../core/home.js").HomeView}  The rows of the Home list, whatever is drawn over it.
 */
function homeOf(state, live) {
  if (state.source.status === "none") {
    return { sections: [], highlighted: null, shown: 0, total: 0, scope: null };
  }
  const ready = state.source.status === "ready" ? state.source : null;
  /** @param {"pulls" | "branches"} section @param {number | undefined} cap */
  const capOf = (section, cap) => (cap === undefined || state.expanded.includes(section) ? null : cap);
  return homeView({
    repo: ready?.repo ?? null,
    live,
    filter: state.filter,
    highlight: state.highlight,
    changes: state.changes,
    base: defaultBase(state),
    pulls: state.pulls,
    pullsPending: state.pullsReading || state.pullsAt === null,
    scope: scopeOf(state),
    kept: state.kept,
    caps: { pulls: capOf("pulls", ready?.pullRows), branches: capOf("branches", ready?.branchRows) },
    folded: state.folded,
  });
}

/**
 * @param {State} state
 * @param {number} now
 * @returns {Outcome}  With the repo's pull requests asked for when they are due: never read yet, the repo is newly on GitHub, or they are older than the setting allows.
 */
function readPullsIfDue(state, now) {
  if (!canChange(state) || state.pullsReading || state.progress !== null) {
    return { state, effects: [] };
  }
  const { github, machine } = state.source.repo;
  if (github === null) {
    return { state, effects: [] };
  }
  const { pullRefreshMinutes: minutes, pullLimit: limit } = state.source.config;
  const { pulls, pullsAt } = state;
  const due =
    pullsAt === null ||
    (pulls?.status === "off" && pulls.off.reason === "not-github") ||
    (minutes > 0 && now - pullsAt >= minutes * MINUTE_MS);
  const remembered =
    pulls?.status === "on" && pulls.account !== null && !state.accountDropped ? { via: pulls.via, account: pulls.account } : null;
  return due
    ? {
        state: { ...state, pullsReading: true, pullsAt: now, accountDropped: false },
        effects: [{ kind: "pulls", github, machine, limit, remembered }],
      }
    : { state, effects: [] };
}

/**
 * @param {State} state  After its last background fetch failed, after the pull requests were read, or as time passes.
 * @returns {Outcome}  The failed fetch is made again once no work is under way, when a remote is written as an https address on
 *   github.com and the pull requests brought an account it did not sign in as that git on the repo's machine can sign in as.
 *   A failure kept off the banner stops being kept once the fetch signed in as an account already, no such remote exists, or the
 *   pull requests brought no such account and are no longer being read; it then goes on the banner, unless one is up already.
 */
function fetchAgain(state) {
  const { banner, fetchFailure: held, source } = state;
  if (state.fetching || source.status !== "ready") {
    return { state, effects: [] };
  }
  const { repo } = source;
  const account = fetchAccount(state.pulls, repo.machine);
  const signsIn = Object.values(repo.github?.remotes ?? {}).some((address) => isGitHubHttps(address));
  const again = signsIn && account !== null && account !== state.fetchedAs;
  const failed = held !== null || (banner?.kind === "background" && banner.step === "fetch");
  /** @type {State} */
  const shown =
    held === null || (signsIn && state.fetchedAs === null && (again || state.pullsReading))
      ? state
      : { ...state, fetchFailure: null, banner: banner ?? { kind: "background", step: "fetch", failure: held } };
  return failed && again && canChange(shown) && shown.progress === null
    ? { state: { ...shown, fetchFailure: null, fetching: true, fetchedAs: account }, effects: [{ kind: "fetch", repo, account }] }
    : { state: shown, effects: [] };
}

/**
 * @param {import("../flows/host.js").Failure} failure
 * @returns {boolean}  Whether a program spacr ran as a GitHub account failed.
 */
function failedAsAccount(failure) {
  return (failure.kind === "program" || failure.kind === "unreadable-output") && failure.invocation.account !== undefined;
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @returns {Effect[]}  Scrolling Home's highlighted row into view, when Home's list is the one in front and has one.
 */
function revealingHome(state, live) {
  const child = state.page === null && state.sheet === null ? highlightedChild(homeOf(state, live)) : -1;
  return child === -1 ? [] : [{ kind: "reveal", child }];
}

/**
 * @param {State} state
 * @returns {Effect[]}  Saving what the list shows, once git has answered.
 */
function saving(state) {
  const { source } = state;
  if (source.status !== "ready" || source.config === null) {
    return [];
  }
  const { repo, readAt, branchRows, pullRows, pullScope } = source;
  return [{ kind: "save", snapshot: { repo, readAt, fetchedAt: state.fetchedAt, branchRows, pullRows, pullScope, pulls: state.pulls } }];
}

/**
 * @param {State} before
 * @param {State} after  With the config read again.
 * @returns {Effect[]}  Saving the projects for the next open's first frame, when the config changed them.
 */
function savingProjects(before, after) {
  const projects = projectsOf(after);
  return JSON.stringify(projects) === JSON.stringify(projectsOf(before)) ? [] : [{ kind: "save-projects", projects }];
}

/**
 * @param {import("../core/home.js").Row} row
 * @returns {Pick<Wanted, "source" | "title" | "pull"> | null}  The space Enter would make on the row; null when it makes none.
 */
export function wantedOf(row) {
  const action = primaryAction(row);
  if (action?.kind !== "create") {
    return null;
  }
  const pull = row.kind === "checkout" || row.kind === "branch" || row.kind === "pull" ? row.pull : null;
  return { source: action.source, title: row.kind === "new" ? row.name : row.title, pull };
}

/**
 * The layout the rules pick for a space to make, and the space's values
 * as far as they are known before anything is read: a checkout's path is
 * known only once it is there or planned.
 *
 * @param {State} state
 * @param {Pick<Wanted, "source" | "pull">} wanted
 * @returns {{ picked: import("../core/config.js").NamedLayout, values: import("../core/template.js").Values } | null}  null before git has answered.
 */
export function layoutChoice(state, { source, pull }) {
  if (!canChange(state)) {
    return null;
  }
  const { repo, config } = state.source;
  const facts = ruleFacts(source, pull, repo);
  const branch = source.kind === "pull" ? (pull?.head ?? null) : source.branch;
  const planned = source.kind === "new" ? state.details[`new:${source.branch}`] : null;
  const worktree = source.kind === "checkout" ? source.path : planned?.kind === "planned" && planned.path !== null ? planned.path : null;
  const base = source.kind === "new" ? source.base : (pull?.base ?? repo.defaultBranch);
  return {
    picked: pickLayout(config, facts),
    values: spaceValues({ repo, source: facts.source, branch, base, worktree, pull }),
  };
}

/**
 * @param {State} state
 * @returns {Pick<Wanted, "source" | "pull">}  What the layout chooser picks for.
 */
export function chooserFor(state) {
  const { page, sheet } = state;
  if (page?.kind === "layouts" && page.target.kind === "create") {
    return page.target.wanted;
  }
  const branch = sheet?.kind === "new-branch" ? sheet.name.trim() : "";
  const base = sheet?.kind === "new-branch" ? sheet.base : defaultBase(state);
  return { source: { kind: "new", branch, base }, pull: null };
}

/**
 * @param {State} state
 * @returns {import("../core/snapshot.js").SavedProject[]}  The projects the repo page lists: the config's once it is read, else those saved last time.
 */
export function projectsOf({ settings, savedProjects }) {
  return settings === null
    ? savedProjects
    : settings.projects.map(({ name, folder, machine, description, layout }) => ({
        name,
        folder,
        machine,
        description,
        layout: layout.name,
      }));
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @returns {boolean}  Whether the space the person is in is one of the projects'.
 */
function inProject(state, live) {
  return projectsOf(state).some(
    (project) =>
      projectSpaces(live, project, state.homes[machineKey(project.machine)] ?? null)?.some((space) => space.id === live.focused?.space) ===
      true,
  );
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @param {string | null} machine  The project's.
 * @returns {"finishing" | "reading" | "away" | null}  What keeps Enter from opening a project's space on the machine now: stopped work
 *   still running, the config or the machine's home folder still being read, or the machine out of reach; null when nothing does.
 */
export function projectWaits(state, live, machine) {
  if (state.abandoned) {
    return "finishing";
  }
  if (state.settings === null || state.homes[machineKey(machine)] === null) {
    return "reading";
  }
  return live.machines.some((each) => each.name === machine && each.away) ? "away" : null;
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @returns {import("../core/home.js").HomeView}  The list on screen: the base picker's, the layout chooser's or the repo page's when one is up, else Home's.
 */
export function viewOf(state, live) {
  const { page, sheet, source } = state;
  if (page?.kind === "repos") {
    return reposView({
      live,
      known: state.known,
      scans: state.scans,
      repoOf: state.repoOf,
      current: source.status === "ready" ? source.repo : null,
      projects: projectsOf(state),
      homes: state.homes,
      filter: page.filter,
      highlight: page.highlight,
    });
  }
  if (page === null || source.status !== "ready") {
    return homeOf(state, live);
  }
  if (page.kind === "base") {
    return baseView(source.repo, sheet?.kind === "new-branch" ? sheet.base : defaultBase(state), page.filter, page.highlight);
  }
  const choice = layoutChoice(state, chooserFor(state));
  return layoutsView(
    source.config?.layouts ?? [],
    choice?.picked.name ?? "default",
    state.repoFile !== null && !state.repoFile.approved,
    page.filter,
    page.highlight,
  );
}

/**
 * @param {State} state
 * @returns {state is State & { source: { status: "ready", config: import("../core/config.js").Config } }}  Whether spaces can be made and removed: git has answered, the repo's machine can be used, and no stopped work is still running.
 */
export function canChange(state) {
  return state.source.status === "ready" && state.source.config !== null && state.banner?.kind !== "machine" && !state.abandoned;
}

/**
 * @param {RemoveSheet} sheet
 * @returns {{ dirty: boolean, unpushed: boolean, unmerged: boolean, submodules: boolean, any: boolean }}  What removing would lose or force; `any` sends the person to the second step.
 */
export function lossOf({ checks, deleteBranch }) {
  const dirty = checks !== null && checks.changes.changed + checks.changes.untracked > 0;
  const unpushed = checks !== null && (checks.unpushed.total > 0 || checks.unpushedSubmodules.length > 0);
  const unmerged = checks !== null && deleteBranch && checks.unmerged.total > 0;
  const submodules = checks !== null && checks.submodules.length > 0;
  return { dirty, unpushed, unmerged, submodules, any: dirty || unpushed || unmerged || submodules };
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @returns {{ retry: boolean, open: string | null, undo: string | null, pick: boolean }}
 *   What the failure sheet offers: trying again, the space to open as it is, the checkout to remove again, and another layout when the layout is what failed.
 */
export function failureActions(state, live) {
  const again = state.sheet?.kind === "failure" ? state.sheet.again : null;
  if (again === null || state.sheet?.kind !== "failure") {
    return { retry: false, open: null, undo: null, pick: false };
  }
  if (again.kind === "read") {
    return { retry: true, open: null, undo: null, pick: false };
  }
  if (again.kind === "project") {
    const project = state.settings?.projects.find((each) => each.name === again.name);
    const [space] = project === undefined ? [] : (projectSpaces(live, project, state.homes[machineKey(project.machine)] ?? null) ?? []);
    return {
      retry: project !== undefined && projectWaits(state, live, project.machine) === null,
      open: space?.id ?? null,
      undo: null,
      pick: false,
    };
  }
  const retry = canChange(state);
  if (again.kind === "remove") {
    return { retry, open: null, undo: null, pick: false };
  }
  const { source } = again;
  const made = homeOf({ ...state, filter: "" }, live)
    .sections.flatMap((section) => section.rows)
    .find((row) => {
      if (row.kind !== "checkout") {
        return false;
      }
      switch (source.kind) {
        case "checkout":
          return row.path === source.path;
        case "pull":
          return row.pull?.number === source.number;
        case "branch":
        case "remote":
        case "new":
          return row.branch === source.branch;
      }
    });
  const checkout = made?.kind === "checkout" ? made : null;
  const { step, failure } = state.sheet;
  const ofLayout = ["no-layout", "agents-unread", "agent-unknown", "agent-missing", "unsafe-value"].includes(failure.kind);
  return {
    retry,
    open: checkout?.space ?? null,
    undo: checkout !== null && !checkout.main && state.sheet.done.includes("checkout") && retry ? checkout.path : null,
    pick: retry && (step === "space" || step === "layout" || (step === "plan" && ofLayout)),
  };
}

/**
 * @param {Again} again
 * @param {Step} step  The step the work stopped at.
 * @returns {Again}  What is left to do: a remove that got to its branch has taken the checkout away.
 */
function leftOf(again, step) {
  return again.kind === "remove" && step === "branch" ? { ...again, gone: true } : again;
}

/**
 * @param {State} state
 * @param {Again | null | undefined} again  The work that ended; only a remove's checkout is taken off.
 * @returns {State}  The state without the checkout the remove deleted, so its row and preview are gone before git is read again.
 */
function withoutRemoved(state, again) {
  if (again?.kind !== "remove" || state.source.status !== "ready") {
    return state;
  }
  const { repo } = state.source;
  return { ...state, source: { ...state.source, repo: { ...repo, checkouts: repo.checkouts.filter(({ path }) => path !== again.path) } } };
}

/**
 * @param {import("../flows/host.js").Failure} failure
 * @returns {Banner | null}  The banner for a failure that is the machine's, not the program's.
 */
function machineBanner(failure) {
  if (failure.kind !== "program" || failure.outcome.kind !== "not-run" || failure.invocation.machine === null) {
    return null;
  }
  const { machine } = failure.invocation;
  if (failure.outcome.reason === "machine-unreachable") {
    return { kind: "machine", machine, login: false, why: failure.outcome.why };
  }
  return failure.outcome.reason === "machine-needs-login" ? { kind: "machine", machine, login: true, why: null } : null;
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @param {number} now
 * @returns {Outcome}
 */
function read(state, live, now) {
  // A saved list may be of a repo that has since moved, so only a list git gave says where to read again.
  if (state.source.status === "ready" && state.source.config !== null) {
    const { main, machine } = state.source.repo;
    return { state: { ...state, reading: now }, effects: [{ kind: "read", folder: main, machine }] };
  }
  if (state.target !== null) {
    const { folder, machine } = state.target;
    return { state: { ...state, reading: now }, effects: [{ kind: "read", folder, machine }] };
  }
  const space = live.spaces.find((candidate) => candidate.id === live.focused?.space);
  if (space === undefined) {
    const repos = openRepos(
      {
        ...state,
        source: { status: "none", notice: "No space is open. Pick a repo, or open a space in one." },
        reading: null,
      },
      live,
    );
    /** @type {Effect[]} */
    const settings = state.settings === null ? [{ kind: "settings" }] : [];
    return { state: repos.state, effects: [...repos.effects, ...settings] };
  }
  return {
    state: { ...state, source: state.source.status === "ready" ? state.source : { status: "reading" }, reading: now },
    effects: [{ kind: "read", folder: spaceFolder(space, live.panes), machine: space.machine }],
  };
}

/**
 * @param {State} state
 * @param {import("../core/snapshot.js").Snapshot | null} saved  What was saved for the repo to show.
 * @param {import("../core/live.js").Live} live
 * @param {number} now
 * @returns {Outcome}  The saved list on screen when there is one, and the repo read again behind it. In a project's space outside git
 *   with no saved list, the repo page, with nothing read but the config.
 */
function opened(state, saved, live, now) {
  if (saved === null) {
    const space = live.spaces.find((candidate) => candidate.id === live.focused?.space);
    if (state.target === null && space?.branch === null && inProject(state, live)) {
      const folder = state.homes[machineKey(null)] ?? null;
      const home = folder === null ? state.home : { machine: null, folder };
      const repos = openRepos({ ...state, source: { status: "none", notice: null }, home }, live);
      /** @type {Effect[]} */
      const settings = state.settings === null ? [{ kind: "settings" }] : [];
      return { state: repos.state, effects: [...repos.effects, ...settings] };
    }
    return read(state, live, now);
  }
  const { repo, readAt, fetchedAt, branchRows, pullRows, pullScope, pulls } = saved;
  return read(
    {
      ...state,
      source: { status: "ready", repo, config: null, readAt, branchRows, pullRows, pullScope },
      fetchedAt,
      pulls,
      pullsAt: pulls?.readAt ?? null,
      scope: pulls === null ? null : defaultScope(pullScope, pulls),
    },
    live,
    now,
  );
}

/**
 * @param {State} state
 * @param {number} now
 * @returns {boolean}  Whether the repo's remotes are due to be fetched in the background.
 */
function fetchDue(state, now) {
  if (!canChange(state) || state.fetching || state.reading !== null || state.progress !== null) {
    return false;
  }
  const minutes = state.source.config.fetchIntervalMinutes;
  return minutes > 0 && now - (state.fetchedAt ?? 0) >= minutes * MINUTE_MS;
}

/**
 * @param {State} state
 * @param {Wanted} wanted
 * @param {string | null} replace  The half-made space of an earlier try, which the create closes first.
 * @param {number} now
 * @returns {Outcome}
 */
function startCreate(state, wanted, replace, now) {
  if (state.abandoned) {
    return { state: { ...state, note: STILL_FINISHING }, effects: [] };
  }
  if (!canChange(state)) {
    return { state, effects: [] };
  }
  const { repo, config } = state.source;
  const { source, pull, layout, repoFile } = wanted;
  return {
    state: { ...state, sheet: null, page: null, progress: createProgress(wanted, repo.machine, [], now) },
    effects: [{ kind: "create", request: { repo, source, pull, layout, repoFile, replace }, engine: config.engine }],
  };
}

/**
 * @param {Wanted} wanted
 * @param {string | null} machine
 * @param {Step[]} done  The steps already done.
 * @param {number} now
 * @returns {Progress}  A create's progress, on the first step not done.
 */
function createProgress(wanted, machine, done, now) {
  const steps = createSteps(wanted.source);
  return {
    title: `${wanted.source.kind === "checkout" ? "Opening a space on" : "Creating a space for"} ${wanted.title}`,
    steps,
    step: steps.find((step) => !done.includes(step)) ?? steps[0],
    done,
    layout: wanted.layout,
    hooks: [],
    startedAt: now,
    machine,
    asking: false,
    again: { kind: "create", ...wanted },
  };
}

/**
 * @param {{ kind: "create" } & Wanted} again
 * @returns {Wanted}
 */
function wantedAgain({ source, title, pull, layout, repoFile, basePicked }) {
  return { source, title, pull, layout, repoFile, basePicked };
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @param {string} name  The project's.
 * @param {string | null} replace  The half-made space of an earlier try, which the work closes first.
 * @param {number} now
 * @returns {Outcome}  The project's space opened, unless something keeps that from starting now.
 */
function startProject(state, live, name, replace, now) {
  const project = state.settings?.projects.find((each) => each.name === name);
  const waits = projectWaits(state, live, project?.machine ?? null);
  if (waits === "finishing") {
    return { state: { ...state, note: STILL_FINISHING }, effects: [] };
  }
  if (project === undefined || waits !== null) {
    return { state, effects: [] };
  }
  return {
    state: {
      ...state,
      sheet: null,
      page: null,
      progress: {
        title: `Opening a space for ${name}`,
        steps: PROJECT_STEPS,
        step: "plan",
        done: [],
        layout: project.layout.name,
        hooks: [],
        startedAt: now,
        machine: project.machine,
        asking: false,
        again: { kind: "project", name },
      },
    },
    effects: [{ kind: "project", project, replace }],
  };
}

/**
 * @param {State} state
 * @param {LayoutTarget} target
 * @returns {Outcome}  The layout chooser, for a space to make or for the new-branch sheet, over the sheet it was opened from, which Back returns to.
 */
function chooseLayout(state, target) {
  return canChange(state)
    ? {
        state: { ...state, page: { kind: "layouts", filter: "", highlight: null, target } },
        effects: [
          { kind: "fill", field: "layout", text: "" },
          { kind: "focus", field: "layout" },
        ],
      }
    : { state, effects: [] };
}

/**
 * @param {State} state
 * @returns {Outcome}  With each machine's root folders searched for repos, unless they are being searched or were.
 */
function scanning(state) {
  const { settings } = state;
  if (settings === null || state.page?.kind !== "repos") {
    return { state, effects: [] };
  }
  /** @type {[string | null, string[]][]} */
  const roots = [[null, settings.roots], ...Object.entries(settings.machineRoots)];
  const due = roots.filter(([machine, folders]) => folders.length > 0 && !(machineKey(machine) in state.scans));
  return {
    state: {
      ...state,
      scans: { ...state.scans, ...Object.fromEntries(due.map(([machine]) => [machineKey(machine), { status: "reading" }])) },
    },
    effects: due.map(([machine, folders]) => ({ kind: "scan", machine, roots: folders, depth: settings.rootDepth })),
  };
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @returns {Outcome}  On the repo page, with the home folder asked for on each machine Herdr knows that a project is on, unless it is
 *   known or being asked.
 */
function readingHomes(state, live) {
  if (state.page?.kind !== "repos") {
    return { state, effects: [] };
  }
  const due = [
    ...new Set(
      projectsOf(state).flatMap(({ machine }) =>
        machine !== null && live.machines.some((each) => each.name === machine) && !(machineKey(machine) in state.homes) ? [machine] : [],
      ),
    ),
  ];
  return {
    state: { ...state, homes: { ...state.homes, ...Object.fromEntries(due.map((machine) => [machineKey(machine), null])) } },
    effects: due.map((machine) => ({ kind: "machine-home", machine })),
  };
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @returns {Outcome}  The repo page, with what it knows already, and behind it the machines' root folders searched, git asked which repo
 *   each space no saved list has is in, and the home folders the projects need asked for.
 */
function openRepos(state, live) {
  const scanned = scanning({ ...state, page: { kind: "repos", filter: "", highlight: null }, sheet: null });
  const opened = readingHomes(scanned.state, live);
  const unknown = unlistedSpaces(live, state.known, projectsOf(state), state.homes).filter(
    ({ machine, folder }) => !(folder in (state.repoOf[machineKey(machine)] ?? {})),
  );
  /** @type {Record<string, Record<string, string | null>>} */
  const repoOf = { ...opened.state.repoOf };
  /** @type {Map<string | null, string[]>} */
  const asked = new Map();
  for (const { machine, folder } of unknown) {
    const key = machineKey(machine);
    repoOf[key] = { ...repoOf[key], [folder]: null };
    asked.set(machine, [...(asked.get(machine) ?? []), folder]);
  }
  return {
    state: { ...opened.state, repoOf },
    effects: [
      { kind: "fill", field: "repos", text: "" },
      { kind: "focus", field: "repos" },
      ...scanned.effects,
      ...opened.effects,
      ...[...asked].map(([machine, folders]) => /** @type {Effect} */ ({ kind: "resolve", machine, folders })),
    ],
  };
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @param {string} path
 * @returns {Outcome}  The Remove sheet for the checkout, with its checks asked for.
 */
function askRemove(state, live, path) {
  const row = homeOf({ ...state, filter: "" }, live)
    .sections.flatMap((section) => section.rows)
    .find((candidate) => candidate.kind === "checkout" && candidate.path === path);
  const checkout = state.source.status === "ready" ? state.source.repo.checkouts.find((candidate) => candidate.path === path) : undefined;
  if (!canChange(state) || row?.kind !== "checkout" || checkout === undefined) {
    return { state: { ...state, sheet: null }, effects: [] };
  }
  if (row.main) {
    return { state: { ...state, sheet: null, note: "The main checkout can't be removed." }, effects: [] };
  }
  return {
    state: {
      ...state,
      sheet: {
        kind: "remove",
        path,
        branch: row.branch,
        title: row.title,
        space: row.space,
        spaces:
          row.space === null
            ? []
            : spacesShowing(
                live,
                state.source.repo.machine,
                state.source.repo.checkouts.map((each) => each.path),
                path,
              ).map(({ id }) => id),
        here: row.here,
        missing: row.missing,
        locked: checkout.locked,
        checks: null,
        deleteBranch: false,
        step: 1,
      },
    },
    effects: [{ kind: "checks", repo: state.source.repo, checkout, engine: state.source.config.engine }],
  };
}

/**
 * @param {State} state
 * @param {RemoveSheet} sheet
 * @param {boolean} confirmedLoss  The person confirmed the second step.
 * @param {number} now
 * @returns {Outcome}
 */
function startRemove(state, sheet, confirmedLoss, now) {
  if (state.abandoned) {
    return { state: { ...state, note: STILL_FINISHING }, effects: [] };
  }
  if (!canChange(state) || sheet.checks === null || sheet.locked !== null || sheet.checks.unapproved.length > 0) {
    return { state, effects: [] };
  }
  const loss = lossOf(sheet);
  const branch =
    sheet.deleteBranch && sheet.branch !== null
      ? { name: sheet.branch, unmerged: confirmedLoss && (loss.unmerged || loss.unpushed) }
      : null;
  /** @type {Step[]} */
  const steps = ["remove"];
  if (sheet.spaces.length > 0) {
    steps.unshift("close");
  }
  if (branch !== null) {
    steps.push("branch");
  }
  return {
    state: {
      ...state,
      sheet: null,
      progress: {
        title: `Removing ${sheet.title}`,
        steps,
        step: sheet.spaces.length === 0 ? "remove" : "close",
        done: [],
        layout: null,
        hooks: sheet.checks.hooks,
        startedAt: now,
        machine: state.source.repo.machine,
        asking: false,
        again: { kind: "remove", path: sheet.path, branch, gone: false },
      },
    },
    effects: [
      {
        kind: "remove",
        request: {
          repo: state.source.repo,
          checkout: { path: sheet.path, branch: sheet.branch },
          spaces: sheet.spaces,
          gone: false,
          force: confirmedLoss && (loss.dirty || loss.submodules),
          branch: branch === null ? "keep" : branch.unmerged ? "delete-unmerged" : "delete",
        },
        engine: state.source.config.engine,
      },
    ],
  };
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @param {number} now
 * @returns {Outcome}  What Enter does on the highlighted Home row.
 */
function confirmRow(state, live, now) {
  const row = homeOf(state, live).highlighted;
  const action = primaryAction(row);
  switch (action?.kind) {
    case undefined:
      return { state, effects: [] };
    case "go":
      return { state, effects: [{ kind: "go", space: action.space }] };
    case "expand":
      return { state: { ...state, expanded: [...state.expanded, action.section], highlight: null }, effects: [] };
    case "unfold":
      return folding(state, live, action.section);
    case "switch":
    case "project":
      return { state, effects: [] };
    case "scope":
      return { state: { ...state, scope: action.scope, kept: NOTHING_KEPT, highlight: null }, effects: [] };
    case "pulls-off":
      return state.pulls?.status === "off"
        ? {
            state: {
              ...state,
              sheet: {
                kind: "pulls-off",
                off: state.pulls.off,
                machine: state.source.status === "ready" ? state.source.repo.machine : null,
              },
            },
            effects: [],
          }
        : { state, effects: [] };
    case "options":
      return newBranchSheet(state, "");
    case "create": {
      const wanted = row === null ? null : wantedOf(row);
      return wanted === null
        ? { state, effects: [] }
        : startCreate(state, { ...wanted, layout: null, repoFile: true, basePicked: false }, null, now);
    }
  }
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @param {import("../core/home.js").Foldable} section
 * @returns {Outcome}  With the section folded away, or unfolded again, while the filter is empty; the highlight goes to its first row, and stays on screen.
 */
function folding(state, live, section) {
  if (state.filter.trim() !== "") {
    return { state: { ...state, note: "Sections fold only while the filter is empty." }, effects: [] };
  }
  const folded = state.folded.includes(section) ? state.folded.filter((each) => each !== section) : [...state.folded, section];
  const next = { ...state, folded };
  const first = homeOf(next, live).sections.find((each) => each.id === section)?.rows[0];
  const moved = first === undefined ? next : { ...next, highlight: first.key };
  return { state: moved, effects: [{ kind: "reveal", child: highlightedChild(homeOf(moved, live)) }] };
}

/**
 * @param {State} state
 * @param {string} name
 * @returns {Outcome}  The new-branch sheet, with the name filled in.
 */
function newBranchSheet(state, name) {
  return canChange(state)
    ? {
        state: { ...state, sheet: { kind: "new-branch", name, base: defaultBase(state), layout: null, basePicked: false } },
        effects: [
          { kind: "fill", field: "name", text: name },
          { kind: "focus", field: "name" },
        ],
      }
    : { state, effects: [] };
}

/**
 * @param {import("../core/keys.js").Command} command
 * @returns {import("../core/home.js").Move | null}  The move the command makes in a list; null for a command that is no move.
 */
function movement(command) {
  return MOVES.find((move) => move === command) ?? null;
}

/**
 * @param {Page | null} page
 * @returns {Field}  The text field of the list on screen.
 */
export function fieldOf(page) {
  return page === null ? "filter" : PAGE_FIELDS[page.kind];
}

/**
 * @param {State} state
 * @param {import("../core/keys.js").Command} command
 * @param {import("../core/live.js").Live} live
 * @param {number} now
 * @returns {Outcome}  What a command other than a move does on the repo page: Enter shows the repo on Home, or goes to a project's
 *   space or opens it, Escape goes back to Home, or closes when there is none, and Refresh reads the config again and searches the roots again.
 */
function reposCommand(state, command, live, now) {
  if (command === "back" || command === "repos") {
    if (state.source.status === "none") {
      return command === "back" ? { state, effects: [{ kind: "close" }] } : { state, effects: [] };
    }
    return { state: { ...state, page: null }, effects: [{ kind: "focus", field: "filter" }] };
  }
  if (command === "confirm") {
    const row = viewOf(state, live).highlighted;
    const action = primaryAction(row);
    if (action?.kind === "go" && row?.kind === "project") {
      return { state, effects: [{ kind: "go", space: action.space, project: row.title }] };
    }
    if (action?.kind === "project") {
      return startProject(state, live, action.name, null, now);
    }
    if (action?.kind !== "switch") {
      return { state, effects: [] };
    }
    const shown = state.source.status === "ready" ? state.source.repo : undefined;
    if (shown?.machine === action.machine && shown.main === action.folder) {
      return { state: { ...state, page: null }, effects: [{ kind: "focus", field: "filter" }] };
    }
    return { state, effects: [{ kind: "switch", folder: action.folder, machine: action.machine }] };
  }
  if (command === "refresh") {
    const scans = Object.fromEntries(Object.entries(state.scans).filter(([, scan]) => scan.status === "reading"));
    return { state: { ...state, scans }, effects: [{ kind: "settings" }] };
  }
  if (command === "preview") {
    return { state: { ...state, preview: !previewShown(state) }, effects: [] };
  }
  return { state, effects: [] };
}

/**
 * @param {State} state
 * @param {import("../core/keys.js").Command} command
 * @param {import("../core/live.js").Live} live
 * @param {number} now
 * @returns {Outcome}
 */
function runCommand(state, command, live, now) {
  const { progress, sheet, page } = state;
  if (progress !== null) {
    if (command === "back") {
      return { state: { ...state, progress: { ...progress, asking: !progress.asking } }, effects: [] };
    }
    if (command !== "confirm" || !progress.asking) {
      return { state, effects: [] };
    }
    /** @type {State} */
    const left = {
      ...state,
      progress: null,
      abandoned: true,
      sheet: {
        kind: "failure",
        step: progress.step,
        done: progress.done,
        failure: { kind: "stopped" },
        again: leftOf(progress.again, progress.step),
        made: null,
      },
    };
    const stopped = progress.again.kind === "project" ? { state: left, effects: [] } : read(left, live, now);
    return { state: stopped.state, effects: [{ kind: "stop" }, ...stopped.effects] };
  }
  if (sheet?.kind === "keys") {
    return command === "back" || command === "confirm" || command === "keys"
      ? {
          state: { ...state, sheet: null },
          effects: [{ kind: "focus", field: fieldOf(page) }, ...revealingHome({ ...state, sheet: null }, live)],
        }
      : { state, effects: [] };
  }
  if (command === "keys") {
    return sheet === null
      ? {
          state: { ...state, sheet: { kind: "keys", filter: "" } },
          effects: [
            { kind: "fill", field: "keys", text: "" },
            { kind: "focus", field: "keys" },
          ],
        }
      : { state, effects: [] };
  }
  if (command === "repos" && sheet === null && page === null) {
    return openRepos(state, live);
  }
  const move = movement(command);
  if (page !== null && move !== null) {
    const row = moveHighlight(viewOf(state, live), move);
    const moved = { ...state, page: { ...page, highlight: row?.key ?? null } };
    return { state: moved, effects: [{ kind: "reveal", child: highlightedChild(viewOf(moved, live)) }] };
  }
  if (page?.kind === "repos") {
    return reposCommand(state, command, live, now);
  }
  if (page !== null) {
    /** @type {Effect[]} */
    const returned = [{ kind: "focus", field: sheet?.kind === "new-branch" ? "name" : "filter" }];
    if (command === "back") {
      return { state: { ...state, page: null }, effects: returned };
    }
    const view = viewOf(state, live);
    const picked = view.highlighted;
    if (command === "confirm" && picked !== null) {
      if (page.kind === "layouts" && page.target.kind === "create") {
        return startCreate(state, { ...page.target.wanted, layout: picked.title }, page.target.replace, now);
      }
      if (sheet?.kind === "new-branch") {
        const chosen = page.kind === "base" ? { base: picked.title, basePicked: true } : { layout: picked.title };
        return { state: { ...state, page: null, sheet: { ...sheet, ...chosen } }, effects: returned };
      }
      return { state, effects: [] };
    }
    if (command === "preview" && page.kind === "layouts") {
      return { state: { ...state, preview: !previewShown(state) }, effects: [] };
    }
    return { state, effects: [] };
  }
  /** @type {Outcome} */
  const closed = {
    state: { ...state, sheet: null },
    effects: [{ kind: "focus", field: "filter" }, ...revealingHome({ ...state, sheet: null }, live)],
  };
  switch (sheet?.kind) {
    case undefined:
      break;
    case "config":
      return command === "back" || command === "confirm" ? closed : { state, effects: [] };
    case "pulls-off": {
      if (command === "back") {
        return closed;
      }
      if (command !== "confirm" && command !== "retry") {
        return { state, effects: [] };
      }
      const again = read({ ...state, sheet: null, pullsAt: null }, live, now);
      return { state: again.state, effects: [...again.effects, { kind: "focus", field: "filter" }, ...revealingHome(again.state, live)] };
    }
    case "approval": {
      if (command === "back") {
        return closed;
      }
      if (command === "skip") {
        const { wanted } = sheet;
        const ready = state.source.status === "ready" ? state.source : null;
        const source =
          wanted.source.kind === "new" && !wanted.basePicked
            ? { ...wanted.source, base: ready?.config?.ownNewBranchBase ?? ready?.repo.defaultBranch ?? "HEAD" }
            : wanted.source;
        return startCreate(state, { ...wanted, source, layout: null, repoFile: false }, sheet.plan.request.replace, now);
      }
      if (command !== "approve") {
        // Enter is inert here: only A, or a click on Approve, runs what the repo file says.
        return { state, effects: [] };
      }
      if (state.abandoned) {
        return { state: { ...state, note: STILL_FINISHING }, effects: [] };
      }
      return canChange(state)
        ? {
            state: {
              ...state,
              sheet: null,
              progress: {
                ...createProgress(sheet.wanted, state.source.repo.machine, ["plan"], now),
                layout: sheet.plan.layout.name,
                hooks: sheet.plan.hooks,
              },
            },
            effects: [{ kind: "approve", plan: sheet.plan, engine: state.source.config.engine }],
          }
        : { state, effects: [] };
    }
    case "failure": {
      const actions = failureActions(state, live);
      const again = sheet.again?.kind === "create" ? sheet.again : null;
      if (command === "pick_layout" && actions.pick && again !== null) {
        return chooseLayout(state, { kind: "create", wanted: wantedAgain(again), replace: sheet.made });
      }
      if (command === "retry" && actions.retry && sheet.again !== null) {
        switch (sheet.again.kind) {
          case "read":
            return read({ ...state, sheet: null }, live, now);
          case "create":
            return startCreate(state, wantedAgain(sheet.again), sheet.made, now);
          case "project":
            return startProject(state, live, sheet.again.name, sheet.made, now);
          case "remove": {
            const { path, branch, gone } = sheet.again;
            if (!gone || branch === null || !canChange(state)) {
              return askRemove(state, live, path);
            }
            return {
              state: {
                ...state,
                sheet: null,
                progress: {
                  title: `Deleting the branch ${branch.name}`,
                  steps: ["branch"],
                  step: "branch",
                  done: [],
                  layout: null,
                  hooks: [],
                  startedAt: now,
                  machine: state.source.repo.machine,
                  asking: false,
                  again: sheet.again,
                },
              },
              effects: [
                {
                  kind: "remove",
                  request: {
                    repo: state.source.repo,
                    checkout: { path, branch: branch.name },
                    spaces: [],
                    gone,
                    force: false,
                    branch: branch.unmerged ? "delete-unmerged" : "delete",
                  },
                  engine: state.source.config.engine,
                },
              ],
            };
          }
        }
      }
      if (command === "open_as_is" && actions.open !== null) {
        const project = sheet.again?.kind === "project" ? { project: sheet.again.name } : {};
        return { state, effects: [{ kind: "go", space: actions.open, ...project }] };
      }
      if (command === "undo" && actions.undo !== null) {
        return askRemove(state, live, actions.undo);
      }
      if (command !== "back" && command !== "confirm") {
        return { state, effects: [] };
      }
      if (sheet.again?.kind !== "project") {
        return closed;
      }
      const { name } = sheet.again;
      const repos = openRepos(state, live);
      const project = viewOf(repos.state, live)
        .sections.flatMap((section) => section.rows)
        .find((row) => row.kind === "project" && row.title === name);
      /** @type {State} */
      const back = { ...repos.state, page: { kind: "repos", filter: "", highlight: project?.key ?? null } };
      return { state: back, effects: [...repos.effects, { kind: "reveal", child: highlightedChild(viewOf(back, live)) }] };
    }
    case "new-branch": {
      if (command === "back") {
        return closed;
      }
      if (command !== "confirm" || state.source.status !== "ready") {
        return { state, effects: [] };
      }
      const { repo } = state.source;
      const { action } = nameCheck(repo, live, sheet.name, sheet.base, fetchAccount(state.pulls, repo.machine));
      if (action?.kind === "go") {
        return { state, effects: [{ kind: "go", space: action.space }] };
      }
      return action?.kind === "create"
        ? startCreate(
            state,
            {
              source: action.source,
              title: sheet.name.trim(),
              pull: null,
              layout: sheet.layout,
              repoFile: true,
              basePicked: sheet.basePicked,
            },
            null,
            now,
          )
        : { state, effects: [] };
    }
    case "remove":
      if (command === "back") {
        return closed;
      }
      if (sheet.step === 2) {
        // Enter is inert here: only the key that names the loss, or a click on its button, deletes.
        return command === "confirm_loss" ? startRemove(state, sheet, true, now) : { state, effects: [] };
      }
      if (command === "toggle_branch" && sheet.branch !== null) {
        return { state: { ...state, sheet: { ...sheet, deleteBranch: !sheet.deleteBranch } }, effects: [] };
      }
      if (command !== "confirm" || sheet.checks === null || sheet.locked !== null || sheet.checks.unapproved.length > 0) {
        return { state, effects: [] };
      }
      return lossOf(sheet).any ? { state: { ...state, sheet: { ...sheet, step: 2 } }, effects: [] } : startRemove(state, sheet, false, now);
  }
  if (command === "back") {
    return state.filter === "" || state.source.status === "none"
      ? { state, effects: [{ kind: "close" }] }
      : { state: { ...state, filter: "", highlight: null }, effects: [{ kind: "fill", field: "filter", text: "" }] };
  }
  if (state.source.status === "reading") {
    const held = movement(command) !== null || command === "confirm";
    return { state: held ? { ...state, held: [...state.held, command] } : state, effects: [] };
  }
  const row = homeOf(state, live).highlighted;
  switch (command) {
    case "confirm":
      return confirmRow(state, live, now);
    case "options": {
      if (row?.kind === "new") {
        return newBranchSheet(state, row.name);
      }
      const wanted = row === null ? null : wantedOf(row);
      return wanted === null
        ? { state, effects: [] }
        : chooseLayout(state, { kind: "create", wanted: { ...wanted, layout: null, repoFile: true, basePicked: false }, replace: null });
    }
    case "remove":
      return row?.kind === "checkout" ? askRemove(state, live, row.path) : { state: { ...state, note: "Not a space" }, effects: [] };
    case "refresh": {
      if (state.source.status !== "ready" || state.fetching) {
        return { state, effects: [] };
      }
      const { repo } = state.source;
      const account = fetchAccount(state.pulls, repo.machine);
      return {
        state: {
          ...state,
          fetching: true,
          fetchedAs: account,
          kept: NOTHING_KEPT,
          pullsAt: null,
          pullsAnswered: false,
          accountDropped: true,
          details: {},
        },
        effects: [{ kind: "fetch", repo, account }],
      };
    }
    case "scope_next":
    case "scope_prev": {
      if (state.pulls?.status === "off") {
        return { state, effects: [] };
      }
      const scope = (command === "scope_next" ? SCOPE_AFTER : SCOPE_BEFORE)[scopeOf(state)];
      return { state: { ...state, scope, kept: NOTHING_KEPT }, effects: [] };
    }
    case "preview":
      return { state: { ...state, preview: !previewShown(state) }, effects: [] };
    case "fold": {
      const section =
        row?.kind === "folded"
          ? row.section
          : homeOf(state, live).sections.find((each) => each.rows.some((one) => one.key === row?.key))?.id;
      return section === "spaces" || section === "pulls" || section === "branches" ? folding(state, live, section) : { state, effects: [] };
    }
    case "confirm_loss":
    case "toggle_branch":
    case "retry":
    case "open_as_is":
    case "undo":
    case "pick_layout":
    case "approve":
    case "skip":
    case "repos":
      return { state, effects: [] };
    case "up":
    case "down":
    case "page_up":
    case "page_down":
    case "first":
    case "last":
    case "section_next":
    case "section_prev": {
      const target = moveHighlight(homeOf(state, live), command);
      if (target === null) {
        return { state, effects: [] };
      }
      const moved = { ...state, highlight: target.key };
      return { state: moved, effects: [{ kind: "reveal", child: highlightedChild(homeOf(moved, live)) }] };
    }
  }
}

/**
 * @param {State} state
 * @param {Step} step
 * @param {Step[]} done
 * @param {import("../flows/host.js").Failure} failure
 * @param {Again | null} again
 * @param {string | null} made  The space a create made before it stopped.
 * @returns {State}  With the failure on a sheet, or on the banner when it is the machine's.
 */
function failed(state, step, done, failure, again, made) {
  const banner = machineBanner(failure);
  return banner !== null && done.length === 0
    ? { ...state, banner, sheet: null }
    : { ...state, banner: banner ?? state.banner, sheet: { kind: "failure", step, done, failure, again, made } };
}

/**
 * @param {State} state
 * @param {Message | Answer} message
 * @param {import("../core/live.js").Live} live
 * @param {number} now
 * @returns {Outcome}
 */
function apply(state, message, live, now) {
  switch (message.kind) {
    case "opened":
      return opened(
        { ...state, known: message.known, savedProjects: message.projects, homes: { [machineKey(null)]: message.home } },
        message.saved,
        live,
        now,
      );
    case "switched": {
      const switched = opened(
        {
          ...INITIAL_STATE,
          width: state.width,
          preview: state.preview,
          folded: state.folded,
          abandoned: state.abandoned,
          settings: state.settings,
          savedProjects: state.savedProjects,
          homes: state.homes,
          known: state.known,
          scans: state.scans,
          repoOf: state.repoOf,
          generation: state.generation + 1,
          target: { folder: message.folder, machine: message.machine },
        },
        message.saved,
        live,
        now,
      );
      return {
        state: switched.state,
        effects: [{ kind: "fill", field: "filter", text: "" }, { kind: "focus", field: "filter" }, ...switched.effects],
      };
    }
    case "settings": {
      const scanned = scanning({
        ...state,
        settings: message.config,
        problems: [...message.problems, ...state.problems.filter((problem) => problem.file === "repo")],
      });
      const homes = readingHomes(scanned.state, live);
      return { state: homes.state, effects: [...scanned.effects, ...homes.effects, ...savingProjects(state, homes.state)] };
    }
    case "scanned":
      return {
        state: { ...state, scans: { ...state.scans, [machineKey(message.machine)]: { status: "read", folders: message.folders } } },
        effects: [],
      };
    case "scan-failed":
      return {
        state: { ...state, scans: { ...state.scans, [machineKey(message.machine)]: { status: "failed", failure: message.failure } } },
        effects: [],
      };
    case "resolved": {
      const key = machineKey(message.machine);
      return {
        state: { ...state, repoOf: { ...state.repoOf, [key]: { ...state.repoOf[key], [message.folder]: message.main } } },
        effects: [],
      };
    }
    case "machine-home": {
      const key = machineKey(message.machine);
      const homes = Object.fromEntries(Object.entries(state.homes).filter(([machine]) => machine !== key));
      return {
        state: { ...state, homes: message.folder === null ? homes : { ...homes, [key]: message.folder } },
        effects: [],
      };
    }
    case "answer":
      return message.generation === state.generation ? apply(state, message.answer, live, now) : { state, effects: [] };
    case "rescan": {
      const key = machineKey(message.machine);
      return state.scans[key]?.status === "reading"
        ? { state, effects: [] }
        : scanning({ ...state, scans: Object.fromEntries(Object.entries(state.scans).filter(([machine]) => machine !== key)) });
    }
    case "read": {
      const { repo, config, problems, repoFile } = message;
      if (repo === null) {
        const outside = { ...state, settings: config };
        const repos = openRepos(
          {
            ...outside,
            source: {
              status: "none",
              notice: state.target === null && inProject(outside, live) ? null : `${message.folder} is not in a git repository.`,
            },
            target: null,
            problems,
            reading: null,
            held: [],
          },
          live,
        );
        return { state: repos.state, effects: [...repos.effects, ...savingProjects(state, repos.state)] };
      }
      const { branchRows, pullRows, pullScope } = config;
      const { sheet } = state;
      /** @type {State} */
      const ready = {
        ...state,
        source: { status: "ready", repo, config, readAt: now, branchRows, pullRows, pullScope },
        settings: config,
        known: [
          {
            machine: repo.machine,
            main: repo.main,
            name: repo.name,
            defaultBranch: repo.defaultBranch,
            readAt: now,
            folders: repo.checkouts.map((checkout) => checkout.path),
          },
          ...state.known.filter((known) => known.machine !== repo.machine || known.main !== repo.main),
        ],
        target: null,
        problems,
        repoFile,
        held: [],
        details: Object.fromEntries(Object.entries(state.details).filter(([key, value]) => key.startsWith("pull:") && value !== null)),
        banner: state.banner?.kind === "machine" ? null : state.banner,
        reading: null,
        ...(repo.github === null ? { pulls: { status: "off", off: { reason: "not-github" }, readAt: now }, pullsReading: false } : {}),
      };
      const due = fetchDue(ready, now);
      const account = fetchAccount(ready.pulls, repo.machine);
      const pulls = readPullsIfDue({ ...ready, fetching: due || ready.fetching, fetchedAs: due ? account : ready.fetchedAs }, now);
      /** @type {Effect[]} */
      const effects = [
        { kind: "changes", repo, paths: repo.checkouts.filter((checkout) => !checkout.missing).map((checkout) => checkout.path) },
        ...saving(ready),
        ...savingProjects(state, ready),
      ];
      if (due) {
        effects.push({ kind: "fetch", repo, account });
      }
      const scans = scanning(pulls.state);
      const homes = readingHomes(scans.state, live);
      /** @type {Outcome} */
      const first = { state: homes.state, effects: [...effects, ...pulls.effects, ...scans.effects, ...homes.effects] };
      return sheet === null
        ? state.held.reduce((soFar, command) => {
            // A key pressed before the rows were on screen may move and may go to a space, and nothing more.
            if (command === "confirm" && primaryAction(homeOf(soFar.state, live).highlighted)?.kind !== "go") {
              return soFar;
            }
            const next = runCommand(soFar.state, command, live, now);
            return { state: next.state, effects: [...soFar.effects, ...next.effects] };
          }, first)
        : first;
    }
    case "read-failed": {
      const kept = state.source.status === "ready";
      /** @type {State} */
      const settled = {
        ...state,
        source: kept ? state.source : { status: "none", notice: `Couldn't read the repository in ${message.folder}.` },
        held: [],
        reading: null,
      };
      return { state: failed(settled, "read", [], message.failure, { kind: "read" }, null), effects: [] };
    }
    case "fetched":
      return read(
        {
          ...state,
          fetching: false,
          fetchedAt: now,
          fetchFailure: null,
          banner: state.banner?.kind === "background" ? null : state.banner,
        },
        live,
        now,
      );
    case "fetch-failed": {
      const banner = machineBanner(message.failure);
      const pulls = readPullsIfDue(
        {
          ...state,
          fetching: false,
          fetchedAt: now,
          ...(banner === null ? { fetchFailure: message.failure } : { fetchFailure: null, banner }),
        },
        now,
      );
      const again = fetchAgain(pulls.state);
      const waiting = again.state.fetchFailure !== null || again.state.fetching;
      return {
        state:
          banner === null && !waiting
            ? { ...again.state, banner: { kind: "background", step: "fetch", failure: message.failure } }
            : again.state,
        effects: [...pulls.effects, ...again.effects],
      };
    }
    case "pulls": {
      const pulls = { ...message.pulls, readAt: now };
      const before = homeOf(state, live);
      /** @param {"pulls" | "branches"} id */
      const shown = (id) => before.sections.find((section) => section.id === id)?.rows ?? [];
      const waiting = state.pullsAnswered ? shown("branches") : before.highlighted === null ? [] : [before.highlighted];
      /** @type {State} */
      const next = {
        ...state,
        pulls,
        pullsReading: false,
        pullsAnswered: true,
        scope: state.scope ?? defaultScope(state.source.status === "ready" ? state.source.pullScope : "auto", pulls),
        kept: {
          pulls: [...new Set([...state.kept.pulls, ...shown("pulls").flatMap((row) => (row.kind === "pull" ? [row.pull.number] : []))])],
          branches: [...new Set([...state.kept.branches, ...waiting.flatMap((row) => (row.kind === "branch" ? [row.key] : []))])],
        },
        highlight: state.highlight ?? before.highlighted?.key ?? null,
        banner: state.banner?.kind === "background" && state.banner.step === "pulls" ? null : state.banner,
      };
      const again = fetchAgain(next);
      return { state: again.state, effects: [...saving(next), ...revealingHome(next, live), ...again.effects] };
    }
    case "pulls-failed": {
      const again = fetchAgain({ ...state, pullsReading: false });
      return {
        state: {
          ...again.state,
          accountDropped: state.accountDropped || failedAsAccount(message.failure),
          banner: machineBanner(message.failure) ?? { kind: "background", step: "pulls", failure: message.failure },
        },
        effects: again.effects,
      };
    }
    case "background-failed":
      return {
        state: {
          ...state,
          accountDropped: state.accountDropped || failedAsAccount(message.failure),
          banner: machineBanner(message.failure) ?? state.banner ?? { kind: "background", step: "read", failure: message.failure },
        },
        effects: [],
      };
    case "changes":
      return { state: { ...state, changes: { ...state.changes, [message.path]: message.changes } }, effects: [] };
    case "details":
      return { state: { ...state, details: { ...state.details, [message.key]: message.details } }, effects: [] };
    case "checks":
      return {
        state:
          state.sheet?.kind === "remove" && state.sheet.path === message.path
            ? { ...state, sheet: { ...state.sheet, checks: message.checks } }
            : state,
        effects: [],
      };
    case "checks-failed":
      return {
        state:
          state.sheet?.kind === "remove" && state.sheet.path === message.path
            ? failed(state, "checks", [], message.failure, { kind: "remove", path: message.path, branch: null, gone: false }, null)
            : state,
        effects: [],
      };
    case "filter":
      return { state: { ...state, filter: message.text, highlight: null, note: null, kept: NOTHING_KEPT, typedAt: now }, effects: [] };
    case "scope":
      return state.pulls?.status === "off" || state.progress !== null || state.sheet !== null
        ? { state, effects: [] }
        : { state: { ...state, scope: message.scope, kept: NOTHING_KEPT }, effects: [] };
    case "name":
      return {
        state: state.sheet?.kind === "new-branch" ? { ...state, sheet: { ...state.sheet, name: message.text }, typedAt: now } : state,
        effects: [],
      };
    case "base-filter":
    case "layout-filter":
    case "repos-filter": {
      const { page } = state;
      const kind = { "base-filter": "base", "layout-filter": "layouts", "repos-filter": "repos" }[message.kind];
      return { state: page?.kind === kind ? { ...state, page: { ...page, filter: message.text, highlight: null } } : state, effects: [] };
    }
    case "keys-filter":
      return {
        state: state.sheet?.kind === "keys" ? { ...state, sheet: { ...state.sheet, filter: message.text } } : state,
        effects: [],
      };
    case "fold":
      return state.progress === null && state.sheet === null && state.page === null && state.source.status !== "none"
        ? folding(state, live, message.section)
        : { state, effects: [] };
    case "hovered":
      return {
        state: message.inside ? { ...state, hovered: message.key } : state.hovered === message.key ? { ...state, hovered: null } : state,
        effects: [],
      };
    case "row-action":
      return state.progress === null && state.sheet === null && state.page === null
        ? runCommand({ ...state, highlight: message.key, note: null }, message.command, live, now)
        : { state, effects: [] };
    case "command":
      if (message.fromScreen !== true && message.fromKey !== true && DIALOG_ONLY.some(([command]) => command === message.command)) {
        return { state, effects: [] };
      }
      if (
        message.fromScreen !== true &&
        (message.command === "approve" || message.command === "skip") &&
        state.sheet?.kind === "approval" &&
        now - state.sheet.shownAt < APPROVAL_KEYS_AFTER_MS
      ) {
        return { state, effects: [] };
      }
      return runCommand({ ...state, note: null }, message.command, live, now);
    case "row-clicked": {
      if (state.progress !== null || state.sheet?.kind === "keys" || (state.sheet !== null && state.page === null)) {
        return { state, effects: [] };
      }
      if (state.page !== null) {
        const picked = { ...state, page: { ...state.page, highlight: message.key } };
        return message.clicks > 1 ? runCommand(picked, "confirm", live, now) : { state: picked, effects: [] };
      }
      const picked = { ...state, highlight: message.key, note: null };
      const link =
        message.key.startsWith("more:") || message.key.startsWith("folded:") || message.key === "pulls-off" || message.key === "pulls-none";
      return message.clicks > 1 || link ? confirmRow(picked, live, now) : { state: picked, effects: [] };
    }
    case "base-wanted":
      return state.sheet?.kind === "new-branch" && state.progress === null
        ? {
            state: { ...state, page: { kind: "base", filter: "", highlight: null } },
            effects: [
              { kind: "fill", field: "base", text: "" },
              { kind: "focus", field: "base" },
            ],
          }
        : { state, effects: [] };
    case "layout-wanted":
      return state.sheet?.kind === "new-branch" && state.progress === null
        ? chooseLayout(state, { kind: "new-branch" })
        : { state, effects: [] };
    case "whole-file":
      return {
        state: state.sheet?.kind === "approval" ? { ...state, sheet: { ...state.sheet, whole: !state.sheet.whole } } : state,
        effects: [],
      };
    case "approval": {
      const again = state.progress?.again;
      return again?.kind === "create"
        ? {
            state: {
              ...state,
              progress: null,
              sheet: { kind: "approval", plan: message.plan, wanted: wantedAgain(again), whole: false, shownAt: now },
            },
            effects: [],
          }
        : { state, effects: [] };
    }
    case "banner-details": {
      const { banner, sheet, progress, problems } = state;
      if (sheet !== null || progress !== null) {
        return { state, effects: [] };
      }
      if (banner?.kind === "background") {
        return {
          state: { ...state, sheet: { kind: "failure", step: banner.step, done: [], failure: banner.failure, again: null, made: null } },
          effects: [],
        };
      }
      return { state: banner === null && problems.length > 0 ? { ...state, sheet: { kind: "config", problems } } : state, effects: [] };
    }
    case "banner-retry":
      return state.reading === null && state.progress === null ? read(state, live, now) : { state, effects: [] };
    case "step":
      return {
        state:
          state.progress === null
            ? state
            : {
                ...state,
                progress: {
                  ...state.progress,
                  step: message.step,
                  done: message.done,
                  layout: message.layout ?? state.progress.layout,
                  hooks: message.hooks ?? state.progress.hooks,
                },
              },
        effects: [],
      };
    case "go-failed": {
      if (message.project !== undefined) {
        /** @type {Sheet} */
        const sheet = {
          kind: "failure",
          step: "show",
          done: [],
          failure: message.failure,
          again: { kind: "project", name: message.project },
          made: null,
        };
        return { state: { ...state, page: null, sheet }, effects: [] };
      }
      return read(failed(state, "show", [], message.failure, null, null), live, now);
    }
    case "create-failed":
    case "remove-failed": {
      const { step: stoppedAt, done, failure } = message.error;
      const again = state.progress === null ? null : leftOf(state.progress.again, stoppedAt);
      if (again?.kind === "project" && message.kind === "create-failed") {
        /** @type {Sheet} */
        const sheet = { kind: "failure", step: stoppedAt, done, failure, again, made: message.error.made };
        return { state: { ...state, progress: null, sheet }, effects: [] };
      }
      const made = message.kind === "create-failed" ? message.error.made : null;
      const left =
        message.kind === "remove-failed" && message.error.done.includes("remove") ? withoutRemoved(state, state.progress?.again) : state;
      return read(
        failed(
          { ...left, progress: null, accountDropped: left.accountDropped || failedAsAccount(failure) },
          stoppedAt,
          done,
          failure,
          again,
          made,
        ),
        live,
        now,
      );
    }
    case "removed":
      return read({ ...withoutRemoved(state, state.progress?.again), progress: null }, live, now);
    case "settled": {
      const { error } = message;
      const stopped = state.abandoned && state.sheet?.kind === "failure" && state.sheet.failure.kind === "stopped" ? state.sheet : null;
      /** @type {Sheet | null} */
      let sheet = state.sheet;
      if (stopped !== null) {
        sheet =
          error === null
            ? null
            : {
                kind: "failure",
                step: error.step,
                done: error.done,
                failure: error.failure,
                again: stopped.again === null ? null : leftOf(stopped.again, error.step),
                made: "made" in error ? error.made : null,
              };
      }
      const removedAnyway = error === null || error.done.some((step) => step === "remove");
      /** @type {State} */
      const settled = { ...withoutRemoved(state, removedAnyway ? stopped?.again : null), abandoned: false, sheet };
      if ((stopped?.again?.kind === "create" || stopped?.again?.kind === "project") && error === null) {
        return { state: settled, effects: [{ kind: "close" }] };
      }
      // The list read when the person stopped may be from before the step ended.
      return settled.progress === null && stopped?.again?.kind !== "project" ? read(settled, live, now) : { state: settled, effects: [] };
    }
    case "home":
      return { state: { ...state, home: message.home }, effects: [] };
    case "resized":
      return { state: { ...state, width: dialogWidth(message.width, message.zoom) }, effects: [] };
    case "tick": {
      if (!message.visible) {
        return { state, effects: [] };
      }
      const pulls = readPullsIfDue(state, now);
      const account = state.source.status === "ready" ? fetchAccount(state.pulls, state.source.repo.machine) : null;
      if (fetchDue(pulls.state, now) && state.source.status === "ready") {
        return {
          state: { ...pulls.state, fetching: true, fetchedAs: account },
          effects: [...pulls.effects, { kind: "fetch", repo: state.source.repo, account }],
        };
      }
      const again = fetchAgain(pulls.state);
      return { state: again.state, effects: [...pulls.effects, ...again.effects] };
    }
  }
}

/**
 * @param {import("../core/home.js").Row} row
 * @returns {string}  Where the row's preview details are kept: a new branch's depend on the name typed, and a pull request's stay with it when its row moves.
 */
export function detailsKey(row) {
  switch (row.kind) {
    case "new":
      return `new:${row.name}`;
    case "pull":
      return `pull:${String(row.pull.number)}`;
    case "checkout":
    case "branch":
    case "pulls-off":
    case "pulls-none":
    case "more":
    case "layout":
    case "folded":
    case "repo":
    case "project":
      return row.key;
  }
}

/**
 * @param {State} state
 * @param {import("../core/live.js").Live} live
 * @param {number} now
 * @returns {{ key: string, of: import("../flows/load.js").DetailsOf } | null}  What the preview needs read for the highlighted row, when it is shown and has not been asked for yet.
 *   With worktrunk, where a new branch's checkout goes is a program run, so it is asked once the name has stood still; the next tick asks.
 */
function detailsWanted(state, live, now) {
  if (!canChange(state) || state.page !== null || state.progress !== null) {
    return null;
  }
  const typing = state.source.config.engine === "worktrunk" && state.typedAt !== null && now - state.typedAt < NAME_SETTLES_MS;
  if (state.sheet?.kind === "new-branch") {
    if (typing) {
      return null;
    }
    const branch = state.sheet.name.trim();
    const { repo } = state.source;
    const free = nameCheck(repo, live, branch, state.sheet.base, fetchAccount(state.pulls, repo.machine)).state === "free";
    return free && !(`new:${branch}` in state.details) ? { key: `new:${branch}`, of: { kind: "new", branch } } : null;
  }
  if (!previewShown(state) || state.sheet !== null) {
    return null;
  }
  const row = homeOf(state, live).highlighted;
  if (row === null || detailsKey(row) in state.details) {
    return null;
  }
  const key = detailsKey(row);
  switch (row.kind) {
    case "checkout":
      return row.missing ? null : { key, of: { kind: "checkout", path: row.path } };
    case "branch":
      return { key, of: { kind: "branch", ref: row.remote === null ? `refs/heads/${row.branch}` : `refs/remotes/${row.title}` } };
    case "new":
      return row.name === "" || row.problem !== null || typing ? null : { key, of: { kind: "new", branch: row.name } };
    case "pull":
      return { key, of: { kind: "pull", number: row.pull.number, github: row.github, via: row.via, account: row.account } };
    case "pulls-off":
    case "pulls-none":
    case "more":
    case "layout":
    case "folded":
    case "repo":
    case "project":
      return null;
  }
}

/**
 * The one place state changes: a message in, the next state and what to do
 * about it out.
 *
 * @param {State} state
 * @param {Message} message
 * @param {import("../core/live.js").Live} live
 * @param {number} now  The time, in milliseconds.
 * @returns {Outcome}
 */
export function reduce(state, message, live, now) {
  const applied = apply(state, message, live, now);
  const { banner, sheet } = state;
  // A failure sheet holding the banner's own failure is that banner's Details, which close when it is cleared or replaced.
  const next =
    banner?.kind === "background" &&
    sheet?.kind === "failure" &&
    sheet.failure === banner.failure &&
    applied.state.sheet === sheet &&
    applied.state.banner !== banner
      ? { ...applied, state: { ...applied.state, sheet: null } }
      : applied;
  // A tick redraws only what shows time passing: work under way, and the "saved … ago" text once a minute.
  const timed = next.state.progress !== null || next.state.reading !== null;
  const clock =
    message.kind !== "tick" || timed || Math.floor(now / MINUTE_MS) !== Math.floor(state.now / MINUTE_MS)
      ? { ...next.state, now }
      : next.state;
  const wanted = message.kind === "tick" && !message.visible ? null : detailsWanted(clock, live, now);
  if (wanted === null || !canChange(clock)) {
    return { state: clock, effects: next.effects };
  }
  return {
    state: { ...clock, details: { ...clock.details, [wanted.key]: null } },
    effects: [...next.effects, { kind: "details", repo: clock.source.repo, ...wanted, engine: clock.source.config.engine }],
  };
}
