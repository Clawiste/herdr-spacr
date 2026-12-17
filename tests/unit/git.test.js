import { expect, test } from "bun:test";
import { parseBranches, parseChanges, parseCommits, parseWorktrees } from "../../mods/spacr/core/git.js";

test("a repo lives in its main checkout and is named after that folder", () => {
  const stdout = "worktree /code/app\nHEAD 1111\nbranch refs/heads/main\n\nworktree /w/app/feat-x\nHEAD 2222\nbranch refs/heads/feat/x\n\n";
  expect(parseWorktrees(stdout)).toEqual({
    main: "/code/app",
    name: "app",
    checkouts: [
      { path: "/code/app", branch: "main", missing: false, locked: null },
      { path: "/w/app/feat-x", branch: "feat/x", missing: false, locked: null },
    ],
  });
});

test("a `.bare` repo is named after the project around it, any other bare repo after its folder", () => {
  expect(parseWorktrees("worktree /code/app/.bare\nbare\n\n")).toEqual({ main: "/code/app/.bare", name: "app", checkouts: [] });
  expect(parseWorktrees("worktree /code/app.git\nbare\n\n")).toEqual({ main: "/code/app.git", name: "app.git", checkouts: [] });
});

test("worktrees: branches, a detached HEAD, a locked one, one whose folder is gone, and not the bare repo", () => {
  const stdout = [
    "worktree /code/app/.bare\nbare\n",
    "worktree /w/app/main\nHEAD 1111\nbranch refs/heads/main\n",
    "worktree /w/app/pinned\nHEAD 3333\ndetached\n",
    "worktree /w/app/kept\nHEAD 5555\nbranch refs/heads/kept\nlocked on a usb disk\n",
    "worktree /w/app/shut\nHEAD 6666\nbranch refs/heads/shut\nlocked\n",
    "worktree /w/app/gone\nHEAD 4444\nbranch refs/heads/gone\nprunable gitdir file points to non-existent location\n",
  ].join("\n");
  expect(parseWorktrees(`${stdout}\n`)?.checkouts).toEqual([
    { path: "/w/app/main", branch: "main", missing: false, locked: null },
    { path: "/w/app/pinned", branch: null, missing: false, locked: null },
    { path: "/w/app/kept", branch: "kept", missing: false, locked: "on a usb disk" },
    { path: "/w/app/shut", branch: "shut", missing: false, locked: "" },
    { path: "/w/app/gone", branch: "gone", missing: true, locked: null },
  ]);
});

test("no output is no repo", () => {
  expect(parseWorktrees("")).toBeNull();
});

test("branches: local ones with how far they are from their upstream and what they follow, and remote ones that have no local copy", () => {
  const stdout = [
    "refs/heads/main\t1700000000\t\t\tAda",
    "refs/heads/feat/x\t1700000100\t[ahead 2, behind 1]\t\tGrace\tHopper",
    "refs/remotes/origin/HEAD\t1700000000\t\trefs/remotes/origin/main\tAda",
    "refs/remotes/origin/main\t1700000000\t\t\tAda",
    "refs/remotes/origin/paging\t1700000200\t\t\tLee",
    "refs/remotes/team/fork/wip\t1700000300\t\t\tKay",
  ].join("\n");
  const tracking = new Map([
    ["feat/x", { remote: "origin", merge: "refs/heads/feat/x" }],
    ["paging", { remote: "origin", merge: "refs/heads/paging" }],
  ]);
  expect(parseBranches(`${stdout}\n`, ["origin", "team/fork"], tracking)).toEqual({
    branches: [
      { name: "main", remote: null, committedAt: 1_700_000_000, author: "Ada", ahead: 0, behind: 0, tracking: null },
      {
        name: "feat/x",
        remote: null,
        committedAt: 1_700_000_100,
        author: "Grace\tHopper",
        ahead: 2,
        behind: 1,
        tracking: { remote: "origin", merge: "refs/heads/feat/x" },
      },
      { name: "paging", remote: "origin", committedAt: 1_700_000_200, author: "Lee", ahead: 0, behind: 0, tracking: null },
      { name: "wip", remote: "team/fork", committedAt: 1_700_000_300, author: "Kay", ahead: 0, behind: 0, tracking: null },
    ],
    defaultBranch: "main",
  });
});

test("the default branch is the remote one when there is no local branch of that name, and unknown without a remote HEAD", () => {
  const remoteOnly =
    "refs/heads/work\t1\t\t\tAda\nrefs/remotes/origin/HEAD\t1\t\trefs/remotes/origin/trunk\tAda\nrefs/remotes/origin/trunk\t1\t\t\tAda\n";
  expect(parseBranches(remoteOnly, ["origin"], new Map()).defaultBranch).toBe("origin/trunk");
  expect(parseBranches("refs/heads/work\t1\t\t\tAda\n", [], new Map())).toEqual({
    branches: [{ name: "work", remote: null, committedAt: 1, author: "Ada", ahead: 0, behind: 0, tracking: null }],
    defaultBranch: null,
  });
  expect(parseBranches("", [], new Map())).toEqual({ branches: [], defaultBranch: null });
});

test("changes count files git knows apart from files it does not", () => {
  expect(parseChanges(" M a.txt\nA  b.txt\n?? c.txt\n?? d.txt\n")).toEqual({ changed: 2, untracked: 2 });
  expect(parseChanges("")).toEqual({ changed: 0, untracked: 0 });
});

test("commits keep a subject that itself holds a tab", () => {
  expect(parseCommits("a1b2c3d\t1700000000\tfix\tthe tab\n9f8e7d6\t1700000100\tadd paging\n")).toEqual([
    { id: "a1b2c3d", committedAt: 1_700_000_000, subject: "fix\tthe tab" },
    { id: "9f8e7d6", committedAt: 1_700_000_100, subject: "add paging" },
  ]);
  expect(parseCommits("")).toEqual([]);
});
