import { expect, test } from "bun:test";
import { planPull } from "../../mods/spacr/core/pull-plan.js";
import { GITHUB, pull } from "../support/samples.js";

const SAME = pull(6, "Same repo", "feat/same");
const CAN_PUSH = pull(7, "Fork", "offline", { headOwner: "mkay", fork: true, maintainerCanModify: true });
const CANNOT_PUSH = { ...CAN_PUSH, number: 8, maintainerCanModify: false };
const ON_DEFAULT = { ...CAN_PUSH, number: 9, head: "main" };
const WITH_FORK = { ...GITHUB, remotes: { ...GITHUB.remotes, mkay: "git@github.com:mkay/app.git" } };

/**
 * @param {Record<string, import("../../mods/spacr/core/github.js").Tracking | null>} branches  The local branches and what each follows.
 * @returns {(branch: string) => import("../../mods/spacr/core/github.js").Tracking | null | undefined}
 */
function local(branches = {}) {
  return (branch) => (Object.hasOwn(branches, branch) ? branches[branch] : undefined);
}

test("a pull request from the repo itself: its head branch is fetched to the remote's ref and gets a local branch that follows it", () => {
  expect(planPull(SAME, GITHUB, null, local())).toEqual({
    ok: true,
    value: {
      branch: "feat/same",
      exists: false,
      fetch: ["fetch", "origin", "+refs/heads/feat/same:refs/remotes/origin/feat/same", "--no-tags"],
      start: "refs/remotes/origin/feat/same",
      tracking: { remote: "origin", merge: "refs/heads/feat/same", fork: false },
    },
  });
});

test("a fork that lets maintainers push: the pull request's ref is fetched into its head branch, which follows the fork", () => {
  expect(planPull(CAN_PUSH, GITHUB, "main", local())).toEqual({
    ok: true,
    value: {
      branch: "offline",
      exists: false,
      fetch: ["fetch", "origin", "refs/pull/7/head:refs/heads/offline", "--no-tags"],
      start: null,
      tracking: { remote: "git@github.com:mkay/app.git", merge: "refs/heads/offline", fork: true },
    },
  });
});

test("a fork that does not: the branch follows the pull request's ref on the repo's remote", () => {
  expect(planPull(CANNOT_PUSH, GITHUB, "main", local())).toEqual({
    ok: true,
    value: {
      branch: "offline",
      exists: false,
      fetch: ["fetch", "origin", "refs/pull/8/head:refs/heads/offline", "--no-tags"],
      start: null,
      tracking: { remote: "origin", merge: "refs/pull/8/head", fork: false },
    },
  });
});

test("a fork whose head branch is the repo's default branch gets <owner>/<head branch>", () => {
  expect(planPull(ON_DEFAULT, GITHUB, "main", local())).toMatchObject({
    ok: true,
    value: {
      branch: "mkay/main",
      fetch: ["fetch", "origin", "refs/pull/9/head:refs/heads/mkay/main", "--no-tags"],
      tracking: { merge: "refs/heads/main" },
    },
  });
  expect(planPull(ON_DEFAULT, GITHUB, "trunk", local())).toMatchObject({ value: { branch: "main" } });
});

test("a fork the clone has a remote for: its head branch is fetched from that remote and followed by name, as gh does", () => {
  /** @type {import("../../mods/spacr/core/pull-plan.js").PullPlan} */
  const plan = {
    branch: "offline",
    exists: false,
    fetch: ["fetch", "mkay", "+refs/heads/offline:refs/remotes/mkay/offline", "--no-tags"],
    start: "refs/remotes/mkay/offline",
    tracking: { remote: "mkay", merge: "refs/heads/offline", fork: true },
  };
  expect(planPull(CAN_PUSH, WITH_FORK, "main", local())).toEqual({ ok: true, value: plan });
  expect(planPull(CANNOT_PUSH, WITH_FORK, "main", local())).toEqual({ ok: true, value: plan });
  expect(planPull(ON_DEFAULT, WITH_FORK, "main", local())).toMatchObject({ value: { branch: "main", start: "refs/remotes/mkay/main" } });
  expect(planPull(ON_DEFAULT, WITH_FORK, "main", local({ main: { remote: "origin", merge: "refs/heads/main" } }))).toMatchObject({
    value: { branch: "mkay/main", exists: false },
  });
  const byAddress = { remote: "https://github.com/mkay/app.git", merge: "refs/heads/offline" };
  expect(planPull(CAN_PUSH, WITH_FORK, "main", local({ offline: byAddress }))).toMatchObject({
    value: { branch: "offline", exists: true },
  });
});

test("a local branch of the name that follows something else is left alone, and <owner>/<head branch> is used", () => {
  expect(planPull(CAN_PUSH, GITHUB, "main", local({ offline: { remote: "origin", merge: "refs/heads/offline" } }))).toMatchObject({
    value: { branch: "mkay/offline", exists: false, fetch: ["fetch", "origin", "refs/pull/7/head:refs/heads/mkay/offline", "--no-tags"] },
  });
  expect(planPull(CAN_PUSH, GITHUB, "main", local({ offline: null }))).toMatchObject({ value: { branch: "mkay/offline" } });
  expect(planPull(SAME, GITHUB, null, local({ "feat/same": { remote: "origin", merge: "refs/heads/elsewhere" } }))).toMatchObject({
    value: { branch: "acme/feat/same", exists: false },
  });
});

test("a branch already set up for the pull request is used again, also when it was made over the other transport", () => {
  const https = { remote: "https://github.com/mkay/app.git", merge: "refs/heads/offline" };
  expect(planPull(CAN_PUSH, GITHUB, "main", local({ offline: https }))).toMatchObject({ value: { branch: "offline", exists: true } });
  expect(planPull(SAME, GITHUB, null, local({ "feat/same": null }))).toMatchObject({ value: { branch: "feat/same", exists: true } });
  const prefixed = { offline: null, "mkay/offline": https };
  expect(planPull(CAN_PUSH, GITHUB, "main", local(prefixed))).toMatchObject({ value: { branch: "mkay/offline", exists: true } });
  const byUrl = { remote: "git@github.com:acme/app.git", merge: "refs/pull/8/head" };
  expect(planPull(CANNOT_PUSH, GITHUB, "main", local({ offline: byUrl }))).toMatchObject({ value: { branch: "offline", exists: true } });
});

test("when every name is taken by a branch that follows something else, nothing is planned", () => {
  const taken = { remote: "origin", merge: "refs/heads/elsewhere" };
  expect(planPull(CAN_PUSH, GITHUB, "main", local({ offline: taken, "mkay/offline": taken }))).toEqual({
    ok: false,
    error: { kind: "branch-taken", names: ["offline", "mkay/offline"] },
  });
  expect(planPull(ON_DEFAULT, GITHUB, "main", local({ "mkay/main": taken }))).toEqual({
    ok: false,
    error: { kind: "branch-taken", names: ["mkay/main"] },
  });
});

test("a head branch git would read as an option or refuse as a name is never planned", () => {
  /** @type {[string, string][]} */
  const heads = [
    ["-M", 'it starts with "-"'],
    ["--upload-pack=x", 'it starts with "-"'],
    ["a..b", 'it contains ".."'],
  ];
  /** @type {[import("../../mods/spacr/core/github.js").PullHead, import("../../mods/spacr/core/github.js").GitHubRepo][]} */
  const cases = [
    [SAME, GITHUB],
    [CAN_PUSH, GITHUB],
    [CAN_PUSH, WITH_FORK],
  ];
  for (const [head, problem] of heads) {
    for (const [from, github] of cases) {
      expect(planPull({ ...from, head }, github, "main", local())).toEqual({
        ok: false,
        error: { kind: "bad-branch-name", name: head, problem },
      });
    }
  }
});
