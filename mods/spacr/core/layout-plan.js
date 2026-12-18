import { outsideCheckout } from "./config.js";
import { fail, ok } from "./result.js";
import { fill, hasControlCharacter, oneLine, typedWord } from "./template.js";

/**
 * How a pane starts: with its shell only, with a line typed into its shell,
 * or as an agent the app starts there, with its first message.
 *
 * @typedef {{ kind: "shell" } | { kind: "typed", line: string } | { kind: "agent", argv: string[], task: string | null }} Start
 */

/**
 * @typedef {object} PanePlan
 * @property {string | null} name
 * @property {string | null} cwd  Its folder inside the checkout, filled in; null for the checkout itself.
 * @property {string} folder  Where it starts; only a tab's first pane is started there by the app, every other one by a typed `cd`.
 * @property {Start} start
 * @property {{ direction: "right" | "down", pane: PanePlan }[]} splits  In the order they are made.
 */

/** @typedef {{ name: string | null, pane: PanePlan }} TabPlan */

/** @typedef {{ name: string, origin: import("./config.js").Origin, tabs: [TabPlan, ...TabPlan[]] }} LayoutPlan */

/**
 * How an agent is started, as the app's program table says.
 *
 * @typedef {{ run: string[], installed: boolean }} Agent
 */

/**
 * Why a layout cannot be laid out for this space.
 *
 * @typedef {{ kind: "agent-unknown", agent: string, known: string[], machine: string | null }
 *   | { kind: "agent-missing", agent: string, machine: string | null }
 *   | { kind: "unsafe-value", origin: import("./config.js").Origin, place: string, value: string, problem: string }} LayoutProblem
 *   `unsafe-value`: the space's values filled in at `place`, a key path in the layout's file, give `value`, which would do something else.
 */

/**
 * @param {object} space
 * @param {{ name: string, main: string, machine: string | null }} space.repo
 * @param {import("./config.js").RuleSource} space.source
 * @param {string | null} space.branch  null for a checkout on no branch.
 * @param {string | null} space.base  What the branch is compared with or starts from; null when the repo does not say.
 * @param {string | null} space.worktree  The checkout's path; null when it is not known yet.
 * @param {import("./github.js").PullHead | null} space.pull  The pull request the branch holds.
 * @returns {import("./template.js").Values}  What a layout's text can use; a value that does not apply is empty.
 */
export function spaceValues({ repo, source, branch, base, worktree, pull }) {
  return {
    repo: repo.name,
    repo_path: repo.main,
    branch: branch ?? "",
    base: base ?? "",
    worktree,
    source,
    machine: repo.machine ?? "",
    "pr.number": pull === null ? "" : String(pull.number),
    "pr.title": pull?.title ?? "",
    "pr.url": pull?.url ?? "",
    "pr.author": pull?.author ?? "",
    "pr.head": pull?.head ?? "",
    "pr.base": pull?.base ?? "",
  };
}

/**
 * @param {string | null} machine
 * @param {string} folder  The project's folder as a full path.
 * @returns {import("./template.js").Values}  What a project's layout can use: its folder as the worktree, and its machine; a repo's values are empty.
 */
export function projectValues(machine, folder) {
  return {
    repo: "",
    repo_path: "",
    branch: "",
    base: "",
    worktree: folder,
    source: "",
    machine: machine ?? "",
    "pr.number": "",
    "pr.title": "",
    "pr.url": "",
    "pr.author": "",
    "pr.head": "",
    "pr.base": "",
  };
}

/**
 * @param {string} text
 * @param {import("./template.js").Values} values
 */
function plainly(text, values) {
  return fill(text, values, (value) => value);
}

/**
 * Turns a layout into what the app is asked for, with the space's values
 * filled in. The app starts a tab's first pane in a folder, and as an agent
 * with a first message when asked to; every other pane is a split, sent to
 * its folder by a typed `cd` and started by a typed line, an agent's first
 * message as its last word. Each value goes into a typed line as one shell
 * word, with each control character in it typed as a space. A prompt that is
 * empty once filled in sends no first message.
 *
 * @param {import("./config.js").NamedLayout} named
 * @param {import("./template.js").Values} values  A value that is null is not known yet: the text keeps `{{ name }}` for it.
 * @param {string | null} machine  The repo's machine.
 * @param {Map<string, Agent> | null} agents  By key; null when they are not known yet, and each agent's key stands for its command.
 * @returns {import("./result.js").Result<LayoutPlan, LayoutProblem>}
 */
export function planLayout({ name, origin, layout }, values, machine, agents) {
  const checkout = values.worktree ?? "{{ worktree }}";
  /**
   * @param {string} place
   * @param {string} value
   * @param {string} problem
   * @returns {import("./result.js").Result<never, LayoutProblem>}
   */
  const unsafe = (place, value, problem) => fail({ kind: "unsafe-value", origin, place, value, problem });

  /**
   * @param {import("./config.js").Pane} pane
   * @param {boolean} first
   * @returns {import("./result.js").Result<PanePlan, LayoutProblem>}
   */
  const planPane = (pane, first) => {
    const cwd = pane.cwd === null ? null : plainly(pane.cwd, values);
    if (cwd !== null && outsideCheckout(cwd)) {
      return unsafe(`${pane.place}.cwd`, cwd, "is a folder outside the checkout");
    }
    if (cwd !== null && hasControlCharacter(cwd)) {
      return unsafe(`${pane.place}.cwd`, cwd, "holds a control character, such as a line break");
    }
    const folder = cwd === null ? checkout : `${checkout}/${cwd}`;
    /** @type {string[] | null} */
    let argv = null;
    if (pane.run.kind === "agent") {
      const { agent } = pane.run;
      const known = agents?.get(agent);
      if (agents !== null && known === undefined) {
        return fail({ kind: "agent-unknown", agent, known: [...agents.keys()], machine });
      }
      if (known?.installed === false) {
        return fail({ kind: "agent-missing", agent, machine });
      }
      argv = [...(known?.run ?? [agent]), ...pane.run.args];
    }
    const prompt = pane.run.kind === "agent" && pane.run.prompt !== null ? plainly(pane.run.prompt, values) : "";
    const task = prompt.trim() === "" ? null : prompt;
    if (task?.startsWith("-") === true) {
      return unsafe(`${pane.place}.prompt`, task, 'starts with "-", so the agent would read its first message as an option');
    }
    /** @type {Start} */
    let start;
    if (first) {
      if (argv !== null) {
        start = { kind: "agent", argv, task };
      } else if (pane.run.kind === "command") {
        start = { kind: "typed", line: fill(pane.run.command, values, typedWord) };
      } else {
        start = { kind: "shell" };
      }
    } else {
      const go = `cd ${typedWord(folder)}`;
      const then =
        argv !== null
          ? [...argv, ...(task === null ? [] : [task])].map((word) => typedWord(word)).join(" ")
          : pane.run.kind === "command"
            ? fill(pane.run.command, values, typedWord)
            : null;
      start = { kind: "typed", line: then === null ? go : `${go} && ${then}` };
    }
    /** @type {PanePlan["splits"]} */
    const splits = [];
    for (const split of pane.splits) {
      const planned = planPane(split.pane, false);
      if (!planned.ok) {
        return planned;
      }
      splits.push({ direction: split.direction, pane: planned.value });
    }
    return ok({ name: pane.name === null ? null : fill(pane.name, values, oneLine), cwd, folder, start, splits });
  };

  /**
   * @param {import("./config.js").Tab} tab
   * @returns {import("./result.js").Result<TabPlan, LayoutProblem>}
   */
  const planTab = (tab) => {
    const pane = planPane(tab.pane, true);
    return pane.ok ? ok({ name: tab.name === null ? null : fill(tab.name, values, oneLine), pane: pane.value }) : pane;
  };
  const [firstTab, ...laterTabs] = layout.tabs;
  const first = planTab(firstTab);
  if (!first.ok) {
    return first;
  }
  /** @type {TabPlan[]} */
  const later = [];
  for (const tab of laterTabs) {
    const planned = planTab(tab);
    if (!planned.ok) {
      return planned;
    }
    later.push(planned.value);
  }
  return ok({ name, origin, tabs: [first.value, ...later] });
}

/**
 * @template {{ splits: { pane: P }[] }} P
 * @param {P} pane
 * @returns {P[]}  The pane and every pane split off it, in the order they are made.
 */
export function panesOf(pane) {
  return [pane, ...pane.splits.flatMap((split) => panesOf(split.pane))];
}
