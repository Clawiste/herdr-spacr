# Keys and commands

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
