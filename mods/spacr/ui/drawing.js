import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { visible } from "../core/template.js";

/**
 * @param {import("../core/layout-plan.js").PanePlan} pane
 * @returns {string | null}  What starts in the pane, exactly as it is typed or started, with each character that is not drawn shown as its code; null for a shell alone.
 */
export function whatRuns({ start }) {
  switch (start.kind) {
    case "shell":
      return null;
    case "typed":
      return visible(start.line);
    case "agent": {
      const words = start.argv.map((word) => (/^[\w./:=@%+,-]+$/.test(word) ? word : JSON.stringify(word))).join(" ");
      return visible(start.task === null ? words : `${words} ${JSON.stringify(start.task)}`);
    }
  }
}

/**
 * @param {import("../core/layout-plan.js").PanePlan} pane
 * @returns {string | null}  Where the pane starts, as `in web`; null for the checkout itself.
 */
export function folderLabel({ cwd }) {
  return cwd === null ? null : `in ${visible(cwd)}`;
}

/**
 * @param {import("../core/layout-plan.js").PanePlan} pane
 * @returns {string}  The pane's name, or else what it is: the agent's command, or `shell`.
 */
export function paneLabel({ name, start }) {
  return visible(name ?? (start.kind === "agent" ? (start.argv[0] ?? "agent") : "shell"));
}

/**
 * @param {import("../core/layout-plan.js").TabPlan} tab
 * @param {number} index
 * @returns {string}  `Tab 2`, and the tab's name when it has one.
 */
export function tabLabel({ name }, index) {
  return `Tab ${String(index + 1)}${name === null ? "" : `  ${visible(name)}`}`;
}

/**
 * @param {import("../core/layout-plan.js").PanePlan} pane
 * @param {import("./palette.js").Palette} palette
 */
function paneBox(pane, palette) {
  const runs = whatRuns(pane);
  const folder = folderLabel(pane);
  return v_flex()
    .flex_1()
    .min_w(0)
    .min_h(36)
    .p(6)
    .gap(2)
    .rounded(4)
    .border(1)
    .border_color(palette.border)
    .text_size(11)
    .child(div().truncate().font_semibold().text_color(palette.foreground).child(paneLabel(pane)))
    .children(folder === null ? [] : [div().text_color(palette.dim).child(folder)])
    .children(runs === null ? [] : [div().text_color(palette.muted).child(runs)]);
}

/**
 * A pane with its splits from the `from`th on: the first split is the
 * outermost, since every later split of the pane divides what is left of it.
 *
 * @param {import("../core/layout-plan.js").PanePlan} pane
 * @param {number} from
 * @param {import("./palette.js").Palette} palette
 * @returns {import("gpui-kit").Element}
 */
function paneTree(pane, from, palette) {
  const split = pane.splits[from];
  if (split === undefined) {
    return paneBox(pane, palette);
  }
  return (split.direction === "right" ? h_flex() : v_flex())
    .flex_1()
    .min_w(0)
    .gap(4)
    .child(paneTree(pane, from + 1, palette))
    .child(paneTree(split.pane, 0, palette));
}

/**
 * Each tab of a layout as boxes split the way the app splits them, evenly,
 * with each pane's name, its folder when it is not the checkout, and what
 * starts in it.
 *
 * @param {import("../core/layout-plan.js").LayoutPlan} layout
 * @param {import("./palette.js").Palette} palette
 * @returns {import("gpui-kit").Element[]}
 */
export function layoutDrawing(layout, palette) {
  return layout.tabs.flatMap((tab, index) => [
    div().flex_none().pt(4).text_size(11).text_color(palette.dim).child(tabLabel(tab, index)),
    h_flex()
      .flex_none()
      .items_stretch()
      .child(paneTree(tab.pane, 0, palette)),
  ]);
}
