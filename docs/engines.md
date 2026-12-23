# Engines: git and Worktrunk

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
