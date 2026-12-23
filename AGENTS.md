# Spacr

Spacr is a mod for the Herdr desktop app, in plain JavaScript: it makes, lists and removes spaces on git worktrees. The
[README](README.md) says what it does, and [CONTRIBUTING.md](CONTRIBUTING.md) how to set up and test it.

## Scope and audience

These rules are for every agent working in this repo. A section marked _maintainer-only_ is for a person with write access to
this repo; `gh repo view https://github.com/clawiste/herdr-spacr --json viewerPermission` says `WRITE`, `MAINTAIN` or `ADMIN` for them.
When it says anything else, or you cannot tell, follow [External contributors](#external-contributors).

Rules for writing any Herdr mod are in Herdr's own guide, `~/.config/herdr-app/AGENTS.md`, on a computer with the app. Read it
before you touch `mods/spacr/`. Every `AGENTS.md` under `.tmp/` is a copy that a test's Herdr home got: ignore those.

## Project rules

- `main` is what people install and what Herdr's gallery reads, so it is always a released state. Work on a branch.
- Commit, push, open a pull request, merge, tag or release only when the person you work for asks for that step.
- Do what was asked. List other fixes you would make instead of making them.
- Fix a bug where it starts, and add the test that would have caught it.
- Say what you ran and what you saw. Do not call a screen or a key working when only its unit test ran.

## Layers

All of the mod is in `mods/spacr/`. Herdr loads these files as they are, so there is no build step.

| Part               | Owns                                                                   | May import                                           |
| ------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------- |
| `core/`            | reading config, git and gh output; rules, quoting, plans; no effects   | `core/`, `crypto`                                    |
| `flows/`           | the steps that run programs: load, fetch, create, remove, both engines | `core/`, `flows/`; the app only through a `FlowHost` |
| `state/reducer.js` | the dialog's state: a message in, the next state and its effects out   | `core/`, `flows/create.js`                           |
| `ui/`              | drawing the state                                                      | `core/`, `state/`, `ui/`, `gpui-kit`, `gpui-base`    |
| `host.js`          | the one adapter over the app; implements `FlowHost`                    | `core/`, `herdr`                                     |
| `main.js`          | the view: wires the rest together and runs the effects                 | everything                                           |

The table is about code that runs; a JSDoc type may come from any layer. Only `host.js` and `main.js` import `herdr`.

- Plain JavaScript with JSDoc types, checked by `tsc` in strict mode. No TypeScript files in the mod.
- No runtime dependencies. The app provides `herdr`, `gpui-kit`, `gpui-base` and `crypto`; `package.json` holds only checks.
- `herdr-app check` runs `init()` for real. Anything there that starts a program goes after the `checking()` guard in `main.js`.
- `gpui-kit.d.ts` and `jsconfig.json` inside the mod are written by `herdr-app check` and git-ignored. Never edit them.

## Checks

Use the Bun version in `.bun-version`. [CONTRIBUTING.md](CONTRIBUTING.md) has the commands; run these before you call work done:

```sh
bun run types:fetch   # once per checkout, and after the tested Herdr version changes
bun run check
bun run test
```

- `check` stops at the first failure. It needs [actionlint](https://github.com/rhysd/actionlint) on PATH; `bun install` does not
  bring it.
- Markdown is checked too: prettier formats it and cspell spells it. Fix one file with `bun x prettier --write <file>`. Add a word
  to `cspell.json` only when it is a real name.
- An `eslint-disable` comment needs a reason. Fix the code first.
- After a change to `mods/spacr/`, run `herdr-app check` on a copy in a test home, as the "Mod check" step of
  `.github/workflows/ci.yml` does, not in the home of the Herdr you work in.

CI runs on every pull request and every push to `main`. One job runs all checks and tests on Linux. The other runs the integration
tests, the mod check, the install test and the end-to-end test on macOS. `api.yml` checks the types against Herdr's newest
version each Monday.

## Tests

[CONTRIBUTING.md](CONTRIBUTING.md) lists the layers. Put a test in the lowest one that can fail for your reason.

- `tests/support/fake-host.js` stands in for the app: programs really run, app commands change a model in memory.
  `gh.js` and `bin/gh` stand in for gh, so no test reaches GitHub. `kit.js` stands in for the drawing kit. Extend these instead of
  writing another.
- Bun shares mocked modules between test files. Every `mock.module("herdr", …)` must have every name the mod imports from it.
- A changed screen changes `tests/ui/__snapshots__/`. Run `bun test tests/ui --update-snapshots`, then read the diff line by line.
- `tests/unit/readme.test.js` compares the tables in `docs/` with the code. A new option, layout key, template value or command
  fails it until it is documented.
- Without `wt`, the Worktrunk tests are skipped on your computer and fail in CI. Install it before you touch either engine.
- Run `bun run test:e2e` when you change `host.js`, `main.js`, `flows/` or what a screen does, and `bun run test:install` when you
  change `keys.json`, `mod.json` or the install steps. Both are macOS only and open real windows. If you cannot run them, say so.

## Contracts and compatibility

People's files depend on what [Versioning](docs/versions.md#versioning) lists: `config.json`, `.spacr.json`, `approvals.json` and
the `spacr.<command>` names.

- Adding to them is a minor release. Removing or changing one needs a major release and the steps given there. Stop and ask first.
- Keep the oldest tools in [Tested versions and limits](docs/versions.md#tested-versions-and-limits) working: git 2.31, and a gh
  older than 2.81 without the choice of account. Check when a flag was added before you use it.
- A repo can be on another machine. Spacr's small scripts run there with `sh -c`, so write POSIX sh, and pass values as arguments.
- Both [engines](docs/engines.md), git and Worktrunk, must do what their page says. Test a change to creating or removing with both.

## Safety

[Approval and safety](docs/safety.md) is the promise to users. Keep it true:

- A `.spacr.json` runs nothing before a person approves its exact contents. Never add a command, key or default that approves
  or that confirms a loss.
- Never write, edit or delete an `approvals.json` yourself, and never approve a Worktrunk hook for someone.
- Every value from outside, such as a branch name, a title or a path, goes into a shell through the quoting in
  `core/template.js` or as its own argument. Never build a command by joining strings.
- Never store, print or log a GitHub token. It lives only inside the one command that needs it.
- Pin each GitHub action to a commit, with its version in a comment. Keep `permissions: contents: read`.

## Docs

- `README.md` and `docs/` are the manual. Each fact has one home; link to it.
- `RECIPE.md` is the brief that Herdr's gallery shows. Change it only when what it describes changes.
- Each change a user can see gets an entry in `CHANGELOG.md`, in the same change. Between releases, entries go under a heading with
  the next version, such as `## 0.2.0 — not released yet`. Add it if it is missing.
- Write short, plain sentences with an example. A code comment gives a reason the code cannot show.

## Branches, commits and pull requests

[Conventional Commits](https://www.conventionalcommits.org): `<type>: <subject>`.

- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`. A release commit is `release: v<version>`.
- The subject is imperative and lowercase, has no full stop, and is under 72 characters. For `feat` and `fix`, name what the user
  sees: `fix: keep rows in place in a narrow list`.
- The body says why, when the diff does not.
- Name a branch `<type>/<short-name>`, with the same types: `feat/pane-sizes`, `fix/narrow-list`, `docs/layout-examples`.
- A pull request title follows the commit style. Its body fills in `.github/pull_request_template.md`.
- One change per commit. Do not rewrite commits that are pushed. The history up to 0.1.0 has another style; leave it.

## Releases (maintainer-only)

Prepare on the branch, then stop and ask before each step that others can see.

1. Pick the version by [Versioning](docs/versions.md#versioning). Set it in `package.json`.
2. In `CHANGELOG.md`, date its heading: `## 0.2.0 — 2027-01-15`. Check that the entry covers every change since the last tag.
3. Check that the versions in [Tested versions and limits](docs/versions.md#tested-versions-and-limits) are the ones you tested with.
4. Run `check`, `test`, `test:install` and `test:e2e`. **Stop here: show the changelog entry and wait for the go.**
5. Commit as `release: v<version>` and get the branch onto `main`. Wait until CI is green on that commit of `main`.
6. Tag that commit and push the tag: `git tag -a v<version> -m "spacr <version>"`.
7. Make the GitHub release "spacr `<version>`" from the tag, with the changelog entry as its notes.

Never move or reuse a published tag. Fix a bad release with a new patch release.

## External contributors

- Work in a fork and open a pull request against `main`. Do not push branches or tags here, and leave out the version number and the
  release date.
- Ask in an issue before you change a contract, a safety rule or the engines.
- For a bug, search the open and closed issues first. Then give the steps, what you saw and expected, and the versions of Herdr, git
  and, if used, gh and Worktrunk. Report only what you reproduced, and leave out tokens and private repo names.
- Say in the pull request which checks and tests you ran, and which you could not.

## Upkeep

When a command, layer, contract or release step changes, update `README.md`, `docs/` or `CONTRIBUTING.md` first, then this file, in
the same change. Keep this file short: link to the docs instead of repeating them. `CLAUDE.md` only includes this file.
