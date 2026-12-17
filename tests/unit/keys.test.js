import { expect, test } from "bun:test";
import { chordOf, commandForKey, commandNamed, keysOf } from "../../mods/spacr/core/keys.js";

/** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
const NONE = [];

test("every built-in key stands for a command, and that command can be sent by name", () => {
  const keys = [
    "up",
    "down",
    "pageup",
    "pagedown",
    "cmd-up",
    "cmd-down",
    "tab",
    "shift-tab",
    "enter",
    "escape",
    "cmd-enter",
    "cmd-shift-backspace",
    "cmd-r",
    "cmd-shift-r",
    "cmd-g",
    "cmd-shift-g",
    "cmd-i",
    "f1",
  ];
  const commands = keys.map((key) => commandForKey(key, null, NONE));
  expect(commands).toEqual([
    "up",
    "down",
    "page_up",
    "page_down",
    "first",
    "last",
    "section_next",
    "section_prev",
    "confirm",
    "back",
    "options",
    "remove",
    "repos",
    "refresh",
    "scope_next",
    "scope_prev",
    "preview",
    "keys",
  ]);
  expect(commands.map((command) => (command === null ? null : commandNamed(command)))).toEqual(commands);
});

test("the key that confirms a loss works only on the sheet that lists the loss, and is never Enter", () => {
  expect(commandForKey("shift-d", "loss", NONE)).toBe("confirm_loss");
  expect(commandForKey("shift-d", null, NONE)).toBeNull();
  expect(commandForKey("shift-d", "failure", NONE)).toBeNull();
  expect(commandForKey("enter", "loss", NONE)).toBe("confirm");
});

test("Approve and Delete anyway have keys in the dialog but no command name, and a binding cannot move them", () => {
  expect(commandForKey("a", "approval", NONE)).toBe("approve");
  expect(commandNamed("approve")).toBeNull();
  expect(commandNamed("confirm_loss")).toBeNull();
  /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
  const moved = [
    { section: "mod:spacr", keys: "cmd-y", action: "spacr.approve" },
    { section: "mod:spacr", keys: "cmd-d", action: "spacr.confirm_loss" },
  ];
  expect(commandForKey("a", "approval", moved)).toBe("approve");
  expect(commandForKey("shift-d", "loss", moved)).toBe("confirm_loss");
  expect(commandForKey("cmd-y", "approval", moved)).toBeNull();
  expect(keysOf("approve", moved)).toEqual(["a"]);
  expect(keysOf("confirm_loss", moved)).toEqual(["shift-d"]);
  /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
  const taken = [{ section: "mod:spacr", keys: "a", action: "spacr.refresh" }];
  expect(commandForKey("a", "approval", taken)).toBeNull();
  expect(keysOf("approve", taken)).toEqual([]);
});

test("the failure sheet's letters are text everywhere else", () => {
  expect(["r", "o", "x"].map((key) => commandForKey(key, "failure", NONE))).toEqual(["retry", "open_as_is", "undo"]);
  expect(["r", "o", "x"].map((key) => commandForKey(key, null, NONE))).toEqual([null, null, null]);
  expect(["r", "o", "x"].map((key) => commandForKey(key, "loss", NONE))).toEqual([null, null, null]);
});

test("other keys and names are not commands, and ticking the branch box and folding have a name but no key", () => {
  expect(commandForKey("a", null, NONE)).toBeNull();
  expect(commandForKey("cmd-.", null, NONE)).toBeNull();
  expect(commandNamed("toggle_branch")).toBe("toggle_branch");
  expect(commandNamed("fold")).toBe("fold");
  expect(commandNamed("delete")).toBeNull();
  expect(keysOf("toggle_branch", NONE)).toEqual([]);
  expect(keysOf("fold", NONE)).toEqual([]);
});

test("a sequence of chords the person bound leaves the built-in key of its last chord alone, and still gives its own command", () => {
  /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
  const bindings = [{ section: "mod:spacr", keys: "cmd-k cmd-r", action: "spacr.refresh" }];
  expect(commandForKey("cmd-r", null, bindings)).toBe("repos");
  expect(keysOf("repos", bindings)).toEqual(["cmd-r"]);
  expect(keysOf("refresh", bindings)).toEqual(["cmd-k cmd-r"]);
});

test("a chord means the same however keys.json spells it", () => {
  expect(chordOf("Shift-Cmd-R")).toEqual({ modifiers: ["shift", "cmd"], key: "r" });
  expect(chordOf("cmd-shift-r")).toEqual({ modifiers: ["shift", "cmd"], key: "r" });
  expect(chordOf("alt-ctrl-up")).toEqual({ modifiers: ["ctrl", "alt"], key: "up" });
  expect(chordOf("cmd--")).toEqual({ modifiers: ["cmd"], key: "-" });
  expect(chordOf("-")).toEqual({ modifiers: [], key: "-" });
  expect(chordOf("f1")).toEqual({ modifiers: [], key: "f1" });
  expect(commandForKey("Cmd-Shift-R", null, NONE)).toBe("refresh");
});

test("a key the person binds under mod:spacr is left to the app, and the built-in key of the command it moved does nothing", () => {
  /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
  const moved = [{ section: "mod:spacr", keys: "cmd-k", action: "spacr.repos" }];
  expect(commandForKey("cmd-k", null, moved)).toBeNull();
  expect(commandForKey("cmd-r", null, moved)).toBeNull();
  expect(keysOf("repos", moved)).toEqual(["cmd-k"]);
  expect(commandForKey("cmd-shift-r", null, moved)).toBe("refresh");
});

test("a built-in key the person gives another command is that command's, through the app", () => {
  /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
  const taken = [{ section: "mod:spacr", keys: "shift-cmd-R", action: "spacr.repos" }];
  expect(commandForKey("cmd-shift-r", null, taken)).toBeNull();
  expect(commandForKey("cmd-r", null, taken)).toBeNull();
  expect(keysOf("repos", taken)).toEqual(["shift-cmd-R"]);
  expect(keysOf("refresh", taken)).toEqual([]);
});

test("bindings in the app's other sections leave spacr's keys as they are", () => {
  /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
  const elsewhere = [
    { section: "global", keys: "cmd-r", action: "app.reload" },
    { section: "mod:other", keys: "f1", action: "other.help" },
  ];
  expect(commandForKey("cmd-r", null, elsewhere)).toBe("repos");
  expect(commandForKey("f1", null, elsewhere)).toBe("keys");
  expect(keysOf("keys", elsewhere)).toEqual(["f1"]);
});

test("a command the person gives keys of their own loses its built-in key, and the other commands keep theirs", () => {
  /** @type {import("../../mods/spacr/core/keys.js").Binding[]} */
  const added = [
    { section: "mod:spacr", keys: "ctrl-n", action: "spacr.down" },
    { section: "mod:spacr", keys: "ctrl-j", action: "spacr.down" },
  ];
  expect(keysOf("down", added)).toEqual(["ctrl-n", "ctrl-j"]);
  expect(commandForKey("down", null, added)).toBeNull();
  expect(keysOf("up", added)).toEqual(["up"]);
});
