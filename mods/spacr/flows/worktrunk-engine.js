import { fail, ok } from "../core/result.js";
import { parseHooks, parseSwitched, templateString } from "../core/worktrunk.js";
import { REAL_PATH, WORKTREE_TIMEOUT_MS } from "./git-engine.js";
import { git, succeeded } from "./host.js";

/**
 * Where each branch's checkout went when last worked out, by repo and branch.
 *
 * @type {Map<string, string>}
 */
const planned = new Map();

/**
 * Runs worktrunk's `wt` on the repo's machine, in its main checkout.
 *
 * @param {import("./host.js").FlowHost} host
 * @param {import("../core/git.js").Repo} repo
 * @param {string[]} args  After `wt -C <main>`.
 * @param {number} [timeout]  In milliseconds, for the commands that make or remove a checkout and run its hooks.
 * @returns {Promise<{ invocation: import("./host.js").Invocation, result: import("../core/result.js").Result<string, import("./host.js").Failure> }>}
 */
async function wt(host, repo, args, timeout) {
  const invocation = { program: "wt", args: ["-C", repo.main, ...args], machine: repo.machine };
  const outcome = await host.exec("wt", invocation.args, {
    cwd: repo.main,
    machine: repo.machine,
    ...(timeout === undefined ? {} : { timeout }),
  });
  return { invocation, result: succeeded(invocation, outcome) };
}

/**
 * worktrunk's `wt`, with its own folder for each checkout and its own hooks.
 * It is never given `--yes`: a command from the repo's own config runs only
 * once the person approved it in worktrunk, in a terminal, where worktrunk
 * shows the command. Without a terminal worktrunk refuses rather than asks.
 *
 * @type {import("./git-engine.js").Engine}
 */
export const worktrunkEngine = {
  async plannedPath(host, repo, branch, remembered) {
    const key = JSON.stringify([repo.machine, repo.main, branch]);
    const known = remembered ? planned.get(key) : undefined;
    if (known !== undefined) {
      return ok(known);
    }
    const { invocation, result } = await wt(host, repo, [
      "step",
      "eval",
      `{{ expected_worktree_path_of_branch(${templateString(branch)}) }}`,
    ]);
    if (!result.ok) {
      return result;
    }
    const path = result.value.replace(/\n$/, "");
    if (!path.startsWith("/") || path.includes("\n")) {
      return fail({ kind: "unreadable-output", invocation, stdout: result.value });
    }
    // worktrunk keeps the symlinks of its `worktree-path` in the path; git lists the checkout by its real one.
    const args = ["-c", REAL_PATH, "sh", path];
    const real = succeeded(
      { program: "sh", args, machine: repo.machine },
      await host.exec("sh", args, { cwd: null, machine: repo.machine }),
    );
    if (!real.ok) {
      return real;
    }
    planned.set(key, real.value);
    return ok(real.value);
  },

  async create(host, repo, { branch, newFrom, path: plan }) {
    const creating = newFrom === null ? [] : ["--create", "--base", newFrom];
    const { invocation, result } = await wt(host, repo, ["switch", ...creating, branch, "--no-cd", "--format=json"], WORKTREE_TIMEOUT_MS);
    if (!result.ok) {
      return result;
    }
    const switched = parseSwitched(result.value);
    if (switched === null) {
      return fail({ kind: "unreadable-output", invocation, stdout: result.value });
    }
    const top = await git(host, repo, switched, ["rev-parse", "--show-toplevel"]);
    if (!top.ok) {
      return top;
    }
    const path = top.value.replace(/\n$/, "");
    return path === plan ? ok({ path }) : fail({ kind: "checkout-elsewhere", planned: plan, path });
  },

  async remove(host, repo, { path }, force) {
    const args = ["remove", path, "--foreground", "--no-delete-branch", ...(force ? ["--force"] : []), "--format=json"];
    const { result } = await wt(host, repo, args, WORKTREE_TIMEOUT_MS);
    return result.ok ? ok(null) : result;
  },

  async hooks(host, repo, operation) {
    const { invocation, result } = await wt(host, repo, ["config", "approvals", "list", "--format=json"]);
    if (!result.ok) {
      return result;
    }
    const hooks = parseHooks(result.value, operation);
    return hooks === null ? fail({ kind: "unreadable-output", invocation, stdout: result.value }) : ok(hooks);
  },
};
