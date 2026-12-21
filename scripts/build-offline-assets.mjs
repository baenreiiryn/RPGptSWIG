import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { createHash } from "node:crypto";

async function walk(directory) {
  const result = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const location = join(directory, item.name);
    if (item.isDirectory()) result.push(...await walk(location));
    else result.push(location);
  }
  return result;
}
const root = join(process.cwd(), ".next", "static");
const files = (await walk(root)).filter((file) => !file.endsWith(".map")).sort();
if (!files.length) throw new Error("Build estático não encontrado.");
const assets = files.map((file) => "/_next/static/" + relative(root, file).split(sep).map(encodeURIComponent).join("/"));
assets.push("/oracle-mark.svg");
const buildId = (await readFile(".next/BUILD_ID", "utf8")).trim();
const version = createHash("sha256").update(buildId + JSON.stringify(assets)).digest("hex").slice(0, 20);
await writeFile("public/oracle-offline-assets.json", JSON.stringify({ version, assets }) + "\n");
console.log(`Oracle offline: ${assets.length} recursos de interface, versão ${version}.`);
