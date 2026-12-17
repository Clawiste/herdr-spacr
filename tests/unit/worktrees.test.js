import { expect, test } from "bun:test";
import { checkoutPath, worktreesDirectory } from "../../mods/spacr/core/worktrees.js";

test("the worktrees directory is the app's setting, or the app's default", () => {
  expect(worktreesDirectory(null)).toEqual({ ok: true, value: "~/.herdr/worktrees" });
  expect(worktreesDirectory("{}")).toEqual({ ok: true, value: "~/.herdr/worktrees" });
  expect(worktreesDirectory('{ "worktrees": { "directory": "/srv/trees/" } }')).toEqual({ ok: true, value: "/srv/trees" });
});

test("a setting spacr cannot use is a failure with a fix, never a guess", () => {
  for (const text of ['{ "worktrees": { "directory": "trees" } }', '{ "worktrees": { "directory": 4 } }', "{ nope"]) {
    const result = worktreesDirectory(text);
    expect(result.ok).toBe(false);
  }
});

test("a checkout goes to <directory>/<repo>/<folder>, the folder named as the app's worktree dialog names it", () => {
  /** @param {string} branch */
  const folder = (branch) => checkoutPath("/srv/trees", "app", branch).slice("/srv/trees/app/".length);
  expect(folder("feat/login")).toBe("feat-login");
  expect(folder("feat/login/form")).toBe("feat-login-form");
  expect(folder("user@fix")).toBe("user-fix");
  expect(folder("fix#1")).toBe("fix-1");
  expect(folder("release_1.2-rc")).toBe("release_1.2-rc");
  expect(folder("@{wip}//x")).toBe("wip-x");
  expect(folder("café/naïve")).toBe("café-naïve");
});

test("a branch named only in symbols gets a folder from a hash of its name, so two of them do not share one", () => {
  expect(checkoutPath("/srv/trees", "app", "#")).toBe("/srv/trees/app/branch-260c9112");
  expect(checkoutPath("/srv/trees", "app", "+")).toBe("/srv/trees/app/branch-2e0c9daa");
});
