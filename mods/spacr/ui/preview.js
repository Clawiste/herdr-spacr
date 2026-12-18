import { div } from "gpui-kit";
import { TextView, h_flex, v_flex } from "gpui-base";
import { age } from "../core/age.js";
import { ACCOUNTS_ARGS, AUTH_ARGS } from "../core/github.js";
import { unknownMachine } from "../core/live.js";
import { layoutDrawing } from "./drawing.js";
import { checkMark, homeWritten, reviewWord } from "./list.js";

const REVIEW_STATES = { approved: "Approved", changes: "Changes requested", required: "Waiting for review" };
const CHECK_STATES = { passed: "All passed", failed: "Some failed", running: "Running" };
const FROM = { "built-in": "Built into spacr", user: "From your config.json", repo: "From .spacr.json in the repo" };

/**
 * A layout as a row's space would be made with it, filled in with what is
 * known of the space.
 *
 * @typedef {object} LayoutShown
 * @property {import("../core/config.js").NamedLayout} named
 * @property {boolean} unapproved  It comes from a repo file not approved as it is.
 * @property {import("../core/result.js").Result<import("../core/layout-plan.js").LayoutPlan, import("../core/layout-plan.js").LayoutProblem>} plan
 */

/**
 * @param {import("../core/layout-plan.js").LayoutProblem} problem
 * @returns {string}  Why the layout can't be laid out for the space, in a sentence.
 */
function layoutProblem(problem) {
  switch (problem.kind) {
    case "agent-unknown":
      return `Herdr doesn't know the agent "${problem.agent}".`;
    case "agent-missing":
      return `${problem.agent} is not installed there.`;
    case "unsafe-value":
      return `With this space's values filled in, ${problem.place} ${problem.problem}.`;
  }
}

/**
 * @param {import("../core/github.js").PullsOff} off
 * @param {string | null} machine  The repo's machine.
 * @returns {{ why: string, checked: string, fix: string, copy: string | null }}  Why pull requests are off, what was checked, and the fix, with the command to copy if there is one.
 */
export function offExplained(off, machine) {
  if (off.reason === "not-github") {
    return {
      why: "No remote of this repository is on GitHub.",
      checked: `the remotes in the repository's git config (on ${machine ?? "this computer"})`,
      fix: "add a remote on github.com, such as git remote add upstream git@github.com:OWNER/NAME.git",
      copy: null,
    };
  }
  const where = off.machine ?? "this computer";
  const command = ["gh", ...ACCOUNTS_ARGS].join(" ");
  return off.reason === "missing"
    ? {
        why: `The GitHub CLI is not installed on ${where}.`,
        checked: `${command} (could not start, on ${where})`,
        fix: `install it on ${where} from https://cli.github.com, then run gh auth login there`,
        copy: null,
      }
    : {
        why: `The GitHub CLI on ${where} is not signed in.`,
        checked:
          off.code === null
            ? `${command} (no account of github.com it can use, on ${where})`
            : `${["gh", ...AUTH_ARGS].join(" ")} (exit ${String(off.code)}, on ${where})`,
        fix: `gh auth login (run it in a terminal on ${where})`,
        copy: "gh auth login",
      };
}

/**
 * @param {number} count
 * @param {string} one  The word for one, such as `commit`; an `s` makes it many.
 */
export function counted(count, one) {
  return `${String(count)} ${one}${count === 1 ? "" : "s"}`;
}

/**
 * @param {import("../core/git.js").Changes} changes  With at least one file in them.
 * @returns {string}  What is not committed, naming only the kinds there are: `1 new file not committed`.
 */
export function uncommitted({ changed, untracked }) {
  const kinds = [...(changed > 0 ? [counted(changed, "changed file")] : []), ...(untracked > 0 ? [counted(untracked, "new file")] : [])];
  return `${kinds.join(" and ")} not committed`;
}

/**
 * @param {import("../core/git.js").Commit[]} commits
 * @param {import("./palette.js").Palette} palette
 * @param {number} now  In milliseconds.
 * @returns {import("gpui-kit").Element[]}  One line per commit: its id, what it says, how old it is.
 */
export function commitLines(commits, palette, now) {
  return commits.map((commit) =>
    h_flex()
      .flex_none()
      .gap(8)
      .text_size(12)
      .child(div().flex_none().text_color(palette.dim).child(commit.id))
      .child(div().flex_1().min_w(0).truncate().text_color(palette.muted).child(commit.subject))
      .child(
        div()
          .flex_none()
          .text_color(palette.dim)
          .child(age(now / 1000 - commit.committedAt)),
      ),
  );
}

/**
 * What the highlighted row is, beside the list.
 *
 * @param {object} preview
 * @param {import("../core/home.js").Row | null} preview.row
 * @param {import("../flows/load.js").Details | null} preview.details  null until they are read.
 * @param {LayoutShown | null} preview.layout  The layout the row's space would be made with, or the layout row's own; null when there is none.
 * @param {import("../core/live.js").LiveAgent[]} preview.agents
 * @param {string | null} preview.defaultBranch
 * @param {string | null} preview.machine  The repo's machine.
 * @param {{ machine: string | null, folder: string } | null} preview.home  The person's home folder and its machine, shown as `~` in
 *   that machine's paths; null when it is not known.
 * @param {import("./palette.js").Palette} preview.palette
 * @param {number} preview.now  In milliseconds.
 */
export function previewPanel({ row, details, layout, agents, defaultBranch, machine, home, palette, now }) {
  /** @param {string} text */
  const line = (text) => div().flex_none().text_color(palette.muted).child(text);
  /**
   * @param {string} path
   * @param {string | null} on  The path's machine.
   */
  const folder = (path, on = machine) => line(homeWritten(path, home?.machine === on ? home.folder : null));
  /** @param {string} text */
  const label = (text) => div().flex_none().pt(6).text_size(11).text_color(palette.dim).child(text);
  /** @param {import("../core/github.js").PullRequest} pull */
  const linked = (pull) => {
    const mark = checkMark(pull.checks, palette);
    const word = reviewWord(pull);
    return [
      label("Pull request"),
      line(`#${String(pull.number)} ${pull.title}`),
      h_flex()
        .flex_none()
        .gap(6)
        .text_size(12)
        .child(div().text_color(mark.color).child(mark.glyph))
        .child(
          div()
            .text_color(palette.muted)
            .child(word === "" ? "No review needed" : word),
        ),
    ];
  };
  /** @type {import("gpui-kit").Element[]} */
  const content = [];
  const history = details?.kind === "history" ? details : null;
  switch (row?.kind) {
    case undefined:
    case "more":
    case "layout":
    case "folded":
      break;
    case "repo": {
      const saved = row.savedAt === null ? null : age((now - row.savedAt) / 1000);
      content.push(
        folder(row.folder, row.machine),
        line(`${row.machine === null ? "On this computer" : `On ${row.machine}`}${row.away ? " · can't reach it now" : ""}`),
        ...(row.defaultBranch === null ? [] : [label("Default branch"), line(row.defaultBranch)]),
        label("Saved"),
        line(saved === null ? "Not opened in spacr yet" : saved === "now" ? "Just now" : `${saved} ago`),
        label("Spaces"),
        ...(row.spaces.length === 0 ? [line("None open")] : row.spaces.map((name) => line(name))),
        ...(row.current ? [label("Home shows this repo.")] : []),
      );
      break;
    }
    case "project": {
      const { spaces } = row;
      const on = row.machine ?? "this computer";
      const here = agents.filter((agent) => spaces?.some((space) => space.id === agent.space) === true);
      const unread = row.reading
        ? "Reading…"
        : row.away
          ? `Unknown while ${on} is away`
          : `Couldn't read your home folder on ${on}; Enter tries again`;
      content.push(
        ...(row.description === null ? [] : [line(row.description)]),
        line(row.folder),
        line(row.unknown ? unknownMachine(on) : `On ${on}${row.away ? " · can't reach it now" : ""}`),
        ...(row.unknown
          ? []
          : [
              label("Spaces"),
              ...(spaces === null ? [line(unread)] : spaces.length === 0 ? [line("None open")] : spaces.map((space) => line(space.name))),
            ]),
        ...(here.length === 0 ? [] : [label("Agents"), ...here.map((agent) => line(`${agent.name}: ${agent.status}`))]),
        ...(spaces?.length === 0 && layout === null ? [label("Layout"), line(row.layout), line("Reading…")] : []),
      );
      break;
    }
    case "pull": {
      const { pull, github } = row;
      const described = details?.kind === "pull" ? details : null;
      const updated = age((now - pull.updatedAt) / 1000);
      content.push(
        line(`${pull.author} · ${pull.headOwner ?? github.owner}:${pull.head} → ${pull.base}`),
        TextView.markdown(
          `spacr-pull-link-${String(pull.number)}`,
          `${pull.draft ? "Draft · " : ""}Updated ${updated === "now" ? "just now" : `${updated} ago`} · [Open on GitHub ↗](<${pull.url}>)`,
        )
          .raw_html(false)
          .flex_none()
          .text_size(12)
          .text_color(palette.muted),
      );
      if (pull.fork && !pull.maintainerCanModify) {
        content.push(line("Read-only: you can pull but not push."));
      }
      const mark = checkMark(pull.checks, palette);
      content.push(
        label("Checks"),
        described === null
          ? h_flex()
              .flex_none()
              .gap(6)
              .text_size(12)
              .child(div().text_color(mark.color).child(mark.glyph))
              .child(
                div()
                  .text_color(palette.muted)
                  .child(pull.checks === null ? "None" : CHECK_STATES[pull.checks]),
              )
          : described.checks.length === 0
            ? line("None")
            : h_flex()
                .flex_none()
                .flex_wrap()
                .gap(10)
                .text_size(12)
                .children(
                  described.checks.map((check) => {
                    const each = checkMark(check.state, palette);
                    return h_flex()
                      .flex_none()
                      .gap(4)
                      .child(div().text_color(each.color).child(each.glyph))
                      .child(div().text_color(palette.muted).child(check.name));
                  }),
                ),
        label("Review"),
        line(pull.draft ? "Draft" : pull.review === null ? "None needed" : REVIEW_STATES[pull.review]),
        label("Description"),
        described === null
          ? line("Reading…")
          : described.body.trim() === ""
            ? line("No description.")
            : TextView.markdown(`spacr-pull-body-${String(pull.number)}`, described.body)
                .raw_html(false)
                .flex_none()
                .text_color(palette.muted),
      );
      break;
    }
    case "pulls-off": {
      const { why, checked, fix } = offExplained(row.off, machine);
      content.push(
        line(why),
        label("Checked"),
        line(checked),
        label("Fix"),
        line(fix),
        label("Spaces, branches and new branches still work."),
      );
      break;
    }
    case "pulls-none":
      content.push(
        line(
          row.scope !== "all"
            ? "Enter shows every open pull request."
            : row.elsewhere
              ? "Each open pull request is listed with its space or branch."
              : "This repository has no open pull request.",
        ),
      );
      break;
    case "checkout": {
      content.push(
        folder(row.path),
        line(
          row.missing
            ? "Its folder is gone. Remove cleans up what git still keeps of it."
            : row.space === null
              ? "No space yet"
              : "Open in a space",
        ),
      );
      if (row.changes !== null) {
        const { changed, untracked } = row.changes;
        content.push(line(changed + untracked === 0 ? "Nothing uncommitted" : uncommitted(row.changes)));
      }
      if (history?.unpushed !== undefined && history.unpushed !== null && history.unpushed > 0) {
        content.push(line(`${counted(history.unpushed, "commit")} not pushed anywhere`));
      }
      const here = agents.filter((agent) => agent.space === row.space);
      if (here.length > 0) {
        content.push(label("Agents"), ...here.map((agent) => line(`${agent.name}: ${agent.status}`)));
      }
      if (row.pull !== null) {
        content.push(...linked(row.pull));
      }
      break;
    }
    case "branch":
      if (row.remote !== null) {
        content.push(line(`Only on ${row.remote}. Opening it makes a local branch that follows it.`));
      }
      if (row.pull !== null) {
        content.push(...linked(row.pull));
      }
      break;
    case "new":
      if (row.name !== "" && row.problem === null) {
        content.push(line(`Starts from ${row.base}`));
        if (details?.kind === "planned" && details.path !== null) {
          content.push(label("Creates"), folder(details.path));
        }
      } else {
        content.push(
          line(
            row.problem === null
              ? "Type a name in the filter, or press Enter for the options."
              : `That name can't be used: ${row.problem}.`,
          ),
        );
      }
      break;
  }
  if (history !== null) {
    if (history.ahead !== null && history.behind !== null && defaultBranch !== null) {
      content.push(line(`${String(history.ahead)} ahead, ${String(history.behind)} behind ${defaultBranch}`));
    }
    content.push(label("Latest commits"), ...commitLines(history.commits, palette, now));
  }
  if (
    row !== null &&
    (row.kind === "checkout" || row.kind === "branch" || row.kind === "new") &&
    details === null &&
    content.length === 0
  ) {
    content.push(line("Reading…"));
  }
  if (layout !== null) {
    const { named, unapproved, plan } = layout;
    const from = `${FROM[named.origin]}${named.origin === "repo" ? (unapproved ? " · needs approval" : " · approved") : ""}`;
    content.push(
      ...(row?.kind === "layout"
        ? [line(from), ...(named.layout.description === null ? [] : [line(named.layout.description)])]
        : [label("Layout"), line(`${named.name}${unapproved ? " · needs approval" : ""}`)]),
      ...(plan.ok ? layoutDrawing(plan.value, palette) : [line(layoutProblem(plan.error))]),
    );
  }
  return v_flex()
    .id("spacr-preview")
    .flex_1()
    .min_w(0)
    .min_h(0)
    .p(12)
    .gap(4)
    .rounded(8)
    .border(1)
    .border_color(palette.border)
    .overflow_y_scroll()
    .children([
      div()
        .flex_none()
        .font_semibold()
        .text_color(palette.foreground)
        .child(row?.title ?? ""),
      ...content,
    ]);
}
