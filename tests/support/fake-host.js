import { fail, ok } from "../../mods/spacr/core/result.js";
import { STAND_IN_GH } from "./gh.js";

/**
 * A stand-in for the app. Programs really run; app commands change an
 * in-memory model of spaces, tabs and panes a tick later, as the app does,
 * and a command can be told to be refused or to have no effect.
 */
export class FakeHost {
  /**
   * The app's live data, and the tab names, which the app keeps but does not show to mods.
   *
   * @type {Omit<import("../../mods/spacr/core/live.js").Live, "spaces"> & { spaces: (Omit<import("../../mods/spacr/core/live.js").LiveSpace, "tabs"> & { tabs: { id: string, name: string | null }[] })[] }}
   */
  live = { spaces: [], panes: [], agents: [], running: [], focused: null, machines: [] };
  /** @type {Map<string, string>} */
  appFiles = new Map();
  /**
   * What every program run comes to while the machine is away; null lets programs really run.
   *
   * @type {import("../../mods/spacr/flows/host.js").ExecOutcome | null}
   */
  outage = null;
  /**
   * What the programs run on a machine see on top of this process's
   * environment. Every machine's PATH starts with the stand-in gh, so no test
   * reaches GitHub.
   *
   * @type {Map<string | null, Record<string, string>>}
   */
  machines = new Map();
  /** @type {string[][]} */
  programs = [];
  /** @type {Set<string>} */
  refused = new Set();
  /** @type {Set<string>} */
  withoutEffect = new Set();
  /** @type {string[][]} */
  hcCalls = [];
  /**
   * A folder a space made in it gives as none, as Herdr's types allow for the home folder; null gives every folder as it is.
   *
   * @type {string | null}
   */
  unnamedFolder = null;
  /**
   * The app's commands and the arguments each takes, as Herdr 0.1.21 lists them.
   *
   * @type {{ name: string, args: { name: string }[] }[]}
   */
  appCommands = Object.entries({
    "space.new": ["name", "folder", "tab", "argv", "task", "machine", "focus"],
    "space.close": ["id", "confirmed"],
    "space.select": ["index", "id"],
    "tab.new": ["name", "space", "folder", "argv", "task", "mod", "props", "focus"],
    "pane.split": ["direction", "pane", "argv", "mod", "props"],
    "pane.rename": ["pane", "name"],
    "pane.focus": ["pane", "terminal"],
  }).map(([name, args]) => ({ name, args: args.map((arg) => ({ name: arg })) }));
  /**
   * The agents the app knows, by key; null when it can't tell.
   *
   * @type {Map<string, import("../../mods/spacr/core/layout-plan.js").Agent> | null}
   */
  agents = new Map([
    ["claude", { run: ["claude"], installed: true }],
    ["codex", { run: ["codex"], installed: false }],
  ]);
  /** @type {{ name: string, args: Record<string, unknown> }[]} */
  commands = [];
  /**
   * Terminals whose program goes on running after their space is closed, until the test ends it.
   *
   * @type {Set<string>}
   */
  lingering = new Set();
  /** @type {() => void} */
  #park = () => undefined;
  /** Settles once a command has had its effect and still waits for what it looks for. */
  parked = new Promise((/** @type {(value: undefined) => void} */ resolve) => {
    this.#park = () => {
      resolve(undefined);
    };
  });
  /** @type {Set<() => void>} */
  #watchers = new Set();
  #made = 0;

  /**
   * A terminal's program ends by itself; the commands still waiting look again, as they do in the app.
   *
   * @param {string} terminal
   */
  end(terminal) {
    this.live.running = this.live.running.filter((running) => running !== terminal);
    for (const look of [...this.#watchers]) {
      look();
    }
  }

  /** @param {string} prefix */
  #id(prefix) {
    this.#made += 1;
    return `${prefix}${String(this.#made)}`;
  }

  /**
   * @param {string} tab
   * @param {string | null} cwd
   */
  #addPane(tab, cwd) {
    const terminal = this.#id("t");
    this.live.panes.push({ pane: this.#id("p"), tab, terminal, cwd, name: null, focused: false });
    this.live.running.push(terminal);
  }

  /**
   * @param {string} name
   * @param {Record<string, unknown>} args
   */
  #apply(name, args) {
    const text = /** @param {string} key */ (key) => (typeof args[key] === "string" ? args[key] : null);
    switch (name) {
      case "space.new": {
        const tab = { id: this.#id("tb"), name: text("tab") };
        const folder = text("folder") ?? "";
        this.live.spaces.push({
          id: this.#id("sp"),
          name: text("name") ?? folder,
          machine: text("machine") === "" ? null : text("machine"),
          folder: folder === this.unnamedFolder ? "" : folder,
          branch: null,
          active: false,
          status: null,
          tabs: [tab],
        });
        this.#addPane(tab.id, folder);
        break;
      }
      case "tab.new": {
        const tab = { id: this.#id("tb"), name: text("name") };
        this.live.spaces.find((space) => space.id === args["space"])?.tabs.push(tab);
        this.#addPane(tab.id, text("folder"));
        break;
      }
      case "pane.split": {
        const source = this.live.panes.find((pane) => pane.pane === args["pane"]);
        if (source !== undefined) {
          this.#addPane(source.tab, source.cwd);
        }
        break;
      }
      case "pane.rename":
        for (const pane of this.live.panes) {
          pane.name = pane.pane === args["pane"] ? text("name") : pane.name;
        }
        break;
      case "space.select":
        for (const space of this.live.spaces) {
          space.active = space.id === args["id"];
        }
        break;
      case "space.close": {
        const tabs = this.live.spaces.find((space) => space.id === args["id"])?.tabs ?? [];
        const closed = this.live.panes.filter((pane) => tabs.some((tab) => tab.id === pane.tab));
        this.live.spaces = this.live.spaces.filter((space) => space.id !== args["id"]);
        this.live.panes = this.live.panes.filter((pane) => !closed.includes(pane));
        this.live.running = this.live.running.filter(
          (terminal) => this.lingering.has(terminal) || !closed.some((pane) => pane.terminal === terminal),
        );
        break;
      }
      case "pane.focus":
        for (const pane of this.live.panes) {
          pane.focused = pane.pane === args["pane"];
        }
        break;
      default:
        throw new RangeError(`The fake app has no command ${name}.`);
    }
  }

  /** @returns {import("../../mods/spacr/flows/host.js").FlowHost} */
  flowHost() {
    return {
      exec: async (program, args, { cwd, machine }) => {
        this.programs.push([program, ...args]);
        if (this.outage !== null) {
          return this.outage;
        }
        try {
          const child = Bun.spawn([program, ...args], {
            ...(cwd === null ? {} : { cwd }),
            env: { ...Bun.env, PATH: `${STAND_IN_GH}:${Bun.env["PATH"] ?? ""}`, LC_ALL: "C", ...this.machines.get(machine) },
            stdout: "pipe",
            stderr: "pipe",
          });
          const [stdout, stderr, code] = await Promise.all([
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
            child.exited,
          ]);
          return { kind: "exited", code, stdout, stderr };
        } catch {
          return { kind: "not-run", reason: "not-started" };
        }
      },
      hc: (args) => {
        this.hcCalls.push(args);
        return Promise.resolve({ kind: "exited", code: 0, stdout: "", stderr: "" });
      },
      readAppFile: (name) => Promise.resolve(ok(this.appFiles.get(name) ?? null)),
      writeAppFile: (name, text, expected) => {
        if ((this.appFiles.get(name) ?? null) !== expected) {
          return Promise.resolve(fail({ kind: "unwritable-file", path: name }));
        }
        this.appFiles.set(name, text);
        return Promise.resolve(ok(null));
      },
      readFile: async (path) => {
        const file = Bun.file(path);
        // As the app's readTextFile does, bytes that are not UTF-8 become U+FFFD.
        return ok((await file.exists()) ? new TextDecoder().decode(await file.arrayBuffer()) : null);
      },
      agents: (machine) => Promise.resolve(this.agents === null ? fail({ kind: "agents-unread", machine }) : ok(this.agents)),
      commands: () => this.appCommands,
      live: () => this.live,
      command: async (name, args, appeared) => {
        this.commands.push({ name, args });
        if (this.refused.has(name)) {
          return fail({ kind: "command-refused", name, args, detail: `${name}: refused by the fake app` });
        }
        const before = structuredClone(this.live);
        await Promise.resolve();
        if (!this.withoutEffect.has(name)) {
          this.#apply(name, args);
        }
        const found = appeared(this.live, before);
        if (found !== undefined) {
          return ok(found);
        }
        if (!this.live.running.some((terminal) => this.lingering.has(terminal))) {
          return fail({ kind: "command-unseen", name, args, seconds: 0 });
        }
        return new Promise((resolve) => {
          const look = () => {
            const later = appeared(this.live, before);
            if (later !== undefined) {
              this.#watchers.delete(look);
              resolve(ok(later));
            }
          };
          this.#watchers.add(look);
          this.#park();
        });
      },
    };
  }
}
