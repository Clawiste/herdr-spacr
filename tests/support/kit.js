import { mock } from "bun:test";

/**
 * Stand-ins for the app's `gpui-kit` and `gpui-base`, which exist only inside
 * the app. They record what a screen builds, so a test can read the tree as
 * text: what is on screen, not pixels.
 *
 * @typedef {object} Recorded
 * @property {string} kind
 * @property {string[]} calls
 * @property {unknown[]} children
 */

/** @type {WeakMap<object, Recorded>} */
const recorded = new WeakMap();

/** @param {unknown} value */
function show(value) {
  return typeof value === "function" ? "fn" : value === undefined ? "undefined" : JSON.stringify(value);
}

/**
 * @param {unknown} value
 * @returns {value is (element: object) => void}
 */
function isBuilder(value) {
  return typeof value === "function";
}

/** @param {string} kind */
function element(kind) {
  /** @type {Recorded} */
  const record = { kind, calls: [], children: [] };
  /** @type {object} */
  const proxy = new Proxy(
    {},
    {
      get:
        (_target, name) =>
        /** @param {unknown[]} args */
        (...args) => {
          const [first, second] = args;
          if (name === "child") {
            record.children.push(first);
          } else if (name === "children" && Array.isArray(first)) {
            /** @type {unknown[]} */
            const children = first;
            record.children.push(...children);
          } else if (name === "when" && isBuilder(second)) {
            if (first === true) {
              second(proxy);
            }
          } else if (name === "hover" && isBuilder(first)) {
            const style = element("style");
            first(style);
            record.calls.push(`hover(${recorded.get(style)?.calls.join(" ") ?? ""})`);
          } else {
            record.calls.push(args.length === 0 ? String(name) : `${String(name)}(${args.map(show).join(", ")})`);
          }
          return proxy;
        },
    },
  );
  recorded.set(proxy, record);
  return proxy;
}

/**
 * @param {unknown} tree  What a `ui/` function returned.
 * @param {string} indent
 * @returns {string}  One line per element, its children indented under it.
 */
export function drawn(tree, indent = "") {
  const record = typeof tree === "object" && tree !== null ? recorded.get(tree) : undefined;
  if (record === undefined) {
    return `${indent}${show(tree)}`;
  }
  return [`${indent}${[record.kind, ...record.calls].join(" ")}`, ...record.children.map((child) => drawn(child, `${indent}  `))].join(
    "\n",
  );
}

await mock.module("gpui-kit", () => ({
  View: Object,
  div: () => element("div"),
  /** @param {string} path */
  svg: (path) => element(`svg(${path})`),
}));

await mock.module("gpui-base", () => ({
  h_flex: () => element("h_flex"),
  v_flex: () => element("v_flex"),
  /** @type {{ new: (state: unknown) => object }} */
  Input: { new: (state) => element(`Input(${show(state)})`) },
  /** @type {{ new: (id: string) => object }} */
  Checkbox: { new: (id) => element(`Checkbox(${id})`) },
  /** @type {{ new: (options: object) => object }} */
  InputState: {
    new: (options) => ({ ...options, on: () => undefined, focus: () => undefined, value: () => "", set_value: () => undefined }),
  },
  ScrollHandle: { new: () => ({ scroll_to_item: () => undefined }) },
  /** @type {{ vertical: (id: string) => object }} */
  Scrollbar: { vertical: (id) => element(`Scrollbar(${id})`) },
  /** @type {{ markdown: (id: string, markdown: string) => object }} */
  TextView: { markdown: (id, markdown) => element(`TextView.markdown(${id}, ${show(markdown)})`) },
}));
