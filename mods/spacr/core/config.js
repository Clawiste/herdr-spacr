import { branchNameProblem } from "./branch-name.js";
import { globMatches } from "./rules.js";
import { hasControlCharacter, invisibleCharacter, quotedPlaceholder, templateProblem, visible } from "./template.js";

/**
 * What a pane runs: only its shell, a line typed into the shell, or an agent
 * from the app's program table with extra arguments and a first message.
 *
 * @typedef {{ kind: "shell" } | { kind: "command", command: string } | { kind: "agent", agent: string, args: string[], prompt: string | null }} Run
 */

/**
 * A pane, and the panes split off it in the order they are split. A split
 * is held by the pane it splits, so a split of a pane that does not exist
 * cannot be written down.
 *
 * @typedef {object} Pane
 * @property {string | null} name  A template.
 * @property {string | null} cwd  A template of a folder inside the checkout; null is the checkout itself.
 * @property {Run} run  `command` and `prompt` are templates.
 * @property {{ direction: "right" | "down", pane: Pane }[]} splits
 * @property {string} place  Where it is written in its file, such as `layouts.dev.tabs[0].panes[1]`.
 */

/** @typedef {{ name: string | null, pane: Pane }} Tab  `name` is a template; `pane` is the tab's first pane. */

/** @typedef {{ description: string | null, tabs: [Tab, ...Tab[]] }} Layout */

/** @typedef {"built-in" | "user" | "repo"} Origin  The person's own config.json, or the repo's .spacr.json. */

/** @typedef {{ name: string, origin: Origin, layout: Layout }} NamedLayout */

/**
 * A folder of the person's that opens as one space, with no checkout.
 *
 * @typedef {object} Project
 * @property {string} name  Its space's name too.
 * @property {string} folder  A full path, `~`, or a path under `~/`, with no `/` at its end; `~` is the home folder on its machine.
 * @property {string | null} machine  null for this computer.
 * @property {string | null} description
 * @property {NamedLayout} layout  Spacr's own or the person's, never a repo's.
 * @property {string} place  Where it is written in config.json, such as `projects[2]`.
 */

/** @typedef {"branch" | "pr" | "new"} RuleSource */

/**
 * Which layout a space gets by default. Each matcher that is null matches
 * anything.
 *
 * @typedef {object} Rule
 * @property {string} layout
 * @property {RuleSource | null} source
 * @property {string | null} repo  A glob on the repo's name.
 * @property {string | null} branch  A glob on the space's branch.
 * @property {string | null} machine  A machine's name; empty for this computer.
 * @property {Origin} origin
 */

/** @typedef {"user" | "repo"} ConfigFile  The person's config.json, or the repo's .spacr.json. */

/**
 * @typedef {object} ConfigProblem
 * @property {ConfigFile} file
 * @property {string} place  The key path inside the file, such as `layouts.default.tabs[0].panes[1].split`; empty for the file as a whole.
 * @property {string} problem
 * @property {string} fix
 */

/**
 * @typedef {object} Config
 * @property {[NamedLayout, ...NamedLayout[]]} layouts  Each name once: a later layer's layout replaces an earlier one's of the same name. The first is the one named default.
 * @property {Rule[]} rules  The repo file's first, then the person's, then the built-in one that matches everything.
 * @property {string | null} newBranchBase  What a new branch starts from; null for the repo's default branch.
 * @property {string | null} ownNewBranchBase  What a new branch starts from without the repo file's say, as when the person skips it; null for the repo's default branch.
 * @property {number} fetchIntervalMinutes  The repo is fetched in the background at most this often; 0 for never.
 * @property {number} branchRows  How many branches the list shows before the person types or asks for all.
 * @property {number} pullRows  How many pull requests the list shows before the person types or asks for all.
 * @property {"auto" | import("./github.js").Scope} pullScope  The scope the list opens on.
 * @property {number} pullLimit  How many pull requests are read per scope.
 * @property {number} pullRefreshMinutes  Pull requests read longer ago than this are read again; 0 for only when the person refreshes.
 * @property {"git" | "worktrunk"} engine  What makes and removes checkouts: plain `git worktree`, or worktrunk's `wt`.
 * @property {string[]} roots  The folders on this computer the repo page looks for repos in; `~` is the home folder.
 * @property {number} rootDepth  How many folders deep under a root a repo may be: from 1 to 6, as `root_depth`.
 * @property {Record<string, string[]>} machineRoots  The folders on each other machine the repo page looks in, by the machine's name.
 * @property {Project[]} projects  In the order config.json lists them.
 */

/**
 * What one file sets.
 *
 * @typedef {object} Layer
 * @property {Partial<Omit<Config, "layouts" | "rules" | "ownNewBranchBase">>} settings
 * @property {NamedLayout[]} layouts
 * @property {(Rule & { place: string })[]} rules
 */

const SUPPORTED_VERSION = 1;
// The approvals file holds the text of each repo file approved, and the app reads at most 1 MiB of it.
export const REPO_FILE_LIMIT = 32 * 1024;
export const USER_KEYS = [
  "version",
  "engine",
  "roots",
  "root_depth",
  "machines",
  "projects",
  "new_branch",
  "fetch",
  "list",
  "pr",
  "layouts",
  "rules",
];
export const REPO_KEYS = ["version", "new_branch", "layouts", "rules"];
export const PANE_KEYS = ["name", "cwd", "split", "of", "command", "agent", "args", "prompt"];
export const RULE_KEYS = ["layout", "source", "repo", "branch", "machine"];
const PROJECT_KEYS = ["name", "folder", "layout", "machine", "description"];
export const SECTION_KEYS = {
  new_branch: ["base"],
  fetch: ["interval_minutes"],
  list: ["pr_rows", "branch_rows"],
  pr: ["default_scope", "limit", "refresh_minutes"],
};
const MOST_LIKE = 2;
const MOST_ROOT_DEPTH = 6;
// Two typos turn most short names into another: "web" is two away from "dev".
const SHORT_NAME_LENGTH = 4;

/** @type {NamedLayout} */
const BUILT_IN_LAYOUT = {
  name: "default",
  origin: "built-in",
  layout: {
    description: null,
    tabs: [{ name: null, pane: { name: null, cwd: null, run: { kind: "shell" }, splits: [], place: "layouts.default.tabs[0].panes[0]" } }],
  },
};

/** @type {Rule} */
const BUILT_IN_RULE = { layout: "default", source: null, repo: null, branch: null, machine: null, origin: "built-in" };

/** @type {Omit<Config, "layouts" | "rules" | "ownNewBranchBase">} */
const BUILT_IN_SETTINGS = {
  newBranchBase: null,
  fetchIntervalMinutes: 5,
  branchRows: 5,
  pullRows: 5,
  pullScope: "auto",
  pullLimit: 100,
  pullRefreshMinutes: 2,
  engine: "git",
  roots: [],
  rootDepth: 3,
  machineRoots: {},
  projects: [],
};

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {string} folder  A pane's folder, relative to the checkout.
 * @returns {boolean}  Whether it could lead out of the checkout.
 */
export function outsideCheckout(folder) {
  return folder.startsWith("/") || folder.startsWith("~") || folder.split("/").includes("..");
}

/**
 * @param {string} text
 * @returns {number}  How many bytes it takes in UTF-8.
 */
export function utf8Length(text) {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * @param {string} name
 * @param {string[]} names
 * @returns {string | null}  The one of the names that is a typo or two away from the name, or one typo for a short name.
 */
function closest(name, names) {
  const most = name.length <= SHORT_NAME_LENGTH ? 1 : MOST_LIKE;
  /** @type {{ name: string, distance: number } | null} */
  let best = null;
  for (const candidate of names) {
    let previous = Array.from({ length: candidate.length + 1 }, (_value, index) => index);
    for (let row = 0; row < name.length; row += 1) {
      const current = [row + 1];
      for (let column = 0; column < candidate.length; column += 1) {
        const same = name.charAt(row) === candidate.charAt(column);
        current.push(Math.min((previous[column + 1] ?? 0) + 1, (current[column] ?? 0) + 1, (previous[column] ?? 0) + (same ? 0 : 1)));
      }
      previous = current;
    }
    const distance = previous.at(-1) ?? 0;
    if (distance <= most && distance < (best?.distance ?? Infinity)) {
      best = { name: candidate, distance };
    }
  }
  return best?.name ?? null;
}

/**
 * Reports one file's problems with the file named.
 *
 * @param {ConfigFile} file
 * @param {ConfigProblem[]} problems
 * @returns {(place: string, problem: string, fix: string) => void}
 */
function reporter(file, problems) {
  return (place, problem, fix) => {
    problems.push({ file, place, problem, fix });
  };
}

/** @typedef {(place: string, problem: string, fix: string) => void} Report */

/**
 * @param {string} place
 * @param {string} key
 */
function inside(place, key) {
  return place === "" ? key : `${place}.${key}`;
}

/**
 * @param {Record<string, unknown>} record
 * @param {string[]} known
 * @param {string} place
 * @param {Report} report
 */
function reportUnknownKeys(record, known, place, report) {
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) {
      report(inside(place, key), "is not a key spacr knows", `remove it, or use one of: ${known.join(", ")}`);
    }
  }
}

/**
 * @param {string} text
 * @param {string} place
 * @param {Report} report
 * @returns {boolean}  Whether the text holds a character that is not drawn, or that turns the text after it around, so it reads as something other than it is; it is reported.
 */
function hidesCharacter(text, place, report) {
  const hidden = invisibleCharacter(text);
  if (hidden !== null) {
    report(
      place,
      `holds ${hidden}, a character that is not drawn or that turns the text after it around`,
      "delete it; it can make the text read differently from what spacr runs",
    );
  }
  return hidden !== null;
}

/**
 * @param {Record<string, unknown>} record
 * @param {string} key
 * @param {string} place
 * @param {Report} report
 * @returns {string | null | undefined}  The text, null when the key is absent, undefined when it is invalid.
 */
function optionalText(record, key, place, report) {
  const value = record[key];
  if (value === undefined) {
    return null;
  }
  if (typeof value !== "string" || value.trim() === "") {
    report(inside(place, key), "must be text that is not empty", `write the text, or remove "${key}"`);
    return undefined;
  }
  if (hasControlCharacter(value)) {
    report(
      inside(place, key),
      "must not hold a control character, such as a line break",
      "write it on one line; spacr types it into a terminal, where such a character is a key",
    );
    return undefined;
  }
  return hidesCharacter(value, inside(place, key), report) ? undefined : value;
}

/**
 * Text that may use the space's values, written `{{ branch }}`.
 *
 * @param {Record<string, unknown>} record
 * @param {string} key
 * @param {string} place
 * @param {Report} report
 * @returns {string | null | undefined}  As `optionalText`.
 */
function optionalTemplate(record, key, place, report) {
  const text = optionalText(record, key, place, report);
  const wrong = typeof text === "string" ? templateProblem(text) : null;
  if (wrong !== null) {
    report(inside(place, key), wrong.problem, wrong.fix);
    return undefined;
  }
  return text;
}

/**
 * Reads one of the small sections of plain settings, such as `"fetch": { "interval_minutes": 5 }`.
 *
 * @param {Record<string, unknown>} root
 * @param {string} section
 * @param {string[]} keys  The keys it may hold.
 * @param {Report} report
 * @returns {Record<string, unknown>}  Its keys; none when it is not there or not an object.
 */
function settings(root, section, keys, report) {
  const value = root[section];
  if (value === undefined) {
    return {};
  }
  if (!isRecord(value)) {
    const shape = keys.map((key) => `"${key}": …`).join(", ");
    report(section, "must be an object", `write "${section}": { ${shape} }, or remove it`);
    return {};
  }
  reportUnknownKeys(value, keys, section, report);
  return value;
}

/**
 * @param {unknown} value
 * @returns {value is number}  Whether it is a whole number, 1 or more.
 */
function isCount(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

/**
 * @param {Record<string, unknown>} record
 * @param {string} place
 * @param {Report} report
 * @returns {Run | null}
 */
function parseRun(record, place, report) {
  const command = optionalTemplate(record, "command", place, report);
  const agent = optionalText(record, "agent", place, report);
  const prompt = optionalTemplate(record, "prompt", place, report);
  if (command === undefined || agent === undefined || prompt === undefined) {
    return null;
  }
  const quoted = command === null ? null : quotedPlaceholder(command);
  if (quoted !== null) {
    report(inside(place, "command"), `${quoted.placeholder} is ${quoted.where}, so spacr's own quoting of it does not hold`, quoted.fix);
    return null;
  }
  if (command !== null && agent !== null) {
    report(inside(place, "agent"), 'cannot be used with "command" in one pane', "keep one of them, or put the other in a pane of its own");
    return null;
  }
  if (agent === null) {
    for (const key of ["args", "prompt"]) {
      if (record[key] !== undefined) {
        report(inside(place, key), 'is only for a pane with an "agent"', `add "agent", or remove "${key}"`);
        return null;
      }
    }
    return command === null ? { kind: "shell" } : { kind: "command", command };
  }
  if (prompt?.startsWith("-") === true) {
    report(inside(place, "prompt"), 'starts with "-", so the agent would read it as an option', "start it with a word");
    return null;
  }
  /** @type {unknown} */
  const listed = record["args"] ?? [];
  if (!Array.isArray(listed) || !listed.every((arg) => typeof arg === "string" && arg !== "" && !hasControlCharacter(arg))) {
    report(inside(place, "args"), "must be a list of words", 'write for example "args": ["--model", "opus"]');
    return null;
  }
  /** @type {string[]} */
  const args = listed;
  if (args.some((arg, index) => hidesCharacter(arg, `${inside(place, "args")}[${String(index)}]`, report))) {
    return null;
  }
  const templated = args.findIndex((arg) => arg.includes("{{") || arg.includes("}}"));
  if (templated !== -1) {
    report(
      `${inside(place, "args")}[${String(templated)}]`,
      "cannot use the space's values",
      "write the argument as it is; only a pane's name, folder, command and prompt can use {{ … }}",
    );
    return null;
  }
  return { kind: "agent", agent, args, prompt };
}

/**
 * @param {unknown} value
 * @param {string} place
 * @param {Report} report
 * @returns {{ record: Record<string, unknown>, pane: Pane | null } | null}  null when the value is not an object at all.
 */
function parsePane(value, place, report) {
  if (!isRecord(value)) {
    report(place, "must be an object", 'write a pane such as {} or { "command": "make dev" }');
    return null;
  }
  reportUnknownKeys(value, PANE_KEYS, place, report);
  const name = optionalTemplate(value, "name", place, report);
  const cwd = optionalTemplate(value, "cwd", place, report);
  if (typeof cwd === "string" && outsideCheckout(cwd)) {
    report(inside(place, "cwd"), "must be a folder inside the checkout", 'write a path relative to the checkout, such as "web"');
    return { record: value, pane: null };
  }
  const run = parseRun(value, place, report);
  const valid = name !== undefined && cwd !== undefined && run !== null;
  return { record: value, pane: valid ? { name, cwd, run, splits: [], place } : null };
}

/**
 * @param {Record<string, unknown>} record
 * @param {string} place
 * @param {(string | null)[]} earlierNames  The names of the tab's panes before this one, in order.
 * @param {Report} report
 * @returns {{ direction: "right" | "down", of: number } | null}  `of`: the place in the tab of the pane it splits.
 */
function parseSplit(record, place, earlierNames, report) {
  const direction = record["split"];
  const of = record["of"];
  if (direction !== "right" && direction !== "down") {
    report(
      inside(place, "split"),
      'must be "right" or "down" on every pane after a tab\'s first',
      'write "split": "right" or "split": "down"',
    );
    return null;
  }
  if (of === undefined) {
    return { direction, of: earlierNames.length - 1 };
  }
  const matches = earlierNames.flatMap((name, index) => (name === of ? [index] : []));
  const [match] = matches;
  if (match === undefined || matches.length > 1) {
    report(
      inside(place, "of"),
      `names ${match === undefined ? "no" : "more than one"} earlier pane in this tab (${JSON.stringify(of)})`,
      'write the "name" of exactly one earlier pane of the same tab, or remove "of" to split the previous pane',
    );
    return null;
  }
  return { direction, of: match };
}

/**
 * @param {unknown} value
 * @param {string} place
 * @param {Report} report
 * @returns {Tab | null}
 */
function parseTab(value, place, report) {
  if (!isRecord(value)) {
    report(place, "must be an object", 'write a tab such as { "panes": [{}] }');
    return null;
  }
  reportUnknownKeys(value, ["name", "panes"], place, report);
  const name = optionalTemplate(value, "name", place, report);
  /** @type {unknown} */
  const list = value["panes"];
  if (!Array.isArray(list) || list.length === 0) {
    report(inside(place, "panes"), "must be a list with at least one pane", 'write "panes": [{}]');
    return null;
  }
  /** @type {unknown[]} */
  const values = list;
  /** @type {(Pane | null)[]} */
  const panes = [];
  /** @type {(string | null)[]} */
  const earlierNames = [];
  let valid = name !== undefined;
  for (const [index, paneValue] of values.entries()) {
    const panePlace = `${inside(place, "panes")}[${String(index)}]`;
    const parsed = parsePane(paneValue, panePlace, report);
    if (index === 0) {
      for (const key of ["split", "of"]) {
        if (parsed?.record[key] !== undefined) {
          report(inside(panePlace, key), "is not allowed on a tab's first pane", `remove "${key}"`);
          valid = false;
        }
      }
    }
    const split = index === 0 || parsed === null ? null : parseSplit(parsed.record, panePlace, earlierNames, report);
    const pane = parsed?.pane ?? null;
    const target = split === null ? undefined : panes[split.of];
    if (pane === null || (index > 0 && (split === null || target === null || target === undefined))) {
      valid = false;
    } else if (split !== null && target !== null && target !== undefined) {
      target.splits.push({ direction: split.direction, pane });
    }
    panes.push(pane);
    earlierNames.push(pane?.name ?? null);
  }
  const [first] = panes;
  return valid && name !== undefined && first !== null && first !== undefined ? { name, pane: first } : null;
}

/**
 * @param {unknown} value
 * @param {string} place
 * @param {Report} report
 * @returns {Layout | null}
 */
function parseLayout(value, place, report) {
  if (!isRecord(value)) {
    report(place, "must be an object", 'write a layout such as { "tabs": [{ "panes": [{}] }] }');
    return null;
  }
  reportUnknownKeys(value, ["description", "tabs"], place, report);
  const description = optionalText(value, "description", place, report);
  /** @type {unknown} */
  const list = value["tabs"];
  if (!Array.isArray(list) || list.length === 0) {
    report(inside(place, "tabs"), "must be a list with at least one tab", 'write "tabs": [{ "panes": [{}] }]');
    return null;
  }
  const tabs = list.map((/** @type {unknown} */ tab, index) => parseTab(tab, `${inside(place, "tabs")}[${String(index)}]`, report));
  const [first, ...later] = tabs.filter((tab) => tab !== null);
  return first === undefined || later.length + 1 < tabs.length || description === undefined
    ? null
    : { description, tabs: [first, ...later] };
}

/**
 * @param {unknown} value
 * @param {string} place
 * @param {ConfigFile} file
 * @param {Report} report
 * @returns {(Rule & { place: string }) | null}
 */
function parseRule(value, place, file, report) {
  if (!isRecord(value)) {
    report(place, "must be an object", 'write a rule such as { "source": "pr", "layout": "review" }');
    return null;
  }
  reportUnknownKeys(value, RULE_KEYS, place, report);
  const layout = optionalText(value, "layout", place, report);
  if (layout === null) {
    report(inside(place, "layout"), "is missing", 'write the name of the layout the rule picks, such as "layout": "review"');
  }
  const givenSource = value["source"];
  /** @type {RuleSource[]} */
  const sources = ["branch", "pr", "new"];
  const source = givenSource === undefined ? null : sources.find((known) => known === givenSource);
  if (source === undefined) {
    report(
      inside(place, "source"),
      'must be "branch", "pr" or "new"',
      'write for example "source": "pr", or remove it to match every source',
    );
  }
  const repo = optionalText(value, "repo", place, report);
  const branch = optionalText(value, "branch", place, report);
  const givenMachine = value["machine"];
  const machine = givenMachine === undefined ? null : typeof givenMachine === "string" ? givenMachine : undefined;
  if (machine === undefined) {
    report(inside(place, "machine"), "must be a machine's name", 'write its name as Herdr shows it, or "" for this computer');
  }
  if (
    typeof layout !== "string" ||
    source === undefined ||
    repo === undefined ||
    branch === undefined ||
    machine === undefined ||
    (machine !== null && hidesCharacter(machine, inside(place, "machine"), report))
  ) {
    return null;
  }
  return { layout, source, repo, branch, machine, origin: file, place };
}

/**
 * Reads one file. Whatever is wrong is reported and skipped.
 *
 * @param {string} text
 * @param {ConfigFile} file
 * @param {Report} report
 * @returns {Layer}
 */
function parseLayer(text, file, report) {
  /** @type {Layer} */
  const layer = { settings: {}, layouts: [], rules: [] };
  /** @type {unknown} */
  let root;
  try {
    root = JSON.parse(text);
  } catch (error) {
    report(
      "",
      `is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
      "fix the syntax; until then spacr skips this file",
    );
    return layer;
  }
  if (!isRecord(root)) {
    report("", "must be a JSON object", "start the file with { and end it with }");
    return layer;
  }
  const version = root["version"];
  if (typeof version === "number" && version > SUPPORTED_VERSION) {
    report(
      "version",
      `is ${String(version)}, but this spacr reads format ${String(SUPPORTED_VERSION)}`,
      `update spacr, or write the file in format ${String(SUPPORTED_VERSION)}; until then spacr skips this file`,
    );
    return layer;
  }
  if (version !== undefined && version !== SUPPORTED_VERSION) {
    report("version", `must be ${String(SUPPORTED_VERSION)}`, `write "version": ${String(SUPPORTED_VERSION)}, or remove it`);
  }
  for (const key of Object.keys(root)) {
    if (file === "repo" && USER_KEYS.includes(key) && !REPO_KEYS.includes(key)) {
      report(key, "is not something a repo file may set", "set it in your own config.json in Herdr's folder, or remove it here");
    } else if (!USER_KEYS.includes(key)) {
      report(key, "is not a key spacr knows", `remove it, or use one of: ${(file === "repo" ? REPO_KEYS : USER_KEYS).join(", ")}`);
    }
  }
  const base = settings(root, "new_branch", SECTION_KEYS.new_branch, report)["base"];
  if (base === "default") {
    layer.settings.newBranchBase = null;
  } else if (typeof base === "string" && branchNameProblem(base) === null) {
    if (!hidesCharacter(base, "new_branch.base", report)) {
      layer.settings.newBranchBase = base;
    }
  } else if (base !== undefined) {
    report(
      "new_branch.base",
      'must be "default" or the name of a branch',
      'write "base": "default" for the repo\'s default branch, or for example "base": "develop"',
    );
  }
  if (file === "user") {
    readSettings(root, layer, report);
  }
  const layouts = root["layouts"];
  if (layouts !== undefined && !isRecord(layouts)) {
    report("layouts", "must be an object of named layouts", 'write "layouts": { "default": { "tabs": [{ "panes": [{}] }] } }');
  } else if (layouts !== undefined) {
    for (const [name, value] of Object.entries(layouts)) {
      if (hidesCharacter(name, `layouts.${visible(name)}`, report)) {
        continue;
      }
      const layout = parseLayout(value, `layouts.${name}`, report);
      if (layout !== null) {
        layer.layouts.push({ name, origin: file, layout });
      }
    }
  }
  const projects = file === "user" ? readProjects(root["projects"], byName(layer.layouts), report) : null;
  if (projects !== null) {
    layer.settings.projects = projects;
  }
  const rules = root["rules"];
  if (rules !== undefined && !Array.isArray(rules)) {
    report("rules", "must be a list of rules", 'write "rules": [{ "source": "pr", "layout": "review" }]');
  } else if (rules !== undefined) {
    for (const [index, value] of rules.entries()) {
      const rule = parseRule(/** @type {unknown} */ (value), `rules[${String(index)}]`, file, report);
      if (rule !== null) {
        layer.rules.push(rule);
      }
    }
  }
  return layer;
}

/**
 * @param {unknown} value
 * @param {string} place
 * @param {Report} report
 * @returns {string[] | null}  The folders that are full paths or start at the home folder; null when the key is absent or not a list.
 */
function folderList(value, place, report) {
  if (value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    report(place, "must be a list of folders", `write "${place.split(".").at(-1) ?? place}": ["~/code"]`);
    return null;
  }
  return value.flatMap((/** @type {unknown} */ folder, index) => {
    const at = `${place}[${String(index)}]`;
    if (typeof folder !== "string" || !(folder.startsWith("/") || folder === "~" || folder.startsWith("~/"))) {
      report(at, "must be a full path, or start with ~/ for the home folder", 'write for example "~/code" or "/srv/code"');
      return [];
    }
    if (hasControlCharacter(folder)) {
      report(at, "must not hold a control character, such as a line break", "write the folder's path on one line");
      return [];
    }
    return hidesCharacter(folder, at, report) ? [] : [folder];
  });
}

/**
 * The settings only the person's own file may set.
 *
 * @param {Record<string, unknown>} root
 * @param {Layer} layer
 * @param {Report} report
 */
function readSettings(root, layer, report) {
  const engine = root["engine"];
  if (engine === "git" || engine === "worktrunk") {
    layer.settings.engine = engine;
  } else if (engine !== undefined) {
    report("engine", 'must be "git" or "worktrunk"', 'write "engine": "git" for plain git worktree, or "worktrunk" for wt');
  }
  const roots = folderList(root["roots"], "roots", report);
  if (roots !== null) {
    layer.settings.roots = roots;
  }
  const depth = root["root_depth"];
  if (isCount(depth) && depth <= MOST_ROOT_DEPTH) {
    layer.settings.rootDepth = depth;
  } else if (depth !== undefined) {
    report("root_depth", `must be a whole number from 1 to ${String(MOST_ROOT_DEPTH)}`, 'write for example "root_depth": 3');
  }
  const machines = root["machines"];
  if (isRecord(machines)) {
    /** @type {Record<string, string[]>} */
    const machineRoots = {};
    for (const [name, value] of Object.entries(machines)) {
      const place = `machines.${visible(name)}`;
      if (hidesCharacter(name, place, report)) {
        continue;
      }
      if (!isRecord(value)) {
        report(place, "must be an object", `write "${name}": { "roots": ["/srv/code"] }`);
        continue;
      }
      reportUnknownKeys(value, ["roots"], place, report);
      const found = folderList(value["roots"], `${place}.roots`, report);
      if (found !== null) {
        machineRoots[name] = found;
      }
    }
    layer.settings.machineRoots = machineRoots;
  } else if (machines !== undefined) {
    report("machines", "must be an object of machines by name", 'write "machines": { "nas": { "roots": ["/srv/code"] } }');
  }
  const interval = settings(root, "fetch", SECTION_KEYS.fetch, report)["interval_minutes"];
  if (typeof interval === "number" && interval >= 0) {
    layer.settings.fetchIntervalMinutes = interval;
  } else if (interval !== undefined) {
    report(
      "fetch.interval_minutes",
      "must be a number of minutes, 0 or more",
      'write for example "interval_minutes": 5, or 0 to never fetch in the background',
    );
  }
  const list = settings(root, "list", SECTION_KEYS.list, report);
  for (const [key, field] of /** @type {const} */ ([
    ["pr_rows", "pullRows"],
    ["branch_rows", "branchRows"],
  ])) {
    const rows = list[key];
    if (isCount(rows)) {
      layer.settings[field] = rows;
    } else if (rows !== undefined) {
      report(`list.${key}`, "must be a whole number, 1 or more", `write for example "${key}": 5`);
    }
  }
  const pr = settings(root, "pr", SECTION_KEYS.pr, report);
  const scope = pr["default_scope"];
  if (scope === "auto" || scope === "mine" || scope === "review" || scope === "all") {
    layer.settings.pullScope = scope;
  } else if (scope !== undefined) {
    report(
      "pr.default_scope",
      'must be "auto", "mine", "review" or "all"',
      'write "default_scope": "auto" to open on the pull requests waiting for your review when there are any, else your own',
    );
  }
  const limit = pr["limit"];
  if (isCount(limit)) {
    layer.settings.pullLimit = limit;
  } else if (limit !== undefined) {
    report("pr.limit", "must be a whole number, 1 or more", 'write for example "limit": 100');
  }
  const refresh = pr["refresh_minutes"];
  if (typeof refresh === "number" && refresh >= 0) {
    layer.settings.pullRefreshMinutes = refresh;
  } else if (refresh !== undefined) {
    report(
      "pr.refresh_minutes",
      "must be a number of minutes, 0 or more",
      'write for example "refresh_minutes": 2, or 0 to read them again only when you refresh',
    );
  }
}

/**
 * @param {NamedLayout[]} layouts  In the order their files are read.
 * @returns {[NamedLayout, ...NamedLayout[]]}  Spacr's own layout and these, each name once: a later layout replaces an earlier one of the same name.
 */
function byName(layouts) {
  /** @type {[NamedLayout, ...NamedLayout[]]} */
  const named = [BUILT_IN_LAYOUT];
  for (const layout of layouts) {
    const at = named.findIndex((known) => known.name === layout.name);
    named.splice(at === -1 ? named.length : at, at === -1 ? 0 : 1, layout);
  }
  return named;
}

/**
 * Reads the projects, each one alone: a project that is wrong is reported and
 * skipped, and the rest are kept.
 *
 * @param {unknown} value
 * @param {NamedLayout[]} layouts  Spacr's own and the person's.
 * @param {Report} report
 * @returns {Project[] | null}  null when the key is absent or not a list.
 */
function readProjects(value, layouts, report) {
  const example = 'write "projects": [{ "name": "Setup", "folder": "~" }]';
  if (value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    report("projects", "must be a list of projects", example);
    return null;
  }
  const names = layouts.map((layout) => layout.name);
  /** @type {unknown[]} */
  const items = value;
  /** @type {Project[]} */
  const projects = [];
  for (const [index, item] of items.entries()) {
    const place = `projects[${String(index)}]`;
    if (!isRecord(item)) {
      report(place, "must be an object", example);
      continue;
    }
    reportUnknownKeys(item, PROJECT_KEYS, place, report);
    const { name, folder: written, machine } = item;
    let valid = true;
    if (typeof name !== "string" || name.trim() === "") {
      report(inside(place, "name"), 'must be a name, such as "Setup"', 'write "name": "Setup"');
      valid = false;
    } else if (hasControlCharacter(name)) {
      report(inside(place, "name"), "must not hold a control character, such as a line break", "write the name on one line");
      valid = false;
    } else if (hidesCharacter(name, inside(place, "name"), report)) {
      valid = false;
    }
    if (typeof written !== "string" || !(written.startsWith("/") || written === "~" || written.startsWith("~/"))) {
      report(
        inside(place, "folder"),
        "must be a full path, or ~, or start with ~/ for the home folder",
        'write for example "~" or "/srv/notes"',
      );
      valid = false;
    } else if (hasControlCharacter(written)) {
      report(inside(place, "folder"), "must not hold a control character, such as a line break", "write the folder's path on one line");
      valid = false;
    } else if (hidesCharacter(written, inside(place, "folder"), report)) {
      valid = false;
    }
    const given = optionalText(item, "layout", place, report);
    const wanted = given ?? "default";
    const found = given === undefined ? undefined : layouts.find((known) => known.name === wanted);
    /** @type {NamedLayout | null} */
    let layout = null;
    if (given !== undefined && found === undefined) {
      const like = closest(wanted, names);
      report(
        inside(place, "layout"),
        `no layout named ${JSON.stringify(wanted)}${like === null ? "" : ` — did you mean ${JSON.stringify(like)}?`}`,
        `write one of: ${names.join(", ")}; a project can't use a layout from a repo's .spacr.json`,
      );
    } else if (found !== undefined && found.layout.tabs[0].pane.cwd !== null) {
      report(
        given === null ? place : inside(place, "layout"),
        `${JSON.stringify(found.name)} starts its first pane in a folder of its own (cwd), and a project's space has to start in the project's folder`,
        'remove "cwd" from the first pane of its first tab, or name another layout',
      );
    } else if (found !== undefined) {
      layout = found;
    }
    if (machine !== undefined && (typeof machine !== "string" || machine === "")) {
      report(inside(place, "machine"), 'must be a machine\'s name, such as "nas"', "leave it out for this computer");
      valid = false;
    } else if (typeof machine === "string" && hidesCharacter(machine, inside(place, "machine"), report)) {
      valid = false;
    }
    const description = optionalText(item, "description", place, report);
    if (!valid || typeof name !== "string" || typeof written !== "string" || layout === null || description === undefined) {
      continue;
    }
    const folder = written.replace(/(.)\/+$/, "$1");
    const on = typeof machine === "string" ? machine : null;
    const named = projects.find((known) => known.name === name);
    const same = projects.find((known) => known.machine === on && known.folder === folder);
    if (named !== undefined) {
      report(inside(place, "name"), `${JSON.stringify(name)} is already the name of ${named.place}`, "give each project its own name");
    } else if (same !== undefined) {
      report(
        inside(place, "folder"),
        `is already the folder of ${same.place} (${JSON.stringify(same.name)}) on ${on ?? "this computer"}`,
        "one project per folder; Enter would open the same space for both",
      );
    } else {
      projects.push({ name, folder, machine: on, description, layout, place });
    }
  }
  return projects;
}

/**
 * The config, in three layers, later winning: spacr's built-in settings, the
 * person's config.json, and the repo's .spacr.json, which may set only
 * layouts, rules and the base of new branches. Whatever is wrong is reported
 * and skipped, so the result is always usable. A rule of the person's naming
 * a layout neither file defines is skipped without a word, as another repo's
 * file may define it, unless the rule is for this repo on this machine, or
 * is for every repo and the name is a typo or two away from a layout.
 *
 * @param {string | null} userText  The person's config.json; null when there is none.
 * @param {string | null} [repoText]  The repo's .spacr.json; null when there is none.
 * @param {{ repo: string, machine: string | null } | null} [here]  The repo being read and its machine; null outside a repo.
 * @returns {{ config: Config, problems: ConfigProblem[] }}
 */
export function parseConfig(userText, repoText = null, here = null) {
  /** @type {ConfigProblem[]} */
  const problems = [];
  /** @type {Layer[]} */
  const layers = [];
  /** @type {string | null} */
  let ownNewBranchBase = null;
  if (userText !== null) {
    const own = parseLayer(userText, "user", reporter("user", problems));
    layers.push(own);
    ownNewBranchBase = own.settings.newBranchBase ?? null;
  }
  if (repoText !== null && utf8Length(repoText) > REPO_FILE_LIMIT) {
    problems.push({
      file: "repo",
      place: "",
      problem: `is larger than ${String(REPO_FILE_LIMIT / 1024)} KiB`,
      fix: "make it smaller; until then spacr skips this file",
    });
  } else if (repoText !== null) {
    layers.push(parseLayer(repoText, "repo", reporter("repo", problems)));
  }
  const layouts = byName(layers.flatMap((layer) => layer.layouts));
  const names = layouts.map((layout) => layout.name);
  /** @type {Rule[]} */
  const rules = [];
  for (const { place, ...rule } of [...layers].reverse().flatMap((layer) => layer.rules)) {
    const like = closest(rule.layout, names);
    const forHere =
      here !== null &&
      rule.repo !== null &&
      globMatches(rule.repo, here.repo) &&
      (rule.machine === null || rule.machine === (here.machine ?? ""));
    if (names.includes(rule.layout)) {
      rules.push(rule);
    } else if (rule.origin === "repo" || forHere || (rule.repo === null && like !== null)) {
      problems.push({
        file: rule.origin === "repo" ? "repo" : "user",
        place: `${place}.layout`,
        problem: `no layout named ${JSON.stringify(rule.layout)}${like === null ? "" : ` — did you mean ${JSON.stringify(like)}?`}`,
        fix: `write one of: ${names.join(", ")}${rule.origin === "repo" ? "" : "; it is fine as it is if another repo's .spacr.json defines it"}`,
      });
    }
  }
  rules.push(BUILT_IN_RULE);
  const settings = layers.reduce((soFar, layer) => ({ ...soFar, ...layer.settings }), BUILT_IN_SETTINGS);
  return { config: { layouts, rules, ...settings, ownNewBranchBase }, problems };
}
