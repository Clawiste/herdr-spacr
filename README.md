# Spacr

Spacr is a spaces manager for the [Herdr](https://herdr.dev) desktop app. A space is one Herdr space on one git worktree on one
branch, on this computer or on a connected machine. Press one key and spacr shows the spaces, pull requests and branches of the
repo you are in. Pick one and press Enter: spacr makes the checkout, opens a space in it, lays out its tabs and panes, starts
your commands and agents, and shows it.

For example: press `cmd-o`, type `paging`, arrow down to "#409 Paging for search" and press Enter. Spacr fetches the pull
request, makes a checkout of its branch, and opens a space where Claude is already asked to "Review PR #409: Paging for search".

![Spacr](preview.png)

Spacr is a folder of plain JavaScript that Herdr loads. There is no build step and no binary.

## Contents

- [Install](#install)
- [Your first space](#your-first-space)
- [Keys and commands](#keys-and-commands)
- [Config reference](#config-reference)
- [Layouts](#layouts)
- [Rules](#rules)
- [The repo's own file, and approval](#the-repos-own-file-and-approval)
- [Layout commands and safety](#layout-commands-and-safety)
- [Engines: git and Worktrunk](#engines-git-and-worktrunk)
- [Repos and machines](#repos-and-machines)
- [Pull requests](#pull-requests)
- [Agents and spacr](#agents-and-spacr)
- [What spacr stores](#what-spacr-stores)
- [Troubleshooting](#troubleshooting)
- [Tested versions and limits](#tested-versions-and-limits)
- [Versioning](#versioning)
- [Contributing and testing](#contributing-and-testing)
- [Licence](#licence)

## Install

You need the Herdr desktop app and git 2.31 or later. The [GitHub CLI](https://cli.github.com) (`gh`) is optional: without
it, spacr works and only the pull requests are off. [Worktrunk](https://worktrunk.dev) (`wt`) is optional too.

1. Copy the folder `mods/spacr/` into the `mods/` folder of Herdr's home, `~/.config/herdr-app/`:

   ```sh
   git clone https://github.com/clawiste/herdr-spacr.git
   cp -R herdr-spacr/mods/spacr ~/.config/herdr-app/mods/
   ```

2. Let Herdr check it. It prints `check passed:` and the folder when the mod is fine:

   ```sh
   herdr-app check ~/.config/herdr-app/mods/spacr
   ```

3. Add the key that opens spacr to `~/.config/herdr-app/keys.json`. Put the line in the `global` section, next to the keys you
   already have; the repo's [`keys.json`](keys.json) holds the same line:

   ```json
   { "global": { "cmd-o": "mod.open:spacr" } }
   ```

   `cmd-o` is free in Herdr's own keys. Spacr never edits your `keys.json`. Any edit to that file, even this one line, makes
   the whole file yours: Herdr's updates no longer add their new default keys to it, so you add those by hand.

That is all. Herdr loads the mod at once. Spacr is also in the command palette as "Spacr: spaces, branches and pull requests".

To update spacr, delete `~/.config/herdr-app/mods/spacr/` first, so no file of the old version stays behind, then copy the
folder again as in step 1. Your settings live outside it, in `~/.config/herdr-app/spacr/`, so an update keeps them. To remove
spacr, delete `~/.config/herdr-app/mods/spacr/` and, if you like, `~/.config/herdr-app/spacr/`.

## Your first space

1. Open a space in any folder of a git repo, for example `herdr-app do space.new --folder ~/code/app`.
2. Press `cmd-o`. The dialog lists the repo's spaces, then its pull requests, then its branches, then "New branch…" at the end.
3. Press Tab twice to jump to the branches, pick one with the arrow keys and press Enter.

Spacr makes a checkout of the branch in Herdr's worktrees folder, for example `~/.herdr/worktrees/app/fix-login` for the branch
`fix/login`. It opens a space there with one shell, shows it and closes the dialog. Open spacr again and the new space is at
the top; Enter goes back to it, and never makes a second one.

To make a new branch, type its name in the filter and press Enter on the row "New branch "name" from main". `cmd-enter` on that
row lets you pick another base branch or layout first.

To remove a space, highlight it and press `cmd-shift-backspace`. Spacr closes the space and deletes the checkout. The branch
stays unless you tick "Also delete the branch". When the checkout holds changes or commits that would be lost, spacr asks a
second time and lists them, and Enter does nothing there: press `shift-d` or click "Delete anyway". Spacr also asks when
nothing would be lost, such as for commits not pushed anywhere that stay on the branch you keep; then the button says
"Remove anyway".

One shell is spacr's built-in layout. To get your own tabs, panes and agents, write a [layout](#layouts).

## Keys and commands

The dialog shows the keys it needs at the bottom, and F1 lists every key. Every action but two is also a command,
`spacr.<name>`, which you can bind in `keys.json`. Herdr gives spacr the keys of the `mod:spacr` section while its dialog is open:

```json
{ "mod:spacr": { "cmd-j": "spacr.repos", "cmd-k": "spacr.fold" } }
```

When you bind a key or a command there, spacr's own key for it stops working, so a key never does two things. Here `cmd-r` no
longer opens the repo page, as `spacr.repos` moved to `cmd-j`.

Herdr's own help key, `cmd-/`, can open spacr's list of keys while the dialog is open:

```json
{ "mod:spacr": { "cmd-/": "spacr.keys" } }
```

It is not the default because a mod cannot add keys of its own, and without this line Herdr's `cmd-/` opens Herdr's help even
over the dialog. With it, F1 no longer opens the list.

| Command               | Default key           | Does                                                                        |
| --------------------- | --------------------- | --------------------------------------------------------------------------- |
| `spacr.up`            | `up`                  | Move the highlight up                                                       |
| `spacr.down`          | `down`                | Move the highlight down                                                     |
| `spacr.page_up`       | `pageup`              | Move a page up                                                              |
| `spacr.page_down`     | `pagedown`            | Move a page down                                                            |
| `spacr.first`         | `cmd-up`              | First row                                                                   |
| `spacr.last`          | `cmd-down`            | Last row                                                                    |
| `spacr.section_next`  | `tab`                 | First row of the next section                                               |
| `spacr.section_prev`  | `shift-tab`           | First row of the previous section                                           |
| `spacr.fold`          | none                  | Fold or unfold the highlighted row's section; a click on its title does too |
| `spacr.confirm`       | `enter`               | Do what the main button says: go to, open or create the space               |
| `spacr.back`          | `escape`              | Clear the filter, close a sheet, go back, or close the dialog               |
| `spacr.options`       | `cmd-enter`           | Pick the layout, or the new branch's base and layout                        |
| `spacr.remove`        | `cmd-shift-backspace` | Remove the highlighted space and its checkout                               |
| `spacr.repos`         | `cmd-r`               | Switch to another repo, or open a project                                   |
| `spacr.refresh`       | `cmd-shift-r`         | Fetch and read everything again                                             |
| `spacr.scope_next`    | `cmd-g`               | Next pull request scope: mine, review requested, all                        |
| `spacr.scope_prev`    | `cmd-shift-g`         | Previous pull request scope                                                 |
| `spacr.preview`       | `cmd-i`               | Show or hide the preview; in a narrow dialog, swap list and preview         |
| `spacr.keys`          | `f1`                  | Show or hide the list of keys                                               |
| `spacr.toggle_branch` | none                  | Tick or untick "Also delete the branch" when removing                       |
| dialog only           | `shift-d`             | "Delete anyway", only on the sheet that lists what would be lost            |
| dialog only           | `a`                   | Approve the repo's layout file, only on its approval sheet                  |
| `spacr.skip`          | `s`                   | Skip the repo's layout file this time, only on its approval sheet           |
| `spacr.retry`         | `r`                   | Try again, only on the error sheet                                          |
| `spacr.open_as_is`    | `o`                   | Open a half-made space as it is, only on the error sheet                    |
| `spacr.undo`          | `x`                   | Remove the checkout a failed create made, only on the error sheet           |
| `spacr.pick_layout`   | `l`                   | Pick another layout after a failed create, only on the error sheet          |

The letter keys work only on the sheet named; everywhere else they type into the filter. Two prefixes narrow the filter: `#`
keeps only rows with a pull request, `@` matches the author only.

Approve and Delete anyway are yours alone: no command, no remapping. Herdr cannot tell a bound key from `herdr-app do`, which
any program can run, so these two answer only their own key pressed in the dialog, or a click. A key of yours under
`mod:spacr` that is `a` or `shift-d` takes that key over, and the action is then a click.

## Config reference

Spacr works with no config at all. To change it, write `~/.config/herdr-app/spacr/config.json`. It is plain JSON, without
comments. Spacr reads it each time the dialog opens, so a change applies the next time you open it.

Every option and its default:

| Option                   | Default     | Values and meaning                                                                                                                 |
| ------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `version`                | `1`         | The config format. A file with a higher number is skipped, and spacr says which format it reads.                                   |
| `engine`                 | `"git"`     | What makes and removes checkouts: `"git"` or `"worktrunk"`. See [Engines](#engines-git-and-worktrunk).                             |
| `roots`                  | `[]`        | Folders on this computer where the repo page looks for repos, such as `["~/code"]`. Full paths, or starting with `~/`.             |
| `root_depth`             | `3`         | How many folders deep under a root a repo may be, from 1 to 6.                                                                     |
| `machines`               | `{}`        | Roots on connected machines, by the machine's name: `{ "nas": { "roots": ["/srv/code"] } }`.                                       |
| `projects`               | `[]`        | Folders that each open as one space, with no checkout: `[{ "name": "Setup", "folder": "~" }]`. See [Projects](#projects).          |
| `new_branch.base`        | `"default"` | What a new branch starts from: `"default"` for the repo's default branch, or a branch name such as `"develop"`.                    |
| `fetch.interval_minutes` | `5`         | Spacr runs `git fetch` in the background at most this often. `0` never fetches in the background.                                  |
| `pr.default_scope`       | `"auto"`    | The pull requests the list opens on: `"mine"`, `"review"`, `"all"`, or `"auto"`: those waiting for your review if any, else yours. |
| `pr.limit`               | `100`       | How many pull requests spacr reads per scope.                                                                                      |
| `pr.refresh_minutes`     | `2`         | Saved pull requests older than this are read again in the background. `0` reads them only when you refresh.                        |
| `list.pr_rows`           | `5`         | Pull request rows shown before you type; a "Show all" row gives the rest.                                                          |
| `list.branch_rows`       | `5`         | Branch rows shown before you type.                                                                                                 |
| `layouts`                | `{}`        | Your layouts, by name. See [Layouts](#layouts).                                                                                    |
| `rules`                  | `[]`        | Which layout a space gets. See [Rules](#rules).                                                                                    |

A whole config, as an example:

```json
{
  "version": 1,
  "engine": "git",
  "roots": ["~/code"],
  "machines": { "nas": { "roots": ["/srv/code"] } },
  "fetch": { "interval_minutes": 10 },
  "pr": { "default_scope": "review" },
  "layouts": {
    "default": {
      "tabs": [{ "panes": [{ "name": "shell" }, { "name": "claude", "split": "right", "agent": "claude" }] }]
    }
  }
}
```

**When the config is wrong**, the dialog still opens, with a banner such as "Problem in config.json". Its Details name the
file, the place in it and the fix, for example:

<!-- cspell:ignore reveiw -->

```text
config.json
rules[1].layout: no layout named "reveiw" — did you mean "review"?
Fix: write one of: default, review; it is fine as it is if another repo's .spacr.json defines it
```

A file that is not valid JSON is skipped whole, and spacr uses its built-in settings. A single wrong option, layout or rule is
skipped alone. A key spacr does not know is reported and ignored.

## Layouts

A layout says which tabs a space gets, how each tab is split into panes, and what runs in each pane. Layouts live under
`layouts` in `config.json`, or in the repo's own [`.spacr.json`](#the-repos-own-file-and-approval). The one named `default`
is used unless a [rule](#rules) picks another. You can also pick one by hand with `cmd-enter` before creating a space; the
preview beside the list draws the panes it will make.

A layout has `tabs`, at least one, and an optional `description`. A tab has `panes`, at least one, and an optional `name`.
Without a name, Herdr numbers the tab. The first tab is the one shown.

A pane has these keys, all optional:

| Key       | Meaning                                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `name`    | Shown in the pane's header.                                                                                                  |
| `cwd`     | A folder inside the checkout, such as `"web"`. The pane starts there. Without it, the pane starts in the checkout.           |
| `split`   | `"right"` or `"down"`: how this pane is split off another. Every pane but a tab's first needs it; the first may not have it. |
| `of`      | The `name` of the pane to split. Without it, the pane before this one is split.                                              |
| `command` | A line typed into the pane's shell, such as `"make dev"`. The shell stays when the command ends.                             |
| `agent`   | An agent from Herdr's program list, such as `"claude"` or `"codex"`, or one of your own from `programs.json`.                |
| `args`    | Extra words for the agent, such as `["--model", "opus"]`. Only with `agent`.                                                 |
| `prompt`  | The agent's first message, such as `"Review PR #{{ pr.number }}"`. Only with `agent`.                                        |

A pane has a `command`, or an `agent`, or neither, which gives a plain shell. Panes split evenly; sizes cannot be set.

**The space's values.** `name`, `cwd`, `command` and `prompt` can use the space's values, written `{{ name }}`:

| Value             | Is                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `{{ repo }}`      | The repo's name, such as `app`                                                                 |
| `{{ repo_path }}` | The repo's main checkout, such as `/Users/me/code/app`                                         |
| `{{ branch }}`    | The space's branch                                                                             |
| `{{ base }}`      | Its base: the pull request's base, or what a new branch was made from, else the default branch |
| `{{ worktree }}`  | The space's checkout                                                                           |
| `{{ source }}`    | `branch`, `pr` or `new`                                                                        |
| `{{ machine }}`   | The machine's name; empty on this computer                                                     |
| `{{ pr.number }}` | The pull request's number; empty outside a pull request, as are the five below                 |
| `{{ pr.title }}`  | Its title                                                                                      |
| `{{ pr.url }}`    | Its address on GitHub                                                                          |
| `{{ pr.author }}` | Its author's login                                                                             |
| `{{ pr.head }}`   | Its branch                                                                                     |
| `{{ pr.base }}`   | The branch it goes into                                                                        |

Any other name is a config error. Never put quotes around a value: spacr quotes each one itself (see
[Layout commands and safety](#layout-commands-and-safety)).

In a [project](#projects)'s layout, `{{ worktree }}` is the project's folder and `{{ machine }}` its machine; the other values
are empty.

### Examples for common setups

A shell with an agent beside it:

```json
{
  "version": 1,
  "layouts": {
    "default": {
      "description": "A shell, and Claude on the right",
      "tabs": [{ "panes": [{ "name": "shell" }, { "name": "claude", "split": "right", "agent": "claude" }] }]
    }
  }
}
```

Reviewing a pull request: Claude gets the first message, the diff sits beside it, and the app runs in a second tab:

```json
{
  "version": 1,
  "layouts": {
    "review": {
      "description": "Claude reviews the PR next to the diff",
      "tabs": [
        {
          "name": "review",
          "panes": [
            { "name": "claude", "agent": "claude", "prompt": "Review PR #{{ pr.number }}: {{ pr.title }}" },
            { "name": "diff", "split": "right", "command": "git diff {{ base }}...HEAD --stat" }
          ]
        },
        { "name": "run", "panes": [{ "cwd": "web", "command": "make dev" }] }
      ]
    }
  },
  "rules": [{ "source": "pr", "layout": "review" }]
}
```

A web app: the server and the tests side by side, a shell under the server, and logs in a tab of their own. `of` splits the
server's pane rather than the tests':

```json
{
  "version": 1,
  "layouts": {
    "web": {
      "tabs": [
        {
          "name": "dev",
          "panes": [
            { "name": "server", "command": "npm run dev" },
            { "name": "tests", "split": "right", "command": "npm test -- --watch" },
            { "name": "shell", "split": "down", "of": "server" }
          ]
        },
        { "name": "logs", "panes": [{ "command": "tail -f log/development.log" }] }
      ]
    }
  }
}
```

A monorepo: each pane starts in its own package, and an agent with options works in one of them:

```json
{
  "version": 1,
  "layouts": {
    "mono": {
      "tabs": [
        {
          "panes": [
            { "name": "api", "cwd": "services/api", "command": "make run" },
            { "name": "agent", "split": "right", "cwd": "apps/web", "agent": "codex", "args": ["--full-auto"] }
          ]
        }
      ]
    }
  }
}
```

An environment variable for one pane: put it in the command with `env`, as panes have no variables of their own:

```json
{
  "version": 1,
  "layouts": {
    "default": { "tabs": [{ "panes": [{ "command": "env API_URL=http://localhost:4000 npm run dev" }] }] }
  }
}
```

**How a pane starts.** Herdr can start only a tab's first pane in a folder and as an agent with a first message. Spacr makes
every other pane by splitting, and then types one line into its shell: `cd` to its folder, then its command or its agent. So
for an agent in a split, the line is the agent's command, its `args`, and the prompt as one quoted word. The shell stays when
the command or agent ends.

## Rules

Rules pick the layout a space gets when you do not pick one by hand. Each rule names a `layout` and may match on:

- `source`: `"branch"` (an existing branch), `"pr"` (a pull request) or `"new"` (a new branch);
- `repo`: the repo's name, where `*` stands for any run of characters and `?` for one character;
- `branch`: the branch, with the same `*` and `?`;
- `machine`: the machine's name, or `""` for this computer.

A rule matches when all its matchers do. The first rule that matches wins: the repo file's rules first, then yours, then the
built-in rule that picks `default`. A checkout that has no space yet counts as `pr` when its branch has a pull request, else
as `branch`.

```json
{
  "version": 1,
  "layouts": {
    "review": { "tabs": [{ "panes": [{ "agent": "claude", "prompt": "Review PR #{{ pr.number }}" }] }] },
    "release": { "tabs": [{ "panes": [{ "command": "make release-check" }] }] }
  },
  "rules": [
    { "source": "pr", "layout": "review" },
    { "repo": "app", "branch": "release/*", "layout": "release" },
    { "machine": "nas", "layout": "default" }
  ]
}
```

**How the layers merge.** Spacr's built-in settings come first, then your `config.json`, then the repo's `.spacr.json`, and
a later layer wins. A layout replaces a layout of the same name from an earlier layer, whole. Rules add up, in the order above.
Other options are replaced.

## The repo's own file, and approval

A repo can share layouts through git: commit a file `.spacr.json` at its top. Spacr reads it from the repo's main checkout,
on the repo's machine, and never from the branch you are opening. It may set only `version`, `layouts`, `rules` and
`new_branch`; anything else in it is reported and ignored. It is at most 32 KiB.

```json
{
  "version": 1,
  "layouts": {
    "team": { "tabs": [{ "panes": [{ "command": "make setup" }, { "split": "right", "agent": "claude" }] }] }
  },
  "rules": [{ "layout": "team" }]
}
```

A repo's file runs commands on your computer, so spacr asks first, the way [direnv](https://direnv.net) does. Before a
layout from the file runs for the first time, and again whenever the file has changed since you approved it, spacr shows
every command the layout will run and asks:

- **Approve** (`a`, or a click; there is no command for it): spacr remembers this exact file and goes on.
- **Skip** (`s`): spacr goes on with the best layout that is not from the repo's file, and remembers nothing.
- **Cancel** (`escape`): nothing is made.

Enter does nothing on this sheet, so you cannot approve by accident. Approvals are kept in
`~/.config/herdr-app/spacr/approvals.json`, by machine and path. They are never kept on the other machine. Renaming a machine
asks again, which is the safe way round.

## Layout commands and safety

A layout's `command` is typed into a shell, and the space's values in it come from other people: a pull request's title or a
branch name. Spacr types each value as one single-quoted word, so a title such as `Fix "paging"; rm -rf ~` stays text. This
holds only where the shell reads the word once. So:

- **Never put a value inside quotes.** Write `echo {{ pr.title }}`, not `echo "{{ pr.title }}"`. Spacr quotes each value
  itself, and refuses a value inside quotes as a config error.
- **The check finds known dangerous places; it is not a proof.** Spacr refuses a value where it knows a shell would read it
  again: after `eval`, inside `$(…)` or `${…}`, as a command's own name, inside `[[ … ]]`, and so on. A command it accepts is
  not proven safe.
- **`declare` and `typeset` refuse every value.** Use `local`, `export`, `readonly` or a plain `x={{ branch }}` instead.

These are not caught, so they are up to you as the layout's author:

- a value stored in a variable and evaluated later;
- commands that run text later: `PS1`, `PROMPT`, `PROMPT_COMMAND`, `sched`, `complete`, `bind` and the like;
- programs that run their arguments as commands: `sh -c`, `ssh`, `xargs`, `find -exec`, `watch`, `make VAR=…`, `git -c
alias.…`;
- a value used as a path or a program's name;
- a `printf` format passed through a variable.

Also:

- The prompt of an agent in a split is typed, so a line break in it becomes a space. In a tab's first pane Herdr passes the
  prompt to the agent unchanged.
- The quoting follows the single-quote rules of `sh`, `bash`, `zsh` and `fish`, so the repo's machine needs one of them as the
  login shell. fish needs version 3.0 or later, for `&&`. Spacr's tests ran with zsh and bash 3.2; fish and bash 4 or later
  were not tried.
- A `cwd` must stay inside the checkout: `..`, `/` and `~` are refused. A symlink inside the checkout can still lead out of it.
- Spacr never stores, shows or logs a GitHub key. gh hands it over inside the one command that needs it, on the machine where
  that command runs.

## Engines: git and Worktrunk

An engine makes a checkout and takes it away. Everything else, from fetching to the layout, is the same for both.

**git**, the default, needs nothing but git. It runs `git worktree add` and `git worktree remove`. Checkouts go to Herdr's own
worktrees folder, the `worktrees.directory` setting in Herdr's `settings.json`, by default `~/.herdr/worktrees`, as
`<folder>/<repo>/<branch>`. A `/` in the branch becomes `-`, so `fix/login` goes to `fix-login`. Herdr's own worktree dialog
uses the same folders, so each tool sees the other's checkouts.

**worktrunk** runs [Worktrunk](https://worktrunk.dev)'s `wt`, for people whose checkout paths and hooks live there. Set
`"engine": "worktrunk"`. Spacr runs `wt switch` and `wt remove`, and `wt` decides where checkouts go. Tested with wt 0.81.0.

Worktrunk needs git 2.43.0 or newer, on the machine where the repo is: newer than the 2.31 spacr's git engine needs. With an
older git, `wt` stops and spacr shows what it said, such as `Git 2.39.5 is unsupported; Worktrunk requires Git 2.43.0 or
newer`. The git that macOS puts in `/usr/bin` can be that old; a git from Homebrew is newer.

- Spacr never deletes a branch through `wt`: it passes `--no-delete-branch`, and deletes a branch only when you asked, with git.
- `wt remove` deletes the checkout's folder itself, before it returns.
- Hooks are commands from the repo's own Worktrunk config. You approve them in `wt` itself, in a terminal. Spacr never
  approves them, and never passes `--yes`. Before a hook runs, spacr shows the approved ones in its list of steps. When the
  repo has a hook you have not approved, spacr stops before it makes anything and tells you the command to approve it with,
  for example `wt -C ~/code/app config approvals add`.
- On another machine, whether `wt` refuses an unapproved hook when there is no terminal was not tried. Spacr's own check while
  it plans the space is what guards against it.

## Repos and machines

The dialog opens on the repo of the space you are in. `cmd-r` opens the repo page, which lists your [projects](#projects)
first, then, for this computer and then each connected machine:

- repos with an open space;
- repos you opened in spacr before;
- repos under the folders in `roots` (this computer) or `machines.<name>.roots` (a machine), up to `root_depth` folders deep.

A space opened in a subfolder of a checkout costs one `git worktree list` on the repo page, to find its repo.

Everything spacr runs for a repo on another machine runs on that machine: git, gh and wt, with that machine's own PATH. An
unreachable machine shows a banner, and spacr keeps showing what it saved before. Opening a space that is already open still
works then; making and removing spaces waits until the machine is back.

**What another machine needs.** It must be Unix, with a POSIX `sh`. The repo page searches the roots with `find`, which must
know `-maxdepth`, `-prune` and `-exec`, and must replace `{}` inside a word such as `{}/.git`. GNU, BSD and BusyBox `find` do.
When `find` cannot run there, the repo page shows a failed search for that machine and keeps the rest.

### Projects

A project is a folder that opens as one space of its own, with no checkout and no branch: your home folder, a folder of notes,
a server's config. List them under `projects` in `config.json`. The repo page shows them first, in the order written.

```json
{
  "version": 1,
  "projects": [
    { "name": "Setup", "folder": "~", "description": "Dotfiles and machine setup" },
    { "name": "Notes", "folder": "~/notes", "layout": "notes" },
    { "name": "Server", "folder": "/srv/app", "machine": "nas" }
  ],
  "layouts": {
    "notes": {
      "tabs": [
        {
          "panes": [
            { "name": "edit", "command": "nvim ." },
            { "split": "right", "agent": "claude" }
          ]
        }
      ]
    }
  }
}
```

| Key           | Meaning                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Shown on the repo page, and the name of the project's space. Each project needs a name of its own.                                                |
| `folder`      | A full path, `~`, or starting with `~/`, where `~` is your home folder on the project's machine. One project per folder.                          |
| `layout`      | The layout its space gets, `"default"` without it: spacr's own or one in your `config.json`, never a repo's. Its first pane may not have a `cwd`. |
| `machine`     | The connected machine the folder is on. Without it, this computer.                                                                                |
| `description` | A line shown in the preview.                                                                                                                      |

Enter on a project goes to its space when one is open, and otherwise makes one in the folder, named after the project and
laid out with its layout. A space counts as the project's when it was made in exactly that folder on that machine, by spacr
or by hand; where its terminals went since does not matter, and a space made in a folder inside it does not count. Opening
spacr in a project's space that is in no git repository shows the repo page, with the project highlighted.

Spacr never removes a project's folder, and Remove and the layout chooser do nothing on a project. For a project on another
machine, the repo page reads your home folder there once each time it opens. While the machine is away, Enter opens no new
space. It still goes to an open one when the project's folder is a full path; for a folder written with `~`, spacr needs your
home folder there to tell which space is the project's. When the folder is not there, or Herdr knows no machine of that name,
spacr says so and makes nothing.

## Pull requests

Pull requests need the GitHub CLI, `gh`, signed in to github.com. Spacr uses `gh` on the repo's machine. When it is missing
there, or not signed in, spacr uses `gh` on this computer, and the header says "pull requests via this computer". All git work
stays on the repo's machine.

The list has three scopes: the account's own, those waiting for its review, and all. `cmd-g` changes it. A pull request from a
fork is checked out the way `gh pr checkout` leaves it: pulling works, and pushing works when the fork lets maintainers push.

When `gh` is signed in to several accounts of github.com, spacr reads the pull requests as the one with the most access to the
repo. Of accounts with the same access, it takes the one that owns a remote of the repo, else gh's active one. It asks GitHub
and remembers the account for the repo (a new space's first look asks again), and the header says "pull requests as lee".
Refresh (`cmd-shift-r`) chooses again. gh's active account only breaks a tie that no account owning a remote breaks, so
`gh auth switch` and a refresh change the pick only then; in this release nothing else changes it. Downloads for the repo over
https from github.com sign in as the same account: for that one command spacr lets git ask only `gh`, which hands over the
account's key inside it. Nothing is stored, and your git settings, keychain and gh's active account are untouched. ssh remotes
and other hosts sign in as before. A repo's first look fetches before the account is chosen; when that fetch fails, spacr shows
nothing until the pull requests are read, then fetches again as the account and shows only how that went; if reading them fails,
that failure shows instead. Choosing an account needs gh 2.81 or later; an older gh, or a key in `GH_TOKEN` or `GITHUB_TOKEN`,
runs as its active account everywhere, as with one account.

Pull requests are off, with the reason and the fix, when:

- `gh` is not installed, or not signed in, on the repo's machine and on this computer;
- no remote of the repo is on github.com. A remote written with an `insteadOf` shorthand, such as `gh:owner/repo`, counts as
  not on GitHub, as spacr reads the address as it is written.

Spaces, branches and new branches still work then.

## Agents and spacr

While the dialog is open, any program can send spacr's commands with `herdr-app do spacr.<name>`, as a bound key does. That
can make spaces and remove a checkout that would lose nothing. Spacr never approves a repo file and never deletes work that
would be lost because of such a command: those two answer only your own key in the dialog, or a click. This keeps spacr from
approving or deleting for an agent. It does not stop an agent with a shell: one can edit `approvals.json` or run the commands
itself.

An agent should never run the `wt … config approvals add` line that spacr shows you for a repo's Worktrunk hooks. No spacr
command yet takes a request, such as a branch or a pull request number, and returns a result, so an agent that wants a space
uses git and `herdr-app do space.new` itself. Such commands are planned once Herdr allows them.

## What spacr stores

Spacr keeps no database. Herdr and git say which spaces and checkouts exist. Spacr stores only:

| What                                                                           | Where                                                          |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Your settings, written by you                                                  | `~/.config/herdr-app/spacr/config.json`                        |
| Your approvals of repo files                                                   | `~/.config/herdr-app/spacr/approvals.json`                     |
| What the dialog last saw of each repo, and your projects, to draw them at once | Herdr's storage for the mod, `~/.config/herdr-app/data/spacr/` |

The saved list also remembers which GitHub account read the pull requests, never its key. The saved lists are a cache:
deleting them costs one slower first look. The dialog's first frame is drawn from them and from
what Herdr already knows, before spacr runs any program or reads any file; the rest fills in as it arrives.

## Troubleshooting

- **The key does nothing.** Check that `keys.json` has `"cmd-o": "mod.open:spacr"` in `global`, and run
  `herdr-app status`: it lists errors in `keys.json` and in mods.
- **"This Herdr has no app command …, which spacr needs to make a space".** Before it makes anything, spacr checks that this
  Herdr has every command and argument the space needs. Update Herdr, or see [Tested versions](#tested-versions-and-limits).
- **A step failed.** The error sheet shows the step, the command, the machine, its exit code and the end of its output, with a
  next step. Nothing closes by itself. `r` tries again; after a failed create, `o` opens what was made as it is, `x` removes
  the checkout it made, and `l` picks another layout.
- **"Problem in config.json".** Open the banner's Details: it names the place and the fix. See
  [Config reference](#config-reference).
- **"Not a git repository".** The space you opened spacr from is not in a repo, so it opens on the repo page instead. Spacr
  tells this from git's English message; with git in another language, it shows git's message as an error instead.
- **A branch whose name starts with `-`** is refused, because git and wt would read it as an option. Spacr says how to rename
  it: `git branch -m -- '-y' <new name>`. For such a branch that is only on a remote, it says how to make a local branch of
  another name from it instead: `git branch <new name> 'origin/-y'`.
- **Pull requests are off.** Highlight their row and press Enter: the sheet says what was checked and how to fix it.

## Tested versions and limits

Tested with:

- Herdr app 0.1.21 and herdr-core 0.1.23, on macOS;
- git 2.54. Spacr needs git 2.31 or later; it was not tested below 2.54;
- Worktrunk (`wt`) 0.81.0, which needs git 2.43.0 or later itself;
- a stand-in for `gh` that answers as gh 2.103.3 does. Real GitHub was not part of the tests.

Herdr's mod API is young. Spacr does not check version numbers. Before it makes a space, it checks that the running Herdr has
each command and argument it is about to use, and says so when one is missing.

Limits of this release:

- GitHub only: no other forge. macOS and Linux only; no Windows, also not as another machine.
- Panes split evenly; sizes cannot be set. Panes have no environment variables of their own.
- On Linux the hint line still draws macOS key symbols, such as `⌘`. Spacr was not tried on Linux.
- The saved lists are a cache in format 4. A cache from an older spacr is dropped and read again.
- Choosing a GitHub account needs gh 2.81 or later, and spacr's downloads sign in as it through git's own sign-in, with gh as
  its only helper. Your own git commands in a space, such as `git pull`, sign in however your git is set up. A remote written
  as ssh but rewritten to https by `insteadOf` signs in as before, and so does git on a machine whose pull requests are read
  via this computer.
- The background fetch (`git fetch --all`) signs in to every https remote on github.com as the chosen account. A remote only
  another of your accounts can see, such as a private fork of your own, then fails to fetch, and the banner says so on every
  fetch.
- With a gh older than 2.81, each read of the pull requests starts one extra `gh auth status`, which fails at once, before the
  one spacr has always run.
- Spacr runs nothing once its dialog is closed. If you close it while a space is being made, the half-made checkout shows up
  as a normal row next time, ready to open.

## Versioning

Spacr follows [semantic versioning](https://semver.org). These are public, and other people build on them:

- the config format: `config.json` and its layouts and rules, marked by `"version": 1`;
- the repo file, `.spacr.json`, in the same format;
- the `spacr.<command>` names;
- the approvals file, `approvals.json`, marked by its own `"version": 1`.

A minor release only adds to them: a new option, a new command, a new template value. Removing one, or changing what it
means, needs a major release, a new `"version"` number, and a changelog entry, and is announced one release ahead. Spacr reads
only the format numbers it knows, and says so for a file with a higher one.

The saved lists are a cache, not a public format. Their own format number changes whenever needed, and an old cache is simply
read again.

The default branch is always a released state, because the gallery and manual installs read it. Work happens on other
branches. Each release is tagged `v<version>` and listed in the [changelog](CHANGELOG.md).

## Contributing and testing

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
| Unit        | config, rules, templates and quoting, git and gh output, keys, this README's tables          | `bun run test`                              |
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

## Licence

[MIT](LICENSE).
