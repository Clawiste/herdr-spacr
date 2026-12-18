import { expect, test } from "bun:test";
import { REPO_FILE_LIMIT, parseConfig } from "../../mods/spacr/core/config.js";

// cspell:ignore reveiw wirte

/** @param {unknown} layouts */
function parseLayouts(layouts) {
  return parseConfig(JSON.stringify({ version: 1, layouts }));
}

/** @param {import("../../mods/spacr/core/config.js").ConfigProblem[]} problems */
function placed(problems) {
  return problems.map(({ place, problem }) => `${place}: ${problem}`);
}

test("no file gives the built-in settings: one layout of one plain pane, the repo's default base, a fetch every 5 minutes, 5 rows each", () => {
  expect(parseConfig(null)).toEqual({
    config: {
      layouts: [
        {
          name: "default",
          origin: "built-in",
          layout: {
            description: null,
            tabs: [
              {
                name: null,
                pane: { name: null, cwd: null, run: { kind: "shell" }, splits: [], place: "layouts.default.tabs[0].panes[0]" },
              },
            ],
          },
        },
      ],
      rules: [{ layout: "default", source: null, repo: null, branch: null, machine: null, origin: "built-in" }],
      engine: "git",
      roots: [],
      rootDepth: 3,
      machineRoots: {},
      projects: [],
      newBranchBase: null,
      ownNewBranchBase: null,
      fetchIntervalMinutes: 5,
      branchRows: 5,
      pullRows: 5,
      pullScope: "auto",
      pullLimit: 100,
      pullRefreshMinutes: 2,
    },
    problems: [],
  });
});

test("the pull request scope, limit, refresh and row cap can be set", () => {
  const text = JSON.stringify({ list: { pr_rows: 8 }, pr: { default_scope: "all", limit: 30, refresh_minutes: 0 } });
  expect(parseConfig(text)).toEqual({
    config: { ...parseConfig(null).config, pullRows: 8, pullScope: "all", pullLimit: 30, pullRefreshMinutes: 0 },
    problems: [],
  });
});

test("pull request settings that cannot be used are reported with their fix", () => {
  const text = JSON.stringify({ list: { pr_rows: 0 }, pr: { default_scope: "mine!", limit: 2.5, refresh_minutes: "2", per_page: 1 } });
  const { config, problems } = parseConfig(text);
  expect(config).toEqual(parseConfig(null).config);
  expect(placed(problems)).toEqual([
    "list.pr_rows: must be a whole number, 1 or more",
    "pr.per_page: is not a key spacr knows",
    'pr.default_scope: must be "auto", "mine", "review" or "all"',
    "pr.limit: must be a whole number, 1 or more",
    "pr.refresh_minutes: must be a number of minutes, 0 or more",
  ]);
  expect(parseConfig(JSON.stringify({ pr: [] })).problems).toEqual([
    {
      file: "user",
      place: "pr",
      problem: "must be an object",
      fix: 'write "pr": { "default_scope": …, "limit": …, "refresh_minutes": … }, or remove it',
    },
  ]);
});

test("the base of new branches, the fetch interval and the row cap can be set", () => {
  const text = JSON.stringify({ new_branch: { base: "develop" }, fetch: { interval_minutes: 0 }, list: { branch_rows: 12 } });
  expect(parseConfig(text)).toMatchObject({ config: { newBranchBase: "develop", fetchIntervalMinutes: 0, branchRows: 12 }, problems: [] });
  expect(parseConfig(JSON.stringify({ new_branch: { base: "default" } })).config.newBranchBase).toBeNull();
});

test("a setting that cannot be used is reported with its fix, and the built-in value stays", () => {
  const text = JSON.stringify({ new_branch: { base: "" }, fetch: { interval_minutes: -1, often: true }, list: { branch_rows: 0.5 } });
  const { config, problems } = parseConfig(text);
  expect(config).toEqual(parseConfig(null).config);
  expect(placed(problems)).toEqual([
    'new_branch.base: must be "default" or the name of a branch',
    "fetch.often: is not a key spacr knows",
    "fetch.interval_minutes: must be a number of minutes, 0 or more",
    "list.branch_rows: must be a whole number, 1 or more",
  ]);
  expect(problems.every(({ fix }) => fix !== "")).toBe(true);
  expect(placed(parseConfig(JSON.stringify({ list: 5 })).problems)).toEqual(["list: must be an object"]);
});

test("each pane holds the panes split off it, in the order they are split", () => {
  const { config, problems } = parseLayouts({
    default: {
      tabs: [
        {
          name: "code",
          panes: [
            { name: "edit", command: "nvim ." },
            { name: "web", cwd: "web", split: "right" },
            { split: "down", of: "edit", command: "make dev" },
          ],
        },
        { panes: [{ cwd: "api" }] },
      ],
    },
  });
  expect(problems).toEqual([]);
  expect(config.layouts).toEqual([
    {
      name: "default",
      origin: "user",
      layout: {
        description: null,
        tabs: [
          {
            name: "code",
            pane: {
              name: "edit",
              cwd: null,
              run: { kind: "command", command: "nvim ." },
              place: "layouts.default.tabs[0].panes[0]",
              splits: [
                {
                  direction: "right",
                  pane: { name: "web", cwd: "web", run: { kind: "shell" }, splits: [], place: "layouts.default.tabs[0].panes[1]" },
                },
                {
                  direction: "down",
                  pane: {
                    name: null,
                    cwd: null,
                    run: { kind: "command", command: "make dev" },
                    splits: [],
                    place: "layouts.default.tabs[0].panes[2]",
                  },
                },
              ],
            },
          },
          { name: null, pane: { name: null, cwd: "api", run: { kind: "shell" }, splits: [], place: "layouts.default.tabs[1].panes[0]" } },
        ],
      },
    },
  ]);
});

test("a split with no `of` splits the pane before it", () => {
  const { config } = parseLayouts({
    default: { tabs: [{ panes: [{ name: "a" }, { name: "b", split: "right" }, { name: "c", split: "down" }] }] },
  });
  const [{ layout }] = config.layouts;
  const [{ pane }] = layout.tabs;
  expect(pane.splits.map((split) => split.pane.name)).toEqual(["b"]);
  expect(pane.splits[0]?.pane.splits.map((split) => split.pane.name)).toEqual(["c"]);
});

test("each problem names its file, its place in the file and a fix, and the bad layout is skipped", () => {
  const { config, problems } = parseLayouts({
    default: {
      tabs: [
        {
          panes: [
            { split: "right" },
            { split: "left" },
            { split: "down", of: "nobody" },
            { split: "down", cwd: "../out" },
            { colour: 1, split: "right" },
          ],
        },
      ],
    },
  });
  expect(config).toEqual(parseConfig(null).config);
  expect(placed(problems)).toEqual([
    "layouts.default.tabs[0].panes[0].split: is not allowed on a tab's first pane",
    'layouts.default.tabs[0].panes[1].split: must be "right" or "down" on every pane after a tab\'s first',
    'layouts.default.tabs[0].panes[2].of: names no earlier pane in this tab ("nobody")',
    "layouts.default.tabs[0].panes[3].cwd: must be a folder inside the checkout",
    "layouts.default.tabs[0].panes[4].colour: is not a key spacr knows",
  ]);
  expect(problems.every(({ file, fix }) => file === "user" && fix !== "")).toBe(true);
});

test("`of` must name exactly one earlier pane", () => {
  const { problems } = parseLayouts({
    default: { tabs: [{ panes: [{ name: "a" }, { name: "a", split: "right" }, { split: "down", of: "a" }] }] },
  });
  expect(problems.map(({ problem }) => problem)).toEqual(['names more than one earlier pane in this tab ("a")']);
});

test("a folder may not lead out of the checkout, however it is written", () => {
  for (const cwd of ["/etc", "~/x", "..", "web/../../x"]) {
    const { problems } = parseLayouts({ default: { tabs: [{ panes: [{ cwd }] }] } });
    expect(placed(problems)).toEqual(["layouts.default.tabs[0].panes[0].cwd: must be a folder inside the checkout"]);
  }
  expect(parseLayouts({ default: { tabs: [{ panes: [{ cwd: "web/..x" }] }] } }).problems).toEqual([]);
});

test("an agent pane names the agent, its extra words and its first message, in any pane", () => {
  const { config, problems } = parseLayouts({
    review: {
      description: "Claude reviews",
      tabs: [{ panes: [{ agent: "claude", args: ["--model", "opus"], prompt: "Review {{ pr.title }}" }] }],
    },
    pair: { tabs: [{ panes: [{}, { split: "right", agent: "claude", prompt: "hi" }] }] },
  });
  expect(problems).toEqual([]);
  expect(config.layouts[2]?.layout.tabs[0].pane.splits[0]?.pane.run).toEqual({ kind: "agent", agent: "claude", args: [], prompt: "hi" });
  expect(config.layouts[1]).toEqual({
    name: "review",
    origin: "user",
    layout: {
      description: "Claude reviews",
      tabs: [
        {
          name: null,
          pane: {
            name: null,
            cwd: null,
            run: { kind: "agent", agent: "claude", args: ["--model", "opus"], prompt: "Review {{ pr.title }}" },
            splits: [],
            place: "layouts.review.tabs[0].panes[0]",
          },
        },
      ],
    },
  });
});

test("what an agent pane can't be is reported by place, with its fix", () => {
  const { problems } = parseLayouts({
    b: { tabs: [{ panes: [{ agent: "claude", prompt: "-p everything" }] }] },
    c: { tabs: [{ panes: [{ agent: "claude", args: ["--model", "{{ branch }}"] }] }] },
    d: { tabs: [{ panes: [{ agent: "claude", args: "--model opus" }] }] },
    e: { tabs: [{ panes: [{ agent: "claude", args: ["--a\nb"] }] }] },
    f: { tabs: [{ panes: [{ agent: "claude", command: "make" }] }] },
    g: { tabs: [{ panes: [{ prompt: "hi" }] }] },
  });
  expect(placed(problems)).toEqual([
    'layouts.b.tabs[0].panes[0].prompt: starts with "-", so the agent would read it as an option',
    "layouts.c.tabs[0].panes[0].args[1]: cannot use the space's values",
    "layouts.d.tabs[0].panes[0].args: must be a list of words",
    "layouts.e.tabs[0].panes[0].args: must be a list of words",
    'layouts.f.tabs[0].panes[0].agent: cannot be used with "command" in one pane',
    'layouts.g.tabs[0].panes[0].prompt: is only for a pane with an "agent"',
  ]);
  expect(problems.find(({ place }) => place.endsWith("args[1]"))?.fix).toBe(
    "write the argument as it is; only a pane's name, folder, command and prompt can use {{ … }}",
  );
});

test("a template may use only the values spacr fills in, and no text holds a control character", () => {
  const { problems } = parseLayouts({
    a: { tabs: [{ panes: [{ command: "echo {{ nope }}" }] }] },
    b: { tabs: [{ panes: [{ command: "echo {{ branch }" }] }] },
    c: { tabs: [{ panes: [{ command: "make\nrm -rf ~" }] }] },
    d: { tabs: [{ name: "{{ pr.number }} {{pr.title}}", panes: [{ cwd: "{{ branch }}", command: "git log {{ base }}..{{ branch }}" }] }] },
    e: { tabs: [{ panes: [{ command: "echo '{'{ pr.title }}" }] }] },
  });
  expect(placed(problems)).toEqual([
    "layouts.a.tabs[0].panes[0].command: uses {{ nope }}, which is not a value spacr knows",
    'layouts.b.tabs[0].panes[0].command: has a "{{" or "}}" that is not part of a variable',
    "layouts.c.tabs[0].panes[0].command: must not hold a control character, such as a line break",
    'layouts.e.tabs[0].panes[0].command: has a "{{" or "}}" that is not part of a variable',
  ]);
  expect(problems[0]?.fix).toStartWith("use one of: repo, repo_path, branch, base, worktree");
});

test("a placeholder the shell would read again is refused, by place: in quotes, after a backslash, or nested in quotes", () => {
  const refused = [
    ["echo '{{ pr.title }}'", "inside quotes"],
    ['echo "{{ pr.title }}"', "inside quotes"],
    ["echo \\{{ pr.title }}", "after a backslash"],
    ['echo "$(echo "{{ pr.title }}")"', "inside quotes"],
    ['echo "`echo "{{ pr.title }}"`"', "inside backquotes"],
    ['echo "${X:-"{{ pr.title }}"}"', "inside quotes"],
  ];
  const accepted = ["gh pr view {{ pr.number }} --json title", 'echo "$(date)" {{ pr.title }}'];
  const { config, problems } = parseLayouts(
    Object.fromEntries(
      [...refused.map(([command = ""]) => command), ...accepted].map((command, index) => [
        `l${String(index)}`,
        { tabs: [{ panes: [{ command }] }] },
      ]),
    ),
  );
  expect(placed(problems)).toEqual(
    refused.map(
      ([, where = ""], index) =>
        `layouts.l${String(index)}.tabs[0].panes[0].command: {{ pr.title }} is ${where}, so spacr's own quoting of it does not hold`,
    ),
  );
  expect(problems[0]?.fix).toBe("write it on its own, with no quotes, backslash, $ or ! around it; spacr quotes every value itself");
  expect(problems[4]?.fix).toBe("move it out into a plain argument of its own; spacr quotes every value itself");
  expect(config.layouts.map(({ name }) => name)).toEqual(["default", "l6", "l7"]);
});

test("a character that is not drawn, or that turns the text after it around, is refused anywhere in the file, by place", () => {
  const { config, problems } = parseConfig(
    JSON.stringify({
      new_branch: { base: "main\u{202E}" },
      layouts: {
        a: { tabs: [{ panes: [{ command: "echo safe\u{202E};rm -rf ~" }] }] },
        b: { tabs: [{ panes: [{ agent: "claude", args: ["--model", "opus\u{200B}"] }] }] },
        "c\u{2066}": { tabs: [{ panes: [{}] }] },
        d: { tabs: [{ name: "logs\u{2028}", panes: [{}] }] },
      },
      rules: [{ layout: "default", machine: "nas\u{200F}" }],
    }),
  );
  expect(placed(problems)).toEqual([
    "new_branch.base: holds ⟨U+202E⟩, a character that is not drawn or that turns the text after it around",
    "layouts.a.tabs[0].panes[0].command: holds ⟨U+202E⟩, a character that is not drawn or that turns the text after it around",
    "layouts.b.tabs[0].panes[0].args[1]: holds ⟨U+200B⟩, a character that is not drawn or that turns the text after it around",
    "layouts.c⟨U+2066⟩: holds ⟨U+2066⟩, a character that is not drawn or that turns the text after it around",
    "layouts.d.tabs[0].name: holds ⟨U+2028⟩, a character that is not drawn or that turns the text after it around",
    "rules[0].machine: holds ⟨U+200F⟩, a character that is not drawn or that turns the text after it around",
  ]);
  expect(problems[0]?.fix).toBe("delete it; it can make the text read differently from what spacr runs");
  expect(config.layouts.map(({ name }) => name)).toEqual(["default"]);
  expect(config.newBranchBase).toBeNull();
});

test("layers: the person's layouts replace the built-in ones of the same name, and the repo's replace both, in place", () => {
  const user = JSON.stringify({
    layouts: { default: { tabs: [{ panes: [{ command: "make" }] }] }, dev: { tabs: [{ panes: [{}] }] }, solo: { tabs: [{ panes: [{}] }] } },
  });
  const repo = JSON.stringify({
    layouts: { dev: { tabs: [{ panes: [{ command: "npm run dev" }] }] }, review: { tabs: [{ panes: [{}] }] } },
  });
  const { config, problems } = parseConfig(user, repo);
  expect(problems).toEqual([]);
  expect(config.layouts.map(({ name, origin }) => `${name} ${origin}`)).toEqual(["default user", "dev repo", "solo user", "review repo"]);
});

test("layers: the repo's rules come before the person's, and the built-in rule that matches everything comes last", () => {
  const user = JSON.stringify({ layouts: { dev: { tabs: [{ panes: [{}] }] } }, rules: [{ layout: "dev", source: "branch" }] });
  const repo = JSON.stringify({
    layouts: { review: { tabs: [{ panes: [{}] }] } },
    rules: [{ layout: "review", source: "pr", repo: "ai-*", branch: "feat/*", machine: "" }],
  });
  expect(parseConfig(user, repo).config.rules).toEqual([
    { layout: "review", source: "pr", repo: "ai-*", branch: "feat/*", machine: "", origin: "repo" },
    { layout: "dev", source: "branch", repo: null, branch: null, machine: null, origin: "user" },
    { layout: "default", source: null, repo: null, branch: null, machine: null, origin: "built-in" },
  ]);
});

test("a rule for a layout that does not exist is dropped; a typo is reported with the name probably meant", () => {
  const user = JSON.stringify({ layouts: { review: { tabs: [{ panes: [{}] }] } }, rules: [{ layout: "revue" }, { layout: "zzz" }] });
  const repo = JSON.stringify({ rules: [{ layout: "yyy" }] });
  const { config, problems } = parseConfig(user, repo);
  expect(config.rules.map((rule) => rule.layout)).toEqual(["default"]);
  expect(problems).toEqual([
    { file: "repo", place: "rules[0].layout", problem: 'no layout named "yyy"', fix: "write one of: default, review" },
    {
      file: "user",
      place: "rules[0].layout",
      problem: 'no layout named "revue" — did you mean "review"?',
      fix: "write one of: default, review; it is fine as it is if another repo's .spacr.json defines it",
    },
  ]);
});

test("a short name is taken for a typo only one change away: web is not dev mistyped, deb is", () => {
  const user = JSON.stringify({ layouts: { dev: { tabs: [{ panes: [{}] }] } }, rules: [{ layout: "web" }, { layout: "deb" }] });
  expect(parseConfig(user).problems.map(({ place, problem }) => `${place}: ${problem}`)).toEqual([
    'rules[1].layout: no layout named "deb" — did you mean "dev"?',
  ]);
});

test("a person's rule for a layout only some repo's file defines is reported only in a repo and on a machine the rule is for", () => {
  const user = JSON.stringify({
    rules: [
      { layout: "reveiw-pr", repo: "web" },
      { layout: "storybook", repo: "api" },
      { layout: "logs", repo: "web", machine: "nas" },
      { layout: "everywhere" },
    ],
  });
  expect(parseConfig(user).problems).toEqual([]);
  expect(parseConfig(user, null, { repo: "web", machine: null }).problems).toEqual([
    {
      file: "user",
      place: "rules[0].layout",
      problem: 'no layout named "reveiw-pr"',
      fix: "write one of: default; it is fine as it is if another repo's .spacr.json defines it",
    },
  ]);
  expect(placed(parseConfig(user, null, { repo: "web", machine: "nas" }).problems)).toEqual([
    'rules[0].layout: no layout named "reveiw-pr"',
    'rules[2].layout: no layout named "logs"',
  ]);
  const repo = JSON.stringify({ layouts: { "reveiw-pr": { tabs: [{ panes: [{}] }] } } });
  const there = parseConfig(user, repo, { repo: "web", machine: null });
  expect(there.problems).toEqual([]);
  expect(there.config.rules.map((rule) => rule.layout)).toEqual(["reveiw-pr", "default"]);
});

test("a rule that cannot be used is reported by place", () => {
  const { config, problems } = parseConfig(JSON.stringify({ rules: [{ source: "tag" }, { layout: "default", machine: 3 }, 7] }));
  expect(config.rules).toHaveLength(1);
  expect(placed(problems)).toEqual([
    "rules[0].layout: is missing",
    'rules[0].source: must be "branch", "pr" or "new"',
    "rules[1].machine: must be a machine's name",
    "rules[2]: must be an object",
  ]);
});

test("a repo file may set layouts, rules and the base of new branches, and nothing else", () => {
  const repo = JSON.stringify({
    version: 1,
    new_branch: { base: "develop" },
    fetch: { interval_minutes: 0 },
    list: { branch_rows: 50 },
    pr: { limit: 1 },
  });
  const { config, problems } = parseConfig(JSON.stringify({ list: { branch_rows: 9 } }), repo);
  expect(config).toEqual({ ...parseConfig(null).config, branchRows: 9, newBranchBase: "develop" });
  expect(problems.map(({ file, place, problem }) => `${file} ${place}: ${problem}`)).toEqual([
    "repo fetch: is not something a repo file may set",
    "repo list: is not something a repo file may set",
    "repo pr: is not something a repo file may set",
  ]);
  expect(problems[0]?.fix).toBe("set it in your own config.json in Herdr's folder, or remove it here");
});

test("the base a new branch starts from without the repo file is the person's own, or the repo's default branch", () => {
  const repo = JSON.stringify({ new_branch: { base: "develop" } });
  expect(parseConfig(JSON.stringify({ new_branch: { base: "trunk" } }), repo).config).toMatchObject({
    newBranchBase: "develop",
    ownNewBranchBase: "trunk",
  });
  expect(parseConfig(null, repo).config).toMatchObject({ newBranchBase: "develop", ownNewBranchBase: null });
});

test("a repo file larger than 32 KiB is skipped as a whole", () => {
  const big = JSON.stringify({ layouts: { dev: { description: "é".repeat(REPO_FILE_LIMIT / 2), tabs: [{ panes: [{}] }] } } });
  const { config, problems } = parseConfig(null, big);
  expect(config).toEqual(parseConfig(null).config);
  expect(problems).toEqual([
    { file: "repo", place: "", problem: "is larger than 32 KiB", fix: "make it smaller; until then spacr skips this file" },
  ]);
});

test("a file that is not JSON, or from a newer format, is reported and the built-in settings are used", () => {
  expect(parseConfig("{ nope").problems.map(({ place, problem }) => `${place}|${problem.slice(0, 17)}`)).toEqual(["|is not valid JSON"]);
  expect(parseConfig("[]").problems.map(({ problem }) => problem)).toEqual(["must be a JSON object"]);
  const newer = parseConfig(JSON.stringify({ version: 2, layouts: { default: { tabs: [{ panes: [{ command: "x" }] }] } } }));
  expect(newer.config).toEqual(parseConfig(null).config);
  expect(placed(newer.problems)).toEqual(["version: is 2, but this spacr reads format 1"]);
  expect(parseConfig(null, "{").problems.map(({ file, place }) => `${file}|${place}`)).toEqual(["repo|"]);
});

test("keys spacr does not know are reported, not silently accepted, and the person's own settings are not taken from a repo", () => {
  expect(parseConfig(JSON.stringify({ engines: "git", root: [] })).problems.map(({ place }) => place)).toEqual(["engines", "root"]);
  expect(
    parseConfig(null, JSON.stringify({ engine: "worktrunk", roots: ["/"], root: [] })).problems.map(({ place, fix }) => `${place}: ${fix}`),
  ).toEqual([
    "engine: set it in your own config.json in Herdr's folder, or remove it here",
    "roots: set it in your own config.json in Herdr's folder, or remove it here",
    "root: remove it, or use one of: version, new_branch, layouts, rules",
  ]);
});

test("the person picks the engine, and the folders the repo page looks in on each machine and how deep", () => {
  const text = JSON.stringify({
    engine: "worktrunk",
    roots: ["~/code", "/srv/work", "~"],
    root_depth: 2,
    machines: { nas: { roots: ["/srv/code"] }, far: { roots: [] } },
  });
  expect(parseConfig(text)).toMatchObject({
    config: { engine: "worktrunk", roots: ["~/code", "/srv/work", "~"], rootDepth: 2, machineRoots: { nas: ["/srv/code"], far: [] } },
    problems: [],
  });
});

test("an engine, a root or a machine that cannot be used is reported by place, and the rest is kept", () => {
  const text = JSON.stringify({
    engine: "wt",
    roots: ["code", "~/ok", "/a\nb", 3, "~user/x"],
    root_depth: 0,
    machines: { nas: { roots: "/srv" }, far: [], box: { roots: ["/b"], depth: 1 } },
  });
  const { config, problems } = parseConfig(text);
  expect(config).toMatchObject({ engine: "git", roots: ["~/ok"], rootDepth: 3, machineRoots: { box: ["/b"] } });
  expect(placed(problems)).toEqual([
    'engine: must be "git" or "worktrunk"',
    "roots[0]: must be a full path, or start with ~/ for the home folder",
    "roots[2]: must not hold a control character, such as a line break",
    "roots[3]: must be a full path, or start with ~/ for the home folder",
    "roots[4]: must be a full path, or start with ~/ for the home folder",
    "root_depth: must be a whole number from 1 to 6",
    "machines.nas.roots: must be a list of folders",
    "machines.far: must be an object",
    "machines.box.depth: is not a key spacr knows",
  ]);
  expect(placed(parseConfig(JSON.stringify({ machines: ["nas"] })).problems)).toEqual(["machines: must be an object of machines by name"]);
  const deep = parseConfig(JSON.stringify({ root_depth: 7 }));
  expect(deep.config.rootDepth).toBe(3);
  expect(placed(deep.problems)).toEqual(["root_depth: must be a whole number from 1 to 6"]);
  expect(parseConfig(JSON.stringify({ root_depth: 6 })).config.rootDepth).toBe(6);
});

test("projects keep the order they are written in, with spacr's own layout and this computer unless they name others", () => {
  const text = JSON.stringify({
    projects: [
      { name: "Setup", folder: "~" },
      { name: "Notes", folder: "~/notes/", layout: "write", machine: "nas", description: "What I write down" },
      { name: "Root", folder: "/" },
    ],
    layouts: { write: { tabs: [{ panes: [{ command: "nvim" }] }] } },
  });
  const { config, problems } = parseConfig(text);
  expect(problems).toEqual([]);
  expect(
    config.projects.map(({ name, folder, machine, description, layout, place }) => [
      name,
      folder,
      machine,
      description,
      layout.name,
      place,
    ]),
  ).toEqual([
    ["Setup", "~", null, null, "default", "projects[0]"],
    ["Notes", "~/notes", "nas", "What I write down", "write", "projects[1]"],
    ["Root", "/", null, null, "default", "projects[2]"],
  ]);
  expect(config.projects[1]?.layout.origin).toBe("user");
});

test("a project that cannot be used is reported by place with its fix, and only that project is skipped", () => {
  const text = JSON.stringify({
    projects: [
      { name: "Setup", folder: "~", group: "home" },
      "Notes",
      { folder: "~/a" },
      { name: "Bad\nname", folder: "~/b" },
      { name: "Code", folder: "code" },
      { name: "Lines", folder: "/a\nb" },
      { name: "Typo", folder: "~/c", layout: "wirte" },
      { name: "Moved", folder: "~/d", layout: "inside" },
      { name: "Remote", folder: "~/e", machine: "" },
      { name: "Said", folder: "~/f", description: "" },
      { name: "Setup", folder: "~/g" },
      { name: "Again", folder: "~/" },
      { name: "There", folder: "~", machine: "nas" },
      { name: "Kept", folder: "/srv/kept" },
    ],
    layouts: { write: { tabs: [{ panes: [{}] }] }, inside: { tabs: [{ panes: [{ cwd: "notes" }] }] } },
  });
  const { config, problems } = parseConfig(text);
  expect(config.projects.map((project) => project.name)).toEqual(["Setup", "There", "Kept"]);
  expect(problems.map(({ place, problem, fix }) => `${place}: ${problem} | ${fix}`)).toEqual([
    "projects[0].group: is not a key spacr knows | remove it, or use one of: name, folder, layout, machine, description",
    'projects[1]: must be an object | write "projects": [{ "name": "Setup", "folder": "~" }]',
    'projects[2].name: must be a name, such as "Setup" | write "name": "Setup"',
    "projects[3].name: must not hold a control character, such as a line break | write the name on one line",
    'projects[4].folder: must be a full path, or ~, or start with ~/ for the home folder | write for example "~" or "/srv/notes"',
    "projects[5].folder: must not hold a control character, such as a line break | write the folder's path on one line",
    'projects[6].layout: no layout named "wirte" — did you mean "write"? | write one of: default, write, inside; a project can\'t use a layout from a repo\'s .spacr.json',
    'projects[7].layout: "inside" starts its first pane in a folder of its own (cwd), and a project\'s space has to start in the project\'s folder | remove "cwd" from the first pane of its first tab, or name another layout',
    'projects[8].machine: must be a machine\'s name, such as "nas" | leave it out for this computer',
    'projects[9].description: must be text that is not empty | write the text, or remove "description"',
    'projects[10].name: "Setup" is already the name of projects[0] | give each project its own name',
    'projects[11].folder: is already the folder of projects[0] ("Setup") on this computer | one project per folder; Enter would open the same space for both',
  ]);
  expect(placed(parseConfig(JSON.stringify({ projects: { name: "Setup" } })).problems)).toEqual(["projects: must be a list of projects"]);
  const remote = parseConfig(
    JSON.stringify({
      projects: [
        { name: "A", folder: "/srv", machine: "nas" },
        { name: "B", folder: "/srv", machine: "nas" },
      ],
    }),
  );
  expect(placed(remote.problems)).toEqual(['projects[1].folder: is already the folder of projects[0] ("A") on nas']);
});

test("a project's layout is spacr's own or the person's, never one a repo file defines under the same name", () => {
  const user = JSON.stringify({
    projects: [{ name: "Setup", folder: "~", layout: "dev" }],
    layouts: { dev: { tabs: [{ name: "mine", panes: [{}] }] } },
  });
  const repo = JSON.stringify({ layouts: { dev: { tabs: [{ name: "theirs", panes: [{}] }] } } });
  const { config, problems } = parseConfig(user, repo);
  expect(problems).toEqual([]);
  expect(config.projects[0]?.layout).toMatchObject({ origin: "user", layout: { tabs: [{ name: "mine" }] } });
  expect(config.layouts.find((layout) => layout.name === "dev")?.origin).toBe("repo");
  expect(placed(parseConfig(null, JSON.stringify({ projects: [] })).problems)).toEqual(["projects: is not something a repo file may set"]);
  const moved = { default: { tabs: [{ panes: [{ cwd: "notes" }] }] } };
  expect(placed(parseConfig(JSON.stringify({ projects: [{ name: "Setup", folder: "~" }], layouts: moved })).problems)).toEqual([
    `projects[0]: "default" starts its first pane in a folder of its own (cwd), and a project's space has to start in the project's folder`,
  ]);
});
