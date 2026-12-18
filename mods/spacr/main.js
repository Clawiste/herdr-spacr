import { View } from "gpui-kit";
import { InputState, ScrollHandle } from "gpui-base";
import { checking, home, nextCommand, settings, theme } from "herdr";
import { SECTION, commandForKey, commandNamed } from "./core/keys.js";
import { spaceFolder } from "./core/live.js";
import { CONFIG_FILE, approved, readConfig } from "./flows/config.js";
import { createSpace, makeApproved, openProject } from "./flows/create.js";
import { gitEngine } from "./flows/git-engine.js";
import { homeFolder } from "./flows/host.js";
import { fetchRemotes, loadRepo, readChanges, readDetails } from "./flows/load.js";
import { loadPulls } from "./flows/pulls.js";
import { readRemoveChecks, removeSpace } from "./flows/remove.js";
import { findRepos, repoOfFolder } from "./flows/repos.js";
import { worktrunkEngine } from "./flows/worktrunk-engine.js";
import { Host } from "./host.js";
import { INITIAL_STATE, dialogWidth, fieldOf, reduce, viewOf } from "./state/reducer.js";
import { paletteOf } from "./ui/palette.js";
import { screen } from "./ui/screen.js";

const TICK_MS = 1000;
/** @type {Record<import("./state/reducer.js").EngineName, import("./flows/git-engine.js").Engine>} */
const ENGINES = { git: gitEngine, worktrunk: worktrunkEngine };

export default class Spacr extends View {
  host = new Host();
  state = INITIAL_STATE;
  inputs = {
    filter: InputState.new({ placeholder: "Filter spaces, pull requests and branches, or type a new branch name" }),
    name: InputState.new({ placeholder: "Branch name" }),
    base: InputState.new({ placeholder: "Filter branches" }),
    layout: InputState.new({ placeholder: "Filter layouts" }),
    repos: InputState.new({ placeholder: "Filter repos" }),
    keys: InputState.new({ placeholder: "Filter keys" }),
  };
  scroll = ScrollHandle.new();
  /** The work under way; stopping it keeps its later steps from starting. */
  work = { stopped: false };
  /** The person's own keys for spacr, read once each time the dialog opens. */
  bindings = this.host.bindings().filter((binding) => binding.section === SECTION);
  /** @type {number | null}  The dialog's width as the window last measured it, in pixels; null before it has. */
  pixels = null;
  /** @type {() => void} */
  drawn = () => undefined;
  /** Settles once the first frame is built: no program runs before the person sees the dialog. */
  firstFrame = new Promise((/** @type {(value: undefined) => void} */ resolve) => {
    this.drawn = () => {
      resolve(undefined);
    };
  });

  /**
   * @override
   * @param {unknown} _props
   * @param {import("gpui-kit").AsyncContext} cx
   */
  init(_props, cx) {
    this.inputs.filter.on("change", (_event, eventCx) => {
      this.dispatch({ kind: "filter", text: this.inputs.filter.value() }, eventCx);
    });
    this.inputs.name.on("change", (_event, eventCx) => {
      this.dispatch({ kind: "name", text: this.inputs.name.value() }, eventCx);
    });
    this.inputs.base.on("change", (_event, eventCx) => {
      this.dispatch({ kind: "base-filter", text: this.inputs.base.value() }, eventCx);
    });
    this.inputs.layout.on("change", (_event, eventCx) => {
      this.dispatch({ kind: "layout-filter", text: this.inputs.layout.value() }, eventCx);
    });
    this.inputs.repos.on("change", (_event, eventCx) => {
      this.dispatch({ kind: "repos-filter", text: this.inputs.repos.value() }, eventCx);
    });
    this.inputs.keys.on("change", (_event, eventCx) => {
      this.dispatch({ kind: "keys-filter", text: this.inputs.keys.value() }, eventCx);
    });
    this.inputs.filter.focus();
    // `herdr-app check` runs init for real; it must not start programs.
    if (checking()) {
      return;
    }
    cx.spawn(async (taskCx) => {
      for (;;) {
        const command = commandNamed(await nextCommand());
        if (command !== null) {
          this.dispatch({ kind: "command", command }, taskCx);
        }
      }
    });
    cx.timer.every(TICK_MS, (tickCx) => {
      this.measured(tickCx);
      this.dispatch({ kind: "tick", visible: this.host.visible() }, tickCx);
    });
    const live = this.host.live();
    const from = live.spaces.find((space) => space.id === live.focused?.space);
    this.dispatch(
      {
        kind: "opened",
        saved: from === undefined ? null : this.host.saved(from.machine, spaceFolder(from, live.panes)),
        known: this.host.savedRepos(),
        projects: this.host.savedProjects(),
        home: home(),
      },
      cx,
    );
  }

  /**
   * Keeps the state's width in points. The window measures the dialog in pixels, and a zoom changed while the dialog fills the
   * window leaves those as they were, so the tick asks again.
   *
   * @param {import("gpui-kit").Context} cx
   */
  measured(cx) {
    const zoom = settings()["zoom"];
    if (this.pixels !== null && dialogWidth(this.pixels, zoom) !== this.state.width) {
      this.dispatch({ kind: "resized", width: this.pixels, zoom }, cx);
    }
  }

  /**
   * Starts work that runs programs, once the first frame is on screen.
   *
   * @param {import("gpui-kit").Context} cx
   * @param {(host: import("./flows/host.js").FlowHost, cx: import("gpui-kit").AsyncContext) => Promise<void>} work
   */
  start(cx, work) {
    cx.spawn(async (taskCx) => {
      await this.firstFrame;
      await work(this.host.task(taskCx), taskCx);
    });
  }

  /**
   * Starts reading for the repo on screen. What it finds is sent back with the
   * generation of the state that asked for it.
   *
   * @param {import("gpui-kit").Context} cx
   * @param {number} generation
   * @param {(host: import("./flows/host.js").FlowHost, send: (answer: import("./state/reducer.js").Answer) => void) => Promise<void>} work
   */
  startReading(cx, generation, work) {
    this.start(cx, (host, taskCx) =>
      work(host, (answer) => {
        this.dispatch({ kind: "answer", generation, answer }, taskCx);
      }),
    );
  }

  /**
   * @param {import("./state/reducer.js").Message} message
   * @param {import("gpui-kit").Context} cx
   */
  dispatch(message, cx) {
    const before = this.state;
    const { state, effects } = reduce(before, message, this.host.live(), Date.now());
    this.state = state;
    const { generation } = state;
    for (const effect of effects) {
      switch (effect.kind) {
        case "read":
          this.startReading(cx, generation, async (host, send) => {
            const [repo, home] = await Promise.all([loadRepo(host, effect.folder, effect.machine), homeFolder(host, effect.machine)]);
            if (home.ok) {
              send({ kind: "home", home: { machine: effect.machine, folder: home.value } });
            }
            if (!repo.ok) {
              send({ kind: "read-failed", folder: effect.folder, failure: repo.error });
              return;
            }
            const { config, problems, repoFile } = await readConfig(
              host,
              repo.value ?? { machine: effect.machine, main: effect.folder },
              repo.value !== null,
            );
            send({
              kind: "read",
              repo: repo.value,
              folder: effect.folder,
              config,
              problems,
              repoFile: repoFile === null ? null : { path: repoFile.path, approved: approved(repoFile) },
            });
          });
          break;
        case "fetch":
          this.startReading(cx, generation, async (host, send) => {
            const fetched = await fetchRemotes(host, effect.repo, effect.account);
            send(fetched.ok ? { kind: "fetched" } : { kind: "fetch-failed", failure: fetched.error });
          });
          break;
        case "pulls":
          this.startReading(cx, generation, async (host, send) => {
            const pulls = await loadPulls(host, effect.github, effect.machine, effect.limit, effect.remembered);
            send(pulls.ok ? { kind: "pulls", pulls: pulls.value } : { kind: "pulls-failed", failure: pulls.error });
          });
          break;
        case "changes":
          for (const path of effect.paths) {
            this.startReading(cx, generation, async (host, send) => {
              const changes = await readChanges(host, effect.repo, path);
              send(changes.ok ? { kind: "changes", path, changes: changes.value } : { kind: "background-failed", failure: changes.error });
            });
          }
          break;
        case "details":
          this.startReading(cx, generation, async (host, send) => {
            const details = await readDetails(host, ENGINES[effect.engine], effect.repo, effect.of);
            send(
              details.ok
                ? { kind: "details", key: effect.key, details: details.value }
                : { kind: "background-failed", failure: details.error },
            );
          });
          break;
        case "checks":
          this.startReading(cx, generation, async (host, send) => {
            const { path } = effect.checkout;
            const checks = await readRemoveChecks(host, ENGINES[effect.engine], effect.repo, effect.checkout);
            send(checks.ok ? { kind: "checks", path, checks: checks.value } : { kind: "checks-failed", path, failure: checks.error });
          });
          break;
        case "create": {
          const work = { stopped: false };
          this.work = work;
          this.start(cx, async (host, taskCx) => {
            const created = await createSpace(
              host,
              ENGINES[effect.engine],
              effect.request,
              (step, done, layout, hooks) => {
                if (!work.stopped) {
                  this.dispatch({ kind: "step", step, done, layout, hooks }, taskCx);
                }
              },
              () => work.stopped,
            );
            if (work.stopped) {
              this.dispatch({ kind: "settled", error: created.ok ? null : created.error }, taskCx);
            } else if (!created.ok) {
              this.dispatch({ kind: "create-failed", error: created.error }, taskCx);
            } else if (created.value === null) {
              this.host.close();
            } else {
              this.dispatch({ kind: "approval", plan: created.value }, taskCx);
            }
          });
          break;
        }
        case "approve": {
          const work = { stopped: false };
          this.work = work;
          this.start(cx, async (host, taskCx) => {
            const made = await makeApproved(
              host,
              ENGINES[effect.engine],
              effect.plan,
              (step, done, layout, hooks) => {
                if (!work.stopped) {
                  this.dispatch({ kind: "step", step, done, layout, hooks }, taskCx);
                }
              },
              () => work.stopped,
              Date.now(),
            );
            if (work.stopped) {
              this.dispatch({ kind: "settled", error: made.ok ? null : made.error }, taskCx);
            } else if (made.ok) {
              this.host.close();
            } else {
              this.dispatch({ kind: "create-failed", error: made.error }, taskCx);
            }
          });
          break;
        }
        case "project": {
          const work = { stopped: false };
          this.work = work;
          this.start(cx, async (host, taskCx) => {
            const opened = await openProject(
              host,
              effect.project,
              effect.replace,
              (step, done) => {
                if (!work.stopped) {
                  this.dispatch({ kind: "step", step, done, layout: null, hooks: null }, taskCx);
                }
              },
              () => work.stopped,
            );
            if (work.stopped) {
              this.dispatch({ kind: "settled", error: opened.ok ? null : opened.error }, taskCx);
            } else if (opened.ok) {
              this.host.close();
            } else {
              this.dispatch({ kind: "create-failed", error: opened.error }, taskCx);
            }
          });
          break;
        }
        case "remove": {
          const work = { stopped: false };
          this.work = work;
          this.start(cx, async (host, taskCx) => {
            const removed = await removeSpace(
              host,
              ENGINES[effect.engine],
              effect.request,
              (step, done) => {
                if (!work.stopped) {
                  this.dispatch({ kind: "step", step, done, layout: null, hooks: null }, taskCx);
                }
              },
              () => work.stopped,
            );
            if (work.stopped) {
              this.dispatch({ kind: "settled", error: removed.ok ? null : removed.error }, taskCx);
            } else {
              this.dispatch(removed.ok ? { kind: "removed" } : { kind: "remove-failed", error: removed.error }, taskCx);
            }
          });
          break;
        }
        case "scan":
          this.start(cx, async (host, taskCx) => {
            const found = await findRepos(host, effect.machine, effect.roots, effect.depth);
            this.dispatch(
              found.ok
                ? { kind: "scanned", machine: effect.machine, folders: found.value }
                : { kind: "scan-failed", machine: effect.machine, failure: found.error },
              taskCx,
            );
          });
          break;
        case "resolve":
          for (const folder of effect.folders) {
            this.start(cx, async (host, taskCx) => {
              const main = await repoOfFolder(host, effect.machine, folder);
              this.dispatch({ kind: "resolved", machine: effect.machine, folder, main: main.ok ? main.value : folder }, taskCx);
            });
          }
          break;
        case "machine-home":
          this.start(cx, async (host, taskCx) => {
            const found = await homeFolder(host, effect.machine);
            this.dispatch({ kind: "machine-home", machine: effect.machine, folder: found.ok ? found.value : null }, taskCx);
          });
          break;
        case "settings":
          this.start(cx, async (host, taskCx) => {
            const { config, problems } = await readConfig(host, { machine: null, main: "" }, false);
            this.dispatch({ kind: "settings", config, problems }, taskCx);
          });
          break;
        case "switch":
          this.dispatch(
            { kind: "switched", folder: effect.folder, machine: effect.machine, saved: this.host.saved(effect.machine, effect.folder) },
            cx,
          );
          break;
        case "stop":
          this.work.stopped = true;
          break;
        case "go": {
          const went = this.host.goTo(effect.space);
          if (went.ok) {
            this.host.close();
          } else {
            this.dispatch(
              { kind: "go-failed", failure: went.error, ...(effect.project === undefined ? {} : { project: effect.project }) },
              cx,
            );
          }
          break;
        }
        case "reveal":
          this.scroll.scroll_to_item(effect.child);
          break;
        case "fill":
          this.inputs[effect.field].set_value(effect.text);
          break;
        case "focus":
          this.inputs[effect.field].focus();
          break;
        case "save":
          this.host.save(effect.snapshot);
          break;
        case "save-projects":
          this.host.saveProjects(effect.projects);
          break;
        case "close":
          this.host.close();
          break;
      }
    }
    if (state !== before) {
      cx.notify();
    }
  }

  /** @override */
  render() {
    this.host.liveChanged();
    const live = this.host.live();
    const { sheet, page } = this.state;
    const font = settings()["font_family"];
    const { bindings } = this;
    const tree = screen({
      state: this.state,
      view: viewOf(this.state, live),
      live,
      palette: paletteOf(theme()),
      inputs: this.inputs,
      scroll: this.scroll,
      bindings,
      configPath: this.host.appPath(CONFIG_FILE),
      mono: typeof font === "string" ? font : null,
      onKey: (event, cx) => {
        const letters =
          page !== null
            ? null
            : sheet?.kind === "failure" || sheet?.kind === "approval"
              ? sheet.kind
              : sheet?.kind === "remove" && sheet.step === 2
                ? "loss"
                : null;
        const command = commandForKey(event.keystroke, letters, bindings);
        if (command !== null) {
          this.dispatch({ kind: "command", command, fromKey: true }, cx);
        }
        // A sheet without a text field, or work under way, holds the keyboard,
        // so nothing is typed into the filter behind it.
        if (
          command !== null ||
          this.state.progress !== null ||
          (this.state.page === null &&
            this.state.sheet !== null &&
            this.state.sheet.kind !== "new-branch" &&
            this.state.sheet.kind !== "keys")
        ) {
          cx.stop_propagation();
        }
      },
      onCommand: (command, cx) => {
        this.dispatch({ kind: "command", command, fromScreen: true }, cx);
      },
      onRow: (key, clicks, cx) => {
        this.dispatch({ kind: "row-clicked", key, clicks }, cx);
        this.inputs[fieldOf(this.state.page)].focus();
      },
      onHover: (key, inside, cx) => {
        this.dispatch({ kind: "hovered", key, inside }, cx);
      },
      onRowAction: (key, action, cx) => {
        this.dispatch({ kind: "row-action", key, command: action }, cx);
      },
      onAsk: (kind, cx) => {
        this.dispatch({ kind }, cx);
      },
      onScope: (scope, cx) => {
        this.dispatch({ kind: "scope", scope }, cx);
      },
      onFold: (section, cx) => {
        this.dispatch({ kind: "fold", section }, cx);
      },
      onRescan: (machine, cx) => {
        this.dispatch({ kind: "rescan", machine }, cx);
      },
      onResize: (width, cx) => {
        this.pixels = width;
        this.measured(cx);
      },
    });
    this.drawn();
    return tree;
  }
}
