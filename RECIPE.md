# Spacr

One dialog for the spaces of a repo. Press a key and spacr lists the repo's spaces, its pull requests and its branches, with a
preview of the highlighted one on the right. Type to filter, press Enter, and you land in a space on a checkout of that
branch, already laid out with its tabs, panes, commands and agents. It works the same for a repo on a connected machine.

![Spacr](preview.png)

## What you see

A modal dialog, 960 px wide and 80% of the window high, in the theme's `popover` colour, with 16 px padding and 13 px text in
`foreground`. Under 760 px wide it switches to a narrow layout: the preview hides (`cmd-i` swaps it in) and review words
shrink to one letter. From top to bottom:

- **Header**, one line: "Spacr" in 15 px semibold; the repo's name as a button with a chevron, which opens the repo page; a
  machine chip when the repo is on another machine; on the right, the freshness ("Just now", "Saved 4 min ago", or a spinner
  with "Fetching…"), a ↻ chip and an "Esc" chip. Chips are 11 px `dim` text in a 5 px rounded `border` outline.
- **Banner**, only when something needs saying: one line as wide as the dialog with an `ansi3` border, such as "Problem in
  config.json Details", "Can't reach nas: … Showing what was saved 12 min ago. Try again".
- **Filter**, 36 px high, 8 px rounded, `background` fill, `accent` border, a 15 px magnifier in `dim`, and the count of
  rows on its right.
- **Body**, two columns. Left, the list; right, the preview, in an 8 px rounded `border` box.
  - The list has sections with 11 px `dim` uppercase titles and a fold triangle: SPACES, PULL REQUESTS (with a three-part
    scope control on the right: Mine, Review requested, All; the chosen one filled), BRANCHES, then a last row
    "+ New branch…".
  - Rows are 32 px high (44 px on the repo page when the folder shows under the name), 10 px side padding, 6 px rounded.
    The highlighted row has the `selected` fill; a hovered one the `hover` fill.
  - The repo page lists the person's projects first, under PROJECTS: folders that each open as one space with no checkout,
    with `●` when the person is in it, the folder in `dim`, and a machine tag for a project on another machine.
  - A space row: `●` in `accent` when a space is open on the checkout, `○` when not; the branch; "here" in `accent` for the
    space spacr was opened from; "missing" in `ansi3` when the folder is gone; `✎` in `ansi3` for uncommitted changes;
    `↑2 ↓3` in `dim`; the linked pull request's number in `ansi4`, its checks (`✓` `ansi2`, `✕` `ansi1`, `◐` `ansi3`) and
    review word; the agent state at the right end.
  - A pull request row: `#409` in `ansi4`, the title, a `fork` tag (11 px `dim` in a `border` outline) for a fork, the
    author in `dim`, checks and review word. A branch row: the name, a `remote` tag when it is only on a remote, the author
    and age in `dim`.
  - Before you type, pull requests and branches show 5 rows each, then "Show all 209 branches".
  - The preview: for a space, its folder, changes and unpushed counts, pull request and agents, and its last commits; for a
    pull request, its title, `owner:branch → base`, "Open on GitHub ↗", checks, review and description as Markdown; for a
    branch, ahead and behind, its upstream and last commits. Under each, "Layout" and a drawing of the tabs as boxes, one box
    per pane with its name and what runs in it, split as Herdr will split them.
- **Footer**, 32 px: on the left a `dim` line of key hints ("↑↓ choose · ⇥ section · ⌘G PR scope · ⌘I preview · F1 keys ·
  esc close"); on the right "Layout… ⌘↵" (secondary: `raised` fill, `input` border) and the main button, whose label says
  what Enter does: "Go to space ↵", "Open space ↵" or "Create space ↵" (`solid` fill, `solid_foreground` text). Buttons are
  32 px high, 6 px rounded.
- **Sheets** sit over the dimmed body, as a card with a title, an "Esc" chip, content and buttons: Remove (two steps), the
  repo file's approval, errors, new-branch options and the keys list. Pages (layouts, repos, the base branch) replace the body,
  with a ‹ back chip before the title.

## How it behaves

- **Agent states**, at the right end of a space row: working is a spinner in `working`; blocked is `●` in `blocked`; done is
  `●` in `done`; idle is `○` in `idle`; no agent leaves the cell empty.
- **First frame at once.** The dialog draws from Herdr's live data and from what spacr saved last time, before it runs any
  program or reads any file. Then git, the fetch and `gh` fill in. Rows never jump: the highlight follows its item, and a row
  does not change section by itself.
- **Keys.** Typing filters, fuzzily, with matched letters in `accent`; `#` keeps rows with a pull request, `@` matches
  authors. `up`/`down` move (and wrap), `tab`/`shift-tab` jump between sections, `enter` does what the main button says,
  `cmd-enter` picks a layout, `cmd-shift-backspace` removes the highlighted space, `cmd-r` opens the repo page, `cmd-g`
  changes the pull request scope, `cmd-i` shows or hides the preview, `f1` lists every key, and `escape` clears the filter,
  closes a sheet, goes back, then closes. Every action is also a `spacr.<command>`; a key bound under `mod:spacr` in
  `keys.json` replaces spacr's own. Two are not: Approve (`a`) and Delete anyway (`shift-d`) answer only their own key
  pressed in the dialog, or a click, because Herdr cannot tell a bound key from `herdr-app do`.
- **Mouse.** A click highlights a row; a double click does what Enter does. A click on a section title folds it. Hover shows
  a small trash icon on space rows and a layers icon on rows that would create or open.
- **Creating.** A progress card lists the steps (fetch, checkout, space, layout, show) with a spinner on the current one and
  a Stop button; on success the dialog closes and Herdr shows the new space. A failure opens the error sheet: what failed,
  what was already done, the command with its machine, exit code and output, and one "Next" line, with buttons for Try again
  (`r`), Open as is (`o`), Undo (`x`) and Pick layout (`l`) where they apply. The dialog never closes on a failure.
- **Removing.** Step 1 says what goes and offers "Also delete the branch". Step 2 appears only when work would be lost, lists
  it, and its "Delete anyway ⇧D" button (`blocked` text and border) is never the Enter default.
- **Approval.** Before a layout from the repo's `.spacr.json` runs for the first time or after the file changed, a sheet lists
  every command it will run: Approve (`a`), Skip (`s`), Cancel. Enter does nothing there.

## Built from

- One mod, `mods/spacr/`, with `mod.json`: `"place": "none"`, an overlay of kind `dialog`, 960 wide, 0.8 high, modal, and a
  palette entry "Spacr: spaces, branches and pull requests" running `mod.open {name: "spacr"}`. It is opened with
  `mod.open:spacr`, from `keys.json` (`cmd-o` in `global`) or the palette. No props.
- `main.js` holds the `View`. `host.js` is the only other file that imports `herdr`. `core/` is pure logic (config, rules,
  templates and quoting, git and gh output, the list, fuzzy matching, keys), `flows/` the steps of creating and removing,
  `state/reducer.js` one reducer from state and message to state and effects, and `ui/` the screens, from `gpui-kit` and
  `gpui-base`. Art: `search.svg`, `trash.svg`, `layers.svg`.
- `herdr` functions: `spaces`, `panes`, `terminals`, `agents`, `focused`, `machines`, `knownAgents`, `commands`, `keys`,
  `settings`, `theme`, `window`, `props`, `checking`, `nextCommand`, `exec`, `hc`, `run`, `readTextFile`, `writeTextFile`,
  `appHome`, `home`, `closeOverlay`, and `localStorage`.
- App commands: `space.new`, `tab.new`, `pane.split`, `pane.rename`, `pane.focus`, `space.select`, `space.close`. Through
  `hc`: `send` (a typed line into a pane) and `machine ls --json` (why a machine is away).
- Programs, through `exec` on the repo's machine: `git`, `gh` (optional), `wt` (optional, the Worktrunk engine), and `sh`
  with `find` for the repo page.
- Files: `<app home>/spacr/config.json` (written by the person), `<app home>/spacr/approvals.json`, the app's
  `settings.json` (read for `worktrees.directory`), and each repo's `.spacr.json`. It reaches the network only through `git`
  and `gh`.

## Watch out

- App commands return nothing to a mod. Spacr learns the new space, tab and pane ids by watching `spaces()` and `panes()`
  change, with a deadline.
- Closing the dialog stops the script at its next `await`. Every step must be safe to repeat, and a half-made checkout must
  show as a normal row next time.
- `pane.split` takes `argv` but no folder and no first message (`task`): only a tab's first pane can start in a folder or
  as an agent with a first message. Every other pane gets one typed line, `cd '<folder>' && <command>`, with each value single-quoted.
- `pane.resize` refuses panes that are not on screen, so panes split evenly.
- `herdr-app check` runs `init()` for real: guard with `checking()`. It also writes `gpui-kit.d.ts` and `jsconfig.json`
  into the mod's folders.
- Herdr draws no window on a desktop that is not on screen, so a hidden test window must still be on the active desktop.
- A test window started from an empty Herdr home has Herdr's Welcome sheet open. Spacr's dialog draws over it, and shots
  taken after the dialog closed show the sheet.
- Assumes git 2.31 or later on every machine, and 2.43.0 or later where the worktrunk engine runs, as `wt` refuses an
  older git; Unix machines with a POSIX `sh` and a `find` with `-maxdepth`, `-prune` and `-exec`; GitHub
  only. No Windows. Tested with Herdr app 0.1.21 and herdr-core 0.1.23.

## Done when

- `herdr-app check mods/spacr` passes in an app home that holds nothing else.
- With the key bound, `cmd-o` in a space of a git repo opens the dialog with that repo's spaces and branches listed.
- Enter on a local branch makes a checkout in Herdr's worktrees folder, opens a space there laid out by the config's
  `default` layout, with its commands typed, shows it and closes the dialog.
- Opening spacr again and pressing Enter on that space goes to it; no second space is made.
- Removing it closes the space and deletes the checkout; with uncommitted changes Enter alone does not remove it.
- A `config.json` that is not JSON still opens the dialog, with a banner naming the file.
- A changed `.spacr.json` runs nothing until approved again.
