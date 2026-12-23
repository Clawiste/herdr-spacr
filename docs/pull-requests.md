# Pull requests

Pull requests need the GitHub CLI, `gh`, signed in to github.com. Spacr uses `gh` on the repo's machine. When it is missing
there, or not signed in, spacr uses `gh` on this computer, and the header says "pull requests via this computer". All git work
stays on the repo's machine.

The list has three scopes: the account's own, those waiting for its review, and all. `cmd-g` changes it. A pull request from a
fork is checked out the way `gh pr checkout` leaves it: pulling works, and pushing works when the fork lets maintainers push.

When `gh` is signed in to several accounts of github.com, spacr reads the pull requests as the one with the most access to the
repo. Of accounts with the same access, it takes the one that owns a remote of the repo, else gh's active one. It asks GitHub
and remembers the account for the repo (a new space's first look asks again), and the header says "pull requests as lee".
Refresh (`cmd-shift-r`) chooses again. gh's active account only breaks a tie that no account owning a remote breaks, so
`gh auth switch` and a refresh change the pick only then; in this release nothing else changes it. Downloads for the repo over
https from github.com sign in as the same account: for that one command spacr lets git ask only `gh`, which hands over the
account's key inside it. Nothing is stored, and your git settings, keychain and gh's active account are untouched. ssh remotes
and other hosts sign in as before. A repo's first look fetches before the account is chosen; when that fetch fails, spacr shows
nothing until the pull requests are read, then fetches again as the account and shows only how that went; if reading them fails,
that failure shows instead. Choosing an account needs gh 2.81 or later; an older gh, or a key in `GH_TOKEN` or `GITHUB_TOKEN`,
runs as its active account everywhere, as with one account.

Pull requests are off, with the reason and the fix, when:

- `gh` is not installed, or not signed in, on the repo's machine and on this computer;
- no remote of the repo is on github.com. A remote written with an `insteadOf` shorthand, such as `gh:owner/repo`, counts as
  not on GitHub, as spacr reads the address as it is written.

Spaces, branches and new branches still work then.
