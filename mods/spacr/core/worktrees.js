import { fail, ok } from "./result.js";

const DEFAULT_DIRECTORY = "~/.herdr/worktrees";
// 32-bit FNV-1a, the hash the app's own worktree dialog names symbol-only branches with.
const FNV_OFFSET = 2_166_136_261;
const FNV_PRIME = 16_777_619;

/**
 * The app's own setting for where checkouts go, so spacr's land beside the
 * ones the shipped worktree dialog makes.
 *
 * @param {string | null} settingsText  The app's settings.json; null when there is none.
 * @returns {import("./result.js").Result<string, { problem: string, fix: string }>}  An absolute path, or one starting with `~` for the home of the repo's machine.
 */
export function worktreesDirectory(settingsText) {
  /** @type {unknown} */
  let directory = DEFAULT_DIRECTORY;
  if (settingsText !== null) {
    /** @type {unknown} */
    let settings;
    try {
      settings = JSON.parse(settingsText);
    } catch {
      return fail({ problem: "settings.json is not valid JSON", fix: "fix its syntax; spacr reads worktrees.directory from it" });
    }
    if (typeof settings === "object" && settings !== null && "worktrees" in settings) {
      const { worktrees } = settings;
      if (typeof worktrees === "object" && worktrees !== null && "directory" in worktrees) {
        ({ directory } = worktrees);
      }
    }
  }
  if (typeof directory !== "string" || !(directory.startsWith("/") || directory === "~" || directory.startsWith("~/"))) {
    return fail({
      problem: "worktrees.directory in settings.json must be an absolute path or start with ~/",
      fix: 'write for example "worktrees": { "directory": "~/worktrees" }',
    });
  }
  return ok(directory.replace(/\/+$/, ""));
}

/**
 * Where a branch's checkout goes. The folder is named as the app's own
 * worktree dialog names it, so both make the same folder for the same branch:
 * every run of characters other than letters, digits, `.`, `_` and `-`
 * becomes one dash, dashes at the ends go, and a name with nothing left is
 * `branch-` and a hash of the branch name.
 *
 * @param {string} directory  The worktrees directory with `~` already replaced by a home folder.
 * @param {string} repoName
 * @param {string} branch
 */
export function checkoutPath(directory, repoName, branch) {
  const normalized = branch.normalize("NFC");
  let folder = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  if (folder === "") {
    let hash = FNV_OFFSET;
    for (const character of normalized) {
      hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), FNV_PRIME);
    }
    folder = `branch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
  }
  return `${directory}/${repoName}/${folder}`;
}
