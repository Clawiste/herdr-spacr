import { div, svg } from "gpui-kit";
import { Input, Scrollbar, h_flex, v_flex } from "gpui-base";
import { age } from "../core/age.js";
import { SCOPES } from "../core/github.js";
import { SCOPE_NAMES, hasHeader } from "../core/home.js";
import { chip, spinner } from "./buttons.js";

const SECTION_TITLES = {
  spaces: "SPACES",
  pulls: "PULL REQUESTS",
  branches: "BRANCHES",
  new: "",
  bases: "",
  layouts: "",
  projects: "PROJECTS",
  machine: "",
};

/** @typedef {"remove" | "options"} RowAction  What a row's hover icon does. */

/** @type {Record<RowAction, { icon: string, id: string }>} */
const ROW_ACTIONS = { remove: { icon: "mods/spacr/trash.svg", id: "remove" }, options: { icon: "mods/spacr/layers.svg", id: "layout" } };
/** @type {Record<import("../core/config.js").Origin, string>} */
const ORIGIN_NAMES = { "built-in": "Built in", user: "Yours", repo: "Repo" };
const NARROW_SCOPE_NAMES = { ...SCOPE_NAMES, review: "Review" };
const CHECK_GLYPHS = { passed: "✓", failed: "✕", running: "◐" };
const REVIEW_WORDS = { approved: "Approved", changes: "Changes", required: "Review" };
const ACTION_SLOT = 20;

/**
 * The columns at the right end of every space, pull request and branch row, left to right: their widths in the full and the
 * compact list, null where the list does not draw it, and the kinds of row that can ever fill them. A lane a row has nothing for
 * yet is drawn empty at its width, so the lanes line up from row to row and under their titles in the section's header; the lanes
 * left of every one its kind can fill are left out, so the title gets their room.
 *
 * @type {Record<"author" | "pr" | "checks" | "review" | "detail" | "agent" | "actions", { full: number, compact: number | null, kinds: LaneRowKind[] }>}
 */
const LANES = {
  author: { full: 110, compact: null, kinds: ["pull", "branch"] },
  pr: { full: 40, compact: 40, kinds: ["checkout", "branch"] },
  checks: { full: 40, compact: 14, kinds: ["checkout", "pull", "branch"] },
  review: { full: 60, compact: 14, kinds: ["checkout", "pull", "branch"] },
  detail: { full: 60, compact: 60, kinds: ["checkout", "pull", "branch"] },
  agent: { full: 12, compact: 12, kinds: ["checkout"] },
  actions: { full: 2 * ACTION_SLOT + 8, compact: 2 * ACTION_SLOT + 8, kinds: ["checkout", "pull", "branch"] },
};

/** @typedef {"checkout" | "pull" | "branch"} LaneRowKind  A kind of row whose cells are lanes. */

/** @typedef {keyof typeof LANES} Lane */

/**
 * @typedef {object} LaneTitle  What a section's header calls one lane, or a run of them.
 * @property {Lane[]} lanes
 * @property {string} text
 * @property {"right" | "center"} [align]  Left when not given.
 * @property {string} [tip]
 * @property {true} [pulls]  It names a pull request's lane, so it is hidden when pull requests are off.
 */

const CHECKS_TIP = "✓ passed · ✕ failed · ◐ running · – none";
const STATUS_TIP = `Checks: ${CHECKS_TIP}. Review: A approved · C changes requested · R review needed · D draft`;
/** @type {Record<"author" | "pr" | "checks" | "review" | "pull" | "status" | "changes" | "committed" | "pullAuthor" | "agent", LaneTitle>} */
const TITLES = {
  author: { lanes: ["author"], text: "Author" },
  pr: { lanes: ["pr"], text: "PR", align: "right", pulls: true },
  checks: { lanes: ["checks"], text: "Checks", align: "center", tip: CHECKS_TIP, pulls: true },
  review: { lanes: ["review"], text: "Review", pulls: true },
  pull: { lanes: ["pr", "checks", "review"], text: "Pull request", align: "right", tip: STATUS_TIP, pulls: true },
  status: { lanes: ["pr", "checks", "review"], text: "Status", align: "right", tip: STATUS_TIP, pulls: true },
  changes: { lanes: ["detail"], text: "Changes", tip: "✎ uncommitted · ↑ commits ahead of main · ↓ behind" },
  committed: { lanes: ["detail", "agent", "actions"], text: "Last commit", tip: "When the branch's newest commit was made" },
  pullAuthor: { lanes: ["detail"], text: "Author" },
  agent: { lanes: ["agent", "actions"], text: "Agent", tip: "What the agents in its space are doing" },
};
/** @type {Record<import("../core/home.js").Foldable, Record<"full" | "compact", LaneTitle[]>>} */
const LANE_TITLES = {
  spaces: {
    full: [TITLES.pr, TITLES.checks, TITLES.review, TITLES.changes, TITLES.agent],
    compact: [TITLES.pull, TITLES.changes, TITLES.agent],
  },
  pulls: { full: [TITLES.author, TITLES.checks, TITLES.review], compact: [TITLES.status, TITLES.pullAuthor] },
  branches: {
    full: [TITLES.author, TITLES.pr, TITLES.checks, TITLES.review, TITLES.committed],
    compact: [TITLES.pull, TITLES.committed],
  },
};

/**
 * @param {import("../core/home.js").Row} row
 * @param {import("./palette.js").Palette} palette
 * @returns {import("gpui-kit").Element}  What leads the row and tells its kind apart.
 */
function lead(row, palette) {
  const open = (row.kind === "checkout" && row.space !== null) || ((row.kind === "repo" || row.kind === "project") && row.current);
  const glyph = {
    checkout: open ? "●" : "○",
    pull: "",
    "pulls-off": "–",
    "pulls-none": "",
    branch: "",
    new: "+",
    more: "",
    layout: "",
    folded: "",
    repo: open ? "●" : "",
    project: open ? "●" : "",
  }[row.kind];
  return div()
    .w(12)
    .flex_none()
    .text_color(open ? palette.accent : palette.dim)
    .child(glyph);
}

/**
 * @param {import("../core/home.js").Row} row
 * @param {import("./palette.js").Palette} palette
 * @returns {import("gpui-kit").Element}  The row's title, with the letters the filter matched in the accent colour and a pull request's number in its own,
 *   and right after it the row's tags. One that does not fit ends in "…" before its tags, unless it has matched letters: those are cut off without it.
 */
function title(row, palette) {
  /**
   * @param {string} text
   * @param {import("./palette.js").Color} color
   */
  const note = (text, color) => div().flex_none().text_size(11).text_color(color).child(text);
  const tags = [
    ...(row.kind === "checkout" && row.here ? [note("here", palette.accent)] : []),
    ...(row.kind === "checkout" && row.missing ? [note("missing", palette.ansi3)] : []),
    ...(row.kind === "pull" && row.pull.fork ? [tag("fork", palette)] : []),
    ...(row.kind === "branch" && row.remote !== null ? [tag("remote", palette)] : []),
    ...(row.kind === "layout" && row.unapproved ? [note("Needs approval", palette.ansi3)] : []),
    ...(row.kind === "layout" && row.picked ? [tag("Default", palette)] : []),
    ...(row.kind === "project" && row.machine !== null ? [tag(row.machine, palette)] : []),
  ].map((each) => each.ml(6));
  const dim =
    row.kind === "more" ||
    row.kind === "pulls-off" ||
    row.kind === "pulls-none" ||
    row.kind === "folded" ||
    (row.kind === "new" && row.problem !== null) ||
    ((row.kind === "repo" || row.kind === "project") && row.away);
  const numbered = row.kind === "pull" ? `#${String(row.pull.number)}`.length : 0;
  const plainColor = dim ? palette.dim : palette.foreground;
  if (row.positions.length === 0) {
    return h_flex()
      .flex_1()
      .min_w(0)
      .whitespace_nowrap()
      .children([
        ...(numbered === 0 ? [] : [div().flex_none().text_color(palette.ansi4).child(row.title.slice(0, numbered))]),
        div().min_w(0).truncate().text_color(plainColor).child(row.title.slice(numbered)),
        ...tags,
      ]);
  }
  /** @type {{ text: string, color: import("./palette.js").Color }[]} */
  const runs = [];
  for (let index = 0; index < row.title.length; index += 1) {
    const plain = index < numbered ? palette.ansi4 : plainColor;
    const color = row.positions.includes(index) ? palette.accent : plain;
    const last = runs.at(-1);
    if (last?.color === color) {
      last.text += row.title.charAt(index);
    } else {
      runs.push({ text: row.title.charAt(index), color });
    }
  }
  return h_flex()
    .flex_1()
    .min_w(0)
    .whitespace_nowrap()
    .child(
      h_flex()
        .min_w(0)
        .overflow_hidden()
        .children(runs.map((run) => div().text_color(run.color).child(run.text))),
    )
    .children(tags);
}

/**
 * @param {string} word
 * @param {import("./palette.js").Palette} palette
 * @returns {import("gpui-kit").Element}  A small outlined word, such as `remote`.
 */
function tag(word, palette) {
  return div().flex_none().px(4).rounded(4).border(1).border_color(palette.border).text_size(11).text_color(palette.dim).child(word);
}

/**
 * @param {number} width
 * @param {string} text
 * @param {import("./palette.js").Color} color
 */
function cell(width, text, color) {
  return div().w(width).flex_none().truncate().text_size(11).text_color(color).child(text);
}

/**
 * @param {string} path
 * @param {string | null} home  The person's home folder on the path's machine; null when it is not known.
 * @returns {string}  The path with the home folder written as `~`, when it is in it.
 */
export function homeWritten(path, home) {
  return home !== null && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path;
}

/**
 * @param {import("../core/github.js").CheckState | null} checks
 * @param {import("./palette.js").Palette} palette
 * @returns {{ glyph: string, color: import("./palette.js").Color }}  How a check, or all of a pull request's checks, came out.
 */
export function checkMark(checks, palette) {
  if (checks === null) {
    return { glyph: "–", color: palette.dim };
  }
  return { glyph: CHECK_GLYPHS[checks], color: { passed: palette.ansi2, failed: palette.ansi1, running: palette.ansi3 }[checks] };
}

/**
 * @param {import("../core/github.js").PullRequest} pull
 * @returns {string}  Where its review stands, in a word: Draft, Approved, Changes or Review; empty when nobody needs to review it.
 */
export function reviewWord(pull) {
  return pull.draft ? "Draft" : pull.review === null ? "" : REVIEW_WORDS[pull.review];
}

/**
 * @param {Lane} lane
 * @param {boolean} compact
 */
function laneWidth(lane, compact) {
  return compact ? LANES[lane].compact : LANES[lane].full;
}

/**
 * @param {LaneRowKind} kind
 * @param {Partial<Record<Lane, import("gpui-kit").Element>>} filled  What the row has in each lane.
 * @param {boolean} compact
 * @returns {import("gpui-kit").Element[]}  Every lane the list draws but Actions, from the first one rows of the kind can fill, at its
 *   width; those the row has nothing in yet empty.
 */
function lanes(kind, filled, compact) {
  const drawn = /** @type {Lane[]} */ (Object.keys(LANES)).filter((lane) => lane !== "actions" && laneWidth(lane, compact) !== null);
  const first = drawn.findIndex((lane) => LANES[lane].kinds.includes(kind));
  return drawn.slice(first).map((lane) => (filled[lane] ?? div()).w(laneWidth(lane, compact) ?? 0).flex_none());
}

/**
 * @param {string} text
 * @param {import("./palette.js").Color} color
 */
function word(text, color) {
  return div().truncate().text_size(11).text_color(color).child(text);
}

/**
 * @param {import("../core/github.js").PullRequest | null} pull
 * @param {boolean} numbered  Whether its number goes in the PR lane: on a pull request's own row the number leads the title.
 * @param {import("./palette.js").Palette} palette
 * @param {boolean} compact
 * @returns {Partial<Record<Lane, import("gpui-kit").Element>>}  A pull request's PR, Checks and Review lanes; none when there is no pull request.
 */
function pullLanes(pull, numbered, palette, compact) {
  if (pull === null) {
    return {};
  }
  const mark = checkMark(pull.checks, palette);
  const review = reviewWord(pull);
  return {
    ...(numbered ? { pr: word(`#${String(pull.number)}`, palette.ansi4).text_right() } : {}),
    checks: word(mark.glyph, mark.color).text_center(),
    review: compact ? word(review.charAt(0), palette.dim).text_center() : word(review, palette.dim),
  };
}

/**
 * @param {import("../core/home.js").Row} row
 * @param {object} look
 * @param {import("./palette.js").Palette} look.palette
 * @param {boolean} look.narrow  Whether the dialog is narrow: a repo row shows only its spaces; the highlighted one's path goes under it.
 * @param {boolean} look.compact  Whether the list is too narrow for every cell.
 * @param {string | null} look.home  The person's home folder on a repo row's machine; null when it is not known.
 * @param {number} look.now  In milliseconds.
 * @returns {import("gpui-kit").Element[]}  The cells at the row's right end. Each has a fixed width, so a value that arrives late moves nothing.
 */
function cells(row, { palette, narrow, compact, home, now }) {
  switch (row.kind) {
    case "branch":
      return lanes(
        "branch",
        {
          author: word(row.author, palette.dim),
          ...pullLanes(row.pull, true, palette, compact),
          detail: word(age(now / 1000 - row.committedAt), palette.dim),
        },
        compact,
      );
    case "pull":
      return lanes(
        "pull",
        compact
          ? { ...pullLanes(row.pull, false, palette, compact), detail: word(row.pull.author, palette.dim) }
          : { author: word(row.pull.author, palette.dim), ...pullLanes(row.pull, false, palette, compact) },
        compact,
      );
    case "pulls-off":
      return [div().flex_none().text_size(11).text_color(palette.accent).child("Details")];
    case "pulls-none":
      return row.scope === "all" ? [] : [div().flex_none().text_size(11).text_color(palette.accent).child("Show all")];
    case "new":
    case "more":
      return [];
    case "folded":
      return [div().flex_none().text_size(11).text_color(palette.accent).child("Show")];
    case "repo": {
      const spaces = row.spaces.length === 0 ? "" : row.spaces.length === 1 ? "1 space" : `${String(row.spaces.length)} spaces`;
      const old = row.savedAt === null ? null : age((now - row.savedAt) / 1000);
      const saved = row.reading ? "reading…" : old === null ? "" : old === "now" ? "saved just now" : `saved ${old} ago`;
      const parent = homeWritten(row.folder.slice(0, row.folder.lastIndexOf("/")) || "/", home);
      return narrow
        ? [cell(64, spaces, palette.dim)]
        : [cell(140, parent, palette.dim), cell(64, spaces, palette.dim), ...(compact ? [] : [cell(100, saved, palette.dim)])];
    }
    case "project": {
      const count = row.spaces?.length ?? 0;
      const spaces = count === 0 ? "" : count === 1 ? "1 space" : `${String(count)} spaces`;
      return narrow
        ? [cell(64, spaces, palette.dim)]
        : [cell(140, row.folder, palette.dim), cell(64, spaces, palette.dim), ...(compact ? [] : [cell(100, "", palette.dim)])];
    }
    case "layout":
      return [cell(60, ORIGIN_NAMES[row.origin], palette.dim)];
    case "checkout":
      break;
  }
  const dirty = row.changes !== null && row.changes.changed + row.changes.untracked > 0;
  const sides = [row.ahead > 0 ? `↑${String(row.ahead)}` : "", row.behind > 0 ? `↓${String(row.behind)}` : ""].join(" ").trim();
  return lanes(
    "checkout",
    {
      ...pullLanes(row.pull, true, palette, compact),
      detail: h_flex().children([cell(14, dirty ? "✎" : "", palette.ansi3), word(sides, palette.dim).flex_1().min_w(0)]),
      agent:
        row.status === "working"
          ? spinner().text_color(palette.working)
          : div()
              .text_color(row.status === null ? palette.dim : palette[row.status])
              .child(row.status === null ? "" : row.status === "idle" ? "○" : "●"),
    },
    compact,
  );
}

/**
 * @param {NonNullable<import("../core/home.js").Section["machine"]>} machine
 * @param {import("./palette.js").Palette} palette
 * @param {(machine: string | null, cx: import("gpui-kit").Context) => void} onRescan
 * @returns {import("gpui-kit").Element[]}  How the machine is doing, after its name, with what can be done about it.
 */
function machineNote({ name, state, retry }, palette, onRescan) {
  /** @param {string} text */
  const warning = (text) => div().flex_1().min_w(0).truncate().text_color(palette.ansi3).child(text);
  const again = retry
    ? [
        chip(`spacr-rescan-${name ?? ""}`, "Try again", palette, (cx) => {
          onRescan(name, cx);
        }),
      ]
    : [];
  switch (state.kind) {
    case "fine":
      return [];
    case "reading":
      return [h_flex().flex_none().gap(6).text_color(palette.dim).child(spinner()).child("asking…")];
    case "away":
      return [warning(`Can't reach it${state.why === null ? "" : `: ${state.why}`}`), ...again];
    case "login": {
      const login = `hc machine login ${name ?? ""}`;
      return [
        warning(`Needs a login: ${login}`),
        chip(`spacr-login-${name ?? ""}`, "Copy", palette, (cx) => {
          cx.write_to_clipboard(login);
        }),
        ...again,
      ];
    }
    case "failed":
      return [warning("Couldn't search its folders"), ...again];
  }
}

/**
 * @param {import("../core/home.js").Section} section
 * @param {object} look
 * @param {import("../core/github.js").Scope | null} look.scope  The scope shown; null when pull requests are off and it cannot be changed.
 * @param {import("./palette.js").Palette} look.palette
 * @param {boolean} look.narrow
 * @param {boolean} look.compact
 * @param {boolean} look.pullTitles  Whether the pull requests' header has room for its lanes' titles beside the scope.
 * @param {(scope: import("../core/github.js").Scope, cx: import("gpui-kit").Context) => void} look.onScope
 * @param {(section: import("../core/home.js").Foldable, cx: import("gpui-kit").Context) => void} look.onFold
 * @param {(machine: string | null, cx: import("gpui-kit").Context) => void} look.onRescan
 * @returns {import("gpui-kit").Element}  The section's title, which folds it; for pull requests the scope they are shown in; for a machine how it is doing;
 *   and over the lanes of an unfolded Home section, what each of them shows.
 */
function header(section, { scope, palette, narrow, compact, pullTitles, onScope, onFold, onRescan }) {
  const heading = h_flex().flex_none().px(10).pt(10).pb(4).gap(8).items_center().text_size(11);
  const { id, machine } = section;
  if (machine !== undefined) {
    return heading
      .child(
        div()
          .flex_none()
          .font_semibold()
          .text_color(palette.dim)
          .child(machine.name === null ? "THIS COMPUTER" : machine.name.toUpperCase()),
      )
      .children(machineNote(machine, palette, onRescan));
  }
  const folded = section.rows[0]?.kind === "folded";
  const foldable = id === "spaces" || id === "pulls" || id === "branches" ? id : null;
  const titles =
    foldable === null || folded || (foldable === "pulls" && (scope === null || !pullTitles))
      ? []
      : LANE_TITLES[foldable][compact ? "compact" : "full"].filter((each) => scope !== null || each.pulls !== true);
  /** @type {import("gpui-kit").Element[]} */
  const titled = [];
  let rest = titles.length === 0 ? [] : /** @type {Lane[]} */ (Object.keys(LANES)).filter((lane) => laneWidth(lane, compact) !== null);
  while (rest.length > 0) {
    const named = titles.find((each) => each.lanes[0] === rest[0]);
    const spanned = named?.lanes ?? rest.slice(0, 1);
    const width = spanned.reduce((sum, each) => sum + (laneWidth(each, compact) ?? 0), 8 * (spanned.length - 1));
    const slot =
      named === undefined
        ? div()
        : word(named.text, palette.dim)
            .id(`spacr-title-${id}-${spanned.join("-")}`)
            .when(named.align === "right", (el) => el.text_right())
            .when(named.align === "center", (el) => el.text_center());
    titled.push((named?.tip === undefined ? slot : slot.tooltip(named.tip)).w(width).flex_none());
    rest = rest.slice(spanned.length);
  }
  const name =
    foldable !== null
      ? h_flex()
          .id(`spacr-fold-${id}`)
          .when(id === "pulls", (el) => el.flex_none())
          .when(id !== "pulls", (el) => el.flex_1().min_w(0))
          .gap(4)
          .font_semibold()
          .text_color(palette.dim)
          .cursor_pointer()
          .hover((style) => style.text_color(palette.foreground))
          .on_click((_event, cx) => {
            onFold(foldable, cx);
          })
          .child(
            div()
              .flex_none()
              .w(10)
              .child(folded ? "▸" : "▾"),
          )
          .child(SECTION_TITLES[id])
      : div().flex_1().min_w(0).font_semibold().text_color(palette.dim).child(SECTION_TITLES[id]);
  if (id !== "pulls" || folded) {
    return heading.child(name).children(titled);
  }
  return heading
    .relative()
    .child(name)
    .child(
      h_flex()
        .flex_none()
        .rounded(5)
        .border(1)
        .border_color(palette.border)
        .children(
          SCOPES.map((each) => {
            const segment = div()
              .id(`spacr-scope-${each}`)
              .px(6)
              .py(1)
              .text_color(each === scope ? palette.accent : palette.dim)
              .child((narrow || compact ? NARROW_SCOPE_NAMES : SCOPE_NAMES)[each]);
            return scope === null
              ? segment
              : segment
                  .cursor_pointer()
                  .when(each === scope, (el) => el.bg(palette.selected))
                  .when(each !== scope, (el) => el.hover((style) => style.bg(palette.hover)))
                  .on_click((_event, cx) => {
                    onScope(each, cx);
                  });
          }),
        ),
    )
    .children(
      titled.length === 0 ? [] : [h_flex().absolute().inset_0().px(10).pt(10).pb(4).gap(8).items_center().justify_end().children(titled)],
    );
}

/**
 * A filter field and, under it, rows in their sections.
 *
 * @param {object} list
 * @param {import("../core/home.js").HomeView} list.view
 * @param {boolean} list.filtering  Whether the person has typed a filter.
 * @param {import("gpui-base").InputState} list.input
 * @param {import("gpui-base").ScrollHandle} list.scroll
 * @param {import("./palette.js").Palette} list.palette
 * @param {boolean} list.narrow
 * @param {boolean} list.compact  Whether the list is too narrow for every cell: rows draw the narrow layout's cells.
 * @param {boolean} list.pullTitles  Whether the pull requests' header has room for its lanes' titles beside the scope.
 * @param {{ machine: string | null, folder: string } | null} list.home  The person's home folder and its machine, written as `~` in the
 *   paths of that machine's repos; null when it is not known.
 * @param {number} list.now  In milliseconds.
 * @param {import("gpui-kit").Element | null} list.empty  Shown under the rows, when there are none to filter.
 * @param {string | null} list.hovered  The key of the row under the pointer.
 * @param {(row: import("../core/home.js").Row) => RowAction[]} list.actionsOf  What the row's hover icons do; none for a row they would do nothing on.
 * @param {(key: string, clicks: number, cx: import("gpui-kit").Context) => void} list.onRow
 * @param {(key: string, inside: boolean, cx: import("gpui-kit").Context) => void} list.onHover
 * @param {(key: string, action: RowAction, cx: import("gpui-kit").Context) => void} list.onRowAction
 * @param {(scope: import("../core/github.js").Scope, cx: import("gpui-kit").Context) => void} list.onScope
 * @param {(section: import("../core/home.js").Foldable, cx: import("gpui-kit").Context) => void} list.onFold
 * @param {(machine: string | null, cx: import("gpui-kit").Context) => void} list.onRescan
 */
export function filterList({
  view,
  filtering,
  input,
  scroll,
  palette,
  narrow,
  compact,
  pullTitles,
  home,
  now,
  empty,
  hovered,
  actionsOf,
  onRow,
  onHover,
  onRowAction,
  onScope,
  onFold,
  onRescan,
}) {
  const children = view.sections.flatMap((section) => [
    ...(hasHeader(section)
      ? [header(section, { scope: view.scope, palette, narrow, compact, pullTitles, onScope, onFold, onRescan })]
      : []),
    ...section.rows.map((row) => {
      const highlighted = row.key === view.highlighted?.key;
      const shown = highlighted || row.key === hovered;
      const pathUnder = narrow && highlighted && (row.kind === "repo" || row.kind === "project");
      const homeOnRow = row.kind === "repo" && home?.machine === row.machine ? home.folder : null;
      const inLanes = (row.kind === "checkout" || row.kind === "pull" || row.kind === "branch") && section.id !== "bases";
      const actions = actionsOf(row);
      // Drawn on every row and seen only on the hovered and highlighted ones, so the cells never move.
      /** @param {RowAction} action */
      const icon = (action) =>
        div()
          .id(`spacr-row-${ROW_ACTIONS[action].id}-${row.key}`)
          .flex_none()
          .p(3)
          .rounded(4)
          .text_color(palette.dim)
          .when(!shown, (el) => el.opacity(0))
          .cursor_pointer()
          .hover((style) => style.bg(palette.hover).text_color(palette.foreground))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            onRowAction(row.key, action, cx);
          })
          .child(svg(ROW_ACTIONS[action].icon).size(14));
      return h_flex()
        .id(`spacr-row-${row.key}`)
        .flex_none()
        .h(pathUnder ? 44 : 32)
        .px(10)
        .gap(8)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .when(highlighted, (el) => el.bg(palette.selected))
        .when(!highlighted, (el) => el.hover((style) => style.bg(palette.hover)))
        .on_click((event, cx) => {
          onRow(row.key, event.click_count, cx);
        })
        .on_hover((inside, cx) => {
          onHover(row.key, inside, cx);
        })
        .child(lead(row, palette))
        .child(
          pathUnder
            ? v_flex()
                .flex_1()
                .min_w(0)
                .child(title(row, palette))
                .child(div().truncate().text_size(11).text_color(palette.dim).child(homeWritten(row.folder, homeOnRow)))
            : title(row, palette),
        )
        .children(cells(row, { palette, narrow, compact, home: homeOnRow, now }))
        .children(
          inLanes
            ? [
                h_flex()
                  .w(LANES.actions.full)
                  .flex_none()
                  .gap(8)
                  .children(
                    /** @type {RowAction[]} */ (Object.keys(ROW_ACTIONS)).map((action) =>
                      actions.includes(action) ? icon(action) : div().w(ACTION_SLOT).flex_none(),
                    ),
                  ),
              ]
            : actions.map(icon),
        );
    }),
    ...(section.reading ? [div().flex_none().h(32).px(10).text_color(palette.dim).child("Reading…")] : []),
    ...(section.limited === null
      ? []
      : [
          div()
            .flex_none()
            .h(24)
            .px(30)
            .text_size(11)
            .text_color(palette.dim)
            .child(`${String(section.limited)} newest shown`),
        ]),
  ]);
  return v_flex()
    .flex_1()
    .min_w(0)
    .min_h(0)
    .gap(6)
    .child(
      h_flex()
        .flex_none()
        .h(36)
        .px(10)
        .gap(8)
        .items_center()
        .rounded(8)
        .border(1)
        .border_color(palette.accent)
        .bg(palette.background)
        .child(svg("mods/spacr/search.svg").size(15).flex_none().text_color(palette.dim))
        .child(Input.new(input).flex_1().h_full().text_color(palette.foreground))
        .child(
          div()
            .flex_none()
            .text_size(11)
            .text_color(palette.dim)
            .child(filtering ? `${String(view.shown)} / ${String(view.total)}` : String(view.total)),
        ),
    )
    .child(
      div()
        .relative()
        .flex_1()
        .min_h(0)
        .child(
          v_flex()
            .id("spacr-list")
            .size_full()
            .overflow_y_scroll()
            .track_scroll(scroll)
            .children(empty === null ? children : [...children, empty]),
        )
        .child(Scrollbar.vertical("spacr-list").absolute().inset_0()),
    );
}
