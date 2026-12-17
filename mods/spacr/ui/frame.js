import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { chip, spinner } from "./buttons.js";

export const FRAME_PADDING = 16;

/**
 * The dialog's frame: who it is about on top, the screen in the middle, hints
 * and the buttons at the bottom, and a sheet over all of it.
 *
 * @param {object} frame
 * @param {string | null} frame.page  The title of the page shown in place of Home; it gets a back arrow.
 * @param {string | null} frame.repo
 * @param {string | null} frame.machine  Shown when the repo is not on this computer.
 * @param {string | null} frame.remark  A dim word after the machine, such as where pull requests are read.
 * @param {{ text: string, busy: boolean } | null} frame.freshness  How old the list is, or what is being read.
 * @param {import("gpui-kit").Element | null} frame.banner
 * @param {import("gpui-kit").Element} frame.body
 * @param {import("gpui-kit").Element} frame.hint
 * @param {import("gpui-kit").Element[]} frame.actions
 * @param {import("gpui-kit").Element | null} frame.sheet
 * @param {import("./palette.js").Palette} frame.palette
 * @param {(event: import("gpui-kit").KeyEvent, cx: import("gpui-kit").Context) => void} frame.onKey
 * @param {(command: import("../core/keys.js").Command, cx: import("gpui-kit").Context) => void} frame.onCommand
 * @param {(width: number, cx: import("gpui-kit").Context) => void} frame.onResize
 */
export function dialogFrame({
  page,
  repo,
  machine,
  remark,
  freshness,
  banner,
  body,
  hint,
  actions,
  sheet,
  palette,
  onKey,
  onCommand,
  onResize,
}) {
  /** @param {import("gpui-kit").Context} cx */
  const onBack = (cx) => {
    onCommand("back", cx);
  };
  const header =
    page === null
      ? [div().flex_none().text_size(15).font_semibold().child("Spacr")]
      : [chip("spacr-back", "‹", palette, onBack), div().truncate().text_size(15).font_semibold().child(page)];
  /** @param {import("gpui-kit").Context} cx */
  const onRepos = (cx) => {
    onCommand("repos", cx);
  };
  if (page === null && repo !== null) {
    header.push(
      div()
        .id("spacr-repo")
        .truncate()
        .px(4)
        .rounded(5)
        .text_color(palette.muted)
        .cursor_pointer()
        .hover((style) => style.bg(palette.hover).text_color(palette.foreground))
        .on_click((_event, cx) => {
          onRepos(cx);
        })
        .child(`${repo} ▾`),
    );
  }
  if (page === null && machine !== null) {
    header.push(
      div()
        .id("spacr-machine")
        .flex_none()
        .px(6)
        .py(1)
        .rounded(5)
        .border(1)
        .border_color(palette.border)
        .text_size(11)
        .text_color(palette.dim)
        .cursor_pointer()
        .hover((style) => style.bg(palette.hover))
        .on_click((_event, cx) => {
          onRepos(cx);
        })
        .child(machine),
    );
  }
  if (page === null && remark !== null) {
    header.push(div().truncate().text_size(11).text_color(palette.dim).child(remark));
  }
  header.push(div().flex_1());
  if (freshness !== null) {
    header.push(
      h_flex()
        .flex_none()
        .gap(6)
        .text_size(11)
        .text_color(palette.dim)
        .children(freshness.busy ? [spinner(), freshness.text] : [freshness.text]),
      chip("spacr-refresh", "↻", palette, (cx) => {
        onCommand("refresh", cx);
      }),
    );
  }
  header.push(chip("spacr-esc", "Esc", palette, onBack));
  return v_flex()
    .id("spacr")
    .relative()
    .size_full()
    .p(FRAME_PADDING)
    .gap(10)
    .bg(palette.popover)
    .text_size(13)
    .text_color(palette.foreground)
    .on_key_down(onKey)
    .on_size_change((size, cx) => {
      onResize(size.width, cx);
    })
    .children([
      h_flex().flex_none().gap(10).items_center().children(header),
      ...(banner === null ? [] : [banner]),
      body,
      h_flex()
        .flex_none()
        .h(32)
        .gap(10)
        .items_center()
        .children([hint, ...actions]),
      ...(sheet === null ? [] : [sheet]),
    ]);
}
