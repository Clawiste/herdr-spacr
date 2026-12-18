import {
  agents,
  appHome,
  closeOverlay,
  commands,
  exec,
  focused,
  hc,
  keys,
  knownAgents,
  machines,
  panes,
  props,
  readTextFile,
  run,
  spaces,
  terminals,
  window,
  writeTextFile,
} from "herdr";
import { fail, ok } from "./core/result.js";
import {
  INDEX_KEY,
  PROJECTS_KEY,
  parseProjects,
  parseSnapshot,
  savedKey,
  savedRepos,
  storedProjects,
  storedSnapshot,
} from "./core/snapshot.js";

const EXEC_TIMEOUT_MS = 30_000;
const COMMAND_DEADLINE_SECONDS = 10;
const COMMAND_POLL_MS = 1000;

/**
 * The one adapter over the app, so everything else can be tested without it.
 */
export class Host {
  /** @type {Set<() => void>} */
  #watchers = new Set();

  /** @type {unknown} */
  #given = props();

  /** @returns {import("./core/live.js").Live} */
  live() {
    return {
      spaces: spaces(),
      panes: panes(),
      agents: agents().map(({ space, program, status }) => ({ space, name: program.name, status })),
      running: terminals().flatMap((terminal) => {
        /** @type {unknown} */
        const address = terminal["address"];
        return typeof address === "string" && terminal["state"] === "live" ? [address] : [];
      }),
      focused: focused(),
      machines: machines().map(({ name, layout }) => ({ name, away: layout === "unavailable" })),
    };
  }

  /**
   * Called from `render`, which the app runs whenever its live data changes:
   * that is one of the two things that wake the commands waiting to see their
   * effect; the other is a timer.
   */
  liveChanged() {
    for (const look of [...this.#watchers]) {
      look();
    }
  }

  /** @returns {boolean}  Whether the app's window is on screen; false while the app only checks the mod. */
  visible() {
    return window()?.visible ?? false;
  }

  /**
   * @param {string} name  A file in the app's home folder.
   */
  appPath(name) {
    return `${appHome()}/${name}`;
  }

  /**
   * @param {string | null} machine
   * @param {string} folder
   * @returns {import("./core/snapshot.js").Snapshot | null}  What was saved for the repo the folder is in. Reads memory only, so it is there for the first frame.
   */
  saved(machine, folder) {
    try {
      const key = savedKey(localStorage.getItem(INDEX_KEY), machine, folder);
      return key === null ? null : parseSnapshot(localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  /** @returns {import("./core/repos.js").KnownRepo[]}  The repos with a saved list, the one saved last first. Reads memory only. */
  savedRepos() {
    try {
      return savedRepos(localStorage.getItem(INDEX_KEY));
    } catch {
      return [];
    }
  }

  /** @returns {import("./core/snapshot.js").SavedProject[]}  The projects as the config listed them when it was last read. Reads memory only. */
  savedProjects() {
    try {
      return parseProjects(localStorage.getItem(PROJECTS_KEY));
    } catch {
      return [];
    }
  }

  /** @param {import("./core/snapshot.js").SavedProject[]} projects */
  saveProjects(projects) {
    try {
      const text = storedProjects(projects);
      if (text === null) {
        localStorage.removeItem(PROJECTS_KEY);
      } else {
        localStorage.setItem(PROJECTS_KEY, text);
      }
    } catch {
      // Like the snapshot, a cache: without it the repo page lists the projects once the config is read.
    }
  }

  /** @returns {import("./core/keys.js").Binding[]}  Every key binding the app has, the person's own included. */
  bindings() {
    return keys();
  }

  /** @param {import("./core/snapshot.js").Snapshot} snapshot */
  save(snapshot) {
    try {
      const { key, text, indexText, dropped } = storedSnapshot(snapshot, localStorage.getItem(INDEX_KEY));
      localStorage.setItem(key, text);
      localStorage.setItem(INDEX_KEY, indexText);
      for (const old of dropped) {
        localStorage.removeItem(old);
      }
    } catch {
      // The snapshot is a cache: when it cannot be stored, the next open reads the repo first, as a first open does.
    }
  }

  /** @param {string} space */
  goTo(space) {
    return start("space.select", { id: space });
  }

  close() {
    const given = this.#given;
    if (typeof given === "object" && given !== null && "overlay" in given && typeof given.overlay === "string") {
      closeOverlay(given.overlay);
    }
  }

  /**
   * @param {import("gpui-kit").AsyncContext} cx  The task's own context: the deadline timer belongs to it.
   * @returns {import("./flows/host.js").FlowHost}
   */
  task(cx) {
    return {
      exec: async (program, args, { cwd, machine, timeout = EXEC_TIMEOUT_MS }) => {
        const started = Date.now();
        try {
          const { code, stdout, stderr } = await exec(program, args, { on: machine, timeout, ...(cwd === null ? {} : { cwd }) });
          return { kind: "exited", code, stdout, stderr };
        } catch {
          // The app rejects with text only, and a missing program and a missing
          // folder read the same, so the reason comes from facts instead.
          if (Date.now() - started >= timeout) {
            return { kind: "not-run", reason: "timeout" };
          }
          if (machine === null) {
            return { kind: "not-run", reason: "not-started" };
          }
          const listed = await runHc(["machine", "ls", "--json"]);
          /** @type {unknown} */
          let answer = null;
          if (listed.kind === "exited" && listed.code === 0) {
            try {
              answer = JSON.parse(listed.stdout);
            } catch {
              answer = null;
            }
          }
          /** @type {unknown[]} */
          const machines =
            typeof answer === "object" && answer !== null && "machines" in answer && Array.isArray(answer.machines) ? answer.machines : [];
          const entry = machines.find(
            (candidate) => typeof candidate === "object" && candidate !== null && "name" in candidate && candidate.name === machine,
          );
          const state = typeof entry === "object" && entry !== null && "state" in entry ? entry.state : null;
          if (state === "connected") {
            return { kind: "not-run", reason: "not-started" };
          }
          if (state === "needs_login") {
            return { kind: "not-run", reason: "machine-needs-login" };
          }
          const why = typeof entry === "object" && entry !== null && "why" in entry && typeof entry.why === "string" ? entry.why : null;
          return { kind: "not-run", reason: "machine-unreachable", why };
        }
      },
      hc: runHc,
      readAppFile: async (name) => {
        const path = this.appPath(name);
        try {
          return ok(await readTextFile(path));
        } catch {
          return fail({ kind: "unreadable-file", path });
        }
      },
      writeAppFile: async (name, text, expected) => {
        const path = this.appPath(name);
        try {
          await writeTextFile(path, text, expected);
          return ok(null);
        } catch {
          return fail({ kind: "unwritable-file", path });
        }
      },
      readFile: async (path, machine) => {
        try {
          return ok(await readTextFile(path, { on: machine }));
        } catch {
          return fail({ kind: "unreadable-file", path });
        }
      },
      agents: async (machine) => {
        try {
          const known = await knownAgents({ on: machine });
          return ok(new Map(known.map(({ key, run: argv, installed }) => [key, { run: argv, installed }])));
        } catch {
          return fail({ kind: "agents-unread", machine });
        }
      },
      commands: () => commands(),
      command: (name, args, appeared) => {
        const before = this.live();
        const started = start(name, args);
        if (!started.ok) {
          return Promise.resolve(started);
        }
        return new Promise((resolve) => {
          const look = () => {
            const found = appeared(this.live(), before);
            if (found !== undefined) {
              this.#watchers.delete(look);
              deadline.cancel();
              polling.cancel();
              resolve(ok(found));
            }
          };
          const deadline = cx.timer.after(COMMAND_DEADLINE_SECONDS * 1000, () => {
            this.#watchers.delete(look);
            polling.cancel();
            resolve(fail({ kind: "command-unseen", name, args, seconds: COMMAND_DEADLINE_SECONDS }));
          });
          // The app does not render a window that is not drawn (another app full screen), but its timers still run.
          const polling = cx.timer.every(COMMAND_POLL_MS, look);
          this.#watchers.add(look);
          look();
        });
      },
      live: () => this.live(),
    };
  }
}

/**
 * @param {string} name
 * @param {Record<string, unknown>} args
 * @returns {import("./core/result.js").Result<null, import("./flows/host.js").Failure>}  A failure when the app refuses the command outright.
 */
function start(name, args) {
  try {
    run(name, args);
    return ok(null);
  } catch (error) {
    return fail({ kind: "command-refused", name, args, detail: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * @param {string[]} args
 * @returns {Promise<import("./flows/host.js").ExecOutcome>}
 */
async function runHc(args) {
  try {
    const { code, stdout, stderr } = await hc(args);
    return { kind: "exited", code, stdout, stderr };
  } catch {
    return { kind: "not-run", reason: "not-started" };
  }
}
