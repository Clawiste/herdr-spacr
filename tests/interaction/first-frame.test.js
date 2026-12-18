import { expect, mock, test } from "bun:test";
import { PROJECTS_KEY, storedProjects, storedSnapshot } from "../../mods/spacr/core/snapshot.js";
import { viewOf } from "../../mods/spacr/state/reducer.js";
import { GITHUB_REPO, LIVE, PULLS, REPO } from "../support/samples.js";

/** @type {string[]}  Every program, `hc` call and file read the mod starts, in order. */
const started = [];
/** @type {Map<string, string>} */
const stored = new Map();
/** @type {{ space: string } | null}  The space the app has focused. */
let focus = LIVE.focused;
/** @type {import("../../mods/spacr/core/live.js").LiveSpace[]} */
let spaces = LIVE.spaces;
/** @type {string | null}  The person's config.json. */
let config = null;
/** @type {Promise<void> | null}  While set, no program answers before it settles. */
let gate = null;

/**
 * @param {string} what
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
async function ran(what) {
  started.push(what);
  await gate;
  return { code: 0, stdout: "", stderr: "" };
}

await mock.module("herdr", () => ({
  agents: () => [],
  appHome: () => "/home/app",
  checking: () => false,
  closeOverlay: () => undefined,
  commands: () => [],
  /** @param {string} program @param {string[]} args */
  exec: (program, args) => ran([program, ...args].join(" ")),
  focused: () => focus,
  /** @param {string[]} args */
  hc: (args) => ran(["hc", ...args].join(" ")),
  home: () => "/home/me",
  keys: () => [],
  knownAgents: () => Promise.resolve([]),
  machines: () => [{ name: null, layout: "ready" }],
  nextCommand: () => new Promise(() => undefined),
  panes: () => LIVE.panes,
  props: () => ({}),
  /** @param {string} path */
  readTextFile: (path) => {
    started.push(`read ${path}`);
    return Promise.resolve(path.endsWith("/spacr/config.json") ? config : null);
  },
  run: () => undefined,
  settings: () => ({}),
  spaces: () => spaces,
  terminals: () => [],
  theme: () => new Proxy({}, { get: (_target, name) => `#${String(name)}` }),
  window: () => ({ visible: true }),
  writeTextFile: () => Promise.resolve(null),
}));

Object.assign(globalThis, {
  localStorage: {
    /** @param {string} key */
    getItem: (key) => stored.get(key) ?? null,
    /** @param {string} key @param {string} value */
    setItem: (key, value) => stored.set(key, value),
    /** @param {string} key */
    removeItem: (key) => stored.delete(key),
  },
});

const { default: Spacr } = await import("../../mods/spacr/main.js");

/**
 * Runs what the mod spawns at once, as the app does, and lets its timers be.
 * Only what `main.js` uses of the app's context is here.
 */
const cx = /** @type {import("gpui-kit").AsyncContext} */ (
  /** @type {unknown} */ ({
    /** @param {(cx: unknown) => Promise<void>} work */
    spawn: (work) => {
      void work(cx);
    },
    timer: { every: () => ({ cancel: () => undefined }), after: () => ({ cancel: () => undefined }) },
    notify: () => undefined,
  })
);

/** Lets every promise that can settle without the outside world settle. */
async function settled() {
  for (let turn = 0; turn < 50; turn += 1) {
    await Promise.resolve();
  }
}

/**
 * Opens the dialog as the app does: `init`, then the first `render`.
 *
 * @returns {Promise<{ before: string[], first: import("../../mods/spacr/state/reducer.js").State, after: string[] }>}  What was started before the first frame, the state that frame drew, and what was started in the end.
 */
async function open() {
  started.length = 0;
  const view = new Spacr();
  view.init({}, cx);
  await settled();
  const before = [...started];
  const first = view.state;
  view.render();
  await settled();
  return { before, first, after: [...started] };
}

test("no program runs, and no file is read, before the first frame is built", async () => {
  const { before, first, after } = await open();
  expect(before).toEqual([]);
  expect(first.source.status).toBe("reading");
  expect(after).toContain("git worktree list --porcelain");
  expect(after).toContain("read /home/app/spacr/config.json");
});

test("with a saved list the first frame already has the repo's rows, still without running anything", async () => {
  const { key, text, indexText } = storedSnapshot(
    { repo: REPO, readAt: 1000, fetchedAt: null, branchRows: 5, pullRows: 5, pullScope: "auto", pulls: null },
    null,
  );
  stored.set(key, text).set("repos", indexText);
  const { before, first, after } = await open();
  expect(before).toEqual([]);
  expect(first).toMatchObject({ source: { status: "ready", repo: { name: "app" }, config: null } });
  expect(after).toContain("git worktree list --porcelain");
});

test("with saved pull requests the first frame already lists them in the saved scope, without running gh", async () => {
  const { key, text, indexText } = storedSnapshot(
    { repo: GITHUB_REPO, readAt: 1000, fetchedAt: null, branchRows: 5, pullRows: 3, pullScope: "review", pulls: PULLS },
    null,
  );
  stored.set(key, text).set("repos", indexText);
  const { before, first } = await open();
  expect(before).toEqual([]);
  expect(first).toMatchObject({ source: { status: "ready", pullRows: 3 }, pulls: PULLS, scope: "review" });
});

test("with no space open, the first frame is the repo page with the saved repos, and the roots are searched only after it", async () => {
  const { key, text, indexText } = storedSnapshot(
    { repo: REPO, readAt: 1000, fetchedAt: null, branchRows: 5, pullRows: 5, pullScope: "auto", pulls: null },
    null,
  );
  stored.set(key, text).set("repos", indexText);
  focus = null;
  config = JSON.stringify({ roots: ["/code"] });
  try {
    const { before, first, after } = await open();
    expect(before).toEqual([]);
    expect(first).toMatchObject({ source: { status: "none" }, page: { kind: "repos" }, known: [{ name: "app", main: "/code/app" }] });
    expect(after.slice(0, 2)).toEqual(["read /home/app/spacr/config.json", "read /home/app/spacr/approvals.json"]);
    expect(after.slice(2)).toHaveLength(1);
    expect(after[2]).toMatch(/^sh -c .* sh 3 \/code$/);
  } finally {
    focus = LIVE.focused;
    config = null;
  }
});

test("in a project's space outside git the first frame is the repo page with the project highlighted, and nothing runs before it", async () => {
  stored.set(PROJECTS_KEY, storedProjects([{ name: "Setup", folder: "~", machine: null, description: null, layout: "default" }]) ?? "");
  spaces = [
    ...LIVE.spaces,
    {
      id: "s-setup",
      name: "Setup",
      machine: null,
      folder: "/home/me",
      branch: null,
      active: false,
      status: null,
      tabs: [{ id: "t-setup" }],
    },
  ];
  focus = { space: "s-setup" };
  try {
    const { before, first, after } = await open();
    expect(before).toEqual([]);
    expect(first).toMatchObject({
      source: { status: "none", notice: null },
      page: { kind: "repos" },
      home: { machine: null, folder: "/home/me" },
    });
    expect(viewOf(first, { ...LIVE, spaces, focused: focus }).highlighted).toMatchObject({
      kind: "project",
      title: "Setup",
      current: true,
    });
    expect(after).not.toContain("git worktree list --porcelain");
    expect(after).toContain("read /home/app/spacr/config.json");
  } finally {
    stored.delete(PROJECTS_KEY);
    spaces = LIVE.spaces;
    focus = LIVE.focused;
  }
});

test("what is read for a repo goes back with the generation that asked for it, so the reducer can drop it after a switch", async () => {
  const app = storedSnapshot(
    { repo: REPO, readAt: 1000, fetchedAt: null, branchRows: 5, pullRows: 5, pullScope: "auto", pulls: null },
    null,
  );
  const api = { ...REPO, main: "/srv/api", name: "api", checkouts: [{ path: "/srv/api", branch: "main", missing: false, locked: null }] };
  const other = storedSnapshot(
    { repo: api, readAt: 900, fetchedAt: null, branchRows: 5, pullRows: 5, pullScope: "auto", pulls: null },
    app.indexText,
  );
  stored.set(app.key, app.text).set(other.key, other.text).set("repos", other.indexText);
  /** @type {() => void} */
  let open = () => undefined;
  gate = new Promise((resolve) => {
    open = resolve;
  });
  try {
    const view = new Spacr();
    /** @type {{ folder: string, generation: number }[]} */
    const reads = [];
    const dispatch = view.dispatch.bind(view);
    view.dispatch = (message, context) => {
      if (message.kind === "answer" && (message.answer.kind === "read" || message.answer.kind === "read-failed")) {
        reads.push({ folder: message.answer.folder, generation: message.generation });
      }
      dispatch(message, context);
    };
    view.init({}, cx);
    view.render();
    await settled();
    const context = /** @type {import("gpui-kit").Context} */ (/** @type {unknown} */ (cx));
    view.dispatch({ kind: "command", command: "repos" }, context);
    view.dispatch({ kind: "row-clicked", key: 'repo:[null,"/srv/api"]', clicks: 2 }, context);
    expect(view.state).toMatchObject({ page: null, target: { folder: "/srv/api", machine: null }, generation: 1 });
    open();
    await settled();
    expect([...reads].sort((a, b) => a.generation - b.generation)).toEqual([
      { folder: "/code/app/web", generation: 0 },
      { folder: "/srv/api", generation: 1 },
    ]);
    expect(view.state.source).not.toMatchObject({ repo: { main: "/code/app" } });
  } finally {
    gate = null;
  }
});
