import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { cpus, homedir, loadavg } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { approvalsText, fingerprint, parseApprovals } from "../../mods/spacr/core/approval.js";
import { typedWord } from "../../mods/spacr/core/template.js";
import { STAND_IN_GH, checkRun, writeGhAnswers } from "../support/gh.js";

/*
 * The real mod in a real, hidden Herdr window that is entirely this script's
 * own: its own app home, its own core session, and a second core session that
 * plays another machine. A second window of its own, with a home and a core
 * session of its own too, makes spaces from pull requests through a stand-in
 * for the GitHub CLI. Nothing here may reach the window a person has open, or
 * GitHub.
 *
 * The windows must be drawn: spacr runs nothing before its first frame, and
 * Herdr draws no window on a desktop that is not on screen. While another app
 * is full screen on the active desktop, or the display sleeps, the test stops
 * at the first dialog and says so.
 */

const REPO = resolve(import.meta.dir, "../..");
const INSTALL_ONLY = Bun.argv.includes("--install");
const ROOT = resolve(Bun.env["SPACR_E2E_ROOT"] ?? join(REPO, ".tmp/e2e"));
const APP_BUNDLE = Bun.env["SPACR_E2E_APP"] ?? join(homedir(), "Applications/Herdr.app");
const HOME = join(ROOT, "home");
const SHOTS = join(ROOT, "shots");
const KEPT_SHOTS = join(REPO, ".tmp/e2e-shots");
const OUT = join(REPO, ".tmp/out");
// The app is pointed at a symlink, as a person's worktrees folder may be one; git lists checkouts by the real path.
const TREES_LINK = join(ROOT, "trees");
const TREES = join(ROOT, "real-trees");
const SOCKET = join(HOME, "herdr-app.sock");
// Written into the test folder so a later run knows the folder is its own to delete.
const OWNED = join(ROOT, ".spacr-e2e");
const MACHINE = "far";
const DEADLINE_MS = 30_000;
const POLL_MS = 100;
// After a key that took effect, spacr asks git for the checkout well within this.
const PRESSED_MS = 2_000;
// Twice PRESSED_MS: an Approve or a Delete anyway sent through the app still undone by then was refused.
const REFUSED_MS = 4_000;
// macOS refuses a Unix socket path of 104 bytes or more.
const SOCKET_PATH_LIMIT = 103;
// Git's own record of each run the window and the cores start (https://git-scm.com/docs/api-trace2). The dialog
// shows no sign of what it has heard from git; what it asks git next is how the script knows.
const GIT_TRACE = join(ROOT, "git-trace.jsonl");
// What spacr asks git when it reads a repo: its branches, then, once it has the list, each checkout's changes.
const READ = ["for-each-ref --format=%(refname)", "--no-optional-locks status --porcelain"];
// One hour apart, so the order of the rows, newest first, is known.
const COMMITTED_AT = [1_700_000_000, 1_700_003_600, 1_700_007_200, 1_700_010_800];
// The settings.json of the windows that look for spacr's banner holds this, so they look the same whatever the machine's
// own appearance.
const LOOK = { appearance: "dark" };
// The banner's border in a shot of LOOK's default theme, red, green and blue in one number, measured on a shot that showed it.
const BANNER_BORDER = 0xd8be87;
// The gallery shows a mod's picture at 960 by 600, so twice that is sharp on a Retina screen.
const GALLERY = { width: 1920, height: 1200 };

const CONFIG = join(ROOT, "c");

// In the window for pull requests, `wt` is a stand-in that notes each call in WT_CALLS and runs the real one with a
// home of its own. Only there: the other window and the machine's core give programs the person's login shell PATH,
// and with it the real wt.
const WT = Bun.which("wt");
const WT_BIN = join(ROOT, "wt-bin");
const WT_HOME = join(ROOT, "wt-home");
const WT_CALLS = join(ROOT, "wt-calls");
// The git this script runs, which the window for pull requests gets too, rather than whichever git /usr/bin holds.
const GIT = Bun.which("git");
const GIT_BIN = join(ROOT, "git-bin");
// wt 0.81.0 refuses an older git: "Git 2.39.5 is unsupported; Worktrunk requires Git 2.43.0 or newer".
const WT_GIT = { major: 2, minor: 43 };

const PLAIN_GIT = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const HERE = { HC_SESSION: "a", XDG_STATE_HOME: join(ROOT, "a"), XDG_CONFIG_HOME: CONFIG };
const THERE = { HC_SESSION: "b", XDG_STATE_HOME: join(ROOT, "b"), XDG_CONFIG_HOME: CONFIG };
const APP = { ...HERE, HERDR_APP_HOME: HOME, HERDR_APP_NO_UPDATE: "1", HERDR_APP_NO_SOUND: "1", HERDR_TELEMETRY: "0" };

// The window for pull requests: GitHub is the folder HUB, and its CLI the stand-in, which notes each call in GH.
const PR_HOME = join(ROOT, "pr-home");
const PR_CORE = { HC_SESSION: "d", XDG_STATE_HOME: join(ROOT, "d"), XDG_CONFIG_HOME: CONFIG };
// The window's own home folder, so its shells and the folders it shows are the test's: the repo is ~/Demo/spacr there.
const PR_USER = join(ROOT, "pr-user");
const HUB = join(ROOT, "hub");
const GH = join(ROOT, "gh");
const GH_CALLS = join(GH, "calls");
const HC = Bun.which("hc");
// A stand-in `claude`, so the window counts it installed and the preview draws a layout with it. Nothing starts it.
const AGENT_BIN = join(ROOT, "agent-bin");
// Only the stand-in's folder may hold a gh, and only the stand-in wt's a wt; git reads the trace setting and nothing
// of the person's, and may only reach repos by path.
const PR_PATH = [STAND_IN_GH, WT_BIN, GIT_BIN, AGENT_BIN, ...(HC === null ? [] : [dirname(HC)]), "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const PR_APP = {
  ...PR_CORE,
  HOME: PR_USER,
  HERDR_APP_HOME: PR_HOME,
  HERDR_APP_NO_UPDATE: "1",
  HERDR_APP_NO_SOUND: "1",
  HERDR_TELEMETRY: "0",
  PATH: PR_PATH.join(":"),
  SPACR_GH_FIXTURES: GH,
  GIT_CONFIG_GLOBAL: join(CONFIG, "git/config"),
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_ALLOW_PROTOCOL: "file",
  // The window's home folder is no repo of its own; without this git finds the one ROOT may be in, such as this repo.
  GIT_CEILING_DIRECTORIES: ROOT,
};

const LAYOUT = {
  tabs: [
    {
      name: "code",
      panes: [
        { name: "edit", command: "echo first-$((1+1))" },
        { name: "web", cwd: "web", split: "right", command: "echo second-$((2+2)) in ${PWD##*/}" },
        { split: "down", of: "edit" },
      ],
    },
    { name: "logs", panes: [{ cwd: "web", command: "echo third-$((3+3)) in ${PWD##*/}" }] },
  ],
};

const MARKERS = [["first-2", "second-4 in web"], ["third-6 in web"]];

const SOLO = {
  tabs: [
    {
      name: "solo",
      panes: [{ command: "echo solo-$((4+4))" }, { cwd: "web", split: "down", command: "echo split-$((5+5)) in ${PWD##*/}" }],
    },
  ],
};

const CONFIGURED = JSON.stringify({ version: 1, layouts: { default: LAYOUT, solo: SOLO } });

/**
 * A repo's own layout, which its rule makes the one every space of the repo gets.
 *
 * @param {string} command
 */
function repoFile(command) {
  return JSON.stringify({ layouts: { repo: { tabs: [{ name: "repo", panes: [{ command }] }] } }, rules: [{ layout: "repo" }] });
}

/**
 * @typedef {object} Space
 * @property {string} id
 * @property {string} name
 * @property {string} folder
 * @property {string | null} machine
 * @property {boolean} active
 * @property {{ name: string, terminals: { terminal: string, name: string | null }[] }[]} tabs
 */

/**
 * @typedef {object} GitEvent  One line of git's trace: a run's `start` carries its arguments, its `def_repo` the repo's
 *   folder, its `exit` the same `sid`.
 * @property {string} event
 * @property {string} sid
 * @property {string[]} [argv]
 * @property {string} [worktree]
 */

/**
 * @param {string[]} command
 * @param {Record<string, string>} isolation  Every program this script starts is given one; none inherits a person's Herdr.
 */
async function run(command, isolation) {
  const child = Bun.spawn(command, { env: { ...Bun.env, ...isolation }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, stdout, stderr };
}

/**
 * @param {string[]} command
 * @param {Record<string, string>} isolation
 */
async function succeed(command, isolation) {
  const { code, stdout, stderr } = await run(command, isolation);
  assert.equal(code, 0, `${command.join(" ")} failed:\n${stdout}${stderr}`);
  return stdout;
}

/**
 * @template T
 * @param {string} json  What `herdr-app` or git printed; its shape is their documented output, and the asserts check the values.
 * @returns {T}
 */
function printed(json) {
  /** @type {unknown} */
  const value = JSON.parse(json);
  return /** @type {T} */ (value);
}

/** The window the helpers below drive: the hidden one, then the one for pull requests. */
let driven = APP;

/** @param {string[]} args */
function app(...args) {
  return succeed(["herdr-app", ...args], driven);
}

/**
 * @param {string} folder
 * @param {string[]} args
 */
function git(folder, ...args) {
  return succeed(["git", "-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], PLAIN_GIT);
}

/**
 * The window and the cores are other processes; the only way to learn that
 * they caught up is to ask them again.
 *
 * @template T
 * @param {string | (() => string)} what  Worded when the wait times out.
 * @param {() => Promise<T | undefined>} look
 * @returns {Promise<T>}
 */
async function until(what, look) {
  const deadline = Date.now() + DEADLINE_MS;
  for (;;) {
    const found = await look();
    if (found !== undefined) {
      return found;
    }
    if (Date.now() >= deadline) {
      assert.fail(`Timed out waiting for ${typeof what === "string" ? what : what()}.`);
    }
    await Bun.sleep(POLL_MS);
  }
}

async function spaces() {
  /** @type {{ spaces: Space[] }} */
  const listed = printed(await app("ls"));
  return listed.spaces;
}

/**
 * @param {string} what
 * @param {(space: Space) => boolean} wanted
 */
function space(what, wanted) {
  return until(what, async () => (await spaces()).find(wanted));
}

/** @returns {Promise<GitEvent[]>}  What git has noted so far, oldest first. */
async function traced() {
  if (!existsSync(GIT_TRACE)) {
    return [];
  }
  // The last line may be one git is still writing.
  const lines = (await readFile(GIT_TRACE, "utf8")).split("\n").slice(0, -1);
  return lines.map((line) => printed(line));
}

/**
 * Waits until git has finished, one after the other, a run for each of the
 * given arguments, all started after a point in its trace.
 *
 * @param {string} what
 * @param {number} since  How long git's trace was at that point.
 * @param {string[]} wanted  Each is part of the arguments of one run.
 */
async function ran(what, since, ...wanted) {
  await until(what, async () => {
    const events = (await traced()).slice(since);
    let from = 0;
    for (const words of wanted) {
      const started = events.findIndex(
        (event, index) => index >= from && event.event === "start" && (event.argv ?? []).join(" ").includes(words),
      );
      const ended = events.findIndex((event, index) => index > started && event.event === "exit" && event.sid === events[started]?.sid);
      if (started === -1 || ended === -1) {
        return undefined;
      }
      from = ended;
    }
    return true;
  });
}

/**
 * @param {number} since  How long git's trace was at a point.
 * @param {string} words
 * @returns {() => Promise<boolean>}  Whether git has started a run with the words in its arguments since then.
 */
function gitAsked(since, words) {
  return async () => (await traced()).slice(since).some((event) => event.event === "start" && (event.argv ?? []).join(" ").includes(words));
}

/** @returns {Promise<string[]>}  The arguments of each call of the stand-in wt so far, oldest first. */
async function wtCalls() {
  return existsSync(WT_CALLS) ? (await readFile(WT_CALLS, "utf8")).split("\n").slice(0, -1) : [];
}

/**
 * Opens the dialog and waits until it has the list git gave: asking for each
 * checkout's changes is the first thing it does with that list.
 *
 * @param {string} shot
 * @param {boolean | null} [banner]  Whether a banner is meant to be up; a failed step puts one up where none is meant to be.
 *   null leaves it unchecked, in a window without LOOK, whose colours BANNER_BORDER does not describe.
 */
async function openSpacr(shot, banner = false) {
  const since = (await traced()).length;
  await app("do", "mod.open", "--name", "spacr");
  const asked = gitAsked(since, "worktree list");
  await until(
    () => {
      const [load = 0] = loadavg();
      const busy = `this machine is too busy (1-minute load ${load.toFixed(1)})`;
      const undrawn =
        "the test window is not being drawn (another app is full screen on the active desktop, or the display sleeps: leave " +
        "full screen, keep the display awake)";
      return (
        "spacr to ask git for the repo's checkouts. It asks nothing before its first frame, so " +
        (load >= cpus().length ? `${busy}: run it again once it is quiet; or ${undrawn}` : `either ${undrawn} or ${busy}`)
      );
    },
    async () => ((await asked()) ? true : undefined),
  );
  await ran("spacr to read the repo", since, ...READ);
  await app("shot", join(SHOTS, shot));
  if (banner !== null) {
    assert.equal(await bannerShown(shot), banner, `${shot} ${banner ? "shows no" : "shows spacr's"} banner.`);
  }
}

/**
 * @param {string} shot  In SHOTS.
 * @returns {Promise<{ width: number, height: number, at: (x: number, y: number) => number }>}  Its size in pixels, and each
 *   pixel's colour as red, green and blue in one number, as BANNER_BORDER is.
 */
async function pixelsOf(shot) {
  const bitmap = join(ROOT, "shot.bmp");
  await succeed(["sips", "-s", "format", "bmp", join(SHOTS, shot), "--out", bitmap], {});
  const bytes = new Uint8Array(await readFile(bitmap));
  const view = new DataView(bytes.buffer);
  const offset = view.getUint32(10, true);
  const width = view.getInt32(18, true);
  const height = Math.abs(view.getInt32(22, true));
  const step = view.getUint16(28, true) / 8;
  const stride = Math.ceil((width * step) / 4) * 4;
  const bottomUp = view.getInt32(22, true) > 0;
  return {
    width,
    height,
    at: (x, y) => {
      const at = (bottomUp ? height - 1 - y : y) * stride + offset + x * step;
      return ((bytes[at + 2] ?? 0) << 16) | ((bytes[at + 1] ?? 0) << 8) | (bytes[at] ?? 0);
    },
  };
}

/**
 * Whether the shot shows spacr's banner, such as "Couldn't read everything". The window says nothing of what a mod
 * draws, so the shot is read: the banner is the one box as wide as the dialog with a border in the theme's `ansi3`,
 * which `herdr-app shot` draws as BANNER_BORDER with the default theme.
 *
 * @param {string} shot  In SHOTS, of the dialog with nothing in front of it.
 */
async function bannerShown(shot) {
  const { width, height, at } = await pixelsOf(shot);
  for (let y = 0; y < height; y += 1) {
    let run = 0;
    for (let x = 0; x < width; x += 1) {
      run = at(x, y) === BANNER_BORDER ? run + 1 : 0;
      if (run > width / 2) {
        return true;
      }
    }
  }
  return false;
}

/** @param {string[]} commands  Names after `spacr.`, sent in order. */
async function send(...commands) {
  for (const command of commands) {
    await app("do", `spacr.${command}`);
  }
}

async function closed() {
  await until("the dialog to close", async () => {
    /** @type {{ overlays: string[], errors: unknown[] }} */
    const status = printed(await app("status"));
    assert.deepEqual(status.errors, []);
    return status.overlays.includes("spacr") ? undefined : true;
  });
}

/**
 * @param {string} checkout
 * @returns {Promise<Space>}  The space on the checkout, once the window shows it and the dialog has closed itself.
 */
async function shown(checkout) {
  const made = await space(`the space in ${checkout}`, (candidate) => candidate.folder === checkout && candidate.active);
  await closed();
  return made;
}

/**
 * Goes from the space the window shows to another one through the dialog.
 *
 * @param {Space} target
 * @param {string} shot
 * @param {string[]} moves  From where the dialog opens to the target's row.
 */
async function goTo(target, shot, ...moves) {
  await openSpacr(shot);
  await send(...moves, "confirm");
  await space(`the space in ${target.folder} to be shown`, (candidate) => candidate.id === target.id && candidate.active);
  await closed();
}

/**
 * Opens the Remove sheet for the second space in the list and waits until
 * git has said what removing it would lose. The sheet may still say
 * "Checking…" then: git's answer has yet to reach it.
 *
 * @param {string} shot
 * @param {string[]} keys  Pressed in the sheet as soon as it is open.
 * @returns {Promise<number>}  How long git's trace was before the sheet was asked for.
 */
async function askToRemove(shot, ...keys) {
  await openSpacr(`${shot}-list.png`);
  const since = (await traced()).length;
  await send("first", "down", "remove", ...keys);
  // The last things it asks: what the branch shares with what git would compare it to, then the commits beyond that.
  await ran("git to say what removing would lose", since, "merge-base --all", "log -n 10");
  await app("shot", join(SHOTS, `${shot}-sheet.png`));
  return since;
}

/**
 * Presses keys in the Remove sheet until spacr acts on them. The dialog shows
 * no sign of having heard from git, and a key pressed before that is lost, so
 * the keys are pressed again until the space is closed or the engine is asked
 * to remove the checkout. Once it is asked, none of the closed space's
 * terminals may still be running: git cannot take a folder that is in use.
 *
 * @param {Space} shows  The space on the checkout.
 * @param {number} since  How long git's trace was before the sheet was asked for.
 * @param {string} removal  Part of the arguments of the run that removes the checkout.
 * @param {() => Promise<void>} press
 * @param {() => Promise<boolean>} [asked]  Whether the engine has been asked to remove it; by default, git's trace says.
 */
async function confirmRemove(shows, since, removal, press, asked = gitAsked(since, removal)) {
  const terminals = shows.tabs.flatMap((tab) => tab.terminals.map(({ terminal }) => terminal));
  const running = async () => {
    const live = await succeed(["hc", "ls", "--json"], driven);
    return terminals.filter((terminal) => live.includes(`"${terminal}"`));
  };
  assert.deepEqual(await running(), terminals, "The core lists the space's terminals under the names the window gives them.");
  await until(`spacr to ask for ${removal}`, async () => {
    if (await asked()) {
      // Read after the answer: a terminal still listed here was running when the engine had already been asked.
      assert.deepEqual(await running(), [], `Terminals of the closed space were still running when spacr asked for ${removal}.`);
      return true;
    }
    if ((await spaces()).some((each) => each.id === shows.id)) {
      await press();
    }
    return undefined;
  });
}

/**
 * @param {Space} made
 * @returns {Promise<string>}  What every terminal of the space shows now.
 */
async function screens(made) {
  const terminals = made.tabs.flatMap((tab) => tab.terminals.map(({ terminal }) => terminal));
  return (await Promise.all(terminals.map((terminal) => succeed(["hc", "read", terminal], HERE)))).join("\n");
}

/**
 * @param {Space} made
 * @param {string[]} markers  Each is what one command the layout types prints.
 */
async function typedInto(made, markers) {
  await until(`${markers.join(", ")} in the terminals of the space in ${made.folder}`, async () => {
    const shown = await screens(made);
    return markers.every((marker) => shown.includes(marker)) ? true : undefined;
  });
}

/**
 * Answers the approval sheet of a space being made, and waits until spacr
 * asks git for its checkout. The sheet is up once spacr has read the repo's
 * file and planned the space, which shows nowhere outside the dialog, and the
 * key does nothing before that, nor in the sheet's first 300 ms, nor once the
 * space is being made, so it is pressed again until git is asked. The window
 * is shot just before each press, into the same file, and each press is given
 * time to be answered before the next, so the file shows what the key that
 * took effect was pressed on: the sheet.
 *
 * @param {"skip"} key
 * @param {string} checkout
 * @param {number} since  How long git's trace was before the space was asked for.
 * @param {string} shot
 */
async function answer(key, checkout, since, shot) {
  const asked = async () =>
    (await traced())
      .slice(since)
      .some((event) => event.event === "start" && (event.argv ?? []).join(" ").includes(`worktree add ${checkout}`));
  await until(`spacr to ask git for ${checkout} once ${key} is pressed`, async () => {
    if (await asked()) {
      return true;
    }
    await app("shot", join(SHOTS, shot));
    await send(key);
    const answered = Date.now() + PRESSED_MS;
    while (Date.now() < answered) {
      if (await asked()) {
        return true;
      }
      await Bun.sleep(POLL_MS);
    }
    return undefined;
  });
}

/**
 * Spaces laid out by a layout picked in the chooser, by spacr's built-in
 * layout while config.json is broken, and by the repo's own file: skipped,
 * approved, and asked for again once the file has changed. Each space is
 * made from a new branch on `main`, which is the newest, so it is the first
 * of the branches.
 *
 * @param {string} name
 * @param {string} folder  The repo's main checkout.
 * @param {string | null} machine
 */
async function layouts(name, folder, machine) {
  /**
   * @param {string} branch
   * @param {string} shot
   * @param {string[]} keys  Pressed on the branch's row.
   * @returns {Promise<number>}  How long git's trace was before the keys were pressed.
   */
  const onNewBranch = async (branch, shot, ...keys) => {
    await git(folder, "branch", branch, "main");
    await openSpacr(shot);
    await send("first", "section_next", "section_next");
    const since = (await traced()).length;
    await send(...keys);
    return since;
  };
  /** @param {Space} made */
  const tabs = (made) => made.tabs.map((tab) => [tab.name, tab.terminals.length]);
  const DEFAULT_TABS = [
    ["code", 3],
    ["logs", 1],
  ];

  // Another layout than the default, picked in the chooser: its tab, its split, and the commands it types.
  await onNewBranch("laid", `${name}-15-list.png`, "options", "down");
  await app("shot", join(SHOTS, `${name}-16-chooser-solo.png`));
  await send("confirm");
  const solo = await shown(join(TREES, name, "laid"));
  assert.deepEqual(tabs(solo), [["solo", 2]]);
  await typedInto(solo, ["solo-8", "split-10 in web"]);

  // A config.json that is not JSON: the dialog still opens, and a space gets spacr's built-in layout, one shell.
  await writeFile(join(HOME, "spacr/config.json"), "{ not json");
  await git(folder, "branch", "plain", "main");
  await openSpacr(`${name}-17-broken-config.png`, true);
  await send("first", "section_next", "section_next", "confirm");
  const plain = await shown(join(TREES, name, "plain"));
  assert.deepEqual(
    plain.tabs.map((tab) => tab.terminals.length),
    [1],
  );
  await writeFile(join(HOME, "spacr/config.json"), CONFIGURED);

  // The repo's file runs nothing until it is approved: skipped, the space gets the person's own default layout.
  const file = join(folder, ".spacr.json");
  await writeFile(file, repoFile("echo repo-$((6+6))"));
  const skipped = join(TREES, name, "skipped");
  await answer("skip", skipped, await onNewBranch("skipped", `${name}-18-list.png`, "confirm"), `${name}-18-approval.png`);
  const withoutFile = await shown(skipped);
  assert.deepEqual(tabs(withoutFile), DEFAULT_TABS);
  await typedInto(withoutFile, MARKERS.flat());
  assert.ok(!(await screens(withoutFile)).includes("repo-12"), "The repo's command ran although its file was skipped.");

  // Approved, it runs without asking. Only the person's own key or a click approves, so the approval is written as spacr
  // writes it.
  const approvals = join(HOME, "spacr/approvals.json");
  const text = repoFile("echo repo-$((6+6))");
  const approval = { machine, path: file, sha256: fingerprint(text), approvedAt: Date.now(), text };
  await writeFile(approvals, approvalsText(parseApprovals(existsSync(approvals) ? await readFile(approvals, "utf8") : null), approval));
  const approved = join(TREES, name, "approved");
  await onNewBranch("approved", `${name}-19-list.png`, "confirm");
  const withFile = await shown(approved);
  assert.deepEqual(tabs(withFile), [["repo", 1]]);
  await typedInto(withFile, ["repo-12"]);

  // Changed, it asks again: had it not, the repo's layout would have been laid out without a key. Approve sent the way
  // a bound key or `herdr-app do` sends it is refused, however often: nothing is made and nothing approved, and Skip
  // then answers the same sheet.
  await writeFile(file, repoFile("echo changed-$((7+7))"));
  const changed = join(TREES, name, "changed");
  const asked = await onNewBranch("changed", `${name}-20-list.png`, "confirm");
  const refusing = Date.now() + REFUSED_MS;
  while (Date.now() < refusing) {
    await send("approve");
    await Bun.sleep(POLL_MS);
  }
  await app("shot", join(SHOTS, `${name}-20-approve-refused.png`));
  assert.ok(!existsSync(changed), "Approve sent by herdr-app do made the space.");
  await answer("skip", changed, asked, `${name}-20-changed-file.png`);
  const notApproved = await shown(changed);
  assert.deepEqual(tabs(notApproved), DEFAULT_TABS);
  await typedInto(notApproved, MARKERS.flat());
  assert.ok(!(await screens(notApproved)).includes("changed-14"), "The repo's changed command ran without being approved.");
  assert.deepEqual(
    parseApprovals(await readFile(approvals, "utf8")).flatMap((each) => (each.path === file ? [each.sha256] : [])),
    [approval.sha256],
    "Approve sent by herdr-app do approved the changed file.",
  );
}

/**
 * The install: in an app home that holds nothing but the files of spacr a
 * clone has, Herdr's own check passes, the window started with the README's
 * keys.json reports no error in it (Herdr's CLI lists no bindings, so the key
 * itself goes unchecked), and from a space in a repo spacr's
 * command opens the dialog, which draws its first frame, reads the repo and
 * closes again with no error. The space is closed after, so the spaces below
 * are the window's only ones.
 *
 * @param {string[]} shipped  The files of spacr, relative to the repo.
 */
async function installed(shipped) {
  const held = await readdir(HOME, { recursive: true, withFileTypes: true });
  assert.deepEqual(
    held.flatMap((entry) => (entry.isFile() ? [relative(HOME, join(entry.parentPath, entry.name))] : [])).sort(),
    [...shipped].sort(),
    "The app home holds something other than spacr's own files.",
  );
  await succeed(["herdr-app", "check", join(HOME, "mods/spacr")], APP);
  await cp(join(REPO, "keys.json"), join(HOME, "keys.json"));
  await succeed(
    ["open", "-n", "-g", "-j", APP_BUNDLE, ...Object.entries(APP).flatMap(([name, value]) => ["--env", `${name}=${value}`])],
    {},
  );
  await until("the window", async () => ((await run(["herdr-app", "status"], APP)).code === 0 ? true : undefined));
  /** @type {{ errors: unknown[] }} */
  const status = printed(await app("status"));
  assert.deepEqual(status.errors, [], "Herdr reports an error, such as in the keys.json the README gives.");
  const folder = join(ROOT, "fresh");
  await mkdir(folder);
  await git(folder, "init", "--quiet", "--initial-branch=main");
  await git(folder, "commit", "--quiet", "--allow-empty", "--message=first");
  const open = ["herdr-app", "do", "space.new", "--folder", folder];
  await until(`Herdr to open a space in ${folder}`, async () => ((await run(open, APP)).code === 0 ? true : undefined));
  const made = await space(`a space in ${folder}`, (candidate) => candidate.folder === folder && candidate.active);
  await openSpacr("install-01-home.png", null);
  await send("back");
  await closed();
  await app("do", "space.close", "--id", made.id, "--confirmed", "true");
  await until(`the space in ${folder} to close`, async () => ((await spaces()).some((each) => each.id === made.id) ? undefined : true));
}

/**
 * A clone of a bare repo beside it with four commits on `main`, all pushed.
 * Older commits carry a branch `only` that is only on the remote, a local
 * branch `fix/login`, and a checkout of a branch `spare` that no space shows.
 *
 * @param {string} name
 */
async function repo(name) {
  const origin = join(ROOT, "repos", `${name}-origin.git`);
  const folder = join(ROOT, "repos", name);
  const spare = join(ROOT, "repos", `${name}-spare`);
  await mkdir(origin, { recursive: true });
  await git(origin, "init", "--quiet", "--bare", "--initial-branch=main");
  await git(join(ROOT, "repos"), "clone", "--quiet", origin, folder);
  await mkdir(join(folder, "web"));
  for (const [index, seconds] of COMMITTED_AT.entries()) {
    const date = `@${String(seconds)} +0000`;
    await writeFile(join(folder, "web", "index.txt"), `${String(index)}\n`);
    await git(folder, "add", ".");
    await succeed(
      ["git", "-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--quiet", `--message=${String(index)}`],
      { ...PLAIN_GIT, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    );
  }
  await git(folder, "push", "--quiet", "--set-upstream", "origin", "main");
  await git(folder, "push", "--quiet", "origin", "main~3:refs/heads/only");
  await git(folder, "remote", "set-head", "origin", "main");
  await git(folder, "branch", "fix/login", "main~2");
  await git(folder, "worktree", "add", "--quiet", "-b", "spare", spare, "main~1");
  return { folder, spare };
}

/**
 * Everything spacr does to a repo, from a space in it: make a space from a
 * local branch and from a branch that is only on the remote, open a checkout
 * that has no space, go between them, and remove them again.
 *
 * @param {string} name
 * @param {string | null} machine
 */
async function manage(name, machine) {
  const { folder, spare } = await repo(name);
  const core = machine === null ? [] : ["--on", machine];
  const open = ["herdr-app", "do", "space.new", "--folder", folder, ...(machine === null ? [] : ["--machine", machine])];
  // The window refuses a machine it has not heard of yet from its core.
  await until(`Herdr to open a space in ${folder}`, async () => ((await run(open, APP)).code === 0 ? true : undefined));
  const first = await space(`a space in ${folder}`, (candidate) => candidate.folder === folder && candidate.active);
  const folders = async () =>
    (await spaces())
      .filter((each) => each.machine === machine)
      .map((each) => each.folder)
      .sort();

  // A local branch: a checkout, a space laid out from the config, and its commands typed. The pull requests' row,
  // which says they are off, is between the spaces and the branches.
  const login = join(TREES, name, "fix-login");
  await openSpacr(`${name}-01-home.png`);
  await send("section_next", "section_next", "confirm");
  const laidOut = await shown(login);
  assert.equal(laidOut.machine, machine);
  assert.deepEqual(
    laidOut.tabs.map((tab) => [tab.name, tab.terminals.length]),
    [
      ["code", 3],
      ["logs", 1],
    ],
  );
  const worktrees = await succeed(["hc", "exec", ...core, `git -C '${folder}' worktree list --porcelain`], HERE);
  assert.match(worktrees, new RegExp(`^worktree ${login}\\nHEAD \\w+\\nbranch refs/heads/fix/login$`, "m"));
  for (const [tab, markers] of laidOut.tabs.map((tab, index) => /** @type {const} */ ([tab, MARKERS[index] ?? []]))) {
    await until(`${markers.join(", ")} in the terminals of the tab ${tab.name}`, async () => {
      const screens = await Promise.all(tab.terminals.map(({ terminal }) => succeed(["hc", "read", terminal], HERE)));
      return markers.every((marker) => screens.some((screen) => screen.includes(marker))) ? true : undefined;
    });
  }
  await app("shot", join(SHOTS, `${name}-02-created.png`));
  // From the new space the list has it first and the repo's own space next: the space is found on the path git lists.
  await goTo(first, `${name}-03-from-new-space.png`, "first", "down");

  // A branch that is only on the remote: fetched, and given a local branch that follows it.
  const only = join(TREES, name, "only");
  await openSpacr(`${name}-04-remote-branch.png`);
  await send("first", "section_next", "section_next", "confirm");
  const followed = await shown(only);
  assert.equal(await git(folder, "rev-parse", "--abbrev-ref", "only@{upstream}"), "origin/only\n");
  await goTo(first, `${name}-05-from-remote-space.png`, "first", "down");

  // A checkout no space shows: a space is opened on it, and git is asked to make nothing.
  const before = (await traced()).length;
  await openSpacr(`${name}-06-checkout-without-space.png`);
  await send("last", "up", "up", "confirm");
  const opened = await shown(spare);
  assert.deepEqual(
    (await traced()).slice(before).filter((event) => (event.argv ?? []).includes("add")),
    [],
  );
  await goTo(first, `${name}-07-from-opened-space.png`, "first", "down");
  assert.deepEqual(await folders(), [folder, login, only, spare].sort());

  // Remove, with nothing to lose: Enter, the space and the checkout go, the branch stays. Pressing Enter again is
  // safe: it does nothing while the sheet is checking and nothing while the steps are shown, and it is not pressed
  // once the space is closed.
  let since = await askToRemove(`${name}-08-remove`);
  await confirmRemove(opened, since, `worktree remove ${spare}`, () => send("confirm"));
  await ran("spacr to remove the checkout and read the repo again", since, `worktree remove ${spare}`, ...READ);
  assert.ok(!existsSync(spare));
  assert.ok(!(await spaces()).some((each) => each.id === opened.id));
  assert.equal(await git(folder, "branch", "--list", "spare"), "  spare\n");
  await send("back");
  await closed();

  // Remove, with work to lose: Enter leads to the second step, where only the person's own key or a click deletes.
  // Delete anyway sent the way a bound key or `herdr-app do` sends it is refused, however often: nothing is removed.
  // That Enter does nothing there, and that the dialog's key or a click deletes, is shown by the reducer's tests.
  const work = join(login, "not-committed.txt");
  await writeFile(work, "work\n");
  const refusedSince = await askToRemove(`${name}-09-remove-with-work`, "toggle_branch");
  const refusing = Date.now() + REFUSED_MS;
  while (Date.now() < refusing) {
    await send("confirm", "confirm_loss");
    await Bun.sleep(POLL_MS);
  }
  await app("shot", join(SHOTS, `${name}-10-delete-anyway-refused.png`));
  assert.ok(existsSync(work), "Delete anyway sent by herdr-app do removed the checkout.");
  assert.ok(
    (await spaces()).some((each) => each.id === laidOut.id),
    "Delete anyway sent by herdr-app do closed the space.",
  );
  await send("back", "back");
  await closed();

  // Without the work, Enter removes the checkout and the branch.
  await rm(work);
  since = await askToRemove(`${name}-11-remove-branch`, "toggle_branch");
  await confirmRemove(laidOut, since, `worktree remove ${login}`, () => send("confirm"));
  await ran(
    "spacr to remove the checkout and the branch and read the repo again",
    since,
    `worktree remove ${login}`,
    "branch -d -- fix/login",
    ...READ,
  );
  // The refused Delete anyway would have asked git for the removal with `--force`.
  assert.deepEqual(
    (await traced())
      .slice(refusedSince)
      .flatMap((event) =>
        event.argv?.includes("worktree") === true && event.argv.includes("remove") ? [event.argv.slice(-3).join(" ")] : [],
      ),
    [`worktree remove ${login}`],
  );
  assert.ok(!existsSync(login));
  assert.equal(await git(folder, "branch", "--list", "fix/login"), "");
  assert.deepEqual(await folders(), [folder, only].sort());
  assert.ok((await spaces()).some((each) => each.id === followed.id));

  // A new branch: Enter on the last row opens its sheet. The name can only be typed, and nothing can type into a hidden window.
  await send("last", "confirm");
  await app("shot", join(SHOTS, `${name}-12-new-branch.png`));
  await send("back", "back");
  await closed();

  // Pull requests: no remote of the repo is on GitHub, so they are off and gh is never run. Their row opens the sheet
  // that says why, and Check again there reads the repo again.
  await openSpacr(`${name}-13-pulls-off.png`);
  since = (await traced()).length;
  await send("first", "section_next", "confirm");
  await app("shot", join(SHOTS, `${name}-14-pulls-off-sheet.png`));
  await send("confirm");
  await ran("spacr to read the repo again from the sheet", since, ...READ);
  await send("back");
  await closed();

  await layouts(name, folder, machine);
}

/**
 * The repo page: from a space of the repo on the machine, Home goes to the
 * repo on this computer and back, and makes and removes spaces there; on the
 * machine also with worktrunk. Along the way: a section folded, and the keys
 * sheet with a key of the person's own. Repos are listed this computer's
 * first, then the machine's, each machine's saved ones first.
 */
async function switchRepos() {
  const near = join(ROOT, "repos", "near");
  const far = join(ROOT, "repos", "far");
  const roots = [join(ROOT, "repos")];
  const config = join(HOME, "spacr/config.json");
  await writeFile(
    config,
    JSON.stringify({
      version: 1,
      engine: "git",
      roots,
      root_depth: 1,
      machines: { [MACHINE]: { roots } },
      layouts: { default: LAYOUT, solo: SOLO },
    }),
  );
  const keys = join(HOME, "keys.json");
  /** @type {Record<string, unknown>} */
  const bound = existsSync(keys) ? printed(await readFile(keys, "utf8")) : {};
  await writeFile(keys, JSON.stringify({ ...bound, "mod:spacr": { "cmd-j": "spacr.repos", "cmd-k": "spacr.fold" } }, null, 2));
  // The repos' own layout files were tried out above; here every space gets the person's default layout.
  for (const folder of [near, far]) {
    await rm(join(folder, ".spacr.json"));
    await git(folder, "branch", "hop", "main");
  }

  // From the repo on the machine to near, and a space made there. The page lists the repos used last first, so near
  // is found by name: rows are opened from the first down until the repo spacr reads is near. The repo left behind may
  // still be read after the click, so its reads do not count.
  await openSpacr("m5-01-home-far.png");
  await send("repos");
  await app("shot", join(SHOTS, "m5-02-repo-page.png"));
  let left = far;
  for (let down = 0; left !== near; down += 1) {
    assert.ok(down < 4, `None of the repo page's first rows is ${near}.`);
    const opened = (await traced()).length;
    await send(...(down === 0 ? [] : ["repos"]), "first", ...Array.from({ length: down }, () => "down"), "confirm");
    const from = left;
    left = await until("spacr to read the repo opened", async () => {
      const events = (await traced()).slice(opened);
      const reads = new Set(
        events
          .filter(
            (event) => event.event === "start" && event.argv?.[1] === "for-each-ref" && event.argv[2]?.startsWith("--format=%(refname)%09"),
          )
          .map((event) => event.sid),
      );
      return events.find((event) => event.event === "def_repo" && reads.has(event.sid) && event.worktree !== from)?.worktree;
    });
    await ran("spacr to read it", opened, ...READ);
  }
  await app("shot", join(SHOTS, "m5-03-switched-to-near.png"));
  await send("first", "section_next", "section_next", "confirm");
  const nearHop = await shown(join(TREES, "near", "hop"));
  assert.equal(nearHop.machine, null);

  // Back to the repo on the machine, the first of its repos, and a space made and removed there.
  await openSpacr("m5-04-home-near.png");
  await send("repos", "first", "section_next");
  await app("shot", join(SHOTS, "m5-05-repo-page-machine.png"));
  let since = (await traced()).length;
  await send("confirm");
  await ran("spacr to read far on the machine", since, ...READ);
  await send("first", "section_next", "section_next", "confirm");
  const hop = join(TREES, "far", "hop");
  const farHop = await shown(hop);
  assert.equal(farHop.machine, MACHINE);
  await openSpacr("m5-06-home-far-hop.png");
  since = (await traced()).length;
  await send("first", "remove");
  await ran("git to say what removing would lose", since, "merge-base --all", "log -n 10");
  await app("shot", join(SHOTS, "m5-07-remove-on-machine.png"));
  await confirmRemove(farHop, since, `worktree remove ${hop}`, () => send("confirm"));
  await ran("spacr to remove the checkout on the machine and read far again", since, `worktree remove ${hop}`, ...READ);
  assert.ok(!existsSync(hop));
  await git(far, "branch", "--delete", "hop");

  await send("first", "fold");
  await app("shot", join(SHOTS, "m5-08-folded.png"));
  assert.ok(!(await bannerShown("m5-08-folded.png")), "m5-08-folded.png shows spacr's banner.");
  await send("fold", "keys");
  await app("shot", join(SHOTS, "m5-09-keys.png"));
  await send("keys");

  await send("back");
  await closed();
}

/**
 * With worktrunk, in the window for pull requests: a space made from a
 * branch and removed again, through the stand-in wt.
 *
 * @param {string} folder  The repo's main checkout.
 */
async function worktrunk(folder) {
  await writeFile(
    join(PR_HOME, "spacr/config.json"),
    JSON.stringify({ version: 1, engine: "worktrunk", fetch: { interval_minutes: 0 }, pr: { default_scope: "all" } }),
  );
  await git(folder, "branch", "trunk", "main");
  await openSpacr("m5-10-home-worktrunk.png");
  await highlightPull(8);
  let calls = (await wtCalls()).length;
  await send("first", "section_next", "section_next", "confirm");
  const trunk = `${folder}.trunk`;
  const made = await shown(trunk);
  assert.ok((await wtCalls()).slice(calls).includes(`-C ${folder} switch trunk --no-cd --format=json`));
  await app("shot", join(SHOTS, "m5-11-worktrunk-created.png"));

  await openSpacr("m5-12-home-worktrunk-space.png");
  calls = (await wtCalls()).length;
  const since = (await traced()).length;
  await send("first", "remove");
  await ran("git to say what removing would lose", since, "merge-base --all", "log -n 10");
  await app("shot", join(SHOTS, "m5-13-remove-worktrunk.png"));
  const removal = `-C ${folder} remove ${trunk} --foreground --no-delete-branch --format=json`;
  await confirmRemove(
    made,
    since,
    removal,
    () => send("confirm"),
    async () => (await wtCalls()).slice(calls).includes(removal),
  );
  await ran("spacr to read the repo again", since, ...READ);
  assert.ok(!existsSync(trunk));
  assert.ok((await wtCalls()).slice(calls).includes(`-C ${folder} config approvals list --format=json`));
  assert.deepEqual(
    (await wtCalls()).filter((call) => call.split(" ").some((word) => word === "--yes" || word === "-y")),
    [],
    "spacr told wt to run the repo's commands without the person's approval.",
  );
  assert.equal(await git(folder, "branch", "--list", "trunk"), "  trunk\n");
  await send("back");
  await closed();
}

/** @returns {Promise<string[]>}  The calls the stand-in gh has noted so far, oldest first. */
async function ghCalls() {
  return existsSync(GH_CALLS) ? (await readFile(GH_CALLS, "utf8")).split("\n").slice(0, -1) : [];
}

/**
 * Waits until the stand-in gh has been called, one after the other, with
 * each of the given arguments, all after a point in its notes.
 *
 * @param {string} what
 * @param {number} since  How many calls it had noted at that point.
 * @param {string[]} wanted  Each is the start of one call's arguments.
 */
async function calledGh(what, since, ...wanted) {
  await until(what, async () => {
    let from = 0;
    const calls = (await ghCalls()).slice(since);
    for (const words of wanted) {
      from = calls.findIndex((call, index) => index >= from && call.startsWith(words)) + 1;
      if (from === 0) {
        return undefined;
      }
    }
    return true;
  });
}

/**
 * Moves the highlight to the first pull request and waits until the preview
 * asks gh for its description, as whichever account. Until the dialog has the
 * pull requests the moves land elsewhere and nothing is asked, so they are sent
 * again: from the first row they always land on the same one, and a row's
 * description is asked for only once.
 *
 * @param {number} number  The pull request that is the first one.
 */
async function highlightPull(number) {
  const since = (await ghCalls()).length;
  await until(`the highlight on pull request #${String(number)}`, async () => {
    await send("first", "section_next");
    const calls = (await ghCalls()).slice(since).map((call) => call.replace(/^as \S+: /, ""));
    return calls.some((call) => call.startsWith(`pr view ${String(number)} `) && call.endsWith("--json body,statusCheckRollup"))
      ? true
      : undefined;
  });
}

/**
 * @param {string} folder
 * @param {string} branch
 * @returns {Promise<string>}  The branch's own settings, as `git config` lists them.
 */
function settingsOf(folder, branch) {
  return git(folder, "config", "--get-regexp", `^branch\\.${branch}\\.`);
}

/**
 * Sets a shot of the whole window on the gallery's shape into
 * SHOTS/preview.png, whatever the window's size: a window narrower than 16:10
 * gets equal margins left and right, a wider one above and below, in the
 * colour of the window's left edge halfway down, and the result is scaled to
 * GALLERY.
 *
 * @param {string} shot  In SHOTS.
 */
async function fitForGallery(shot) {
  const { width, height, at } = await pixelsOf(shot);
  const shape = GALLERY.width / GALLERY.height;
  const [padHigh, padWide] = width / height < shape ? [height, Math.round(height * shape)] : [Math.round(width / shape), width];
  const margin = at(0, Math.round(height / 2))
    .toString(16)
    .padStart(6, "0")
    .toUpperCase();
  const out = join(SHOTS, "preview.png");
  await succeed(
    ["sips", "--padToHeightWidth", String(padHigh), String(padWide), "--padColor", margin, join(SHOTS, shot), "--out", out],
    {},
  );
  await succeed(["sips", "--resampleHeightWidth", String(GALLERY.height), String(GALLERY.width), out], {});
}

/**
 * The gallery's picture, in the window for pull requests: three spaces, a
 * pull request from a fork, branches, and the preview of the README's review
 * layout, over the space in the repo's own folder, which the window shows as
 * ~/Demo/spacr.
 *
 * @param {string} folder  The repo's main checkout.
 */
async function gallery(folder) {
  await writeFile(
    join(PR_HOME, "spacr/config.json"),
    JSON.stringify({
      version: 1,
      fetch: { interval_minutes: 0 },
      pr: { default_scope: "all" },
      layouts: {
        review: {
          description: "Claude reviews the PR next to the diff",
          tabs: [
            {
              name: "review",
              panes: [
                { name: "claude", agent: "claude", prompt: "Review PR #{{ pr.number }}: {{ pr.title }}" },
                { name: "diff", split: "right", command: "git diff {{ base }}...HEAD --stat" },
              ],
            },
            { name: "run", panes: [{ cwd: "web", command: "make dev" }] },
          ],
        },
      },
      rules: [{ source: "pr", layout: "review" }],
    }),
  );
  for (const branch of ["fix/login", "docs/faq"]) {
    await git(folder, "branch", branch, "main");
  }
  const repoSpace = await space(`the space in ${folder}`, (candidate) => candidate.folder === folder);
  await app("do", "space.select", "--id", repoSpace.id);
  await space(`the space in ${folder} to be shown`, (candidate) => candidate.id === repoSpace.id && candidate.active);
  await openSpacr("pr-07-home.png");
  await highlightPull(8);
  await app("shot", join(SHOTS, "pr-08-gallery.png"));
  await fitForGallery("pr-08-gallery.png");
  await send("back");
  await closed();
}

/**
 * A project in the window's home folder, in the window for pull requests.
 * First, what Herdr itself does, which spacr's matching rests on: the folder
 * a space made at home gives, and that it keeps it after a `cd`. The config
 * this writes replaces the gallery's.
 */
async function projects() {
  const before = (await spaces()).map((each) => each.id);
  await app("do", "space.new", "--folder", PR_USER);
  const probe = await space(`a space in ${PR_USER}`, (candidate) => !before.includes(candidate.id));
  const [terminal] = probe.tabs.flatMap((tab) => tab.terminals.map((each) => each.terminal));
  assert.ok(terminal !== undefined, "The space Herdr made at home has no terminal.");
  await succeed(["hc", "send", terminal, `cd ${typedWord(join(PR_USER, "Demo"))}`], PR_APP);
  const moved = await space(
    "Herdr to name the space after the folder its terminal moved to",
    (candidate) => candidate.id === probe.id && candidate.name === "Demo",
  );
  console.log(
    `spacr end-to-end probe: space.new at home reports folder ${JSON.stringify(probe.folder)}; after cd, ${JSON.stringify(moved.folder)}.`,
  );
  assert.equal(probe.folder, PR_USER, "A space Herdr made in the home folder does not give that folder.");
  assert.equal(moved.folder, PR_USER, "A space's folder followed its terminal.");
  await app("do", "space.close", "--id", probe.id, "--confirmed", "true");
  await until(`the space in ${PR_USER} to close`, async () => ((await spaces()).some((each) => each.id === probe.id) ? undefined : true));

  // Opened from the repo page: one space, named after the project, in its folder, laid out with its layout.
  await writeFile(
    join(PR_HOME, "spacr/config.json"),
    JSON.stringify({
      version: 1,
      fetch: { interval_minutes: 0 },
      projects: [{ name: "Setup", folder: "~", layout: "setup" }],
      layouts: { setup: { tabs: [{ name: "home", panes: [{ name: "shell" }, { name: "notes", split: "right" }] }] } },
    }),
  );
  await openSpacr("pr-09-home-with-projects.png");
  await send("repos", "first");
  await app("shot", join(SHOTS, "pr-10-projects.png"));
  await send("confirm");
  const setup = await space("the project's space", (candidate) => candidate.name === "Setup" && candidate.active);
  await closed();
  assert.equal(setup.folder, PR_USER);
  assert.deepEqual(
    setup.tabs.map((tab) => [tab.name, tab.terminals.length]),
    [["home", 2]],
  );

  // From inside it, which is in no repo: the repo page at once, with nothing asked of git about the home folder, and Enter
  // goes back to the same space rather than making a second.
  const count = (await spaces()).length;
  const since = (await traced()).length;
  await app("do", "mod.open", "--name", "spacr");
  await until("the dialog to open", async () => {
    /** @type {{ overlays: string[] }} */
    const status = printed(await app("status"));
    return status.overlays.includes("spacr") ? true : undefined;
  });
  await app("shot", join(SHOTS, "pr-11-from-project.png"));
  await send("confirm");
  await space("the project's space to be shown", (candidate) => candidate.id === setup.id && candidate.active);
  await closed();
  assert.equal((await spaces()).length, count, "Enter on the project made a second space.");
  const events = (await traced()).slice(since);
  const outside = events.filter(
    (event) =>
      event.event === "start" &&
      (event.argv ?? []).join(" ").includes("worktree list") &&
      !events.some((other) => other.sid === event.sid && other.event === "def_repo"),
  );
  assert.deepEqual(outside, [], "spacr asked git about the project's folder, which is in no repo.");
}

/**
 * Spaces from pull requests, on this computer: one from a branch of the repo
 * itself and one from a fork. The repo's remote is its address on GitHub, and
 * git finds GitHub's repos in HUB instead.
 */
async function pullRequests() {
  const base = join(HUB, "acme", "spacr.git");
  const fork = join(HUB, "mkay", "spacr.git");
  const work = join(ROOT, "repos", "hub-work");
  const folder = join(PR_USER, "Demo", "spacr");
  await mkdir(dirname(folder), { recursive: true });
  // macOS's /etc/zshrc puts the user's name in the prompt, and a home with no .zshrc starts zsh's questions for new users.
  await writeFile(join(PR_USER, ".zshrc"), "PS1='%# '\n");
  await mkdir(join(HUB, "acme"), { recursive: true });
  await mkdir(join(HUB, "mkay"));
  await git(HUB, "init", "--quiet", "--bare", "--initial-branch=main", base);
  await git(ROOT, "clone", "--quiet", base, work);
  await git(work, "commit", "--quiet", "--allow-empty", "--message=first");
  await git(work, "push", "--quiet", "origin", "main");
  await git(HUB, "clone", "--quiet", "--bare", base, fork);
  const owners = ["acme", "mkay"].flatMap((owner) => ["-c", `url.${join(HUB, owner)}/.insteadOf=https://github.com/${owner}/`]);
  await git(ROOT, ...owners, "clone", "--quiet", "https://github.com/acme/spacr.git", folder);
  for (const owner of ["acme", "mkay"]) {
    await git(folder, "config", `url.${join(HUB, owner)}/.insteadOf`, `https://github.com/${owner}/`);
  }
  // Pushed after the clone. The same repo's branch is then fetched, as a real clone has it, so spacr lists it under
  // Branches before gh answers and must then move it to Pull requests. The fork's is reached only through its pull request.
  await git(work, "switch", "--quiet", "--create", "feat/same");
  await git(work, "commit", "--quiet", "--allow-empty", "--message=same repo");
  await git(work, "push", "--quiet", "origin", "feat/same", "feat/same:refs/pull/6/head");
  await git(folder, "fetch", "--quiet", "origin");
  // A commit the clone has not fetched, so the step that opens the pull request still proves spacr fetches its branch.
  await git(work, "commit", "--quiet", "--allow-empty", "--message=same repo, not fetched yet");
  await git(work, "push", "--quiet", "origin", "feat/same", "feat/same:refs/pull/6/head");
  await git(work, "switch", "--quiet", "--create", "offline", "main");
  await git(work, "commit", "--quiet", "--allow-empty", "--message=from the fork");
  await git(work, "push", "--quiet", fork, "offline");
  await git(work, "push", "--quiet", "origin", "offline:refs/pull/7/head");
  // Two accounts: lee, the active one, may only read the repo, and kim may write to it, so spacr reads as kim.
  writeGhAnswers(GH, {
    signedIn: true,
    accounts: ["lee success true keyring", "kim success false keyring"],
    permissions: { lee: "READ", kim: "WRITE" },
    mine: { kim: [8] },
    base: { owner: "acme", name: "spacr" },
    samples: [
      {
        number: 6,
        title: "Paging for search",
        head: "feat/same",
        scopes: ["mine"],
        body: "Pages the search results.\n\n- **50** a page\n- keeps the filter",
        checks: [checkRun("build", "COMPLETED", "SUCCESS"), checkRun("lint", "COMPLETED", "FAILURE")],
        updatedAt: "2026-12-15T10:00:00Z",
      },
      {
        number: 7,
        title: "Offline cache",
        head: "offline",
        author: "mkay",
        owner: "mkay",
        canModify: true,
        scopes: ["review"],
        body: "Keeps the last results for when there is no network.",
        checks: [checkRun("build", "IN_PROGRESS", "")],
        updatedAt: "2026-12-15T09:00:00Z",
      },
      {
        number: 8,
        title: "Dark mode for the settings",
        head: "dark-mode",
        author: "ana",
        owner: "ana",
        canModify: true,
        scopes: ["review"],
        body: "Follows the system's appearance, with a switch in the settings.",
        checks: [checkRun("build", "COMPLETED", "SUCCESS")],
        updatedAt: "2026-12-15T08:00:00Z",
      },
    ],
  });
  await mkdir(AGENT_BIN);
  await writeFile(join(AGENT_BIN, "claude"), "#!/bin/sh\nexit 1\n");
  await chmod(join(AGENT_BIN, "claude"), 0o755);
  await mkdir(GIT_BIN);
  await symlink(await realpath(GIT ?? ""), join(GIT_BIN, "git"));
  await mkdir(join(PR_HOME, "spacr"), { recursive: true });
  await cp(join(REPO, "mods/spacr"), join(PR_HOME, "mods/spacr"), { recursive: true });
  await writeFile(join(PR_HOME, "settings.json"), JSON.stringify({ ...LOOK, worktrees: { directory: TREES_LINK } }));
  // Every scope, so every pull request is listed; and no fetch, so the fork's branch is reached only through its pull request.
  await writeFile(
    join(PR_HOME, "spacr/config.json"),
    JSON.stringify({ version: 1, fetch: { interval_minutes: 0 }, pr: { default_scope: "all" } }),
  );
  for (const dir of PR_PATH.filter((each) => each !== STAND_IN_GH)) {
    assert.ok(!existsSync(join(dir, "gh")), `${dir} holds a gh, and the window for pull requests could run it instead of the stand-in.`);
  }
  for (const dir of PR_PATH.filter((each) => each !== WT_BIN)) {
    assert.ok(!existsSync(join(dir, "wt")), `${dir} holds a wt, and the window for pull requests could run it instead of the stand-in.`);
  }
  const executable = await succeed(
    ["plutil", "-extract", "CFBundleExecutable", "raw", "-o", "-", join(APP_BUNDLE, "Contents/Info.plist")],
    {},
  );
  const socket = join(PR_HOME, "herdr-app.sock");
  const before = await run(["herdr-app", "status"], PR_APP);
  assert.ok(
    before.code !== 0 && `${before.stdout}${before.stderr}`.includes(socket),
    `Expected no window at ${socket} yet, got:\n${before.stdout}${before.stderr}`,
  );

  /** @type {Record<string, string>} */
  const env = { ...PR_APP };
  for (const name of ["USER", "LOGNAME", "SHELL", "TMPDIR", "LANG"]) {
    const value = Bun.env[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  driven = PR_APP;
  // Started directly, not through `open`: an app that LaunchServices starts puts the person's login shell PATH, and
  // with it the real gh, before the PATH it is given. Like `open`, it gets nothing of the terminal this script runs in.
  const launched = Bun.spawn([join(APP_BUNDLE, "Contents/MacOS", executable.trim())], {
    env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  try {
    await until("the window for pull requests", async () => ((await run(["herdr-app", "status"], PR_APP)).code === 0 ? true : undefined));
    assert.notEqual(
      (await succeed(["ps", "-o", "ppid=", "-p", String(launched.pid)], {})).trim(),
      "1",
      "The window for pull requests was started by launchd, so it took the login shell's PATH.",
    );
    await app("do", "app.hide");
    const open = ["herdr-app", "do", "space.new", "--folder", folder];
    await until(`Herdr to open a space in ${folder}`, async () => ((await run(open, PR_APP)).code === 0 ? true : undefined));
    await space(`a space in ${folder}`, (candidate) => candidate.folder === folder && candidate.active);

    // From the repo itself: the head branch is fetched and follows the repo's remote, as `gh pr checkout` sets it up.
    await openSpacr("pr-01-reading.png");
    await calledGh(
      "spacr to read the pull requests with the stand-in gh, which no other gh may stand in for, as the account with the most access",
      0,
      "auth status --hostname github.com --json hosts",
      "as kim: pr list",
      "as kim: pr list",
      "as kim: pr list",
    );
    assert.deepEqual(
      (await ghCalls()).filter((call) => call.includes("viewerPermission")).sort(),
      ["as kim: repo view acme/spacr --json viewerPermission", "as lee: repo view acme/spacr --json viewerPermission"],
      "spacr did not ask GitHub once as each account which one to read as.",
    );
    // Mine is kim's own pull request, not lee's #6.
    await send("scope_next");
    await highlightPull(8);
    await send("scope_prev");
    const fetching = (await traced()).length;
    await highlightPull(6);
    await app("shot", join(SHOTS, "pr-02-pull-request.png"));
    await send("confirm");
    const same = join(TREES, "spacr", "feat-same");
    await shown(same);
    assert.equal(await settingsOf(folder, "feat/same"), "branch.feat/same.remote origin\nbranch.feat/same.merge refs/heads/feat/same\n");
    assert.equal(await git(same, "rev-parse", "HEAD"), await git(base, "rev-parse", "refs/pull/6/head"));
    const fetches = (await traced())
      .slice(fetching)
      .filter((event) => event.event === "start" && (event.argv ?? []).includes("fetch"))
      .map((event) => (event.argv ?? []).join(" "));
    assert.ok(fetches.length > 0, "spacr fetched nothing for the pull request.");
    for (const fetch of fetches) {
      assert.ok(
        fetch.includes("-c credential.https://github.com.helper= -c credential.https://github.com.helper=!f() {"),
        `git fetched without signing in as kim: ${fetch}`,
      );
    }
    await app("shot", join(SHOTS, "pr-03-created.png"));

    // From a fork that lets maintainers push: the pull request's ref is fetched, and the branch follows the fork.
    const reopened = (await ghCalls()).length;
    await openSpacr("pr-04-from-new-space.png");
    await highlightPull(7);
    await calledGh(
      "spacr, in a space whose folder its saved list does not know yet, to choose the account with the most access again",
      reopened,
      "auth status --hostname github.com --json hosts",
      "as kim: pr list",
      "as kim: pr list",
      "as kim: pr list",
    );
    assert.deepEqual(
      (await ghCalls())
        .slice(reopened)
        .filter((call) => call.includes("viewerPermission"))
        .sort(),
      ["as kim: repo view acme/spacr --json viewerPermission", "as lee: repo view acme/spacr --json viewerPermission"],
      "spacr did not ask GitHub once as each account which one to read as, from a space its saved list does not know.",
    );
    await app("shot", join(SHOTS, "pr-05-fork.png"));
    await send("confirm");
    const offline = join(TREES, "spacr", "offline");
    await shown(offline);
    assert.equal(
      await settingsOf(folder, "offline"),
      [
        "branch.offline.remote https://github.com/mkay/spacr.git",
        "branch.offline.pushremote https://github.com/mkay/spacr.git",
        "branch.offline.merge refs/heads/offline",
        "",
      ].join("\n"),
    );
    assert.equal(await git(offline, "rev-parse", "HEAD"), await git(base, "rev-parse", "refs/pull/7/head"));
    await app("shot", join(SHOTS, "pr-06-fork-created.png"));

    if (WT === null) {
      console.log("spacr end-to-end: worktrunk not run, as wt is not installed.");
    } else {
      await worktrunk(folder);
    }

    // Back in the repo's own space, whose saved list is found: pull requests read again at once are read as the account it remembers.
    await writeFile(
      join(PR_HOME, "spacr/config.json"),
      JSON.stringify({ version: 1, fetch: { interval_minutes: 0 }, pr: { default_scope: "all", refresh_minutes: 0.01 } }),
    );
    const repoSpace = await space(`the space in ${folder}`, (candidate) => candidate.folder === folder);
    await app("do", "space.select", "--id", repoSpace.id);
    await space(`the space in ${folder} to be shown`, (candidate) => candidate.id === repoSpace.id && candidate.active);
    const remembered = (await ghCalls()).length;
    await openSpacr("pr-07-remembered.png");
    await calledGh(
      "spacr to read the pull requests again as the account it remembers",
      remembered,
      "auth status --hostname github.com --json hosts",
      "as kim: pr list",
      "as kim: pr list",
      "as kim: pr list",
    );
    assert.deepEqual(
      (await ghCalls()).slice(remembered).filter((call) => call.includes("viewerPermission")),
      [],
      "spacr asked GitHub again which account to read as, though its saved list remembers one.",
    );
    await send("back");
    await closed();
    await gallery(folder);
    await projects();

    const kept = await readdir(join(PR_HOME, "data"), { recursive: true, withFileTypes: true });
    for (const file of [GIT_TRACE, GH_CALLS, ...kept.flatMap((entry) => (entry.isFile() ? [join(entry.parentPath, entry.name)] : []))]) {
      assert.ok(!(await readFile(file, "utf8")).includes("stand-in-token-for-"), `${file} holds a GitHub token.`);
    }
  } catch (error) {
    await run(["herdr-app", "shot", join(SHOTS, "pr-failed.png")], PR_APP);
    throw error;
  } finally {
    const quit = await run(["herdr-app", "do", "app.quit"], PR_APP);
    if (quit.code !== 0) {
      launched.kill();
    }
    await run(["hc", "server", "stop"], PR_APP);
    const ended = await Promise.race([launched.exited, Bun.sleep(DEADLINE_MS).then(() => "still running")]);
    if (ended === "still running") {
      console.error(`The window for pull requests did not quit within ${String(DEADLINE_MS / 1000)} s, so it was killed.`);
      launched.kill("SIGKILL");
      await launched.exited;
    }
    await cp(SHOTS, KEPT_SHOTS, { recursive: true });
  }
}

assert.match(ROOT, /^[\w./-]+$/, `The test folder ${ROOT} must be a plain path: it is written into shell lines.`);
assert.ok(HC !== null, "herdr-core must be on PATH as hc.");
assert.ok(GIT !== null, "git must be on PATH.");
for (const { HC_SESSION, XDG_STATE_HOME } of [HERE, THERE, PR_CORE]) {
  const socket = join(XDG_STATE_HOME, "herdr-core", HC_SESSION, `${HC_SESSION}.sock`);
  assert.ok(
    Buffer.byteLength(socket) <= SOCKET_PATH_LIMIT,
    `${socket} is too long for a socket (${String(SOCKET_PATH_LIMIT)} bytes at most). Set SPACR_E2E_ROOT to a shorter folder.`,
  );
}

assert.ok(
  ROOT.startsWith(`${join(REPO, ".tmp")}/`) || !existsSync(ROOT) || existsSync(OWNED),
  `${ROOT} exists and was not made by this script, so it will not be deleted. Set SPACR_E2E_ROOT to a folder that does not exist yet.`,
);
await rm(ROOT, { recursive: true, force: true });
await mkdir(SHOTS, { recursive: true });
await writeFile(OWNED, "");
await mkdir(TREES);
await symlink(TREES, TREES_LINK);
// A core starts programs with little of its own environment, but with this config folder; git reads the trace setting from it.
await mkdir(join(CONFIG, "git"), { recursive: true });
await writeFile(join(CONFIG, "git/config"), `[trace2]\n\teventTarget = ${GIT_TRACE}\n`);
// The files a clone has: `herdr-app check` writes its own files into the folder it checks, and they are not installed.
const shipped = (await git(REPO, "ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "mods/spacr"))
  .split("\0")
  .slice(0, -1);
for (const file of shipped) {
  await mkdir(dirname(join(HOME, file)), { recursive: true });
  await cp(join(REPO, file), join(HOME, file));
}
if (!INSTALL_ONLY && WT !== null) {
  assert.match(WT, /^[\w./-]+$/, `${WT} must be a plain path: it is written into a shell line.`);
  const gitVersion = (await succeed([GIT, "--version"], {})).trim();
  const [major = 0, minor = 0] = (/(\d+)\.(\d+)/.exec(gitVersion) ?? []).slice(1).map(Number);
  assert.ok(
    major > WT_GIT.major || (major === WT_GIT.major && minor >= WT_GIT.minor),
    `wt is installed, and worktrunk needs git ${String(WT_GIT.major)}.${String(WT_GIT.minor)}.0 or newer, but ${GIT} is ${gitVersion}. Put a newer git first on PATH.`,
  );
  const own = {
    HOME: WT_HOME,
    XDG_CONFIG_HOME: join(WT_HOME, ".config"),
    XDG_DATA_HOME: join(WT_HOME, ".local/share"),
    XDG_STATE_HOME: join(WT_HOME, ".local/state"),
    XDG_CACHE_HOME: join(WT_HOME, ".cache"),
    WORKTRUNK_CONFIG_PATH: join(WT_HOME, ".config/worktrunk/config.toml"),
    WORKTRUNK_SYSTEM_CONFIG_PATH: join(WT_HOME, "system.toml"),
    GIT_CONFIG_GLOBAL: join(CONFIG, "git/config"),
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  await mkdir(WT_BIN);
  await mkdir(WT_HOME);
  await writeFile(
    join(WT_BIN, "wt"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${WT_CALLS}'\nexec env ${Object.entries(own)
      .map(([name, value]) => `${name}='${value}'`)
      .join(" ")} '${WT}' "$@"\n`,
  );
  await chmod(join(WT_BIN, "wt"), 0o755);
}

const before = await run(["herdr-app", "status"], APP);
assert.ok(
  before.code !== 0 && `${before.stdout}${before.stderr}`.includes(SOCKET),
  `Expected no window at ${SOCKET} yet, got:\n${before.stdout}${before.stderr}`,
);

try {
  await installed(shipped);
  if (!INSTALL_ONLY) {
    await mkdir(join(HOME, "spacr"));
    // Without this the checkouts would go to the person's own ~/.herdr/worktrees.
    await writeFile(join(HOME, "settings.json"), JSON.stringify({ ...LOOK, worktrees: { directory: TREES_LINK } }));
    await writeFile(join(HOME, "spacr/config.json"), CONFIGURED);
    await manage("near", null);

    const via = join(ROOT, "via");
    await writeFile(
      via,
      `#!/bin/sh\nfor last; do :; done\n${Object.entries(THERE)
        .map(([name, value]) => `${name}='${value}'`)
        .join(" ")} exec sh -c "$last"\n`,
    );
    await chmod(via, 0o755);
    await succeed(["hc", "machine", "add", "--via", via, "--name", MACHINE], HERE);
    // Pull requests on a machine are not made here: its core runs programs with its own PATH, where the real gh comes
    // first. The integration suite makes them, with real git and the stand-in gh, there and through this computer.
    await manage("far", MACHINE);
    await switchRepos();
  }
} catch (error) {
  await run(["herdr-app", "shot", join(SHOTS, "failed.png")], APP);
  throw error;
} finally {
  await run(["herdr-app", "do", "app.quit"], APP);
  await run(["hc", "server", "stop"], HERE);
  await run(["hc", "server", "stop"], THERE);
  await cp(SHOTS, KEPT_SHOTS, { recursive: true });
}

if (INSTALL_ONLY) {
  console.log(`spacr install: passed. Its screenshot is in ${KEPT_SHOTS}`);
  process.exit(0);
}
await pullRequests();
await mkdir(OUT, { recursive: true });
for (const shot of (await readdir(SHOTS)).filter((each) => each.startsWith("m5-"))) {
  await cp(join(SHOTS, shot), join(OUT, shot));
}
console.log(`spacr end-to-end: passed. Screenshots are in ${KEPT_SHOTS}, and the m5 ones in ${OUT}`);
