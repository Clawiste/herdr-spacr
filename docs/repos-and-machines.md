# Repos and machines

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

## Projects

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
