const ALLOWED = new Set([
  "MIT",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "CC-BY-4.0",
  "CC-BY-SA-4.0",
  "Python-2.0",
  "Unlicense",
  "WTFPL",
]);

/** @type {string[]} */
const refused = [];
let checked = 0;
// Only an installed package's own manifest: node_modules/<name>/ or node_modules/@<scope>/<name>/.
const OWN_MANIFEST = /^(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+\/package\.json$/;
const installed = new URL("../node_modules/", import.meta.url);
for await (const path of new Bun.Glob("**/package.json").scan({ cwd: installed.pathname })) {
  /** @type {unknown} */
  const manifest = OWN_MANIFEST.test(path) ? await Bun.file(new URL(path, installed)).json() : null;
  if (typeof manifest === "object" && manifest !== null && "name" in manifest && "version" in manifest) {
    checked += 1;
    const licence = "license" in manifest && typeof manifest.license === "string" ? manifest.license : "none stated";
    // "(MIT OR Apache-2.0)" is fine when any one of its choices is allowed; "A AND B" needs both.
    const choices = licence.replace(/^\(|\)$/g, "").split(" OR ");
    if (!choices.some((choice) => choice.split(" AND ").every((part) => ALLOWED.has(part)))) {
      refused.push(`${String(manifest.name)}@${String(manifest.version)}: ${licence}`);
    }
  }
}

if (checked === 0) {
  throw new Error("No installed packages were found; run `bun install` first.");
}
if (refused.length > 0) {
  throw new Error(`These packages have a licence that is not on the allow-list:\n${refused.join("\n")}`);
}
console.log(`${String(checked)} installed packages, all under an allowed licence.`);
