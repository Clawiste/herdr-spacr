import { expect, test } from "bun:test";
import { parseHooks, parseSwitched, templateString } from "../../mods/spacr/core/worktrunk.js";

test("a branch name goes into worktrunk's template as a quoted literal that nothing in it can end", () => {
  expect(templateString("feat/export")).toBe("'feat/export'");
  expect(templateString("it's")).toBe("'it\\'s'");
  expect(templateString("a\\b")).toBe("'a\\\\b'");
  expect(templateString("x') }}{{ y('")).toBe("'x\\') }}{{ y(\\''");
});

test("the folder wt switch made is read from what it prints, and nothing else counts as one", () => {
  expect(
    parseSwitched(
      JSON.stringify({ action: "created", branch: "feat/x", path: "/code/app.feat-x", created_branch: true, base_branch: "main" }),
    ),
  ).toBe("/code/app.feat-x");
  expect(parseSwitched(JSON.stringify({ action: "existing", branch: "feat/x", path: "" }))).toBeNull();
  expect(parseSwitched(JSON.stringify({ action: "created", branch: "feat/x" }))).toBeNull();
  expect(parseSwitched("✓ Created worktree")).toBeNull();
  expect(parseSwitched("[]")).toBeNull();
});

test("the repo's commands worktrunk would run are those of the operation's phases, approved or not", () => {
  const listed = JSON.stringify({
    state: "approval_required",
    commands: [
      { phase: "pre-switch", template: "make check", approved: false },
      { phase: "post-start", template: "npm install", approved: false },
      { phase: "post-start", template: "echo ok", approved: true },
      { phase: "pre-remove", template: "rm -rf build", approved: false },
      { phase: "post-remove", template: "echo gone", approved: true },
      { phase: "pre-merge", template: "cargo test", approved: false },
    ],
    stale: [],
  });
  expect(parseHooks(listed, "create")).toEqual({
    approved: [{ phase: "post-start", command: "echo ok" }],
    unapproved: [
      { phase: "pre-switch", command: "make check" },
      { phase: "post-start", command: "npm install" },
    ],
  });
  expect(parseHooks(listed, "remove")).toEqual({
    approved: [{ phase: "post-remove", command: "echo gone" }],
    unapproved: [{ phase: "pre-remove", command: "rm -rf build" }],
  });
  expect(parseHooks(JSON.stringify({ state: "no_commands", commands: [], stale: [] }), "create")).toEqual({ approved: [], unapproved: [] });
});

test("an approvals list in another shape is not taken for one without commands", () => {
  expect(parseHooks("not json", "create")).toBeNull();
  expect(parseHooks(JSON.stringify({ state: "approved" }), "create")).toBeNull();
  expect(parseHooks(JSON.stringify({ commands: [{ phase: "post-start", template: "x" }] }), "create")).toBeNull();
  expect(parseHooks(JSON.stringify({ commands: [{ phase: "post-start", command: "x", approved: false }] }), "remove")).toBeNull();
});
