# Versions

## Tested versions and limits

Tested with:

- Herdr app 0.1.21 and herdr-core 0.1.23, on macOS;
- git 2.54. Spacr needs git 2.31 or later; it was not tested below 2.54;
- Worktrunk (`wt`) 0.81.0, which needs git 2.43.0 or later itself;
- a stand-in for `gh` that answers as gh 2.103.3 does. Real GitHub was not part of the tests.

Herdr's mod API is young. Spacr does not check version numbers. Before it makes a space, it checks that the running Herdr has
each command and argument it is about to use, and says so when one is missing.

Limits of this release:

- GitHub only: no other forge. macOS and Linux only; no Windows, also not as another machine.
- Panes split evenly; sizes cannot be set. Panes have no environment variables of their own.
- On Linux the hint line still draws macOS key symbols, such as `⌘`. Spacr was not tried on Linux.
- The saved lists are a cache in format 4. A cache from an older spacr is dropped and read again.
- Choosing a GitHub account needs gh 2.81 or later, and spacr's downloads sign in as it through git's own sign-in, with gh as
  its only helper. Your own git commands in a space, such as `git pull`, sign in however your git is set up. A remote written
  as ssh but rewritten to https by `insteadOf` signs in as before, and so does git on a machine whose pull requests are read
  via this computer.
- The background fetch (`git fetch --all`) signs in to every https remote on github.com as the chosen account. A remote only
  another of your accounts can see, such as a private fork of your own, then fails to fetch, and the banner says so on every
  fetch.
- With a gh older than 2.81, each read of the pull requests starts one extra `gh auth status`, which fails at once, before the
  one spacr has always run.
- Spacr runs nothing once its dialog is closed. If you close it while a space is being made, the half-made checkout shows up
  as a normal row next time, ready to open.

## Versioning

Spacr follows [semantic versioning](https://semver.org). These are public, and other people build on them:

- the config format: `config.json` and its layouts and rules, marked by `"version": 1`;
- the repo file, `.spacr.json`, in the same format;
- the `spacr.<command>` names;
- the approvals file, `approvals.json`, marked by its own `"version": 1`.

A minor release only adds to them: a new option, a new command, a new template value. Removing one, or changing what it
means, needs a major release, a new `"version"` number, and a changelog entry, and is announced one release ahead. Spacr reads
only the format numbers it knows, and says so for a file with a higher one.

The saved lists are a cache, not a public format. Their own format number changes whenever needed, and an old cache is simply
read again.

The default branch is always a released state, because the gallery and manual installs read it. Work happens on other
branches. Each release is tagged `v<version>` and listed in the [changelog](../CHANGELOG.md).
