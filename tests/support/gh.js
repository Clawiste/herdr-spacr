import { mkdirSync, writeFileSync } from "node:fs";

/**
 * What the GitHub CLI says about pull requests, in the shape gh 2.x prints
 * as JSON (keys in its sorted order), for the unit tests to parse and for
 * the stand-in `gh` in `bin/` to serve.
 */

/** The folder that holds the stand-in `gh`; put it first on PATH. */
export const STAND_IN_GH = new URL("bin", import.meta.url).pathname;

/**
 * @typedef {object} Sample
 * @property {number} number
 * @property {string} title
 * @property {string} head  Its head branch.
 * @property {string} [author]
 * @property {string} [owner]  Its head repo's owner; the base repo's for a pull request from the repo itself.
 * @property {string | null} [repo]  Its head repo's name; null when the fork was deleted.
 * @property {boolean} [canModify]  Its fork lets the base repo's maintainers push.
 * @property {boolean} [draft]
 * @property {"APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | ""} [review]
 * @property {Record<string, unknown>[]} [checks]  Its `statusCheckRollup`.
 * @property {string} [updatedAt]
 * @property {string} [body]
 * @property {("mine" | "review")[]} [scopes]  The scopes besides "all" it is listed in.
 */

/**
 * @param {string} name
 * @param {"COMPLETED" | "IN_PROGRESS" | "QUEUED"} status
 * @param {string} conclusion  Empty while it runs.
 */
export function checkRun(name, status, conclusion) {
  return {
    __typename: "CheckRun",
    completedAt: status === "COMPLETED" ? "2026-12-15T09:58:00Z" : "0001-01-01T00:00:00Z",
    conclusion,
    detailsUrl: `https://github.com/acme/app/actions/runs/1/job/${name}`,
    name,
    startedAt: "2026-12-15T09:55:00Z",
    status,
    workflowName: "CI",
  };
}

/**
 * @param {string} context
 * @param {"SUCCESS" | "PENDING" | "FAILURE" | "ERROR" | "EXPECTED"} state
 */
export function statusContext(context, state) {
  return { __typename: "StatusContext", context, startedAt: "2026-12-15T09:55:00Z", state, targetUrl: `https://ci.example/${context}` };
}

/**
 * @param {Sample} sample
 * @param {{ owner: string, name: string }} base  The repo the pull request is for.
 * @returns {Record<string, unknown>}  What `gh pr view N --json` prints with spacr's PULL_FIELDS.
 */
export function viewed(sample, base) {
  const owner = sample.owner ?? base.owner;
  const repo = sample.repo === undefined ? base.name : sample.repo;
  return {
    author: { id: "U_kgDOAbCdEa", is_bot: false, login: sample.author ?? "lee", name: "" },
    baseRefName: "main",
    headRefName: sample.head,
    headRepository: repo === null ? null : { id: "R_kgDOAbCdEf", name: repo },
    headRepositoryOwner: { id: "U_kgDOAbCdEb", login: owner, name: "" },
    isCrossRepository: owner !== base.owner,
    maintainerCanModify: sample.canModify ?? false,
    number: sample.number,
    title: sample.title,
    url: `https://github.com/${base.owner}/${base.name}/pull/${String(sample.number)}`,
  };
}

/**
 * @param {Sample} sample
 * @param {{ owner: string, name: string }} base
 * @returns {Record<string, unknown>}  One entry of what `gh pr list --json` prints with spacr's LIST_FIELDS.
 */
export function listed(sample, base) {
  const {
    author,
    baseRefName,
    headRefName,
    headRepository,
    headRepositoryOwner,
    isCrossRepository,
    maintainerCanModify,
    number,
    title,
    url,
  } = viewed(sample, base);
  return {
    author,
    baseRefName,
    headRefName,
    headRepository,
    headRepositoryOwner,
    isCrossRepository,
    isDraft: sample.draft ?? false,
    maintainerCanModify,
    number,
    reviewDecision: sample.review ?? "",
    statusCheckRollup: sample.checks ?? [],
    title,
    updatedAt: sample.updatedAt ?? "2026-12-15T10:00:00Z",
    url,
  };
}

/**
 * Writes what the stand-in `gh` answers with into a folder.
 *
 * @param {string} folder
 * @param {object} answers
 * @param {boolean} answers.signedIn
 * @param {{ owner: string, name: string }} answers.base  The repo the pull requests are for.
 * @param {Sample[]} answers.samples  Newest first.
 * @param {string} [answers.defaultBranch]  The base repo's default branch.
 * @param {string[]} [answers.accounts]  gh's accounts, as "login state active tokenSource"; else lee alone, when signed in.
 * @param {Record<string, string>} [answers.permissions]  What each account may do in the base repo; one not named cannot see it.
 * @param {Record<string, number[]>} [answers.mine]  The pull requests each account opened, in place of the samples' "mine".
 * @param {string[]} [answers.tokenless]  Accounts whose token gh cannot give.
 * @param {boolean} [answers.old]  gh is older than 2.81, so `gh auth status` has no `--json`.
 */
export function writeGhAnswers(
  folder,
  { signedIn, base, samples, defaultBranch = "main", accounts, permissions = {}, mine = {}, tokenless = [], old = false },
) {
  mkdirSync(folder, { recursive: true });
  /** @param {string} name @param {unknown} value */
  const write = (name, value) => {
    writeFileSync(`${folder}/${name}`, `${JSON.stringify(value, null, 2)}\n`);
  };
  if (signedIn) {
    writeFileSync(`${folder}/signed-in`, "");
  }
  if (accounts !== undefined) {
    writeFileSync(`${folder}/accounts`, accounts.map((line) => `${line}\n`).join(""));
  }
  if (old) {
    writeFileSync(`${folder}/old`, "");
  }
  for (const [login, permission] of Object.entries(permissions)) {
    writeFileSync(`${folder}/permission-${login}`, `${permission}\n`);
  }
  for (const login of tokenless) {
    writeFileSync(`${folder}/tokenless-${login}`, "");
  }
  for (const [login, numbers] of Object.entries(mine)) {
    write(
      `list-mine-${login}.json`,
      samples.filter((sample) => numbers.includes(sample.number)).map((sample) => listed(sample, base)),
    );
  }
  for (const scope of /** @type {const} */ (["mine", "review"])) {
    write(
      `list-${scope}.json`,
      samples.filter((sample) => sample.scopes?.includes(scope) === true).map((sample) => listed(sample, base)),
    );
  }
  write(
    "list-all.json",
    samples.map((sample) => listed(sample, base)),
  );
  for (const sample of samples) {
    write(`view-${String(sample.number)}.json`, viewed(sample, base));
    write(`details-${String(sample.number)}.json`, { body: sample.body ?? "", statusCheckRollup: sample.checks ?? [] });
  }
  write("repo.json", { defaultBranchRef: { name: defaultBranch } });
}
