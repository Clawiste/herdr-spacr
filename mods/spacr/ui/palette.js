/** @typedef {import("gpui-kit").Color} Color */

/**
 * The theme colours spacr draws with, by the app's own names.
 *
 * @typedef {object} Palette
 * @property {Color} popover
 * @property {Color} background
 * @property {Color} canvas
 * @property {Color} foreground
 * @property {Color} muted
 * @property {Color} dim
 * @property {Color} accent
 * @property {Color} border
 * @property {Color} input
 * @property {Color} selected
 * @property {Color} hover
 * @property {Color} solid
 * @property {Color} solid_foreground
 * @property {Color} raised
 * @property {Color} working
 * @property {Color} blocked
 * @property {Color} done
 * @property {Color} idle
 * @property {Color} ansi1
 * @property {Color} ansi2
 * @property {Color} ansi3
 * @property {Color} ansi4
 */

/**
 * @param {string | undefined} value
 * @returns {value is Color}
 */
function isColor(value) {
  return value?.startsWith("#") === true;
}

/**
 * @param {Record<string, string>} theme  The app's `theme()`.
 * @returns {Palette}
 */
export function paletteOf(theme) {
  /** @param {string} name */
  const color = (name) => {
    const value = theme[name];
    if (!isColor(value)) {
      throw new TypeError(`The app's theme has no colour named ${name}.`);
    }
    return value;
  };
  return {
    popover: color("popover"),
    background: color("background"),
    canvas: color("canvas"),
    foreground: color("foreground"),
    muted: color("muted"),
    dim: color("dim"),
    accent: color("accent"),
    border: color("border"),
    input: color("input"),
    selected: color("selected"),
    hover: color("hover"),
    solid: color("solid"),
    solid_foreground: color("solid_foreground"),
    raised: color("raised"),
    working: color("working"),
    blocked: color("blocked"),
    done: color("done"),
    idle: color("idle"),
    ansi1: color("ansi1"),
    ansi2: color("ansi2"),
    ansi3: color("ansi3"),
    ansi4: color("ansi4"),
  };
}
