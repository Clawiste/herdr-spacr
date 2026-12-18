# Changelog

Every release of spacr, newest first. Spacr follows [semantic versioning](https://semver.org); the README's
[Versioning](README.md#versioning) section says what counts as public.

## 0.1.0 — not released yet

The first release. Tested with Herdr app 0.1.21, herdr-core 0.1.23 and Worktrunk 0.81.0, on macOS.

- One dialog, opened with a key of your own (`cmd-o` suggested) or from the command palette, that lists a repo's spaces,
  pull requests and branches, filtered as you type. Rows stay in their section while you look at them. When the pull
  requests first arrive, a branch that has one moves up to them, unless it is highlighted. Every row's cells line up in
  the same columns, which each section's header names, such as "Pull request", "Changes" and "Last commit"; a tag such as
  "fork" or "remote" follows the name. When the list is narrow, as beside the preview, branch rows drop the author and
  the review shows as one letter. A name also gets the room of columns its row never uses; one cut short ends in "…"
  before its tag, unless the filter coloured letters in it.
- Go to a space, open one on a checkout that has none, or make one from a local branch, a branch that is only on a remote, a
  pull request (forks included) or a new branch off a base you pick. A branch that already has a space never gets a second.
- Layouts in JSON: tabs, even splits, a folder per pane, typed commands, and agents with a first message built from the
  space's values. Rules pick the layout by source, repo, branch and machine.
- Config in three layers: built in, `~/.config/herdr-app/spacr/config.json`, and the repo's own `.spacr.json`, whose commands
  run only after you approve the file, and again after it changes.
- Remove a space with its checkout, asking a second time when work would be lost; the branch is deleted only when you ask.
- Two engines: plain `git worktree`, and Worktrunk's `wt`.
- Repos and spaces on connected machines, with the repo page listing repos per machine.
- Projects: folders listed under `projects` in `config.json`, such as your home folder, that the repo page shows first and
  Enter opens as one space each, named after the project and laid out with its layout, or goes to when it is open.
- With `gh` 2.81 or later signed in to several GitHub accounts, each repo's pull requests are read as the account with the most
  access to it, which spacr remembers per repo and names in the header; opening a pull request, a remote branch and the
  background fetch download as that account too, over https. No key is stored.
- A preview beside the list, F1 for every key, and a `spacr.<command>` for every action, which `keys.json` can rebind.
- Config format 1, approvals file format 1.
