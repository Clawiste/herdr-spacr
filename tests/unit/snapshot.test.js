import { expect, test } from "bun:test";
import { parseProjects, parseSnapshot, savedKey, savedRepos, storedProjects, storedSnapshot } from "../../mods/spacr/core/snapshot.js";
import { GITHUB_REPO, NOW, PULLS, REPO, branch, pull } from "../support/samples.js";

/** @type {import("../../mods/spacr/core/snapshot.js").Snapshot} */
const SNAPSHOT = { repo: REPO, readAt: 1000, fetchedAt: null, branchRows: 5, pullRows: 5, pullScope: "auto", pulls: null };

test("a stored snapshot reads back as it was saved", () => {
  const { text } = storedSnapshot(SNAPSHOT, null);
  expect(parseSnapshot(text)).toEqual(SNAPSHOT);
});

test("a snapshot keeps the repo's GitHub repo, what its branches follow, and its pull requests or why they are off", () => {
  const tracked = {
    ...GITHUB_REPO,
    branches: [...GITHUB_REPO.branches, { ...branch("offline", 50), tracking: { remote: "origin", merge: "refs/pull/401/head" } }],
  };
  /** @type {import("../../mods/spacr/core/snapshot.js").Snapshot} */
  const withPulls = { ...SNAPSHOT, repo: tracked, pullRows: 3, pullScope: "review", pulls: PULLS };
  /** @type {import("../../mods/spacr/core/snapshot.js").Snapshot[]} */
  const snapshots = [
    withPulls,
    { ...SNAPSHOT, pulls: { status: "off", off: { reason: "not-github" }, readAt: NOW } },
    { ...SNAPSHOT, pulls: { status: "off", off: { reason: "missing", machine: "nas" }, readAt: NOW } },
    { ...SNAPSHOT, pulls: { status: "off", off: { reason: "signed-out", machine: null, code: 1 }, readAt: NOW } },
    { ...SNAPSHOT, pulls: { status: "off", off: { reason: "signed-out", machine: "nas", code: null }, readAt: NOW } },
  ];
  for (const snapshot of snapshots) {
    expect(parseSnapshot(storedSnapshot(snapshot, null).text)).toEqual(snapshot);
  }
  const { text } = storedSnapshot(withPulls, null);
  expect(parseSnapshot(text.replace('"checks":"failed"', '"checks":"broken"'))).toBeNull();
  expect(parseSnapshot(text.replace('"ssh":true', '"ssh":"yes"'))).toBeNull();
});

test("a snapshot remembers the account gh read the pull requests as, and one without an account is not this version's", () => {
  /** @type {import("../../mods/spacr/core/snapshot.js").Snapshot} */
  const asKim = { ...SNAPSHOT, repo: GITHUB_REPO, pulls: { ...PULLS, account: "kim" } };
  const { text } = storedSnapshot(asKim, null);
  expect(parseSnapshot(text)).toEqual(asKim);
  expect(parseSnapshot(text.replace('"account":"kim",', ""))).toBeNull();
  expect(parseSnapshot(text.replace('"account":"kim"', '"account":7'))).toBeNull();
});

test("a snapshot is found from any folder inside any of the repo's checkouts, on the same machine only", () => {
  const { key, indexText } = storedSnapshot(SNAPSHOT, null);
  expect(savedKey(indexText, null, "/code/app/web")).toBe(key);
  expect(savedKey(indexText, null, "/w/app/feat-export")).toBe(key);
  expect(savedKey(indexText, null, "/code/application")).toBeNull();
  expect(savedKey(indexText, "nas", "/code/app")).toBeNull();
  expect(savedKey(null, null, "/code/app")).toBeNull();
});

test("a repo checked out inside another repo's folder wins for the folders inside it", () => {
  const inner = {
    ...REPO,
    main: "/code/app/vendor/lib",
    name: "lib",
    checkouts: [{ path: "/code/app/vendor/lib", branch: "main", missing: false, locked: null }],
  };
  const first = storedSnapshot(SNAPSHOT, null);
  const second = storedSnapshot({ ...SNAPSHOT, repo: inner }, first.indexText);
  expect(savedKey(second.indexText, null, "/code/app/vendor/lib/src")).toBe(second.key);
  expect(savedKey(second.indexText, null, "/code/app/vendor")).toBe(first.key);
});

test("what is not a snapshot of this version reads as none", () => {
  for (const text of [
    null,
    "",
    "{ nope",
    "[]",
    JSON.stringify({ version: 3, ...SNAPSHOT }),
    JSON.stringify({ version: 5, ...SNAPSHOT }),
    JSON.stringify({ version: 4, repo: { main: 3 } }),
  ]) {
    expect(parseSnapshot(text)).toBeNull();
  }
  expect(savedKey("{ nope", null, "/code/app")).toBeNull();
  expect(savedKey(JSON.stringify({ version: 4, repos: [3, { key: 1 }] }), null, "/code/app")).toBeNull();
});

test("saving again moves the repo to the front, and the twenty-first repo falls off the end", () => {
  let indexText = storedSnapshot(SNAPSHOT, null).indexText;
  /** @type {string[]} */
  let dropped = [];
  for (let index = 0; index < 20; index += 1) {
    ({ indexText, dropped } = storedSnapshot(
      { ...SNAPSHOT, repo: { ...REPO, main: `/code/other-${String(index)}`, checkouts: [] } },
      indexText,
    ));
  }
  expect(dropped).toEqual([storedSnapshot(SNAPSHOT, null).key]);
  expect(savedKey(indexText, null, "/code/app")).toBeNull();
  const again = storedSnapshot(SNAPSHOT, indexText);
  expect(again.dropped).toHaveLength(1);
  expect(savedKey(again.indexText, null, "/code/app")).toBe(again.key);
});

test("saving over an index of another version drops that version's snapshots, which this one cannot read", () => {
  const { key } = storedSnapshot(SNAPSHOT, null);
  const other = 'repo:[null,"/code/other"]';
  const older = JSON.stringify({
    version: 1,
    repos: [
      { key: other, machine: null, folders: ["/code/other"] },
      { key, machine: null, folders: ["/code/app"] },
    ],
  });
  const saved = storedSnapshot(SNAPSHOT, older);
  expect(saved.dropped).toEqual([other]);
  expect(savedKey(saved.indexText, null, "/code/app")).toBe(key);
  expect(savedKey(saved.indexText, null, "/code/other")).toBeNull();
  expect(savedKey(older, null, "/code/other")).toBeNull();
});

test("a repo with hundreds of pull requests keeps the newest 100 of each scope, and says the list was cut", () => {
  const many = Array.from({ length: 150 }, (_unused, index) => pull(1000 - index, `Change ${String(index)}`, `topic-${String(index)}`));
  const numbers = many.map(({ number }) => number);
  /** @type {import("../../mods/spacr/core/github.js").Pulls} */
  const pulls = {
    status: "on",
    via: null,
    account: null,
    lists: { mine: { numbers: numbers.slice(0, 3), full: false }, review: { numbers: [], full: false }, all: { numbers, full: false } },
    pulls: many,
    readAt: NOW,
  };
  const kept = parseSnapshot(storedSnapshot({ ...SNAPSHOT, repo: GITHUB_REPO, pulls }, null).text)?.pulls;
  expect(kept).toMatchObject({
    lists: { mine: { numbers: numbers.slice(0, 3), full: false }, all: { numbers: numbers.slice(0, 100), full: true } },
  });
  expect(kept?.status === "on" ? kept.pulls.map(({ number }) => number) : []).toEqual(numbers.slice(0, 100));
});

test("a repo with thousands of branches keeps the checked-out ones and the newest 200 others", () => {
  const many = {
    ...REPO,
    branches: [...REPO.branches, ...Array.from({ length: 300 }, (_unused, index) => branch(`topic-${String(index)}`, 1000 + index))],
  };
  const kept = parseSnapshot(storedSnapshot({ ...SNAPSHOT, repo: many }, null).text)?.repo.branches.map(({ name }) => name) ?? [];
  expect(kept).toHaveLength(203);
  for (const name of ["main", "feat/export", "old", "topic-299", "topic-100"]) {
    expect(kept).toContain(name);
  }
  expect(kept).not.toContain("topic-99");
  expect(kept).not.toContain("fix/login");
});

test("the repos with a saved list come back newest first from the list alone, each with its machine, folders and when it was read", () => {
  const far = { ...REPO, machine: "far", main: "/srv/api", name: "api", defaultBranch: null, checkouts: [] };
  const first = storedSnapshot(SNAPSHOT, null);
  const second = storedSnapshot({ ...SNAPSHOT, repo: far, readAt: 2000 }, first.indexText);
  expect(savedRepos(second.indexText)).toEqual([
    { machine: "far", main: "/srv/api", name: "api", defaultBranch: null, readAt: 2000, folders: [] },
    {
      machine: null,
      main: "/code/app",
      name: "app",
      defaultBranch: "main",
      readAt: 1000,
      folders: ["/code/app", "/w/app/feat-export", "/w/app/old"],
    },
  ]);
  expect(savedRepos(null)).toEqual([]);
  expect(savedRepos(second.indexText.replace('"version":4', '"version":3'))).toEqual([]);
});

test("the projects read back as they were saved; none are stored as no key, and another version's read as none", () => {
  /** @type {import("../../mods/spacr/core/snapshot.js").SavedProject[]} */
  const projects = [
    { name: "Setup", folder: "~", machine: null, description: null, layout: "default" },
    { name: "Notes", folder: "/srv/notes", machine: "nas", description: "What I write down", layout: "write" },
  ];
  const text = storedProjects(projects);
  expect(parseProjects(text)).toEqual(projects);
  expect(storedProjects([])).toBeNull();
  expect(parseProjects(null)).toEqual([]);
  expect(parseProjects(text?.replace('"version":4', '"version":3') ?? null)).toEqual([]);
  expect(parseProjects("{")).toEqual([]);
  expect(parseProjects(JSON.stringify({ version: 4, projects: [{ name: "Setup" }, ...projects] }))).toEqual(projects);
});
