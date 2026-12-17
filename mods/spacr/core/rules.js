/**
 * What a rule is matched against.
 *
 * @typedef {object} RuleFacts
 * @property {import("./config.js").RuleSource} source
 * @property {string} repo  The repo's name.
 * @property {string | null} branch  null for a checkout on no branch.
 * @property {string | null} machine  null for this computer.
 */

/**
 * @param {string} pattern  `*` stands for any run of characters, `?` for any one.
 * @param {string} text
 */
export function globMatches(pattern, text) {
  let at = 0;
  let from = 0;
  /** @type {{ at: number, from: number } | null} */
  let star = null;
  while (from < text.length) {
    const next = pattern.charAt(at);
    if (next === "*") {
      star = { at, from };
      at += 1;
    } else if (next !== "" && (next === "?" || next === text.charAt(from))) {
      at += 1;
      from += 1;
    } else if (star === null) {
      return false;
    } else {
      star = { at: star.at, from: star.from + 1 };
      at = star.at + 1;
      from = star.from;
    }
  }
  return /^\**$/.test(pattern.slice(at));
}

/**
 * @param {import("./config.js").Rule} rule
 * @param {RuleFacts} facts
 */
function matches(rule, { source, repo, branch, machine }) {
  return (
    (rule.source === null || rule.source === source) &&
    (rule.repo === null || globMatches(rule.repo, repo)) &&
    (rule.branch === null || (branch !== null && globMatches(rule.branch, branch))) &&
    (rule.machine === null || rule.machine === (machine ?? ""))
  );
}

/**
 * @param {import("./home.js").Source} source
 * @param {import("./github.js").PullHead | null} pull  The pull request the branch holds.
 * @param {{ name: string, machine: string | null }} repo
 * @returns {RuleFacts}  What the rules match a space made from the source against; a pull request's branch is its head branch.
 */
export function ruleFacts(source, pull, repo) {
  return {
    source: source.kind === "new" ? "new" : source.kind === "pull" || pull !== null ? "pr" : "branch",
    repo: repo.name,
    branch: pull?.head ?? (source.kind === "pull" ? null : source.branch),
    machine: repo.machine,
  };
}

/**
 * @param {import("./config.js").Config} config
 * @param {RuleFacts} facts
 * @returns {import("./config.js").NamedLayout}  The layout of the first rule that matches.
 */
export function pickLayout({ layouts, rules }, facts) {
  const name = rules.find((rule) => matches(rule, facts))?.layout;
  return layouts.find((layout) => layout.name === name) ?? layouts[0];
}
