/** The values a layout's text can use, written `{{ name }}`. */
export const VARIABLES = /** @type {const} */ ([
  "repo",
  "repo_path",
  "branch",
  "base",
  "worktree",
  "source",
  "machine",
  "pr.number",
  "pr.title",
  "pr.url",
  "pr.author",
  "pr.head",
  "pr.base",
]);

/** @typedef {(typeof VARIABLES)[number]} Variable */

/** @typedef {Record<Variable, string | null>} Values  null: not known yet; the text keeps the variable as it is written. */

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;
const CONTROL = /\p{Cc}/gu;
const INVISIBLE = /[\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * @param {string} name
 * @returns {name is Variable}
 */
function isVariable(name) {
  return VARIABLES.some((variable) => variable === name);
}

/**
 * @param {string} text
 * @returns {boolean}  Whether it holds a character that is a key, not a letter, when typed into a terminal.
 */
export function hasControlCharacter(text) {
  return text.search(CONTROL) !== -1;
}

/**
 * @param {string} text
 * @returns {string}  The text with each character that is not drawn, or that turns the text after it around, drawn as its code, such as `⟨U+202E⟩`.
 */
export function visible(text) {
  return text.replace(INVISIBLE, (character) => `⟨U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`);
}

/**
 * @param {string} text
 * @returns {string | null}  The first character that is not drawn, or that turns the text after it around, drawn as its code; null when there is none.
 */
export function invisibleCharacter(text) {
  const at = text.search(INVISIBLE);
  return at === -1 ? null : visible(String.fromCodePoint(text.codePointAt(at) ?? 0));
}

/**
 * How a typed command is read: by sh, bash and zsh with comments; by an
 * interactive zsh, which reads `#` as a letter unless `interactive_comments`
 * is set; and by fish 3.4+, where `\'` and `\\` are escapes inside single
 * quotes too, `(` and `$(` substitute a command, and a backquote, `${` and
 * `$((` mean nothing.
 */
const READINGS = /** @type {const} */ ([
  { fish: false, comments: true },
  { fish: false, comments: false },
  { fish: true, comments: true },
]);

/** Words that come before a command's own word without being it, in sh, bash, zsh or fish. */
const PREFIXES = [
  "builtin",
  "command",
  "exec",
  "time",
  "noglob",
  "nocorrect",
  "-",
  "!",
  "{",
  "if",
  "then",
  "else",
  "elif",
  "while",
  "until",
  "do",
  "not",
  "and",
  "or",
  "begin",
];

/**
 * Builtins that run a word after them as code, do arithmetic on it, or load
 * the file or function it names. zsh was seen to run `a[$(…)]` given to
 * `shift`, `return`, `exit`, `logout`, `break`, `continue` and `repeat`, and
 * bash 3.2 to run `($(…))` given as `x=` to `declare` or `typeset` when `x`
 * already holds an array; the others do so by design.
 */
const EVALUATING = [
  "eval",
  "declare",
  "typeset",
  "emulate",
  "trap",
  "let",
  "alias",
  "unset",
  "integer",
  "float",
  "source",
  ".",
  "fc",
  "sched",
  "bindkey",
  "bind",
  "complete",
  "compgen",
  "compctl",
  "zle",
  "zmodload",
  "autoload",
  "coproc",
  "repeat",
  "shift",
  "return",
  "exit",
  "logout",
  "break",
  "continue",
];

/** Programs that run the command given after them, which a shell script can turn back into a builtin. */
const WRAPPERS = ["env", "nohup", "nice", "sudo", "doas", "timeout", "caffeinate", "stdbuf", "xargs"];

/** Builtins that take a word as a variable's name, whose subscript is evaluated, unless an `=` comes before it in that word. */
const NAMING = ["read", "mapfile", "readarray", "getopts", "vared", "getln", "zparseopts", "local", "readonly", "export"];

/**
 * Builtins that do arithmetic on, or run, every word after them when given an
 * option holding one of these letters: an integer, a float, a reference to a
 * variable's name or an array, whose `(…)` value is read as code; a prompt, a
 * line to edit or a format; code to run.
 */
const EVALUATING_WITH = new Map([
  ["local", "inEFaA"],
  ["readonly", "inEFaA"],
  ["export", "inEFaA"],
  ["print", "Pzf"],
  ["zstyle", "e"],
]);

/** Builtins whose word right after one of these options is a variable's name. */
const NAMED_AFTER = new Map([
  ["test", ["-v", "-R"]],
  ["[", ["-v", "-R"]],
  ["print", ["-v"]],
  ["printf", ["-v"]],
  ["strftime", ["-s"]],
  ["set", ["-A", "+A"]],
]);

/** Loops whose first word is the name of the variable they set. */
const LOOPS = ["for", "select", "foreach"];

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
const REDIRECTION = /^\d*[<>]/;
const REDIRECTION_ALONE = /^\d*[<>]+[&|]?$/;
// cspell:ignore dioux Lqjzt
/** A printf conversion that reads its argument as a number, which zsh evaluates as arithmetic, or a width or precision `*` read from one. */
const NUMERIC_FORMAT = /%[^a-zA-Z%]*[hlLqjzt]*[diouxXaAeEfFgG*]/;

const QUOTED = "write it on its own, with no quotes, backslash, $ or ! around it; spacr quotes every value itself";
const INSIDE = "move it out into a plain argument of its own; spacr quotes every value itself";
const RUN = "give it as a plain argument to a command that only reads it, such as echo, git or gh";
const NAME = "use a fixed variable name there, and give the value as a plain argument";
const FORMAT = "give printf a fixed %s format before it, as in printf '%s\\n' {{ pr.title }}";
const UNFOLLOWED = "write the command more plainly, or put the value in a command of its own";

/**
 * A shell context the reading is in. `refuses`: where every placeholder
 * inside is, when each is refused; empty when none is. `list`: the elements of
 * an array assignment `a=(…)`, which run no command in sh, bash or zsh; fish
 * reads the same `(…)` as a command. `from`: where it opened. `words`:
 * the words of its simple command so far. `assigned`: whether the word under
 * way holds an unquoted `=`.
 *
 * @typedef {{ closer: string, refuses: string, list: boolean, from: number, quote: string, escaped: boolean, wordStart: number, words: string[], assigned: boolean }} Context
 */

/**
 * @typedef {object} Refusal
 * @property {string} placeholder  As it is written.
 * @property {string} where  Where it is, to follow "{{ x }} is", such as "inside quotes" or "after eval".
 * @property {string} fix  How to write it instead.
 */

/**
 * A placeholder spacr cannot show to stay one plain argument once filled in.
 * Its value is typed as one single-quoted word, which holds only where the
 * shell reads it once. It does not hold:
 *
 * - inside quotes, or right after a backslash, `$` or `!`;
 * - inside `${…}`, `$((…))`, `((…))`, `[[…]]`, a subscript or glob class
 *   `[…]` that is not the word `[`, backquotes, a `(…)` stuck to the word
 *   before it (a zsh glob qualifier such as `*(e:…:)`, an extended glob such
 *   as `@(…)`) or a zsh glob flag `(#…)`, or `$(…)` within double quotes;
 * - in a word after a `{` or right after a lone `~`;
 * - as a command's own word, or in a command whose own word is not plain;
 * - after a builtin that runs it, does arithmetic on it or takes it as a
 *   variable's name (`EVALUATING`, `EVALUATING_WITH`, `NAMING`,
 *   `NAMED_AFTER`, `LOOPS`), also when a program in `WRAPPERS` runs that
 *   builtin, or in `printf` with a numeric format.
 *
 * A command is told by the last part of its path, so `/usr/bin/read` is
 * `read`. What the reading cannot follow — a here-document, `$[…]`, a quote
 * or substitution that is not closed, a `)` that closes nothing, a quote
 * inside `$((…))`, an apostrophe inside `${…}` within double quotes — refuses
 * the first placeholder. This finds the places known to read a value again;
 * it does not prove a command safe.
 *
 * @param {string} command  A template without problems.
 * @returns {Refusal | null}  The first placeholder that is not shown to stay one word, and why; null when each is.
 */
export function quotedPlaceholder(command) {
  const placeholders = new Map(Array.from(command.matchAll(PLACEHOLDER), (match) => [match.index, match[0]]));
  const [first = null] = placeholders.values();
  if (first === null) {
    return null;
  }
  /** @param {string} word */
  const plain = (word) => word.replace(/['"\\]/g, "");
  /** @param {string} word */
  const named = (word) => plain(word).split("/").at(-1) ?? "";
  /**
   * @param {string} what
   * @returns {Refusal}
   */
  const unfollowed = (what) => ({ placeholder: first, where: `in a command with ${what}, which spacr cannot follow`, fix: UNFOLLOWED });
  for (const { fish, comments } of READINGS) {
    /** @type {Context[]} */
    const outer = [];
    /** @type {Context} */
    let context = { closer: "", refuses: "", list: false, from: 0, quote: "", escaped: false, wordStart: -1, words: [], assigned: false };
    let index = 0;
    /**
     * @param {string} closer
     * @param {string} refuses
     * @param {boolean} [list]
     */
    const open = (closer, refuses, list = false) => {
      outer.push(context);
      context = { closer, refuses, list, from: index, quote: "", escaped: false, wordStart: -1, words: [], assigned: false };
    };
    const close = () => {
      context = outer.pop() ?? context;
    };
    while (index < command.length) {
      const character = command.charAt(index);
      if (context.quote === "" && !context.escaped) {
        if (/[\s;&|]/.test(character) && !(character === "&" && /[<>]/.test(command.charAt(index - 1)))) {
          if (context.wordStart !== -1) {
            const word = command.slice(context.wordStart, index);
            context.words = word.startsWith("(") || word.startsWith("[[") || plain(word) === "{" ? [] : [...context.words, word];
            context.wordStart = -1;
            context.assigned = false;
          }
          if (/[;&|\n]/.test(character)) {
            context.words = [];
          }
        } else {
          if (context.wordStart === -1) {
            context.wordStart = index;
          }
          if (character === "=") {
            context.assigned = true;
          }
        }
      }
      const placeholder = placeholders.get(index);
      if (placeholder !== undefined) {
        const at = index;
        /**
         * @param {Context} each
         * @returns {{ where: string, fix: string } | null}
         */
        const unsafe = (each) => {
          if (each.refuses !== "") {
            return { where: each.refuses, fix: INSIDE };
          }
          if (each.list) {
            return null;
          }
          const sofar = each.wordStart === -1 ? "" : plain(command.slice(each.wordStart, at));
          let word = 0;
          while (word < each.words.length) {
            const here = plain(each.words[word] ?? "");
            if (REDIRECTION_ALONE.test(here)) {
              word += 2;
            } else if (REDIRECTION.test(here) || ASSIGNMENT.test(here)) {
              word += 1;
            } else if (PREFIXES.includes(here)) {
              word += 1;
              let option = plain(each.words[word] ?? "");
              while (here !== "-" && option.startsWith("-")) {
                if (here === "command" && /[vV]/.test(option)) {
                  return null;
                }
                word += here === "exec" && option.endsWith("a") ? 2 : 1;
                option = plain(each.words[word] ?? "");
              }
            } else {
              break;
            }
          }
          if (word > each.words.length) {
            return null;
          }
          if (word === each.words.length) {
            return ASSIGNMENT.test(sofar) || REDIRECTION.test(sofar) || sofar.startsWith("(")
              ? null
              : { where: "the command itself", fix: RUN };
          }
          const raw = each.words[word] ?? "";
          const name = named(raw);
          if (/[$`*?{}]/.test(raw) || (raw.includes("[") && plain(raw) !== "[")) {
            return { where: `in a command whose name spacr cannot know, ${raw}`, fix: RUN };
          }
          const rest = each.words.slice(word + 1).map(plain);
          if (WRAPPERS.includes(name)) {
            const wrapped = rest
              .map(named)
              .find((later) => EVALUATING.includes(later) || NAMING.includes(later) || ["builtin", "command", "exec"].includes(later));
            return wrapped === undefined ? null : { where: `after ${name} … ${wrapped}`, fix: RUN };
          }
          if (EVALUATING.includes(name)) {
            return { where: `after ${name}`, fix: RUN };
          }
          const letters = EVALUATING_WITH.get(name) ?? "";
          const evaluating = rest.find(
            (option) => /^[-+]/.test(option) && Array.from(letters).some((letter) => option.slice(1).includes(letter)),
          );
          if (evaluating !== undefined) {
            return { where: `after ${name} ${evaluating}`, fix: RUN };
          }
          const target = REDIRECTION.test(sofar) || REDIRECTION_ALONE.test(rest.at(-1) ?? "");
          if (NAMING.includes(name) && !each.assigned && !target) {
            return { where: `a variable's name for ${name}`, fix: NAME };
          }
          const naming = (NAMED_AFTER.get(name) ?? []).find((option) => rest.at(-1) === option || sofar.startsWith(option));
          if (naming !== undefined) {
            return { where: `a variable's name for ${name} ${naming}`, fix: NAME };
          }
          if (LOOPS.includes(name) && rest.length === 0) {
            return { where: `the loop variable of ${name}`, fix: NAME };
          }
          if (name !== "printf") {
            return null;
          }
          let skipped = rest[0] === "-v" ? 2 : 0;
          skipped += rest[skipped] === "--" ? 1 : 0;
          const format = each.words[word + 1 + skipped] ?? "";
          if (rest.length <= skipped) {
            return { where: "printf's format", fix: FORMAT };
          }
          if (format.startsWith("-")) {
            return { where: `after printf ${format}`, fix: FORMAT };
          }
          if (/[$`{]/.test(format)) {
            return { where: "after a printf format spacr cannot read", fix: FORMAT };
          }
          return NUMERIC_FORMAT.test(plain(format))
            ? { where: `after printf ${plain(format)}, whose number conversions zsh evaluates`, fix: FORMAT }
            : null;
        };
        const before = command.charAt(index - 1);
        const word = plain(command.slice(context.wordStart, index)).replace(PLACEHOLDER, "");
        /** @type {{ where: string, fix: string } | null} */
        let refusal;
        if (context.quote !== "" || outer.some((each) => each.quote !== "")) {
          refusal = { where: "inside quotes", fix: QUOTED };
        } else if (context.escaped) {
          refusal = { where: "after a backslash", fix: QUOTED };
        } else if (before === "$" || before === "!") {
          refusal = { where: `right after ${before}`, fix: QUOTED };
        } else if (word.includes("{")) {
          refusal = { where: "in a word after a {, which brace expansion reads", fix: INSIDE };
        } else if (word === "~") {
          refusal = { where: "right after ~", fix: QUOTED };
        } else {
          refusal = [context, ...[...outer].reverse()].map(unsafe).find((each) => each !== null) ?? null;
        }
        if (refusal !== null) {
          return { placeholder, ...refusal };
        }
        index += placeholder.length;
        continue;
      }
      const unquoted = context.quote === "";
      let step = 1;
      if (context.escaped) {
        context.escaped = false;
      } else if (context.quote === "'" || context.quote === "$'") {
        if (character === "\\" && (fish || context.quote === "$'")) {
          context.escaped = true;
        } else if (character === "'") {
          context.quote = "";
        }
      } else if (character === "\\") {
        context.escaped = true;
      } else if (character === '"' && context.closer === "))") {
        return unfollowed("a quote inside $((…))");
      } else if (character === '"') {
        context.quote = unquoted ? '"' : "";
      } else if (!fish && character === "`") {
        const length = /^`(?:\\[\s\S]|[^\\`])*`/.exec(command.slice(index))?.[0].length;
        if (length === undefined) {
          return unfollowed("a backquote that is not closed");
        }
        for (const [at, inside] of placeholders) {
          if (at > index && at < index + length) {
            return { placeholder: inside, where: "inside backquotes", fix: INSIDE };
          }
        }
        step = length;
      } else if (command.startsWith("$(", index)) {
        const arithmetic = !fish && command.startsWith("$((", index);
        open(arithmetic ? "))" : ")", arithmetic ? "inside $((…))" : "");
        step = arithmetic ? 3 : 2;
      } else if (!fish && command.startsWith("${", index) && !placeholders.has(index + 1)) {
        open("}", "inside ${…}");
        step = 2;
      } else if (!fish && command.startsWith("$[", index)) {
        return unfollowed("$[…]");
      } else if (unquoted) {
        if (!fish && command.startsWith("<<<", index)) {
          step = 3;
        } else if (!fish && command.startsWith("<<", index)) {
          return unfollowed("a here-document");
        } else if (character === "'") {
          const around = [...outer].reverse().find((each) => each.quote !== "" || each.closer !== "}");
          if (!fish && (context.closer === "))" || (context.closer === "}" && around?.quote === '"'))) {
            return unfollowed("an apostrophe inside $((…)), or inside ${…} within double quotes");
          }
          context.quote = !fish && command.charAt(index - 1) === "$" ? "$'" : "'";
        } else if (character === "(") {
          const before = command.charAt(index - 1);
          const stuck = !fish && !/^[\s;&|($<>=]?$/.test(before);
          const list = !fish && before === "=" && context.wordStart < index - 1;
          const arithmetic = !stuck && !list && !fish && command.charAt(index + 1) === "(";
          const flag = !fish && command.charAt(index + 1) === "#";
          open(
            arithmetic ? "))" : ")",
            stuck
              ? "inside a glob qualifier or extended glob, such as *(…) or @(…)"
              : arithmetic
                ? "inside ((…))"
                : flag
                  ? "inside a zsh glob flag (#…)"
                  : "",
            list,
          );
          step = arithmetic ? 2 : 1;
        } else if (
          !fish &&
          command.startsWith("[[", index) &&
          /^[\s;&|(]?$/.test(command.charAt(index - 1)) &&
          /^\s$/.test(command.charAt(index + 2))
        ) {
          open("]]", "inside [[ … ]]");
          step = 2;
        } else if (
          context.closer === "]]" &&
          command.startsWith("]]", index) &&
          /^\s$/.test(command.charAt(index - 1)) &&
          /^[\s;&|)]?$/.test(command.charAt(index + 2))
        ) {
          close();
          step = 2;
        } else if (
          !fish &&
          character === "[" &&
          !(/^[\s;&|(]?$/.test(command.charAt(index - 1)) && /^\s?$/.test(command.charAt(index + 1)))
        ) {
          open("]", "inside a subscript or glob class […]");
        } else if (
          character === "]" &&
          context.closer === "]" &&
          index > context.from + 1 &&
          !(index === context.from + 2 && /[!^]/.test(command.charAt(context.from + 1)))
        ) {
          close();
        } else if (character === ")" && context.closer === ")") {
          close();
        } else if (character === ")" && context.closer === "))" && command.charAt(index + 1) === ")") {
          close();
          step = 2;
        } else if (character === ")" && context.closer !== "}") {
          return {
            placeholder: first,
            where: "in a command with a ) that closes nothing, such as a case pattern written main)",
            fix: "write a case pattern as (main), not main)",
          };
        } else if (!fish && context.closer === "}" && character === "{") {
          open("}", "inside ${…}");
        } else if (!fish && context.closer === "}" && character === "}") {
          close();
        } else if (comments && character === "#" && /^[\s;&|()<>]?$/.test(command.charAt(index - 1))) {
          const end = command.indexOf("\n", index);
          step = (end === -1 ? command.length : end) - index;
        }
      }
      index += step;
    }
    if (outer.length > 0 || context.quote !== "" || context.escaped) {
      return unfollowed("a quote, bracket or substitution that is not closed");
    }
  }
  return null;
}

/**
 * @param {string} text
 * @returns {{ problem: string, fix: string } | null}  What is wrong with the text's variables; null when each is one spacr fills in.
 */
export function templateProblem(text) {
  for (const [, name = ""] of text.matchAll(PLACEHOLDER)) {
    if (!isVariable(name)) {
      return { problem: `uses {{ ${name} }}, which is not a value spacr knows`, fix: `use one of: ${VARIABLES.join(", ")}` };
    }
  }
  const rest = text.replace(PLACEHOLDER, "");
  if (rest.includes("{{") || rest.includes("}}")) {
    return { problem: 'has a "{{" or "}}" that is not part of a variable', fix: "write a variable as {{ branch }}" };
  }
  return null;
}

/**
 * @param {string} text  A template without problems.
 * @param {Values} values
 * @param {(value: string) => string} put  How a value goes into the text.
 * @returns {string}
 */
export function fill(text, values, put) {
  return text.replace(PLACEHOLDER, (whole, /** @type {string} */ name) => {
    const value = isVariable(name) ? values[name] : null;
    return value === null ? whole : put(value);
  });
}

/**
 * A value as one shell word. Fish reads `\` and `'` as escapes even inside
 * single quotes, so neither is ever put inside them; the word then reads the
 * same in sh, bash, zsh and fish.
 *
 * @param {string} value
 */
export function shellWord(value) {
  return `'${value.replace(/['\\]/g, (character) => `'\\${character}'`)}'`;
}

/**
 * @param {string} value
 * @returns {string}  The value with each control character made a space.
 */
export function oneLine(value) {
  return value.replace(CONTROL, " ");
}

/**
 * A value as one shell word to be typed into a terminal. There a control
 * character is a key, not a letter: a line break would submit the line, and
 * Ctrl-U or Delete could erase the quote before it. Each is typed as a space.
 *
 * @param {string} value
 */
export function typedWord(value) {
  return shellWord(oneLine(value));
}
