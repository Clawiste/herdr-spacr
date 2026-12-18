import { GITHUB_HELPER } from "../core/github.js";
import { fail, ok } from "../core/result.js";

/**
 * @typedef {{ kind: "exited", code: number, stdout: string, stderr: string }
 *   | { kind: "not-run", reason: "timeout" | "not-started" | "machine-needs-login" }
 *   | { kind: "not-run", reason: "machine-unreachable", why: string | null }} ExecOutcome
 *   `why` is the core's own account of what keeps it from the machine.
 */

/**
 * @typedef {object} Invocation
 * @property {string} program
 * @property {string[]} args
 * @property {string | null} machine  null for this computer.
 * @property {string} [account]  The GitHub account it ran as, when spacr chose one.
 */

/**
 * Why a step stopped.
 *
 * @typedef {{ kind: "program", invocation: Invocation, outcome: ExecOutcome }
 *   | { kind: "command-refused", name: string, args: Record<string, unknown>, detail: string }
 *   | { kind: "command-unseen", name: string, args: Record<string, unknown>, seconds: number }
 *   | { kind: "unreadable-file", path: string }
 *   | { kind: "unwritable-file", path: string }
 *   | { kind: "setting", problem: string, fix: string }
 *   | { kind: "missing-command", name: string, arg: string | null }
 *   | { kind: "agents-unread", machine: string | null }
 *   | { kind: "no-layout", name: string }
 *   | import("../core/layout-plan.js").LayoutProblem
 *   | { kind: "main-checkout" }
 *   | { kind: "unreadable-output", invocation: Invocation, stdout: string }
 *   | { kind: "branch-taken", names: string[] }
 *   | { kind: "bad-branch-name", name: string, problem: string }
 *   | { kind: "option-like-branch", name: string, remote: string | null }
 *   | { kind: "pull-diverged", branch: string, number: number }
 *   | { kind: "unapproved-hooks", machine: string | null, folder: string, hooks: import("../core/worktrunk.js").Hook[] }
 *   | { kind: "checkout-elsewhere", planned: string, path: string }
 *   | { kind: "stopped" }} Failure
 *   `missing-command`: this Herdr has no app command of that name, or the command takes no such argument; `arg` is null for the first.
 *   `agents-unread`: the app could not say which agents the machine has.
 *   `no-layout`: the layout the person picked is no longer in the config.
 *   `main-checkout`: the repo's main checkout was to be removed, which spacr never does.
 *   `unreadable-output`: the program exited with 0 but printed something spacr cannot read.
 *   `branch-taken`: every name a pull request's branch may take is a local branch that follows something else.
 *   `bad-branch-name`: a pull request's head branch is not a name git takes for a branch.
 *   `option-like-branch`: a branch to make a space for starts with "-", which git and worktrunk read as an option; `remote` is set when the branch is only there.
 *   `pull-diverged`: the local branch of a pull request has commits the pull request does not.
 *   `unapproved-hooks`: worktrunk would run commands from the repo in `folder` that the person has not approved; it runs none of them without.
 *   `checkout-elsewhere`: the engine made the checkout in another folder than the plan said, as its own config changed in between.
 *   `stopped`: the person stopped the work before this step.
 */

/**
 * A flow that stopped part-way.
 *
 * @template S
 * @typedef {object} StepFailure
 * @property {S} step  The step that stopped.
 * @property {S[]} done  The steps that finished before it; what they made stays.
 * @property {Failure} failure
 */

/**
 * What the flows need from the app. `main.js` passes the real one; the tests
 * pass a stand-in.
 *
 * @typedef {object} FlowHost
 * @property {(program: string, args: string[], options: { cwd: string | null, machine: string | null, timeout?: number }) => Promise<ExecOutcome>} exec
 *   Runs a program on a machine, with an argument list and no shell.
 * @property {(args: string[]) => Promise<ExecOutcome>} hc  Runs herdr-core's `hc`.
 * @property {(name: string) => Promise<import("../core/result.js").Result<string | null, Failure>>} readAppFile
 *   Reads a text file in the app's home folder; null when there is none.
 * @property {(name: string, text: string, expected: string | null) => Promise<import("../core/result.js").Result<null, Failure>>} writeAppFile
 *   Writes a text file in the app's home folder, only if it still holds `expected`; null expects no file.
 * @property {(path: string, machine: string | null) => Promise<import("../core/result.js").Result<string | null, Failure>>} readFile
 *   Reads a text file on a machine; null when there is none.
 * @property {(machine: string | null) => Promise<import("../core/result.js").Result<Map<string, import("../core/layout-plan.js").Agent>, Failure>>} agents
 *   The agents the app can start on a machine, by key.
 * @property {() => { name: string, args: { name: string }[] }[]} commands  The app's commands, with the arguments each takes.
 * @property {<T>(name: string, args: Record<string, unknown>, appeared: (now: import("../core/live.js").Live, before: import("../core/live.js").Live) => T | undefined) => Promise<import("../core/result.js").Result<T, Failure>>} command
 *   Runs an app command and resolves once `appeared` finds its effect in the
 *   app's live data. App commands return nothing, so this is how ids are learnt.
 * @property {() => import("../core/live.js").Live} live  The app's live data as it is now.
 */

/**
 * @param {Invocation} invocation
 * @param {ExecOutcome} outcome
 * @returns {import("../core/result.js").Result<string, Failure>}  The program's output when it ran and exited with 0.
 */
export function succeeded(invocation, outcome) {
  return outcome.kind === "exited" && outcome.code === 0 ? ok(outcome.stdout) : fail({ kind: "program", invocation, outcome });
}

/**
 * Runs a flow's steps one at a time: each is announced as it starts, none
 * starts once the person has stopped the flow, and a step that fails is
 * reported with the steps that finished before it.
 *
 * @template S
 * @param {(step: S, done: S[]) => void} onStep  Told each step as it starts, and the ones that finished before it.
 * @param {() => boolean} stopped  Asked before each step; true ends the flow there.
 * @param {S[]} [earlier]  Steps of the flow that finished before it was handed over, such as a plan the person approved.
 * @returns {<T>(step: S, work: () => Promise<import("../core/result.js").Result<T, Failure>>) => Promise<import("../core/result.js").Result<T, StepFailure<S>>>}
 */
export function stepRunner(onStep, stopped, earlier = []) {
  const done = [...earlier];
  return async (step, work) => {
    if (stopped()) {
      return fail({ step, done, failure: { kind: "stopped" } });
    }
    onStep(step, [...done]);
    const result = await work();
    if (!result.ok) {
      return fail({ step, done, failure: result.error });
    }
    done.push(step);
    return result;
  };
}

/**
 * Closes a space and waits until the programs in it have ended, as nothing
 * can take its folder away while they run.
 *
 * @param {FlowHost} host
 * @param {string} space
 * @returns {Promise<import("../core/result.js").Result<true, Failure>>}
 */
export function closeSpace(host, space) {
  return host.command("space.close", { id: space, confirmed: true }, (now, before) => {
    const tabs = before.spaces.find((candidate) => candidate.id === space)?.tabs ?? [];
    const ended = before.panes
      .filter((pane) => tabs.some((tab) => tab.id === pane.tab))
      .every((pane) => pane.terminal === null || !now.running.includes(pane.terminal));
    return ended && !now.spaces.some((candidate) => candidate.id === space) ? true : undefined;
  });
}

/** @type {Map<string | null, string>} */
const homes = new Map();
/** Runs git with the arguments after `$1`, with `$1` as the account the credential helper below signs in as. */
const GIT_AS_ACCOUNT = 'SPACR_GH_ACCOUNT=$1; export SPACR_GH_ACCOUNT; shift; exec git "$@"';
/** Hands git the account's token from gh; with none it tells git to quit, so neither the active account nor a prompt steps in. */
const ACCOUNT_HELPER =
  '!f() { GH_TOKEN=$(gh auth token --hostname github.com --user "$SPACR_GH_ACCOUNT") || { echo quit=1; exit 1; }; export GH_TOKEN; exec gh auth git-credential "$@"; }; f';
// The empty value drops every helper set before it, so the person's own never stores the account's token for github.com.
const SIGN_IN = ["-c", `${GITHUB_HELPER}=`, "-c", `${GITHUB_HELPER}=${ACCOUNT_HELPER}`];

/**
 * @param {FlowHost} host
 * @param {string | null} machine
 * @returns {Promise<import("../core/result.js").Result<string, Failure>>}  The person's home folder on that machine. It is asked for once per machine.
 *   An answer that is not a full path, as when `$HOME` there is empty, fails and is asked for again next time.
 */
export async function homeFolder(host, machine) {
  const known = homes.get(machine);
  if (known !== undefined) {
    return ok(known);
  }
  const args = ["-c", 'printf %s "$HOME"'];
  const home = succeeded({ program: "sh", args, machine }, await host.exec("sh", args, { cwd: null, machine }));
  if (!home.ok) {
    return home;
  }
  if (!home.value.startsWith("/")) {
    const where = machine ?? "this computer";
    return fail({
      kind: "setting",
      problem:
        home.value === ""
          ? `${where} gives no home folder: $HOME is empty for the programs Herdr runs there`
          : `${where} gives "${home.value}" as its home folder, which is not a full path`,
      fix: "set HOME to the home folder's full path where herdr-core runs on that machine, then try again",
    });
  }
  homes.set(machine, home.value);
  return home;
}

/**
 * Runs git on the repo's machine.
 *
 * @param {FlowHost} host
 * @param {{ machine: string | null }} repo
 * @param {string} cwd
 * @param {string[]} args
 * @param {number} [timeout]  In milliseconds, for the commands that move data.
 * @param {string | null} [account]  The GitHub account git signs in to https://github.com as, through gh; none to sign in as
 *   git would.
 * @returns {Promise<import("../core/result.js").Result<string, Failure>>}  What git printed when it exited with 0.
 */
export async function git(host, { machine }, cwd, args, timeout, account) {
  const options = { cwd, machine, ...(timeout === undefined ? {} : { timeout }) };
  return account === undefined || account === null
    ? succeeded({ program: "git", args, machine }, await host.exec("git", args, options))
    : succeeded(
        { program: "git", args, machine, account },
        await host.exec("sh", ["-c", GIT_AS_ACCOUNT, "sh", account, ...SIGN_IN, ...args], options),
      );
}
