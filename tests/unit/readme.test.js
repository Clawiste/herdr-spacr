import { expect, test } from "bun:test";
import { PANE_KEYS, REPO_KEYS, RULE_KEYS, SECTION_KEYS, USER_KEYS, parseConfig } from "../../mods/spacr/core/config.js";
import { COMMANDS, DIALOG_ONLY } from "../../mods/spacr/core/keys.js";
import { VARIABLES } from "../../mods/spacr/core/template.js";

const ROOT = new URL("../../", import.meta.url);
const PAGES = ["README.md", ...new Bun.Glob("docs/*.md").scanSync({ cwd: ROOT.pathname })];
const README = (await Promise.all(PAGES.map((page) => Bun.file(new URL(page, ROOT)).text()))).join("\n");

/**
 * @param {string} heading
 * @returns {string}  The README's section under the heading, up to the next one of its level.
 */
function section(heading) {
  const found = README.split(/^##? /m).find((part) => part.startsWith(`${heading}\n`));
  expect(found).toBeDefined();
  return found ?? "";
}

/** @returns {string[]}  Every option of config.json, a section's keys under it. */
function options() {
  return USER_KEYS.flatMap((key) => {
    const inside = Object.entries(SECTION_KEYS).find(([section]) => section === key)?.[1];
    return inside === undefined ? [key] : inside.map((each) => `${key}.${each}`);
  });
}

/** @returns {Map<string, unknown>}  Each option in the README's table and its default. */
function documented() {
  const rows = section("Config reference").matchAll(/^\| `([\w.]+)` +\| `([^`]+)` +\|/gm);
  return new Map([...rows].map(([, name = "", value = ""]) => [name, /** @type {unknown} */ (JSON.parse(value))]));
}

/**
 * @param {string} text
 * @returns {string[]}  Each json block in the text that is a whole config, written from its version on.
 */
function examples(text) {
  return [...text.matchAll(/^```json\n(\{\n {2}"version": [\s\S]*?)^```$/gm)].map(([, example = ""]) => example);
}

test("the README lists every option of config.json, and no other", () => {
  expect([...documented().keys()].sort()).toEqual(options().sort());
});

test("the defaults in the README are the ones spacr uses", () => {
  /** @type {Record<string, unknown>} */
  const written = {};
  for (const [name, value] of documented()) {
    const [first = "", second] = name.split(".");
    written[first] = second === undefined ? value : { .../** @type {Record<string, unknown>} */ (written[first]), [second]: value };
  }
  const { config, problems } = parseConfig(JSON.stringify(written));
  expect(problems).toEqual([]);
  expect(config).toEqual(parseConfig(null).config);
});

test("each whole config in the README is one spacr reads without a problem, and the repo file's example is a repo file", () => {
  const all = examples(README);
  expect(all.length).toBeGreaterThan(5);
  for (const text of all) {
    expect({ text, problems: parseConfig(text).problems }).toEqual({ text, problems: [] });
  }
  const [repoFile, ...more] = examples(section("The repo's own file, and approval"));
  expect(more).toEqual([]);
  expect(parseConfig(null, repoFile ?? "").problems).toEqual([]);
});

test("the README lists every key of a pane, every matcher of a rule, and the keys a repo file may set, and no others", () => {
  const panes = [...section("Layouts").matchAll(/^\| `(\w+)` +\|/gm)].map(([, key = ""]) => key);
  expect(panes.sort()).toEqual([...PANE_KEYS].sort());
  const matchers = [...section("Rules").matchAll(/^- `(\w+)`:/gm)].map(([, key = ""]) => key);
  expect(["layout", ...matchers].sort()).toEqual([...RULE_KEYS].sort());
  const allowed = /may set only ([\s\S]+?);/.exec(section("The repo's own file, and approval"))?.[1] ?? "";
  expect([...allowed.matchAll(/`(\w+)`/g)].map(([, key = ""]) => key).sort()).toEqual([...REPO_KEYS].sort());
});

test("the README lists every value a layout can use, and no other", () => {
  const values = [...section("Layouts").matchAll(/^\| `\{\{ ([\w.]+) \}\}` +\|/gm)].map(([, name = ""]) => name);
  expect(values.sort()).toEqual([...VARIABLES].sort());
});

test("the README lists every command with its default key, and no other", () => {
  const rows = [...section("Keys and commands").matchAll(/^\| `spacr\.(\w+)` +\| (?:`([^`]+)`|none) +\|/gm)];
  const listed = rows.map(([, name = "", key = null]) => /** @type {const} */ ([name, key]));
  expect(listed).toHaveLength(COMMANDS.length);
  expect(Object.fromEntries(listed)).toEqual(Object.fromEntries(COMMANDS.map(([name, key]) => /** @type {const} */ ([name, key]))));
  const fixed = [...section("Keys and commands").matchAll(/^\| dialog only +\| `([^`]+)` +\|/gm)].map(([, key = ""]) => key);
  expect(fixed.sort()).toEqual(DIALOG_ONLY.map(([, key]) => key).sort());
});
