import { branchNameProblem } from "./branch-name.js";
import { fuzzyMatch } from "./fuzzy.js";
import { fetchAccount, isPullBranch, pullTracking } from "./github.js";
import { spaceShowing } from "./live.js";

/**
 * What a space is opened on: a checkout that is already there, a branch that
 * gets one, a branch that is only on a remote, a branch that does not exist
 * yet, or a pull request, whose branch is set up first.
 *
 * @typedef {{ kind: "checkout", path: string, branch: string | null }
 *   | { kind: "branch", branch: string }
 *   | { kind: "remote", remote: string, branch: string, account: string | null }
 *   | { kind: "new", branch: string, base: string }
 *   | { kind: "pull", number: number, github: import("./github.js").GitHubRepo, via: string | null, account: string | null }} Source
 *   `via`: the machine gh runs on. `account`: the account gh runs as, and git fetches as; null for gh's active one, and for
 *   git signing in as it would.
 */

/**
 * What the primary button does for a row.
 *
 * @typedef {{ kind: "go", space: string }
 *   | { kind: "create", source: Source }
 *   | { kind: "options" }
 *   | { kind: "expand", section: "pulls" | "branches" }
 *   | { kind: "scope", scope: import("./github.js").Scope }
 *   | { kind: "pulls-off" }
 *   | { kind: "unfold", section: Foldable }
 *   | { kind: "switch", machine: string | null, folder: string }
 *   | { kind: "project", name: string }} Action
 *   `pulls-off`: tells why pull requests are off. `switch`: shows the repo the folder is in on Home. `project`: opens the
 *   project's space, or goes to the one the work finds open.
 */

/** @typedef {"spaces" | "pulls" | "branches"} Foldable  A Home section the person can fold away under its header. */

/** @typedef {"up" | "down" | "page_up" | "page_down" | "first" | "last" | "section_next" | "section_prev"} Move */

/**
 * @typedef {object} RowBase
 * @property {string} key  Identifies the item, so the highlight follows it when rows arrive or reorder.
 * @property {string} title
 * @property {number[]} positions  Which letters of the title matched the filter.
 * @property {number} score
 */

/**
 * @typedef {object} CheckoutFacts
 * @property {"checkout"} kind
 * @property {string} path
 * @property {string | null} branch
 * @property {string | null} space  The space that shows it, if one does.
 * @property {boolean} here  It is the space the dialog was opened from.
 * @property {boolean} main  It is the repo's main checkout, which is never removed.
 * @property {boolean} missing  Its folder is gone.
 * @property {import("./live.js").Status | null} status  What the agents in its space report.
 * @property {import("./git.js").Changes | null} changes  null until git has said.
 * @property {number} ahead
 * @property {number} behind
 * @property {string} author  Who made its branch's last commit; empty when that is not known.
 * @property {import("./github.js").PullRequest | null} pull  The pull request its branch holds, in any scope.
 */

/** @typedef {RowBase & CheckoutFacts} CheckoutRow */

/**
 * @typedef {RowBase & { kind: "branch", branch: string, remote: string | null, account: string | null, author: string, committedAt: number, pull: import("./github.js").PullRequest | null }} BranchRow
 *   `account`: the account a branch only on a remote is fetched as; null for git signing in as it would. `pull`: the pull
 *   request the branch holds; it is listed with the pull requests instead unless it is outside the scope or stayed here.
 */

/**
 * @typedef {RowBase & { kind: "pull", pull: import("./github.js").PullRequest, github: import("./github.js").GitHubRepo, via: string | null, account: string | null }} PullRow
 *   `via`: the machine gh runs on. `account`: the account it runs as; null for its active one.
 */

/** @typedef {RowBase & { kind: "pulls-off", off: import("./github.js").PullsOff }} PullsOffRow  Stands in for the pull requests when there are none to read. */

/**
 * @typedef {RowBase & { kind: "pulls-none", scope: import("./github.js").Scope, elsewhere: boolean }} PullsNoneRow
 *   No pull request of the scope has a row of its own: it has none open, or, when `elsewhere`, each is listed with its space or branch.
 */

/** @typedef {RowBase & { kind: "new", name: string, base: string, problem: string | null }} NewRow  `name` is empty until one is typed. */

/** @typedef {RowBase & { kind: "more", section: "pulls" | "branches", hidden: number }} MoreRow  Stands for the rows the section's cap left out. */

/**
 * @typedef {RowBase & { kind: "layout", origin: import("./config.js").Origin, picked: boolean, unapproved: boolean }} LayoutRow
 *   `picked`: the rules pick it for what the chooser was opened on. `unapproved`: it comes from a repo file the person has not approved as it is now.
 */

/** @typedef {RowBase & { kind: "folded", section: Foldable, hidden: number }} FoldedRow  Stands for a folded section's rows. */

/** @typedef {CheckoutRow | PullRow | PullsOffRow | PullsNoneRow | BranchRow | NewRow | MoreRow | LayoutRow | FoldedRow | import("./repos.js").RepoRow | import("./repos.js").ProjectRow} Row */

/**
 * @typedef {object} Section
 * @property {"spaces" | "pulls" | "branches" | "new" | "bases" | "layouts" | "projects" | "machine"} id
 * @property {Row[]} rows
 * @property {boolean} reading  Its rows are still being read.
 * @property {number | null} limited  The section lists only this many newest; null when it lists them all.
 * @property {{ name: string | null, state: import("./repos.js").MachineState, retry: boolean }} [machine]  On the repo page, the machine the section lists; `retry`: searching its folders failed and can be tried again.
 */

/**
 * @typedef {object} HomeView
 * @property {Section[]} sections
 * @property {Row | null} highlighted
 * @property {number} shown
 * @property {number} total  How many rows there are with no filter.
 * @property {import("./github.js").Scope | null} scope  The pull request scope the list shows; null when pull requests are off.
 */

/**
 * @typedef {object} HomeQuery
 * @property {import("./git.js").Repo | null} repo  null while the repo is being read.
 * @property {import("./live.js").Live} live
 * @property {string} filter  `#` first keeps only rows with a pull request; `@` first matches authors only.
 * @property {string | null} highlight  The key of the row the person moved to; null for the best match.
 * @property {Record<string, import("./git.js").Changes>} changes  By checkout path.
 * @property {string} base  What a new branch starts from.
 * @property {import("./github.js").Pulls | null} pulls  null until they have been read or were saved.
 * @property {boolean} pullsPending  Pull requests are being read, or are still to be asked for.
 * @property {import("./github.js").Scope} scope
 * @property {Kept} kept
 * @property {{ pulls: number | null, branches: number | null }} caps  How many rows a section lists before the person types; null for all.
 * @property {Foldable[]} folded  The sections the person folded away.
 */

/**
 * Rows that stay in the section they were on screen in when pull requests
 * were read again, until the person changes the list: pull requests that
 * left the scope, and branches whose pull request came into it.
 *
 * @typedef {{ pulls: number[], branches: string[] }} Kept
 */

/** @typedef {CheckoutRow | PullRow | BranchRow} Found  A row the filter searches. */

/** @typedef {"pulls" | "authors" | null} Only  What a filter prefix narrows the search to. */

/** @type {Record<import("./github.js").Scope, string>} */
export const SCOPE_NAMES = { mine: "Mine", review: "Review requested", all: "All" };
/** @type {Record<Foldable, [string, string]>} */
const FOLDED_NOUNS = { spaces: ["space", "spaces"], pulls: ["pull request", "pull requests"], branches: ["branch", "branches"] };
// About as many rows as the list shows in a dialog of the default height.
const PAGE_ROWS = 10;

/**
 * @template {Found} T
 * @param {T[]} rows
 * @param {string} query
 * @param {Only} only
 * @returns {T[]}  The rows that match, best first. Only the title's matched letters are marked; the other texts searched are not shown.
 */
function matching(rows, query, only) {
  if (query === "" && only === null) {
    return rows;
  }
  return rows
    .flatMap((row) => {
      const { pull } = row;
      if (only === "pulls" && pull === null) {
        return [];
      }
      if (query === "") {
        return [{ ...row, score: 0, positions: [] }];
      }
      const author = pull?.author ?? (row.kind === "pull" ? "" : row.author);
      const titled = only === "authors" ? null : fuzzyMatch(query, row.title);
      if (titled !== null) {
        return [{ ...row, ...titled }];
      }
      const others =
        only === "authors" ? [author] : [...(pull === null ? [] : [`#${String(pull.number)} ${pull.title}`, pull.head]), author];
      const best = others.reduce((top, text) => {
        const match = fuzzyMatch(query, text);
        return match !== null && match.score > (top ?? -1) ? match.score : top;
      }, /** @type {number | null} */ (null));
      return best === null ? [] : [{ ...row, score: best, positions: [] }];
    })
    .sort((a, b) => b.score - a.score);
}

/** @param {{ name: string, remote: string | null }} branch */
function branchKey({ name, remote }) {
  return `branch:${remote === null ? "" : `remote:${remote}/`}${name}`;
}

/**
 * @param {import("./git.js").Branch} branch
 * @param {import("./github.js").PullRequest | null} pull
 * @param {string | null} account  The account git fetches from GitHub as; null for signing in as it would.
 * @returns {BranchRow}
 */
function branchRow(branch, pull, account) {
  return {
    kind: "branch",
    key: branchKey(branch),
    title: branch.remote === null ? branch.name : `${branch.remote}/${branch.name}`,
    positions: [],
    score: 0,
    branch: branch.name,
    remote: branch.remote,
    account: branch.remote === null ? null : account,
    author: branch.author,
    committedAt: branch.committedAt,
    pull,
  };
}

/**
 * One row per branch: pairs each pull request with the branch that holds it,
 * the newest pull request first. A branch holds one at most.
 *
 * @param {import("./git.js").Repo} repo
 * @param {import("./github.js").PullRequest[]} pulls
 * @returns {Map<string, import("./github.js").PullRequest>}  By the key of the branch's row.
 */
function pullsByBranch(repo, pulls) {
  /** @type {Map<string, import("./github.js").PullRequest>} */
  const paired = new Map();
  const { github } = repo;
  if (github === null) {
    return paired;
  }
  /** @type {Map<string, import("./git.js").Branch[]>} */
  const candidates = new Map();
  for (const branch of repo.branches) {
    for (const index of new Set([branch.name, ...(branch.tracking === null ? [] : [branch.tracking.merge])])) {
      candidates.set(index, [...(candidates.get(index) ?? []), branch]);
    }
  }
  for (const pull of [...pulls].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const holder = [...(candidates.get(pullTracking(pull, github).merge) ?? []), ...(candidates.get(pull.head) ?? [])].find(
      (branch) => !paired.has(branchKey(branch)) && isPullBranch(pull, github, branch),
    );
    if (holder !== undefined) {
      paired.set(branchKey(holder), pull);
    }
  }
  return paired;
}

/**
 * @param {import("./git.js").Repo} repo
 * @param {import("./live.js").Live} live
 * @param {Record<string, import("./git.js").Changes>} changes
 * @param {import("./github.js").PullRequest[]} pulls
 * @param {string | null} account  The account git fetches from GitHub as; null for signing in as it would.
 * @returns {{ checkouts: CheckoutRow[], branches: BranchRow[], held: Map<number, string> }}  `held`: the key of the row of the branch that holds each pull request.
 */
function repoRows(repo, live, changes, pulls, account) {
  const branchNamed = new Map(repo.branches.flatMap((branch) => (branch.remote === null ? [[branch.name, branch]] : [])));
  const paired = pullsByBranch(repo, pulls);
  const paths = repo.checkouts.map((checkout) => checkout.path);
  const checkouts = repo.checkouts
    .map((checkout) => {
      const space = checkout.missing ? undefined : spaceShowing(live, repo.machine, paths, checkout.path);
      const here = space !== undefined && space.id === live.focused?.space;
      const branch = checkout.branch === null ? undefined : branchNamed.get(checkout.branch);
      /** @type {CheckoutRow} */
      const row = {
        kind: "checkout",
        key: `checkout:${checkout.path}`,
        title: checkout.branch ?? "detached",
        positions: [],
        score: 0,
        path: checkout.path,
        branch: checkout.branch,
        space: space?.id ?? null,
        here,
        main: checkout.path === repo.main,
        missing: checkout.missing,
        status: space?.status ?? null,
        changes: changes[checkout.path] ?? null,
        ahead: branch?.ahead ?? 0,
        behind: branch?.behind ?? 0,
        author: branch?.author ?? "",
        pull: branch === undefined ? null : (paired.get(branchKey(branch)) ?? null),
      };
      return { row, rank: here ? 0 : space === undefined ? 2 : 1, committedAt: branch?.committedAt ?? 0 };
    })
    .sort((a, b) => a.rank - b.rank || b.committedAt - a.committedAt)
    .map(({ row }) => row);
  const branches = repo.branches
    .filter((branch) => branch.remote !== null || !repo.checkouts.some((checkout) => checkout.branch === branch.name))
    .sort((a, b) => b.committedAt - a.committedAt)
    .map((branch) => branchRow(branch, paired.get(branchKey(branch)) ?? null, account));
  return { checkouts, branches, held: new Map([...paired].map(([key, pull]) => [pull.number, key])) };
}

/**
 * @param {Section[]} sections
 * @param {string | null} highlight
 * @param {number} total
 * @param {import("./github.js").Scope | null} scope
 * @returns {HomeView}
 */
function viewOf(sections, highlight, total, scope) {
  const rows = sections.flatMap((section) => section.rows);
  const found = rows.filter((row) => row.kind === "checkout" || row.kind === "pull" || row.kind === "branch" || row.kind === "layout");
  const [first = null, ...later] = rows.filter(
    (row) => row.kind !== "pulls-off" && row.kind !== "pulls-none" && row.kind !== "more" && row.kind !== "folded",
  );
  const best = first === null ? (rows[0] ?? null) : later.reduce((top, row) => (row.score > top.score ? row : top), first);
  return { sections, highlighted: rows.find((row) => row.key === highlight) ?? best, shown: found.length, total, scope };
}

/**
 * @template {Row} T
 * @param {T[]} rows
 * @param {number | null} cap
 * @param {"pulls" | "branches"} section
 * @param {string} noun
 * @returns {(T | MoreRow)[]}  The first `cap` rows, and a row that shows the rest.
 */
function capped(rows, cap, section, noun) {
  const hidden = cap === null ? 0 : Math.max(0, rows.length - cap);
  return hidden === 0
    ? rows
    : [
        ...rows.slice(0, rows.length - hidden),
        {
          kind: "more",
          key: `more:${section}`,
          title: `Show all ${String(rows.length)} ${noun}`,
          positions: [],
          score: 0,
          section,
          hidden,
        },
      ];
}

/**
 * @param {Section[]} sections
 * @param {Foldable[]} folded
 * @param {Record<Foldable, number>} counts  How many spaces, pull requests and branches each section has, shown or not.
 * @returns {Section[]}  Each folded section with one row in place of its rows, which counts them.
 */
function foldAway(sections, folded, counts) {
  return sections.map((section) => {
    const { id } = section;
    if ((id !== "spaces" && id !== "pulls" && id !== "branches") || !folded.includes(id)) {
      return section;
    }
    const hidden = counts[id];
    const [one, many] = FOLDED_NOUNS[id];
    /** @type {FoldedRow} */
    const row = {
      kind: "folded",
      key: `folded:${id}`,
      title: hidden === 0 ? "Folded" : `${String(hidden)} ${hidden === 1 ? one : many} folded`,
      positions: [],
      score: 0,
      section: id,
      hidden,
    };
    return { ...section, rows: [row], reading: false, limited: null };
  });
}

/**
 * @param {import("./github.js").PullsOff} off
 * @returns {string}  Why pull requests are off, in a few words.
 */
export function offReason(off) {
  if (off.reason === "not-github") {
    return "no remote of this repository is on GitHub";
  }
  const where = off.machine ?? "this computer";
  return off.reason === "missing" ? `the GitHub CLI is not installed on ${where}` : `the GitHub CLI on ${where} is not signed in`;
}

/**
 * The Home list: one row per branch, in the first section it qualifies for
 * (spaces, then the scope's pull requests, then branches), and a last row
 * that makes a new branch. Before git has answered, it shows the space the
 * dialog was opened from.
 *
 * @param {HomeQuery} query
 * @returns {HomeView}
 */
export function homeView({ repo, live, filter, highlight, changes, base, pulls, pullsPending, scope, kept, caps, folded }) {
  const on = pulls?.status === "on" ? pulls : null;
  const shownScope = pulls?.status === "off" ? null : scope;
  if (repo === null) {
    const from = live.spaces.find((space) => space.id === live.focused?.space);
    /** @type {Row[]} */
    const rows =
      from === undefined
        ? []
        : [
            {
              kind: "checkout",
              key: `space:${from.id}`,
              title: from.branch ?? from.name,
              positions: [],
              score: 0,
              path: from.folder,
              branch: from.branch,
              space: from.id,
              here: true,
              main: false,
              missing: false,
              status: from.status,
              changes: null,
              ahead: 0,
              behind: 0,
              author: "",
              pull: null,
            },
          ];
    return viewOf(
      foldAway(
        [
          { id: "spaces", rows, reading: false, limited: null },
          { id: "pulls", rows: [], reading: true, limited: null },
          { id: "branches", rows: [], reading: true, limited: null },
        ],
        folded,
        { spaces: rows.length, pulls: 0, branches: 0 },
      ),
      highlight,
      rows.length,
      shownScope,
    );
  }
  const { checkouts, branches, held } = repoRows(repo, live, changes, on?.pulls ?? [], fetchAccount(pulls, repo.machine));
  const name = filter.trim();
  /** @type {Only} */
  const only = name.startsWith("#") ? "pulls" : name.startsWith("@") ? "authors" : null;
  const query = only === null ? name : name.slice(1);
  const listed = new Set(on === null ? [] : [...on.lists[scope].numbers, ...kept.pulls]);
  const checkedOut = new Set(checkouts.flatMap((row) => (row.branch === null ? [] : [branchKey({ name: row.branch, remote: null })])));
  const { github } = repo;
  /** @type {PullRow[]} */
  const pullRows = [];
  if (on !== null && github !== null) {
    const pullNumbered = new Map(on.pulls.map((pull) => [pull.number, pull]));
    for (const number of listed) {
      const pull = pullNumbered.get(number);
      const key = held.get(number);
      if (pull !== undefined && (key === undefined || !(checkedOut.has(key) || kept.branches.includes(key)))) {
        const title = `#${String(number)} ${pull.title}`;
        pullRows.push({
          kind: "pull",
          key: key ?? `pull:${String(number)}`,
          title,
          positions: [],
          score: 0,
          pull,
          github,
          via: on.via,
          account: on.account,
        });
      }
    }
  }
  const branchRows = branches.filter((row) => row.pull === null || !listed.has(row.pull.number) || kept.branches.includes(row.key));
  const foundPulls = matching(pullRows, query, only);
  const elsewhere = on !== null && on.lists[scope].numbers.length > 0;
  /** @type {Row[]} */
  const pullSection =
    pulls?.status === "off"
      ? [{ kind: "pulls-off", key: "pulls-off", title: `Off: ${offReason(pulls.off)}`, positions: [], score: 0, off: pulls.off }]
      : on !== null && name === "" && foundPulls.length === 0
        ? [
            {
              kind: "pulls-none",
              key: "pulls-none",
              title: `${elsewhere ? "Nothing else" : "None"} in "${SCOPE_NAMES[scope]}".`,
              positions: [],
              score: 0,
              scope,
              elsewhere,
            },
          ]
        : capped(foundPulls, name === "" ? caps.pulls : null, "pulls", "pull requests");
  const problem = name === "" ? null : branchNameProblem(name);
  /** @type {Row[]} */
  const fresh =
    only !== null || branches.some((row) => row.branch === name || row.title === name) || checkouts.some((row) => row.branch === name)
      ? []
      : [
          {
            kind: "new",
            key: "new",
            title:
              name === ""
                ? "New branch…"
                : problem === null
                  ? `New branch "${name}" from ${base}`
                  : `Can't name a branch "${name}": ${problem}`,
            positions: [],
            score: 0,
            name,
            base,
            problem,
          },
        ];
  const limit = on?.lists[scope];
  /** @type {Section[]} */
  const sections = [
    { id: "spaces", rows: matching(checkouts, query, only), reading: false, limited: null },
    {
      id: "pulls",
      rows: pullSection,
      reading: pulls === null && pullsPending,
      limited: limit?.full === true ? limit.numbers.length : null,
    },
    {
      id: "branches",
      rows: capped(matching(branchRows, query, only), name === "" ? caps.branches : null, "branches", "branches"),
      reading: false,
      limited: null,
    },
    { id: "new", rows: fresh, reading: false, limited: null },
  ];
  return viewOf(
    // As the caps, folding holds only before typing: what the person types for is shown wherever it is.
    foldAway(
      sections.filter((section) => section.id === "pulls" || section.rows.length > 0),
      name === "" ? folded : [],
      { spaces: checkouts.length, pulls: pullRows.length, branches: branchRows.length },
    ),
    highlight,
    checkouts.length + pullRows.length + branchRows.length,
    shownScope,
  );
}

/**
 * The base picker's list: every branch, newest first, with the base a new
 * branch gets by default on top.
 *
 * @param {import("./git.js").Repo} repo
 * @param {string} base
 * @param {string} filter
 * @param {string | null} highlight
 * @returns {HomeView}
 */
export function baseView(repo, base, filter, highlight) {
  const rows = [...repo.branches]
    .sort((a, b) => b.committedAt - a.committedAt)
    .map((branch) => branchRow(branch, null, null))
    .sort((a, b) => Number(b.title === base) - Number(a.title === base));
  const found = matching(rows, filter.trim(), null);
  return viewOf(found.length === 0 ? [] : [{ id: "bases", rows: found, reading: false, limited: null }], highlight, rows.length, null);
}

/**
 * The layout chooser's list: every layout in the config's order, with the
 * one the rules pick highlighted until the person moves.
 *
 * @param {import("./config.js").NamedLayout[]} layouts
 * @param {string} picked  The name of the layout the rules pick.
 * @param {boolean} unapproved  The repo file is not approved as it is now.
 * @param {string} filter
 * @param {string | null} highlight
 * @returns {HomeView}
 */
export function layoutsView(layouts, picked, unapproved, filter, highlight) {
  /** @type {LayoutRow[]} */
  const rows = layouts.map(({ name, origin }) => ({
    kind: "layout",
    key: `layout:${name}`,
    title: name,
    positions: [],
    score: 0,
    origin,
    picked: name === picked,
    unapproved: unapproved && origin === "repo",
  }));
  const query = filter.trim();
  const found =
    query === ""
      ? rows
      : rows
          .flatMap((row) => {
            const match = fuzzyMatch(query, row.title);
            return match === null ? [] : [{ ...row, ...match }];
          })
          .sort((a, b) => b.score - a.score);
  return viewOf(
    found.length === 0 ? [] : [{ id: "layouts", rows: found, reading: false, limited: null }],
    highlight ?? (query === "" ? `layout:${picked}` : null),
    rows.length,
    null,
  );
}

/**
 * @param {"auto" | import("./github.js").Scope} setting  The config's `pr.default_scope`.
 * @param {import("./github.js").Pulls | null} pulls
 * @returns {import("./github.js").Scope}  `auto` is the pull requests waiting for the person's review when there are any, else their own.
 */
export function defaultScope(setting, pulls) {
  if (setting !== "auto") {
    return setting;
  }
  return pulls?.status === "on" && pulls.lists.review.numbers.length > 0 ? "review" : "mine";
}

/**
 * @param {Row | null} row
 * @returns {Action | null}  What the primary button does for the row; null when it has nothing to do.
 */
export function primaryAction(row) {
  if (row === null) {
    return null;
  }
  switch (row.kind) {
    case "checkout":
      if (row.space !== null) {
        return { kind: "go", space: row.space };
      }
      return row.missing ? null : { kind: "create", source: { kind: "checkout", path: row.path, branch: row.branch } };
    case "pull":
      return {
        kind: "create",
        source: { kind: "pull", number: row.pull.number, github: row.github, via: row.via, account: row.account },
      };
    case "pulls-off":
      return { kind: "pulls-off" };
    case "pulls-none":
      return row.scope === "all" ? null : { kind: "scope", scope: "all" };
    case "branch":
      return {
        kind: "create",
        source:
          row.remote === null
            ? { kind: "branch", branch: row.branch }
            : { kind: "remote", remote: row.remote, branch: row.branch, account: row.account },
      };
    case "new":
      if (row.name === "") {
        return { kind: "options" };
      }
      return row.problem === null ? { kind: "create", source: { kind: "new", branch: row.name, base: row.base } } : null;
    case "more":
      return { kind: "expand", section: row.section };
    case "folded":
      return { kind: "unfold", section: row.section };
    case "repo":
      return { kind: "switch", machine: row.machine, folder: row.folder };
    case "project": {
      const [space] = row.spaces ?? [];
      return space === undefined ? { kind: "project", name: row.title } : { kind: "go", space: space.id };
    }
    case "layout":
      return null;
  }
}

/**
 * What a name typed for a new branch would do: make the branch when it is
 * free, and otherwise lead to what already carries the name.
 *
 * @param {import("./git.js").Repo} repo
 * @param {import("./live.js").Live} live
 * @param {string} name
 * @param {string} base
 * @param {string | null} account  The account git fetches from GitHub as; null for signing in as it would.
 * @returns {{ state: "empty" | "invalid" | "free" | "branch" | "checkout" | "missing" | "space", problem: string | null, action: Action | null }}
 *   `missing`: the name's checkout is one whose folder is gone, which nothing can be opened on.
 */
export function nameCheck(repo, live, name, base, account) {
  const wanted = name.trim();
  if (wanted === "") {
    return { state: "empty", problem: null, action: null };
  }
  const { checkouts, branches } = repoRows(repo, live, {}, [], account);
  const taken = checkouts.find((row) => row.branch === wanted) ?? branches.find((row) => row.title === wanted || row.branch === wanted);
  if (taken !== undefined) {
    const state = taken.kind === "branch" ? "branch" : taken.missing ? "missing" : taken.space === null ? "checkout" : "space";
    return { state, problem: null, action: primaryAction(taken) };
  }
  const problem = branchNameProblem(wanted);
  return problem === null
    ? { state: "free", problem, action: { kind: "create", source: { kind: "new", branch: wanted, base } } }
    : { state: "invalid", problem, action: null };
}

/**
 * @param {HomeView} view
 * @param {Move} move
 * @returns {Row | null}  The row the highlight lands on. The single steps go round from one end to the other; a page stops at the end.
 */
export function moveHighlight(view, move) {
  const sections = view.sections.filter((section) => section.rows.length > 0);
  const rows = sections.flatMap((section) => section.rows);
  const at = rows.findIndex((row) => row.key === view.highlighted?.key);
  const inSection = sections.findIndex((section) => section.rows.some((row) => row.key === view.highlighted?.key));
  switch (move) {
    case "up":
      return rows.at(at - 1) ?? null;
    case "down":
      return rows[(at + 1) % rows.length] ?? null;
    case "page_up":
      return rows[Math.max(0, at - PAGE_ROWS)] ?? null;
    case "page_down":
      return rows[Math.min(rows.length - 1, at + PAGE_ROWS)] ?? null;
    case "first":
      return rows[0] ?? null;
    case "last":
      return rows.at(-1) ?? null;
    case "section_next":
      return sections[(inSection + 1) % sections.length]?.rows[0] ?? null;
    case "section_prev":
      return sections.at(inSection - 1)?.rows[0] ?? null;
  }
}

/**
 * @param {Section} section
 * @returns {boolean}  Whether the section is drawn with a header above its rows.
 */
export function hasHeader(section) {
  return (
    section.id === "spaces" || section.id === "pulls" || section.id === "branches" || section.id === "projects" || section.id === "machine"
  );
}

/**
 * @param {HomeView} view
 * @returns {number}  The highlighted row's place among the list's children, section headers included; -1 when nothing is highlighted.
 */
export function highlightedChild(view) {
  let child = 0;
  for (const section of view.sections) {
    child += hasHeader(section) ? 1 : 0;
    for (const row of section.rows) {
      if (row.key === view.highlighted?.key) {
        return child;
      }
      child += 1;
    }
    child += (section.reading ? 1 : 0) + (section.limited === null ? 0 : 1);
  }
  return -1;
}
