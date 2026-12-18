import { div } from "gpui-kit";
import { Checkbox, Input, h_flex, v_flex } from "gpui-base";
import { chip, destructiveButton, primaryButton, secondaryButton, spinner, waitingButton } from "./buttons.js";
import { changedLines } from "../core/approval.js";
import { GITHUB_HELPER } from "../core/github.js";
import { DIALOG_ONLY, SECTION, chordOf, keysOf } from "../core/keys.js";
import { panesOf } from "../core/layout-plan.js";
import { shellWord, visible } from "../core/template.js";
import { folderLabel, paneLabel, tabLabel, whatRuns } from "./drawing.js";
import { commitLines, counted, offExplained, uncommitted } from "./preview.js";
import { sheet } from "./sheet.js";

const OUTPUT_LINES_SHOWN = 12;
/** @type {Record<import("../core/config.js").Origin, string>} */
const FILE_NAMES = { "built-in": "spacr's built-in layout", user: "config.json", repo: ".spacr.json" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** @type {Record<string, string>} */
const GLYPHS = {
  ctrl: "⌃",
  alt: "⌥",
  shift: "⇧",
  cmd: "⌘",
  fn: "fn",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  enter: "↵",
  escape: "esc",
  backspace: "⌫",
  delete: "⌦",
  tab: "⇥",
  space: "Space",
  pageup: "PgUp",
  pagedown: "PgDn",
  home: "Home",
  end: "End",
};
/**
 * The Keys sheet's groups: each command with what it does. A pair of
 * commands shares a line.
 *
 * @type {readonly { group: string, commands: readonly import("../core/keys.js").Command[], does: string }[]}
 */
const KEY_HELP = [
  { group: "Everywhere", commands: ["keys"], does: "Show or hide these keys" },
  { group: "Everywhere", commands: ["repos"], does: "Switch repo, or open a project" },
  { group: "Everywhere", commands: ["refresh"], does: "Fetch and read everything again" },
  { group: "Everywhere", commands: ["preview"], does: "Show or hide the preview" },
  { group: "Everywhere", commands: ["back"], does: "Clear the filter, go back, or close" },
  { group: "List", commands: ["up", "down"], does: "Move the highlight" },
  { group: "List", commands: ["page_up", "page_down"], does: "Move a page" },
  { group: "List", commands: ["first", "last"], does: "First or last row" },
  { group: "List", commands: ["section_next", "section_prev"], does: "Next or previous section" },
  { group: "List", commands: ["fold"], does: "Fold or unfold a section: click its title, or bind spacr.fold" },
  { group: "List", commands: ["scope_next", "scope_prev"], does: "Next or previous pull request scope" },
  { group: "List", commands: ["confirm"], does: "Do what the button says" },
  { group: "On a space", commands: ["remove"], does: "Remove the space and its checkout…" },
  { group: "Adding", commands: ["options"], does: "Pick the layout, or the new branch's options…" },
  { group: "Sheets", commands: ["toggle_branch"], does: "Also delete the branch, when removing" },
  { group: "Sheets", commands: ["confirm_loss"], does: "Delete anyway, or Remove anyway when nothing is lost" },
  { group: "Sheets", commands: ["approve"], does: "Approve the repo's layout file" },
  { group: "Sheets", commands: ["skip"], does: "Skip the repo's layout file this time" },
  { group: "Sheets", commands: ["retry"], does: "Try again" },
  { group: "Sheets", commands: ["open_as_is"], does: "Open a half-made space as it is" },
  { group: "Sheets", commands: ["undo"], does: "Remove the checkout a failed create made" },
  { group: "Sheets", commands: ["pick_layout"], does: "Pick another layout after a failed create" },
];
const OPEN_LINE = '"cmd-o": "mod.open:spacr"';

/**
 * @param {import("../core/worktrunk.js").Hook} hook
 * @returns {string}
 */
function hookLine({ phase, command }) {
  return `${phase}: ${command}`;
}

/**
 * @param {string} keys  A key or a sequence of chords as keys.json writes them, such as `cmd-shift-r`.
 * @returns {string}  The keys as macOS draws them, such as `⇧⌘R`.
 */
function drawn(keys) {
  return keys
    .split(" ")
    .map((chord) => {
      const { modifiers, key } = chordOf(chord);
      const shown = GLYPHS[key] ?? (key.length === 1 || /^f\d+$/.test(key) ? key.toUpperCase() : key);
      return [...modifiers.map((modifier) => GLYPHS[modifier] ?? modifier), shown].join("");
    })
    .join(" ");
}

/**
 * @param {import("../core/keys.js").Command} command
 * @param {readonly import("../core/keys.js").Binding[]} bindings  Every binding the app has.
 * @returns {string}  The first key that gives the command, as macOS draws it; empty when none does.
 */
export function keyLabel(command, bindings) {
  const [first] = keysOf(command, bindings);
  return first === undefined ? "" : drawn(first);
}

/**
 * @param {string} text
 * @param {string} key  As `keyLabel` gives it.
 * @param {string} [gap]  Between the text and the key.
 * @returns {string}  A button's label: its text, then the key that presses it when one does.
 */
export function withKey(text, key, gap = " ") {
  return key === "" ? text : `${text}${gap}${key}`;
}

/** @type {Record<import("../state/reducer.js").Step, { doing: string, done: string, failed: string }>} */
const STEPS = {
  read: { doing: "Read the repository", done: "repository read", failed: "Couldn't read the repository" },
  fetch: { doing: "Fetch from the remotes", done: "remotes fetched", failed: "Couldn't fetch from the remotes" },
  pulls: { doing: "Read the pull requests", done: "pull requests read", failed: "Couldn't read the pull requests" },
  checks: { doing: "Check what would be lost", done: "checked", failed: "Couldn't check what removing would lose" },
  prepare: { doing: "Fetch the branch", done: "branch fetched", failed: "Couldn't fetch the branch" },
  pull: { doing: "Fetch the pull request", done: "pull request fetched", failed: "Couldn't fetch the pull request" },
  plan: { doing: "Read the layout", done: "layout read", failed: "Couldn't plan the space" },
  checkout: { doing: "Create the checkout", done: "checkout created", failed: "Couldn't create the checkout" },
  space: { doing: "Open the space", done: "space opened", failed: "Couldn't open the space" },
  layout: { doing: "Lay out the space", done: "space laid out", failed: "Couldn't lay out the space" },
  show: { doing: "Show the space", done: "space shown", failed: "Couldn't show the space" },
  close: { doing: "Close the space", done: "space closed", failed: "Couldn't close the space" },
  remove: { doing: "Remove the checkout", done: "checkout removed", failed: "Couldn't remove the checkout" },
  branch: { doing: "Delete the branch", done: "branch deleted", failed: "Couldn't delete the branch" },
};

/**
 * @param {string} label
 * @param {string} text
 * @param {import("./palette.js").Palette} palette
 */
function labelled(label, text, palette) {
  return div().flex_none().text_color(palette.muted).child(div().text_size(11).text_color(palette.dim).child(label)).child(text);
}

/**
 * @param {string[]} lines
 * @param {import("./palette.js").Palette} palette
 */
function box(lines, palette) {
  return v_flex()
    .flex_none()
    .p(10)
    .rounded(6)
    .border(1)
    .border_color(palette.border)
    .bg(palette.background)
    .text_size(12)
    .text_color(palette.foreground)
    .children(lines.map((line) => div().child(line)));
}

/**
 * @param {import("../flows/host.js").Invocation} invocation
 * @returns {string}  The command as a person would type it; one run as an account gets that account's token from gh, as
 *   spacr's own run did, and holds no token.
 */
function commandLine({ program, args, account }) {
  const typed = (/** @type {string} */ word) => (/\s/.test(word) ? JSON.stringify(word) : word);
  if (account === undefined) {
    return `$ ${[program, ...args].map(typed).join(" ")}`;
  }
  const signIn = program === "git" ? ["-c", `${GITHUB_HELPER}=`, "-c", shellWord(`${GITHUB_HELPER}=!gh auth git-credential`)] : [];
  return `$ GH_TOKEN=$(gh auth token --hostname github.com --user ${account}) ${[typed(program), ...signIn, ...args.map(typed)].join(" ")}`;
}

/**
 * @param {import("../flows/host.js").Failure} failure
 * @param {boolean} settling  The work the person stopped is still running the step it was in.
 * @returns {{ failed: string, lines: string[], next: string }}  What failed in a sentence, the command and its output if there are any, and what to do next.
 */
function told(failure, settling) {
  if (failure.kind === "program") {
    const { program, machine, account } = failure.invocation;
    const where = `${machine === null ? "on this computer" : `on ${machine}`}${account === undefined ? "" : ` as ${account}`}`;
    const command = commandLine(failure.invocation);
    const { outcome } = failure;
    if (outcome.kind === "exited") {
      const output = (outcome.stderr.trim() === "" ? outcome.stdout : outcome.stderr).trim();
      return {
        failed: `${where}, exit ${String(outcome.code)}`,
        lines: [command, ...output.split("\n").slice(-OUTPUT_LINES_SHOWN)],
        next: `fix what ${program} reports, then try again.`,
      };
    }
    const { why, next } = {
      timeout: { why: "it did not finish in time", next: "it may still be running there. Try again once it has finished." },
      "machine-unreachable": {
        why: `Herdr can't reach that machine${outcome.reason === "machine-unreachable" && outcome.why !== null ? ` (${outcome.why})` : ""}`,
        next: "check the machine and the connection to it, then try again.",
      },
      "machine-needs-login": {
        why: "that machine needs a login",
        next: `run hc machine login ${machine ?? ""} in a terminal, then try again.`,
      },
      "not-started": {
        why: "it could not be started",
        next: `check that ${program} is installed there and that the folder it runs in still exists.`,
      },
    }[outcome.reason];
    return { failed: `${where}: ${why}`, lines: [command], next };
  }
  switch (failure.kind) {
    case "command-refused":
      return {
        failed: `Herdr refused ${failure.name}`,
        lines: [`${failure.name} ${JSON.stringify(failure.args)}`, failure.detail],
        next: "try again. If it keeps happening, restart Herdr.",
      };
    case "command-unseen":
      return {
        failed: `Herdr did not show the result of ${failure.name} within ${String(failure.seconds)} s`,
        lines: [`${failure.name} ${JSON.stringify(failure.args)}`],
        next: "it may still happen. Close this, look at the list, and try again if it did not.",
      };
    case "unreadable-file":
      return { failed: `Couldn't read ${failure.path}`, lines: [], next: "make it a readable text file, or remove it, then try again." };
    case "unwritable-file":
      return { failed: `Couldn't write ${failure.path}`, lines: [], next: "check that the folder can be written to, then try again." };
    case "setting":
      return { failed: failure.problem, lines: [], next: `${failure.fix}.` };
    case "missing-command":
      return {
        failed:
          failure.arg === null
            ? `This Herdr has no app command ${failure.name}, which spacr needs to make a space`
            : `This Herdr's ${failure.name} takes no "${failure.arg}", which spacr needs to make a space`,
        lines: [],
        next: "update Herdr, then try again.",
      };
    case "agents-unread": {
      return {
        failed: `Herdr couldn't tell which agents ${failure.machine ?? "this computer"} has`,
        lines: [],
        next: "check that the machine can be reached, then try again, or pick a layout without an agent.",
      };
    }
    case "agent-unknown":
      return {
        failed: `The layout starts the agent "${failure.agent}", which Herdr doesn't know`,
        lines: [],
        next: `use one of ${failure.known.length === 0 ? "the agents in Herdr's programs.json" : failure.known.join(", ")}, or pick another layout.`,
      };
    case "agent-missing":
      return {
        failed: `The layout starts ${failure.agent}, which is not installed ${failure.machine === null ? "on this computer" : `on ${failure.machine}`}`,
        lines: [],
        next: `install ${failure.agent} there, or pick another layout.`,
      };
    case "unsafe-value":
      return {
        failed: `With this space's values filled in, ${failure.place} in ${FILE_NAMES[failure.origin]} ${failure.problem}`,
        lines: [JSON.stringify(failure.value)],
        next: "pick another layout, or open the space without one by hand.",
      };
    case "no-layout":
      return { failed: `There is no layout named "${failure.name}" any more`, lines: [], next: "pick another layout." };
    case "main-checkout":
      return {
        failed: "This is the repo's main checkout, which spacr never removes",
        lines: [],
        next: "remove the repo's other checkouts instead.",
      };
    case "unreadable-output": {
      const { program, machine } = failure.invocation;
      return {
        failed: `${program} ${machine === null ? "on this computer" : `on ${machine}`} printed something spacr can't read`,
        lines: [commandLine(failure.invocation), ...failure.stdout.trim().split("\n").slice(-OUTPUT_LINES_SHOWN)],
        next: `update ${program} there, then try again.`,
      };
    }
    case "branch-taken":
      return {
        failed: `Every name its branch could take is a local branch that follows something else: ${failure.names.join(", ")}`,
        lines: [],
        next: "rename or delete one of those branches, then try again.",
      };
    case "bad-branch-name":
      return {
        failed: `The pull request's branch "${failure.name}" is not a name git takes for a branch: ${failure.problem}`,
        lines: [],
        next: "check it out by hand under a name of your own, with gh pr checkout --branch.",
      };
    case "option-like-branch":
      return {
        failed: `Branch "${failure.name}" starts with "-", which git and worktrunk read as an option`,
        lines: [],
        next:
          failure.remote === null
            ? `rename it with git branch -m -- ${shellWord(failure.name)} <new name>, then try again.`
            : `make a local branch of another name from it with git branch <new name> ${shellWord(`${failure.remote}/${failure.name}`)}, then open that one.`,
      };
    case "pull-diverged":
      return {
        failed: `Branch ${failure.branch} has diverged from pull request #${String(failure.number)}`,
        lines: [],
        next: `it has commits the pull request doesn't, or its author rewrote it. Rename or delete ${failure.branch}, then try again.`,
      };
    case "unapproved-hooks": {
      const where = failure.machine === null ? "" : ` on ${failure.machine}`;
      return {
        failed: `The repo's worktrunk config would run commands you have not approved`,
        lines: failure.hooks.map(hookLine),
        next: `read them, then approve them in a terminal${where} with wt -C ${shellWord(failure.folder)} config approvals add, and try again. Spacr never approves them for you.`,
      };
    }
    case "checkout-elsewhere":
      return {
        failed: `worktrunk made the checkout in ${failure.path}, not in ${failure.planned} as planned`,
        lines: [],
        next: "its config changed while spacr was working. Remove that checkout if you don't want it there, then try again.",
      };
    case "stopped":
      return {
        failed: "You stopped it",
        lines: [],
        next: settling
          ? "the step that was under way is still finishing. Once it has, this says what it did, and you can try again."
          : "what is done stays.",
      };
  }
}

/**
 * What stopped, where, what was already done, and what to do next.
 *
 * @param {object} failed
 * @param {import("../state/reducer.js").FailureSheet} failed.sheet
 * @param {ReturnType<typeof import("../state/reducer.js").failureActions>} failed.actions
 * @param {boolean} failed.settling  The work the person stopped is still running the step it was in.
 * @param {import("./palette.js").Palette} failed.palette
 * @param {(command: import("../core/keys.js").Command) => string} failed.keyOf  The key that gives a command, as `keyLabel` draws it.
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} failed.onCommand
 */
export function failureSheet({ sheet: { step, done, failure, made }, actions, settling, palette, keyOf, onCommand }) {
  const { failed, lines, next } = told(failure, settling);
  const replaced =
    made !== null && (actions.retry || actions.pick)
      ? " Trying again or picking a layout first closes the space it half made, and every pane in it, with whatever runs there."
      : "";
  /** @param {import("../core/keys.js").Command} command */
  const sends = (command) => (/** @type {import("gpui-kit").Context} */ cx) => {
    onCommand(command, cx);
  };
  return sheet({
    title: failure.kind === "stopped" ? `Stopped: ${STEPS[step].doing.toLowerCase()}` : STEPS[step].failed,
    content: [
      labelled("Done so far", done.length === 0 ? "nothing" : done.map((finished) => STEPS[finished].done).join(" · "), palette),
      h_flex()
        .flex_none()
        .gap(8)
        .items_end()
        .child(labelled("Failed", failed, palette).flex_1().min_w(0))
        .children(
          lines.length === 0
            ? []
            : [
                chip("spacr-copy", "Copy", palette, (cx) => {
                  cx.write_to_clipboard(lines.join("\n"));
                }),
              ],
        ),
      ...(lines.length === 0 ? [] : [box(lines, palette)]),
      div().flex_none().text_color(palette.muted).child(`Next: ${next}${replaced}`),
    ],
    note: null,
    buttons: [
      ...(actions.undo === null
        ? []
        : [secondaryButton("spacr-undo", withKey("Undo: remove checkout", keyOf("undo"), "  "), palette, sends("undo"))]),
      ...(actions.open === null
        ? []
        : [secondaryButton("spacr-open-as-is", withKey("Open as is", keyOf("open_as_is"), "  "), palette, sends("open_as_is"))]),
      ...(actions.pick
        ? [secondaryButton("spacr-pick-layout", withKey("Pick layout", keyOf("pick_layout"), "  "), palette, sends("pick_layout"))]
        : []),
      ...(actions.retry ? [secondaryButton("spacr-retry", withKey("Try again", keyOf("retry"), "  "), palette, sends("retry"))] : []),
      secondaryButton("spacr-sheet-close", "Close", palette, sends("back")),
    ],
    width: 640,
    palette,
    onClose: sends("back"),
  });
}

/**
 * @param {import("../core/config.js").ConfigProblem[]} problems  At least one.
 * @returns {string}  What the problems are in, in a few words: `Problem in config.json`, `3 problems in config.json and .spacr.json`.
 */
export function problemsTitle(problems) {
  const files = [...new Set(problems.map((problem) => FILE_NAMES[problem.file]))].join(" and ");
  return problems.length === 1 ? `Problem in ${files}` : `${String(problems.length)} problems in ${files}`;
}

/**
 * The config files' problems: each file, each place and its fix.
 *
 * @param {import("../core/config.js").ConfigProblem[]} problems
 * @param {Record<import("../core/config.js").ConfigFile, string>} paths  Where each file is.
 * @param {import("./palette.js").Palette} palette
 * @param {(cx: import("gpui-kit").Context) => void} onClose
 */
export function configSheet(problems, paths, palette, onClose) {
  /** @type {import("../core/config.js").ConfigFile[]} */
  const files = ["user", "repo"];
  return sheet({
    title: problemsTitle(problems),
    content: [
      ...files.flatMap((file) => {
        const found = problems.filter((problem) => problem.file === file);
        return found.length === 0
          ? []
          : [
              labelled("File", paths[file], palette),
              ...found.map(({ place, problem, fix }) =>
                box([place === "" ? problem : `${visible(place)}: ${problem}`, `Fix: ${fix}`], palette),
              ),
            ];
      }),
      div().flex_none().text_color(palette.muted).child("Spacr skips what it could not read and uses its built-in settings for it."),
    ],
    note: null,
    buttons: [secondaryButton("spacr-sheet-close", "Close", palette, onClose)],
    width: 640,
    palette,
    onClose,
  });
}

/**
 * @param {number} at  In milliseconds.
 * @returns {string}  The day, as `1 Dec 2026`.
 */
function day(at) {
  const date = new Date(at);
  return `${String(date.getDate())} ${MONTHS[date.getMonth()] ?? ""} ${String(date.getFullYear())}`;
}

/**
 * What a repo file not approved as it is would run, line by line, or the
 * whole file with what changed since it was approved marked. Long lines
 * wrap, and a character that is not drawn, or that turns the text after it
 * around, is drawn as its code. Only A or a click approves; Enter does
 * nothing.
 *
 * @param {object} approval
 * @param {Extract<import("../state/reducer.js").Sheet, { kind: "approval" }>} approval.sheet
 * @param {string | null} approval.mono  The terminal font; null for the dialog's own.
 * @param {import("./palette.js").Palette} approval.palette
 * @param {(command: import("../core/keys.js").Command) => string} approval.keyOf  The key that gives a command, as `keyLabel` draws it.
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} approval.onCommand
 * @param {(cx: import("gpui-kit").Context) => void} approval.onWhole
 */
export function approvalSheet({ sheet: { plan, whole }, mono, palette, keyOf, onCommand, onWhole }) {
  const { repoFile, layout, otherLayouts } = plan;
  /** @param {import("../core/keys.js").Command} command */
  const sends = (command) => (/** @type {import("gpui-kit").Context} */ cx) => {
    onCommand(command, cx);
  };
  const before = repoFile?.approval ?? null;
  const text = repoFile?.text ?? "";
  const runs = layout.tabs.flatMap((tab, index) =>
    panesOf(tab.pane).map((pane) =>
      [tabLabel(tab, index), paneLabel(pane), folderLabel(pane) ?? "", whatRuns(pane) ?? ""].filter((part) => part !== "").join("   "),
    ),
  );
  const changed = whole && before !== null ? changedLines(before.text, text) : [];
  const lines = whole
    ? text.split("\n").map((line, index) =>
        h_flex()
          .gap(8)
          .child(
            div()
              .w(10)
              .flex_none()
              .text_color(palette.ansi3)
              .child(changed[index] === true ? "▌" : ""),
          )
          .child(div().flex_1().min_w(0).child(visible(line))),
      )
    : runs.map((line) => div().child(line));
  const shown = v_flex()
    .id("spacr-approval-lines")
    .flex_none()
    .max_h(240)
    .overflow_y_scroll()
    .p(10)
    .rounded(6)
    .border(1)
    .border_color(palette.border)
    .bg(palette.background)
    .text_size(12)
    .text_color(palette.foreground)
    .children(lines);
  const path = repoFile === null ? "" : repoFile.path;
  const them = otherLayouts.length === 1 ? "it" : "them";
  return sheet({
    title: "This repo wants to run commands",
    content: [
      labelled("File", repoFile === null || repoFile.machine === null ? path : `${path} on ${repoFile.machine}`, palette),
      labelled("Status", before === null ? "Never approved" : `Changed since you approved it on ${day(before.approvedAt)}`, palette),
      h_flex()
        .flex_none()
        .gap(8)
        .items_end()
        .child(
          div()
            .flex_1()
            .min_w(0)
            .text_color(palette.muted)
            .child(
              whole
                ? before === null
                  ? "The whole file:"
                  : "The whole file, with the lines changed since you approved it marked:"
                : `Layout "${layout.name}" will run:`,
            ),
        )
        .child(chip("spacr-whole-file", whole ? "Back to commands" : "View whole file", palette, onWhole)),
      mono === null ? shown : shown.font_family(mono),
      ...(otherLayouts.length === 0
        ? []
        : [
            div()
              .flex_none()
              .text_color(palette.muted)
              .child(`This file also defines: ${otherLayouts.join(", ")} — approving approves ${them} too.`),
          ]),
    ],
    note: "Enter does nothing here.",
    buttons: [
      secondaryButton("spacr-cancel", "Cancel", palette, sends("back")),
      secondaryButton("spacr-skip", withKey("Skip repo file this time", keyOf("skip"), "  "), palette, sends("skip")),
      primaryButton("spacr-approve", withKey("Approve", keyOf("approve"), "  "), palette, sends("approve")),
    ],
    width: 640,
    palette,
    onClose: sends("back"),
  });
}

/**
 * Why pull requests are off, what was checked and how to fix it.
 *
 * @param {Extract<import("../state/reducer.js").Sheet, { kind: "pulls-off" }>} off
 * @param {import("./palette.js").Palette} palette
 * @param {(command: import("../core/keys.js").Command) => string} keyOf  The key that gives a command, as `keyLabel` draws it.
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} onCommand
 */
export function pullsOffSheet({ off, machine }, palette, keyOf, onCommand) {
  const { why, checked, fix, copy } = offExplained(off, machine);
  return sheet({
    title: "Pull requests are off",
    content: [
      div().flex_none().text_color(palette.foreground).child(why),
      labelled("Checked", checked, palette),
      h_flex()
        .flex_none()
        .gap(8)
        .items_end()
        .child(labelled("Fix", fix, palette).flex_1().min_w(0))
        .children(
          copy === null
            ? []
            : [
                chip("spacr-copy", "Copy", palette, (cx) => {
                  cx.write_to_clipboard(copy);
                }),
              ],
        ),
    ],
    note: "Spaces, branches and new branches still work.",
    buttons: [
      primaryButton("spacr-primary", withKey("Check again", keyOf("confirm")), palette, (cx) => {
        onCommand("retry", cx);
      }),
    ],
    width: 480,
    palette,
    onClose: (cx) => {
      onCommand("back", cx);
    },
  });
}

/**
 * A new branch's name and what it starts from.
 *
 * @param {object} options
 * @param {Extract<import("../state/reducer.js").Sheet, { kind: "new-branch" }>} options.sheet
 * @param {ReturnType<typeof import("../core/home.js").nameCheck>} options.check
 * @param {import("../flows/load.js").Details | null} options.details
 * @param {import("gpui-base").InputState} options.input
 * @param {import("./palette.js").Palette} options.palette
 * @param {(command: import("../core/keys.js").Command) => string} options.keyOf  The key that gives a command, as `keyLabel` draws it.
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} options.onCommand
 * @param {(cx: import("gpui-kit").Context) => void} options.onBase
 * @param {string | null} options.layout  The layout the space is made with; null before git has answered.
 * @param {(cx: import("gpui-kit").Context) => void} options.onLayout
 */
export function newBranchSheet({ sheet: { name, base }, check, details, input, palette, keyOf, onCommand, onBase, layout, onLayout }) {
  const wanted = name.trim();
  const enter = check.action === null ? "" : check.action.kind === "go" ? " Enter goes to it." : " Enter opens a space on it.";
  const status = {
    empty: "Type the new branch's name.",
    invalid: `Not a valid branch name: ${check.problem ?? ""}.`,
    free: `"${wanted}" is free.`,
    branch: `"${wanted}" is already a branch.${enter}`,
    checkout: `"${wanted}" is already checked out.${enter}`,
    missing: `"${wanted}" is checked out in a folder that is gone. Remove that checkout from the list first.`,
    space: `"${wanted}" is already a space.${enter}`,
  }[check.state];
  const action =
    check.action === null
      ? null
      : withKey(check.state === "free" ? "Create space" : check.action.kind === "go" ? "Go to space" : "Open space", keyOf("confirm"));
  /** @param {import("gpui-kit").Context} cx */
  const onClose = (cx) => {
    onCommand("back", cx);
  };
  return sheet({
    title: "New branch",
    content: [
      div().flex_none().text_size(11).text_color(palette.dim).child("Name"),
      h_flex()
        .flex_none()
        .h(36)
        .px(10)
        .items_center()
        .rounded(8)
        .border(1)
        .border_color(palette.accent)
        .bg(palette.background)
        .child(Input.new(input).flex_1().h_full().text_color(palette.foreground)),
      div()
        .flex_none()
        .text_color(check.state === "invalid" ? palette.blocked : palette.muted)
        .child(status),
      h_flex()
        .flex_none()
        .gap(8)
        .items_center()
        .child(div().w(56).flex_none().text_size(11).text_color(palette.dim).child("Base"))
        .child(div().flex_1().min_w(0).truncate().text_color(palette.foreground).child(base))
        .child(secondaryButton("spacr-base", "Change", palette, onBase)),
      ...(layout === null
        ? []
        : [
            h_flex()
              .flex_none()
              .gap(8)
              .items_center()
              .child(div().w(56).flex_none().text_size(11).text_color(palette.dim).child("Layout"))
              .child(div().flex_1().min_w(0).truncate().text_color(palette.foreground).child(layout))
              .child(secondaryButton("spacr-layout", "Change", palette, onLayout)),
          ]),
      ...(check.state === "free" && details?.kind === "planned" && details.path !== null
        ? [
            h_flex()
              .flex_none()
              .gap(8)
              .child(div().w(56).flex_none().text_size(11).text_color(palette.dim).child("Creates"))
              .child(div().flex_1().min_w(0).truncate().text_color(palette.muted).child(details.path)),
          ]
        : []),
    ],
    note: null,
    buttons: [
      secondaryButton("spacr-cancel", "Cancel", palette, onClose),
      ...(action === null
        ? []
        : [
            primaryButton("spacr-primary", action, palette, (cx) => {
              onCommand("confirm", cx);
            }),
          ]),
    ],
    width: 480,
    palette,
    onClose,
  });
}

/**
 * Remove, in two steps: the question, and, when work would be lost, the list
 * of what. On the second step Enter does nothing.
 *
 * @param {object} remove
 * @param {import("../state/reducer.js").RemoveSheet} remove.sheet
 * @param {ReturnType<typeof import("../state/reducer.js").lossOf>} remove.loss
 * @param {string | null} remove.machine
 * @param {string} remove.main  The repo's main checkout.
 * @param {import("./palette.js").Palette} remove.palette
 * @param {number} remove.now  In milliseconds.
 * @param {(command: import("../core/keys.js").Command) => string} remove.keyOf  The key that gives a command, as `keyLabel` draws it.
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} remove.onCommand
 */
export function removeSheet({ sheet: asked, loss, machine, main, palette, now, keyOf, onCommand }) {
  const { title, path, branch, space, spaces, here, missing, locked, checks, deleteBranch, step } = asked;
  /** @param {string} text */
  const line = (text) => div().flex_none().text_color(palette.muted).child(text);
  /** @param {import("gpui-kit").Context} cx */
  const onClose = (cx) => {
    onCommand("back", cx);
  };
  const cancel = secondaryButton("spacr-cancel", "Cancel", palette, onClose);
  const unapproved = checks?.unapproved ?? [];
  const hooks = checks?.hooks ?? [];
  const blocked = locked !== null || unapproved.length > 0;
  if (step === 1) {
    const where = `${path}${machine === null ? "" : ` on ${machine}`}`;
    const closes = spaces.length > 1 ? `Closes the ${String(spaces.length)} spaces on it and deletes` : "Closes the space and deletes";
    return sheet({
      title: `Remove ${space === null ? "checkout" : "space"} ${title}?`,
      content: [
        line(
          missing
            ? `Its folder ${where} is already gone. This cleans up what git still keeps of it.`
            : `${space === null ? "Deletes" : closes} the checkout ${where}.`,
        ),
        ...(branch === null ? [] : [line(deleteBranch ? `The branch ${branch} is deleted too.` : "The branch stays.")]),
        ...(here ? [line("You are in this space. Herdr will show another one.")] : []),
        ...(locked === null
          ? []
          : [
              div()
                .flex_none()
                .text_color(palette.blocked)
                .child(`It is locked${locked === "" ? "" : ` (${locked})`}. Unlock it first: git worktree unlock ${path}`),
            ]),
        ...(unapproved.length === 0
          ? []
          : [
              div()
                .flex_none()
                .text_color(palette.blocked)
                .child("Removing it runs commands from the repo's worktrunk config that you have not approved:"),
              box(unapproved.map(hookLine), palette),
              line(
                `Read them, then approve them in a terminal${machine === null ? "" : ` on ${machine}`} with wt -C ${shellWord(main)} config approvals add, and open this again.`,
              ),
            ]),
        ...(unapproved.length > 0 || hooks.length === 0
          ? []
          : [
              line("Removing it runs these commands from the repo's worktrunk config, which you approved:"),
              box(hooks.map(hookLine), palette),
            ]),
        ...(branch === null || blocked
          ? []
          : [
              Checkbox.new("spacr-delete-branch")
                .checked(deleteBranch)
                .on_change((_checked, cx) => {
                  onCommand("toggle_branch", cx);
                })
                .h_flex()
                .flex_none()
                .gap(8)
                .items_center()
                .cursor_pointer()
                .child(
                  h_flex()
                    .flex_none()
                    .w(16)
                    .h(16)
                    .rounded(4)
                    .border(1)
                    .border_color(palette.input)
                    .justify_center()
                    .text_size(11)
                    .text_color(palette.foreground)
                    .child(deleteBranch ? "✓" : ""),
                )
                .child(div().text_color(palette.foreground).child(`Also delete the branch ${branch}`)),
            ]),
      ],
      note: null,
      buttons: [
        cancel,
        ...(blocked
          ? []
          : [
              checks === null
                ? waitingButton("spacr-primary", "Checking…", palette)
                : primaryButton("spacr-primary", withKey("Remove", keyOf("confirm")), palette, (cx) => {
                    onCommand("confirm", cx);
                  }),
            ]),
      ],
      width: 480,
      palette,
      onClose,
    });
  }
  const kept = branch !== null && !deleteBranch;
  const losing = loss.dirty || loss.unmerged || (checks?.unpushedSubmodules.length ?? 0) > 0 || (loss.unpushed && !kept);
  /** @type {import("gpui-kit").Element[]} */
  const content = [];
  if (checks !== null && loss.dirty) {
    content.push(line(uncommitted(checks.changes)));
  }
  if (checks !== null && checks.unpushed.total > 0) {
    content.push(
      line(`${counted(checks.unpushed.total, "commit")} not pushed anywhere:`),
      ...commitLines(checks.unpushed.commits, palette, now),
      ...(kept ? [line(`They stay on the branch ${branch}, which is kept.`)] : []),
    );
  }
  if (checks !== null && checks.unpushedSubmodules.length > 0) {
    content.push(line(`Submodules with commits not pushed anywhere: ${checks.unpushedSubmodules.join(", ")}`));
  }
  if (checks !== null && loss.unmerged) {
    content.push(
      line(
        `${counted(checks.unmerged.total, "commit")} on ${branch ?? ""} ${checks.unmerged.total === 1 ? "is" : "are"} not merged; deleting the branch loses ${checks.unmerged.total === 1 ? "it" : "them"}:`,
      ),
      ...commitLines(checks.unmerged.commits, palette, now),
    );
  }
  if (loss.submodules) {
    content.push(line("It has submodules, so git removes it only when forced."));
  }
  if (deleteBranch && branch !== null) {
    content.push(line(`The branch ${branch} is deleted too.`));
  }
  return sheet({
    title: losing ? "This will lose work" : "Not pushed anywhere yet",
    content,
    note: "Enter does nothing here.",
    buttons: [
      cancel,
      destructiveButton(
        "spacr-confirm-loss",
        withKey(losing ? "Delete anyway" : "Remove anyway", keyOf("confirm_loss"), "  "),
        palette,
        (cx) => {
          onCommand("confirm_loss", cx);
        },
      ),
    ],
    width: 480,
    palette,
    onClose,
  });
}

/**
 * The steps of work under way, with a way to stop.
 *
 * @param {import("../state/reducer.js").Progress} progress
 * @param {number} now  In milliseconds.
 * @param {import("./palette.js").Palette} palette
 * @param {(command: import("../core/keys.js").Command) => string} keyOf  The key that gives a command, as `keyLabel` draws it.
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} onCommand
 */
export function progressCard({ title, steps, step, done, layout, hooks, startedAt, machine, asking }, now, palette, keyOf, onCommand) {
  /** @param {import("gpui-kit").Context} cx */
  const onBack = (cx) => {
    onCommand("back", cx);
  };
  return sheet({
    title,
    content: [
      ...steps.map((each) =>
        h_flex()
          .flex_none()
          .gap(8)
          .text_color(each === step ? palette.foreground : palette.muted)
          .child(
            each === step
              ? spinner().w(12)
              : div()
                  .w(12)
                  .flex_none()
                  .child(done.includes(each) ? "✓" : "·"),
          )
          .child(each === "layout" && layout !== null ? `Lay out: ${layout}` : STEPS[each].doing),
      ),
      ...(hooks.length === 0
        ? []
        : [
            div().flex_none().text_color(palette.muted).child("worktrunk runs, from the repo's config, as you approved:"),
            box(hooks.map(hookLine), palette),
          ]),
      ...(asking
        ? [
            div()
              .flex_none()
              .text_color(palette.foreground)
              .child("Stop here? What is done stays, and the step under way may still finish."),
          ]
        : []),
    ],
    note: `${machine === null ? "On this computer" : `On ${machine}`} · ${String(Math.max(0, Math.floor((now - startedAt) / 1000)))} s`,
    buttons: asking
      ? [
          secondaryButton("spacr-keep-going", "Keep going", palette, onBack),
          destructiveButton("spacr-stop", withKey("Stop", keyOf("confirm")), palette, (cx) => {
            onCommand("confirm", cx);
          }),
        ]
      : [secondaryButton("spacr-stop", "Stop", palette, onBack)],
    width: 480,
    palette,
    onClose: null,
  });
}

/**
 * Every key spacr takes, the person's own from keys.json first, and how to open it.
 *
 * @param {object} keys
 * @param {string} keys.filter
 * @param {import("gpui-base").InputState} keys.input
 * @param {readonly import("../core/keys.js").Binding[]} keys.bindings  Every binding the app has.
 * @param {string} keys.configPath
 * @param {import("./palette.js").Palette} keys.palette
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} keys.onCommand
 */
export function keysSheet({ filter, input, bindings, configPath, palette, onCommand }) {
  const wanted = filter.trim().toLowerCase();
  const rows = KEY_HELP.flatMap(({ group, commands, does }) => {
    const keys = commands.flatMap((command) => keysOf(command, bindings).map((each) => ({ command, keys: each })));
    const shown = keys.map((each) => drawn(each.keys)).join("  ");
    const yours = keys.some(({ command, keys: each }) =>
      bindings.some((binding) => binding.section === SECTION && binding.action === `spacr.${command}` && binding.keys === each),
    );
    const fixed = commands.every((command) => DIALOG_ONLY.some(([each]) => each === command));
    return wanted === "" || `${group} ${does} ${shown}`.toLowerCase().includes(wanted) ? [{ group, does, shown, yours, fixed }] : [];
  });
  /** @param {string} id @param {string} text */
  const copyable = (id, text) =>
    h_flex()
      .flex_none()
      .gap(8)
      .items_center()
      .child(div().flex_1().min_w(0).truncate().text_color(palette.muted).child(text))
      .child(
        chip(id, "Copy", palette, (cx) => {
          cx.write_to_clipboard(text);
        }),
      );
  /** @param {import("gpui-kit").Context} cx */
  const onClose = (cx) => {
    onCommand("back", cx);
  };
  return sheet({
    title: "Spacr keys",
    content: [
      h_flex()
        .flex_none()
        .h(36)
        .px(10)
        .items_center()
        .rounded(8)
        .border(1)
        .border_color(palette.accent)
        .bg(palette.background)
        .child(Input.new(input).flex_1().h_full().text_color(palette.foreground)),
      ...rows.flatMap(({ group, does, shown, yours, fixed }, index) => [
        ...(rows[index - 1]?.group === group
          ? []
          : [div().flex_none().pt(6).text_size(11).font_semibold().text_color(palette.dim).child(group.toUpperCase())]),
        h_flex()
          .flex_none()
          .gap(10)
          .items_center()
          .child(
            div()
              .w(120)
              .flex_none()
              .truncate()
              .text_color(shown === "" ? palette.dim : palette.accent)
              .child(shown === "" ? "click" : shown),
          )
          .child(div().flex_1().min_w(0).truncate().text_color(palette.foreground).child(does))
          .children(yours ? [div().flex_none().text_size(11).text_color(palette.dim).child("yours")] : [])
          .children(fixed ? [div().flex_none().text_size(11).text_color(palette.dim).child("fixed")] : []),
      ]),
      ...(rows.length === 0 ? [div().flex_none().text_color(palette.dim).child("No key does that.")] : []),
      div().flex_none().pt(6).text_size(11).font_semibold().text_color(palette.dim).child("FILTER"),
      labelled("#", "first keeps only rows with a pull request", palette),
      labelled("@", "first matches authors only", palette),
      div().flex_none().pt(6).text_size(11).font_semibold().text_color(palette.dim).child("TO OPEN SPACR, UNDER global IN keys.json"),
      copyable("spacr-copy-open", OPEN_LINE),
      div()
        .flex_none()
        .text_size(11)
        .text_color(palette.dim)
        .child(`Keys of your own go under "${SECTION}" in keys.json, as "spacr.<command>".`),
      div().flex_none().pt(6).text_size(11).font_semibold().text_color(palette.dim).child("SETTINGS"),
      copyable("spacr-copy-config", configPath),
    ],
    note: null,
    buttons: [secondaryButton("spacr-sheet-close", "Close", palette, onClose)],
    width: 640,
    palette,
    onClose,
  });
}
