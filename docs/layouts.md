# Layouts and rules

## Layouts

A layout says which tabs a space gets, how each tab is split into panes, and what runs in each pane. Layouts live under
`layouts` in `config.json`, or in the repo's own [`.spacr.json`](safety.md#the-repos-own-file-and-approval). The one named `default`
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
[Layout commands and safety](safety.md#layout-commands-and-safety)).

In a [project](repos-and-machines.md#projects)'s layout, `{{ worktree }}` is the project's folder and `{{ machine }}` its machine; the other values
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
