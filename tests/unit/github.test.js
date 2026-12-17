import { expect, test } from "bun:test";
import {
  fetchAccount,
  isPullBranch,
  parseAccounts,
  parseDefaultBranch,
  parseGitHubUrl,
  parsePermission,
  parsePullDetails,
  parsePullHead,
  parsePullList,
  parseRemoteConfig,
  pickAccount,
  pullTracking,
  signInAs,
} from "../../mods/spacr/core/github.js";
import { checkRun, listed, statusContext, viewed } from "../support/gh.js";
import { GITHUB, NOW, PULLS, branch, pull } from "../support/samples.js";

const BASE = { owner: "acme", name: "app" };

test("a GitHub address is read over https, ssh and git's short ssh form; anything else is not on GitHub", () => {
  expect(parseGitHubUrl("https://github.com/acme/app.git")).toEqual({ owner: "acme", name: "app", ssh: false });
  expect(parseGitHubUrl("https://token@github.com/acme/app")).toEqual({ owner: "acme", name: "app", ssh: false });
  expect(parseGitHubUrl("git@github.com:acme/app.git")).toEqual({ owner: "acme", name: "app", ssh: true });
  expect(parseGitHubUrl("ssh://git@github.com:22/acme/app.git/")).toEqual({ owner: "acme", name: "app", ssh: true });
  expect(parseGitHubUrl("GIT@GitHub.com:Acme/my.app.git")).toEqual({ owner: "Acme", name: "my.app", ssh: true });
  for (const url of [
    "https://gitlab.com/acme/app.git",
    "git@github.company.com:acme/app.git",
    "/srv/git/app.git",
    "https://github.com/acme",
  ]) {
    expect(parseGitHubUrl(url)).toBeNull();
  }
});

test("the repo's GitHub remote is the one gh resolved, else upstream, github, origin, then the rest; and what each branch follows", () => {
  const config = [
    "remote.mine.url git@github.com:lee/app.git",
    "remote.origin.url https://github.com/lee/app.git",
    "remote.upstream.url https://github.com/acme/app.git",
    "remote.lab.url https://gitlab.com/acme/app.git",
    "branch.main.remote upstream",
    "branch.main.merge refs/heads/main",
    "branch.offline.remote git@github.com:mkay/app.git",
    "branch.offline.merge refs/heads/offline",
    "branch.half.remote origin",
    "",
  ].join("\n");
  const { github, tracking } = parseRemoteConfig(config);
  const remotes = {
    mine: "git@github.com:lee/app.git",
    origin: "https://github.com/lee/app.git",
    upstream: "https://github.com/acme/app.git",
    lab: "https://gitlab.com/acme/app.git",
  };
  expect(github).toEqual({ owner: "acme", name: "app", remote: "upstream", ssh: false, remotes });
  expect([...tracking]).toEqual([
    ["main", { remote: "upstream", merge: "refs/heads/main" }],
    ["offline", { remote: "git@github.com:mkay/app.git", merge: "refs/heads/offline" }],
  ]);
  expect(parseRemoteConfig(`${config}remote.mine.gh-resolved base\n`).github).toEqual({
    owner: "lee",
    name: "app",
    remote: "mine",
    ssh: true,
    remotes,
  });
  expect(parseRemoteConfig("remote.lab.url https://gitlab.com/acme/app.git\n").github).toBeNull();
  expect(parseRemoteConfig("")).toEqual({ github: null, tracking: new Map() });
});

test("a pull request list reads as gh 2.x prints it: newest first, with drafts, reviews and the sum of its checks", () => {
  const stdout = JSON.stringify([
    listed(
      { number: 7, title: "Older", head: "old", updatedAt: "2026-12-14T10:00:00Z", checks: [statusContext("ci/build", "SUCCESS")] },
      BASE,
    ),
    listed(
      {
        number: 9,
        title: "Newer",
        head: "offline",
        author: "mkay",
        owner: "mkay",
        canModify: true,
        draft: true,
        review: "CHANGES_REQUESTED",
        updatedAt: "2026-12-15T10:00:00Z",
        checks: [checkRun("build", "COMPLETED", "SUCCESS"), checkRun("e2e", "IN_PROGRESS", ""), checkRun("lint", "COMPLETED", "FAILURE")],
      },
      BASE,
    ),
    listed(
      {
        number: 8,
        title: "Waiting",
        head: "wait",
        review: "REVIEW_REQUIRED",
        updatedAt: "2026-12-13T10:00:00Z",
        checks: [checkRun("e2e", "QUEUED", "")],
      },
      BASE,
    ),
    listed(
      {
        number: 6,
        title: "Skipped",
        head: "skip",
        review: "APPROVED",
        updatedAt: "2026-12-12T10:00:00Z",
        checks: [checkRun("docs", "COMPLETED", "SKIPPED")],
      },
      BASE,
    ),
  ]);
  expect(parsePullList(stdout)).toEqual([
    {
      ...pull(9, "Newer", "offline", { author: "mkay", headOwner: "mkay", fork: true, maintainerCanModify: true, draft: true }),
      review: "changes",
      checks: "failed",
      updatedAt: Date.parse("2026-12-15T10:00:00Z"),
    },
    { ...pull(7, "Older", "old"), checks: "passed", updatedAt: Date.parse("2026-12-14T10:00:00Z") },
    { ...pull(8, "Waiting", "wait"), review: "required", checks: "running", updatedAt: Date.parse("2026-12-13T10:00:00Z") },
    { ...pull(6, "Skipped", "skip"), review: "approved", checks: null, updatedAt: Date.parse("2026-12-12T10:00:00Z") },
  ]);
  expect(parsePullList("[]")).toEqual([]);
});

test("what is not gh's pull request list reads as nothing at all, not as part of one", () => {
  const good = listed({ number: 7, title: "Good", head: "good" }, BASE);
  for (const stdout of ["", "nope", "{}", JSON.stringify([good, { ...good, number: "8" }]), JSON.stringify([good, null])]) {
    expect(parsePullList(stdout)).toBeNull();
  }
});

test("a pull request read on its own gives its head, from the repo or a fork, and a fork that is gone has no repo", () => {
  expect(parsePullHead(JSON.stringify(viewed({ number: 6, title: "Same", head: "feat/same" }, BASE)))).toEqual({
    number: 6,
    title: "Same",
    url: "https://github.com/acme/app/pull/6",
    author: "lee",
    head: "feat/same",
    headOwner: "acme",
    headRepo: "app",
    fork: false,
    maintainerCanModify: false,
    base: "main",
  });
  expect(parsePullHead(JSON.stringify(viewed({ number: 7, title: "Gone", head: "x", owner: "mkay", repo: null }, BASE)))).toMatchObject({
    headOwner: "mkay",
    headRepo: null,
    fork: true,
  });
  expect(parsePullHead("[]")).toBeNull();
});

test("details are the description and each check; the default branch is read from gh repo view", () => {
  const stdout = JSON.stringify({
    body: "## Why\n\nOffline.",
    statusCheckRollup: [checkRun("build", "COMPLETED", "TIMED_OUT"), statusContext("ci/lint", "PENDING"), { __typename: "Other" }],
  });
  expect(parsePullDetails(stdout)).toEqual({
    body: "## Why\n\nOffline.",
    checks: [
      { name: "build", state: "failed" },
      { name: "ci/lint", state: "running" },
    ],
  });
  expect(parsePullDetails(JSON.stringify({ body: null }))).toBeNull();
  expect(parseDefaultBranch(JSON.stringify({ defaultBranchRef: { name: "trunk" } }))).toBe("trunk");
  expect(parseDefaultBranch(JSON.stringify({ defaultBranchRef: { name: "" } }))).toBeNull();
});

test("a pull request's branch follows the repo's remote, the fork that lets maintainers push, or else the pull request's own ref", () => {
  const same = pull(6, "Same", "feat/same");
  const canPush = pull(7, "Fork", "offline", { headOwner: "mkay", fork: true, maintainerCanModify: true });
  const cannot = { ...canPush, maintainerCanModify: false };
  expect(pullTracking(same, GITHUB)).toEqual({ remote: "origin", merge: "refs/heads/feat/same", fork: false });
  expect(pullTracking(canPush, GITHUB)).toEqual({ remote: "git@github.com:mkay/app.git", merge: "refs/heads/offline", fork: true });
  expect(pullTracking(canPush, { ...GITHUB, ssh: false })).toMatchObject({ remote: "https://github.com/mkay/app.git" });
  expect(pullTracking(cannot, GITHUB)).toEqual({ remote: "origin", merge: "refs/pull/7/head", fork: false });
  expect(pullTracking({ ...canPush, headRepo: null }, GITHUB)).toEqual({ remote: "origin", merge: "refs/pull/7/head", fork: false });
});

test("a fork the clone has a remote for is followed through that remote by name, in gh's order of remotes, whether or not maintainers may push", () => {
  const withFork = { ...GITHUB, remotes: { ...GITHUB.remotes, theirs: "https://github.com/MKay/App.git" } };
  const canPush = pull(7, "Fork", "offline", { headOwner: "mkay", fork: true, maintainerCanModify: true });
  expect(pullTracking(canPush, withFork)).toEqual({ remote: "theirs", merge: "refs/heads/offline", fork: true });
  expect(pullTracking({ ...canPush, maintainerCanModify: false }, withFork)).toEqual({
    remote: "theirs",
    merge: "refs/heads/offline",
    fork: true,
  });
  const fork = "git@github.com:mkay/app.git";
  const several = { ...GITHUB, remotes: { theirs: fork, mkay: fork, origin: fork, github: fork, ...GITHUB.remotes } };
  expect(pullTracking(canPush, several)).toMatchObject({ remote: "github" });
  expect(pullTracking(canPush, { ...several, remotes: { ...several.remotes, upstream: fork } })).toMatchObject({ remote: "upstream" });
  expect(pullTracking(canPush, { ...GITHUB, remotes: { theirs: fork, mkay: fork } })).toMatchObject({ remote: "theirs" });
});

test("a branch holds a pull request when it follows it, or for one from the repo itself, when it has its name and follows nothing else", () => {
  const same = pull(6, "Same", "feat/same");
  const fork = pull(7, "Fork", "offline", { headOwner: "mkay", fork: true, maintainerCanModify: true });
  /** @param {import("../../mods/spacr/core/github.js").Tracking} tracking */
  const following = (tracking, name = "offline") => ({ ...branch(name, 1), tracking });
  expect(isPullBranch(same, GITHUB, branch("feat/same", 1))).toBe(true);
  expect(isPullBranch(same, GITHUB, branch("feat/same", 1, "origin"))).toBe(true);
  expect(isPullBranch(same, GITHUB, branch("feat/same", 1, "upstream"))).toBe(false);
  expect(isPullBranch(same, GITHUB, following({ remote: "origin", merge: "refs/heads/feat/same" }, "feat/same"))).toBe(true);
  expect(isPullBranch(same, GITHUB, following({ remote: "origin", merge: "refs/heads/other" }, "feat/same"))).toBe(false);
  expect(isPullBranch(fork, GITHUB, branch("offline", 1))).toBe(false);
  expect(
    isPullBranch(fork, GITHUB, following({ remote: "https://github.com/MKay/App.git", merge: "refs/heads/offline" }, "mkay/offline")),
  ).toBe(true);
  expect(isPullBranch(fork, GITHUB, following({ remote: "origin", merge: "refs/heads/offline" }))).toBe(false);
  const readOnly = { ...fork, maintainerCanModify: false };
  expect(isPullBranch(readOnly, GITHUB, following({ remote: "https://github.com/acme/app.git", merge: "refs/pull/7/head" }))).toBe(true);
});

test("in gh's fork layout, with origin the person's fork and upstream the repo, their own pull request pairs with the branch that follows origin", () => {
  /** @type {import("../../mods/spacr/core/github.js").GitHubRepo} */
  const layout = {
    owner: "acme",
    name: "app",
    remote: "upstream",
    ssh: false,
    remotes: { origin: "https://github.com/lee/app.git", upstream: "https://github.com/acme/app.git" },
  };
  const theirs = pull(5, "Mine", "feat/mine", { headOwner: "lee", fork: true, maintainerCanModify: true });
  expect(isPullBranch(theirs, layout, { ...branch("feat/mine", 1), tracking: { remote: "origin", merge: "refs/heads/feat/mine" } })).toBe(
    true,
  );
  expect(isPullBranch(theirs, layout, branch("feat/mine", 1, "origin"))).toBe(true);
  expect(isPullBranch(theirs, layout, branch("feat/mine", 1, "upstream"))).toBe(false);
  expect(isPullBranch(theirs, layout, branch("feat/mine", 1))).toBe(false);
  expect(isPullBranch(theirs, layout, { ...branch("feat/mine", 1), tracking: { remote: "upstream", merge: "refs/heads/feat/mine" } })).toBe(
    false,
  );
});

test("gh's accounts of github.com: the ones it can use, the active one, and whether a token from the environment is in charge", () => {
  /** @param {unknown[]} entries */
  const status = (entries) => JSON.stringify({ hosts: { "github.com": entries } });
  const lee = { login: "lee", state: "success", active: true, tokenSource: "keyring", host: "github.com" };
  const kim = { login: "kim", state: "success", active: false, tokenSource: "keyring", host: "github.com" };
  expect(parseAccounts(status([lee, kim, { ...kim, login: "old", state: "error" }]))).toEqual({
    usable: ["lee", "kim"],
    active: "lee",
    environment: false,
    timedOut: false,
  });
  expect(parseAccounts(status([{ ...lee, state: "refresh_expired" }, kim]))).toEqual({
    usable: ["kim"],
    active: null,
    environment: false,
    timedOut: false,
  });
  expect(parseAccounts(status([{ ...lee, tokenSource: "GH_TOKEN", state: "error" }, kim]))).toMatchObject({ environment: true });
  expect(parseAccounts(status([{ ...lee, tokenSource: "GITHUB_TOKEN" }]))).toMatchObject({ environment: true, usable: ["lee"] });
  expect(
    parseAccounts(
      status([
        { ...lee, state: "timeout" },
        { ...kim, state: "timeout" },
      ]),
    ),
  ).toMatchObject({ usable: [], timedOut: true });
  expect(parseAccounts(JSON.stringify({ hosts: {} }))).toEqual({ usable: [], active: null, environment: false, timedOut: false });
  for (const stdout of ["", "nope", "[]", JSON.stringify({ hosts: { "github.com": {} } }), status([{ login: "lee" }]), status([7])]) {
    expect(parseAccounts(stdout)).toBeNull();
  }
});

test("of the accounts, the one with the most access wins; of equals, the one that owns a remote of the clone, then the active one", () => {
  const forked = { ...GITHUB, remotes: { origin: "https://github.com/Kim/app.git", upstream: "git@github.com:acme/app.git" } };
  /** @param {[string, string | null][]} entries */
  const may = (entries) => new Map(entries);
  expect(
    pickAccount(
      may([
        ["lee", "READ"],
        ["kim", "WRITE"],
      ]),
      "lee",
      GITHUB,
    ),
  ).toBe("kim");
  expect(
    pickAccount(
      may([
        ["lee", "ADMIN"],
        ["kim", "MAINTAIN"],
      ]),
      "kim",
      GITHUB,
    ),
  ).toBe("lee");
  expect(
    pickAccount(
      may([
        ["lee", "READ"],
        ["kim", "TRIAGE"],
      ]),
      "lee",
      GITHUB,
    ),
  ).toBe("kim");
  expect(
    pickAccount(
      may([
        ["lee", "READ"],
        ["kim", "READ"],
      ]),
      "lee",
      forked,
    ),
  ).toBe("kim");
  expect(
    pickAccount(
      may([
        ["lee", "READ"],
        ["kim", "READ"],
      ]),
      "kim",
      GITHUB,
    ),
  ).toBe("kim");
  expect(
    pickAccount(
      may([
        ["lee", "READ"],
        ["kim", "READ"],
      ]),
      null,
      GITHUB,
    ),
  ).toBe("lee");
  expect(
    pickAccount(
      may([
        ["acme", "READ"],
        ["kim", "READ"],
      ]),
      "kim",
      GITHUB,
    ),
  ).toBe("acme");
  expect(
    pickAccount(
      may([
        ["lee", null],
        ["kim", "READ"],
      ]),
      "lee",
      GITHUB,
    ),
  ).toBe("kim");
  expect(
    pickAccount(
      may([
        ["lee", null],
        ["kim", null],
      ]),
      "lee",
      GITHUB,
    ),
  ).toBeNull();
  expect(parsePermission(JSON.stringify({ viewerPermission: "WRITE" }))).toBe("WRITE");
  expect(parsePermission(JSON.stringify({ viewerPermission: null }))).toBeNull();
  expect(parsePermission("nope")).toBeNull();
});

test("git signs in as the chosen account only to a remote written over https on github.com, and only where gh read them", () => {
  const remotes = { origin: "https://github.com/acme/app.git", mine: "git@github.com:lee/app.git", lab: "https://gitlab.com/acme/app.git" };
  expect(signInAs("kim", remotes, "origin")).toBe("kim");
  expect(signInAs(null, remotes, "origin")).toBeNull();
  expect(signInAs("kim", remotes, "mine")).toBeNull();
  expect(signInAs("kim", remotes, "lab")).toBeNull();
  expect(signInAs("kim", remotes, "HTTPS://GitHub.com/mkay/app")).toBe("kim");
  expect(signInAs("kim", remotes, "ssh://git@github.com/mkay/app.git")).toBeNull();
  expect(signInAs("kim", remotes, "http://github.com/mkay/app.git")).toBeNull();
  expect(signInAs("kim", remotes, "gone")).toBeNull();
  const asKim = { ...PULLS, account: "kim" };
  expect(fetchAccount(asKim, null)).toBe("kim");
  expect(fetchAccount({ ...asKim, via: "nas" }, "nas")).toBe("kim");
  expect(fetchAccount(asKim, "nas")).toBeNull();
  expect(fetchAccount(PULLS, null)).toBeNull();
  expect(fetchAccount({ status: "off", off: { reason: "not-github" }, readAt: NOW }, null)).toBeNull();
  expect(fetchAccount(null, null)).toBeNull();
});
