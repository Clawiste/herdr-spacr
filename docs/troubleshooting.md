# Troubleshooting

- **The key does nothing.** Check that `keys.json` has `"cmd-o": "mod.open:spacr"` in `global`, and run
  `herdr-app status`: it lists errors in `keys.json` and in mods.
- **"This Herdr has no app command …, which spacr needs to make a space".** Before it makes anything, spacr checks that this
  Herdr has every command and argument the space needs. Update Herdr, or see [Tested versions](versions.md#tested-versions-and-limits).
- **A step failed.** The error sheet shows the step, the command, the machine, its exit code and the end of its output, with a
  next step. Nothing closes by itself. `r` tries again; after a failed create, `o` opens what was made as it is, `x` removes
  the checkout it made, and `l` picks another layout.
- **"Problem in config.json".** Open the banner's Details: it names the place and the fix. See
  [Config reference](config.md#config-reference).
- **"Not a git repository".** The space you opened spacr from is not in a repo, so it opens on the repo page instead. Spacr
  tells this from git's English message; with git in another language, it shows git's message as an error instead.
- **A branch whose name starts with `-`** is refused, because git and wt would read it as an option. Spacr says how to rename
  it: `git branch -m -- '-y' <new name>`. For such a branch that is only on a remote, it says how to make a local branch of
  another name from it instead: `git branch <new name> 'origin/-y'`.
- **Pull requests are off.** Highlight their row and press Enter: the sheet says what was checked and how to fix it.
