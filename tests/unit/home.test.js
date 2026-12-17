import { describe, expect, test } from "bun:test";
import {
  baseView,
  defaultScope,
  highlightedChild,
  homeView,
  moveHighlight,
  nameCheck,
  offReason,
  primaryAction,
} from "../../mods/spacr/core/home.js";
import { GITHUB, GITHUB_REPO, LIVE, NOW, PULLS, REPO, branch, pull } from "../support/samples.js";

const OFF = "Off: no remote of this repository is on GitHub";

/**
 * @param {Partial<import("../../mods/spacr/core/home.js").HomeQuery>} [query]  The sample repo, which is not on GitHub, unless it says otherwise.
 */
function view(query = {}) {
  return homeView({
    repo: REPO,
    live: LIVE,
    filter: "",
    highlight: null,
    changes: {},
    base: "main",
    pulls: { status: "off", off: { reason: "not-github" }, readAt: NOW },
    pullsPending: false,
    scope: "mine",
    kept: { pulls: [], branches: [] },
    caps: { pulls: 5, branches: 5 },
    folded: [],
    ...query,
  });
}

/** @param {import("../../mods/spacr/core/home.js").HomeView} shown */
function titles(shown) {
  return shown.sections.map((section) => [section.id, section.rows.map((row) => row.title)]);
}

/**
 * @param {import("../../mods/spacr/core/home.js").HomeView} shown
 * @param {string} title
 */
function row(shown, title) {
  return shown.sections.flatMap((section) => section.rows).find((candidate) => candidate.title === title) ?? null;
}

test("checkouts come first (here, then open, then without a space), then the other branches newest first, then the new-branch row", () => {
  const shown = view();
  expect(titles(shown)).toEqual([
    ["spaces", ["main", "feat/export", "old"]],
    ["pulls", [OFF]],
    ["branches", ["fix/login", "origin/paging", "feat/index"]],
    ["new", ["New branch…"]],
  ]);
  expect(shown.highlighted?.title).toBe("main");
  expect(shown).toMatchObject({ shown: 6, total: 6 });
});

test("a checkout row carries its space, its agents' status, its changes and how far it is from its upstream", () => {
  const shown = view({ changes: { "/w/app/feat-export": { changed: 1, untracked: 2 } } });
  expect(row(shown, "feat/export")).toMatchObject({
    kind: "checkout",
    space: "s-export",
    here: false,
    main: false,
    status: "working",
    changes: { changed: 1, untracked: 2 },
    ahead: 2,
    behind: 1,
  });
  expect(row(shown, "main")).toMatchObject({ space: "s-main", here: true, main: true, changes: null });
  expect(row(shown, "old")).toMatchObject({ space: null, here: false });
});

test("a space counts for the deepest checkout around its folder, and only on the repo's machine", () => {
  const nested = {
    ...REPO,
    checkouts: [...REPO.checkouts, { path: "/code/app/.trees/x", branch: "fix/login", missing: false, locked: null }],
  };
  const live = {
    ...LIVE,
    spaces: [
      ...LIVE.spaces,
      { id: "s-x", name: "x", machine: null, folder: "/code/app/.trees/x/src", branch: null, active: false, status: null, tabs: [] },
      { id: "s-far", name: "old", machine: "nas", folder: "/w/app/old", branch: null, active: false, status: null, tabs: [] },
    ],
  };
  const shown = view({ repo: nested, live });
  expect(row(shown, "fix/login")).toMatchObject({ kind: "checkout", space: "s-x" });
  expect(row(shown, "main")).toMatchObject({ space: "s-main" });
  expect(row(shown, "old")).toMatchObject({ space: null });
});

test("before typing, the branches stop at the cap and a row offers the rest; typing searches them all", () => {
  const many = {
    ...REPO,
    branches: [...REPO.branches, ...Array.from({ length: 8 }, (_unused, index) => branch(`topic-${String(index)}`, index))],
  };
  const capped = view({ repo: many, caps: { pulls: 5, branches: 2 } });
  expect(titles(capped)[2]).toEqual(["branches", ["fix/login", "origin/paging", "Show all 11 branches"]]);
  expect(row(capped, "Show all 11 branches")).toMatchObject({ key: "more:branches", hidden: 9 });
  expect(primaryAction(row(capped, "Show all 11 branches"))).toEqual({ kind: "expand", section: "branches" });
  expect(titles(view({ repo: many, caps: { pulls: 5, branches: null } }))[2]?.[1]).toHaveLength(11);
  expect(titles(view({ repo: many, caps: { pulls: 5, branches: 2 }, filter: "topic" }))[1]?.[1]).toHaveLength(8);
});

test("typing filters every section, and the highlight goes to the best match", () => {
  const shown = view({ filter: "fe" });
  expect(titles(shown)).toEqual([
    ["spaces", ["feat/export"]],
    ["pulls", [OFF]],
    ["branches", ["feat/index"]],
    ["new", ['New branch "fe" from main']],
  ]);
  expect(shown).toMatchObject({ shown: 2, total: 6 });
  expect(shown.highlighted?.title).toBe("feat/export");
});

test("when nothing matches, only the new-branch row is left, highlighted", () => {
  const shown = view({ filter: "zzz" });
  expect(titles(shown)).toEqual([
    ["pulls", [OFF]],
    ["new", ['New branch "zzz" from main']],
  ]);
  expect(shown.highlighted?.kind).toBe("new");
  expect(primaryAction(shown.highlighted)).toEqual({ kind: "create", source: { kind: "new", branch: "zzz", base: "main" } });
});

test("the new-branch row hides for a name that exists, and says why a name cannot be used", () => {
  expect(titles(view({ filter: "old" })).map(([id]) => id)).toEqual(["spaces", "pulls"]);
  expect(titles(view({ filter: "origin/paging" })).map(([id]) => id)).toEqual(["pulls", "branches"]);
  const refused = row(view({ filter: "a..b" }), 'Can\'t name a branch "a..b": it contains ".."');
  expect(refused).toMatchObject({ kind: "new", problem: 'it contains ".."' });
  expect(primaryAction(refused)).toBeNull();
});

test("the primary action: go to a space, open a checkout, create from a branch, fetch a remote one, ask for a new one", () => {
  const shown = view();
  expect(primaryAction(row(shown, "feat/export"))).toEqual({ kind: "go", space: "s-export" });
  expect(primaryAction(row(shown, "old"))).toEqual({ kind: "create", source: { kind: "checkout", path: "/w/app/old", branch: "old" } });
  expect(primaryAction(row(shown, "fix/login"))).toEqual({ kind: "create", source: { kind: "branch", branch: "fix/login" } });
  expect(primaryAction(row(shown, "origin/paging"))).toEqual({
    kind: "create",
    source: { kind: "remote", remote: "origin", branch: "paging", account: null },
  });
  expect(primaryAction(row(shown, "New branch…"))).toEqual({ kind: "options" });
  expect(primaryAction(null)).toBeNull();
});

test("a checkout whose folder is gone is listed as missing and has no primary action", () => {
  const gone = { ...REPO, checkouts: [...REPO.checkouts, { path: "/w/app/gone", branch: "fix/login", missing: true, locked: null }] };
  const missing = row(view({ repo: gone }), "fix/login");
  expect(missing).toMatchObject({ kind: "checkout", missing: true, space: null });
  expect(primaryAction(missing)).toBeNull();
});

test("before git has answered, the list is the space the dialog was opened from", () => {
  const shown = view({ repo: null });
  expect(shown.sections).toMatchObject([
    { id: "spaces", rows: [{ kind: "checkout", title: "main", space: "s-main", here: true }], reading: false },
    { id: "pulls", rows: [], reading: true },
    { id: "branches", rows: [], reading: true },
  ]);
  expect(view({ repo: null, live: { ...LIVE, focused: null } }).highlighted).toBeNull();
});

test("moving wraps around, jumps between sections, and follows the row, not its place", () => {
  const shown = view();
  expect(moveHighlight(shown, "down")?.title).toBe("feat/export");
  expect(moveHighlight(shown, "up")?.title).toBe("New branch…");
  expect(moveHighlight(shown, "last")?.title).toBe("New branch…");
  expect(moveHighlight(shown, "section_next")?.title).toBe(OFF);
  expect(moveHighlight(shown, "section_prev")?.title).toBe("New branch…");
  const moved = view({ highlight: "branch:fix/login" });
  expect(moved.highlighted?.title).toBe("fix/login");
  expect(highlightedChild(moved)).toBe(7);
  expect(highlightedChild(view({ highlight: "new" }))).toBe(10);
  expect(highlightedChild(view({ repo: null, live: { ...LIVE, focused: null } }))).toBe(-1);
});

test("a page moves ten rows and stops at either end", () => {
  const many = {
    ...REPO,
    branches: [...REPO.branches, ...Array.from({ length: 30 }, (_, index) => branch(`b${String(index).padStart(2, "0")}`, 99 - index))],
  };
  /** @param {string | null} highlight */
  const at = (highlight) => view({ repo: many, caps: { pulls: 5, branches: null }, highlight });
  expect(moveHighlight(at(null), "page_down")?.title).toBe("b03");
  expect(moveHighlight(at("branch:b20"), "page_down")?.title).toBe("New branch…");
  expect(moveHighlight(at(null), "page_up")?.title).toBe("main");
  expect(moveHighlight(at("branch:b05"), "page_up")?.title).toBe("old");
});

test("a folded section keeps its header and one row that counts all it hides, and the highlight skips it at first", () => {
  const shown = view({ folded: ["spaces", "branches"], caps: { pulls: 5, branches: 1 } });
  expect(titles(shown)).toEqual([
    ["spaces", ["3 spaces folded"]],
    ["pulls", [OFF]],
    ["branches", ["3 branches folded"]],
    ["new", ["New branch…"]],
  ]);
  expect(shown.highlighted?.title).toBe("New branch…");
  expect(primaryAction(row(shown, "3 spaces folded"))).toEqual({ kind: "unfold", section: "spaces" });
  expect(titles(view({ repo: null, folded: ["spaces", "pulls"] }))).toEqual([
    ["spaces", ["1 space folded"]],
    ["pulls", ["Folded"]],
    ["branches", []],
  ]);
});

test("typing searches the folded sections too", () => {
  expect(titles(view({ folded: ["spaces", "branches"], filter: "fe" }))).toEqual(titles(view({ filter: "fe" })));
});

test("the base picker lists every branch newest first, with the current base on top", () => {
  const shown = baseView(REPO, "feat/index", "", null);
  expect(titles(shown)).toEqual([["bases", ["feat/index", "main", "feat/export", "fix/login", "origin/paging", "old"]]]);
  expect(shown.highlighted?.title).toBe("feat/index");
  expect(titles(baseView(REPO, "main", "pag", null))).toEqual([["bases", ["origin/paging"]]]);
  expect(baseView(REPO, "main", "zzz", null).sections).toEqual([]);
});

test("a name typed for a new branch is free, not valid, or leads to what already has it", () => {
  expect(nameCheck(REPO, LIVE, "  ", "main", null)).toEqual({ state: "empty", problem: null, action: null });
  expect(nameCheck(REPO, LIVE, " topic ", "old", null)).toEqual({
    state: "free",
    problem: null,
    action: { kind: "create", source: { kind: "new", branch: "topic", base: "old" } },
  });
  expect(nameCheck(REPO, LIVE, "a b", "main", null)).toEqual({ state: "invalid", problem: "it contains a space", action: null });
  expect(nameCheck(REPO, LIVE, "fix/login", "main", null)).toMatchObject({
    state: "branch",
    action: { kind: "create", source: { kind: "branch" } },
  });
  expect(nameCheck(REPO, LIVE, "paging", "main", "kim")).toMatchObject({
    state: "branch",
    action: { source: { kind: "remote", remote: "origin", account: "kim" } },
  });
  expect(nameCheck(REPO, LIVE, "old", "main", null)).toMatchObject({ state: "checkout", action: { source: { kind: "checkout" } } });
  const gone = { ...REPO, checkouts: [...REPO.checkouts, { path: "/w/app/gone", branch: "fix/login", missing: true, locked: null }] };
  expect(nameCheck(gone, LIVE, "fix/login", "main", null)).toEqual({ state: "missing", problem: null, action: null });
  expect(nameCheck(REPO, LIVE, "feat/export", "main", null)).toEqual({
    state: "space",
    problem: null,
    action: { kind: "go", space: "s-export" },
  });
});

describe("pull requests", () => {
  /** @param {Partial<import("../../mods/spacr/core/home.js").HomeQuery>} [query] */
  const onGitHub = (query = {}) => view({ repo: GITHUB_REPO, pulls: PULLS, scope: "review", ...query });

  test("one row per branch: a checked-out pull request is a space, one in the scope is a pull request, one outside it stays a branch", () => {
    const shown = onGitHub();
    expect(titles(shown)).toEqual([
      ["spaces", ["main", "feat/export", "old"]],
      ["pulls", ["#401 Offline cache", "#409 Paging for search"]],
      ["branches", ["fix/login", "feat/index"]],
      ["new", ["New branch…"]],
    ]);
    expect(row(shown, "feat/export")).toMatchObject({ kind: "checkout", pull: { number: 412 } });
    expect(row(shown, "#409 Paging for search")).toMatchObject({ kind: "pull", key: "branch:remote:origin/paging", via: null });
    expect(row(shown, "#401 Offline cache")).toMatchObject({ kind: "pull", key: "pull:401" });
    expect(row(shown, "fix/login")).toMatchObject({ kind: "branch", pull: { number: 398 } });
    expect(row(shown, "feat/index")).toMatchObject({ kind: "branch", pull: null });
    expect(shown).toMatchObject({ shown: 7, total: 7, scope: "review" });
  });

  test("another scope moves the rows: the person's own pull requests, then every one", () => {
    expect(titles(onGitHub({ scope: "mine" })).slice(1, 3)).toEqual([
      ["pulls", ["#398 Fix login crash"]],
      ["branches", ["origin/paging", "feat/index"]],
    ]);
    expect(titles(onGitHub({ scope: "all" })).slice(1, 3)).toEqual([
      ["pulls", ["#398 Fix login crash", "#401 Offline cache", "#409 Paging for search"]],
      ["branches", ["feat/index"]],
    ]);
    expect(row(onGitHub({ scope: "mine" }), "fix/login")).toBeNull();
    expect(row(onGitHub({ scope: "mine" }), "#398 Fix login crash")).toMatchObject({ key: "branch:fix/login" });
  });

  test("rows kept where they were stay there, as pull requests or as branches, with their pull request's cells", () => {
    const kept = onGitHub({ kept: { pulls: [398], branches: ["branch:remote:origin/paging"] } });
    expect(titles(kept).slice(1, 3)).toEqual([
      ["pulls", ["#401 Offline cache", "#398 Fix login crash"]],
      ["branches", ["origin/paging", "feat/index"]],
    ]);
    expect(row(kept, "origin/paging")).toMatchObject({ kind: "branch", pull: { number: 409 } });
  });

  test("a scope with no pull request says so and offers them all; the limit is shown", () => {
    const none = { ...PULLS, lists: { ...PULLS.lists, review: { numbers: [], full: false } } };
    const empty = onGitHub({ pulls: none });
    expect(titles(empty)[1]).toEqual(["pulls", ['None in "Review requested".']]);
    expect(primaryAction(row(empty, 'None in "Review requested".'))).toEqual({ kind: "scope", scope: "all" });
    const nothingAtAll = { ...none, lists: { ...none.lists, all: { numbers: [], full: false } } };
    expect(primaryAction(row(onGitHub({ pulls: nothingAtAll, scope: "all" }), 'None in "All".'))).toBeNull();
    expect(titles(onGitHub({ pulls: none, filter: "zzz" }))[0]).toEqual(["pulls", []]);
    const full = { ...PULLS, lists: { ...PULLS.lists, review: { numbers: [401, 409], full: true } } };
    expect(onGitHub({ pulls: full }).sections[1]).toMatchObject({ id: "pulls", limited: 2 });
    expect(onGitHub().sections[1]).toMatchObject({ limited: null });
  });

  test("a scope whose pull requests all have a row elsewhere says nothing else is in it, not that it has none", () => {
    const spaced = { ...PULLS, lists: { ...PULLS.lists, mine: { numbers: [412], full: false } } };
    const elsewhere = onGitHub({ pulls: spaced, scope: "mine" });
    expect(titles(elsewhere)[1]).toEqual(["pulls", ['Nothing else in "Mine".']]);
    expect(row(elsewhere, 'Nothing else in "Mine".')).toMatchObject({ kind: "pulls-none", elsewhere: true });
    expect(row(elsewhere, "feat/export")).toMatchObject({ kind: "checkout", pull: { number: 412 } });
    const paging = { ...PULLS, lists: { ...PULLS.lists, mine: { numbers: [409], full: false } } };
    const kept = onGitHub({ pulls: paging, scope: "mine", kept: { pulls: [], branches: ["branch:remote:origin/paging"] } });
    expect(titles(kept).slice(1, 3)).toEqual([
      ["pulls", ['Nothing else in "Mine".']],
      ["branches", ["fix/login", "origin/paging", "feat/index"]],
    ]);
  });

  test("before typing, pull requests stop at their cap", () => {
    const capped = onGitHub({ scope: "all", caps: { pulls: 2, branches: 5 } });
    expect(titles(capped)[1]).toEqual(["pulls", ["#398 Fix login crash", "#401 Offline cache", "Show all 3 pull requests"]]);
    expect(primaryAction(row(capped, "Show all 3 pull requests"))).toEqual({ kind: "expand", section: "pulls" });
  });

  test("off, the section is one row that tells why; before they are read, it is reading, and not once a read failed", () => {
    const off = { reason: /** @type {const} */ ("signed-out"), machine: "nas", code: 1 };
    const shown = onGitHub({ pulls: { status: "off", off, readAt: NOW } });
    expect(titles(shown)[1]).toEqual(["pulls", ["Off: the GitHub CLI on nas is not signed in"]]);
    expect(primaryAction(row(shown, "Off: the GitHub CLI on nas is not signed in"))).toEqual({ kind: "pulls-off" });
    expect(shown.scope).toBeNull();
    expect(row(shown, "feat/export")).toMatchObject({ pull: null });
    expect(offReason({ reason: "missing", machine: null })).toBe("the GitHub CLI is not installed on this computer");
    expect(onGitHub({ pulls: null, pullsPending: true }).sections[1]).toEqual({ id: "pulls", rows: [], reading: true, limited: null });
    expect(onGitHub({ pulls: null }).sections[1]).toEqual({ id: "pulls", rows: [], reading: false, limited: null });
  });

  test("a pull request row creates its space through gh, on the machine that reads them", () => {
    const shown = onGitHub({ pulls: { ...PULLS, via: "nas" } });
    expect(primaryAction(row(shown, "#401 Offline cache"))).toEqual({
      kind: "create",
      source: { kind: "pull", number: 401, github: GITHUB, via: "nas", account: null },
    });
  });

  test("the account gh read them as is the one its rows run gh as, and the one a remote branch is fetched as when gh runs on the repo's machine", () => {
    const shown = onGitHub({ pulls: { ...PULLS, account: "kim" }, scope: "mine" });
    expect(primaryAction(row(shown, "#398 Fix login crash"))).toMatchObject({ source: { kind: "pull", via: null, account: "kim" } });
    expect(primaryAction(row(shown, "origin/paging"))).toMatchObject({ source: { kind: "remote", account: "kim" } });
    expect(primaryAction(row(shown, "feat/index"))).toEqual({ kind: "create", source: { kind: "branch", branch: "feat/index" } });
    const elsewhere = onGitHub({ pulls: { ...PULLS, via: "nas", account: "kim" }, scope: "mine" });
    expect(primaryAction(row(elsewhere, "#398 Fix login crash"))).toMatchObject({ source: { via: "nas", account: "kim" } });
    expect(primaryAction(row(elsewhere, "origin/paging"))).toMatchObject({ source: { kind: "remote", account: null } });
  });

  test("# keeps only rows with a pull request, matched on number and title too; the new-branch row hides", () => {
    expect(titles(onGitHub({ filter: "#" }))).toEqual([
      ["spaces", ["feat/export"]],
      ["pulls", ["#401 Offline cache", "#409 Paging for search"]],
      ["branches", ["fix/login"]],
    ]);
    expect(titles(onGitHub({ filter: "#412" }))).toEqual([
      ["spaces", ["feat/export"]],
      ["pulls", []],
    ]);
    expect(row(onGitHub({ filter: "#40" }), "#401 Offline cache")).toMatchObject({ positions: [1, 2] });
  });

  test("@ matches only authors: a pull request's, else the last commit's", () => {
    expect(titles(onGitHub({ filter: "@mkay" }))).toEqual([["pulls", ["#401 Offline cache"]]]);
    expect(titles(onGitHub({ filter: "@ada" }))).toEqual([
      ["spaces", ["main", "old"]],
      ["pulls", []],
      ["branches", ["fix/login", "feat/index"]],
    ]);
  });

  test("without a prefix, a row is also found by its pull request's head branch and author", () => {
    expect(titles(onGitHub({ scope: "mine", filter: "fix/l" }))[0]).toEqual(["pulls", ["#398 Fix login crash"]]);
    expect(titles(onGitHub({ filter: "mkay" }))[0]).toEqual(["pulls", ["#401 Offline cache"]]);
    expect(row(onGitHub({ filter: "mkay" }), "#401 Offline cache")).toMatchObject({ positions: [] });
  });

  test("a fork's pull request pairs with the local branch set up as gh pr checkout does, over ssh or https", () => {
    /** @param {import("../../mods/spacr/core/github.js").Tracking} tracking */
    const withOffline = (tracking) => ({ ...GITHUB_REPO, branches: [...GITHUB_REPO.branches, { ...branch("offline", 50), tracking }] });
    for (const remote of ["git@github.com:mkay/app.git", "https://github.com/mkay/app.git"]) {
      const paired = onGitHub({ repo: withOffline({ remote, merge: "refs/heads/offline" }) });
      expect(row(paired, "#401 Offline cache")).toMatchObject({ key: "branch:offline" });
      expect(row(paired, "offline")).toBeNull();
    }
    const elsewhere = onGitHub({ repo: withOffline({ remote: "origin", merge: "refs/heads/offline" }) });
    expect(row(elsewhere, "#401 Offline cache")).toMatchObject({ key: "pull:401" });
    expect(row(elsewhere, "offline")).toMatchObject({ kind: "branch", pull: null });
    const readOnly = { ...PULLS, pulls: PULLS.pulls.map((each) => (each.number === 401 ? { ...each, maintainerCanModify: false } : each)) };
    const fetched = onGitHub({ pulls: readOnly, repo: withOffline({ remote: "origin", merge: "refs/pull/401/head" }) });
    expect(row(fetched, "#401 Offline cache")).toMatchObject({ key: "branch:offline" });
  });

  test("in gh's fork layout, the person's own pull request is one row with the branch that follows their fork", () => {
    /** @type {import("../../mods/spacr/core/github.js").GitHubRepo} */
    const github = {
      owner: "acme",
      name: "app",
      remote: "upstream",
      ssh: false,
      remotes: { origin: "https://github.com/lee/app.git", upstream: "https://github.com/acme/app.git" },
    };
    /** @param {string} name */
    const toFork = (name) => ({ remote: "origin", merge: `refs/heads/${name}` });
    const repo = {
      ...REPO,
      github,
      branches: REPO.branches.map((each) =>
        each.remote === null && each.name !== "main" ? { ...each, tracking: toFork(each.name) } : each,
      ),
    };
    const fork = { headOwner: "lee", fork: true, maintainerCanModify: true };
    const pulls = {
      ...PULLS,
      lists: { mine: { numbers: [6, 5], full: false }, review: { numbers: [6, 5], full: false }, all: { numbers: [6, 5], full: false } },
      pulls: [pull(6, "Export", "feat/export", fork), pull(5, "Login", "fix/login", fork)],
    };
    const shown = onGitHub({ repo, pulls });
    expect(row(shown, "feat/export")).toMatchObject({ kind: "checkout", pull: { number: 6 } });
    expect(primaryAction(row(shown, "feat/export"))).toEqual({ kind: "go", space: "s-export" });
    expect(row(shown, "#5 Login")).toMatchObject({ kind: "pull", key: "branch:fix/login" });
    expect(row(shown, "#6 Export")).toBeNull();
    expect(row(shown, "fix/login")).toBeNull();
  });

  test("the default scope: the setting, or for auto the pull requests waiting for review when there are any", () => {
    expect(defaultScope("all", PULLS)).toBe("all");
    expect(defaultScope("auto", PULLS)).toBe("review");
    expect(defaultScope("auto", { ...PULLS, lists: { ...PULLS.lists, review: { numbers: [], full: false } } })).toBe("mine");
    expect(defaultScope("auto", null)).toBe("mine");
  });
});
