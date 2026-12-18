import { describe, expect, test } from "bun:test";
import { parseConfig } from "../../mods/spacr/core/config.js";
import { highlightedChild } from "../../mods/spacr/core/home.js";
import {
  INITIAL_STATE,
  canChange,
  failureActions,
  isNarrow,
  lossOf,
  projectWaits,
  reduce,
  viewOf,
} from "../../mods/spacr/state/reducer.js";
import { CLEAN, CONFIG, GITHUB, GITHUB_REPO, LIVE, NOW, PULLS, READY, REPO, SAVED, WITH_PULLS, branch } from "../support/samples.js";

/** Home with the preview off, so a test sees only the effects of what it does. */
const HOME = { ...READY, preview: false };

/** @type {import("../../mods/spacr/core/git.js").Commit[]} */
const COMMITS = [{ id: "a1b2c3d", committedAt: 400, subject: "fix cursor off-by-one" }];

/** @type {ReadonlySet<string>} */
const ANSWERS = new Set([
  "read",
  "read-failed",
  "home",
  "fetched",
  "fetch-failed",
  "background-failed",
  "pulls-failed",
  "pulls",
  "changes",
  "details",
  "checks",
  "checks-failed",
]);

/**
 * @param {import("../../mods/spacr/state/reducer.js").State} state
 * @param {import("../../mods/spacr/state/reducer.js").Message | import("../../mods/spacr/state/reducer.js").Answer} message
 * @returns {import("../../mods/spacr/state/reducer.js").Message}  An answer as main.js sends it: for the repo on screen now.
 */
function asMessage(state, message) {
  return ANSWERS.has(message.kind)
    ? { kind: "answer", generation: state.generation, answer: /** @type {import("../../mods/spacr/state/reducer.js").Answer} */ (message) }
    : /** @type {import("../../mods/spacr/state/reducer.js").Message} */ (message);
}

/**
 * @param {import("../../mods/spacr/state/reducer.js").State} state
 * @param {import("../../mods/spacr/state/reducer.js").Message | import("../../mods/spacr/state/reducer.js").Answer} message
 */
function send(state, message) {
  return reduce(state, asMessage(state, message), LIVE, NOW);
}

/**
 * @param {import("../../mods/spacr/state/reducer.js").State} state
 * @param {import("../../mods/spacr/core/keys.js").Command[]} commands
 */
function after(state, ...commands) {
  /** @type {import("../../mods/spacr/state/reducer.js").Effect[]} */
  let effects = [];
  for (const command of commands) {
    ({ state, effects } = send(state, { kind: "command", command, fromKey: true }));
  }
  return { state, effects, highlighted: viewOf(state, LIVE).highlighted?.title };
}

/**
 * @param {import("../../mods/spacr/state/reducer.js").State} state
 * @param {string} key
 */
function on(state, key) {
  return { ...state, highlight: key };
}

/**
 * The Remove sheet for a checkout, with what its checks found.
 *
 * @param {string} path
 * @param {Partial<import("../../mods/spacr/flows/remove.js").RemoveChecks>} [found]
 */
function removing(path, found = {}) {
  const asked = after(on(HOME, `checkout:${path}`), "remove").state;
  return send(asked, { kind: "checks", path, checks: { ...CLEAN, ...found } }).state;
}

/** @param {import("../../mods/spacr/state/reducer.js").Effect[]} effects */
function removal(effects) {
  const [effect] = effects;
  return effect?.kind === "remove" ? { force: effect.request.force, branch: effect.request.branch, spaces: effect.request.spaces } : null;
}

describe("opening", () => {
  test("with nothing saved, the repo of the focused space is read, in the folder its terminal is in", () => {
    const opened = send(INITIAL_STATE, { kind: "opened", saved: null, known: [], projects: [], home: "/home/me" });
    expect(opened.effects).toEqual([{ kind: "read", folder: "/code/app/web", machine: null }]);
    expect(opened.state).toMatchObject({ source: { status: "reading" }, reading: NOW });
  });

  test("with no space open, it opens on the repo page and reads the person's settings, for the folders to search", () => {
    const nowhere = reduce(
      INITIAL_STATE,
      { kind: "opened", saved: null, known: [], projects: [], home: "/home/me" },
      { ...LIVE, spaces: [], panes: [], focused: null },
      NOW,
    );
    expect(nowhere.state).toMatchObject({ source: { status: "none" }, page: { kind: "repos" } });
    expect(nowhere.effects).toEqual([{ kind: "fill", field: "repos", text: "" }, { kind: "focus", field: "repos" }, { kind: "settings" }]);
  });

  test("with a saved list, its rows are there at once and the repo is still read from where the person is", () => {
    const saved = {
      repo: REPO,
      readAt: 1000,
      fetchedAt: 900,
      branchRows: 2,
      pullRows: 5,
      pullScope: /** @type {const} */ ("auto"),
      pulls: null,
    };
    const opened = send(INITIAL_STATE, { kind: "opened", saved, known: [], projects: [], home: "/home/me" });
    expect(opened.effects).toEqual([{ kind: "read", folder: "/code/app/web", machine: null }]);
    expect(opened.state).toMatchObject({ source: { status: "ready", config: null, branchRows: 2, readAt: 1000 }, fetchedAt: 900 });
    expect(viewOf(opened.state, LIVE).sections.map((section) => [section.id, section.rows.length])).toEqual([
      ["spaces", 3],
      ["pulls", 0],
      ["branches", 3],
      ["new", 1],
    ]);
  });

  test("saved pull requests are there at once, in the saved scope, and once git has answered are read again when they are due", () => {
    const old = { ...PULLS, readAt: NOW - 120_000 };
    const saved = {
      repo: GITHUB_REPO,
      readAt: 1000,
      fetchedAt: 900,
      branchRows: 5,
      pullRows: 1,
      pullScope: /** @type {const} */ ("auto"),
      pulls: old,
    };
    const opened = send(INITIAL_STATE, { kind: "opened", saved, known: [], projects: [], home: "/home/me" });
    expect(opened.effects).toEqual([{ kind: "read", folder: "/code/app/web", machine: null }]);
    expect(viewOf(opened.state, LIVE).sections[1]).toMatchObject({
      id: "pulls",
      rows: [{ title: "#401 Offline cache" }, { title: "Show all 2 pull requests" }],
    });
    expect(viewOf(opened.state, LIVE).scope).toBe("review");
    /** @type {import("../../mods/spacr/state/reducer.js").Answer} */
    const message = { kind: "read", repo: GITHUB_REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null };
    const read = send(opened.state, message);
    expect(read.effects).toContainEqual({ kind: "pulls", github: GITHUB, machine: null, limit: 100, remembered: null });
    expect(read.state).toMatchObject({ pullsReading: true, pulls: old });
    const fresh = send(
      send(INITIAL_STATE, {
        kind: "opened",
        saved: { ...saved, pulls: { ...PULLS, readAt: NOW - 119_000 } },
        known: [],
        projects: [],
        home: "/home/me",
      }).state,
      message,
    );
    expect(fresh.effects.some((effect) => effect.kind === "pulls")).toBe(false);
  });

  test("a saved list can be moved in and gone from, and nothing can be made or removed until git has answered", () => {
    expect(canChange(SAVED)).toBe(false);
    expect(after(SAVED, "down", "confirm").effects).toEqual([{ kind: "go", space: "s-export" }]);
    expect(after(on(SAVED, "branch:fix/login"), "confirm")).toMatchObject({ effects: [], state: { progress: null } });
    expect(after(on(SAVED, "checkout:/w/app/old"), "confirm")).toMatchObject({ effects: [], state: { progress: null } });
    expect(after(on(SAVED, "checkout:/w/app/old"), "remove")).toMatchObject({ effects: [], state: { sheet: null } });
    expect(after(on(SAVED, "new"), "confirm", "options")).toMatchObject({ effects: [], state: { sheet: null } });
  });

  test("what git says replaces the saved list, is saved, has its changes read, and is fetched when that is due", () => {
    const saved = { ...SAVED, preview: false };
    const read = send(saved, { kind: "read", repo: REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null });
    expect(read.state).toMatchObject({ source: { status: "ready", config: CONFIG, readAt: NOW }, reading: null, fetching: false });
    expect(read.effects).toEqual([
      { kind: "changes", repo: REPO, paths: ["/code/app", "/w/app/feat-export", "/w/app/old"] },
      {
        kind: "save",
        snapshot: {
          repo: REPO,
          readAt: NOW,
          fetchedAt: NOW,
          branchRows: 5,
          pullRows: 5,
          pullScope: "auto",
          pulls: { status: "off", off: { reason: "not-github" }, readAt: NOW },
        },
      },
    ]);
    const stale = send(
      { ...saved, fetchedAt: NOW - 300_000 },
      { kind: "read", repo: REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null },
    );
    expect(stale.state.fetching).toBe(true);
    expect(stale.effects.at(-1)).toEqual({ kind: "fetch", repo: REPO, account: null });
    const never = { ...CONFIG, fetchIntervalMinutes: 0 };
    const off = send(
      { ...saved, fetchedAt: null },
      { kind: "read", repo: REPO, folder: "/code/app", config: never, problems: [], repoFile: null },
    );
    expect(off.effects.map((effect) => effect.kind)).toEqual(["changes", "save"]);
  });
});

describe("the list", () => {
  test("moving the highlight asks for the row to be scrolled into view", () => {
    expect(after(HOME, "down")).toMatchObject({ highlighted: "feat/export", effects: [{ kind: "reveal", child: 2 }] });
    expect(after(HOME, "section_next", "section_next")).toMatchObject({
      highlighted: "fix/login",
      effects: [{ kind: "reveal", child: 7 }],
    });
    expect(after(HOME, "section_next", "section_prev").highlighted).toBe("main");
    expect(after(HOME, "last", "down").highlighted).toBe("main");
  });

  test("Enter goes to an open space, opens a checkout that has none, creates from a branch, and fetches a remote one first", () => {
    expect(after(HOME, "down", "confirm").effects).toEqual([{ kind: "go", space: "s-export" }]);
    const opened = after(on(HOME, "checkout:/w/app/old"), "confirm");
    expect(opened.effects).toEqual([
      {
        kind: "create",
        request: {
          repo: REPO,
          source: { kind: "checkout", path: "/w/app/old", branch: "old" },
          pull: null,
          layout: null,
          repoFile: true,
          replace: null,
        },
        engine: "git",
      },
    ]);
    expect(opened.state.progress).toMatchObject({ title: "Opening a space on old", steps: ["plan", "space", "layout", "show"] });
    const created = after(HOME, "section_next", "section_next", "confirm");
    expect(created.effects).toEqual([
      {
        kind: "create",
        request: { repo: REPO, source: { kind: "branch", branch: "fix/login" }, pull: null, layout: null, repoFile: true, replace: null },
        engine: "git",
      },
    ]);
    expect(created.state.progress).toEqual({
      title: "Creating a space for fix/login",
      steps: ["plan", "checkout", "space", "layout", "show"],
      step: "plan",
      done: [],
      layout: null,
      hooks: [],
      startedAt: NOW,
      machine: null,
      asking: false,
      again: {
        kind: "create",
        source: { kind: "branch", branch: "fix/login" },
        title: "fix/login",
        pull: null,
        layout: null,
        repoFile: true,
        basePicked: false,
      },
    });
    const remote = after(on(HOME, "branch:remote:origin/paging"), "confirm");
    expect(remote.state.progress).toMatchObject({ step: "plan", steps: ["plan", "prepare", "checkout", "space", "layout", "show"] });
  });

  test("late data does not move the highlight", () => {
    const moved = after(HOME, "section_next", "section_next").state;
    const later = { ...REPO, branches: [...REPO.branches, branch("newest", 900)] };
    const { state } = send(moved, { kind: "read", repo: later, folder: "/code/app", config: CONFIG, problems: [], repoFile: null });
    expect(viewOf(state, LIVE).highlighted?.title).toBe("fix/login");
  });

  test("the branches stop at the cap until the person asks for all of them, by Enter or by one click", () => {
    const capped = { ...HOME, source: { ...HOME.source, branchRows: 1 } };
    expect(viewOf(capped, LIVE).sections[2]?.rows.map((row) => row.title)).toEqual(["fix/login", "Show all 3 branches"]);
    const expanded = after(on(capped, "more:branches"), "confirm");
    expect(expanded.effects).toEqual([]);
    expect(viewOf(expanded.state, LIVE).sections[2]?.rows).toHaveLength(3);
    expect(viewOf(send(capped, { kind: "row-clicked", key: "more:branches", clicks: 1 }).state, LIVE).sections[2]?.rows).toHaveLength(3);
  });

  test("typing filters and highlights the best match; Escape clears the filter, then closes", () => {
    const typed = send(after(HOME, "down").state, { kind: "filter", text: "login" }).state;
    expect(viewOf(typed, LIVE).highlighted?.title).toBe("fix/login");
    const cleared = after(typed, "back");
    expect(cleared).toMatchObject({ effects: [{ kind: "fill", field: "filter", text: "" }], state: { filter: "" } });
    expect(after(cleared.state, "back").effects).toEqual([{ kind: "close" }]);
  });

  test("a click highlights a row and a double click takes its action", () => {
    const clicked = send(HOME, { kind: "row-clicked", key: "branch:feat/index", clicks: 1 });
    expect(clicked.effects).toEqual([]);
    expect(viewOf(clicked.state, LIVE).highlighted?.title).toBe("feat/index");
    expect(send(HOME, { kind: "row-clicked", key: "checkout:/w/app/feat-export", clicks: 2 }).effects).toEqual([
      { kind: "go", space: "s-export" },
    ]);
  });

  test("the preview asks once for what the highlighted row needs, and can be turned off", () => {
    const moved = after(READY, "section_next", "section_next");
    expect(moved.effects).toEqual([
      { kind: "reveal", child: 7 },
      { kind: "details", repo: REPO, key: "branch:fix/login", of: { kind: "branch", ref: "refs/heads/fix/login" }, engine: "git" },
    ]);
    expect(moved.state.details).toEqual({ "branch:fix/login": null });
    expect(after(moved.state, "section_prev", "section_next").effects).toEqual([{ kind: "reveal", child: 7 }]);
    expect(after(on(READY, "branch:remote:origin/paging"), "preview", "preview").effects).toEqual([
      {
        kind: "details",
        repo: REPO,
        key: "branch:remote:origin/paging",
        of: { kind: "branch", ref: "refs/remotes/origin/paging" },
        engine: "git",
      },
    ]);
    const named = send(READY, { kind: "filter", text: "topic" });
    expect(named.effects).toEqual([{ kind: "details", repo: REPO, key: "new:topic", of: { kind: "new", branch: "topic" }, engine: "git" }]);
    expect(send({ ...READY, width: 700 }, { kind: "filter", text: "topic" }).effects).toEqual([]);
    expect(after({ ...READY, width: 700 }, "preview").state.preview).toBe(true);
  });
});

describe("commands given before the list is there", () => {
  test("moves and an Enter run on the list once it is there, when the Enter goes to a space", () => {
    const early = after(INITIAL_STATE, "down", "confirm");
    expect(early).toMatchObject({ effects: [], state: { progress: null, held: ["down", "confirm"] } });
    const { state, effects } = send(
      { ...early.state, preview: false },
      { kind: "read", repo: REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null },
    );
    expect(effects.slice(-2)).toEqual([
      { kind: "reveal", child: 2 },
      { kind: "go", space: "s-export" },
    ]);
    expect(state.held).toEqual([]);
    expect(after(INITIAL_STATE, "confirm", "back").effects).toEqual([{ kind: "close" }]);
  });

  test("an Enter never creates, opens the options or shows more rows: the moves are kept, the Enter is dropped", () => {
    for (const moves of /** @type {const} */ ([["section_next"], ["last"], ["down", "down"]])) {
      const early = after({ ...INITIAL_STATE, preview: false }, ...moves, "confirm").state;
      const { state, effects } = send(early, {
        kind: "read",
        repo: REPO,
        folder: "/code/app",
        config: CONFIG,
        problems: [],
        repoFile: null,
      });
      expect(effects.map((effect) => effect.kind).filter((kind) => kind !== "reveal")).toEqual(["changes", "save", "fetch"]);
      expect(state).toMatchObject({ progress: null, sheet: null, held: [], expanded: [] });
    }
  });

  test("Remove, the options, refresh and the keys of the sheets are not kept at all", () => {
    const early = after(
      INITIAL_STATE,
      "down",
      "remove",
      "options",
      "refresh",
      "confirm_loss",
      "toggle_branch",
      "retry",
      "undo",
      "open_as_is",
    );
    expect(early.state.held).toEqual(["down"]);
    expect(early.effects).toEqual([]);
  });
});

describe("progress and stopping", () => {
  const creating = after(on(HOME, "branch:fix/login"), "confirm").state;

  test("while a space is being created nothing else can be started, and each step is shown", () => {
    expect(after(creating, "down", "confirm", "remove", "options", "confirm_loss")).toMatchObject({ effects: [], state: creating });
    expect(send(creating, { kind: "row-clicked", key: "branch:feat/index", clicks: 2 })).toEqual({ state: creating, effects: [] });
    const hooks = [{ phase: "pre-start", command: "npm ci" }];
    const laying = send(creating, { kind: "step", step: "layout", done: ["plan", "checkout", "space"], layout: "default", hooks }).state;
    expect(laying.progress).toMatchObject({ step: "layout", done: ["plan", "checkout", "space"], layout: "default", hooks });
    const showing = send(laying, {
      kind: "step",
      step: "show",
      done: ["plan", "checkout", "space", "layout"],
      layout: null,
      hooks: null,
    }).state;
    expect(showing.progress).toMatchObject({ step: "show", layout: "default", hooks });
  });

  /** A create stopped while it showed a space that was already there: the only step it ran after the checkout. */
  const stopped = after(
    send(creating, { kind: "step", step: "show", done: ["plan", "checkout"], layout: null, hooks: null }).state,
    "back",
    "confirm",
  );

  test("Escape asks before stopping; saying no keeps going, saying yes stops and shows the steps that really finished", () => {
    const asked = after(
      send(creating, { kind: "step", step: "show", done: ["plan", "checkout"], layout: null, hooks: null }).state,
      "back",
    );
    expect(asked).toMatchObject({ effects: [], state: { progress: { asking: true } } });
    expect(after(asked.state, "back").state.progress).toMatchObject({ asking: false, step: "show" });
    expect(stopped.effects).toEqual([{ kind: "stop" }, { kind: "read", folder: "/code/app", machine: null }]);
    expect(stopped.state).toMatchObject({
      progress: null,
      abandoned: true,
      sheet: {
        kind: "failure",
        step: "show",
        done: ["plan", "checkout"],
        failure: { kind: "stopped" },
        again: { kind: "create", source: { kind: "branch", branch: "fix/login" }, title: "fix/login" },
        made: null,
      },
    });
  });

  test("Enter does not stop anything until Escape has asked", () => {
    expect(after(creating, "confirm")).toMatchObject({ effects: [], state: creating });
  });

  test("until the stopped step has ended nothing is tried again, undone or started", () => {
    const made = {
      ...stopped.state,
      source: {
        ...HOME.source,
        repo: { ...REPO, checkouts: [...REPO.checkouts, { path: "/w/app/fix-login", branch: "fix/login", missing: false, locked: null }] },
      },
    };
    expect(failureActions(made, LIVE)).toEqual({ retry: false, open: null, undo: null, pick: false });
    expect(after(made, "retry", "undo", "pick_layout")).toMatchObject({ effects: [], state: made });
    expect(failureActions({ ...made, abandoned: false }, LIVE)).toEqual({ retry: true, open: null, undo: "/w/app/fix-login", pick: false });
    const listed = after(made, "back").state;
    expect(after(on(listed, "branch:feat/index"), "confirm")).toMatchObject({
      effects: [],
      state: { progress: null, note: "The work you stopped is still finishing its last step." },
    });
    expect(canChange(listed)).toBe(false);
    expect(after(on(listed, "checkout:/w/app/old"), "remove")).toMatchObject({ effects: [], state: { sheet: null, progress: null } });
    const asked = { ...removing("/w/app/old"), abandoned: true };
    expect(after(asked, "confirm")).toMatchObject({
      effects: [],
      state: { progress: null, note: "The work you stopped is still finishing its last step." },
    });
  });

  test("when the stopped step ends, the sheet says what it came to and the list is read again", () => {
    /** @type {import("../../mods/spacr/flows/create.js").CreateFailure} */
    const before = { step: "layout", done: ["plan", "checkout"], failure: { kind: "stopped" }, made: "s-half" };
    const ended = send(stopped.state, { kind: "settled", error: before });
    expect(ended.effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
    expect(ended.state).toMatchObject({ abandoned: false, sheet: { kind: "failure", ...before, again: { kind: "create" } } });
    expect(failureActions(ended.state, LIVE)).toMatchObject({ retry: true, pick: true });

    /** @type {import("../../mods/spacr/flows/create.js").CreateFailure} */
    const broke = {
      step: "show",
      done: ["plan", "checkout"],
      failure: { kind: "command-unseen", name: "space.select", args: {}, seconds: 10 },
      made: null,
    };
    expect(send(stopped.state, { kind: "settled", error: broke }).state.sheet).toMatchObject({ kind: "failure", ...broke });
  });

  test("a stopped create whose last step finished after all closes the dialog, as a create that was not stopped does", () => {
    const finished = send(stopped.state, { kind: "settled", error: null });
    expect(finished.effects).toEqual([{ kind: "close" }]);
    expect(finished.state).toMatchObject({ abandoned: false, sheet: null });
  });

  test("a stopped remove whose last step finished after all leaves the list, read again", () => {
    const working = after(removing("/w/app/old"), "confirm", "back", "confirm");
    expect(working.state).toMatchObject({ abandoned: true, sheet: { kind: "failure", step: "remove", done: [] } });
    const finished = send(working.state, { kind: "settled", error: null });
    expect(finished.effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
    expect(finished.state).toMatchObject({ abandoned: false, sheet: null });
  });

  test("stopped work that ends after its sheet was closed only reads the list again, and not under other work", () => {
    const closed = after(stopped.state, "back").state;
    const ended = send(closed, { kind: "settled", error: null });
    expect(ended.effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
    expect(ended.state).toMatchObject({ abandoned: false, sheet: null });
    expect(send(creating, { kind: "settled", error: null }).effects).toEqual([]);
  });
});

describe("the failure sheet", () => {
  const creating = after(on(HOME, "branch:fix/login"), "confirm").state;
  /** @type {import("../../mods/spacr/flows/create.js").CreateFailure} */
  const error = {
    step: "layout",
    done: ["plan", "checkout", "space"],
    failure: { kind: "command-unseen", name: "tab.new", args: {}, seconds: 10 },
    made: "s-new",
  };
  const failed = send(creating, { kind: "create-failed", error });
  /** The repo and the app once the checkout and the space were made. */
  const made = {
    ...failed.state,
    source: {
      ...HOME.source,
      repo: { ...REPO, checkouts: [...REPO.checkouts, { path: "/w/app/fix-login", branch: "fix/login", missing: false, locked: null }] },
    },
  };
  const live = {
    ...LIVE,
    spaces: [
      ...LIVE.spaces,
      {
        id: "s-new",
        name: "fix-login",
        machine: null,
        folder: "/w/app/fix-login",
        branch: "fix/login",
        active: false,
        status: null,
        tabs: [],
      },
    ],
  };

  test("a failed create shows what stopped and what was done, and reads the repo again", () => {
    expect(failed.state).toMatchObject({
      progress: null,
      sheet: { kind: "failure", ...error, again: { kind: "create", source: { kind: "branch", branch: "fix/login" } } },
    });
    expect(failed.effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
    expect(after(failed.state, "down")).toMatchObject({ effects: [], state: failed.state });
    expect(after(failed.state, "back")).toMatchObject({
      effects: [{ kind: "focus", field: "filter" }, { kind: "reveal" }],
      state: { sheet: null },
    });
  });

  test("Try again runs the same request again, in place of the space the failed try half made", () => {
    expect(failureActions(failed.state, LIVE)).toEqual({ retry: true, open: null, undo: null, pick: true });
    const again = after(failed.state, "retry");
    expect(again.effects).toEqual([
      {
        kind: "create",
        request: {
          repo: REPO,
          source: { kind: "branch", branch: "fix/login" },
          pull: null,
          layout: null,
          repoFile: true,
          replace: "s-new",
        },
        engine: "git",
      },
    ]);
    expect(again.state).toMatchObject({ sheet: null, progress: { step: "plan", title: "Creating a space for fix/login" } });
  });

  test("Pick layout opens the chooser for the same space over the sheet, which Escape returns to; the one picked replaces the half-made space", () => {
    const picking = after(failed.state, "pick_layout");
    expect(picking.state).toMatchObject({
      sheet: { kind: "failure", made: "s-new" },
      page: { kind: "layouts", target: { kind: "create", replace: "s-new", wanted: { source: { kind: "branch", branch: "fix/login" } } } },
    });
    expect(picking.effects).toEqual([
      { kind: "fill", field: "layout", text: "" },
      { kind: "focus", field: "layout" },
    ]);
    const back = after(picking.state, "back");
    expect(back.state).toMatchObject({ page: null, sheet: { kind: "failure", made: "s-new" } });
    expect(back.effects).toEqual([{ kind: "focus", field: "filter" }]);
    expect(after(back.state, "pick_layout").state.page).toMatchObject({ kind: "layouts", target: { replace: "s-new" } });
    expect(after(picking.state, "retry", "undo", "open_as_is")).toMatchObject({ effects: [], state: picking.state });
    expect(after(picking.state, "confirm").effects).toEqual([
      {
        kind: "create",
        request: {
          repo: REPO,
          source: { kind: "branch", branch: "fix/login" },
          pull: null,
          layout: "default",
          repoFile: true,
          replace: "s-new",
        },
        engine: "git",
      },
    ]);
    /** @type {import("../../mods/spacr/flows/create.js").CreateFailure} */
    const checkoutFailed = { ...error, step: "checkout", done: ["plan"], made: null };
    const early = send(creating, { kind: "create-failed", error: checkoutFailed }).state;
    expect(failureActions(early, LIVE).pick).toBe(false);
    expect(after(early, "pick_layout")).toMatchObject({ effects: [], state: early });
    /** @param {import("../../mods/spacr/flows/host.js").Failure} failure */
    const planned = (failure) => send(creating, { kind: "create-failed", error: { step: "plan", done: [], failure, made: null } }).state;
    expect(failureActions(planned({ kind: "agent-missing", agent: "claude", machine: null }), LIVE).pick).toBe(true);
    expect(failureActions(planned({ kind: "missing-command", name: "pane.rename", arg: null }), LIVE).pick).toBe(false);
  });

  test("Try again on a checkout that was being opened is titled as it was the first time", () => {
    const opening = after(on(HOME, "checkout:/w/app/old"), "confirm").state;
    /** @type {import("../../mods/spacr/flows/create.js").CreateFailure} */
    const refused = {
      step: "space",
      done: ["plan"],
      failure: { kind: "command-refused", name: "space.new", args: {}, detail: "no" },
      made: null,
    };
    const again = after(send(opening, { kind: "create-failed", error: refused }).state, "retry");
    expect(again.state.progress).toMatchObject({ title: "Opening a space on old", step: "plan" });
  });

  test("once the space is there it can be opened as it is, and the checkout it made can be removed again", () => {
    expect(failureActions(made, live)).toEqual({ retry: true, open: "s-new", undo: "/w/app/fix-login", pick: true });
    expect(reduce(made, { kind: "command", command: "open_as_is" }, live, NOW).effects).toEqual([{ kind: "go", space: "s-new" }]);
    const undone = reduce(made, { kind: "command", command: "undo" }, live, NOW);
    expect(undone.state.sheet).toMatchObject({ kind: "remove", path: "/w/app/fix-login", space: "s-new", step: 1, deleteBranch: false });
    expect(undone.effects.map((effect) => effect.kind)).toEqual(["checks"]);
    expect(after(failed.state, "open_as_is", "undo")).toMatchObject({ effects: [], state: failed.state });
  });

  test("a space Herdr refuses to show opens the sheet instead of closing the dialog, and the list is read again", () => {
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = { kind: "command-refused", name: "space.select", args: { id: "s-export" }, detail: "no such space" };
    const { state, effects } = send(HOME, { kind: "go-failed", failure });
    expect(state.sheet).toEqual({ kind: "failure", step: "show", done: [], failure, again: null, made: null });
    expect(effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
    expect(failureActions(state, LIVE)).toEqual({ retry: false, open: null, undo: null, pick: false });
  });

  test("a repo that could not be read can be read again", () => {
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = { kind: "unreadable-file", path: "/home/app/spacr/config.json" };
    const unread = send({ ...INITIAL_STATE, reading: NOW }, { kind: "read-failed", folder: "/tmp", failure }).state;
    expect(unread).toMatchObject({ source: { status: "none" }, reading: null, sheet: { kind: "failure", step: "read", failure } });
    expect(after(unread, "retry")).toMatchObject({
      effects: [{ kind: "read", folder: "/code/app/web", machine: null }],
      state: { sheet: null, source: { status: "reading" } },
    });
  });
});

describe("removing", () => {
  test("the main checkout is never offered for removal, and a branch is not a space", () => {
    expect(after(HOME, "remove")).toMatchObject({ effects: [], state: { sheet: null, note: "The main checkout can't be removed." } });
    expect(after(on(HOME, "branch:fix/login"), "remove")).toMatchObject({ effects: [], state: { sheet: null, note: "Not a space" } });
    expect(after(on(HOME, "branch:fix/login"), "remove", "down").state.note).toBeNull();
  });

  test("Remove asks first and reads what would be lost; until that is known Enter does nothing", () => {
    const asked = after(on(HOME, "checkout:/w/app/old"), "remove");
    expect(asked.state.sheet).toEqual({
      kind: "remove",
      path: "/w/app/old",
      branch: "old",
      title: "old",
      space: null,
      spaces: [],
      here: false,
      missing: false,
      locked: null,
      checks: null,
      deleteBranch: false,
      step: 1,
    });
    expect(asked.effects).toEqual([
      { kind: "checks", repo: REPO, checkout: { path: "/w/app/old", branch: "old", missing: false, locked: null }, engine: "git" },
    ]);
    expect(after(asked.state, "confirm", "confirm_loss")).toMatchObject({ effects: [], state: asked.state });
    expect(after(asked.state, "back")).toMatchObject({
      state: { sheet: null },
      effects: [{ kind: "focus", field: "filter" }, { kind: "reveal" }],
    });
    expect(send(asked.state, { kind: "checks", path: "/elsewhere", checks: CLEAN }).state).toEqual(asked.state);
  });

  test("a clean, pushed checkout is removed on Enter, without force, and its branch stays", () => {
    const removed = after(removing("/w/app/old"), "confirm");
    expect(removal(removed.effects)).toEqual({ force: false, branch: "keep", spaces: [] });
    expect(removed.state).toMatchObject({ sheet: null, progress: { title: "Removing old", steps: ["remove"], step: "remove" } });
  });

  test("the branch is deleted only when its box was ticked, and then with the delete that refuses unmerged work", () => {
    const ticked = after(removing("/w/app/old"), "toggle_branch");
    expect(ticked.state.sheet).toMatchObject({ deleteBranch: true, step: 1 });
    const removed = after(ticked.state, "confirm");
    expect(removal(removed.effects)).toEqual({ force: false, branch: "delete", spaces: [] });
    expect(removed.state.progress?.steps).toEqual(["remove", "branch"]);
    expect(removal(after(ticked.state, "toggle_branch", "confirm").effects)).toEqual({ force: false, branch: "keep", spaces: [] });
  });

  test("the space on the checkout is closed first, and so is every other space that shows it", () => {
    const removed = after(removing("/w/app/feat-export"), "confirm");
    expect(removal(removed.effects)).toEqual({ force: false, branch: "keep", spaces: ["s-export"] });
    expect(removed.state.progress).toMatchObject({ steps: ["close", "remove"], step: "close" });
    const second = {
      id: "s-second",
      name: "feat-export",
      machine: null,
      folder: "/w/app/feat-export",
      branch: "feat/export",
      active: false,
      status: null,
      tabs: [],
    };
    const twice = { ...LIVE, spaces: [...LIVE.spaces, second] };
    const asked = reduce(on(HOME, "checkout:/w/app/feat-export"), { kind: "command", command: "remove" }, twice, NOW).state;
    expect(asked.sheet).toMatchObject({ space: "s-export", spaces: ["s-export", "s-second"] });
    const checked = reduce(asked, asMessage(asked, { kind: "checks", path: "/w/app/feat-export", checks: CLEAN }), twice, NOW).state;
    const both = reduce(checked, { kind: "command", command: "confirm" }, twice, NOW);
    expect(removal(both.effects)).toEqual({ force: false, branch: "keep", spaces: ["s-export", "s-second"] });
  });

  test.each([
    ["uncommitted changes", { changes: { changed: 1, untracked: 0 } }, true],
    ["files git does not know", { changes: { changed: 0, untracked: 2 } }, true],
    ["commits not pushed anywhere", { unpushed: { total: 1, commits: COMMITS } }, false],
    ["a submodule with commits not pushed anywhere", { submodules: ["lib"], unpushedSubmodules: ["lib"] }, true],
    ["a submodule, which git removes only when forced", { submodules: ["lib"] }, true],
  ])("with %s, Enter leads to the second step, where Enter is inert and only confirm_loss removes", (_what, found, force) => {
    const second = after(removing("/w/app/old", found), "confirm");
    expect(second).toMatchObject({ effects: [], state: { progress: null, sheet: { kind: "remove", step: 2 } } });
    expect(after(second.state, "confirm", "confirm", "toggle_branch", "retry", "undo", "open_as_is", "down")).toMatchObject({
      effects: [],
      state: second.state,
    });
    expect(removal(after(second.state, "confirm_loss").effects)).toEqual({ force, branch: "keep", spaces: [] });
    expect(after(second.state, "back").state.sheet).toBeNull();
  });

  test("Delete anyway sent by the app, as a bound key or herdr-app do sends it, does nothing; the dialog's own key or a click deletes", () => {
    const second = after(removing("/w/app/old", { changes: { changed: 1, untracked: 0 } }), "confirm").state;
    expect(send(second, { kind: "command", command: "confirm_loss" })).toMatchObject({ effects: [], state: second });
    expect(removal(send(second, { kind: "command", command: "confirm_loss", fromKey: true }).effects)).toMatchObject({ force: true });
    expect(removal(send(second, { kind: "command", command: "confirm_loss", fromScreen: true }).effects)).toMatchObject({ force: true });
  });

  test("deleting a branch with unmerged or unpushed commits needs the second step, and only then is it forced", () => {
    const unmerged = { unmerged: { total: 2, commits: COMMITS } };
    expect(removal(after(removing("/w/app/old", unmerged), "confirm").effects)).toEqual({ force: false, branch: "keep", spaces: [] });
    const second = after(removing("/w/app/old", unmerged), "toggle_branch", "confirm");
    expect(second).toMatchObject({ effects: [], state: { sheet: { step: 2, deleteBranch: true } } });
    expect(after(second.state, "confirm").effects).toEqual([]);
    expect(removal(after(second.state, "confirm_loss").effects)).toEqual({ force: false, branch: "delete-unmerged", spaces: [] });
    const unpushed = after(
      removing("/w/app/old", { unpushed: { total: 1, commits: COMMITS } }),
      "toggle_branch",
      "confirm",
      "confirm_loss",
    );
    expect(removal(unpushed.effects)).toEqual({ force: false, branch: "delete-unmerged", spaces: [] });
  });

  test("the key that confirms a loss does nothing on the first step, even when there is nothing to lose", () => {
    const first = removing("/w/app/old");
    expect(after(first, "confirm_loss")).toMatchObject({ effects: [], state: first });
    expect(lossOf(/** @type {import("../../mods/spacr/state/reducer.js").RemoveSheet} */ (first.sheet)).any).toBe(false);
  });

  test.each([
    ["clean", CLEAN],
    ["with uncommitted changes", { ...CLEAN, changes: { changed: 1, untracked: 0 } }],
  ])("a locked checkout, %s, is not removed at all and never gets to the second step", (_what, checks) => {
    const locked = {
      ...HOME,
      source: { ...HOME.source, repo: { ...REPO, checkouts: REPO.checkouts.map((each) => ({ ...each, locked: "" })) } },
    };
    const asked = after(on(locked, "checkout:/w/app/old"), "remove").state;
    const checked = send(asked, { kind: "checks", path: "/w/app/old", checks }).state;
    expect(checked.sheet).toMatchObject({ kind: "remove", locked: "", step: 1 });
    expect(after(checked, "confirm", "confirm_loss")).toMatchObject({ effects: [], state: checked });
  });

  test("when the remove is done the list is read again and spacr stays open", () => {
    const working = after(removing("/w/app/old"), "confirm").state;
    const done = send(working, { kind: "removed" });
    expect(done.state).toMatchObject({ progress: null, sheet: null });
    expect(done.effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
  });

  test("once the remove is done, the checkout it deleted is off the list and its preview is not asked for", () => {
    const working = after({ ...removing("/w/app/old"), preview: true }, "confirm").state;
    const done = send(working, { kind: "removed" });
    expect(
      done.effects.filter((effect) => effect.kind === "details" && effect.of.kind === "checkout" && effect.of.path === "/w/app/old"),
    ).toEqual([]);
    expect(done.state.source).toMatchObject({ repo: { checkouts: REPO.checkouts.filter((each) => each.path !== "/w/app/old") } });
    expect(done.effects).toContainEqual({ kind: "read", folder: "/code/app", machine: null });
  });

  /** @type {import("../../mods/spacr/flows/host.js").Failure} */
  const gitFailed = {
    kind: "program",
    invocation: { program: "git", args: ["branch", "-d", "old"], machine: null },
    outcome: { kind: "exited", code: 1, stdout: "", stderr: "error: cannot delete" },
  };

  const withoutOld = { repo: { checkouts: REPO.checkouts.filter((each) => each.path !== "/w/app/old") } };

  test("a remove that took the checkout away is off the list at once, also when its branch then failed or it was stopped", () => {
    const deleting = after(removing("/w/app/old"), "toggle_branch", "confirm").state;
    /** @type {import("../../mods/spacr/flows/remove.js").RemoveFailure} */
    const atBranch = { step: "branch", done: ["remove"], failure: gitFailed };
    expect(send(deleting, { kind: "remove-failed", error: atBranch }).state.source).toMatchObject(withoutOld);

    const stopped = after(deleting, "back", "confirm").state;
    expect(stopped).toMatchObject({ abandoned: true, sheet: { kind: "failure", failure: { kind: "stopped" } } });
    expect(send(stopped, { kind: "settled", error: null }).state.source).toMatchObject(withoutOld);
    /** @type {import("../../mods/spacr/flows/remove.js").RemoveFailure} */
    const stoppedAtBranch = { step: "branch", done: ["remove"], failure: { kind: "stopped" } };
    expect(send(stopped, { kind: "settled", error: stoppedAtBranch }).state.source).toMatchObject(withoutOld);
  });

  test("a remove that failed or was stopped before the checkout was taken away keeps it on the list", () => {
    const working = after(removing("/w/app/old"), "confirm").state;
    /** @type {import("../../mods/spacr/flows/remove.js").RemoveFailure} */
    const atRemove = { step: "remove", done: [], failure: gitFailed };
    expect(send(working, { kind: "remove-failed", error: atRemove }).state.source).toMatchObject({ repo: { checkouts: REPO.checkouts } });
    /** @type {import("../../mods/spacr/flows/remove.js").RemoveFailure} */
    const stoppedFirst = { step: "remove", done: [], failure: { kind: "stopped" } };
    const stopped = after(working, "back", "confirm").state;
    expect(send(stopped, { kind: "settled", error: stoppedFirst }).state.source).toMatchObject({ repo: { checkouts: REPO.checkouts } });
  });

  test("a remove that fails before the checkout is gone says what was done, and trying again asks again from the first step", () => {
    const working = after(removing("/w/app/old", { changes: { changed: 1, untracked: 0 } }), "confirm", "confirm_loss").state;
    /** @type {import("../../mods/spacr/flows/remove.js").RemoveFailure} */
    const error = { step: "remove", done: [], failure: gitFailed };
    const failed = send(working, { kind: "remove-failed", error });
    expect(failed.state.sheet).toEqual({
      kind: "failure",
      ...error,
      again: { kind: "remove", path: "/w/app/old", branch: null, gone: false },
      made: null,
    });
    const again = after(failed.state, "retry");
    expect(again.state.sheet).toMatchObject({ kind: "remove", step: 1, checks: null, deleteBranch: false });
    expect(again.effects.map((effect) => effect.kind)).toEqual(["checks"]);
  });

  test.each([
    ["the plain delete", {}, ["confirm"], /** @type {const} */ ("delete")],
    [
      "the confirmed delete of unmerged commits",
      { unmerged: { total: 2, commits: COMMITS } },
      ["confirm", "confirm_loss"],
      /** @type {const} */ ("delete-unmerged"),
    ],
  ])("a remove that fails at the branch has taken the checkout away: trying again runs only %s", (_what, found, keys, branch) => {
    const working = after(removing("/w/app/old", found), "toggle_branch", .../** @type {("confirm" | "confirm_loss")[]} */ (keys)).state;
    /** @type {import("../../mods/spacr/flows/remove.js").RemoveFailure} */
    const error = { step: "branch", done: ["remove"], failure: gitFailed };
    const failed = send(working, { kind: "remove-failed", error });
    expect(failed.state.sheet).toMatchObject({ again: { kind: "remove", path: "/w/app/old", branch: { name: "old" }, gone: true } });
    // The list read after the failure no longer has the checkout.
    const later = {
      ...failed.state,
      source: { ...HOME.source, repo: { ...REPO, checkouts: REPO.checkouts.filter((each) => each.path !== "/w/app/old") } },
    };
    const again = after(later, "retry");
    expect(again.effects).toEqual([
      {
        kind: "remove",
        request: {
          repo: later.source.repo,
          checkout: { path: "/w/app/old", branch: "old" },
          spaces: [],
          gone: true,
          force: false,
          branch,
        },
        engine: "git",
      },
    ]);
    expect(again.state).toMatchObject({ sheet: null, progress: { title: "Deleting the branch old", steps: ["branch"], step: "branch" } });
    const twice = send(again.state, { kind: "remove-failed", error: { step: "branch", done: [], failure: gitFailed } });
    expect(after(twice.state, "retry").effects).toEqual(again.effects);
  });

  test("a remove can be tried again only while the repo's machine can be used", () => {
    const working = after(removing("/w/app/old"), "confirm").state;
    /** @type {import("../../mods/spacr/flows/remove.js").RemoveFailure} */
    const error = { step: "remove", done: [], failure: gitFailed };
    const failed = send(working, { kind: "remove-failed", error }).state;
    expect(failureActions(failed, LIVE).retry).toBe(true);
    /** @type {import("../../mods/spacr/state/reducer.js").State} */
    const away = { ...failed, banner: { kind: "machine", machine: "nas", login: false, why: null } };
    expect(failureActions(away, LIVE).retry).toBe(false);
    expect(after(away, "retry")).toMatchObject({ effects: [], state: { progress: null, sheet: { kind: "failure" } } });
  });

  test("checks that cannot be read open the failure sheet, and nothing is removed", () => {
    const asked = after(on(HOME, "checkout:/w/app/old"), "remove").state;
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = { kind: "unreadable-file", path: "/x" };
    const failed = send(asked, { kind: "checks-failed", path: "/w/app/old", failure });
    expect(failed.state.sheet).toMatchObject({ kind: "failure", step: "checks", again: { kind: "remove", path: "/w/app/old" } });
    expect(after(failed.state, "confirm_loss", "confirm", "confirm_loss")).toMatchObject({
      effects: [],
      state: { progress: null, sheet: null },
    });
  });
});

describe("a new branch", () => {
  test("a valid name typed in the filter is created on Enter, from the default base", () => {
    const typed = send(HOME, { kind: "filter", text: "topic" }).state;
    expect(after(typed, "confirm").effects).toEqual([
      {
        kind: "create",
        request: {
          repo: REPO,
          source: { kind: "new", branch: "topic", base: "main" },
          pull: null,
          layout: null,
          repoFile: true,
          replace: null,
        },
        engine: "git",
      },
    ]);
    const based = { ...HOME, source: { ...HOME.source, config: { ...CONFIG, newBranchBase: "old" } } };
    const made = after(send(based, { kind: "filter", text: "topic" }).state, "confirm");
    expect(made.effects).toMatchObject([{ request: { source: { kind: "new", branch: "topic", base: "old" } } }]);
    expect(after(send(HOME, { kind: "filter", text: "a..b" }).state, "confirm")).toMatchObject({ effects: [], state: { progress: null } });
  });

  test("the options sheet opens from the empty row, or with the typed name, and creates on Enter once the name is free", () => {
    const opened = after(on(HOME, "new"), "confirm");
    expect(opened.state.sheet).toEqual({ kind: "new-branch", name: "", base: "main", layout: null, basePicked: false });
    expect(opened.effects).toEqual([
      { kind: "fill", field: "name", text: "" },
      { kind: "focus", field: "name" },
    ]);
    expect(after(opened.state, "confirm")).toMatchObject({ effects: [], state: { progress: null } });
    const named = send(opened.state, { kind: "name", text: "topic" });
    expect(named.effects).toEqual([{ kind: "details", repo: REPO, key: "new:topic", of: { kind: "new", branch: "topic" }, engine: "git" }]);
    expect(after(named.state, "confirm").effects).toEqual([
      {
        kind: "create",
        request: {
          repo: REPO,
          source: { kind: "new", branch: "topic", base: "main" },
          pull: null,
          layout: null,
          repoFile: true,
          replace: null,
        },
        engine: "git",
      },
    ]);
    const typed = after(send(HOME, { kind: "filter", text: "topic" }).state, "options");
    expect(typed.state.sheet).toEqual({ kind: "new-branch", name: "topic", base: "main", layout: null, basePicked: false });
    expect(after(opened.state, "back")).toMatchObject({
      state: { sheet: null },
      effects: [{ kind: "focus", field: "filter" }, { kind: "reveal" }],
    });
  });

  test("a name that is taken leads to what has it instead of making a second one", () => {
    const opened = after(on(HOME, "new"), "confirm").state;
    expect(after(send(opened, { kind: "name", text: "feat/export" }).state, "confirm").effects).toEqual([
      { kind: "go", space: "s-export" },
    ]);
    expect(after(send(opened, { kind: "name", text: "fix/login" }).state, "confirm").effects).toMatchObject([
      { kind: "create", request: { source: { kind: "branch", branch: "fix/login" } } },
    ]);
    expect(after(send(opened, { kind: "name", text: "a b" }).state, "confirm").effects).toEqual([]);
  });

  test("the base is picked on its own page: moves and Enter act there, Escape goes back to the sheet", () => {
    const opened = send(after(on(HOME, "new"), "confirm").state, { kind: "name", text: "topic" }).state;
    const page = send(opened, { kind: "base-wanted" });
    expect(page.effects).toEqual([
      { kind: "fill", field: "base", text: "" },
      { kind: "focus", field: "base" },
    ]);
    expect(viewOf(page.state, LIVE).sections.map((section) => section.id)).toEqual(["bases"]);
    expect(after(page.state, "back")).toMatchObject({
      state: { page: null, sheet: { base: "main" } },
      effects: [{ kind: "focus", field: "name" }],
    });
    const picked = after(page.state, "down", "confirm");
    expect(picked.state).toMatchObject({ page: null, sheet: { kind: "new-branch", name: "topic", base: "feat/export", basePicked: true } });
    expect(after(page.state, "back").state.sheet).toMatchObject({ basePicked: false });
    const filtered = send(page.state, { kind: "base-filter", text: "pag" }).state;
    expect(after(filtered, "confirm").state.sheet).toMatchObject({ base: "origin/paging" });
    const clicked = send(page.state, { kind: "row-clicked", key: "branch:old", clicks: 2 });
    expect(clicked.state).toMatchObject({ page: null, sheet: { base: "old" } });
    expect(after(picked.state, "confirm").effects).toMatchObject([
      { kind: "create", request: { source: { kind: "new", branch: "topic", base: "feat/export" } } },
    ]);
  });
});

describe("the machine and the background", () => {
  /** @type {import("../../mods/spacr/flows/host.js").Failure} */
  const away = {
    kind: "program",
    invocation: { program: "git", args: ["worktree", "list", "--porcelain"], machine: "nas" },
    outcome: { kind: "not-run", reason: "machine-unreachable", why: "connection refused" },
  };

  test("a machine that cannot be reached is a banner over the saved list: going still works, making and removing do not", () => {
    const unreachable = send(SAVED, { kind: "read-failed", folder: "/code/app", failure: away }).state;
    expect(unreachable).toMatchObject({
      source: { status: "ready" },
      sheet: null,
      reading: null,
      banner: { kind: "machine", machine: "nas", login: false, why: "connection refused" },
    });
    const fresh = send(HOME, { kind: "read-failed", folder: "/code/app", failure: away }).state;
    expect(canChange(fresh)).toBe(false);
    expect(after(fresh, "down", "confirm").effects).toEqual([{ kind: "go", space: "s-export" }]);
    expect(after(on(fresh, "branch:fix/login"), "confirm")).toMatchObject({ effects: [], state: { progress: null } });
    expect(after(on(fresh, "checkout:/w/app/old"), "remove")).toMatchObject({ effects: [], state: { sheet: null } });
    const retried = send(fresh, { kind: "banner-retry" });
    expect(retried.effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
    const back = send(retried.state, { kind: "read", repo: REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null }).state;
    expect(back.banner).toBeNull();
    expect(canChange(back)).toBe(true);
  });

  test("a machine that needs a login says so", () => {
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const login = { ...away, outcome: { kind: "not-run", reason: "machine-needs-login" } };
    expect(send(SAVED, { kind: "read-failed", folder: "/code/app", failure: login }).state.banner).toEqual({
      kind: "machine",
      machine: "nas",
      login: true,
      why: null,
    });
  });

  test("refresh fetches and then reads; a fetch that fails is a banner whose details open on request", () => {
    const refreshing = after(HOME, "refresh");
    expect(refreshing).toMatchObject({ state: { fetching: true }, effects: [{ kind: "fetch", repo: REPO, account: null }] });
    expect(after(refreshing.state, "refresh").effects).toEqual([]);
    const fetched = send(refreshing.state, { kind: "fetched" });
    expect(fetched.state).toMatchObject({ fetching: false, fetchedAt: NOW, reading: NOW });
    expect(fetched.effects).toEqual([{ kind: "read", folder: "/code/app", machine: null }]);
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = {
      kind: "program",
      invocation: { program: "git", args: ["fetch", "--all", "--prune"], machine: null },
      outcome: { kind: "exited", code: 1, stdout: "", stderr: "fatal: no route" },
    };
    const failed = send(refreshing.state, { kind: "fetch-failed", failure });
    expect(failed).toMatchObject({
      effects: [],
      state: { fetching: false, sheet: null, banner: { kind: "background", step: "fetch", failure } },
    });
    expect(send(failed.state, { kind: "banner-details" }).state.sheet).toEqual({
      kind: "failure",
      step: "fetch",
      done: [],
      failure,
      again: null,
      made: null,
    });
    expect(send(failed.state, { kind: "fetched" }).state.banner).toBeNull();
    expect(send(HOME, { kind: "background-failed", failure }).state.banner).toMatchObject({ kind: "background", step: "read" });
  });

  test("the repo is fetched in the background when that is due and the window is visible", () => {
    const due = { ...HOME, fetchedAt: NOW - 300_000 };
    expect(send(due, { kind: "tick", visible: true })).toMatchObject({
      state: { fetching: true },
      effects: [{ kind: "fetch", repo: REPO, account: null }],
    });
    expect(send(due, { kind: "tick", visible: false }).effects).toEqual([]);
    expect(send({ ...due, fetchedAt: NOW - 299_000 }, { kind: "tick", visible: true }).effects).toEqual([]);
    expect(send({ ...due, fetching: true }, { kind: "tick", visible: true }).effects).toEqual([]);
    expect(send({ ...SAVED, fetchedAt: null }, { kind: "tick", visible: true }).effects).toEqual([]);
  });

  test("a tick changes nothing unless time is on screen", () => {
    expect(reduce(HOME, { kind: "tick", visible: true }, LIVE, NOW + 1000).state).toBe(HOME);
    expect(reduce(HOME, { kind: "tick", visible: true }, LIVE, NOW + 60_000).state.now).toBe(NOW + 60_000);
    const reading = { ...HOME, reading: NOW };
    expect(reduce(reading, { kind: "tick", visible: true }, LIVE, NOW + 1000).state.now).toBe(NOW + 1000);
  });

  test("changes, details and the dialog's width arrive as they are read", () => {
    expect(send(HOME, { kind: "changes", path: "/w/app/old", changes: { changed: 1, untracked: 0 } }).state.changes).toEqual({
      "/w/app/old": { changed: 1, untracked: 0 },
    });
    expect(send(HOME, { kind: "details", key: "new:x", details: { kind: "planned", path: "/w/app/x" } }).state.details).toEqual({
      "new:x": { kind: "planned", path: "/w/app/x" },
    });
    expect(send(HOME, { kind: "resized", width: 560, zoom: 1 }).state.width).toBe(560);
  });

  test("the dialog's width is kept in the screen's points: the window's pixels divided by the zoom", () => {
    expect(send(HOME, { kind: "resized", width: 1280, zoom: 1.4 }).state.width).toBeCloseTo(914.29);
    expect(isNarrow(send(HOME, { kind: "resized", width: 1000, zoom: 1.4 }).state)).toBe(true);
    for (const zoom of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, "1.4"]) {
      expect(send(HOME, { kind: "resized", width: 700, zoom }).state.width).toBe(700);
    }
  });
});

describe("sheets over the list", () => {
  test("a broken config still opens the list, with a banner whose Details names each problem in a sheet", () => {
    /** @type {import("../../mods/spacr/core/config.js").ConfigProblem[]} */
    const problems = [
      { file: "user", place: "", problem: "is not valid JSON (line 3)", fix: "fix the syntax; until then spacr skips this file" },
    ];
    const early = after({ ...INITIAL_STATE, preview: false }, "down", "confirm").state;
    const { state, effects } = send(early, { kind: "read", repo: REPO, folder: "/code/app", config: CONFIG, problems, repoFile: null });
    expect(state).toMatchObject({ sheet: null, problems, held: [], progress: null });
    expect(effects.map((effect) => effect.kind)).toEqual(["changes", "save", "fetch", "reveal", "go"]);
    const details = send(state, { kind: "banner-details" }).state;
    expect(details.sheet).toEqual({ kind: "config", problems });
    expect(after(details, "confirm").state.sheet).toBeNull();
    /** @type {import("../../mods/spacr/state/reducer.js").State} */
    const away = { ...state, banner: { kind: "machine", machine: "nas", login: false, why: null } };
    expect(send(away, { kind: "banner-details" }).state.sheet).toBeNull();
  });

  test("a folder outside git opens the repo page with a notice, and the settings read with it", () => {
    const outside = send(INITIAL_STATE, { kind: "read", repo: null, folder: "/tmp", config: CONFIG, problems: [], repoFile: null });
    expect(outside.state).toMatchObject({
      source: { status: "none", notice: "/tmp is not in a git repository." },
      page: { kind: "repos" },
      settings: CONFIG,
    });
    expect(outside.effects).toEqual([
      { kind: "fill", field: "repos", text: "" },
      { kind: "focus", field: "repos" },
      { kind: "resolve", machine: null, folders: ["/code/app", "/w/app/feat-export"] },
    ]);
  });

  test("with no repo, nothing held runs, Enter on a repo switches to it, and Escape closes at once", () => {
    const typed = send(after(INITIAL_STATE, "confirm").state, { kind: "filter", text: "ma" }).state;
    const outside = send(typed, { kind: "read", repo: null, folder: "/tmp", config: CONFIG, problems: [], repoFile: null }).state;
    expect(outside.held).toEqual([]);
    expect(viewOf(outside, LIVE).highlighted).toMatchObject({ kind: "repo", title: "app", folder: "/code/app" });
    expect(after(outside, "remove", "options", "repos")).toMatchObject({ effects: [] });
    expect(after(outside, "confirm").effects).toEqual([{ kind: "switch", folder: "/code/app", machine: null }]);
    expect(after(outside, "back").effects).toEqual([{ kind: "close" }]);
  });
});

describe("pull requests", () => {
  const ON_GITHUB = { ...WITH_PULLS, preview: false };
  /** @type {import("../../mods/spacr/core/github.js").PullsRead} */
  const READ = { status: "on", via: null, account: null, lists: PULLS.lists, pulls: PULLS.pulls };

  /**
   * @param {import("../../mods/spacr/state/reducer.js").State} state
   * @returns {[string, string[]][]}
   */
  function sections(state) {
    return viewOf(state, LIVE).sections.map((section) => [section.id, section.rows.map((row) => row.title)]);
  }

  test("the scope moves forward and back with its keys, around the three, and not while pull requests are off", () => {
    expect(after(ON_GITHUB, "scope_next").state.scope).toBe("all");
    expect(after(ON_GITHUB, "scope_prev").state.scope).toBe("mine");
    expect(after(ON_GITHUB, "scope_next", "scope_next", "scope_next").state.scope).toBe("review");
    expect(sections(after(ON_GITHUB, "scope_prev").state)[1]).toEqual(["pulls", ["#398 Fix login crash"]]);
    expect(after(HOME, "scope_next").state.scope).toBeNull();
  });

  test("a click on a scope shows it, but not under a sheet", () => {
    expect(send(ON_GITHUB, { kind: "scope", scope: "all" }).state.scope).toBe("all");
    const sheet = {
      ...ON_GITHUB,
      sheet: /** @type {const} */ ({ kind: "new-branch", name: "", base: "main", layout: null, basePicked: false }),
    };
    expect(send(sheet, { kind: "scope", scope: "all" }).state.scope).toBe("review");
  });

  test("the first answer since opening moves a branch row whose pull request is in the scope to Pull requests, once", () => {
    const reading = { ...ON_GITHUB, pulls: null, pullsAt: NOW, pullsReading: true, scope: null, highlight: "branch:fix/login" };
    expect(sections(reading).slice(1, 3)).toEqual([
      ["pulls", []],
      ["branches", ["fix/login", "origin/paging", "feat/index"]],
    ]);
    const arrived = send(reading, { kind: "pulls", pulls: READ });
    expect(arrived.state).toMatchObject({ scope: "review", pullsReading: false, pullsAnswered: true, pulls: { ...READ, readAt: NOW } });
    expect(viewOf(arrived.state, LIVE).highlighted).toMatchObject({ title: "fix/login", pull: { number: 398 } });
    expect(sections(arrived.state).slice(1, 3)).toEqual([
      ["pulls", ["#401 Offline cache", "#409 Paging for search"]],
      ["branches", ["fix/login", "feat/index"]],
    ]);
    expect(arrived.effects).toEqual([
      {
        kind: "save",
        snapshot: {
          repo: GITHUB_REPO,
          readAt: NOW,
          fetchedAt: NOW,
          branchRows: 5,
          pullRows: 5,
          pullScope: "auto",
          pulls: { ...READ, readAt: NOW },
        },
      },
      { kind: "reveal", child: highlightedChild(viewOf(arrived.state, LIVE)) },
    ]);
    const again = send(arrived.state, {
      kind: "pulls",
      pulls: { ...READ, lists: { ...READ.lists, review: { numbers: [409, 398], full: false } } },
    });
    expect(sections(again.state).slice(1, 3)).toEqual([
      ["pulls", ["#409 Paging for search", "#401 Offline cache"]],
      ["branches", ["fix/login", "feat/index"]],
    ]);
    expect(sections(send(again.state, { kind: "filter", text: "" }).state).slice(1, 3)).toEqual([
      ["pulls", ["#409 Paging for search", "#398 Fix login crash"]],
      ["branches", ["feat/index"]],
    ]);
  });

  test("a highlighted branch row stays under Branches on the first answer, so the highlight never jumps", () => {
    const reading = { ...ON_GITHUB, pulls: null, pullsAt: NOW, pullsReading: true, scope: null, highlight: "branch:remote:origin/paging" };
    const answered = send(reading, { kind: "pulls", pulls: READ });
    const arrived = answered.state;
    expect(sections(arrived).slice(1, 3)).toEqual([
      ["pulls", ["#401 Offline cache"]],
      ["branches", ["fix/login", "origin/paging", "feat/index"]],
    ]);
    expect(viewOf(arrived, LIVE).highlighted).toMatchObject({ kind: "branch", title: "origin/paging", pull: { number: 409 } });
    expect(answered.effects).toContainEqual({ kind: "reveal", child: highlightedChild(viewOf(arrived, LIVE)) });
  });

  test("the answer scrolls to the highlight only on Home with no sheet up, so it never scrolls a page the person is not on", () => {
    const reading = { ...ON_GITHUB, pulls: null, pullsAt: NOW, pullsReading: true, scope: null, highlight: "branch:remote:origin/paging" };
    /** @param {import("../../mods/spacr/state/reducer.js").State} state */
    const reveals = (state) => send(state, { kind: "pulls", pulls: READ }).effects.filter((effect) => effect.kind === "reveal");
    expect(reveals(reading)).toHaveLength(1);
    expect(reveals({ ...reading, page: { kind: "repos", filter: "", highlight: null } })).toEqual([]);
    expect(reveals({ ...reading, sheet: { kind: "keys", filter: "" } })).toEqual([]);
  });

  test("pull requests that arrive under a sheet scroll to the highlight once the sheet closes", () => {
    const reading = { ...ON_GITHUB, pulls: null, pullsAt: NOW, pullsReading: true, scope: null, highlight: "branch:remote:origin/paging" };
    const arrived = send({ ...reading, sheet: { kind: "keys", filter: "" } }, { kind: "pulls", pulls: READ }).state;
    expect(after(arrived, "back").effects).toEqual([
      { kind: "focus", field: "filter" },
      { kind: "reveal", child: highlightedChild(viewOf({ ...arrived, sheet: null }, LIVE)) },
    ]);
  });

  test("after the first answer a changed scope or filter forgets the kept rows, and the next answer moves nothing again", () => {
    const answered = send({ ...ON_GITHUB, pullsReading: true }, { kind: "pulls", pulls: READ }).state;
    const scoped = send(answered, { kind: "scope", scope: "mine" }).state;
    expect(scoped).toMatchObject({ kept: { pulls: [], branches: [] }, pullsAnswered: true });
    expect(sections(scoped).slice(1, 3)).toEqual([
      ["pulls", ["#398 Fix login crash"]],
      ["branches", ["origin/paging", "feat/index"]],
    ]);
    const mine = { ...READ, lists: { ...READ.lists, mine: { numbers: [398, 409], full: false } } };
    expect(sections(send(scoped, { kind: "pulls", pulls: mine }).state).slice(1, 3)).toEqual([
      ["pulls", ["#398 Fix login crash"]],
      ["branches", ["origin/paging", "feat/index"]],
    ]);
    const typed = send(send(answered, { kind: "filter", text: "x" }).state, { kind: "filter", text: "" }).state;
    expect(typed).toMatchObject({ kept: { pulls: [], branches: [] }, pullsAnswered: true });
  });

  test("with saved pull requests on screen first, the fresh answer is the first one, and a switch to another repo starts over", () => {
    const saved = {
      repo: GITHUB_REPO,
      readAt: 1000,
      fetchedAt: 900,
      branchRows: 5,
      pullRows: 5,
      pullScope: /** @type {const} */ ("review"),
      pulls: { ...PULLS, lists: { ...PULLS.lists, review: { numbers: [401], full: false } }, readAt: NOW - 120_000 },
    };
    const opened = send({ ...INITIAL_STATE, preview: false }, { kind: "opened", saved, known: [], projects: [], home: "/home/me" }).state;
    expect(opened.pullsAnswered).toBe(false);
    const read = send(opened, { kind: "read", repo: GITHUB_REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null }).state;
    expect(sections(read).slice(1, 3)).toEqual([
      ["pulls", ["#401 Offline cache"]],
      ["branches", ["fix/login", "origin/paging", "feat/index"]],
    ]);
    const fresh = send(read, { kind: "pulls", pulls: READ }).state;
    expect(sections(fresh).slice(1, 3)).toEqual([
      ["pulls", ["#401 Offline cache", "#409 Paging for search"]],
      ["branches", ["fix/login", "feat/index"]],
    ]);
    const switched = send(fresh, { kind: "switched", folder: "/srv/api", machine: null, saved: null }).state;
    expect(switched).toMatchObject({ pullsAnswered: false, kept: { pulls: [], branches: [] } });
  });

  test("Enter on a pull request creates its space through gh; a highlighted branch with one creates from the branch", () => {
    const created = after(on(ON_GITHUB, "pull:401"), "confirm");
    expect(created.effects).toEqual([
      {
        kind: "create",
        request: {
          repo: GITHUB_REPO,
          source: { kind: "pull", number: 401, github: GITHUB, via: null, account: null },
          pull: PULLS.pulls.find((pull) => pull.number === 401) ?? null,
          layout: null,
          repoFile: true,
          replace: null,
        },
        engine: "git",
      },
    ]);
    expect(created.state.progress).toMatchObject({
      title: "Creating a space for #401 Offline cache",
      steps: ["plan", "pull", "checkout", "space", "layout", "show"],
    });
    expect(after(on(ON_GITHUB, "branch:fix/login"), "confirm").effects).toMatchObject([
      { kind: "create", request: { source: { kind: "branch", branch: "fix/login" } } },
    ]);
  });

  test("# keeps only the rows with a pull request and highlights the best of them", () => {
    const typed = send(ON_GITHUB, { kind: "filter", text: "#paging" }).state;
    expect(sections(typed)).toEqual([["pulls", ["#409 Paging for search"]]]);
    expect(viewOf(typed, LIVE).highlighted?.title).toBe("#409 Paging for search");
    expect(sections(send(ON_GITHUB, { kind: "filter", text: "#" }).state).map(([id]) => id)).toEqual(["spaces", "pulls", "branches"]);
  });

  test("an Enter given before git has answered never creates from a pull request", () => {
    const saved = { ...ON_GITHUB, source: { ...ON_GITHUB.source, config: null }, reading: NOW };
    const early = after(on(saved, "pull:401"), "confirm");
    expect(early).toMatchObject({ effects: [], state: { progress: null } });
    const read = send(early.state, { kind: "read", repo: GITHUB_REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null });
    expect(read.effects.map((effect) => effect.kind)).toEqual(["changes", "save"]);
    expect(read.state.progress).toBeNull();
  });

  test("the row of pull requests that are off opens its sheet, by Enter or one click; Check again reads them again", () => {
    /** @type {import("../../mods/spacr/core/github.js").PullsOff} */
    const off = { reason: "signed-out", machine: null, code: 1 };
    const offState = { ...ON_GITHUB, pulls: { status: /** @type {const} */ ("off"), off, readAt: NOW } };
    expect(sections(offState)[1]).toEqual(["pulls", ["Off: the GitHub CLI on this computer is not signed in"]]);
    const opened = after(on(offState, "pulls-off"), "confirm");
    expect(opened.state.sheet).toEqual({ kind: "pulls-off", off, machine: null });
    expect(send(offState, { kind: "row-clicked", key: "pulls-off", clicks: 1 }).state.sheet).toEqual(opened.state.sheet);
    expect(after(opened.state, "back")).toMatchObject({
      state: { sheet: null },
      effects: [{ kind: "focus", field: "filter" }, { kind: "reveal" }],
    });
    const again = after(opened.state, "confirm");
    expect(again.state).toMatchObject({ sheet: null, reading: NOW });
    expect(again.effects).toEqual([
      { kind: "read", folder: "/code/app", machine: null },
      { kind: "focus", field: "filter" },
      { kind: "reveal", child: highlightedChild(viewOf(again.state, LIVE)) },
    ]);
    const read = send(again.state, { kind: "read", repo: GITHUB_REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null });
    expect(read.effects.at(-1)).toEqual({ kind: "pulls", github: GITHUB, machine: null, limit: 100, remembered: null });
  });

  test("a repo with no remote on GitHub has them off at once, with no gh run", () => {
    const read = send(
      { ...HOME, pulls: null },
      { kind: "read", repo: REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null },
    );
    expect(read.state.pulls).toEqual({ status: "off", off: { reason: "not-github" }, readAt: NOW });
    expect(read.effects.some((effect) => effect.kind === "pulls")).toBe(false);
  });

  test("pull requests that cannot be read are a banner, and are read again on a tick once they are due", () => {
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = {
      kind: "program",
      invocation: { program: "gh", args: ["pr", "list"], machine: null },
      outcome: { kind: "exited", code: 1, stdout: "", stderr: "HTTP 502" },
    };
    const failed = send({ ...ON_GITHUB, pullsReading: true }, { kind: "pulls-failed", failure });
    expect(failed.state).toMatchObject({ pullsReading: false, banner: { kind: "background", step: "pulls", failure } });
    expect(reduce(failed.state, { kind: "tick", visible: true }, LIVE, NOW + 60_000).effects).toEqual([]);
    expect(reduce(failed.state, { kind: "tick", visible: true }, LIVE, NOW + 120_000).effects).toEqual([
      { kind: "pulls", github: GITHUB, machine: null, limit: 100, remembered: null },
    ]);
    expect(send({ ...failed.state, pullsReading: true }, { kind: "pulls", pulls: READ }).state.banner).toBeNull();
    const never = send({ ...ON_GITHUB, pulls: null, pullsAt: NOW, pullsReading: true }, { kind: "pulls-failed", failure });
    expect(viewOf(never.state, LIVE).sections[1]).toMatchObject({ id: "pulls", rows: [], reading: false });
  });

  test("pull requests are not read while a space is being created", () => {
    const busy = after(on(ON_GITHUB, "pull:401"), "confirm").state;
    expect(busy.progress).not.toBeNull();
    const tick = reduce(busy, { kind: "tick", visible: true }, LIVE, NOW + 120_000);
    expect(tick.effects.some((effect) => effect.kind === "pulls")).toBe(false);
  });

  test("each read of the pull requests keeps the rows where they were once, not once more per read", () => {
    const first = send(ON_GITHUB, { kind: "pulls", pulls: READ }).state;
    expect(first.kept.pulls).toEqual([401, 409]);
    const second = send(first, { kind: "pulls", pulls: READ }).state;
    expect(second.kept).toEqual({ pulls: [401, 409], branches: ["branch:fix/login", "branch:feat/index"] });
    expect(send(second, { kind: "pulls", pulls: READ }).state.kept).toEqual(second.kept);
  });

  test("a preview read that never answered is asked for again once the repo is read again; one that answered is kept", () => {
    /** @type {import("../../mods/spacr/flows/load.js").Details} */
    const answered = { kind: "pull", body: "", checks: [] };
    const asked = { ...ON_GITHUB, details: { "pull:401": null, "pull:409": answered, "branch:fix/login": null } };
    const read = send(asked, { kind: "read", repo: GITHUB_REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null });
    expect(read.state.details).toEqual({ "pull:409": answered });
  });

  test("refresh forgets where rows were kept and what was read for the previews, and reads the pull requests again", () => {
    const kept = {
      ...ON_GITHUB,
      pullsAnswered: true,
      kept: { pulls: [398], branches: [] },
      details: { "pull:401": { kind: /** @type {const} */ ("pull"), body: "", checks: [] } },
    };
    const refreshed = after(kept, "refresh");
    expect(refreshed.state).toMatchObject({
      fetching: true,
      kept: { pulls: [], branches: [] },
      pullsAt: null,
      pullsAnswered: false,
      details: {},
    });
    expect(refreshed.effects).toEqual([{ kind: "fetch", repo: GITHUB_REPO, account: null }]);
    const fetched = send(refreshed.state, { kind: "fetched" });
    expect(fetched.effects.at(-1)).toEqual({ kind: "read", folder: "/code/app", machine: null });
  });

  test("the account the pull requests were read as is read as again, until the person refreshes, even mid-read, or gh fails as it", () => {
    const asKim = { ...ON_GITHUB, pulls: { ...PULLS, account: "kim" }, pullsAt: null };
    const tick = /** @type {const} */ ({ kind: "tick", visible: true });
    /**
     * @param {{ via: string | null, account: string } | null} remembered
     * @returns {import("../../mods/spacr/state/reducer.js").Effect}
     */
    const pullsAs = (remembered) => ({
      kind: "pulls",
      github: GITHUB,
      machine: null,
      limit: 100,
      remembered,
    });
    expect(reduce(asKim, tick, LIVE, NOW).effects).toContainEqual(pullsAs({ via: null, account: "kim" }));
    const refreshed = after({ ...asKim, pullsAt: NOW }, "refresh");
    expect(refreshed.state.accountDropped).toBe(true);
    expect(refreshed.effects).toEqual([{ kind: "fetch", repo: GITHUB_REPO, account: "kim" }]);
    expect(reduce(refreshed.state, tick, LIVE, NOW).effects).toContainEqual(pullsAs(null));
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = {
      kind: "program",
      invocation: { program: "gh", args: ["pr", "list"], machine: null, account: "kim" },
      outcome: { kind: "exited", code: 1, stdout: "", stderr: "HTTP 401: Bad credentials" },
    };
    const failed = send({ ...asKim, pullsReading: true }, { kind: "pulls-failed", failure });
    expect(failed.state.accountDropped).toBe(true);
    const reread = reduce({ ...failed.state, pullsAt: null }, tick, LIVE, NOW);
    expect(reread.effects).toContainEqual(pullsAs(null));
    expect(reread.state.accountDropped).toBe(false);

    const reading = { ...asKim, pullsAt: NOW, pullsReading: true };
    const midRead = after(reading, "refresh");
    expect(midRead.effects).toEqual([{ kind: "fetch", repo: GITHUB_REPO, account: "kim" }]);
    const late = send(midRead.state, { kind: "pulls", pulls: { ...READ, account: "kim" } });
    expect(late.state).toMatchObject({ accountDropped: true, pullsAt: null, pulls: { account: "kim" } });
    const fetched = send(late.state, { kind: "fetched" });
    const read = send(fetched.state, {
      kind: "read",
      repo: GITHUB_REPO,
      folder: "/code/app",
      config: CONFIG,
      problems: [],
      repoFile: null,
    });
    expect(read.effects).toContainEqual(pullsAs(null));
    const asItWould = { ...failure, invocation: { program: "gh", args: ["pr", "list"], machine: null } };
    expect(send({ ...asKim, pullsReading: true }, { kind: "pulls-failed", failure: asItWould }).state.accountDropped).toBe(false);
  });

  describe("a background fetch that failed signed in as git would", () => {
    /** @type {import("../../mods/spacr/core/github.js").GitHubRepo} */
    const HTTPS = { ...GITHUB, ssh: false, remotes: { origin: "https://github.com/acme/app.git" } };
    const HTTPS_REPO = { ...GITHUB_REPO, github: HTTPS };
    /** Opened with nothing saved: the first fetch and the first read of the pull requests are both under way. */
    const COLD = {
      ...ON_GITHUB,
      source: { ...ON_GITHUB.source, repo: HTTPS_REPO },
      pulls: null,
      pullsAt: NOW,
      pullsReading: true,
      scope: null,
      fetching: true,
    };
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const FAILURE = {
      kind: "program",
      invocation: { program: "git", args: ["fetch", "--all", "--prune"], machine: null },
      outcome: {
        kind: "exited",
        code: 128,
        stdout: "",
        stderr: "remote: Repository not found.\nfatal: repository 'https://github.com/acme/app.git/' not found\n",
      },
    };
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const AS_KIM = { ...FAILURE, invocation: { ...FAILURE.invocation, account: "kim" } };
    /** @type {import("../../mods/spacr/core/github.js").PullsRead} */
    const KIM = { ...READ, account: "kim" };
    const HELD = send(COLD, { kind: "fetch-failed", failure: FAILURE }).state;

    /** @param {import("../../mods/spacr/state/reducer.js").Effect[]} effects */
    function fetches(effects) {
      return effects.filter((effect) => effect.kind === "fetch");
    }

    test("is kept off the banner while the pull requests are read, and is fetched again as the account they bring", () => {
      expect(HELD).toMatchObject({ fetching: false, fetchedAs: null, banner: null });
      expect(send(HELD, { kind: "banner-details" }).state.sheet).toBeNull();
      const answered = send(HELD, { kind: "pulls", pulls: KIM });
      expect(answered.state).toMatchObject({ fetching: true, fetchedAs: "kim", banner: null });
      expect(answered.effects.at(-1)).toEqual({ kind: "fetch", repo: HTTPS_REPO, account: "kim" });
      expect(send(answered.state, { kind: "fetched" }).state).toMatchObject({ banner: null, sheet: null });
    });

    test("read first, the pull requests' account fetches again as soon as the failure comes, which is never shown", () => {
      const answered = send(COLD, { kind: "pulls", pulls: KIM });
      expect(fetches(answered.effects)).toEqual([]);
      const failed = send(answered.state, { kind: "fetch-failed", failure: FAILURE });
      expect(failed.state).toMatchObject({ fetching: true, fetchedAs: "kim", banner: null });
      expect(fetches(failed.effects)).toEqual([{ kind: "fetch", repo: HTTPS_REPO, account: "kim" }]);
    });

    test("fetched again and failing again, it is that failure, as the account, that is shown, and it is not tried a third time", () => {
      const again = send(send(HELD, { kind: "pulls", pulls: KIM }).state, { kind: "fetch-failed", failure: AS_KIM });
      expect(again.state).toMatchObject({
        fetching: false,
        accountDropped: false,
        banner: { kind: "background", step: "fetch", failure: AS_KIM },
      });
      expect(fetches(again.effects)).toEqual([]);
      expect(fetches(send(again.state, { kind: "pulls", pulls: KIM }).effects)).toEqual([]);
    });

    test("pull requests that bring no account it can sign in as end the wait: the failure is shown", () => {
      /** @type {import("../../mods/spacr/core/github.js").PullsRead[]} */
      const answers = [READ, { ...KIM, via: "nas" }, { status: "off", off: { reason: "signed-out", machine: null, code: 1 } }];
      for (const pulls of answers) {
        const answered = send(HELD, { kind: "pulls", pulls });
        expect(answered.state.banner).toEqual({ kind: "background", step: "fetch", failure: FAILURE });
        expect(fetches(answered.effects)).toEqual([]);
      }
    });

    test("pull requests that fail end the wait too, and their own failure takes the banner, the later of the two", () => {
      /** @type {import("../../mods/spacr/flows/host.js").Failure} */
      const failure = {
        kind: "program",
        invocation: { program: "gh", args: ["auth", "status"], machine: null },
        outcome: { kind: "exited", code: 1, stdout: "", stderr: "error connecting to api.github.com\n" },
      };
      const failed = send(HELD, { kind: "pulls-failed", failure });
      expect(failed.state.banner).toEqual({ kind: "background", step: "pulls", failure });
      expect(fetches(failed.effects)).toEqual([]);
      const later = send({ ...failed.state, pullsReading: true }, { kind: "pulls", pulls: KIM });
      expect(later.state.banner).toBeNull();
      expect(fetches(later.effects)).toEqual([]);
    });

    test.each([
      ["a remote written as ssh", { ...COLD, source: ON_GITHUB.source }, FAILURE, false],
      ["no remote on GitHub", { ...HOME, fetching: true }, FAILURE, false],
      ["the fetch made as an account", { ...COLD, fetchedAs: "kim" }, AS_KIM, false],
      ["the pull requests read already, with no account", { ...COLD, pulls: { ...READ, readAt: NOW }, pullsReading: false }, FAILURE, true],
      ["gh on another machine than the repo", { ...COLD, pulls: { ...KIM, via: "nas", readAt: NOW }, pullsReading: false }, FAILURE, true],
    ])(
      "with %s, it is shown at once, and a later read's account fetches again only when that signs in differently",
      (_what, state, failure, again) => {
        const failed = send(state, { kind: "fetch-failed", failure });
        expect(failed.state.banner).toEqual({ kind: "background", step: "fetch", failure });
        const later = fetches(send(failed.state, { kind: "pulls", pulls: KIM }).effects);
        expect(later).toEqual(again ? [{ kind: "fetch", repo: HTTPS_REPO, account: "kim" }] : []);
      },
    );

    test("work under way when the account comes: it is fetched again once the work has ended, and nothing is shown meanwhile", () => {
      const working = after(on(HELD, "branch:fix/login"), "confirm").state;
      expect(working.progress).not.toBeNull();
      const answered = send(working, { kind: "pulls", pulls: KIM });
      expect(answered.state).toMatchObject({ fetching: false, banner: null });
      expect(fetches(answered.effects)).toEqual([]);
      expect(fetches(send(answered.state, { kind: "tick", visible: true }).effects)).toEqual([]);
      /** @type {import("../../mods/spacr/flows/host.js").Failure} */
      const failure = { kind: "stopped" };
      const ended = send(answered.state, { kind: "create-failed", error: { step: "checkout", done: ["plan"], failure, made: null } });
      expect(ended.state).toMatchObject({ progress: null, banner: null });
      const ticked = send(ended.state, { kind: "tick", visible: true });
      expect(ticked.state).toMatchObject({ fetching: true, fetchedAs: "kim", banner: null });
      expect(fetches(ticked.effects)).toEqual([{ kind: "fetch", repo: HTTPS_REPO, account: "kim" }]);
    });

    test("a fetch that works, or a switch to another repo, drops it", () => {
      const refreshed = after(HELD, "refresh");
      expect(fetches(refreshed.effects)).toEqual([{ kind: "fetch", repo: HTTPS_REPO, account: null }]);
      const fetched = send(refreshed.state, { kind: "fetched" }).state;
      expect(send(fetched, { kind: "pulls", pulls: READ }).state.banner).toBeNull();
      const switched = send(HELD, { kind: "switched", folder: "/srv/api", machine: null, saved: null }).state;
      expect(switched).toMatchObject({ fetchFailure: null, banner: null });
    });

    test("a banner put up while it is kept stays when the wait ends, and it is dropped", () => {
      const NAS_REPO = { ...HTTPS_REPO, machine: "nas" };
      const held = send({ ...COLD, source: { ...COLD.source, repo: NAS_REPO } }, { kind: "fetch-failed", failure: FAILURE }).state;
      /** @type {import("../../mods/spacr/flows/host.js").Failure} */
      const away = {
        kind: "program",
        invocation: { program: "git", args: ["status"], machine: "nas" },
        outcome: { kind: "not-run", reason: "machine-unreachable", why: "no route" },
      };
      const unreachable = send(send(held, { kind: "background-failed", failure: away }).state, { kind: "pulls", pulls: READ }).state;
      expect(unreachable).toMatchObject({ fetchFailure: null, banner: { kind: "machine", machine: "nas" } });
      /** @type {import("../../mods/spacr/flows/host.js").Failure} */
      const unread = {
        kind: "program",
        invocation: { program: "git", args: ["status"], machine: null },
        outcome: { kind: "exited", code: 128, stdout: "", stderr: "fatal: unable to read tree\n" },
      };
      const read = send(send(HELD, { kind: "background-failed", failure: unread }).state, { kind: "pulls", pulls: READ }).state;
      expect(read).toMatchObject({ fetchFailure: null, banner: { kind: "background", step: "read", failure: unread } });
    });

    test("Details open on a banner that the fetch made again clears or replaces close with it", () => {
      /** @type {import("../../mods/spacr/flows/host.js").Failure} */
      const unread = {
        kind: "program",
        invocation: { program: "git", args: ["status"], machine: null },
        outcome: { kind: "exited", code: 128, stdout: "", stderr: "fatal: unable to read tree\n" },
      };
      const details = send(send(HELD, { kind: "background-failed", failure: unread }).state, { kind: "banner-details" }).state;
      expect(details.sheet).toMatchObject({ kind: "failure", step: "read", failure: unread });
      const answered = send(details, { kind: "pulls", pulls: KIM }).state;
      expect(answered.sheet).toMatchObject({ kind: "failure", failure: unread });
      expect(send(answered, { kind: "fetched" }).state).toMatchObject({ banner: null, sheet: null });
      expect(send(answered, { kind: "fetch-failed", failure: AS_KIM }).state).toMatchObject({
        banner: { kind: "background", step: "fetch", failure: AS_KIM },
        sheet: null,
      });
      const shown = send({ ...COLD, source: ON_GITHUB.source }, { kind: "fetch-failed", failure: FAILURE }).state;
      const open = send(shown, { kind: "banner-details" }).state;
      expect(open.sheet).toMatchObject({ kind: "failure", step: "fetch", failure: FAILURE });
      expect(send({ ...open, fetching: true }, { kind: "fetched" }).state).toMatchObject({ banner: null, sheet: null });
    });
  });
});

describe("layouts", () => {
  const { config: RULED } = parseConfig(
    JSON.stringify({
      layouts: { dev: { tabs: [{ panes: [{}] }] }, start: { tabs: [{ panes: [{}] }] } },
      rules: [
        { layout: "start", source: "new" },
        { layout: "dev", source: "branch" },
      ],
    }),
    JSON.stringify({
      layouts: { review: { tabs: [{ panes: [{ command: "make review" }] }] } },
      rules: [{ layout: "review", source: "pr" }],
    }),
  );
  const LAID = {
    ...WITH_PULLS,
    preview: false,
    source: { ...WITH_PULLS.source, config: RULED },
    repoFile: { path: "/code/app/.spacr.json", approved: false },
  };

  /** @param {import("../../mods/spacr/state/reducer.js").State} state */
  function chooser(state) {
    return viewOf(state, LIVE).sections.flatMap((section) =>
      section.rows.flatMap((row) =>
        row.kind === "layout" ? [`${row.title}${row.picked ? " default" : ""}${row.unapproved ? " unapproved" : ""}`] : [],
      ),
    );
  }

  test("the rules pick the default layout per source: a pull request, a branch, a new branch", () => {
    expect(chooser(after(on(LAID, "pull:401"), "options").state)).toEqual(["default", "dev", "start", "review default unapproved"]);
    expect(chooser(after(on(LAID, "branch:feat/index"), "options").state)).toEqual([
      "default",
      "dev default",
      "start",
      "review unapproved",
    ]);
    const typed = send(LAID, { kind: "filter", text: "topic" }).state;
    const sheet = after(typed, "options").state;
    expect(chooser(send(sheet, { kind: "layout-wanted" }).state)).toEqual(["default", "dev", "start default", "review unapproved"]);
    expect(viewOf(after(on(LAID, "branch:fix/login"), "options").state, LIVE).highlighted?.title).toBe("review");
  });

  test("a pull request's layout is picked by its head branch, the name the create matches too, not the branch it is checked out as", () => {
    const { config } = parseConfig(
      JSON.stringify({ layouts: { dev: { tabs: [{ panes: [{}] }] } }, rules: [{ layout: "dev", source: "pr", branch: "offline" }] }),
    );
    const ruled = { ...LAID, source: { ...LAID.source, config } };
    expect(viewOf(after(on(ruled, "pull:401"), "options").state, LIVE).highlighted?.title).toBe("dev");
  });

  test("the chooser: moves pick, typing filters, Escape goes back, Enter creates with the one picked; nothing is made before", () => {
    const opened = after(on(LAID, "branch:feat/index"), "options");
    expect(opened.effects).toEqual([
      { kind: "fill", field: "layout", text: "" },
      { kind: "focus", field: "layout" },
    ]);
    expect(opened.state).toMatchObject({
      sheet: null,
      progress: null,
      page: { kind: "layouts", target: { kind: "create", replace: null } },
    });
    expect(after(opened.state, "down").highlighted).toBe("start");
    expect(after(opened.state, "back")).toMatchObject({ state: { page: null }, effects: [{ kind: "focus", field: "filter" }] });
    const filtered = send(opened.state, { kind: "layout-filter", text: "rev" }).state;
    expect(chooser(filtered)).toEqual(["review unapproved"]);
    expect(after(filtered, "confirm").effects).toEqual([
      {
        kind: "create",
        request: {
          repo: GITHUB_REPO,
          source: { kind: "branch", branch: "feat/index" },
          pull: null,
          layout: "review",
          repoFile: true,
          replace: null,
        },
        engine: "git",
      },
    ]);
    expect(send(opened.state, { kind: "row-clicked", key: "layout:start", clicks: 1 }).effects).toEqual([]);
    expect(send(opened.state, { kind: "row-clicked", key: "layout:start", clicks: 2 }).effects).toMatchObject([
      { request: { layout: "start" } },
    ]);
    expect(after(opened.state, "preview").state.preview).toBe(true);
  });

  test("on the new-branch sheet, the layout is changed on the chooser and comes back to the sheet", () => {
    const sheet = send(after(on(LAID, "new"), "confirm").state, { kind: "name", text: "topic" }).state;
    const page = send(sheet, { kind: "layout-wanted" });
    expect(page.state).toMatchObject({ sheet: { kind: "new-branch" }, page: { kind: "layouts", target: { kind: "new-branch" } } });
    const picked = after(page.state, "first", "confirm");
    expect(picked).toMatchObject({
      state: { page: null, sheet: { name: "topic", layout: "default" } },
      effects: [{ kind: "focus", field: "name" }],
    });
    expect(after(picked.state, "confirm").effects).toMatchObject([{ kind: "create", request: { layout: "default" } }]);
  });

  /** @type {import("../../mods/spacr/flows/create.js").CreatePlan} */
  const PLAN = {
    request: {
      repo: GITHUB_REPO,
      source: { kind: "branch", branch: "feat/index" },
      pull: null,
      layout: null,
      repoFile: true,
      replace: null,
    },
    pull: null,
    branch: "feat/index",
    checkout: "/w/app/feat-index",
    layout: {
      name: "review",
      origin: "repo",
      tabs: [
        {
          name: null,
          pane: { name: null, cwd: null, folder: "/w/app/feat-index", start: { kind: "typed", line: "make review" }, splits: [] },
        },
      ],
    },
    repoFile: { path: "/code/app/.spacr.json", machine: null, text: "{}", sha256: "1".repeat(64), approval: null },
    otherLayouts: [],
    hooks: [],
  };
  const creating = after(on(LAID, "branch:feat/index"), "confirm").state;
  /**
   * @param {import("../../mods/spacr/state/reducer.js").State} state
   * @returns {import("../../mods/spacr/state/reducer.js").State}  The approval sheet up long enough for a key to answer it.
   */
  const ask = (state) => ({ ...reduce(state, { kind: "approval", plan: PLAN }, LIVE, NOW - 300).state, now: NOW });
  const asking = ask(creating);

  test("A or S pressed within 300 ms of the approval sheet coming up does nothing, as it was typed ahead; a click always answers", () => {
    const fresh = send(creating, { kind: "approval", plan: PLAN }).state;
    expect(fresh.sheet).toMatchObject({ kind: "approval", shownAt: NOW });
    for (const command of /** @type {const} */ (["approve", "skip"])) {
      const early = reduce(fresh, { kind: "command", command, fromKey: true }, LIVE, NOW + 299);
      expect(early).toMatchObject({ state: { sheet: { kind: "approval" } }, effects: [] });
      expect(reduce(fresh, { kind: "command", command, fromKey: true }, LIVE, NOW + 300).effects).not.toEqual([]);
      expect(send(fresh, { kind: "command", command, fromScreen: true }).effects).not.toEqual([]);
    }
  });

  test("Approve sent by the app, as a bound key or herdr-app do sends it, does nothing; the dialog's own key or a click approves", () => {
    expect(send(asking, { kind: "command", command: "approve" })).toMatchObject({ state: asking, effects: [] });
    for (const from of [{ fromKey: true }, { fromScreen: true }]) {
      expect(send(asking, { kind: "command", command: "approve", ...from }).effects).toEqual([
        { kind: "approve", plan: PLAN, engine: "git" },
      ]);
    }
    expect(send(asking, { kind: "command", command: "skip" }).effects).not.toEqual([]);
  });

  test("a repo file not approved as it is shows the approval sheet; only A or a click approves, and Enter does nothing", () => {
    expect(asking).toMatchObject({
      progress: null,
      sheet: { kind: "approval", plan: PLAN, whole: false, wanted: { title: "feat/index" } },
    });
    for (const command of /** @type {const} */ (["confirm", "retry", "undo", "open_as_is", "confirm_loss", "down", "pick_layout"])) {
      expect(after(asking, command)).toMatchObject({ effects: [], state: asking });
    }
    const approved = after(asking, "approve");
    expect(approved.effects).toEqual([{ kind: "approve", plan: PLAN, engine: "git" }]);
    expect(approved.state).toMatchObject({
      sheet: null,
      progress: { step: "checkout", done: ["plan"], layout: "review", title: "Creating a space for feat/index" },
    });
    expect(send(asking, { kind: "whole-file" }).state.sheet).toMatchObject({ kind: "approval", whole: true });
    expect(after(asking, "back")).toMatchObject({
      state: { sheet: null, progress: null },
      effects: [{ kind: "focus", field: "filter" }, { kind: "reveal" }],
    });
  });

  test("Skip makes the space again without the repo file, and from the rules' pick, not the layout the file gave", () => {
    const skipped = after(asking, "skip");
    expect(skipped.effects).toEqual([
      {
        kind: "create",
        request: {
          repo: GITHUB_REPO,
          source: { kind: "branch", branch: "feat/index" },
          pull: null,
          layout: null,
          repoFile: false,
          replace: null,
        },
        engine: "git",
      },
    ]);
    expect(skipped.state).toMatchObject({ sheet: null, progress: { step: "plan" } });
  });

  test("Skip takes back the base the repo file gave a new branch, and keeps one the person picked, even the same one", () => {
    const based = { ...LAID, source: { ...LAID.source, config: { ...RULED, newBranchBase: "develop", ownNewBranchBase: null } } };
    const typed = after(send(based, { kind: "filter", text: "topic" }).state, "confirm");
    expect(typed.effects).toMatchObject([{ request: { source: { kind: "new", branch: "topic", base: "develop" } } }]);
    expect(after(ask(typed.state), "skip").effects).toMatchObject([
      { request: { source: { kind: "new", branch: "topic", base: "main" }, repoFile: false } },
    ]);
    for (const base of ["old", "develop"]) {
      const picked = after({ ...based, sheet: { kind: "new-branch", name: "topic", base, layout: null, basePicked: true } }, "confirm");
      expect(after(ask(picked.state), "skip").effects).toMatchObject([
        { request: { source: { kind: "new", branch: "topic", base }, repoFile: false } },
      ]);
    }
  });

  test("an approval or a skip given before the list is there is never kept, so it can never approve later", () => {
    const early = after(INITIAL_STATE, "approve", "skip", "pick_layout", "down");
    expect(early.state.held).toEqual(["down"]);
    const read = send(
      { ...early.state, preview: false },
      { kind: "read", repo: REPO, folder: "/code/app", config: RULED, problems: [], repoFile: null },
    );
    expect(read.effects.some((effect) => effect.kind === "approve" || effect.kind === "create")).toBe(false);
    expect(after(LAID, "approve", "skip")).toMatchObject({ effects: [], state: LAID });
  });

  test("the approval sheet blocks clicks on the list behind it", () => {
    expect(send(asking, { kind: "row-clicked", key: "branch:fix/login", clicks: 2 })).toEqual({ state: asking, effects: [] });
  });
});

describe("the repo page", () => {
  const { config: ROOTED } = parseConfig(JSON.stringify({ roots: ["~/code"], root_depth: 2, machines: { far: { roots: ["/srv"] } } }));
  const ROOTS = { ...HOME, source: { ...HOME.source, config: ROOTED }, settings: ROOTED };
  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const WITH_FAR = { ...LIVE, machines: [...LIVE.machines, { name: "far", away: false }] };
  /** @type {import("../../mods/spacr/core/repos.js").KnownRepo[]} */
  const KNOWN = [{ machine: "far", main: "/srv/api", name: "api", defaultBranch: "main", readAt: NOW - 1000, folders: ["/srv/api"] }];

  /**
   * @param {import("../../mods/spacr/state/reducer.js").State} state
   * @param {import("../../mods/spacr/state/reducer.js").Message | import("../../mods/spacr/state/reducer.js").Answer} message
   */
  function far(state, message) {
    return reduce(state, asMessage(state, message), WITH_FAR, NOW);
  }

  test("it opens on the repo shown, with what is known drawn at once and each machine's roots searched behind it, once", () => {
    const opened = after({ ...ROOTS, known: KNOWN }, "repos");
    expect(opened.state).toMatchObject({ page: { kind: "repos" }, scans: { "": { status: "reading" }, far: { status: "reading" } } });
    expect(opened.effects).toEqual([
      { kind: "fill", field: "repos", text: "" },
      { kind: "focus", field: "repos" },
      { kind: "scan", machine: null, roots: ["~/code"], depth: 2 },
      { kind: "scan", machine: "far", roots: ["/srv"], depth: 2 },
      { kind: "resolve", machine: null, folders: ["/code/app", "/w/app/feat-export"] },
    ]);
    expect(viewOf(opened.state, WITH_FAR).highlighted).toMatchObject({ title: "app", current: true });
    const back = after(opened.state, "back");
    expect(back).toMatchObject({ state: { page: null }, effects: [{ kind: "focus", field: "filter" }] });
    expect(after(back.state, "repos").effects).toEqual([
      { kind: "fill", field: "repos", text: "" },
      { kind: "focus", field: "repos" },
    ]);
  });

  test("a machine's search arrives as it is read; one that failed can be tried again, one under way is not started twice", () => {
    const opened = after(ROOTS, "repos").state;
    const read = far(opened, { kind: "scanned", machine: null, folders: ["/home/me/code/lib"] }).state;
    expect(viewOf(read, WITH_FAR).sections[0]?.rows.map((row) => row.title)).toEqual(["app", "feat-export", "lib"]);
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = {
      kind: "program",
      invocation: { program: "sh", args: [], machine: "far" },
      outcome: { kind: "not-run", reason: "machine-unreachable", why: "no route" },
    };
    const away = far(read, { kind: "scan-failed", machine: "far", failure }).state;
    expect(viewOf(away, WITH_FAR).sections[1]?.machine).toEqual({ name: "far", state: { kind: "away", why: "no route" }, retry: true });
    expect(far(away, { kind: "rescan", machine: "far" }).effects).toEqual([{ kind: "scan", machine: "far", roots: ["/srv"], depth: 2 }]);
    expect(far(opened, { kind: "rescan", machine: "far" }).effects).toEqual([]);
  });

  test("Refresh reads the config again and searches the roots it names, leaving a search under way to finish", () => {
    const opened = after(ROOTS, "repos").state;
    const read = far(opened, { kind: "scanned", machine: null, folders: ["/home/me/code/lib"] }).state;
    const refreshed = after(read, "refresh");
    expect(refreshed.effects).toEqual([{ kind: "settings" }]);
    expect(refreshed.state.scans).toEqual({ far: { status: "reading" } });
    const { config: MORE } = parseConfig(JSON.stringify({ roots: ["~/code", "~/src"], machines: { far: { roots: ["/srv"] } } }));
    expect(far(refreshed.state, { kind: "settings", config: MORE, problems: [] }).effects).toEqual([
      { kind: "scan", machine: null, roots: ["~/code", "~/src"], depth: 3 },
    ]);
  });

  test("Refresh there keeps the warning about the repo's own file, which only reading the repo again can clear", () => {
    const repoProblem = { file: /** @type {const} */ ("repo"), place: "", problem: "is not valid JSON", fix: "Fix it." };
    const userProblem = { file: /** @type {const} */ ("user"), place: "roots", problem: "is not a list", fix: "Make it one." };
    const broken = { ...ROOTS, problems: [repoProblem, userProblem] };
    const refreshed = after(after(broken, "repos").state, "refresh").state;
    const read = far(refreshed, { kind: "settings", config: ROOTED, problems: [] }).state;
    expect(read.problems).toEqual([repoProblem]);
    expect(after(read, "back").state.problems).toEqual([repoProblem]);
  });

  test("git is asked once which repo a space no saved list has is in; its row says so until git answers, then names the repo", () => {
    /** @type {import("../../mods/spacr/core/live.js").Live} */
    const live = {
      ...LIVE,
      spaces: [
        ...LIVE.spaces,
        { id: "s-a", name: "a", machine: null, folder: "/code/tool.a", branch: "a", active: false, status: null, tabs: [{ id: "t-a" }] },
      ],
    };
    const known = [{ machine: null, main: "/code/app", name: "app", defaultBranch: "main", readAt: NOW, folders: ["/w/app/feat-export"] }];
    const opened = reduce({ ...ROOTS, known }, { kind: "command", command: "repos" }, live, NOW);
    expect(opened.effects.at(-1)).toEqual({ kind: "resolve", machine: null, folders: ["/code/tool.a"] });
    expect(viewOf(opened.state, live).sections[0]?.rows.at(-1)).toMatchObject({ title: "tool.a", reading: true });
    const named = reduce(opened.state, { kind: "resolved", machine: null, folder: "/code/tool.a", main: "/code/tool" }, live, NOW).state;
    expect(viewOf(named, live).sections[0]?.rows.at(-1)).toMatchObject({
      title: "tool",
      folder: "/code/tool",
      reading: false,
      spaces: ["a"],
    });
    const again = reduce(after(named, "back").state, { kind: "command", command: "repos" }, live, NOW);
    expect(again.effects.filter((effect) => effect.kind === "resolve")).toEqual([]);
  });

  test("a folder switched to that turns out not to be in git leaves the repo page up, and nothing waits for it any more", () => {
    const switched = far(after(ROOTS, "repos").state, { kind: "switched", folder: "/srv/plain", machine: "far", saved: null }).state;
    expect(switched.target).toEqual({ folder: "/srv/plain", machine: "far" });
    const read = far(switched, { kind: "read", repo: null, folder: "/srv/plain", config: ROOTED, problems: [], repoFile: null }).state;
    expect(read).toMatchObject({ target: null, page: { kind: "repos" }, source: { status: "none" } });
  });

  test("what was read for the repo before a switch is dropped, whatever it is", () => {
    const before = after(ROOTS, "repos").state;
    const switched = far(before, { kind: "switched", folder: "/srv/api", machine: "far", saved: null }).state;
    expect(switched.generation).toBe(before.generation + 1);
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = { kind: "stopped" };
    /** @type {import("../../mods/spacr/state/reducer.js").Answer[]} */
    const late = [
      { kind: "read", repo: REPO, folder: "/code/app", config: CONFIG, problems: [], repoFile: null },
      { kind: "read-failed", folder: "/code/app", failure },
      { kind: "home", home: { machine: null, folder: "/home/me" } },
      { kind: "fetched" },
      { kind: "fetch-failed", failure },
      { kind: "pulls", pulls: { status: "off", off: { reason: "not-github" } } },
      { kind: "pulls-failed", failure },
      { kind: "background-failed", failure },
      { kind: "changes", path: "/code/app", changes: { changed: 1, untracked: 0 } },
      { kind: "details", key: "branch:fix/login", details: { kind: "planned", path: "/w/app/fix-login" } },
      { kind: "checks", path: "/w/app/old", checks: CLEAN },
      { kind: "checks-failed", path: "/w/app/old", failure },
    ];
    for (const answer of late) {
      expect(far(switched, { kind: "answer", generation: before.generation, answer })).toEqual({ state: switched, effects: [] });
    }
    const api = { ...REPO, machine: "far", main: "/srv/api", name: "api" };
    const read = far(switched, {
      kind: "answer",
      generation: switched.generation,
      answer: { kind: "read", repo: api, folder: "/srv/api", config: CONFIG, problems: [], repoFile: null },
    });
    expect(read.state).toMatchObject({ source: { status: "ready", repo: { name: "api" } }, target: null });
  });

  test("Enter on another repo switches to it: Home starts again on what was saved for it, and reads it where it is", () => {
    /** @type {import("../../mods/spacr/state/reducer.js").State} */
    const opened = { ...after({ ...ROOTS, known: KNOWN }, "repos").state, folded: ["branches"] };
    const picked = far(opened, { kind: "row-clicked", key: 'repo:["far","/srv/api"]', clicks: 2 });
    expect(picked.effects).toEqual([{ kind: "switch", folder: "/srv/api", machine: "far" }]);
    const switched = far(picked.state, { kind: "switched", folder: "/srv/api", machine: "far", saved: null });
    expect(switched.state).toMatchObject({
      source: { status: "reading" },
      page: null,
      target: { folder: "/srv/api", machine: "far" },
      folded: ["branches"],
      known: KNOWN,
    });
    expect(switched.effects).toEqual([
      { kind: "fill", field: "filter", text: "" },
      { kind: "focus", field: "filter" },
      { kind: "read", folder: "/srv/api", machine: "far" },
    ]);
    const api = {
      ...REPO,
      machine: "far",
      main: "/srv/api",
      name: "api",
      checkouts: [{ path: "/srv/api", branch: "main", missing: false, locked: null }],
    };
    const home = far(switched.state, { kind: "read", repo: api, folder: "/srv/api", config: CONFIG, problems: [], repoFile: null }).state;
    expect(home).toMatchObject({ source: { status: "ready", repo: { name: "api" } }, target: null });
    expect(home.known.map((repo) => repo.main)).toEqual(["/srv/api"]);
    expect(after(opened, "confirm")).toMatchObject({ state: { page: null }, effects: [{ kind: "focus", field: "filter" }] });
  });

  test("switching while stopped work still runs keeps it stopped, so nothing new starts", () => {
    const stopped = { ...after(ROOTS, "repos").state, abandoned: true };
    expect(far(stopped, { kind: "switched", folder: "/srv/api", machine: "far", saved: null }).state.abandoned).toBe(true);
  });

  test("the repo page has a filter of its own, and moves like any list", () => {
    const opened = after({ ...ROOTS, known: KNOWN }, "repos").state;
    const typed = far(opened, { kind: "repos-filter", text: "api" }).state;
    expect(viewOf(typed, WITH_FAR).highlighted).toMatchObject({ title: "api" });
    expect(typed.filter).toBe("");
    expect(far(opened, { kind: "command", command: "down" }).state.page).toMatchObject({ highlight: 'repo:[null,"/w/app/feat-export"]' });
    expect(far(opened, { kind: "command", command: "section_next" }).state.page).toMatchObject({ highlight: 'repo:["far","/srv/api"]' });
  });
});

describe("projects", () => {
  const { config: WITH_PROJECTS } = parseConfig(
    JSON.stringify({
      projects: [
        { name: "Setup", folder: "~", description: "dotfiles and machine setup" },
        { name: "Docs", folder: "~/docs", layout: "write" },
        { name: "Notes", folder: "/srv/notes", machine: "far" },
      ],
      layouts: { write: { tabs: [{ panes: [{ command: "nvim" }] }] } },
    }),
  );
  const [, DOCS, NOTES] = WITH_PROJECTS.projects;
  if (DOCS === undefined || NOTES === undefined) {
    throw new Error("the test projects cannot be used");
  }
  /** @type {import("../../mods/spacr/core/snapshot.js").SavedProject[]} */
  const SAVED_PROJECTS = WITH_PROJECTS.projects.map(({ name, folder, machine, description, layout }) => ({
    name,
    folder,
    machine,
    description,
    layout: layout.name,
  }));
  /** @type {import("../../mods/spacr/state/reducer.js").State} */
  const KNOWN_HERE = { ...HOME, source: { ...HOME.source, config: WITH_PROJECTS }, settings: WITH_PROJECTS, homes: { "": "/home/me" } };
  /** @type {import("../../mods/spacr/state/reducer.js").State} */
  const OUTSIDE = { ...KNOWN_HERE, source: { status: "none", notice: null } };
  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const WITH_FAR = { ...LIVE, machines: [...LIVE.machines, { name: "far", away: false }] };
  /**
   * @param {string} id
   * @param {string} folder
   * @returns {import("../../mods/spacr/core/live.js").LiveSpace}
   */
  const plain = (id, folder) => ({
    id,
    name: id,
    machine: null,
    folder,
    branch: null,
    active: false,
    status: null,
    tabs: [{ id: `t-${id}` }],
  });
  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const IN_SETUP = { ...WITH_FAR, spaces: [...LIVE.spaces, plain("s-setup", "/home/me")], focused: { space: "s-setup" } };

  /**
   * @param {import("../../mods/spacr/state/reducer.js").State} state
   * @param {import("../../mods/spacr/state/reducer.js").Message | import("../../mods/spacr/state/reducer.js").Answer} message
   * @param {import("../../mods/spacr/core/live.js").Live} [live]
   */
  function to(state, message, live = WITH_FAR) {
    return reduce(state, asMessage(state, message), live, NOW);
  }

  /**
   * The repo page, with the home folder on `far` read when the app knows that machine.
   *
   * @param {import("../../mods/spacr/state/reducer.js").State} state
   * @param {string | null} highlight
   * @param {import("../../mods/spacr/core/live.js").Live} [live]
   */
  function page(state, highlight, live = WITH_FAR) {
    const opened = to(state, { kind: "command", command: "repos", fromKey: true }, live).state;
    const homed = to(opened, { kind: "machine-home", machine: "far", folder: "/home/far" }, live).state;
    return { ...homed, page: { kind: /** @type {const} */ ("repos"), filter: "", highlight } };
  }

  test("they come first on the repo page, in the config's order, and count with the repos; the filter matches the name, then the description", () => {
    const opened = page(KNOWN_HERE, null);
    const view = viewOf(opened, WITH_FAR);
    expect(view.sections[0]).toMatchObject({ id: "projects", rows: [{ title: "Setup" }, { title: "Docs" }, { title: "Notes" }] });
    expect(view.total).toBe(5);
    const named = viewOf(to(opened, { kind: "repos-filter", text: "note" }).state, WITH_FAR);
    expect(named.sections[0]?.rows).toMatchObject([{ title: "Notes", positions: [0, 1, 2, 3] }]);
    const described = viewOf(to(opened, { kind: "repos-filter", text: "dotfiles" }).state, WITH_FAR);
    expect(described.sections[0]?.rows).toMatchObject([{ title: "Setup", positions: [] }]);
  });

  test("the highlight starts on the repo Home shows, else on the project the person is in, else on the first row", () => {
    const inDocs = { ...WITH_FAR, spaces: [...LIVE.spaces, plain("s-docs", "/home/me/docs")], focused: { space: "s-docs" } };
    expect(viewOf(page(KNOWN_HERE, null, inDocs), inDocs).highlighted).toMatchObject({ kind: "repo", title: "app" });
    expect(viewOf(page(OUTSIDE, null, inDocs), inDocs).highlighted).toMatchObject({ kind: "project", title: "Docs", current: true });
    expect(viewOf(page(OUTSIDE, null), WITH_FAR).highlighted).toMatchObject({ kind: "project", title: "Setup", current: false });
  });

  test("Enter goes to the project's space when one is open, and else opens one, with the page giving way to its progress", () => {
    expect(
      to(page(KNOWN_HERE, "project:Setup", IN_SETUP), { kind: "command", command: "confirm", fromKey: true }, IN_SETUP).effects,
    ).toEqual([{ kind: "go", space: "s-setup", project: "Setup" }]);
    const opening = to(page(KNOWN_HERE, "project:Docs"), { kind: "command", command: "confirm", fromKey: true });
    expect(opening.effects).toEqual([{ kind: "project", project: DOCS, replace: null }]);
    expect(opening.state).toMatchObject({
      page: null,
      sheet: null,
      progress: {
        title: "Opening a space for Docs",
        steps: ["plan", "space", "layout", "show"],
        step: "plan",
        layout: "write",
        machine: null,
        again: { kind: "project", name: "Docs" },
      },
    });
    const remote = to(page(KNOWN_HERE, "project:Notes"), { kind: "command", command: "confirm", fromKey: true });
    expect(remote.effects).toEqual([{ kind: "project", project: NOTES, replace: null }]);
  });

  test("Enter does nothing, and is not kept for later, until the config and the machine's home folder are read and while the machine is away", () => {
    const confirm = /** @type {const} */ ({ kind: "command", command: "confirm", fromKey: true });
    const unread = page({ ...KNOWN_HERE, settings: null, savedProjects: SAVED_PROJECTS }, "project:Docs");
    expect(projectWaits(unread, WITH_FAR, null)).toBe("reading");
    expect(to(unread, confirm)).toEqual({ state: unread, effects: [] });
    const asking = { ...page(KNOWN_HERE, "project:Notes"), homes: { "": "/home/me", far: null } };
    expect(projectWaits(asking, WITH_FAR, "far")).toBe("reading");
    expect(to(asking, confirm)).toEqual({ state: asking, effects: [] });
    /** @type {import("../../mods/spacr/core/live.js").Live} */
    const away = { ...LIVE, machines: [...LIVE.machines, { name: "far", away: true }] };
    const out = page(KNOWN_HERE, "project:Notes");
    expect(projectWaits(out, away, "far")).toBe("away");
    expect(to(out, confirm, away)).toEqual({ state: out, effects: [] });
    expect(projectWaits({ ...out, abandoned: true }, WITH_FAR, "far")).toBe("finishing");
    expect(to({ ...out, abandoned: true }, confirm).state.note).toBe("The work you stopped is still finishing its last step.");
    const unknown = page(KNOWN_HERE, "project:Notes", LIVE);
    expect(projectWaits(unknown, LIVE, "far")).toBeNull();
    expect(to(unknown, confirm, LIVE).effects).toEqual([{ kind: "project", project: NOTES, replace: null }]);
  });

  test("Enter goes to a space open in a project's full path on a machine that is away, its home folder not known", () => {
    /** @type {import("../../mods/spacr/core/live.js").Live} */
    const away = {
      ...LIVE,
      machines: [...LIVE.machines, { name: "far", away: true }],
      spaces: [...LIVE.spaces, { ...plain("s-notes", "/srv/notes"), machine: "far" }],
    };
    const out = { ...page(KNOWN_HERE, "project:Notes", away), homes: { "": "/home/me" } };
    expect(to(out, { kind: "command", command: "confirm", fromKey: true }, away).effects).toEqual([
      { kind: "go", space: "s-notes", project: "Notes" },
    ]);
  });

  test("the home folder on each machine the app knows that a project is on is asked for once; one that could not be read is asked again", () => {
    const opened = to(KNOWN_HERE, { kind: "command", command: "repos", fromKey: true });
    expect(opened.effects).toContainEqual({ kind: "machine-home", machine: "far" });
    expect(opened.state.homes).toEqual({ "": "/home/me", far: null });
    const again = to(to(opened.state, { kind: "command", command: "back", fromKey: true }).state, {
      kind: "command",
      command: "repos",
      fromKey: true,
    });
    expect(again.effects.filter((effect) => effect.kind === "machine-home")).toEqual([]);
    const failed = to(opened.state, { kind: "machine-home", machine: "far", folder: null }).state;
    expect(failed.homes).toEqual({ "": "/home/me" });
    const back = to(failed, { kind: "command", command: "back", fromKey: true }).state;
    expect(to(back, { kind: "command", command: "repos", fromKey: true }).effects).toContainEqual({ kind: "machine-home", machine: "far" });
    expect(
      to(KNOWN_HERE, { kind: "command", command: "repos", fromKey: true }, LIVE).effects.filter((effect) => effect.kind === "machine-home"),
    ).toEqual([]);
  });

  test("Remove and options do nothing on a project's row", () => {
    const on = page(KNOWN_HERE, "project:Docs");
    expect(to(on, { kind: "command", command: "remove", fromKey: true })).toEqual({ state: on, effects: [] });
    expect(to(on, { kind: "command", command: "options", fromKey: true })).toEqual({ state: on, effects: [] });
  });

  test("opened in a project's space outside git with no saved list, it shows the repo page with nothing read but the config", () => {
    const opened = reduce(
      INITIAL_STATE,
      { kind: "opened", saved: null, known: [], projects: SAVED_PROJECTS, home: "/home/me" },
      IN_SETUP,
      NOW,
    );
    expect(opened.state).toMatchObject({ source: { status: "none", notice: null }, page: { kind: "repos" } });
    expect(viewOf(opened.state, IN_SETUP).highlighted).toMatchObject({ kind: "project", title: "Setup", current: true });
    expect(opened.effects).toEqual([
      { kind: "fill", field: "repos", text: "" },
      { kind: "focus", field: "repos" },
      { kind: "machine-home", machine: "far" },
      { kind: "resolve", machine: null, folders: ["/code/app", "/w/app/feat-export"] },
      { kind: "settings" },
    ]);
  });

  test("it reads the repo as before when the space is in git, when a list was saved for its folder, or when the project's home is not known yet", () => {
    /** @param {import("../../mods/spacr/core/live.js").Live} live @param {Partial<import("../../mods/spacr/state/reducer.js").Message & { kind: "opened" }>} [more] */
    const opening = (live, more = {}) =>
      reduce(
        INITIAL_STATE,
        { kind: "opened", saved: null, known: [], projects: SAVED_PROJECTS, home: "/home/me", ...more },
        live,
        NOW,
      ).effects.map((effect) => effect.kind);
    const inGit = { ...IN_SETUP, spaces: [...LIVE.spaces, { ...plain("s-setup", "/home/me"), branch: "main" }] };
    expect(opening(inGit)).toEqual(["read"]);
    const saved = {
      repo: REPO,
      readAt: 1000,
      fetchedAt: 900,
      branchRows: 2,
      pullRows: 5,
      pullScope: /** @type {const} */ ("auto"),
      pulls: null,
    };
    expect(opening(IN_SETUP, { saved })).toEqual(["read"]);
    const farHome = {
      ...WITH_FAR,
      spaces: [...LIVE.spaces, { ...plain("s-far", "/home/far"), machine: "far" }],
      focused: { space: "s-far" },
    };
    expect(opening(farHome, { projects: [{ name: "Far", folder: "~", machine: "far", description: null, layout: "default" }] })).toEqual([
      "read",
    ]);
  });

  test("in a project's space the repo page gives no 'not in a git repository' notice; elsewhere it does", () => {
    /** @type {import("../../mods/spacr/state/reducer.js").Answer} */
    const outside = { kind: "read", repo: null, folder: "/home/me", config: WITH_PROJECTS, problems: [], repoFile: null };
    const reading = { ...INITIAL_STATE, homes: { "": "/home/me" } };
    expect(to(reading, outside, IN_SETUP).state.source).toEqual({ status: "none", notice: null });
    expect(to(reading, outside).state.source).toEqual({ status: "none", notice: "/home/me is not in a git repository." });
    const switching = { ...reading, target: { folder: "/home/me", machine: null } };
    expect(to(switching, outside, IN_SETUP).state.source).toEqual({ status: "none", notice: "/home/me is not in a git repository." });
  });

  test("the projects are saved for the next open when a config read changes them, and only then", () => {
    const first = to({ ...INITIAL_STATE, homes: { "": "/home/me" } }, { kind: "settings", config: WITH_PROJECTS, problems: [] });
    expect(first.effects).toContainEqual({ kind: "save-projects", projects: SAVED_PROJECTS });
    expect(to(first.state, { kind: "settings", config: WITH_PROJECTS, problems: [] }).effects).toEqual([]);
    expect(to(first.state, { kind: "settings", config: CONFIG, problems: [] }).effects).toContainEqual({
      kind: "save-projects",
      projects: [],
    });
  });

  /** @type {import("../../mods/spacr/flows/create.js").CreateFailure} */
  const missing = {
    step: "plan",
    done: [],
    failure: {
      kind: "program",
      invocation: { program: "sh", args: [], machine: "far" },
      outcome: { kind: "not-run", reason: "machine-unreachable", why: "timed out" },
    },
    made: null,
  };

  test("a failure stays on its sheet, also outside git, is never a machine's banner, and reads nothing; closing it goes back to the page", () => {
    const opening = to(page(OUTSIDE, "project:Notes"), { kind: "command", command: "confirm", fromKey: true }).state;
    const failed = to(opening, { kind: "create-failed", error: missing });
    expect(failed.effects).toEqual([]);
    expect(failed.state).toMatchObject({
      banner: null,
      progress: null,
      page: null,
      sheet: { kind: "failure", step: "plan", done: [], again: { kind: "project", name: "Notes" }, made: null },
    });
    expect(failureActions(failed.state, WITH_FAR)).toEqual({ retry: true, open: null, undo: null, pick: false });
    const away = { ...LIVE, machines: [...LIVE.machines, { name: "far", away: true }] };
    expect(failureActions(failed.state, away)).toEqual({ retry: false, open: null, undo: null, pick: false });
    expect(to(failed.state, { kind: "command", command: "undo", fromKey: true }).effects).toEqual([]);
    expect(to(failed.state, { kind: "command", command: "pick_layout", fromKey: true }).effects).toEqual([]);
    const closed = to(failed.state, { kind: "command", command: "back", fromKey: true });
    expect(closed.state).toMatchObject({ sheet: null, page: { kind: "repos", highlight: "project:Notes" } });
    expect(closed.effects).toContainEqual({ kind: "reveal", child: 3 });
  });

  test("trying again closes the half-made space first, and the space the try made can be opened as it is", () => {
    const opening = to(page(KNOWN_HERE, "project:Docs"), { kind: "command", command: "confirm", fromKey: true }).state;
    /** @type {import("../../mods/spacr/flows/create.js").CreateFailure} */
    const error = {
      step: "layout",
      done: ["plan", "space"],
      failure: { kind: "command-unseen", name: "tab.new", args: {}, seconds: 10 },
      made: "s-docs",
    };
    const failed = to(opening, { kind: "create-failed", error }).state;
    const half = { ...WITH_FAR, spaces: [...LIVE.spaces, plain("s-docs", "/home/me/docs")] };
    expect(failureActions(failed, half)).toEqual({ retry: true, open: "s-docs", undo: null, pick: false });
    expect(to(failed, { kind: "command", command: "retry", fromKey: true }, half).effects).toEqual([
      { kind: "project", project: DOCS, replace: "s-docs" },
    ]);
    expect(to(failed, { kind: "command", command: "open_as_is", fromKey: true }, half).effects).toContainEqual({
      kind: "go",
      space: "s-docs",
      project: "Docs",
    });
  });

  test("going to a project's space that is gone shows the failure, and reads nothing", () => {
    const going = page(KNOWN_HERE, "project:Setup", IN_SETUP);
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = { kind: "command-refused", name: "space.select", args: {}, detail: "no such space" };
    const failed = to(going, { kind: "go-failed", failure, project: "Setup" }, IN_SETUP);
    expect(failed.effects).toEqual([]);
    expect(failed.state).toMatchObject({ page: null, sheet: { kind: "failure", step: "show", again: { kind: "project", name: "Setup" } } });
  });

  test("stopping a project's work reads nothing, before or after its last step ends", () => {
    const opening = to(page(OUTSIDE, "project:Docs"), { kind: "command", command: "confirm", fromKey: true }).state;
    const stopped = to(to(opening, { kind: "command", command: "back", fromKey: true }).state, {
      kind: "command",
      command: "confirm",
      fromKey: true,
    });
    expect(stopped.effects).toEqual([{ kind: "stop" }]);
    const settled = to(stopped.state, { kind: "settled", error: null });
    expect(settled.effects).toEqual([{ kind: "close" }]);
    expect(to(stopped.state, { kind: "settled", error: { ...missing, made: "s-docs" } }).effects).toEqual([]);
  });

  test("switching repo keeps the home folders and the projects saved last time", () => {
    const held = { ...page({ ...KNOWN_HERE, savedProjects: SAVED_PROJECTS }, null), homes: { "": "/home/me", far: "/home/far" } };
    const switched = to(held, { kind: "switched", folder: "/srv/api", machine: "far", saved: null }).state;
    expect(switched).toMatchObject({ homes: { "": "/home/me", far: "/home/far" }, savedProjects: SAVED_PROJECTS });
  });

  test("a project's row knows its spaces before its machine's home folder is known only when its folder is a full path and no space there gives none", () => {
    const known = page(KNOWN_HERE, null, IN_SETUP);
    expect(viewOf(known, IN_SETUP).sections[0]?.rows.map((row) => row.kind === "project" && row.spaces?.map((space) => space.id))).toEqual([
      ["s-setup"],
      [],
      [],
    ]);
    const unread = { ...known, homes: { "": "/home/me", far: null } };
    expect(viewOf(unread, IN_SETUP).sections[0]?.rows.at(-1)).toMatchObject({ kind: "project", spaces: [], reading: true });
    const homeless = { ...IN_SETUP, spaces: [...IN_SETUP.spaces, { ...plain("s-far", ""), machine: "far" }] };
    expect(viewOf(unread, homeless).sections[0]?.rows.at(-1)).toMatchObject({ kind: "project", spaces: null, reading: true });
  });
});

describe("folding", () => {
  test("the fold key folds the highlighted row's section and unfolds it again; Enter or a click on the folded row unfolds it", () => {
    const folded = after(HOME, "fold");
    expect(folded.state.folded).toEqual(["spaces"]);
    expect(folded.highlighted).toBe("3 spaces folded");
    expect(folded.effects).toEqual([{ kind: "reveal", child: 1 }]);
    expect(after(folded.state, "fold").state.folded).toEqual([]);
    expect(after(folded.state, "confirm").state.folded).toEqual([]);
    expect(send(folded.state, { kind: "row-clicked", key: "folded:spaces", clicks: 1 }).state.folded).toEqual([]);
  });

  test("a click on a section's header folds it; nothing folds under a sheet or while the filter holds text", () => {
    expect(send(HOME, { kind: "fold", section: "branches" }).state.folded).toEqual(["branches"]);
    const sheet = after(on(HOME, "new"), "confirm").state;
    expect(send(sheet, { kind: "fold", section: "branches" }).state.folded).toEqual([]);
    const typed = send(HOME, { kind: "filter", text: "fe" }).state;
    expect(send(typed, { kind: "fold", section: "branches" }).state).toMatchObject({
      folded: [],
      note: "Sections fold only while the filter is empty.",
    });
  });

  test("the pages move ten rows", () => {
    expect(after(HOME, "page_down").highlighted).toBe("New branch…");
    expect(after(HOME, "last", "page_up").highlighted).toBe("main");
  });
});

describe("the keys sheet", () => {
  test("F1 opens it with its own filter; F1, Escape or Enter closes it, and the list's keys do nothing under it", () => {
    const shown = after(HOME, "keys");
    expect(shown.state.sheet).toEqual({ kind: "keys", filter: "" });
    expect(shown.effects).toEqual([
      { kind: "fill", field: "keys", text: "" },
      { kind: "focus", field: "keys" },
    ]);
    expect(send(shown.state, { kind: "keys-filter", text: "repo" }).state.sheet).toEqual({ kind: "keys", filter: "repo" });
    expect(after(shown.state, "down", "remove", "repos", "fold")).toMatchObject({ effects: [], state: shown.state });
    for (const command of /** @type {const} */ (["keys", "back", "confirm"])) {
      expect(after(shown.state, command)).toMatchObject({
        state: { sheet: null },
        effects: [{ kind: "focus", field: "filter" }, { kind: "reveal" }],
      });
    }
  });

  test("over the repo page it gives the keyboard back to the page's filter", () => {
    const page = after(HOME, "repos").state;
    expect(after(page, "keys", "back").effects).toEqual([{ kind: "focus", field: "repos" }]);
  });

  test("a click on a row of the page behind it does nothing", () => {
    const keys = after(HOME, "repos", "keys").state;
    expect(send(keys, { kind: "row-clicked", key: 'repo:[null,"/code/app"]', clicks: 2 })).toEqual({ state: keys, effects: [] });
    expect(send(keys, { kind: "row-clicked", key: 'repo:[null,"/code/app"]', clicks: 1 }).state.page).toEqual(keys.page);
  });
});

describe("hover actions", () => {
  test("the row under the pointer is kept, and forgotten when the pointer leaves it", () => {
    const hovered = send(HOME, { kind: "hovered", key: "checkout:/w/app/old", inside: true }).state;
    expect(hovered.hovered).toBe("checkout:/w/app/old");
    expect(send(hovered, { kind: "hovered", key: "branch:fix/login", inside: false }).state.hovered).toBe("checkout:/w/app/old");
    expect(send(hovered, { kind: "hovered", key: "checkout:/w/app/old", inside: false }).state.hovered).toBeNull();
  });

  test("a row's icon highlights the row and does what its key does: Remove asks first, Layout… opens the chooser", () => {
    const removing = send(HOME, { kind: "row-action", key: "checkout:/w/app/old", command: "remove" });
    expect(removing.state).toMatchObject({ highlight: "checkout:/w/app/old", sheet: { kind: "remove", path: "/w/app/old" } });
    const layout = send(HOME, { kind: "row-action", key: "branch:fix/login", command: "options" });
    expect(layout.state.page).toMatchObject({ kind: "layouts" });
    expect(send(removing.state, { kind: "row-action", key: "branch:fix/login", command: "options" })).toEqual({
      state: removing.state,
      effects: [],
    });
  });
});

describe("worktrunk", () => {
  const { config: TRUNK } = parseConfig(JSON.stringify({ engine: "worktrunk" }));
  const ON_TRUNK = { ...HOME, source: { ...HOME.source, config: TRUNK } };

  test("the engine the config names goes with every create, remove and read of what it plans", () => {
    expect(after(on(ON_TRUNK, "branch:fix/login"), "confirm").effects).toMatchObject([{ kind: "create", engine: "worktrunk" }]);
    expect(after(on(ON_TRUNK, "checkout:/w/app/old"), "remove").effects).toMatchObject([{ kind: "checks", engine: "worktrunk" }]);
    const typed = send({ ...ON_TRUNK, preview: true }, { kind: "filter", text: "topic" });
    expect(typed.effects).toEqual([]);
    const settled = reduce(typed.state, { kind: "tick", visible: true }, LIVE, NOW + 1000);
    expect(settled.effects.filter((effect) => effect.kind === "details")).toMatchObject([
      { kind: "details", key: "new:topic", engine: "worktrunk" },
    ]);
    const hidden = reduce(typed.state, { kind: "tick", visible: false }, LIVE, NOW + 1000);
    expect(hidden.effects.filter((effect) => effect.kind === "details")).toEqual([]);
  });

  test("a new branch's checkout is worked out once its name stands still, not on every letter", () => {
    const sheet = after(on(ON_TRUNK, "new"), "confirm").state;
    const letters = ["t", "to", "top"].reduce(
      (state, text, index) => reduce(state, { kind: "name", text }, LIVE, NOW + index * 100).state,
      sheet,
    );
    expect(reduce(letters, { kind: "name", text: "topi" }, LIVE, NOW + 300).effects).toEqual([]);
    const typed = reduce(letters, { kind: "name", text: "topic" }, LIVE, NOW + 400).state;
    /** @param {number} at */
    const asked = (at) => reduce(typed, { kind: "tick", visible: true }, LIVE, at).effects.filter((effect) => effect.kind === "details");
    expect(asked(NOW + 600)).toEqual([]);
    expect(asked(NOW + 1000)).toMatchObject([{ key: "new:topic", of: { kind: "new", branch: "topic" } }]);
  });

  test("a checkout whose removal would run commands the person has not approved in worktrunk cannot be removed", () => {
    const asked = after(on(ON_TRUNK, "checkout:/w/app/old"), "remove").state;
    const hooks = [{ phase: "pre-remove", command: "rm -rf build" }];
    const checked = send(asked, { kind: "checks", path: "/w/app/old", checks: { ...CLEAN, unapproved: hooks } }).state;
    expect(after(checked, "confirm", "confirm_loss")).toMatchObject({ effects: [], state: checked });
    const dirty = send(asked, {
      kind: "checks",
      path: "/w/app/old",
      checks: { ...CLEAN, changes: { changed: 1, untracked: 0 }, unapproved: hooks },
    }).state;
    expect(after(dirty, "confirm")).toMatchObject({ effects: [], state: { sheet: { step: 1 } } });
  });
});
