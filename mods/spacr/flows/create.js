import { WORKTREES_ARGS, parseWorktrees } from "../core/git.js";
import { signInAs } from "../core/github.js";
import { panesOf, planLayout, projectValues, spaceValues } from "../core/layout-plan.js";
import { projectFolder, projectSpaces, spaceShowing, unknownMachine } from "../core/live.js";
import { fail, ok } from "../core/result.js";
import { pickLayout, ruleFacts } from "../core/rules.js";
import { approve, approved, readConfig } from "./config.js";
import { closeSpace, git, homeFolder, stepRunner, succeeded } from "./host.js";
import { preparePull, readPull } from "./pulls.js";

const FETCH_TIMEOUT_MS = 120_000;

/** @typedef {"plan" | "prepare" | "pull" | "checkout" | "space" | "layout" | "show"} Step */

/** @type {[Step, ...Step[]]}  The steps opening a project's space goes through, in order. */
export const PROJECT_STEPS = ["plan", "space", "layout", "show"];

/**
 * @typedef {object} CreateRequest
 * @property {import("../core/git.js").Repo} repo
 * @property {import("../core/home.js").Source} source
 * @property {import("../core/github.js").PullHead | null} pull  The pull request the branch holds, as the list shows it; a pull request source's own is read again.
 * @property {string | null} layout  The layout the person picked; null for the one the rules pick.
 * @property {boolean} repoFile  Whether the repo's .spacr.json is read; false when the person skipped it.
 * @property {string | null} replace  A space an earlier try of this create made and left half laid out; it is closed first.
 */

/**
 * Everything a create does, worked out before anything is done.
 *
 * @typedef {object} CreatePlan
 * @property {CreateRequest} request
 * @property {import("./pulls.js").PullSetup | null} pull  How a pull request's branch is set up.
 * @property {string | null} branch  null for a checkout on no branch.
 * @property {string} checkout  Where the checkout is, or is made.
 * @property {import("../core/worktrunk.js").Hook[]} hooks  The repo's own commands the engine runs while it makes the checkout, which the person approved.
 * @property {import("../core/layout-plan.js").LayoutPlan} layout
 * @property {import("./config.js").RepoFile | null} repoFile  The repo file the layout comes from; null when it comes from elsewhere.
 * @property {string[]} otherLayouts  The repo file's other layouts, which approving the file approves too.
 */

/**
 * @typedef {import("./host.js").StepFailure<Step> & { made: string | null }} CreateFailure
 *   `made`: the space this try made, if it made one.
 */

/** @typedef {{ pane: string, terminal: string }} MadePane */

/**
 * @param {import("../core/live.js").Live} now
 * @param {string} tab
 * @param {import("../core/live.js").Live | null} before  Panes that were already there do not count; null counts every pane.
 * @returns {MadePane | undefined}  The tab's first terminal pane that is new.
 */
function newPane(now, tab, before) {
  for (const { pane, terminal, tab: paneTab } of now.panes) {
    if (paneTab === tab && terminal !== null && before?.panes.some((known) => known.pane === pane) !== true) {
      return { pane, terminal };
    }
  }
  return undefined;
}

/**
 * @param {import("../core/layout-plan.js").TabPlan} tab
 * @param {string} nameKey  What the command calls the tab's name.
 * @returns {Record<string, unknown>}  The arguments that start the tab's first pane as its plan says.
 */
function tabArgs({ name, pane: { folder, start } }, nameKey) {
  return {
    folder,
    ...(name === null ? {} : { [nameKey]: name }),
    ...(start.kind === "agent" ? { argv: start.argv, ...(start.task === null ? {} : { task: start.task }) } : {}),
  };
}

/**
 * @param {import("../core/home.js").Source} source
 * @returns {[Step, ...Step[]]}  The steps a space made from that source goes through, in order.
 */
export function createSteps(source) {
  switch (source.kind) {
    case "checkout":
      return ["plan", "space", "layout", "show"];
    case "remote":
      return ["plan", "prepare", "checkout", "space", "layout", "show"];
    case "pull":
      return ["plan", "pull", "checkout", "space", "layout", "show"];
    case "branch":
    case "new":
      return ["plan", "checkout", "space", "layout", "show"];
  }
}

/**
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/layout-plan.js").LayoutPlan} layout
 * @param {string[]} spaceArgs  What `space.new` is given besides its first tab's own arguments.
 * @param {boolean} replaces  An earlier try's space is closed first.
 * @returns {import("../core/result.js").Result<null, import("./host.js").Failure>}  Whether this Herdr has the app commands, and the
 *   arguments, that making a space with the layout needs.
 */
function commandsFound(host, { tabs }, spaceArgs, replaces) {
  const [firstTab, ...laterTabs] = tabs;
  const panes = tabs.flatMap((tab) => panesOf(tab.pane));
  /** @type {Record<string, string[]>} */
  const needed = {
    "space.new": [...Object.keys(tabArgs(firstTab, "tab")), ...spaceArgs],
    "space.select": ["id"],
    "pane.focus": ["pane"],
  };
  if (laterTabs.length > 0) {
    needed["tab.new"] = ["space", "focus", ...laterTabs.flatMap((tab) => Object.keys(tabArgs(tab, "name")))];
  }
  if (panes.some((pane) => pane.splits.length > 0)) {
    needed["pane.split"] = ["direction", "pane"];
  }
  if (panes.some((pane) => pane.name !== null)) {
    needed["pane.rename"] = ["pane", "name"];
  }
  if (replaces) {
    needed["space.close"] = ["id", "confirmed"];
  }
  const commands = host.commands();
  for (const [name, args] of Object.entries(needed)) {
    const known = commands.find((command) => command.name === name);
    const missing = known === undefined ? null : args.find((arg) => !known.args.some((given) => given.name === arg));
    if (known === undefined || missing !== undefined) {
      return fail({ kind: "missing-command", name, arg: missing ?? null });
    }
  }
  return ok(null);
}

/**
 * Works out everything a create does, changing nothing: the config with the
 * repo's file, the branch and where its checkout goes, that the engine would
 * run no command of the repo's the person has not approved, the layout, each line
 * it types and each agent it starts with the space's values filled in, and
 * that this Herdr has the app commands and arguments those need. Whether
 * herdr-core's `hc` can `send` a typed line is not in the app's command
 * table, so it is not checked here.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("./git-engine.js").Engine} engine
 * @param {CreateRequest} request
 * @returns {Promise<import("../core/result.js").Result<CreatePlan, import("./host.js").Failure>>}
 */
async function planCreate(host, engine, request) {
  const { repo, source } = request;
  const { config, repoFile } = await readConfig(host, repo, request.repoFile);

  /** @type {import("./pulls.js").PullSetup | null} */
  let pull = null;
  /** @type {string | null} */
  let branch;
  /** @type {string} */
  let checkout;
  /** @type {import("../core/worktrunk.js").Hook[]} */
  let hooks = [];
  if (source.kind === "checkout") {
    branch = source.branch;
    checkout = source.path;
  } else {
    /** @type {string} */
    let named;
    if (source.kind === "pull") {
      const read = await readPull(host, repo, source);
      if (!read.ok) {
        return read;
      }
      pull = read.value;
      named = pull.plan.branch;
    } else {
      named = source.branch;
    }
    // A ref can be named like an option (`git update-ref`, a fetch); no engine is handed one.
    if (named.startsWith("-")) {
      return fail({ kind: "option-like-branch", name: named, remote: source.kind === "remote" ? source.remote : null });
    }
    branch = named;
    const listed = await git(host, repo, repo.main, WORKTREES_ARGS);
    if (!listed.ok) {
      return listed;
    }
    const there = parseWorktrees(listed.value)?.checkouts.find((known) => known.branch === named && !known.missing);
    if (there === undefined) {
      const planned = await engine.plannedPath(host, repo, named, false);
      if (!planned.ok) {
        return planned;
      }
      const found = await engine.hooks(host, repo, "create");
      if (!found.ok) {
        return found;
      }
      if (found.value.unapproved.length > 0) {
        return fail({ kind: "unapproved-hooks", machine: repo.machine, folder: repo.main, hooks: found.value.unapproved });
      }
      hooks = found.value.approved;
      checkout = planned.value;
    } else {
      checkout = there.path;
    }
  }

  const head = pull?.head ?? request.pull;
  const facts = ruleFacts(source, head, repo);
  const named = request.layout === null ? pickLayout(config, facts) : config.layouts.find((layout) => layout.name === request.layout);
  if (named === undefined) {
    return fail({ kind: "no-layout", name: request.layout ?? "" });
  }
  const startsAgents = named.layout.tabs.some((tab) => panesOf(tab.pane).some((pane) => pane.run.kind === "agent"));
  const agents = startsAgents ? await host.agents(repo.machine) : ok(new Map());
  if (!agents.ok) {
    return agents;
  }
  const base = source.kind === "new" ? source.base : (head?.base ?? repo.defaultBranch);
  const values = spaceValues({ repo, source: facts.source, branch, base, worktree: checkout, pull: head });
  const layout = planLayout(named, values, repo.machine, agents.value);
  if (!layout.ok) {
    return layout;
  }

  const commands = commandsFound(host, layout.value, ["machine", "focus"], request.replace !== null);
  if (!commands.ok) {
    return commands;
  }

  const fromRepo = named.origin === "repo";
  const others = config.layouts.filter((other) => other.origin === "repo" && other.name !== named.name).map((other) => other.name);
  return ok({
    request,
    pull,
    branch,
    checkout,
    hooks,
    layout: layout.value,
    repoFile: fromRepo ? repoFile : null,
    otherLayouts: fromRepo ? others : [],
  });
}

/**
 * Plans a space and, unless its layout comes from a repo file the person has
 * not approved as it is now, makes it.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("./git-engine.js").Engine} engine
 * @param {CreateRequest} request
 * @param {(step: Step, done: Step[], layout: string | null, hooks: import("../core/worktrunk.js").Hook[] | null) => void} onStep  Told each step as it starts, the ones that finished before it, and the layout's name and the repo's own commands the engine runs once the plan has them.
 * @param {() => boolean} stopped  Asked before each step; true ends the work there.
 * @returns {Promise<import("../core/result.js").Result<CreatePlan | null, CreateFailure>>}  The plan when it waits for the person's approval; null once the space is made.
 */
export async function createSpace(host, engine, request, onStep, stopped) {
  const planning = stepRunner((/** @type {Step} */ step, /** @type {Step[]} */ done) => {
    onStep(step, done, null, null);
  }, stopped);
  const planned = await planning("plan", () => planCreate(host, engine, request));
  if (!planned.ok) {
    return fail({ ...planned.error, made: null });
  }
  const { repoFile } = planned.value;
  if (repoFile !== null && !approved(repoFile)) {
    return stopped() ? fail({ step: "plan", done: [], failure: { kind: "stopped" }, made: null }) : ok(planned.value);
  }
  const made = await makeSpace(host, engine, planned.value, onStep, stopped);
  return made.ok ? ok(null) : made;
}

/**
 * Remembers that the person approved the repo file the plan's layout comes
 * from, as it was read for the plan, and makes the space.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("./git-engine.js").Engine} engine
 * @param {CreatePlan} plan
 * @param {(step: Step, done: Step[], layout: string | null, hooks: import("../core/worktrunk.js").Hook[] | null) => void} onStep  Told each step as it starts, the ones that finished before it, the layout's name, and the repo's own commands the engine runs.
 * @param {() => boolean} stopped  Asked before each step; true ends the work there.
 * @param {number} now  In milliseconds.
 * @returns {Promise<import("../core/result.js").Result<null, CreateFailure>>}
 */
export async function makeApproved(host, engine, plan, onStep, stopped, now) {
  const file = plan.repoFile === null ? ok(null) : await approve(host, plan.repoFile, now);
  return file.ok
    ? makeSpace(host, engine, { ...plan, repoFile: file.value }, onStep, stopped)
    : fail({ step: "plan", done: [], failure: file.error, made: null });
}

/**
 * Opens a project's space, laid out as its layout says, and shows it: checks
 * that its folder is there, then makes the space in it, named after the
 * project. A space already made in the folder is shown as it is instead.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/config.js").Project} project
 * @param {string | null} replace  A space an earlier try made and left half laid out; it is closed first.
 * @param {(step: Step, done: Step[]) => void} onStep  Told each step as it starts, and the ones that finished before it.
 * @param {() => boolean} stopped  Asked before each step; true ends the work there.
 * @returns {Promise<import("../core/result.js").Result<null, CreateFailure>>}
 */
export async function openProject(host, project, replace, onStep, stopped) {
  const { machine } = project;
  const run = stepRunner(onStep, stopped);
  const planned = await run("plan", async () => {
    if (machine !== null && !host.live().machines.some((each) => each.name === machine)) {
      return fail({
        kind: "setting",
        problem: unknownMachine(machine),
        fix: `connect it in Herdr, or change ${project.place}.machine in config.json`,
      });
    }
    const home = await homeFolder(host, machine);
    if (!home.ok) {
      return home;
    }
    const folder = projectFolder(project.folder, home.value);
    const args = ["-c", 'test -d "$1"', "sh", folder];
    const tested = await host.exec("sh", args, { cwd: null, machine });
    // Exit 1 is test's "not a folder"; a machine that cannot run it at all fails as the program.
    if (tested.kind === "exited" && tested.code === 1) {
      return fail({
        kind: "setting",
        problem: `${project.folder} is not a folder on ${machine ?? "this computer"}`,
        fix: `make the folder, or change ${project.place}.folder in config.json, then try again`,
      });
    }
    const there = succeeded({ program: "sh", args, machine }, tested);
    if (!there.ok) {
      return there;
    }
    const startsAgents = project.layout.layout.tabs.some((tab) => panesOf(tab.pane).some((pane) => pane.run.kind === "agent"));
    const agents = startsAgents ? await host.agents(machine) : ok(new Map());
    if (!agents.ok) {
      return agents;
    }
    const layout = planLayout(project.layout, projectValues(machine, folder), machine, agents.value);
    if (!layout.ok) {
      return layout;
    }
    const commands = commandsFound(host, layout.value, ["name", "machine", "focus"], replace !== null);
    return commands.ok ? ok({ home: home.value, layout: layout.value }) : commands;
  });
  if (!planned.ok) {
    return fail({ ...planned.error, made: null });
  }
  const { home, layout } = planned.value;
  return layOut(host, layout, run, {
    machine,
    name: project.name,
    home,
    replace,
    existing: (live) => projectSpaces(live, project, home)?.[0],
  });
}

/**
 * Makes the space a plan describes and shows it: fetches the branch when it
 * is only on a remote, sets up a pull request's branch, makes its checkout,
 * and lays the space out. The app has no "apply a layout" call and its
 * commands return nothing, so the layout is built one command at a time and
 * each new id is read from the app's live data.
 *
 * It can be run again after it stopped half-way: a checkout that is already
 * there is used, and a space that already shows it is gone to as it is.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("./git-engine.js").Engine} engine
 * @param {CreatePlan} plan
 * @param {(step: Step, done: Step[], layout: string | null, hooks: import("../core/worktrunk.js").Hook[] | null) => void} onStep  Told each step as it starts, the ones that finished before it, the layout's name, and the repo's own commands the engine runs.
 * @param {() => boolean} stopped  Asked before each step; true ends the work there.
 * @returns {Promise<import("../core/result.js").Result<null, CreateFailure>>}
 */
async function makeSpace(host, engine, plan, onStep, stopped) {
  const { request, pull, branch, layout } = plan;
  const { repo, source, replace } = request;
  const run = stepRunner(
    (/** @type {Step} */ step, /** @type {Step[]} */ done) => {
      onStep(step, done, layout.name, plan.hooks);
    },
    stopped,
    ["plan"],
  );
  /**
   * @template T
   * @param {import("../core/result.js").Result<T, import("./host.js").StepFailure<Step>>} result
   * @returns {import("../core/result.js").Result<T, CreateFailure>}
   */
  const withMade = (result) => (result.ok ? result : fail({ ...result.error, made: replace }));

  if (source.kind === "remote") {
    const { remote, account } = source;
    const prepared = await run("prepare", async () => {
      const tracking = `refs/remotes/${remote}/${source.branch}`;
      const fetched = await git(
        host,
        repo,
        repo.main,
        ["fetch", remote, `+refs/heads/${source.branch}:${tracking}`],
        FETCH_TIMEOUT_MS,
        repo.github === null ? null : signInAs(account, repo.github.remotes, remote),
      );
      if (!fetched.ok) {
        return fetched;
      }
      const args = ["show-ref", "--verify", "--quiet", `refs/heads/${source.branch}`];
      const known = await host.exec("git", args, { cwd: repo.main, machine: repo.machine });
      // Exit 1 is git's "no such ref": only then is the local branch still to be made.
      return known.kind === "exited" && known.code === 1
        ? git(host, repo, repo.main, ["branch", "--track", source.branch, tracking])
        : succeeded({ program: "git", args, machine: repo.machine }, known);
    });
    if (!prepared.ok) {
      return withMade(prepared);
    }
  }
  if (pull !== null) {
    const prepared = await run("pull", () => preparePull(host, repo, pull));
    if (!prepared.ok) {
      return withMade(prepared);
    }
  }

  /** @type {import("../core/result.js").Result<{ path: string }, import("./host.js").StepFailure<Step>>} */
  let placed = ok({ path: plan.checkout });
  if (source.kind !== "checkout" && branch !== null) {
    placed = await run("checkout", async () => {
      const listed = await git(host, repo, repo.main, WORKTREES_ARGS);
      if (!listed.ok) {
        return listed;
      }
      const there = parseWorktrees(listed.value)?.checkouts.find((known) => known.branch === branch && !known.missing);
      return there === undefined
        ? engine.create(host, repo, { branch, newFrom: source.kind === "new" ? source.base : null, path: plan.checkout })
        : ok({ path: there.path });
    });
    if (!placed.ok) {
      return withMade(placed);
    }
  }
  const checkouts = [...repo.checkouts.map(({ path }) => path), placed.value.path];
  return layOut(host, layout, run, {
    machine: repo.machine,
    name: null,
    home: null,
    replace,
    existing: (live) => spaceShowing(live, repo.machine, checkouts, placed.value.path),
  });
}

/**
 * Makes a space laid out as planned and shows it. A space that already shows
 * what it is for is shown as it is instead, unless it is the half-made space
 * of an earlier try, which is closed and made again.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/layout-plan.js").LayoutPlan} layout
 * @param {ReturnType<typeof stepRunner<Step>>} run  Runs the steps from "space" on.
 * @param {object} space
 * @param {string | null} space.machine
 * @param {string | null} space.name  null for the one the app gives it.
 * @param {string | null} space.home  The home folder on the machine, which a space made there may give as its folder by giving none;
 *   null when there is no need to know it.
 * @param {string | null} space.replace  The half-made space of an earlier try.
 * @param {(live: import("../core/live.js").Live) => import("../core/live.js").LiveSpace | undefined} space.existing  The space that
 *   already shows what the space is for, if one does.
 * @returns {Promise<import("../core/result.js").Result<null, CreateFailure>>}
 */
async function layOut(host, layout, run, { machine, name, home, replace, existing }) {
  /** @type {string | null} */
  let made = replace;
  /**
   * @template T
   * @param {import("../core/result.js").Result<T, import("./host.js").StepFailure<Step>>} result
   * @returns {import("../core/result.js").Result<T, CreateFailure>}
   */
  const withMade = (result) => (result.ok ? result : fail({ ...result.error, made }));
  /** @param {string} id */
  const select = (id) =>
    host.command("space.select", { id }, (now) => now.spaces.find((candidate) => candidate.id === id && candidate.active));

  const replaced = replace !== null && host.live().spaces.some((space) => space.id === replace);
  if (!replaced) {
    made = null;
  }
  const showing = replaced ? undefined : existing(host.live());
  if (showing !== undefined) {
    const went = await run("show", () => select(showing.id));
    return went.ok ? ok(null) : fail({ ...went.error, made });
  }

  const [firstTab, ...laterTabs] = layout.tabs;
  const space = await run("space", async () => {
    if (replace !== null && replaced) {
      const closed = await closeSpace(host, replace);
      if (!closed.ok) {
        return closed;
      }
      made = null;
    }
    const args = { ...tabArgs(firstTab, "tab"), ...(name === null ? {} : { name }), machine: machine ?? "", focus: false };
    return host.command("space.new", args, (now, before) => {
      const opened = now.spaces.find(
        (candidate) =>
          candidate.machine === machine &&
          (candidate.folder === "" ? home : candidate.folder) === firstTab.pane.folder &&
          !before.spaces.some((known) => known.id === candidate.id),
      );
      const tab = opened?.tabs[0];
      const pane = tab === undefined ? undefined : newPane(now, tab.id, null);
      return opened === undefined || tab === undefined || pane === undefined ? undefined : { id: opened.id, tab: tab.id, pane };
    });
  });
  if (!space.ok) {
    return withMade(space);
  }
  made = space.value.id;

  const laid = await run("layout", async () => {
    const tabs = [{ id: space.value.tab, plan: firstTab, pane: space.value.pane }];
    for (const plan of laterTabs) {
      const tab = await host.command("tab.new", { ...tabArgs(plan, "name"), space: space.value.id, focus: false }, (now, before) => {
        const known = before.spaces.find((candidate) => candidate.id === space.value.id)?.tabs ?? [];
        const added = now.spaces
          .find((candidate) => candidate.id === space.value.id)
          ?.tabs.find((candidate) => !known.some((old) => old.id === candidate.id));
        const pane = added === undefined ? undefined : newPane(now, added.id, null);
        return added === undefined || pane === undefined ? undefined : { id: added.id, pane };
      });
      if (!tab.ok) {
        return tab;
      }
      tabs.push({ id: tab.value.id, plan, pane: tab.value.pane });
    }

    /** @type {{ plan: import("../core/layout-plan.js").PanePlan, made: MadePane }[]} */
    const panes = [];
    /**
     * @param {string} tab
     * @param {import("../core/layout-plan.js").PanePlan} plan
     * @param {MadePane} pane
     * @returns {Promise<import("../core/result.js").Result<null, import("./host.js").Failure>>}
     */
    const splitOff = async (tab, plan, pane) => {
      panes.push({ plan, made: pane });
      for (const split of plan.splits) {
        const added = await host.command("pane.split", { direction: split.direction, pane: pane.pane }, (now, before) =>
          newPane(now, tab, before),
        );
        if (!added.ok) {
          return added;
        }
        const further = await splitOff(tab, split.pane, added.value);
        if (!further.ok) {
          return further;
        }
      }
      return ok(null);
    };
    for (const tab of tabs) {
      const split = await splitOff(tab.id, tab.plan.pane, tab.pane);
      if (!split.ok) {
        return split;
      }
    }

    for (const { plan, made: pane } of panes) {
      if (plan.name !== null) {
        const { name } = plan;
        const renamed = await host.command("pane.rename", { pane: pane.pane, name }, (now) =>
          now.panes.find((candidate) => candidate.pane === pane.pane && candidate.name === name),
        );
        if (!renamed.ok) {
          return renamed;
        }
      }
      if (plan.start.kind === "typed") {
        const args = ["send", pane.terminal, plan.start.line];
        const typed = succeeded({ program: "hc", args, machine: null }, await host.hc(args));
        if (!typed.ok) {
          return typed;
        }
      }
    }
    return ok(space.value);
  });
  if (!laid.ok) {
    return withMade(laid);
  }

  const shown = await run("show", async () => {
    const selected = await select(laid.value.id);
    if (!selected.ok) {
      return selected;
    }
    const { pane } = laid.value.pane;
    return host.command("pane.focus", { pane }, (now) => now.panes.find((candidate) => candidate.pane === pane && candidate.focused));
  });
  return shown.ok ? ok(null) : fail({ ...shown.error, made: null });
}
