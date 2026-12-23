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
- [Keys and commands](docs/keys.md)
- [Config reference](docs/config.md#config-reference)
- [Layouts](docs/layouts.md#layouts)
- [Rules](docs/layouts.md#rules)
- [The repo's own file, and approval](docs/safety.md#the-repos-own-file-and-approval)
- [Layout commands and safety](docs/safety.md#layout-commands-and-safety)
- [Engines: git and Worktrunk](docs/engines.md)
- [Repos and machines](docs/repos-and-machines.md)
- [Pull requests](docs/pull-requests.md)
- [Agents and spacr](docs/safety.md#agents-and-spacr)
- [What spacr stores](docs/config.md#what-spacr-stores)
- [Troubleshooting](docs/troubleshooting.md)
- [Tested versions and limits](docs/versions.md#tested-versions-and-limits)
- [Versioning](docs/versions.md#versioning)
- [Contributing and testing](CONTRIBUTING.md)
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

One shell is spacr's built-in layout. To get your own tabs, panes and agents, write a [layout](docs/layouts.md#layouts).

## Licence

[MIT](LICENSE).
