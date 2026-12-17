import { div } from "gpui-kit";
import { h_flex } from "gpui-base";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPINNER_FRAME_MS = 90;

/** The app's braille spinner, for work under way. */
export function spinner() {
  return div().flex_none().frames(SPINNER, SPINNER_FRAME_MS);
}

/**
 * @param {string} id
 * @param {string} label
 * @param {(cx: import("gpui-kit").Context) => void} onPress
 */
function button(id, label, onPress) {
  return h_flex()
    .id(id)
    .flex_none()
    .h(32)
    .px(12)
    .items_center()
    .rounded(6)
    .cursor_pointer()
    .on_click((_event, cx) => {
      onPress(cx);
    })
    .child(label);
}

/**
 * @param {string} id
 * @param {string} label
 * @param {import("./palette.js").Palette} palette
 * @param {(cx: import("gpui-kit").Context) => void} onPress
 */
export function primaryButton(id, label, palette, onPress) {
  return button(id, label, onPress).bg(palette.solid).text_color(palette.solid_foreground).font_semibold();
}

/**
 * @param {string} id
 * @param {string} label
 * @param {import("./palette.js").Palette} palette
 * @param {(cx: import("gpui-kit").Context) => void} onPress
 */
export function secondaryButton(id, label, palette, onPress) {
  return button(id, label, onPress).bg(palette.raised).border(1).border_color(palette.input).text_color(palette.foreground);
}

/**
 * For an action that loses work. Never the Enter default.
 *
 * @param {string} id
 * @param {string} label
 * @param {import("./palette.js").Palette} palette
 * @param {(cx: import("gpui-kit").Context) => void} onPress
 */
export function destructiveButton(id, label, palette, onPress) {
  return button(id, label, onPress).bg(palette.raised).border(1).border_color(palette.blocked).text_color(palette.blocked).font_semibold();
}

/**
 * A primary button that is waiting for something and does nothing when pressed.
 *
 * @param {string} id
 * @param {string} label
 * @param {import("./palette.js").Palette} palette
 */
export function waitingButton(id, label, palette) {
  return h_flex()
    .id(id)
    .flex_none()
    .h(32)
    .px(12)
    .gap(6)
    .items_center()
    .rounded(6)
    .border(1)
    .border_color(palette.input)
    .text_color(palette.dim)
    .child(spinner())
    .child(label);
}

/**
 * A small clickable word or glyph in a header or a banner.
 *
 * @param {string} id
 * @param {string} label
 * @param {import("./palette.js").Palette} palette
 * @param {(cx: import("gpui-kit").Context) => void} onPress
 */
export function chip(id, label, palette, onPress) {
  return div()
    .id(id)
    .flex_none()
    .px(6)
    .py(2)
    .rounded(5)
    .text_size(11)
    .text_color(palette.dim)
    .cursor_pointer()
    .hover((style) => style.bg(palette.hover).text_color(palette.foreground))
    .on_click((_event, cx) => {
      onPress(cx);
    })
    .child(label);
}
