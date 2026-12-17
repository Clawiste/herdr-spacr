import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { chip } from "./buttons.js";

/**
 * A card over the dimmed dialog, for a question or a message that keeps the
 * list in view behind it.
 *
 * @param {object} sheet
 * @param {string} sheet.title
 * @param {import("gpui-kit").Element[]} sheet.content
 * @param {string | null} sheet.note  A dim line left of the buttons, such as what Enter does not do here.
 * @param {import("gpui-kit").Element[]} sheet.buttons
 * @param {480 | 640} sheet.width
 * @param {import("./palette.js").Palette} sheet.palette
 * @param {((cx: import("gpui-kit").Context) => void) | null} sheet.onClose  null for a card Esc does not close.
 */
export function sheet({ title, content, note, buttons, width, palette, onClose }) {
  return div()
    .absolute()
    .inset_0()
    .child(div().absolute().inset_0().bg(palette.canvas).opacity(0.6))
    .child(
      h_flex()
        .absolute()
        .inset_0()
        .p(24)
        .items_center()
        .justify_center()
        .child(
          v_flex()
            .id("spacr-sheet")
            .w(width)
            .max_w("100%")
            .max_h("100%")
            .p(16)
            .gap(10)
            .rounded(10)
            .border(1)
            .border_color(palette.border)
            .bg(palette.popover)
            .shadow_lg()
            .child(
              h_flex()
                .flex_none()
                .gap(10)
                .items_center()
                .children([
                  div().flex_1().min_w(0).text_size(15).font_semibold().text_color(palette.foreground).child(title),
                  ...(onClose === null ? [] : [chip("spacr-sheet-esc", "Esc", palette, onClose)]),
                ]),
            )
            .child(v_flex().id("spacr-sheet-content").flex_1().min_h(0).gap(8).overflow_y_scroll().children(content))
            .child(
              h_flex()
                .flex_none()
                .gap(8)
                .items_center()
                .justify_end()
                .children([
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_size(11)
                    .text_color(palette.dim)
                    .child(note ?? ""),
                  ...buttons,
                ]),
            ),
        ),
    );
}
