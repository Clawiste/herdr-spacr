import { expect, test } from "bun:test";
import { parseConfig } from "../../mods/spacr/core/config.js";
import { panesOf, planLayout, spaceValues } from "../../mods/spacr/core/layout-plan.js";

const AGENTS = new Map([
  ["claude", { run: ["claude", "--verbose"], installed: true }],
  ["codex", { run: ["codex"], installed: false }],
]);

/**
 * @param {unknown} layout
 * @returns {import("../../mods/spacr/core/config.js").NamedLayout}
 */
function layoutOf(layout) {
  const { config, problems } = parseConfig(JSON.stringify({ layouts: { test: layout } }));
  const found = config.layouts.find(({ name }) => name === "test");
  if (problems.length > 0 || found === undefined) {
    throw new Error(JSON.stringify(problems));
  }
  return found;
}

/** @param {Partial<Parameters<typeof spaceValues>[0]>} space */
function valuesOf(space = {}) {
  return spaceValues({
    repo: { name: "app", main: "/w/app", machine: null },
    source: "branch",
    branch: "feat-x",
    base: "main",
    worktree: "/w/app/feat-x",
    pull: null,
    ...space,
  });
}

test("a tab's first pane is started in its folder by the app; every other pane is sent there by a typed cd", () => {
  const plan = planLayout(
    layoutOf({
      tabs: [
        {
          name: "code {{ branch }}",
          panes: [
            { name: "edit", command: "nvim ." },
            { name: "web", cwd: "web", split: "right", command: "make dev" },
            { split: "down", of: "edit" },
          ],
        },
        { panes: [{ cwd: "api" }] },
      ],
    }),
    valuesOf(),
    null,
    AGENTS,
  );
  expect(plan).toEqual({
    ok: true,
    value: {
      name: "test",
      origin: "user",
      tabs: [
        {
          name: "code feat-x",
          pane: {
            name: "edit",
            cwd: null,
            folder: "/w/app/feat-x",
            start: { kind: "typed", line: "nvim ." },
            splits: [
              {
                direction: "right",
                pane: {
                  name: "web",
                  cwd: "web",
                  folder: "/w/app/feat-x/web",
                  start: { kind: "typed", line: "cd '/w/app/feat-x/web' && make dev" },
                  splits: [],
                },
              },
              {
                direction: "down",
                pane: { name: null, cwd: null, folder: "/w/app/feat-x", start: { kind: "typed", line: "cd '/w/app/feat-x'" }, splits: [] },
              },
            ],
          },
        },
        { name: null, pane: { name: null, cwd: "api", folder: "/w/app/feat-x/api", start: { kind: "shell" }, splits: [] } },
      ],
    },
  });
});

test("panes are made depth first: a pane, then everything split off it, then the pane's next split", () => {
  const plan = planLayout(
    layoutOf({
      tabs: [
        {
          panes: [
            { name: "a" },
            { name: "b", split: "right" },
            { name: "c", split: "down", of: "a" },
            { name: "d", split: "down", of: "b" },
          ],
        },
      ],
    }),
    valuesOf(),
    null,
    AGENTS,
  );
  expect(plan.ok && panesOf(plan.value.tabs[0].pane).map(({ name }) => name)).toEqual(["a", "b", "d", "c"]);
});

test("an agent can be in any pane: in a tab's first it is started by the app with its first message, elsewhere typed with it as one last word", () => {
  const plan = planLayout(
    layoutOf({
      tabs: [
        {
          panes: [
            { agent: "claude", args: ["--model", "opus"], prompt: "Review #{{ pr.number }}: {{ pr.title }}" },
            { split: "right", agent: "claude", args: ["--resume"] },
            { split: "down", agent: "claude", prompt: "Check {{ pr.title }}" },
          ],
        },
      ],
    }),
    valuesOf({ source: "pr", pull: pullTitled("Fix it's $HOME\nnow") }),
    null,
    AGENTS,
  );
  expect(plan.ok && plan.value.tabs[0].pane.start).toEqual({
    kind: "agent",
    argv: ["claude", "--verbose", "--model", "opus"],
    task: "Review #7: Fix it's $HOME\nnow",
  });
  expect(
    plan.ok &&
      panesOf(plan.value.tabs[0].pane)
        .slice(1)
        .map(({ start }) => start),
  ).toEqual([
    { kind: "typed", line: "cd '/w/app/feat-x' && 'claude' '--verbose' '--resume'" },
    { kind: "typed", line: "cd '/w/app/feat-x' && 'claude' '--verbose' 'Check Fix it'\\''s $HOME now'" },
  ]);
});

test("an agent's first message that starts with - once filled in is refused in any pane, naming the pane and the value", () => {
  const prompted = { agent: "claude", prompt: "{{ pr.title }}" };
  for (const panes of [[prompted], [{}, { ...prompted, split: "right" }]]) {
    const plan = planLayout(layoutOf({ tabs: [{ panes }] }), valuesOf({ pull: pullTitled("--help") }), null, AGENTS);
    expect(plan).toEqual({
      ok: false,
      error: {
        kind: "unsafe-value",
        origin: "user",
        place: `layouts.test.tabs[0].panes[${String(panes.length - 1)}].prompt`,
        value: "--help",
        problem: 'starts with "-", so the agent would read its first message as an option',
      },
    });
  }
});

test("a first message that is empty once filled in is not sent at all", () => {
  const plan = planLayout(
    layoutOf({
      tabs: [
        {
          panes: [
            { agent: "claude", prompt: "{{ pr.title }}" },
            { split: "right", agent: "claude", prompt: " {{ pr.title }}" },
          ],
        },
      ],
    }),
    valuesOf(),
    null,
    AGENTS,
  );
  expect(plan.ok && plan.value.tabs[0].pane.start).toEqual({ kind: "agent", argv: ["claude", "--verbose"], task: null });
  expect(plan.ok && plan.value.tabs[0].pane.splits[0]?.pane.start).toEqual({
    kind: "typed",
    line: "cd '/w/app/feat-x' && 'claude' '--verbose'",
  });
});

test("a folder that leaves the checkout, or holds a control character, once filled in is refused", () => {
  const layout = layoutOf({ tabs: [{ panes: [{}, { split: "right", cwd: "{{ pr.head }}" }] }] });
  for (const [head, problem] of /** @type {const} */ ([
    ["../../etc", "is a folder outside the checkout"],
    ["a\nb", "holds a control character, such as a line break"],
  ])) {
    expect(planLayout(layout, valuesOf({ pull: { ...pullTitled("t"), head } }), null, AGENTS)).toEqual({
      ok: false,
      error: { kind: "unsafe-value", origin: "user", place: "layouts.test.tabs[0].panes[1].cwd", value: head, problem },
    });
  }
});

test("an agent Herdr doesn't know, or that is not installed there, can't be laid out", () => {
  expect(planLayout(layoutOf({ tabs: [{ panes: [{ agent: "aider" }] }] }), valuesOf(), "nas", AGENTS)).toEqual({
    ok: false,
    error: { kind: "agent-unknown", agent: "aider", known: ["claude", "codex"], machine: "nas" },
  });
  expect(planLayout(layoutOf({ tabs: [{ panes: [{}, { split: "down", agent: "codex" }] }] }), valuesOf(), "nas", AGENTS)).toEqual({
    ok: false,
    error: { kind: "agent-missing", agent: "codex", machine: "nas" },
  });
});

test("before the agents are known each stands for its own command, and a value not known yet stays as it is written", () => {
  const plan = planLayout(
    layoutOf({ tabs: [{ panes: [{ agent: "claude" }, { split: "down", cwd: "web", command: "cd {{ worktree }}" }] }] }),
    valuesOf({ worktree: null }),
    null,
    null,
  );
  expect(plan.ok && plan.value.tabs[0].pane).toEqual({
    name: null,
    cwd: null,
    folder: "{{ worktree }}",
    start: { kind: "agent", argv: ["claude"], task: null },
    splits: [
      {
        direction: "down",
        pane: {
          name: null,
          cwd: "web",
          folder: "{{ worktree }}/web",
          start: { kind: "typed", line: "cd '{{ worktree }}/web' && cd {{ worktree }}" },
          splits: [],
        },
      },
    ],
  });
});

test("each value goes into a typed line as one shell word, with control characters typed as spaces", () => {
  const plan = planLayout(
    layoutOf({ tabs: [{ name: "{{ pr.title }}", panes: [{ name: "{{ pr.title }}", command: "echo {{ pr.title }}" }] }] }),
    valuesOf({ pull: pullTitled("'; rm -rf ~; '\n$(whoami)`id`\u0015\\") }),
    null,
    AGENTS,
  );
  expect(plan.ok && plan.value.tabs[0]).toEqual({
    name: "'; rm -rf ~; ' $(whoami)`id` \\",
    pane: {
      name: "'; rm -rf ~; ' $(whoami)`id` \\",
      cwd: null,
      folder: "/w/app/feat-x",
      start: { kind: "typed", line: "echo ''\\''; rm -rf ~; '\\'' $(whoami)`id` '\\\\''" },
      splits: [],
    },
  });
});

test("the space's values: a pull request's are empty on a branch, and this computer is an empty machine", () => {
  expect(valuesOf({ source: "new", branch: null, base: null })).toEqual({
    repo: "app",
    repo_path: "/w/app",
    branch: "",
    base: "",
    worktree: "/w/app/feat-x",
    source: "new",
    machine: "",
    "pr.number": "",
    "pr.title": "",
    "pr.url": "",
    "pr.author": "",
    "pr.head": "",
    "pr.base": "",
  });
});

/**
 * @param {string} title
 * @returns {import("../../mods/spacr/core/github.js").PullHead}
 */
function pullTitled(title) {
  return {
    number: 7,
    title,
    url: "https://github.com/o/app/pull/7",
    author: "lee",
    head: "feat-x",
    headOwner: "o",
    headRepo: "app",
    fork: false,
    maintainerCanModify: true,
    base: "main",
  };
}
