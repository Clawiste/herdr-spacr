import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fill,
  hasControlCharacter,
  invisibleCharacter,
  oneLine,
  quotedPlaceholder,
  shellWord,
  templateProblem,
  typedWord,
  visible,
} from "../../mods/spacr/core/template.js";

const HOSTILE = [
  "'; rm -rf ~; '",
  "$(touch pwned)",
  "`touch pwned`",
  "a[$(touch pwned)]",
  "($(touch pwned))",
  "([0]=$(touch pwned))",
  "'' ; touch pwned ; ''",
  "\\'; touch pwned #",
  "line one\nline two",
  "-rf",
  "--output=/etc/passwd",
  "back\\slash \\' quote",
  "it's",
  "",
  "$HOME ${HOME} %s * ? [a] {a,b} ~ # ; & | > <",
  "\u0015erase\u007fdelete\u0003",
  "ünï 漢字 😀",
];

/** @type {Record<string, string[]>} */
const REFUSED = {
  "inside quotes": [
    "echo '{{ pr.title }}'",
    'echo "{{ pr.title }}"',
    'echo "$(echo "{{ pr.title }}")"',
    'echo "${X:-"{{ pr.title }}"}"',
    'echo "$(( 1 + {{ pr.title }} ))"',
    "echo $'it\\'s {{ pr.title }} '",
    'echo $"{{ pr.title }}"',
    "echo hi # don't {{ pr.title }}",
    "echo hi # it's\necho '{{ pr.title }}'",
  ],
  "after a backslash": ["echo \\{{ pr.title }}"],
  "right after $": ["echo ${{ pr.title }}"],
  "right after !": ["echo !{{ pr.title }}"],
  "right after ~": ["echo ~{{ pr.title }}"],
  "in a word after a {, which brace expansion reads": ["echo {a,{{ pr.title }}}", "echo {a..{{ pr.title }}}", "exec {{{ pr.title }}}>out"],
  "inside backquotes": ["echo `{{ pr.title }}`", 'echo "`echo "{{ pr.title }}"`"'],
  "inside $((…))": ["echo $(( {{ pr.title }} + 1 ))"],
  "inside ((…))": ["(( {{ pr.title }} ))", "for (( i = {{ pr.title }}; i < 2; i++ )); do :; done"],
  "inside ${…}": ["echo ${X:-{{ pr.title }}}"],
  "inside [[ … ]]": ["[[ {{ pr.title }} -eq 0 ]]"],
  "inside a subscript or glob class […]": [
    "echo $HOME[{{ pr.title }}]",
    "a[{{ pr.title }}]=1",
    "a=([{{ pr.title }}]=1)",
    "ls ~[{{ pr.title }}]",
  ],
  "inside a glob qualifier or extended glob, such as *(…) or @(…)": [
    "ls *(e:{{ pr.title }}:)",
    "ls *(+{{ pr.title }})",
    "echo @({{ pr.title }})",
  ],
  "in a command with $[…], which spacr cannot follow": ["echo $[ {{ pr.title }} ]"],
  "in a command with a here-document, which spacr cannot follow": ["cat <<END {{ pr.title }}"],
  "in a command with an apostrophe inside $((…)), or inside ${…} within double quotes, which spacr cannot follow": [
    "echo \"${X:-it's}\" '}\" {{ pr.title }} '",
  ],
  "in a command with a quote, bracket or substitution that is not closed, which spacr cannot follow": [
    "echo '\\' {{ pr.title }} '",
    "echo `'` {{ pr.title }} '",
    "echo $(echo {{ pr.title }}",
  ],
  "in a command with a ) that closes nothing, such as a case pattern written main)": ["case {{ pr.title }} in a) ;; esac"],
  "the command itself": ["{{ pr.title }} --help", "exec {{ pr.title }}", "a=({{ pr.title }})"],
  "in a command whose name spacr cannot know, $E": ["$E {{ pr.title }}"],
  "in a command whose name spacr cannot know, $(echo eval)": ["$(echo eval) {{ pr.title }}"],
  "after eval": [
    "eval echo {{ pr.title }}",
    "eval $(echo {{ pr.title }})",
    "command eval {{ pr.title }}",
    "e'v'al {{ pr.title }}",
    "\\eval {{ pr.title }}",
    '"eval" {{ pr.title }}',
    "builtin eval {{ pr.title }}",
    "X=1 eval {{ pr.title }}",
    "> out eval {{ pr.title }}",
    "if eval {{ pr.title }}; then :; fi",
    "{ eval {{ pr.title }}; }",
    "echo $(eval {{ pr.title }})",
  ],
  "after emulate": ["emulate sh -c {{ pr.title }}"],
  "after trap": ["trap {{ pr.title }} EXIT"],
  "after let": ["let x={{ pr.title }}"],
  "after alias": ["alias x={{ pr.title }}"],
  "after unset": ["unset {{ pr.title }}"],
  "after integer": ["integer n={{ pr.title }}"],
  "after float": ["float f={{ pr.title }}"],
  "after declare": [
    "declare -i n={{ pr.title }}",
    "declare -n ref={{ pr.title }}",
    "declare {{ pr.title }}=1",
    "declare -a a={{ pr.title }}",
    "declare -A a={{ pr.title }}",
    "declare -r x={{ pr.title }}",
  ],
  "after typeset": ["typeset -i n={{ pr.title }}", "typeset -F f={{ pr.title }}"],
  "after local -i": ["local -i n={{ pr.title }}"],
  "after local -a": ["local -a a={{ pr.title }}"],
  "after readonly -a": ["readonly -a a={{ pr.title }}"],
  "after export -a": ["export -a a={{ pr.title }}"],
  "after source": ["source {{ pr.title }}"],
  "after .": [". {{ pr.title }}"],
  "after shift": ["shift {{ pr.title }}"],
  "after return": ["return {{ pr.title }}"],
  "after exit": ["exit {{ pr.title }}"],
  "after logout": ["logout {{ pr.title }}"],
  "after repeat": ["repeat {{ pr.title }} true"],
  "after fc": ["fc -e {{ pr.title }}"],
  "after zmodload": ["zmodload {{ pr.title }}"],
  "after autoload": ["autoload -X {{ pr.title }}"],
  "after coproc": ["coproc {{ pr.title }}"],
  "after print -P": ["print -P {{ pr.title }}"],
  "after print -z": ["print -z {{ pr.title }}"],
  "after zstyle -e": ["zstyle -e ':x' y {{ pr.title }}"],
  "after env … command": ["env command eval {{ pr.title }}"],
  "after nohup … command": ["nohup command eval {{ pr.title }}"],
  "after env … read": ["env read {{ pr.title }}", "env -i /usr/bin/read {{ pr.title }} </dev/null"],
  "after nice … read": ["nice read {{ pr.title }}"],
  "a variable's name for read": ["read {{ pr.title }}", "/usr/bin/read {{ pr.title }}"],
  "a variable's name for export": ["export {{ pr.title }}", "export X=1 {{ pr.title }}"],
  "a variable's name for mapfile": ["mapfile -t {{ pr.title }}"],
  "a variable's name for getopts": ["getopts ab {{ pr.title }}"],
  "a variable's name for vared": ["vared {{ pr.title }}"],
  "a variable's name for printf -v": ["printf -v {{ pr.title }} %s x"],
  "a variable's name for [ -v": ["[ -v {{ pr.title }} ]"],
  "a variable's name for test -R": ["test -R {{ pr.title }}"],
  "a variable's name for set -A": ["set -A {{ pr.title }} x"],
  "a variable's name for print -v": ["print -v {{ pr.title }} x"],
  "the loop variable of for": ["for {{ pr.title }} in a; do :; done"],
  "the loop variable of select": ["select {{ pr.title }} in a; do :; done"],
  "printf's format": ["printf {{ pr.title }}", "printf -v x {{ pr.title }}"],
  "after printf %d, whose number conversions zsh evaluates": ["printf %d {{ pr.title }}"],
  "after printf %*s, whose number conversions zsh evaluates": ["printf '%*s' {{ pr.title }} x"],
};

const ACCEPTED = [
  "echo 'a' \"b\" \\$c {{ pr.title }} --title={{ pr.title }}",
  'echo "$(date)" {{ pr.title }}',
  'echo "${HOME}/x" {{ pr.title }}',
  "echo $(echo {{ pr.title }})",
  "(cd . && echo hi) && echo {{ pr.title }}",
  "cat <<< {{ pr.title }}",
  "echo hi # see {{ pr.title }}",
  "X=$(( 1 + 2 )) echo {{ pr.title }}",
  "echo ${X:-'}'} {{ pr.title }}",
  "echo \\\\{{ pr.title }}",
  "printf '%s\\n' {{ pr.title }}",
  "[ {{ pr.title }} = x ]",
  "echo <(echo {{ pr.title }})",
  "case {{ pr.title }} in (main) echo hi;; esac",
  "evaluate {{ pr.title }}",
  "echo eval-docs trap-test letter aliases {{ pr.title }}",
  "eval true; echo {{ pr.title }}",
  "export FOO={{ pr.title }}",
  "local line={{ pr.title }}",
  "f() { local line={{ pr.title }}; }; f",
  "readonly x={{ pr.title }}",
  "echo eval {{ pr.title }}",
  "set -- {{ pr.title }}",
  "printf '%s %s\\n' a {{ pr.title }}",
  "printf -- '%s' {{ pr.title }}",
  "for each in {{ pr.title }}; do echo $each; done",
  "[ x = {{ pr.title }} ] && echo {{ pr.title }}",
  "[ {{ pr.title }} -eq 1 ]",
  "if [ {{ pr.title }} -gt 0 ]; then echo pr; fi",
  "command echo {{ pr.title }}",
  "command -v {{ pr.title }}",
  "kill %{{ pr.title }}",
  "wait {{ pr.title }}",
  "hash p={{ pr.title }}",
  "echo {{ pr.title }} {{ pr.title }}..{{ pr.title }}",
  "cd ~/{{ pr.title }} || echo {{ pr.title }}",
  "read line < {{ pr.title }}",
];

const ACCEPTED_NOT_RUN = [
  "git log --grep eval {{ pr.title }}",
  "npm run trap {{ pr.title }}",
  "kubectl config unset users.{{ pr.title }}",
  "nohup npm run dev {{ pr.title }}",
  "env FOO=1 printf %s {{ pr.title }}",
  "time npm test {{ pr.title }}",
];

/** @type {import("../../mods/spacr/core/template.js").Values} */
const VALUES = {
  repo: "app",
  repo_path: "/w/app",
  branch: "feat-x",
  base: "main",
  worktree: null,
  source: "branch",
  machine: "",
  "pr.number": "",
  "pr.title": "",
  "pr.url": "",
  "pr.author": "",
  "pr.head": "",
  "pr.base": "",
};

test("each placeholder is filled the way it is asked for; one not known yet stays as it is written", () => {
  expect(fill("git log {{ base }}..{{branch}} -- {{ worktree }}", VALUES, (value) => `<${value}>`)).toBe(
    "git log <main>..<feat-x> -- {{ worktree }}",
  );
});

test("a template may only use the values spacr knows, and no stray braces", () => {
  expect(templateProblem("{{ repo }} {{ pr.title }}")).toBeNull();
  expect(templateProblem("{{ secret }}")?.problem).toBe("uses {{ secret }}, which is not a value spacr knows");
  expect(templateProblem("{{ repo }")?.problem).toBe('has a "{{" or "}}" that is not part of a variable');
  expect(templateProblem("}} {{")?.problem).toBe('has a "{{" or "}}" that is not part of a variable');
});

test("control characters are C0, DEL and C1; each is typed as a space", () => {
  expect(hasControlCharacter("a\tb")).toBe(true);
  expect(hasControlCharacter("a\u009bb")).toBe(true);
  expect(hasControlCharacter("a\u007fb")).toBe(true);
  expect(hasControlCharacter("ünï 漢字 😀")).toBe(false);
  expect(oneLine("a\r\nb\u0003c")).toBe("a  b c");
});

test("a placeholder the shell would read again, or where spacr cannot follow the shell, is found; a plain word is not", () => {
  const refused = Object.entries(REFUSED).flatMap(([where, commands]) => commands.map((command) => [command, "{{ pr.title }}", where]));
  expect(
    refused.map(([command = ""]) => {
      const refusal = quotedPlaceholder(command);
      return [command, refusal?.placeholder, refusal?.where];
    }),
  ).toEqual(refused);
  const accepted = [...ACCEPTED, ...ACCEPTED_NOT_RUN];
  expect(accepted.map((command) => [command, quotedPlaceholder(command)])).toEqual(accepted.map((command) => [command, null]));
  expect(quotedPlaceholder("echo {{ branch }} '{{ pr.title }}'")?.placeholder).toBe("{{ pr.title }}");
  expect(quotedPlaceholder("echo `{{ branch }}` {{ pr.title }}")?.placeholder).toBe("{{ branch }}");
  expect(quotedPlaceholder("read {{ pr.title }}")?.fix).toBe("use a fixed variable name there, and give the value as a plain argument");
});

test("a character that is not drawn, or that turns the text after it around, is drawn as its code", () => {
  expect(visible("Fix \u{202E}gnp.exe\u{200B}\u{2028}")).toBe("Fix ⟨U+202E⟩gnp.exe⟨U+200B⟩⟨U+2028⟩");
  expect(invisibleCharacter("main\u{2066}")).toBe("⟨U+2066⟩");
  expect(invisibleCharacter("ünï 漢字 😀 a\tb")).toBeNull();
});

test("a word never puts a backslash or a quote inside single quotes", () => {
  expect(shellWord("it's \\ok")).toBe("'it'\\''s '\\\\'ok'");
  expect(typedWord("a\nb")).toBe("'a b'");
});

/** @returns {{ root: string, folder: string }} */
function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "spacr-shell-"));
  mkdirSync(join(root, "touch-only"));
  symlinkSync(Bun.which("touch") ?? "/usr/bin/touch", join(root, "touch-only", "touch"));
  const folder = join(root, "work");
  mkdirSync(folder);
  return { root, folder };
}

for (const shell of ["sh", "dash", "bash", "zsh", "fish"]) {
  const path = Bun.which(shell);
  const skipped = path === null ? ` (skipped: ${shell} is not installed here)` : "";
  /**
   * @param {string} line
   * @param {string} folder
   */
  const run = (line, folder) =>
    Bun.spawnSync([path ?? shell, ...(shell === "fish" ? ["--no-config"] : []), "-c", line], {
      cwd: folder,
      env: { PATH: join(folder, "..", "touch-only"), HOME: folder },
      timeout: 5_000,
    });

  test.skipIf(path === null)(`${shell} reads each hostile value as the one word it is${skipped}`, () => {
    const { root, folder } = sandbox();
    try {
      for (const value of HOSTILE) {
        const child = run(`printf '%s\\0' ${typedWord(value)}`, folder);
        expect({ value, exit: child.exitCode, words: child.stdout.toString().split("\0").slice(0, -1) }).toEqual({
          value,
          exit: 0,
          words: [oneLine(value)],
        });
      }
      expect(readdirSync(folder)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  test.skipIf(path === null)(
    `${shell} runs each accepted command, filled with each hostile value, as nothing but itself${skipped}`,
    () => {
      const { root, folder } = sandbox();
      try {
        for (const command of ACCEPTED) {
          for (const value of HOSTILE) {
            run(fill(command, { ...VALUES, "pr.title": value }, typedWord), folder);
            expect({ command, value, left: readdirSync(folder) }).toEqual({ command, value, left: [] });
          }
        }
      } finally {
        rmSync(root, { recursive: true });
      }
    },
    60_000,
  );
}
