# Approval and safety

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

## Agents and spacr

While the dialog is open, any program can send spacr's commands with `herdr-app do spacr.<name>`, as a bound key does. That
can make spaces and remove a checkout that would lose nothing. Spacr never approves a repo file and never deletes work that
would be lost because of such a command: those two answer only your own key in the dialog, or a click. This keeps spacr from
approving or deleting for an agent. It does not stop an agent with a shell: one can edit `approvals.json` or run the commands
itself.

An agent should never run the `wt … config approvals add` line that spacr shows you for a repo's Worktrunk hooks. No spacr
command yet takes a request, such as a branch or a pull request number, and returns a result, so an agent that wants a space
uses git and `herdr-app do space.new` itself. Such commands are planned once Herdr allows them.
