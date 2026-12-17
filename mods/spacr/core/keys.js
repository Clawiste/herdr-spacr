/**
 * @typedef {"up" | "down" | "page_up" | "page_down" | "first" | "last" | "section_next" | "section_prev" | "confirm" | "back" | "options"
 *   | "remove" | "repos" | "refresh" | "scope_next" | "scope_prev" | "preview" | "keys" | "fold" | "confirm_loss" | "toggle_branch"
 *   | "retry" | "open_as_is" | "undo" | "pick_layout" | "approve" | "skip"} Command
 */

/** @typedef {"loss" | "failure" | "approval"} LetterSheet  A sheet whose keys are plain letters; anywhere else those letters are text. */

/** @typedef {{ section: string, keys: string, action: string }} Binding  One of the app's key bindings, as `keys()` lists them. */

/** The keys.json section whose bindings the app gives spacr while its dialog is shown. */
export const SECTION = "mod:spacr";

/**
 * Every `spacr.<command>`, its built-in key if it has one, and the sheet that
 * key is limited to, so a key press and a command sent by the app take the
 * same path.
 *
 * @type {readonly (readonly [Command, string | null, LetterSheet | null])[]}
 */
export const COMMANDS = [
  ["up", "up", null],
  ["down", "down", null],
  ["page_up", "pageup", null],
  ["page_down", "pagedown", null],
  ["first", "cmd-up", null],
  ["last", "cmd-down", null],
  ["section_next", "tab", null],
  ["section_prev", "shift-tab", null],
  ["confirm", "enter", null],
  ["back", "escape", null],
  ["options", "cmd-enter", null],
  ["remove", "cmd-shift-backspace", null],
  ["repos", "cmd-r", null],
  ["refresh", "cmd-shift-r", null],
  ["scope_next", "cmd-g", null],
  ["scope_prev", "cmd-shift-g", null],
  ["preview", "cmd-i", null],
  ["keys", "f1", null],
  ["fold", null, null],
  ["toggle_branch", null, null],
  ["retry", "r", "failure"],
  ["open_as_is", "o", "failure"],
  ["undo", "x", "failure"],
  ["pick_layout", "l", "failure"],
  ["skip", "s", "approval"],
];

/**
 * The actions only the person gives, by their key or a click in the dialog:
 * they have no `spacr.<command>`, so neither a binding nor `herdr-app do`
 * gives them, and their keys cannot be moved.
 *
 * @type {readonly (readonly [Command, string, LetterSheet])[]}
 */
export const DIALOG_ONLY = [
  ["confirm_loss", "shift-d", "loss"],
  ["approve", "a", "approval"],
];

const MODIFIERS = ["ctrl", "alt", "shift", "cmd", "fn"];

/**
 * @param {string} keystroke  A chord as keys.json writes it, such as `shift-cmd-R`.
 * @returns {{ modifiers: string[], key: string }}  Its modifiers in a fixed order, control first and command last, and its key, all in lower case.
 */
export function chordOf(keystroke) {
  const lower = keystroke.toLowerCase();
  // A chord on the minus key ends in a dash of its own: `cmd--`.
  const cut = lower === "-" ? 0 : lower.endsWith("--") ? lower.length - 1 : lower.lastIndexOf("-") + 1;
  const modifiers = lower.slice(0, cut).split("-");
  return { modifiers: MODIFIERS.filter((modifier) => modifiers.includes(modifier)), key: lower.slice(cut) };
}

/**
 * @param {string} keystroke
 * @returns {string}  The chord in one spelling, such as `shift-cmd-r`.
 */
function spelled(keystroke) {
  const { modifiers, key } = chordOf(keystroke);
  return [...modifiers, key].join("-");
}

/**
 * @param {readonly Binding[]} bindings  Every binding the app has.
 * @returns {Binding[]}  The person's own bindings for spacr.
 */
function theirs(bindings) {
  return bindings.filter((binding) => binding.section === SECTION);
}

/**
 * @param {readonly Binding[]} bindings
 * @param {Command} command
 * @returns {boolean}  Whether the built-in key of the command still gives it: the person bound neither that key on its own nor the command. A sequence of chords that ends in the key leaves it alone.
 */
function builtInHolds(bindings, command) {
  const fixed = DIALOG_ONLY.find(([each]) => each === command);
  const key = (fixed ?? COMMANDS.find(([each]) => each === command))?.[1] ?? null;
  return (
    key !== null &&
    !theirs(bindings).some(
      (binding) =>
        (!binding.keys.trim().includes(" ") && spelled(binding.keys) === spelled(key)) ||
        (fixed === undefined && binding.action === `spacr.${command}`),
    )
  );
}

/**
 * What a key press means to spacr. A key the person bound in `mod:spacr` is
 * left to the app, which sends spacr the command it is bound to; and a
 * built-in key whose command the person moved to another key does nothing.
 *
 * @param {string} keystroke  The chord as the app spells it, such as `cmd-up`.
 * @param {LetterSheet | null} sheet  The letter sheet that is up, if one is.
 * @param {readonly Binding[]} bindings  Every binding the app has.
 * @returns {Command | null}
 */
export function commandForKey(keystroke, sheet, bindings) {
  const pressed = spelled(keystroke);
  return (
    [...COMMANDS, ...DIALOG_ONLY].find(
      ([command, key, on]) => key !== null && spelled(key) === pressed && (on === null || on === sheet) && builtInHolds(bindings, command),
    )?.[0] ?? null
  );
}

/**
 * @param {Command} command
 * @param {readonly Binding[]} bindings  Every binding the app has.
 * @returns {string[]}  The keys that give the command: the person's from keys.json, and the built-in one while it holds.
 */
export function keysOf(command, bindings) {
  const fixed = DIALOG_ONLY.find(([each]) => each === command);
  const built = (fixed ?? COMMANDS.find(([each]) => each === command))?.[1] ?? null;
  return [
    ...(fixed === undefined ? theirs(bindings).flatMap((binding) => (binding.action === `spacr.${command}` ? [binding.keys] : [])) : []),
    ...(built !== null && builtInHolds(bindings, command) ? [built] : []),
  ];
}

/**
 * @param {string} name  What the app delivers for `spacr.<name>`.
 * @returns {Command | null}
 */
export function commandNamed(name) {
  return COMMANDS.find(([command]) => command === name)?.[0] ?? null;
}
