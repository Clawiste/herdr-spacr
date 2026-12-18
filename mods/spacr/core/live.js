/** @typedef {"working" | "blocked" | "done" | "idle"} Status  What an agent reports. */

/**
 * The part of the app's live data spacr reads. The app's own objects carry
 * more; these are the fields spacr depends on.
 *
 * @typedef {object} LiveSpace
 * @property {string} id
 * @property {string} name
 * @property {string | null} machine  null for this computer.
 * @property {string} folder
 * @property {string | null} branch
 * @property {boolean} active
 * @property {Status | null} status  The most urgent status among its agents; null when it has none.
 * @property {{ id: string }[]} tabs
 */

/**
 * @typedef {object} LivePane
 * @property {string} pane
 * @property {string} tab
 * @property {string | null} terminal  null for a pane that shows a mod.
 * @property {string | null} cwd
 * @property {string | null} name
 * @property {boolean} focused
 */

/**
 * @typedef {object} LiveAgent
 * @property {string} space
 * @property {string} name  The agent's program, as people call it.
 * @property {Status} status
 */

/**
 * @typedef {object} Live
 * @property {LiveSpace[]} spaces
 * @property {LivePane[]} panes
 * @property {LiveAgent[]} agents
 * @property {string[]} running  The addresses of the terminals whose program is still running.
 * @property {{ space: string } | null} focused
 * @property {{ name: string | null, away: boolean }[]} machines  The machines the app is connected to, this computer as null; `away`: the app cannot reach it now.
 */

/**
 * Where a space is now: its first terminal's live folder, else the folder it
 * was made in. The shipped worktree dialog uses the same rule, so the two
 * agree on which space shows which checkout.
 *
 * @param {LiveSpace} space
 * @param {LivePane[]} panes
 */
export function spaceFolder(space, panes) {
  return panes.find((pane) => pane.cwd !== null && space.tabs.some((tab) => tab.id === pane.tab))?.cwd ?? space.folder;
}

/**
 * The spaces that show a checkout: those on the same machine whose folder is
 * in that checkout and in no checkout nested deeper.
 *
 * @param {Live} live
 * @param {string | null} machine
 * @param {string[]} checkouts  The paths of all the repo's checkouts.
 * @param {string} path  The checkout asked about.
 * @returns {LiveSpace[]}
 */
export function spacesShowing(live, machine, checkouts, path) {
  /** @type {(folder: string, around: string) => boolean} */
  const isInside = (folder, around) => folder === around || folder.startsWith(`${around}/`);
  return live.spaces.filter((space) => {
    const folder = spaceFolder(space, live.panes);
    return (
      space.machine === machine &&
      isInside(folder, path) &&
      !checkouts.some((other) => other.length > path.length && isInside(folder, other))
    );
  });
}

/**
 * The space that stands for a checkout in the list: when several show it, the
 * one the person is in.
 *
 * @param {Live} live
 * @param {string | null} machine
 * @param {string[]} checkouts  The paths of all the repo's checkouts.
 * @param {string} path  The checkout asked about.
 * @returns {LiveSpace | undefined}
 */
export function spaceShowing(live, machine, checkouts, path) {
  const showing = spacesShowing(live, machine, checkouts, path);
  return showing.find((space) => space.id === live.focused?.space) ?? showing[0];
}

/**
 * @param {string} folder  A project's folder: a full path, `~`, or a path under `~/`.
 * @param {string} home  The home folder on the project's machine.
 * @returns {string}  The folder as a full path.
 */
export function projectFolder(folder, home) {
  return folder.startsWith("~") ? home + folder.slice(1) : folder;
}

/**
 * The spaces of a project: those on its machine made in exactly its folder.
 * Where their terminals have gone since does not count, and neither does a
 * space made in a folder inside it.
 *
 * @param {Live} live
 * @param {{ folder: string, machine: string | null }} project
 * @param {string | null} home  The home folder on the project's machine, which a space made there may give as its folder by
 *   giving none; null when it is not known.
 * @returns {LiveSpace[] | null}  The one the person is in first, then the rest in the sidebar's order; null while the home folder is
 *   not known and is needed: the folder starts with `~`, or none of the machine's spaces is in the folder and one of them gives none.
 */
export function projectSpaces(live, { folder, machine }, home) {
  if (home === null && folder.startsWith("~")) {
    return null;
  }
  const there = live.spaces.filter((space) => space.machine === machine);
  const path = home === null ? folder : projectFolder(folder, home);
  const found = there
    .filter((space) => (space.folder === "" ? home : space.folder) === path)
    .sort((a, b) => Number(b.id === live.focused?.space) - Number(a.id === live.focused?.space));
  return home === null && found.length === 0 && there.some((space) => space.folder === "") ? null : found;
}

/**
 * @param {string} machine
 * @returns {string}  What to say of a machine's name that Herdr does not know.
 */
export function unknownMachine(machine) {
  return `Herdr knows no machine named ${machine}`;
}
