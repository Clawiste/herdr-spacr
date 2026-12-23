# Contributing and testing

You need [Bun](https://bun.sh) at the version in `.bun-version`. The mod itself uses nothing from `node_modules`; the packages
are only the checks.

```sh
bun install --frozen-lockfile
bun run types:fetch   # Herdr's API types, at the tested tag, into types/app/
bun run check         # format, lint, type check, spelling, dead code, workflows, licences, audit
bun run test          # unit, interaction, integration and render tests
```

The test layers:

| Layer       | Proves                                                                                       | Run with                                    |
| ----------- | -------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Unit        | config, rules, templates and quoting, git and gh output, keys, the tables in `docs/`         | `bun run test`                              |
| Interaction | keys and commands through the dialog's state                                                 | `bun run test`                              |
| Integration | creating and removing spaces on real git repos, with both engines                            | `bun run test`                              |
| UI render   | every screen's text and structure, wide and narrow, as snapshots                             | `bun run test`                              |
| Mod check   | Herdr loads and draws the mod                                                                | `herdr-app check mods/spacr` in a test home |
| Install     | the mod and the README's `keys.json` in an empty Herdr home: no error, and the dialog draws  | `bun run test:install`                      |
| End-to-end  | the real mod in real windows: creating, switching and removing spaces, here and on a machine | `bun run test:e2e`                          |

The integration tests need git, and run with Worktrunk too when `wt` is installed. Under `CI=true`, a missing `wt` fails them.

The install test and the end-to-end test start their own Herdr windows, with their own homes and core sessions under `.tmp/`.
They never touch your own Herdr. They are macOS only, and need:

- a window that is drawn: Herdr draws no window on a desktop that is not on screen, so work on an ordinary desktop, not
  beside a full-screen app, and keep the display awake. Otherwise, after 30 s, the test stops with "Timed out waiting for
  spacr to ask git for the repo's checkouts", which names both this and a machine too busy to answer;
- herdr-core on PATH as `hc`, and Herdr in `~/Applications/Herdr.app` (or set `SPACR_E2E_APP`);
- with `wt` installed, git 2.43.0 or newer first on PATH: the window for pull requests runs that git, and the test stops
  before it opens any window when it is older.

The end-to-end test reads the colours of its screenshots to tell whether a banner is up. It sets the dark appearance itself
in the windows that look for one, so your own appearance does not matter.

Each test window starts from an empty Herdr home, so Herdr's Welcome sheet is open in it. Spacr's dialog draws over it, and
the screenshots taken after the dialog closed show it.

Screenshots go to `.tmp/e2e-shots/`. The end-to-end test also makes the gallery's picture there: its last shot of the whole
pull request window, whose own home folder makes the repo `~/Demo/spacr`, gets even margins in the window's colour up to
the gallery's 16:10, whatever the window's size, and is scaled to 1920 by 1200. To make `preview.png` again:

```sh
bun run test:e2e && cp .tmp/e2e-shots/preview.png preview.png
```

A weekly job type-checks spacr against the API types of Herdr's newest version tag, so a change in Herdr's API shows up before
people hit it. GitHub turns a scheduled job off after 60 days without activity in the repo; the Actions tab turns it back on.
Write in plain words, keep comments for a reason the code cannot show, and keep `bun run check` and `bun run test` green.
