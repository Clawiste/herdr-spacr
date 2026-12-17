const FORBIDDEN = [" ", "~", "^", ":", "?", "*", "[", "\\"];
const FORBIDDEN_PAIRS = ["..", "//", "@{"];

/**
 * Git's own rules for a branch name (`git check-ref-format --branch`), so the
 * person is told what is wrong while typing and not by a failed `git` later.
 *
 * @param {string} name
 * @returns {string | null}  What is wrong with the name; null when git accepts it.
 */
export function branchNameProblem(name) {
  if (name === "") {
    return "it is empty";
  }
  if (name === "HEAD") {
    return 'git keeps "HEAD" for itself';
  }
  if (name.startsWith("-")) {
    return 'it starts with "-"';
  }
  for (const character of name) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) {
      return "it contains a control character";
    }
    if (FORBIDDEN.includes(character)) {
      return character === " " ? "it contains a space" : `it contains "${character}"`;
    }
  }
  const pair = FORBIDDEN_PAIRS.find((candidate) => name.includes(candidate));
  if (pair !== undefined) {
    return `it contains "${pair}"`;
  }
  if (name.startsWith("/") || name.endsWith("/")) {
    return 'it starts or ends with "/"';
  }
  if (name.endsWith(".")) {
    return 'it ends with "."';
  }
  for (const part of name.split("/")) {
    if (part.startsWith(".")) {
      return `"${part}" starts with "."`;
    }
    if (part.endsWith(".lock")) {
      return `"${part}" ends with ".lock"`;
    }
  }
  return null;
}
