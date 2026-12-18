import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { age } from "../core/age.js";
import { fetchAccount } from "../core/github.js";
import { nameCheck, primaryAction } from "../core/home.js";
import { planLayout, projectValues } from "../core/layout-plan.js";
import { projectFolder } from "../core/live.js";
import { machineKey } from "../core/repos.js";
import {
  canChange,
  chooserFor,
  detailsKey,
  failureActions,
  fieldOf,
  isNarrow,
  layoutChoice,
  lossOf,
  previewShown,
  projectWaits,
  projectsOf,
  wantedOf,
} from "../state/reducer.js";
import { chip, primaryButton, secondaryButton, waitingButton } from "./buttons.js";
import { FRAME_PADDING, dialogFrame } from "./frame.js";
import { filterList } from "./list.js";
import { previewPanel } from "./preview.js";
import {
  approvalSheet,
  configSheet,
  failureSheet,
  keyLabel,
  keysSheet,
  newBranchSheet,
  problemsTitle,
  progressCard,
  pullsOffSheet,
  removeSheet,
  withKey,
} from "./sheets.js";

const WAITING_AFTER_MS = 2000;
const PROGRESS_AFTER_MS = 500;
const PREVIEW_GAP = 12;
// Below this list width, the full lanes (426 pt with the gap before them) leave the pull requests' header too little room
// for its name and scope switch beside the Author title.
const COMPACT_BELOW = 680;
// Below this compact list width, the pull requests' header has no room for its lanes' titles beside its name and scope switch;
// at it, "Status" stands about 26 pt clear of the switch.
const PULL_TITLES_FROM = 456;
const ROOTS_EXAMPLE = ["{", '  "roots": ["~/code"],', '  "machines": { "nas": { "roots": ["/srv/code"] } }', "}"];

/**
 * @param {import("../state/reducer.js").State} state
 * @returns {{ text: string, busy: boolean } | null}  The header's account of how old the list is, or what is being read.
 */
function freshnessOf({ source, reading, fetching, pullsReading, now }) {
  if (source.status !== "ready") {
    return null;
  }
  const { machine } = source.repo;
  if (reading !== null && machine !== null && now - reading >= WAITING_AFTER_MS) {
    return { text: `Waiting for ${machine}… ${String(Math.floor((now - reading) / 1000))} s`, busy: true };
  }
  if (fetching || reading !== null || pullsReading) {
    return { text: fetching ? "Fetching…" : reading === null ? "Reading pull requests…" : "Reading…", busy: true };
  }
  const old = age((now - source.readAt) / 1000);
  return { text: old === "now" ? "Just now" : `Saved ${old} ago`, busy: false };
}

/**
 * @param {import("../state/reducer.js").Banner | { kind: "config", problems: import("../core/config.js").ConfigProblem[] }} banner
 *   `config`: what is wrong in the config files, when nothing more pressing is.
 * @param {import("../state/reducer.js").State} state
 * @param {import("./palette.js").Palette} palette
 * @param {(kind: "banner-details" | "banner-retry", cx: import("gpui-kit").Context) => void} onAsk
 */
function bannerLine(banner, { source, now }, palette, onAsk) {
  const saved = source.status === "ready" ? ` Showing what was saved ${age((now - source.readAt) / 1000)} ago.` : "";
  const login = banner.kind === "machine" && banner.login ? `hc machine login ${banner.machine}` : null;
  const first = banner.kind === "config" ? banner.problems[0] : undefined;
  const text =
    banner.kind === "config"
      ? `${problemsTitle(banner.problems)}${first === undefined || first.place === "" ? "" : `, at ${first.place}`}. Spacr uses its built-in settings for what it could not read.`
      : banner.kind === "background"
        ? `${{ fetch: "Fetch failed", read: "Couldn't read everything", pulls: "Couldn't read the pull requests" }[banner.step]}${source.status === "ready" && source.repo.machine !== null ? ` on ${source.repo.machine}` : ""}. Showing saved data.`
        : login === null
          ? `Can't reach ${banner.machine}${banner.why === null ? "" : `: ${banner.why}`}.${saved}`
          : `${banner.machine} needs a login: ${login}`;
  return h_flex()
    .id("spacr-banner")
    .flex_none()
    .px(10)
    .py(6)
    .gap(8)
    .items_center()
    .rounded(6)
    .border(1)
    .border_color(palette.ansi3)
    .child(div().flex_1().min_w(0).text_color(palette.ansi3).child(text))
    .children(
      banner.kind === "background" || banner.kind === "config"
        ? [
            chip("spacr-banner-details", "Details", palette, (cx) => {
              onAsk("banner-details", cx);
            }),
          ]
        : [
            ...(login === null
              ? []
              : [
                  chip("spacr-banner-copy", "Copy", palette, (cx) => {
                    cx.write_to_clipboard(login);
                  }),
                ]),
            chip("spacr-banner-retry", "Try again", palette, (cx) => {
              onAsk("banner-retry", cx);
            }),
          ],
    );
}

/**
 * @param {import("../state/reducer.js").State} state
 * @param {import("../core/home.js").Row | null} row
 * @returns {import("./preview.js").LayoutShown | null}  The layout row's own layout, or the one the row's space would be made with; null when there is none or git has not answered.
 */
function layoutShown(state, row) {
  if (row?.kind === "project") {
    const project = state.settings?.projects.find((each) => each.name === row.title);
    const home = state.homes[machineKey(row.machine)] ?? null;
    if (project === undefined || row.spaces?.length !== 0) {
      return null;
    }
    const folder = home === null ? project.folder : projectFolder(project.folder, home);
    return {
      named: project.layout,
      unapproved: false,
      plan: planLayout(project.layout, projectValues(project.machine, folder), project.machine, null),
    };
  }
  const wanted = row === null ? null : row.kind === "layout" ? chooserFor(state) : wantedOf(row);
  const choice = wanted === null ? null : layoutChoice(state, wanted);
  if (row === null || choice === null || state.source.status !== "ready") {
    return null;
  }
  const named = row.kind === "layout" ? state.source.config?.layouts.find((layout) => layout.name === row.title) : choice.picked;
  return named === undefined
    ? null
    : {
        named,
        unapproved: named.origin === "repo" && state.repoFile !== null && !state.repoFile.approved,
        plan: planLayout(named, choice.values, state.source.repo.machine, null),
      };
}

/**
 * @param {object} screen
 * @param {import("../state/reducer.js").State} screen.state
 * @param {import("../core/home.js").HomeView} screen.view
 * @param {import("../core/live.js").Live} screen.live
 * @param {import("./palette.js").Palette} screen.palette
 * @param {Record<import("../state/reducer.js").Field, import("gpui-base").InputState>} screen.inputs
 * @param {import("gpui-base").ScrollHandle} screen.scroll
 * @param {readonly import("../core/keys.js").Binding[]} screen.bindings  Every key binding the app has.
 * @param {string} screen.configPath
 * @param {string | null} screen.mono  The terminal font; null for the dialog's own.
 * @param {(event: import("gpui-kit").KeyEvent, cx: import("gpui-kit").Context) => void} screen.onKey
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} screen.onCommand
 * @param {(key: string, clicks: number, cx: import("gpui-kit").Context) => void} screen.onRow
 * @param {(key: string, inside: boolean, cx: import("gpui-kit").Context) => void} screen.onHover
 * @param {(key: string, action: import("./list.js").RowAction, cx: import("gpui-kit").Context) => void} screen.onRowAction
 * @param {(kind: "base-wanted" | "layout-wanted" | "whole-file" | "banner-details" | "banner-retry", cx: import("gpui-kit").Context) => void} screen.onAsk
 * @param {(scope: import("../core/github.js").Scope, cx: import("gpui-kit").Context) => void} screen.onScope
 * @param {(section: import("../core/home.js").Foldable, cx: import("gpui-kit").Context) => void} screen.onFold
 * @param {(machine: string | null, cx: import("gpui-kit").Context) => void} screen.onRescan
 * @param {(width: number, cx: import("gpui-kit").Context) => void} screen.onResize
 */
export function screen({
  state,
  view,
  live,
  palette,
  inputs,
  scroll,
  bindings,
  configPath,
  mono,
  onKey,
  onCommand,
  onRow,
  onHover,
  onRowAction,
  onAsk,
  onScope,
  onFold,
  onRescan,
  onResize,
}) {
  const { source, progress, filter, sheet, page, now } = state;
  /** @param {import("gpui-kit").Context} cx */
  const onClose = (cx) => {
    onCommand("back", cx);
  };
  /** @param {import("../core/keys.js").Command} command */
  const keyOf = (command) => keyLabel(command, bindings);
  const narrow = isNarrow(state);
  const ready = source.status === "ready" ? source : null;
  const row = view.highlighted;
  const details = row === null ? null : (state.details[detailsKey(row)] ?? null);
  const onPage = ready !== null || page?.kind === "repos" ? page : null;
  const idle = progress === null && (sheet === null || onPage !== null);
  const primary = idle && onPage === null ? primaryAction(row) : null;
  const makes = primary?.kind === "create" || primary?.kind === "options";
  const target = onPage?.kind === "layouts" ? onPage.target : null;
  /**
   * @param {import("../core/home.js").Row} each
   * @returns {import("./list.js").RowAction[]}  Remove on a checkout other than the main one, Layout… on a row Enter would make a space on.
   */
  const actionsOf = (each) => {
    if (onPage !== null || !idle || sheet !== null || !canChange(state)) {
      return [];
    }
    return [
      ...(each.kind === "checkout" && !each.main ? /** @type {const} */ (["remove"]) : []),
      ...(primaryAction(each)?.kind === "create" ? /** @type {const} */ (["options"]) : []),
    ];
  };

  const previewed = !((ready === null && onPage?.kind !== "repos") || onPage?.kind === "base" || !previewShown(state));
  const inner = state.width - 2 * FRAME_PADDING;
  const listWidth = previewed && !narrow ? (inner - PREVIEW_GAP) / 2 : inner;
  const list = filterList({
    view,
    filtering: (onPage === null ? filter : onPage.filter) !== "",
    input: inputs[fieldOf(onPage)],
    scroll,
    palette,
    narrow,
    compact: listWidth < COMPACT_BELOW,
    pullTitles: listWidth >= PULL_TITLES_FROM,
    home: state.home,
    now,
    empty:
      onPage?.kind === "repos" && view.total === projectsOf(state).length
        ? v_flex()
            .flex_none()
            .px(10)
            .pt(10)
            .gap(8)
            .text_color(palette.muted)
            .child("Spacr lists the repos you opened it in, those with a space open, and those under the folders you name in config.json:")
            .child(
              v_flex()
                .flex_none()
                .p(10)
                .rounded(6)
                .border(1)
                .border_color(palette.border)
                .bg(palette.background)
                .text_size(12)
                .text_color(palette.foreground)
                .children(ROOTS_EXAMPLE.map((line) => div().child(line))),
            )
            .child(
              h_flex()
                .flex_none()
                .gap(8)
                .items_center()
                .child(div().flex_1().min_w(0).truncate().child(configPath))
                .child(
                  chip("spacr-copy-config", "Copy", palette, (cx) => {
                    cx.write_to_clipboard(configPath);
                  }),
                ),
            )
        : null,
    hovered: state.hovered,
    actionsOf,
    onRow,
    onHover,
    onRowAction,
    onScope,
    onFold,
    onRescan,
  });
  const preview = !previewed
    ? null
    : previewPanel({
        row,
        details,
        layout: layoutShown(state, row),
        agents: live.agents,
        defaultBranch: ready?.repo.defaultBranch ?? null,
        machine: ready?.repo.machine ?? null,
        home: state.home,
        palette,
        now,
      });
  const shown =
    preview === null ? list : narrow ? preview : h_flex().flex_1().min_h(0).gap(PREVIEW_GAP).items_stretch().child(list).child(preview);
  const notice =
    source.status === "none" && source.notice !== null ? div().flex_none().text_color(palette.muted).child(source.notice) : null;
  const body =
    onPage?.kind === "repos"
      ? v_flex()
          .flex_1()
          .min_h(0)
          .gap(10)
          .children(notice === null ? [shown] : [notice, shown])
      : (notice ?? shown);

  /** @param {[string, string][]} hints  Each key, and what it does. */
  const hintLine = (hints) =>
    hints
      .filter(([key]) => key !== "")
      .map(([key, does]) => `${key} ${does}`)
      .join(" · ");
  const moves = /** @type {[string, string]} */ ([`${keyOf("up")}${keyOf("down")}`, "choose"]);
  const keys =
    onPage?.kind === "repos"
      ? hintLine([
          moves,
          [keyOf("section_next"), view.sections.some((section) => section.id === "projects") ? "section" : "machine"],
          [keyOf("keys"), "keys"],
          [keyOf("back"), source.status === "none" ? "close" : "back"],
        ])
      : onPage !== null
        ? hintLine([
            moves,
            ...(onPage.kind === "layouts" ? [/** @type {[string, string]} */ ([keyOf("preview"), "preview"])] : []),
            [keyOf("back"), "back"],
          ])
        : source.status === "none"
          ? hintLine([[keyOf("back"), "close"]])
          : hintLine([
              moves,
              [keyOf("section_next"), "section"],
              ...(state.pulls?.status === "off" ? [] : [/** @type {[string, string]} */ ([keyOf("scope_next"), "PR scope"])]),
              [keyOf("preview"), "preview"],
              [keyOf("keys"), "keys"],
              [keyOf("back"), filter === "" ? "close" : "clear the filter"],
            ]);
  const enter = keyOf("confirm");
  /** @param {import("gpui-kit").Context} cx */
  const onConfirm = (cx) => {
    onCommand("confirm", cx);
  };
  /** @type {import("gpui-kit").Element[]} */
  const actions = [];
  if (onPage?.kind === "repos") {
    const goes = primaryAction(row)?.kind === "go";
    const waits = row?.kind === "project" && !goes ? projectWaits(state, live, row.machine) : null;
    actions.push(
      secondaryButton("spacr-back-button", source.status === "none" ? "Close" : "Back", palette, onClose),
      ...(row?.kind === "repo" ? [primaryButton("spacr-primary", withKey("Open repo", enter), palette, onConfirm)] : []),
      ...(row?.kind !== "project"
        ? []
        : waits === null
          ? [primaryButton("spacr-primary", withKey(goes ? "Go to space" : "Open space", enter), palette, onConfirm)]
          : [waitingButton("spacr-primary", { finishing: "Finishing…", reading: "Reading…", away: "Machine away" }[waits], palette)]),
    );
  } else if (onPage !== null) {
    const layout = row?.kind === "layout" ? row.title : null;
    actions.push(
      secondaryButton("spacr-back-button", "Back", palette, onClose),
      ...(onPage.kind === "base"
        ? [primaryButton("spacr-primary", withKey("Use as base", enter), palette, onConfirm)]
        : layout === null
          ? []
          : [
              primaryButton(
                "spacr-primary",
                withKey(target?.kind === "create" ? `Create with ${layout}` : `Use ${layout}`, enter),
                palette,
                onConfirm,
              ),
            ]),
    );
  } else if (idle && row?.kind === "new" && row.problem === null && canChange(state)) {
    actions.push(
      secondaryButton("spacr-options", withKey("Options…", keyOf("options")), palette, (cx) => {
        onCommand("options", cx);
      }),
    );
  } else {
    if (idle && row?.kind === "checkout" && !row.main && canChange(state)) {
      actions.push(
        secondaryButton("spacr-remove", withKey("Remove…", keyOf("remove")), palette, (cx) => {
          onCommand("remove", cx);
        }),
      );
    }
    if (primary?.kind === "create" && canChange(state)) {
      actions.push(
        secondaryButton("spacr-layout", withKey("Layout…", keyOf("options")), palette, (cx) => {
          onCommand("options", cx);
        }),
      );
    }
  }
  if (primary !== null && primary.kind !== "switch" && primary.kind !== "project") {
    const label = {
      go: "Go to space",
      create: row?.kind === "checkout" ? "Open space" : "Create space",
      options: "New branch…",
      expand: "Show all",
      scope: "Show all",
      "pulls-off": "Details",
      unfold: "Show",
    }[primary.kind];
    actions.push(
      makes && !canChange(state)
        ? waitingButton(
            "spacr-primary",
            state.abandoned ? "Finishing…" : state.banner?.kind === "machine" ? "Machine away" : "Reading…",
            palette,
          )
        : primaryButton("spacr-primary", withKey(label, enter), palette, onConfirm),
    );
  }

  /** @type {import("gpui-kit").Element | null} */
  let card = null;
  if (progress !== null) {
    const due = progress.asking || progress.hooks.length > 0 || now - progress.startedAt >= PROGRESS_AFTER_MS;
    card = due ? progressCard(progress, now, palette, keyOf, onCommand) : null;
  } else if (sheet?.kind === "keys") {
    card = keysSheet({ filter: sheet.filter, input: inputs.keys, bindings, configPath, palette, onCommand });
  } else if (onPage !== null || sheet === null) {
    card = null;
  } else if (sheet.kind === "failure") {
    card = failureSheet({ sheet, actions: failureActions(state, live), settling: state.abandoned, palette, keyOf, onCommand });
  } else if (sheet.kind === "config") {
    const repoPath = state.repoFile?.path ?? (ready === null ? ".spacr.json" : `${ready.repo.main}/.spacr.json`);
    const machine = ready?.repo.machine ?? null;
    card = configSheet(
      sheet.problems,
      { user: configPath, repo: machine === null ? repoPath : `${repoPath} on ${machine}` },
      palette,
      onClose,
    );
  } else if (sheet.kind === "approval") {
    card = approvalSheet({
      sheet,
      mono,
      palette,
      keyOf,
      onCommand,
      onWhole: (cx) => {
        onAsk("whole-file", cx);
      },
    });
  } else if (sheet.kind === "pulls-off") {
    card = pullsOffSheet(sheet, palette, keyOf, onCommand);
  } else if (sheet.kind === "remove") {
    card = removeSheet({
      sheet,
      loss: lossOf(sheet),
      machine: ready?.repo.machine ?? null,
      main: ready?.repo.main ?? "",
      palette,
      now,
      keyOf,
      onCommand,
    });
  } else if (ready !== null) {
    card = newBranchSheet({
      sheet,
      check: nameCheck(ready.repo, live, sheet.name, sheet.base, fetchAccount(state.pulls, ready.repo.machine)),
      details: state.details[`new:${sheet.name.trim()}`] ?? null,
      input: inputs.name,
      palette,
      keyOf,
      onCommand,
      onBase: (cx) => {
        onAsk("base-wanted", cx);
      },
      layout: sheet.layout ?? layoutChoice(state, chooserFor(state))?.picked.name ?? null,
      onLayout: (cx) => {
        onAsk("layout-wanted", cx);
      },
    });
  }

  const newBranch = sheet?.kind === "new-branch" && sheet.name.trim() !== "" ? sheet.name.trim() : "the new branch";
  const on = state.pulls?.status === "on" ? state.pulls : null;
  const via = ready !== null && ready.repo.machine !== null && on?.via === null ? " via this computer" : "";
  const as = on === null || on.account === null ? "" : ` as ${on.account}`;
  return dialogFrame({
    page:
      onPage === null
        ? null
        : onPage.kind === "repos"
          ? "Switch repo"
          : onPage.kind === "base"
            ? `Base for ${newBranch}`
            : `Layout for ${target?.kind === "create" ? target.wanted.title : newBranch}`,
    repo: ready?.repo.name ?? null,
    machine: ready?.repo.machine ?? null,
    remark: via === "" && as === "" ? null : `pull requests${via}${as}`,
    freshness: onPage === null ? freshnessOf(state) : null,
    banner:
      state.banner !== null
        ? bannerLine(state.banner, state, palette, onAsk)
        : state.problems.length > 0
          ? bannerLine({ kind: "config", problems: state.problems }, state, palette, onAsk)
          : null,
    body,
    hint: div()
      .flex_1()
      .min_w(0)
      .truncate()
      .text_size(11)
      .text_color(state.note === null ? palette.dim : palette.ansi3)
      .child(state.note ?? keys),
    actions,
    sheet: card,
    palette,
    onKey,
    onCommand,
    onResize,
  });
}
