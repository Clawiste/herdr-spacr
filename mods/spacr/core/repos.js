import { fuzzyMatch } from "./fuzzy.js";
import { repoName } from "./git.js";
import { projectSpaces, spaceFolder } from "./live.js";

/**
 * A repo spacr saved a list for, as the saved list says.
 *
 * @typedef {object} KnownRepo
 * @property {string | null} machine
 * @property {string} main
 * @property {string} name
 * @property {string | null} defaultBranch
 * @property {number} readAt  When its list was read, in milliseconds.
 * @property {string[]} folders  Its checkouts.
 */

/**
 * What the repo page knows of a machine's root folders.
 *
 * @typedef {{ status: "reading" } | { status: "read", folders: string[] } | { status: "failed", failure: import("../flows/host.js").Failure }} Scan
 *   `folders`: each repo found under the roots: a main checkout, or a bare repo kept as `.bare`.
 */

/**
 * How a machine is doing, for its header on the repo page.
 *
 * @typedef {{ kind: "fine" } | { kind: "reading" } | { kind: "away", why: string | null } | { kind: "login" } | { kind: "failed" }} MachineState
 *   `failed`: its folders could not be read, for a reason the failure sheet gives.
 */

/**
 * @typedef {object} ReposQuery
 * @property {import("./live.js").Live} live
 * @property {KnownRepo[]} known  Newest first.
 * @property {Record<string, Scan>} scans  By machine name; empty for this computer.
 * @property {Record<string, Record<string, string | null>>} repoOf  By machine name, then by a space's folder that no saved list has: the main checkout of the repo it is in; null while git is being asked.
 * @property {{ machine: string | null, main: string } | null} current  The repo Home shows.
 * @property {import("./snapshot.js").SavedProject[]} projects
 * @property {Record<string, string | null>} homes  The person's home folder on each machine, by the machine's key; null while it is being asked.
 * @property {string} filter
 * @property {string | null} highlight
 */

/**
 * @typedef {import("./home.js").RowBase & { kind: "repo", machine: string | null, folder: string, spaces: string[], savedAt: number | null, defaultBranch: string | null, current: boolean, away: boolean, reading: boolean }} RepoRow
 *   `spaces`: the names of the spaces open in it; `savedAt`, `defaultBranch`: from its saved list, null without one; `current`: Home shows it;
 *   `reading`: it is a space's folder, and which repo that is in is still being asked.
 */

/**
 * @typedef {import("./home.js").RowBase & { kind: "project", folder: string, machine: string | null, description: string | null, layout: string, spaces: import("./live.js").LiveSpace[] | null, current: boolean, away: boolean, unknown: boolean, reading: boolean }} ProjectRow
 *   `folder`: as config.json writes it; `layout`: its layout's name; `spaces`: the project's, the one Enter goes to first, null while its machine's
 *   home folder is not known and they can't be told without it; `current`: the person is in one of them; `away`: the app cannot reach its
 *   machine, or does not know it; `unknown`: the app does not know its machine; `reading`: its machine's home folder is being asked for.
 */

/**
 * @param {string | null} machine
 * @returns {string}  The machine's key among the scans.
 */
export function machineKey(machine) {
  return machine ?? "";
}

/**
 * @param {string} stdout  What the repo search printed: the `.git` and `.bare` folders it found, each ended by a NUL.
 * @returns {string[]}  The repos: the folder around each `.git`, and each `.bare` itself, which git reads as the repo.
 */
export function parseFound(stdout) {
  return stdout
    .split("\0")
    .filter((found) => found.endsWith("/.git") || found.endsWith("/.bare"))
    .map((found) => (found.endsWith("/.git") ? found.slice(0, -"/.git".length) : found));
}

/**
 * @param {import("./live.js").Live} live
 * @param {import("./snapshot.js").SavedProject[]} projects
 * @param {Record<string, string | null>} homes  By the machine's key.
 * @returns {Set<string>}  The ids of the spaces that are projects', on the machines whose home folder is known.
 */
function projectsSpaces(live, projects, homes) {
  return new Set(
    projects.flatMap((project) => projectSpaces(live, project, homes[machineKey(project.machine)] ?? null) ?? []).map((space) => space.id),
  );
}

/**
 * @param {import("./live.js").Live} live
 * @param {KnownRepo[]} known
 * @param {import("./snapshot.js").SavedProject[]} projects
 * @param {Record<string, string | null>} homes  By the machine's key.
 * @returns {{ machine: string | null, folder: string }[]}  The folders spaces in git were made in that no saved list has, and that are
 *   no project's: which repo each is in is not known without asking git.
 */
export function unlistedSpaces(live, known, projects, homes) {
  const owned = projectsSpaces(live, projects, homes);
  return live.spaces.flatMap((space) =>
    space.branch !== null &&
    !owned.has(space.id) &&
    !known.some((repo) => repo.machine === space.machine && [repo.main, ...repo.folders].includes(space.folder))
      ? [{ machine: space.machine, folder: space.folder }]
      : [],
  );
}

/**
 * @param {Scan | undefined} scan
 * @param {boolean} away  The app says it cannot reach the machine.
 * @returns {MachineState}
 */
export function machineState(scan, away) {
  if (scan?.status === "reading") {
    return { kind: "reading" };
  }
  if (scan?.status === "failed") {
    const { failure } = scan;
    if (failure.kind === "program" && failure.outcome.kind === "not-run" && failure.outcome.reason === "machine-unreachable") {
      return { kind: "away", why: failure.outcome.why };
    }
    if (failure.kind === "program" && failure.outcome.kind === "not-run" && failure.outcome.reason === "machine-needs-login") {
      return { kind: "login" };
    }
    return { kind: "failed" };
  }
  return away ? { kind: "away", why: null } : { kind: "fine" };
}

/**
 * The repo page: the projects first, in the config's order, then one section
 * per machine, this computer first and the others by name. A machine lists
 * the repos spacr saved a list for, those its spaces are in, and those found
 * under its root folders: the ones used most recently first, then the rest by
 * name.
 *
 * @param {ReposQuery} query
 * @returns {import("./home.js").HomeView}
 */
export function reposView({ live, known, scans, repoOf, current, projects, homes, filter, highlight }) {
  const names = new Set([
    null,
    ...live.machines.map((machine) => machine.name),
    ...Object.keys(scans).map((key) => (key === "" ? null : key)),
    ...known.map((repo) => repo.machine),
    ...live.spaces.map((space) => space.machine),
  ]);
  const machines = [...names].sort((a, b) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)));
  const query = filter.trim();
  let total = projects.length;
  const owned = projectsSpaces(live, projects, homes);
  /** @type {import("./home.js").Section[]} */
  const sections = [];
  /** @type {ProjectRow[]} */
  const projectRows = projects.flatMap((project) => {
    const titled = query === "" ? { score: 0, positions: [] } : fuzzyMatch(query, project.name);
    const described = titled ?? (project.description === null ? null : fuzzyMatch(query, project.description));
    const match = titled ?? (described === null ? null : { score: described.score, positions: [] });
    const home = homes[machineKey(project.machine)];
    const spaces = projectSpaces(live, project, home ?? null);
    return match === null
      ? []
      : [
          {
            kind: "project",
            key: `project:${project.name}`,
            title: project.name,
            ...match,
            folder: project.folder,
            machine: project.machine,
            description: project.description,
            layout: project.layout,
            spaces,
            current: spaces?.some((space) => space.id === live.focused?.space) === true,
            away: project.machine !== null && !live.machines.some((each) => each.name === project.machine && !each.away),
            unknown: project.machine !== null && !live.machines.some((each) => each.name === project.machine),
            reading: home === null,
          },
        ];
  });
  if (projectRows.length > 0) {
    sections.push({
      id: "projects",
      rows: query === "" ? projectRows : projectRows.sort((a, b) => b.score - a.score),
      reading: false,
      limited: null,
    });
  }
  for (const machine of machines) {
    const scan = scans[machineKey(machine)];
    const state = machineState(
      scan,
      live.machines.some((each) => each.name === machine && each.away),
    );
    const away = state.kind === "away" || state.kind === "login";
    const spaces = live.spaces
      .filter((space) => space.machine === machine)
      .map((space) => ({
        name: space.name,
        folder: spaceFolder(space, live.panes),
        made: space.folder,
        git: space.branch !== null,
        id: space.id,
      }));
    /** @type {{ folder: string, name: string, savedAt: number | null, defaultBranch: string | null, checkouts: string[], reading: boolean }[]} */
    const repos = known
      .filter((repo) => repo.machine === machine)
      .map((repo) => ({
        folder: repo.main,
        name: repo.name,
        savedAt: repo.readAt,
        defaultBranch: repo.defaultBranch,
        checkouts: [repo.main, ...repo.folders],
        reading: false,
      }));
    /** @param {string} folder */
    const listed = (folder) => repos.some((repo) => repo.checkouts.includes(folder));
    const found = scan?.status === "read" ? scan.folders.filter((folder) => !repos.some((repo) => repo.folder === folder)) : [];
    const asked = repoOf[machineKey(machine)] ?? {};
    /** @type {Map<string, string[]>} */
    const mains = new Map();
    for (const space of spaces) {
      if (space.git && !listed(space.made) && !owned.has(space.id)) {
        const main = asked[space.made] ?? space.made;
        mains.set(main, [...(mains.get(main) ?? []), space.made]);
      }
    }
    for (const folder of [...found, ...mains.keys()].sort((a, b) => repoName(a).localeCompare(repoName(b)))) {
      const made = mains.get(folder) ?? [];
      const same = repos.find((repo) => repo.folder === folder);
      if (same !== undefined) {
        same.checkouts.push(...made);
      } else {
        repos.push({
          folder,
          name: repoName(folder),
          savedAt: null,
          defaultBranch: null,
          checkouts: [folder, ...made],
          reading: made.includes(folder) && typeof asked[folder] !== "string",
        });
      }
    }
    total += repos.length;
    /** @type {RepoRow[]} */
    const rows = repos.flatMap((repo) => {
      const match = query === "" ? { score: 0, positions: [] } : fuzzyMatch(query, repo.name);
      return match === null
        ? []
        : [
            {
              kind: "repo",
              key: `repo:${JSON.stringify([machine, repo.folder])}`,
              title: repo.name,
              ...match,
              machine,
              folder: repo.folder,
              spaces: spaces.filter((space) => repo.checkouts.includes(space.made)).map((space) => space.name),
              savedAt: repo.savedAt,
              defaultBranch: repo.defaultBranch,
              current: current?.machine === machine && current.main === repo.folder,
              away,
              reading: repo.reading,
            },
          ];
    });
    if (query === "" || rows.length > 0) {
      sections.push({
        id: "machine",
        rows: query === "" ? rows : rows.sort((a, b) => b.score - a.score),
        reading: false,
        limited: null,
        machine: { name: machine, state, retry: scan?.status === "failed" },
      });
    }
  }
  const rows = sections.flatMap((section) => section.rows);
  const best =
    query === ""
      ? (rows.find((row) => row.kind === "repo" && row.current) ?? rows.find((row) => row.kind === "project" && row.current))
      : rows.reduce(
          (/** @type {import("./home.js").Row | undefined} */ top, row) => (top === undefined || row.score > top.score ? row : top),
          undefined,
        );
  return {
    sections,
    highlighted: rows.find((row) => row.key === highlight) ?? best ?? rows[0] ?? null,
    shown: rows.length,
    total,
    scope: null,
  };
}
