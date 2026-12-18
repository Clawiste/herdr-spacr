import { expect, mock, test } from "bun:test";
import { LIVE } from "../support/samples.js";

/** @type {import("../../mods/spacr/core/live.js").LiveSpace[]}  What the app's live data says now. */
let shown = LIVE.spaces;
/** @type {string[]} */
const commands = [];

// The suite shares one module registry, so this stands in for every name the mod imports, as first-frame.test.js does.
await mock.module("herdr", () => ({
  agents: () => [],
  appHome: () => "/home/app",
  checking: () => false,
  closeOverlay: () => undefined,
  commands: () => [],
  exec: () => Promise.resolve({ code: 0, stdout: "", stderr: "" }),
  focused: () => LIVE.focused,
  hc: () => Promise.resolve({ code: 0, stdout: "", stderr: "" }),
  home: () => "/home/me",
  keys: () => [],
  knownAgents: () => Promise.resolve([]),
  machines: () => [{ name: null, layout: "ready" }],
  nextCommand: () => new Promise(() => undefined),
  panes: () => LIVE.panes,
  props: () => ({}),
  readTextFile: () => Promise.resolve(null),
  /** @param {string} name */
  run: (name) => {
    commands.push(name);
  },
  settings: () => ({}),
  spaces: () => shown,
  terminals: () => [],
  theme: () => new Proxy({}, { get: (_target, name) => `#${String(name)}` }),
  window: () => ({ visible: false }),
  writeTextFile: () => Promise.resolve(null),
}));

const { Host } = await import("../../mods/spacr/host.js");

/** The timers a task's context started, so a test can fire them itself. */
function timers() {
  /** @type {{ ms: number, handler: () => void, cancelled: boolean }[]} */
  const every = [];
  /** @type {{ ms: number, handler: () => void, cancelled: boolean }[]} */
  const after = [];
  /**
   * @param {typeof every} list
   * @returns {(ms: number, handler: () => void) => { cancel: () => void, is_done: () => boolean }}
   */
  const start = (list) => (ms, handler) => {
    const timer = { ms, handler, cancelled: false };
    list.push(timer);
    return {
      cancel: () => {
        timer.cancelled = true;
      },
      is_done: () => timer.cancelled,
    };
  };
  const cx = /** @type {import("gpui-kit").AsyncContext} */ (
    /** @type {unknown} */ ({ timer: { every: start(every), after: start(after) } })
  );
  return { cx, every, after };
}

test("a command's effect is seen on the timer while the window draws nothing, before the deadline", async () => {
  shown = LIVE.spaces;
  const { cx, every, after } = timers();
  const closed = new Host()
    .task(cx)
    .command("space.close", { id: "s-export", confirmed: true }, (now) =>
      now.spaces.some((space) => space.id === "s-export") ? undefined : true,
    );
  expect(commands).toEqual(["space.close"]);
  shown = LIVE.spaces.filter((space) => space.id !== "s-export");
  expect(every).toHaveLength(1);
  every[0]?.handler();
  expect(await closed).toEqual({ ok: true, value: true });
  expect([...every, ...after].map((timer) => timer.cancelled)).toEqual([true, true]);
});

test("a command whose effect never appears fails at the deadline and stops looking", async () => {
  shown = LIVE.spaces;
  const { cx, every, after } = timers();
  const closed = new Host().task(cx).command("space.close", { id: "s-export", confirmed: true }, () => undefined);
  every[0]?.handler();
  after[0]?.handler();
  expect(await closed).toEqual({
    ok: false,
    error: { kind: "command-unseen", name: "space.close", args: { id: "s-export", confirmed: true }, seconds: 10 },
  });
  expect(every[0]?.cancelled).toBe(true);
});
