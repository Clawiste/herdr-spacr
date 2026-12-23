# Config

## Config reference

Spacr works with no config at all. To change it, write `~/.config/herdr-app/spacr/config.json`. It is plain JSON, without
comments. Spacr reads it each time the dialog opens, so a change applies the next time you open it.

Every option and its default:

| Option                   | Default     | Values and meaning                                                                                                                             |
| ------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                | `1`         | The config format. A file with a higher number is skipped, and spacr says which format it reads.                                               |
| `engine`                 | `"git"`     | What makes and removes checkouts: `"git"` or `"worktrunk"`. See [Engines](engines.md).                                                         |
| `roots`                  | `[]`        | Folders on this computer where the repo page looks for repos, such as `["~/code"]`. Full paths, or starting with `~/`.                         |
| `root_depth`             | `3`         | How many folders deep under a root a repo may be, from 1 to 6.                                                                                 |
| `machines`               | `{}`        | Roots on connected machines, by the machine's name: `{ "nas": { "roots": ["/srv/code"] } }`.                                                   |
| `projects`               | `[]`        | Folders that each open as one space, with no checkout: `[{ "name": "Setup", "folder": "~" }]`. See [Projects](repos-and-machines.md#projects). |
| `new_branch.base`        | `"default"` | What a new branch starts from: `"default"` for the repo's default branch, or a branch name such as `"develop"`.                                |
| `fetch.interval_minutes` | `5`         | Spacr runs `git fetch` in the background at most this often. `0` never fetches in the background.                                              |
| `pr.default_scope`       | `"auto"`    | The pull requests the list opens on: `"mine"`, `"review"`, `"all"`, or `"auto"`: those waiting for your review if any, else yours.             |
| `pr.limit`               | `100`       | How many pull requests spacr reads per scope.                                                                                                  |
| `pr.refresh_minutes`     | `2`         | Saved pull requests older than this are read again in the background. `0` reads them only when you refresh.                                    |
| `list.pr_rows`           | `5`         | Pull request rows shown before you type; a "Show all" row gives the rest.                                                                      |
| `list.branch_rows`       | `5`         | Branch rows shown before you type.                                                                                                             |
| `layouts`                | `{}`        | Your layouts, by name. See [Layouts](layouts.md#layouts).                                                                                      |
| `rules`                  | `[]`        | Which layout a space gets. See [Rules](layouts.md#rules).                                                                                      |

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
