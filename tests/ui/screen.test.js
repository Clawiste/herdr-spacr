import { describe, expect, test } from "bun:test";
import { InputState, ScrollHandle } from "gpui-base";
import { parseConfig } from "../../mods/spacr/core/config.js";
import { planLayout, spaceValues } from "../../mods/spacr/core/layout-plan.js";
import { INITIAL_STATE, viewOf } from "../../mods/spacr/state/reducer.js";
import { screen } from "../../mods/spacr/ui/screen.js";
import { approvalSheet, keyLabel } from "../../mods/spacr/ui/sheets.js";
import { drawn } from "../support/kit.js";
import { CLEAN, GITHUB_REPO, LIVE, NOW, PALETTE, PULLS, READY, REPO, SAVED, WITH_PULLS } from "../support/samples.js";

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
  again: { kind: "create", ...WANTED, source: { kind: "remote", remote: "origin", branch: "paging" }, title: "origin/paging" },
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
    expect(draw({ ...previewOf("/w/app/feat-export"), home: "/w" })).toContain('"~/app/feat-export"');
    expect(draw({ ...previewOf("/w/app/feat-export"), home: "/w/app/feat" })).toContain('"/w/app/feat-export"');
    expect(
      draw({ ...READY, preview: true, home: "/w", filter: "topic", details: { "new:topic": { kind: "planned", path: "/w/app/topic" } } }),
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
