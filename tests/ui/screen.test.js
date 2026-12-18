import { describe, expect, test } from "bun:test";
import { InputState, ScrollHandle } from "gpui-base";
import { parseConfig } from "../../mods/spacr/core/config.js";
import { planLayout, spaceValues } from "../../mods/spacr/core/layout-plan.js";
import { INITIAL_STATE, viewOf } from "../../mods/spacr/state/reducer.js";
import { screen } from "../../mods/spacr/ui/screen.js";
import { approvalSheet, keyLabel } from "../../mods/spacr/ui/sheets.js";
import { drawn } from "../support/kit.js";
import { CLEAN, GITHUB_REPO, LIVE, NOW, PALETTE, PULLS, READY, REPO, SAVED, WITH_PULLS, branch, pull } from "../support/samples.js";

/** @type {import("../../mods/spacr/core/git.js").Commit[]} */
const COMMITS = [
  { id: "a1b2c3d", committedAt: 1400, subject: "fix cursor off-by-one" },
  { id: "9f8e7d6", committedAt: 900, subject: "add paging test" },
];

/** @type {import("../../mods/spacr/state/reducer.js").RemoveSheet} */
const REMOVE = {
  kind: "remove",
  path: "/w/app/feat-export",
  branch: "feat/export",
  title: "feat/export",
  space: "s-export",
  spaces: ["s-export"],
  here: false,
  missing: false,
  locked: null,
  checks: CLEAN,
  deleteBranch: false,
  step: 1,
};

/** @type {import("../../mods/spacr/state/reducer.js").Wanted} */
const WANTED = {
  source: { kind: "branch", branch: "fix/login" },
  title: "fix/login",
  pull: null,
  layout: null,
  repoFile: true,
  basePicked: false,
};

/** @type {import("../../mods/spacr/state/reducer.js").Progress} */
const PROGRESS = {
  title: "Creating a space for origin/paging",
  steps: ["plan", "prepare", "checkout", "space", "layout", "show"],
  step: "checkout",
  done: ["plan", "prepare"],
  layout: "review",
  hooks: [],
  startedAt: NOW - 6000,
  machine: "nas",
  asking: false,
  again: {
    kind: "create",
    ...WANTED,
    source: { kind: "remote", remote: "origin", branch: "paging", account: null },
    title: "origin/paging",
  },
};

const REPO_TEXT = JSON.stringify(
  {
    layouts: {
      review: {
        description: "Code on the left, the agent reviewing on the right",
        tabs: [
          {
            name: "review",
            panes: [
              { name: "code", command: "nvim ." },
              { name: "agent", split: "right", agent: "claude", args: ["--model", "opus"] },
              { name: "tests", split: "down", of: "code", cwd: "web", command: "bun test --watch" },
            ],
          },
          { name: "logs", panes: [{ agent: "claude", prompt: "Watch the log of {{ branch }}" }] },
        ],
      },
    },
    rules: [{ layout: "review", source: "pr" }],
  },
  null,
  2,
);

const { config: LAID_OUT } = parseConfig(null, REPO_TEXT);
const REVIEW = LAID_OUT.layouts.find((layout) => layout.name === "review");
const PLANNED =
  REVIEW &&
  planLayout(
    REVIEW,
    spaceValues({
      repo: { name: "app", main: "/w/app", machine: null },
      source: "branch",
      branch: "fix/login",
      base: null,
      worktree: "/w/app/fix-login",
      pull: null,
    }),
    null,
    new Map([["claude", { run: ["claude", "--verbose"], installed: true }]]),
  );
if (!PLANNED?.ok) {
  throw new Error("the review layout does not plan");
}

/** @type {import("../../mods/spacr/flows/config.js").RepoFile} */
const REPO_FILE = { path: "/code/app/.spacr.json", machine: null, text: REPO_TEXT, sha256: "1".repeat(64), approval: null };

/** @type {import("../../mods/spacr/flows/create.js").CreatePlan} */
const PLAN = {
  request: { repo: REPO, source: { kind: "branch", branch: "fix/login" }, pull: null, layout: "review", repoFile: true, replace: null },
  pull: null,
  branch: "fix/login",
  checkout: "/w/app/fix-login",
  layout: PLANNED.value,
  repoFile: REPO_FILE,
  otherLayouts: [],
  hooks: [],
};

/** @type {import("../../mods/spacr/core/approval.js").Approval} */
const EARLIER = {
  machine: null,
  path: "/code/app/.spacr.json",
  sha256: "0".repeat(64),
  approvedAt: Date.UTC(2026, 10, 3, 12),
  text: REPO_TEXT.replace("bun test --watch", "bun test"),
};

/** @type {import("../../mods/spacr/flows/host.js").Failure} */
const GIT_FAILED = {
  kind: "program",
  invocation: { program: "git", args: ["worktree", "add", "/w/app/fix login", "fix/login"], machine: "nas" },
  outcome: { kind: "exited", code: 128, stdout: "", stderr: "fatal: 'fix/login' is already used by worktree at '/w/app/x'\n" },
};

/**
 * @param {import("../../mods/spacr/state/reducer.js").State} state
 * @param {import("../../mods/spacr/core/live.js").Live} [live]
 * @param {readonly import("../../mods/spacr/core/keys.js").Binding[]} [bindings]
 */
function draw(state, live = LIVE, bindings = []) {
  return drawn(
    screen({
      state,
      view: viewOf(state, live),
      live,
      palette: PALETTE,
      inputs: {
        filter: InputState.new({ placeholder: "filter" }),
        name: InputState.new({ placeholder: "name" }),
        base: InputState.new({ placeholder: "base" }),
        layout: InputState.new({ placeholder: "layout" }),
        repos: InputState.new({ placeholder: "repos" }),
        keys: InputState.new({ placeholder: "keys" }),
      },
      scroll: ScrollHandle.new(),
      bindings,
      configPath: "/home/app/spacr/config.json",
      mono: "JetBrains Mono",
      onKey: () => undefined,
      onCommand: () => undefined,
      onRow: () => undefined,
      onHover: () => undefined,
      onRowAction: () => undefined,
      onAsk: () => undefined,
      onScope: () => undefined,
      onFold: () => undefined,
      onRescan: () => undefined,
      onResize: () => undefined,
    }),
  );
}

/** @type {import("../../mods/spacr/core/repos.js").KnownRepo[]} */
const KNOWN = [
  {
    machine: null,
    main: "/code/app",
    name: "app",
    defaultBranch: "main",
    readAt: NOW - 3_600_000,
    folders: ["/code/app", "/w/app/feat-export"],
  },
  { machine: "far", main: "/srv/api", name: "api", defaultBranch: "trunk", readAt: NOW - 86_400_000, folders: ["/srv/api"] },
];

/** @type {import("../../mods/spacr/core/live.js").Live} */
const WITH_FAR = { ...LIVE, machines: [...LIVE.machines, { name: "far", away: false }, { name: "box", away: true }] };

/** @type {import("../../mods/spacr/flows/host.js").Failure} */
const FAR_AWAY = {
  kind: "program",
  invocation: { program: "sh", args: [], machine: "far" },
  outcome: { kind: "not-run", reason: "machine-unreachable", why: "no route to host" },
};

/**
 * The repo with names longer than a row has room for: the space the person is
 * in, a local branch and a remote-only one, each with a pull request outside
 * the scope, and the person's own pull requests.
 *
 * @type {import("../../mods/spacr/state/reducer.js").State & { source: { status: "ready" } }}
 */
const LONG_NAMES = {
  ...WITH_PULLS,
  source: {
    ...WITH_PULLS.source,
    repo: {
      ...GITHUB_REPO,
      checkouts: [
        { path: "/code/app", branch: "main", missing: false, locked: null },
        { path: "/w/app/test-real-pr-check", branch: "test/real-pr-check", missing: false, locked: null },
      ],
      branches: [
        branch("main", 500),
        { ...branch("test/real-pr-check", 450), ahead: 1 },
        branch("feature/very-long-branch-name-that-goes-on-and-on", 300),
        branch("test/a-remote-only-branch-with-a-long-name", 250, "origin"),
      ],
    },
  },
  pulls: {
    status: "on",
    via: null,
    account: null,
    lists: {
      mine: { numbers: [1, 7], full: false },
      review: { numbers: [], full: false },
      all: { numbers: [1, 7, 12, 13], full: false },
    },
    pulls: [
      pull(1, "Test: real pull request check (will be closed)", "test/real-pr-check", { author: "dana", checks: "failed" }),
      pull(7, "A pull request whose title is far longer than any row has room for", "elsewhere", { author: "dana" }),
      pull(12, "Long branch", "feature/very-long-branch-name-that-goes-on-and-on", { checks: "passed", review: "approved" }),
      pull(13, "Remote branch", "test/a-remote-only-branch-with-a-long-name", { checks: "failed" }),
    ],
    readAt: NOW,
  },
  scope: "mine",
  changes: { "/w/app/test-real-pr-check": { changed: 1, untracked: 0 } },
};

/** @type {import("../../mods/spacr/core/live.js").Live} */
const IN_LONG_SPACE = {
  ...LIVE,
  spaces: [
    {
      id: "s-main",
      name: "app",
      machine: null,
      folder: "/code/app",
      branch: "main",
      active: false,
      status: null,
      tabs: [{ id: "t-main" }],
    },
    {
      id: "s-pr",
      name: "test-real-pr-check",
      machine: null,
      folder: "/w/app/test-real-pr-check",
      branch: "test/real-pr-check",
      active: true,
      status: null,
      tabs: [{ id: "t-pr" }],
    },
  ],
  panes: [{ pane: "p-pr", tab: "t-pr", terminal: "t3", cwd: "/w/app/test-real-pr-check", name: null, focused: true }],
  agents: [],
  running: ["t3"],
  focused: { space: "s-pr" },
};

test("a narrow dialog too wide for the compact cells gives long names the room the full cells leave them", () => {
  expect(draw({ ...LONG_NAMES, width: 720, preview: false }, IN_LONG_SPACE)).toMatchSnapshot();
});

describe.each([
  ["wide with the preview closed", 960, false],
  ["compact beside the preview", 960, true],
  ["in the narrow dialog", 560, false],
])("%s", (_name, width, preview) => {
  test("each section's header names the lanes its rows line up in", () => {
    const drawn = draw({ ...WITH_PULLS, width, preview });
    expect(drawn).toContain('"Agent"');
    expect(drawn).toContain('"Last commit"');
    expect(drawn).toMatchSnapshot();
  });

  test("with pull requests off, the headers drop the titles of the pull request's lanes", () => {
    /** @type {import("../../mods/spacr/core/github.js").PullsOff} */
    const off = { reason: "signed-out", machine: "nas", code: 1 };
    const drawn = draw({ ...WITH_PULLS, width, preview, pulls: { status: "off", off, readAt: NOW } });
    expect(drawn).not.toContain('"Pull request"');
    expect(drawn).not.toContain('"Checks"');
    expect(drawn).toContain('"Changes"');
    expect(drawn).toMatchSnapshot();
  });
});

/**
 * @param {string} drawn  A screen as `draw` writes it.
 * @param {string} key  A row's key.
 * @returns {number[]}  The widths of the row's cells after its title, left to right.
 */
function lanesOf(drawn, key) {
  const lines = drawn.split("\n");
  const at = lines.findIndex((line) => line.includes(`id("spacr-row-${key}")`));
  const indent = (lines[at] ?? "").search(/\S/);
  const children = [];
  for (const line of lines.slice(at + 1)) {
    const depth = line.search(/\S/);
    if (depth <= indent) {
      break;
    }
    if (depth === indent + 2) {
      children.push(line);
    }
  }
  const title = children.findIndex((line) => line.includes("flex_1"));
  return children.slice(title + 1).map((line) => Number(/ w\((\d+)\)/.exec(line)?.[1]));
}

test("beside the preview, a pull request's row leaves out the PR lane it never fills, so its title gains the room and its other lanes stay in line", () => {
  const drawn = draw({ ...WITH_PULLS, width: 960, preview: true });
  const space = lanesOf(drawn, "checkout:/w/app/feat-export");
  expect(space).toEqual([40, 14, 14, 60, 12, 48]);
  expect(lanesOf(drawn, "branch:fix/login")).toEqual(space);
  expect(lanesOf(drawn, "pull:401")).toEqual(space.slice(1));
  expect(drawn).toMatchSnapshot();
});

test("with the preview closed, a space's row leaves out the Author lane it never fills, and its other lanes stay in line", () => {
  const drawn = draw({ ...WITH_PULLS, width: 960, preview: false });
  const branchRow = lanesOf(drawn, "branch:fix/login");
  expect(branchRow).toEqual([110, 40, 40, 60, 60, 12, 48]);
  expect(lanesOf(drawn, "pull:401")).toEqual(branchRow);
  expect(lanesOf(drawn, "checkout:/w/app/feat-export")).toEqual(branchRow.slice(1));
  expect(drawn).toMatchSnapshot();
});

test.each([
  ["beside the preview", true],
  ["with the preview closed", false],
])("%s, a space whose pull request is not known yet keeps its PR lane, so nothing moves when it arrives", (_where, preview) => {
  const before = lanesOf(draw({ ...READY, width: 960, preview }), "checkout:/w/app/feat-export");
  expect(before).toEqual(lanesOf(draw({ ...WITH_PULLS, width: 960, preview }), "checkout:/w/app/feat-export"));
});

test("beside the preview in a dialog too small for the pull requests' titles, their header keeps only the scope", () => {
  const drawn = draw({ ...WITH_PULLS, width: 800, preview: true });
  expect(drawn).not.toContain('"Status"');
  expect(drawn).toContain('"Last commit"');
  expect(drawn).toMatchSnapshot();
});

/**
 * Repos at home, under it, beside it in a folder whose name only starts like
 * it, outside it, and on another machine, whose home folder is not known.
 * @type {import("../../mods/spacr/core/repos.js").KnownRepo[]}
 */
const AROUND_HOME = /** @type {[string, string | null][]} */ ([
  ["/Users/ada/work/client/app", null],
  ["/Users/ada/oss/app", null],
  ["/Users/ada/notes", null],
  ["/Users/ada2/x/tools", null],
  ["/srv/web", null],
  ["/Users/ada/api", "far"],
]).map(([main, machine]) => ({
  machine,
  main,
  name: main.slice(main.lastIndexOf("/") + 1),
  defaultBranch: "main",
  readAt: NOW - 3_600_000,
  folders: [main],
}));

/**
 * @param {string} main
 * @param {string | null} machine
 */
const repoKey = (main, machine = null) => `repo:${JSON.stringify([machine, main])}`;

describe("the repo page writes the home folder as ~", () => {
  /** @param {Partial<import("../../mods/spacr/state/reducer.js").State>} changed */
  const page = (changed) => ({
    ...READY,
    width: 960,
    home: { machine: null, folder: "/Users/ada" },
    page: /** @type {const} */ ({ kind: "repos", filter: "", highlight: null }),
    known: AROUND_HOME,
    scans: {
      "": /** @type {const} */ ({ status: "read", folders: AROUND_HOME.filter((repo) => repo.machine === null).map((repo) => repo.main) }),
    },
    ...changed,
  });

  test.each([
    ["open", true],
    ["closed", false],
  ])("with the preview %s, each repo's folder is where it lives, so two of the same name are told apart", (_shown, preview) => {
    const drawn = draw(page({ preview }), WITH_FAR);
    for (const parent of ["~/work/client", "~/oss", "~", "/Users/ada2/x", "/srv", "/Users/ada"]) {
      expect(drawn).toContain(`"${parent}"`);
    }
    expect(drawn).not.toContain('"~2/x"');
    expect(drawn).toMatchSnapshot();
  });

  test("the preview shows the whole path, with ~ only on the machine whose home folder is known", () => {
    const previewing = (highlight = "") => draw(page({ preview: true, page: { kind: "repos", filter: "", highlight } }), WITH_FAR);
    expect(previewing(repoKey("/Users/ada/oss/app"))).toContain('"~/oss/app"');
    expect(previewing(repoKey("/Users/ada/api", "far"))).toContain('"/Users/ada/api"');
  });

  test("the narrow dialog writes the highlighted repo's path under it the same way", () => {
    const narrow = (highlight = "") => draw(page({ width: 560, preview: false, page: { kind: "repos", filter: "", highlight } }), WITH_FAR);
    const oss = narrow(repoKey("/Users/ada/oss/app"));
    expect(oss).toContain('"~/oss/app"');
    expect(oss).toMatchSnapshot();
    expect(narrow(repoKey("/Users/ada/api", "far"))).toContain('"/Users/ada/api"');
  });

  test("with no repo loaded, the home folder read on another machine shortens only that machine's repos", () => {
    const drawn = draw(
      page({
        source: { status: "none", notice: "far could not be read." },
        home: { machine: "far", folder: "/Users/ada" },
        preview: true,
        page: { kind: "repos", filter: "", highlight: repoKey("/Users/ada/api", "far") },
      }),
      WITH_FAR,
    );
    expect(drawn).toContain('"/Users/ada/oss"');
    expect(drawn).not.toContain('"~/oss"');
    expect(drawn).toContain('"~/api"');
    expect(drawn).toMatchSnapshot();
  });
});

describe("projects on the repo page", () => {
  const { config: WITH_PROJECTS } = parseConfig(
    JSON.stringify({
      projects: [
        { name: "Setup", folder: "~", description: "Dotfiles and machine setup" },
        { name: "Docs", folder: "~/docs", layout: "write" },
        { name: "Notes", folder: "/srv/notes", machine: "far" },
        { name: "Archive", folder: "~/archive", machine: "box" },
      ],
      layouts: {
        write: {
          description: "An editor beside a shell",
          tabs: [{ name: "write", panes: [{ name: "edit", command: "nvim ." }, { split: "right" }] }],
        },
      },
    }),
  );
  /** @type {import("../../mods/spacr/core/live.js").Live} */
  const IN_SETUP = {
    ...WITH_FAR,
    spaces: [
      ...LIVE.spaces,
      {
        id: "s-setup",
        name: "Setup",
        machine: null,
        folder: "/Users/ada",
        branch: null,
        active: true,
        status: null,
        tabs: [{ id: "t-setup" }],
      },
    ],
    agents: [...LIVE.agents, { space: "s-setup", name: "Claude Code", status: "idle" }],
    focused: { space: "s-setup" },
  };
  /**
   * The repo page opened in Setup's space, which is in no repo.
   *
   * @param {Partial<import("../../mods/spacr/state/reducer.js").State>} changed
   * @returns {import("../../mods/spacr/state/reducer.js").State}
   */
  const page = (changed) => ({
    ...READY,
    source: { status: "none", notice: null },
    width: 960,
    preview: true,
    settings: WITH_PROJECTS,
    homes: { "": "/Users/ada", far: "/home/ada" },
    known: KNOWN,
    page: { kind: "repos", filter: "", highlight: null },
    ...changed,
  });

  test("they come first, the one the person is in marked and highlighted, its preview naming its spaces and agents, and Enter goes to it", () => {
    const drawn = draw(page({}), IN_SETUP);
    expect(drawn).toContain('"PROJECTS"');
    expect(drawn).toContain('"Go to space ↵"');
    expect(drawn).toContain('"Dotfiles and machine setup"');
    expect(drawn).toMatchSnapshot();
  });

  test("a project with no space open previews the layout its space gets, and Enter opens one", () => {
    const drawn = draw(page({ page: { kind: "repos", filter: "", highlight: "project:Docs" } }), IN_SETUP);
    expect(drawn).toContain('"None open"');
    expect(drawn).toContain('"Open space ↵"');
    expect(drawn).toContain('"nvim ."');
    expect(drawn).toMatchSnapshot();
  });

  test("the narrow dialog writes the highlighted project's folder under it", () => {
    const drawn = draw(page({ width: 560, preview: false, page: { kind: "repos", filter: "", highlight: "project:Docs" } }), IN_SETUP);
    expect(drawn).toContain('"~/docs"');
    expect(drawn).toMatchSnapshot();
  });

  test("a project on a machine that is away is dim, says it can't be reached, and Enter waits", () => {
    const drawn = draw(page({ page: { kind: "repos", filter: "", highlight: "project:Archive" } }), IN_SETUP);
    expect(drawn).toContain('"On box · can\'t reach it now"');
    expect(drawn).toContain('"Unknown while box is away"');
    expect(drawn).toContain('"Machine away"');
    expect(drawn).toMatchSnapshot();
  });

  test("a project at a full path on a machine that is away, its home folder not known, goes to its open space, and else waits with its layout shown", () => {
    /** @type {import("../../mods/spacr/core/live.js").Live} */
    const away = { ...IN_SETUP, machines: [...LIVE.machines, { name: "far", away: true }] };
    const notes = page({ homes: { "": "/Users/ada" }, page: { kind: "repos", filter: "", highlight: "project:Notes" } });
    const closed = draw(notes, away);
    expect(closed).toContain('"None open"');
    expect(closed).not.toContain('"Reading…"');
    expect(closed).toContain('"Machine away"');
    const open = {
      ...away,
      spaces: [
        ...away.spaces,
        {
          id: "s-notes",
          name: "Notes",
          machine: "far",
          folder: "/srv/notes",
          branch: null,
          active: false,
          status: null,
          tabs: [{ id: "t-notes" }],
        },
      ],
    };
    expect(draw(notes, open)).toContain('"Go to space ↵"');
  });

  test("before the config is read, the saved projects are listed, and the layout and Enter wait for it", () => {
    const saved = WITH_PROJECTS.projects.map(({ name, folder, machine, description, layout }) => ({
      name,
      folder,
      machine,
      description,
      layout: layout.name,
    }));
    const drawn = draw(
      page({ settings: null, savedProjects: saved, page: { kind: "repos", filter: "", highlight: "project:Docs" } }),
      IN_SETUP,
    );
    expect(drawn).toContain('"Reading…"');
    expect(drawn).not.toContain('"Open space ↵"');
    expect(drawn).toMatchSnapshot();
  });

  test("the error sheet for a project's folder that is not there says how to fix it, and offers neither Undo nor Pick layout", () => {
    /** @type {import("../../mods/spacr/state/reducer.js").Sheet} */
    const sheet = {
      kind: "failure",
      step: "plan",
      done: [],
      failure: {
        kind: "setting",
        problem: "~/docs is not a folder on this computer",
        fix: "make the folder, or change projects[1].folder in config.json, then try again",
      },
      again: { kind: "project", name: "Docs" },
      made: null,
    };
    const drawn = draw(page({ page: null, sheet }), IN_SETUP);
    expect(drawn).toContain('"~/docs is not a folder on this computer"');
    expect(drawn).toContain("Try again");
    expect(drawn).not.toContain("Undo");
    expect(drawn).not.toContain("Pick layout");
    expect(drawn).toMatchSnapshot();
  });
});

describe.each([
  ["default", 960],
  ["narrow", 560],
])("at the %s width", (_name, width) => {
  /** @param {Partial<import("../../mods/spacr/state/reducer.js").State>} [changed] */
  const ready = (changed = {}) => ({ ...READY, width, ...changed });

  test("Home before git has answered shows the space the dialog was opened from", () => {
    expect(draw({ ...INITIAL_STATE, width, now: NOW, reading: NOW })).toMatchSnapshot();
  });

  test("Home from a saved list says how old it is and that it is being read", () => {
    expect(draw({ ...SAVED, width })).toMatchSnapshot();
  });

  test("Home lists checkouts with their cells, the other branches, and the new-branch row", () => {
    expect(draw(ready({ changes: { "/w/app/feat-export": { changed: 1, untracked: 0 } } }))).toMatchSnapshot();
  });

  test("Home with the branch rows capped offers the rest", () => {
    expect(draw(ready({ source: { ...READY.source, branchRows: 1 } }))).toMatchSnapshot();
  });

  test("Home on GitHub lists the pull requests of the scope under its control, with their checks and reviews", () => {
    expect(draw({ ...WITH_PULLS, width })).toMatchSnapshot();
  });

  test("Home with pull requests capped offers the rest, says how many newest are shown, and names the computer that read them", () => {
    const full = { ...PULLS, via: null, lists: { ...PULLS.lists, all: { numbers: PULLS.lists.all.numbers, full: true } } };
    const nas = { ...GITHUB_REPO, machine: "nas" };
    expect(
      draw({ ...WITH_PULLS, width, scope: "all", pulls: full, source: { ...WITH_PULLS.source, repo: nas, pullRows: 1 } }),
    ).toMatchSnapshot();
  });

  test("Home with no pull request in the scope says so and offers them all", () => {
    const none = { ...PULLS, lists: { ...PULLS.lists, review: { numbers: [], full: false } } };
    expect(draw({ ...WITH_PULLS, width, pulls: none })).toMatchSnapshot();
  });

  test("Home whose pull requests in the scope are all listed with their spaces says nothing else is in it", () => {
    const spaced = { ...PULLS, lists: { ...PULLS.lists, mine: { numbers: [412], full: false } } };
    expect(draw({ ...WITH_PULLS, width, pulls: spaced, scope: "mine" })).toMatchSnapshot();
  });

  test.each([
    ["open", true],
    ["closed", false],
  ])("long names with the preview %s keep the room the row's cells leave them, and end in …", (_shown, preview) => {
    expect(draw({ ...LONG_NAMES, width, preview }, IN_LONG_SPACE)).toMatchSnapshot();
  });

  test("a long name with letters the filter matched keeps their colour and is cut off without …", () => {
    expect(draw({ ...LONG_NAMES, width, filter: "longer" }, IN_LONG_SPACE)).toMatchSnapshot();
  });

  test("the preview of a pull request shows its branch, checks, review and description in Markdown", () => {
    expect(
      draw({
        ...WITH_PULLS,
        width,
        preview: true,
        highlight: "pull:401",
        details: {
          "pull:401": {
            kind: "pull",
            body: "Keeps the last **200** items.\n\n- works offline\n- [design](https://example.com/design)\n\n<b>raw</b>",
            checks: [
              { name: "build", state: "passed" },
              { name: "lint", state: "failed" },
              { name: "e2e", state: "running" },
            ],
          },
        },
      }),
    ).toMatchSnapshot();
  });

  test("the preview of a pull request before its description is read shows the summary of its checks", () => {
    expect(draw({ ...WITH_PULLS, width, preview: true, highlight: "branch:remote:origin/paging" })).toMatchSnapshot();
  });

  test("pull requests that are off are one row that says why; its preview says how to fix it", () => {
    /** @type {import("../../mods/spacr/core/github.js").PullsOff} */
    const off = { reason: "signed-out", machine: "nas", code: 1 };
    expect(draw({ ...WITH_PULLS, width, pulls: { status: "off", off, readAt: NOW } })).toMatchSnapshot();
    expect(
      draw({ ...WITH_PULLS, width, preview: true, highlight: "pulls-off", pulls: { status: "off", off, readAt: NOW } }),
    ).toMatchSnapshot();
  });

  test("the pull requests sheet says why they are off, what was checked, the fix with Copy, and Check again", () => {
    for (const off of /** @type {import("../../mods/spacr/core/github.js").PullsOff[]} */ ([
      { reason: "missing", machine: "nas" },
      { reason: "signed-out", machine: null, code: 1 },
      { reason: "not-github" },
    ])) {
      const pulls = { status: /** @type {const} */ ("off"), off, readAt: NOW };
      expect(draw({ ...WITH_PULLS, width, pulls, sheet: { kind: "pulls-off", off, machine: "nas" } })).toMatchSnapshot();
    }
  });

  test("Home while typing marks the matched letters, counts what is shown, and offers the name as a new branch", () => {
    expect(draw(ready({ filter: "fx" }))).toMatchSnapshot();
  });

  test("Home with a name that cannot be a branch says why", () => {
    expect(draw(ready({ filter: "a..b" }))).toMatchSnapshot();
  });

  test("Home outside a git repository says so", () => {
    expect(draw({ ...INITIAL_STATE, width, source: { status: "none", notice: "/tmp is not in a git repository." } })).toMatchSnapshot();
  });

  test("a checkout whose folder is gone is marked missing and only offers Remove", () => {
    const gone = { ...REPO, checkouts: [...REPO.checkouts, { path: "/w/app/gone", branch: "fix/login", missing: true, locked: null }] };
    expect(draw(ready({ source: { ...READY.source, repo: gone }, highlight: "checkout:/w/app/gone" }))).toMatchSnapshot();
  });

  test("the preview of a space shows its folder, changes, unpushed commits, agents and latest commits", () => {
    expect(
      draw(
        ready({
          preview: true,
          highlight: "checkout:/w/app/feat-export",
          changes: { "/w/app/feat-export": { changed: 3, untracked: 1 } },
          details: { "checkout:/w/app/feat-export": { kind: "history", commits: COMMITS, ahead: 2, behind: 0, unpushed: 2 } },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("the preview of a remote branch says where it is and shows its history", () => {
    expect(
      draw(
        ready({
          preview: true,
          highlight: "branch:remote:origin/paging",
          details: { "branch:remote:origin/paging": { kind: "history", commits: COMMITS, ahead: 1, behind: 4, unpushed: null } },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("the preview of a new branch shows its base and the folder that will be created", () => {
    expect(
      draw(ready({ preview: true, filter: "topic", details: { "new:topic": { kind: "planned", path: "/w/app/topic" } } })),
    ).toMatchSnapshot();
  });

  test("the new-branch sheet shows whether the name is free, the base and what will be created", () => {
    expect(
      draw(
        ready({
          sheet: { kind: "new-branch", name: "topic", base: "main", layout: null, basePicked: false },
          details: { "new:topic": { kind: "planned", path: "/w/app/topic" } },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("the new-branch sheet says what is wrong with a name, and leads to a branch that already has it", () => {
    for (const name of ["a b", "feat/export"]) {
      expect(draw(ready({ sheet: { kind: "new-branch", name, base: "main", layout: null, basePicked: false } }))).toMatchSnapshot();
    }
  });

  test("the base picker is a page with a back arrow and every branch", () => {
    expect(
      draw(
        ready({
          sheet: { kind: "new-branch", name: "topic", base: "feat/index", layout: null, basePicked: true },
          page: { kind: "base", filter: "", highlight: null },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("the new-branch sheet names the layout it will use, with Change", () => {
    const laid = { ...READY.source, config: LAID_OUT };
    const sheet = /** @type {const} */ ({ kind: "new-branch", name: "topic", base: "main", layout: "review", basePicked: false });
    expect(draw(ready({ source: laid, sheet }))).toMatchSnapshot();
  });

  test("the layout chooser lists each layout with where it is from, marks the default, and draws the highlighted one", () => {
    const laid = { ...READY.source, config: LAID_OUT };
    /** @type {import("../../mods/spacr/state/reducer.js").Page} */
    const page = { kind: "layouts", filter: "", highlight: "layout:review", target: { kind: "create", wanted: WANTED, replace: null } };
    expect(
      draw(ready({ source: laid, preview: true, page, repoFile: { path: "/code/app/.spacr.json", approved: false } })),
    ).toMatchSnapshot();
  });

  test("the preview of a branch and of a pull request names the layout its space gets, and draws it", () => {
    const laid = { ...WITH_PULLS.source, config: LAID_OUT };
    const approved = { path: "/code/app/.spacr.json", approved: true };
    expect(
      draw({ ...WITH_PULLS, width, source: laid, preview: true, highlight: "branch:fix/login", repoFile: approved }),
    ).toMatchSnapshot();
    expect(draw({ ...WITH_PULLS, width, source: laid, preview: true, highlight: "pull:401", repoFile: approved })).toMatchSnapshot();
  });

  test("the approval sheet shows the repo file, that it was never approved, and every command after filling in", () => {
    expect(draw(ready({ sheet: { kind: "approval", plan: PLAN, wanted: WANTED, whole: false, shownAt: NOW } }))).toMatchSnapshot();
  });

  test("the approval sheet says when the file changed since it was approved, and the whole file marks the changed lines", () => {
    const changed = { ...PLAN, repoFile: { ...REPO_FILE, approval: EARLIER } };
    expect(draw(ready({ sheet: { kind: "approval", plan: changed, wanted: WANTED, whole: false, shownAt: NOW } }))).toMatchSnapshot();
    expect(draw(ready({ sheet: { kind: "approval", plan: changed, wanted: WANTED, whole: true, shownAt: NOW } }))).toMatchSnapshot();
  });

  test("a broken config is a banner over the list that names the problem, with Details", () => {
    expect(
      draw(
        ready({
          problems: [
            { file: "user", place: "", problem: "is not valid JSON (line 3)", fix: "fix the syntax; until then spacr skips this file" },
          ],
        }),
      ),
    ).toMatchSnapshot();
  });

  test("a Herdr without an app command spacr needs says which, and to update Herdr", () => {
    expect(
      draw(
        ready({
          sheet: {
            kind: "failure",
            step: "plan",
            done: [],
            failure: { kind: "missing-command", name: "pane.rename", arg: null },
            again: { kind: "create", ...WANTED },
            made: null,
          },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("Remove, first step: while the checks run the button only says Checking", () => {
    expect(draw(ready({ sheet: { ...REMOVE, checks: null } }))).toMatchSnapshot();
  });

  test("Remove, first step: the question, the box for the branch, and a button Enter presses", () => {
    expect(draw(ready({ sheet: { ...REMOVE, here: true, deleteBranch: true } }))).toMatchSnapshot();
  });

  test("Remove, first step: a missing folder is cleaned up, and a locked checkout has no Remove button", () => {
    expect(draw(ready({ sheet: { ...REMOVE, space: null, spaces: [], missing: true } }))).toMatchSnapshot();
    expect(draw(ready({ sheet: { ...REMOVE, locked: "on a usb disk" } }))).toMatchSnapshot();
  });

  test("Remove, second step: lists what would be lost, says Enter does nothing, and the button is not the primary one", () => {
    expect(
      draw(
        ready({
          sheet: {
            ...REMOVE,
            step: 2,
            deleteBranch: true,
            checks: {
              changes: { changed: 3, untracked: 1 },
              unpushed: { total: 2, commits: COMMITS },
              unmerged: { total: 12, commits: COMMITS },
              submodules: ["lib"],
              unpushedSubmodules: ["lib"],
              unapproved: [],
              hooks: [],
            },
          },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("Remove, second step: commits that stay on a kept branch are not called a loss", () => {
    expect(
      draw(ready({ sheet: { ...REMOVE, step: 2, checks: { ...CLEAN, unpushed: { total: 1, commits: COMMITS.slice(0, 1) } } } })),
    ).toMatchSnapshot();
  });

  test("progress lists the steps, where it runs and for how long, with Stop", () => {
    expect(draw(ready({ progress: PROGRESS }))).toMatchSnapshot();
  });

  test("progress asks before stopping", () => {
    expect(draw(ready({ progress: { ...PROGRESS, asking: true } }))).toMatchSnapshot();
  });

  test("progress is not drawn for work that ends in a blink", () => {
    expect(draw(ready({ progress: { ...PROGRESS, startedAt: NOW - 100 } }))).toMatchSnapshot();
  });

  test("the error sheet shows the program, where it ran, its exit code, its output, what is next, and Try again", () => {
    expect(
      draw(
        ready({
          sheet: {
            kind: "failure",
            step: "checkout",
            done: ["plan"],
            failure: GIT_FAILED,
            again: { kind: "create", ...WANTED },
            made: null,
          },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("the error sheet offers to open the space as it is, to undo the checkout, and says trying again closes the space it half made", () => {
    const made = {
      ...REPO,
      checkouts: [...REPO.checkouts, { path: "/w/app/fix-login", branch: "fix/login", missing: false, locked: null }],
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
    expect(
      draw(
        ready({
          source: { ...READY.source, repo: made },
          sheet: {
            kind: "failure",
            step: "layout",
            done: ["plan", "checkout", "space"],
            failure: { kind: "command-unseen", name: "pane.split", args: { direction: "right", pane: "p1" }, seconds: 10 },
            again: { kind: "create", ...WANTED },
            made: "s-new",
          },
        }),
        live,
      ),
    ).toMatchSnapshot();
  });

  test("the error sheet after Stop, once the step has ended, says what was done and offers to try again", () => {
    expect(
      draw(
        ready({
          sheet: {
            kind: "failure",
            step: "remove",
            done: ["close"],
            failure: { kind: "stopped" },
            again: { kind: "remove", path: "/w/app/old", branch: null, gone: false },
            made: null,
          },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("a machine that cannot be reached is a banner, and the buttons that need it wait", () => {
    expect(
      draw(
        ready({
          highlight: "branch:fix/login",
          banner: { kind: "machine", machine: "nas", login: false, why: "cannot reach nas: connection refused" },
          source: { ...READY.source, readAt: NOW - 720_000 },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("a machine that needs a login shows the command with Copy", () => {
    expect(draw(ready({ banner: { kind: "machine", machine: "nas", login: true, why: null } }))).toMatchSnapshot();
  });

  test("a failed background fetch is a banner with Details", () => {
    expect(draw(ready({ banner: { kind: "background", step: "fetch", failure: GIT_FAILED } }))).toMatchSnapshot();
  });

  test("a key with nothing to act on is answered in the hint line", () => {
    expect(draw(ready({ note: "The main checkout can't be removed." }))).toMatchSnapshot();
  });

  test("the config sheet shows the file, each place and its fix", () => {
    expect(
      draw(
        ready({
          sheet: {
            kind: "config",
            problems: [
              {
                file: "user",
                place: "layouts.default.tabs[0].panes[1].split",
                problem: 'must be "right" or "down"',
                fix: 'write "split": "right"',
              },
              {
                file: "repo",
                place: "rules[0].layout",
                problem: 'no layout named "revue" — did you mean "review"?',
                fix: "write one of: default, review",
              },
            ],
          },
        }),
      ),
    ).toMatchSnapshot();
  });

  test("the repo page lists each machine's repos, marks the one shown, and says which machine is away or still searched", () => {
    const page = ready({
      page: { kind: "repos", filter: "", highlight: null },
      known: KNOWN,
      scans: { "": { status: "reading" }, far: { status: "read", folders: ["/srv/api", "/srv/web"] } },
    });
    expect(draw(page, WITH_FAR)).toMatchSnapshot();
    expect(draw({ ...page, page: { kind: "repos", filter: "", highlight: 'repo:["far","/srv/api"]' } }, WITH_FAR)).toMatchSnapshot();
  });

  test("the repo page for a machine that could not be reached says why and offers Try again", () => {
    const page = ready({
      page: { kind: "repos", filter: "", highlight: null },
      known: KNOWN,
      scans: { far: { status: "failed", failure: FAR_AWAY } },
    });
    expect(draw(page, WITH_FAR)).toMatchSnapshot();
  });

  test("the repo page with no space open and no roots says how to add them", () => {
    const none = {
      ...INITIAL_STATE,
      width,
      now: NOW,
      source: /** @type {const} */ ({ status: "none", notice: "No space is open. Pick a repo, or open a space in one." }),
      page: /** @type {const} */ ({ kind: "repos", filter: "", highlight: null }),
    };
    expect(draw(none, { ...LIVE, spaces: [], panes: [], focused: null })).toMatchSnapshot();
  });

  test("the keys sheet lists every key by what it is for, marks the person's own, and how to open spacr from anywhere", () => {
    /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
    const bindings = [
      { section: "mod:spacr", keys: "cmd-k", action: "spacr.remove" },
      { section: "mod:spacr", keys: "cmd-j", action: "spacr.repos" },
    ];
    expect(draw(ready({ sheet: { kind: "keys", filter: "" } }), LIVE, bindings)).toMatchSnapshot();
    expect(draw(ready({ sheet: { kind: "keys", filter: "repo" } }), LIVE, bindings)).toMatchSnapshot();
  });

  test("folded sections keep their header with a closed chevron and one row that counts what they hide", () => {
    expect(draw(ready({ folded: ["spaces", "branches"] }))).toMatchSnapshot();
  });

  test("the hovered row and the highlighted one show their icons for Remove and Layout", () => {
    expect(draw(ready({ highlight: "checkout:/w/app/old", hovered: "branch:fix/login" }))).toMatchSnapshot();
  });

  test("Remove of a checkout whose removal would run commands not approved in worktrunk names them and offers no Remove", () => {
    const hooks = [{ phase: "pre-remove", command: "rm -rf build" }];
    expect(draw(ready({ sheet: { ...REMOVE, checks: { ...CLEAN, unapproved: hooks } } }))).toMatchSnapshot();
  });

  test("Remove names the repo's own commands worktrunk runs while removing, which the person approved", () => {
    const checks = { ...CLEAN, hooks: [{ phase: "post-remove", command: "echo gone" }] };
    expect(draw(ready({ sheet: { ...REMOVE, deleteBranch: true, checks } }))).toMatchSnapshot();
  });

  test("the progress card names the repo's own commands worktrunk runs, which the person approved, at once and before they run", () => {
    const progress = { ...PROGRESS, startedAt: NOW, hooks: [{ phase: "pre-start", command: "npm ci" }] };
    expect(draw(ready({ progress }))).toMatchSnapshot();
  });

  test("the error sheet for worktrunk names the commands not approved, and how to approve them in a terminal", () => {
    /** @type {import("../../mods/spacr/flows/host.js").Failure} */
    const failure = {
      kind: "unapproved-hooks",
      machine: "far",
      folder: "/srv/api",
      hooks: [
        { phase: "pre-switch", command: "make check" },
        { phase: "post-start", command: "npm install" },
      ],
    };
    /** @type {import("../../mods/spacr/state/reducer.js").Sheet} */
    const hooks = { kind: "failure", step: "plan", done: [], failure, again: { kind: "create", ...WANTED }, made: null };
    expect(draw(ready({ sheet: hooks }))).toMatchSnapshot();
    /** @type {import("../../mods/spacr/state/reducer.js").Sheet} */
    const elsewhere = {
      ...hooks,
      step: "checkout",
      done: ["plan"],
      failure: { kind: "checkout-elsewhere", planned: "/w/app/fix-login", path: "/w/app.fix-login" },
    };
    expect(draw(ready({ sheet: elsewhere }))).toMatchSnapshot();
  });
});

describe("what the texts say", () => {
  /** @param {string} path */
  const previewOf = (path) => ({ ...READY, preview: true, highlight: `checkout:${path}` });

  test("the preview shows the person's home folder as ~, and only a folder that is inside it", () => {
    expect(draw({ ...previewOf("/w/app/feat-export"), home: { machine: null, folder: "/w" } })).toContain('"~/app/feat-export"');
    expect(draw({ ...previewOf("/w/app/feat-export"), home: { machine: null, folder: "/w/app/feat" } })).toContain('"/w/app/feat-export"');
    expect(
      draw({
        ...READY,
        preview: true,
        home: { machine: null, folder: "/w" },
        filter: "topic",
        details: { "new:topic": { kind: "planned", path: "/w/app/topic" } },
      }),
    ).toContain('"~/app/topic"');
  });

  test("what is not committed names only the kinds of file there are", () => {
    const preview = draw({ ...previewOf("/w/app/old"), changes: { "/w/app/old": { changed: 0, untracked: 1 } } });
    expect(preview).toContain('"1 new file not committed"');
    const sheet = draw({ ...READY, sheet: { ...REMOVE, step: 2, checks: { ...CLEAN, changes: { changed: 2, untracked: 0 } } } });
    expect(sheet).toContain('"2 changed files not committed"');
  });

  test("Remove, second step: a branch that is deleted too is named, also when none of its commits would be lost", () => {
    const checks = { ...CLEAN, changes: { changed: 1, untracked: 0 } };
    expect(draw({ ...READY, sheet: { ...REMOVE, step: 2, deleteBranch: true, checks } })).toContain(
      '"The branch feat/export is deleted too."',
    );
    expect(draw({ ...READY, sheet: { ...REMOVE, step: 2, checks } })).not.toContain("is deleted too");
  });

  test("Remove, first step: says so when more than one space is closed", () => {
    expect(draw({ ...READY, sheet: { ...REMOVE, spaces: ["s-export", "s-second"] } })).toContain(
      '"Closes the 2 spaces on it and deletes the checkout /w/app/feat-export."',
    );
  });

  test("the error sheet after Stop, while the step still runs, says so and offers neither Try again nor Undo", () => {
    /** @type {import("../../mods/spacr/state/reducer.js").State} */
    const stopped = {
      ...READY,
      sheet: {
        kind: "failure",
        step: "remove",
        done: ["close"],
        failure: { kind: "stopped" },
        again: { kind: "remove", path: "/w/app/old", branch: null, gone: false },
        made: null,
      },
    };
    expect(draw(stopped)).toContain("Try again  R");
    const running = draw({ ...stopped, abandoned: true });
    expect(running).toContain("the step that was under way is still finishing");
    expect(running).not.toContain("Try again  R");
  });

  test("while stopped work still runs, the footer offers no Remove or Options and its button waits", () => {
    const branch = draw({ ...READY, abandoned: true, highlight: "branch:fix/login" });
    expect(branch).toContain('"Finishing…"');
    expect(branch).not.toContain("Create space");
    const checkout = draw({ ...READY, abandoned: true, highlight: "checkout:/w/app/old" });
    expect(checkout).toContain('"Finishing…"');
    expect(checkout).not.toContain("Remove…");
    expect(checkout).not.toContain("Open space");
    expect(draw({ ...READY, abandoned: true, filter: "topic" })).not.toContain("Options…");
    expect(draw({ ...READY, highlight: "checkout:/w/app/old" })).toContain("Remove…");
  });

  test("the header names the account gh read the pull requests as, only when spacr chose one", () => {
    const nas = { ...WITH_PULLS.source, repo: { ...WITH_PULLS.source.repo, machine: "nas" } };
    const asKim = WITH_PULLS.pulls?.status === "on" ? { ...WITH_PULLS.pulls, account: "kim" } : null;
    expect(draw({ ...WITH_PULLS, pulls: asKim })).toContain('"pull requests as kim"');
    expect(draw({ ...WITH_PULLS, source: nas, pulls: asKim })).toContain('"pull requests via this computer as kim"');
    expect(draw({ ...WITH_PULLS, source: nas })).toContain('"pull requests via this computer"');
    expect(draw(WITH_PULLS)).not.toContain("pull requests as");
  });

  test("the pull requests sheet for a gh with no account it can use names the command it checked, with no exit code", () => {
    /** @type {import("../../mods/spacr/core/github.js").PullsOff} */
    const off = { reason: "signed-out", machine: null, code: null };
    const drawn = draw({ ...WITH_PULLS, pulls: { status: "off", off, readAt: NOW }, sheet: { kind: "pulls-off", off, machine: null } });
    expect(drawn).toContain("gh auth status --hostname github.com --json hosts (no account of github.com it can use, on this computer)");
    expect(drawn).not.toContain("exit");
  });

  test("the error sheet of a program run as an account names the account and shows how it signed in, without a token", () => {
    const asKim = { ...GIT_FAILED.invocation, args: ["fetch", "origin", "paging"], account: "kim" };
    /** @param {import("../../mods/spacr/flows/host.js").Invocation} invocation */
    const failedAs = (invocation) =>
      draw({
        ...READY,
        sheet: {
          kind: "failure",
          step: "prepare",
          done: ["plan"],
          failure: { ...GIT_FAILED, invocation },
          again: { kind: "create", ...WANTED },
          made: null,
        },
      });
    const git = failedAs(asKim);
    expect(git).toContain("on nas as kim, exit 128");
    expect(git).toContain(
      "$ GH_TOKEN=$(gh auth token --hostname github.com --user kim) git -c credential.https://github.com.helper= -c 'credential.https://github.com.helper=!gh auth git-credential' fetch origin paging",
    );
    const gh = failedAs({ program: "gh", args: ["pr", "view", "7"], machine: null, account: "kim" });
    expect(gh).toContain("$ GH_TOKEN=$(gh auth token --hostname github.com --user kim) gh pr view 7");
    expect(gh).toContain("on this computer as kim");
    expect(failedAs(GIT_FAILED.invocation)).not.toContain("GH_TOKEN");
  });

  test("progress ticks the steps that finished, not the ones the work skipped", () => {
    /** @type {import("../../mods/spacr/state/reducer.js").Progress} */
    const skipped = { ...PROGRESS, step: "show", done: ["plan", "checkout"] };
    expect(draw({ ...READY, progress: skipped }).split('"✓"')).toHaveLength(3);
  });

  test("the config sheet names the repo file's machine, and the file's path when it was not read", () => {
    /** @type {import("../../mods/spacr/state/reducer.js").Sheet} */
    const sheet = {
      kind: "config",
      problems: [{ file: "repo", place: "", problem: "could not be read on nas", fix: "make it a plain JSON text file, or remove it" }],
    };
    const away = { ...READY.source, repo: { ...REPO, machine: "nas" } };
    expect(draw({ ...READY, source: away, sheet })).toContain('"/code/app/.spacr.json on nas"');
    expect(draw({ ...READY, sheet })).toContain('"/code/app/.spacr.json"');
  });

  test("the config sheet draws a hidden character in a problem's place as its code", () => {
    /** @type {import("../../mods/spacr/state/reducer.js").Sheet} */
    const sheet = {
      kind: "config",
      problems: [{ file: "user", place: "list.rows\u{202E}", problem: "is not a key spacr knows", fix: "remove it" }],
    };
    expect(draw({ ...READY, sheet })).toContain('"list.rows⟨U+202E⟩: is not a key spacr knows"');
  });

  test("the approval sheet wraps a long line, names a pane's folder, draws a hidden character as its code, and names the file's other layouts", () => {
    const panes = [
      { cwd: "web", command: "0123456789".repeat(30) },
      { split: "right", command: "echo {{ pr.title }}" },
    ];
    const text = JSON.stringify({ layouts: { serve: { tabs: [{ panes }] } } });
    const [, serve] = parseConfig(null, text).config.layouts;
    const values = {
      ...spaceValues({
        repo: { name: "app", main: "/w/app", machine: null },
        source: "pr",
        branch: "fix/login",
        base: "main",
        worktree: "/w/app/fix-login",
        pull: null,
      }),
      "pr.title": "Fix \u{202E}gnp.exe",
    };
    const planned = serve && planLayout(serve, values, null, new Map());
    if (!planned?.ok) {
      throw new Error("the serve layout does not plan");
    }
    const plan = { ...PLAN, layout: planned.value, otherLayouts: ["docs", "logs"] };
    expect(
      drawn(
        approvalSheet({
          sheet: { kind: "approval", plan, wanted: WANTED, whole: false, shownAt: NOW },
          mono: null,
          palette: PALETTE,
          keyOf: (command) => keyLabel(command, []),
          onCommand: () => undefined,
          onWhole: () => undefined,
        }),
      ),
    ).toMatchSnapshot();
  });

  test("a branch named like an option is refused with how to rename it, not with a pull request's advice", () => {
    const sheet = draw({
      ...READY,
      sheet: {
        kind: "failure",
        step: "plan",
        done: [],
        failure: { kind: "option-like-branch", name: "-y", remote: null },
        again: { kind: "create", ...WANTED },
        made: null,
      },
    });
    expect(sheet).toContain("starts with");
    expect(sheet).toContain("which git and worktrunk read as an option");
    expect(sheet).toContain("rename it with git branch -m -- '-y' <new name>, then try again.");
    expect(sheet).not.toContain("gh pr checkout");
  });

  test("a branch named like an option that is only on a remote is refused with how to make a local branch of it", () => {
    const sheet = draw({
      ...READY,
      sheet: {
        kind: "failure",
        step: "plan",
        done: [],
        failure: { kind: "option-like-branch", name: "-y", remote: "origin" },
        again: { kind: "create", ...WANTED },
        made: null,
      },
    });
    expect(sheet).toContain("make a local branch of another name from it with git branch <new name> 'origin/-y', then open that one.");
    expect(sheet).not.toContain("git branch -m");
  });

  test("the new-branch sheet offers nothing for a name whose checkout's folder is gone", () => {
    const gone = { ...REPO, checkouts: [...REPO.checkouts, { path: "/w/app/gone", branch: "fix/login", missing: true, locked: null }] };
    const sheet = draw({
      ...READY,
      source: { ...READY.source, repo: gone },
      sheet: { kind: "new-branch", name: "fix/login", base: "main", layout: null, basePicked: false },
    });
    expect(sheet).toContain("is checked out in a folder that is gone. Remove that checkout from the list first.");
    expect(sheet).not.toContain("Open space");
  });
});
