import { expect, test } from "bun:test";
import { moveHighlight, primaryAction } from "../../mods/spacr/core/home.js";
import { machineState, parseFound, reposView, unlistedSpaces } from "../../mods/spacr/core/repos.js";
import { LIVE, NOW } from "../support/samples.js";

/** @type {import("../../mods/spacr/core/repos.js").KnownRepo[]} */
const KNOWN = [
  { machine: "far", main: "/srv/api", name: "api", defaultBranch: "trunk", readAt: NOW - 1000, folders: ["/srv/api"] },
  {
    machine: null,
    main: "/code/app",
    name: "app",
    defaultBranch: "main",
    readAt: NOW - 5000,
    folders: ["/code/app", "/w/app/feat-export"],
  },
];

/** @type {import("../../mods/spacr/core/live.js").Live} */
const WITH_FAR = { ...LIVE, machines: [...LIVE.machines, { name: "far", away: false }, { name: "box", away: true }] };

/** @param {Partial<import("../../mods/spacr/core/repos.js").ReposQuery>} [query] */
function view(query = {}) {
  return reposView({
    live: WITH_FAR,
    known: KNOWN,
    scans: {},
    repoOf: {},
    current: { machine: null, main: "/code/app" },
    filter: "",
    highlight: null,
    ...query,
  });
}

/** @param {import("../../mods/spacr/core/home.js").HomeView} shown */
function listed(shown) {
  return shown.sections.map((section) => [
    section.machine?.name ?? null,
    section.machine?.state.kind,
    section.rows.map((row) => row.title),
  ]);
}

test("the repo page lists this computer first, then the machines by name, each known at once from what was saved and the spaces open", () => {
  const shown = view();
  expect(listed(shown)).toEqual([
    [null, "fine", ["app"]],
    ["box", "away", []],
    ["far", "fine", ["api"]],
  ]);
  expect(shown.highlighted).toMatchObject({
    kind: "repo",
    title: "app",
    current: true,
    spaces: ["app", "feat-export"],
    savedAt: NOW - 5000,
  });
  expect(primaryAction(shown.highlighted)).toEqual({ kind: "switch", machine: null, folder: "/code/app" });
  expect(moveHighlight(shown, "down")).toMatchObject({ title: "api", machine: "far", defaultBranch: "trunk", spaces: [] });
});

test("the repos found under the roots follow the saved ones by name, and a space in git outside them all is listed by its folder", () => {
  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const live = {
    ...WITH_FAR,
    spaces: [
      ...WITH_FAR.spaces,
      {
        id: "s-tool",
        name: "tool",
        machine: null,
        folder: "/code/tool",
        branch: "dev",
        active: false,
        status: null,
        tabs: [{ id: "t-tool" }],
      },
      {
        id: "s-home",
        name: "home",
        machine: null,
        folder: "/Users/me",
        branch: null,
        active: false,
        status: null,
        tabs: [{ id: "t-home" }],
      },
    ],
  };
  const shown = view({ live, scans: { "": { status: "read", folders: ["/code/zeta", "/code/app", "/code/beta/.bare"] } } });
  expect(listed(shown)[0]).toEqual([null, "fine", ["app", "beta", "tool", "zeta"]]);
  expect(shown.total).toBe(5);
  expect(shown.sections[0]?.rows.find((row) => row.title === "tool")).toMatchObject({ reading: true });
  expect(unlistedSpaces(live, KNOWN)).toEqual([{ machine: null, folder: "/code/tool" }]);
});

test("spaces in checkouts of one repo that no saved list has are one row once git has named their repo", () => {
  /** @param {string} id @param {string} folder */
  const space = (id, folder) => ({
    id,
    name: id,
    machine: null,
    folder,
    branch: id,
    active: false,
    status: null,
    tabs: [{ id: `t-${id}` }],
  });
  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const live = { ...WITH_FAR, spaces: [...WITH_FAR.spaces, space("feat-a", "/code/tool.feat-a"), space("feat-b", "/code/tool.feat-b")] };
  const asking = view({ live, repoOf: { "": { "/code/tool.feat-a": null } } });
  expect(listed(asking)[0]?.[2]).toEqual(["app", "tool.feat-a", "tool.feat-b"]);
  expect(asking.sections[0]?.rows.slice(1).map((row) => row.kind === "repo" && row.reading)).toEqual([true, true]);
  const named = view({ live, repoOf: { "": { "/code/tool.feat-a": "/code/tool", "/code/tool.feat-b": "/code/tool" } } });
  expect(listed(named)[0]?.[2]).toEqual(["app", "tool"]);
  expect(named.sections[0]?.rows[1]).toMatchObject({ folder: "/code/tool", reading: false, spaces: ["feat-a", "feat-b"] });
});

test("a repo found inside the folder of a saved one is a row of its own, as is a space's repo git named as one already saved", () => {
  /** @type {import("../../mods/spacr/core/repos.js").KnownRepo[]} */
  const known = [{ machine: null, main: "/home/me", name: "me", defaultBranch: "main", readAt: NOW, folders: [] }];
  const shown = view({ live: { ...WITH_FAR, spaces: [] }, known, scans: { "": { status: "read", folders: ["/home/me/code/lib"] } } });
  expect(listed(shown)[0]).toEqual([null, "fine", ["me", "lib"]]);

  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const live = {
    ...WITH_FAR,
    spaces: [{ id: "s-hop", name: "hop", machine: null, folder: "/w/app/hop", branch: "hop", active: false, status: null, tabs: [] }],
  };
  const named = view({ live, repoOf: { "": { "/w/app/hop": "/code/app" } } });
  expect(listed(named)[0]?.[2]).toEqual(["app"]);
  expect(named.sections[0]?.rows[0]).toMatchObject({ folder: "/code/app", spaces: ["hop"] });
});

test("a space in a folder under a saved repo's is that repo's only once git says so, never by its path", () => {
  /** @type {import("../../mods/spacr/core/repos.js").KnownRepo[]} */
  const known = [{ machine: null, main: "/home/me", name: "me", defaultBranch: "main", readAt: NOW, folders: ["/home/me"] }];
  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const live = {
    ...WITH_FAR,
    spaces: [
      { id: "s-lib", name: "lib", machine: null, folder: "/home/me/code/lib", branch: "dev", active: false, status: null, tabs: [] },
    ],
  };
  expect(unlistedSpaces(live, known)).toEqual([{ machine: null, folder: "/home/me/code/lib" }]);
  const asking = view({ live, known, repoOf: { "": { "/home/me/code/lib": null } } });
  expect(asking.sections[0]?.rows.map((row) => row.kind === "repo" && [row.title, row.spaces])).toEqual([
    ["me", []],
    ["lib", ["lib"]],
  ]);
  const named = view({ live, known, repoOf: { "": { "/home/me/code/lib": "/home/me/code/lib" } } });
  expect(named.sections[0]?.rows.map((row) => row.kind === "repo" && [row.title, row.spaces])).toEqual([
    ["me", []],
    ["lib", ["lib"]],
  ]);
  const inMe = view({ live, known, repoOf: { "": { "/home/me/code/lib": "/home/me" } } });
  expect(inMe.sections[0]?.rows.map((row) => row.kind === "repo" && [row.title, row.spaces])).toEqual([["me", ["lib"]]]);
});

test("a machine being searched says so, and one that is away or needs a login is shown as such with its saved repos", () => {
  /** @type {import("../../mods/spacr/flows/host.js").Failure} */
  const unreachable = {
    kind: "program",
    invocation: { program: "sh", args: [], machine: "far" },
    outcome: { kind: "not-run", reason: "machine-unreachable", why: "timed out" },
  };
  const away = view({ scans: { "": { status: "reading" }, far: { status: "failed", failure: unreachable } } });
  expect(listed(away)).toEqual([
    [null, "reading", ["app"]],
    ["box", "away", []],
    ["far", "away", ["api"]],
  ]);
  expect(away.sections[2]?.machine).toEqual({ name: "far", state: { kind: "away", why: "timed out" }, retry: true });
  expect(away.sections[2]?.rows[0]).toMatchObject({ away: true });
  expect(away.sections[1]?.machine?.retry).toBe(false);
});

test("typing filters by repo name, drops the machines with nothing left, and highlights the best match", () => {
  const shown = view({ filter: "ap" });
  expect(listed(shown).map(([name, , rows]) => [name, rows])).toEqual([
    [null, ["app"]],
    ["far", ["api"]],
  ]);
  expect(shown).toMatchObject({ shown: 2, total: 2 });
  expect(view({ filter: "zz" }).sections).toEqual([]);
});

test("how a machine is doing follows its search, else what the app says of it", () => {
  /** @param {import("../../mods/spacr/flows/host.js").ExecOutcome} outcome */
  const failedWith = (outcome) => ({
    status: /** @type {const} */ ("failed"),
    failure: /** @type {import("../../mods/spacr/flows/host.js").Failure} */ ({
      kind: "program",
      invocation: { program: "sh", args: [], machine: "far" },
      outcome,
    }),
  });
  expect(machineState(undefined, false)).toEqual({ kind: "fine" });
  expect(machineState(undefined, true)).toEqual({ kind: "away", why: null });
  expect(machineState({ status: "read", folders: [] }, true)).toEqual({ kind: "away", why: null });
  expect(machineState(failedWith({ kind: "not-run", reason: "machine-needs-login" }), false)).toEqual({ kind: "login" });
  expect(machineState(failedWith({ kind: "exited", code: 2, stdout: "", stderr: "find: bad" }), false)).toEqual({ kind: "failed" });
});

test("the search's output names each repo once: the folder around a .git, or a .bare itself", () => {
  expect(parseFound("/code/app/.git\0/code/lib/.bare\0/code/odd\0\0")).toEqual(["/code/app", "/code/lib/.bare"]);
  expect(parseFound("")).toEqual([]);
});
