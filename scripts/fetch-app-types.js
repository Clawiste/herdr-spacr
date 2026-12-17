import { mkdir } from "node:fs/promises";

const APP_TAG = Bun.argv[2] ?? "v0.1.21";
const FILES = ["herdr.d.ts", "gpui-kit.d.ts"];
const target = new URL("../types/app/", import.meta.url);

await mkdir(target, { recursive: true });
for (const file of FILES) {
  const url = `https://raw.githubusercontent.com/herdrdev/herdr-app/${APP_TAG}/api/released/${file}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${String(response.status)}`);
  }
  await Bun.write(new URL(file, target), response);
}
console.log(`Herdr app types ${APP_TAG} written to types/app/`);
