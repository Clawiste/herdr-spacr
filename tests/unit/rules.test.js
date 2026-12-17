import { expect, test } from "bun:test";
import { parseConfig } from "../../mods/spacr/core/config.js";
import { globMatches, pickLayout, ruleFacts } from "../../mods/spacr/core/rules.js";

const LAYOUTS = { dev: { tabs: [{ panes: [{}] }] }, review: { tabs: [{ panes: [{}] }] }, start: { tabs: [{ panes: [{}] }] } };

/**
 * @param {unknown[]} userRules
 * @param {unknown[] | null} repoRules
 */
function configWith(userRules, repoRules = null) {
  const { config, problems } = parseConfig(
    JSON.stringify({ layouts: LAYOUTS, rules: userRules }),
    repoRules === null ? null : JSON.stringify({ rules: repoRules }),
  );
  expect(problems).toEqual([]);
  return config;
}

/** @param {Partial<import("../../mods/spacr/core/rules.js").RuleFacts>} facts */
function factsOf(facts) {
  return { source: /** @type {const} */ ("branch"), repo: "ai-rss", branch: "feat/paging", machine: null, ...facts };
}

test("* stands for any run of characters and ? for any one; everything else is itself", () => {
  expect(globMatches("feat/*", "feat/paging")).toBe(true);
  expect(globMatches("feat/*", "fix/paging")).toBe(false);
  expect(globMatches("*", "")).toBe(true);
  expect(globMatches("a*b*c", "a-x-b-y-c")).toBe(true);
  expect(globMatches("a*b*c", "a-x-c-y-b")).toBe(false);
  expect(globMatches("v?", "v1")).toBe(true);
  expect(globMatches("v?", "v10")).toBe(false);
  expect(globMatches("[ab]", "a")).toBe(false);
  expect(globMatches("ai-*", "ai-rss")).toBe(true);
});

test("the first rule that matches picks the layout; with none, the default", () => {
  const config = configWith([
    { layout: "review", source: "pr" },
    { layout: "start", source: "new" },
    { layout: "dev", branch: "feat/*" },
  ]);
  expect(pickLayout(config, factsOf({ source: "pr" })).name).toBe("review");
  expect(pickLayout(config, factsOf({ source: "new" })).name).toBe("start");
  expect(pickLayout(config, factsOf({ source: "branch" })).name).toBe("dev");
  expect(pickLayout(config, factsOf({ source: "branch", branch: "main" })).name).toBe("default");
  expect(pickLayout(config, factsOf({ source: "branch", branch: null })).name).toBe("default");
});

test("a rule can be held to a repo and a machine; an empty machine is this computer", () => {
  const config = configWith([
    { layout: "review", repo: "ai-*", machine: "nas" },
    { layout: "dev", machine: "" },
  ]);
  expect(pickLayout(config, factsOf({ machine: "nas" })).name).toBe("review");
  expect(pickLayout(config, factsOf({ machine: "nas", repo: "dotfiles" })).name).toBe("default");
  expect(pickLayout(config, factsOf({ machine: null })).name).toBe("dev");
});

test("a space is matched as a pull request when it is one or its branch holds one, and then by its head branch", () => {
  const repo = { name: "ai-rss", machine: "nas" };
  /** @type {import("../../mods/spacr/core/github.js").PullHead} */
  const pull = {
    number: 7,
    title: "Paging",
    url: "https://github.com/o/ai-rss/pull/7",
    author: "lee",
    head: "feat/paging",
    headOwner: "lee",
    headRepo: "ai-rss",
    fork: true,
    maintainerCanModify: false,
    base: "main",
  };
  const github = { owner: "o", name: "ai-rss", remote: "origin", ssh: false, remotes: {} };
  expect(ruleFacts({ kind: "pull", number: 7, github, via: null, account: null }, pull, repo)).toEqual({
    source: "pr",
    repo: "ai-rss",
    branch: "feat/paging",
    machine: "nas",
  });
  expect(ruleFacts({ kind: "pull", number: 7, github, via: null, account: null }, null, repo)).toMatchObject({
    source: "pr",
    branch: null,
  });
  expect(ruleFacts({ kind: "checkout", path: "/w/7", branch: "pr-7" }, pull, repo)).toMatchObject({ source: "pr", branch: "feat/paging" });
  expect(ruleFacts({ kind: "remote", remote: "origin", branch: "x", account: null }, null, repo)).toMatchObject({
    source: "branch",
    branch: "x",
  });
  expect(ruleFacts({ kind: "new", branch: "topic", base: "main" }, null, repo)).toMatchObject({ source: "new", branch: "topic" });
});

test("the repo's rules are asked before the person's", () => {
  const config = configWith([{ layout: "dev", source: "pr" }], [{ layout: "review", source: "pr" }]);
  expect(pickLayout(config, factsOf({ source: "pr" }))).toMatchObject({ name: "review" });
  expect(pickLayout(configWith([{ layout: "dev", source: "pr" }]), factsOf({ source: "pr" })).name).toBe("dev");
});
