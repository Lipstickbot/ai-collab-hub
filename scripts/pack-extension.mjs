// Packs the browser extension into dist-release/ai-collab-hub-extension.zip, for a GitHub release
// (people unzip it and pick the folder in chrome://extensions > Load unpacked).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipFiles } from "../dist/zip.js";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const src = join(root, "extension");
const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else files.push({ path: "ai-collab-hub-extension/" + relative(src, p).split(sep).join("/"), content: readFileSync(p), mtime: statSync(p).mtime });
  }
};
walk(src);
mkdirSync(join(root, "dist-release"), { recursive: true });
const out = join(root, "dist-release", "ai-collab-hub-extension.zip");
writeFileSync(out, zipFiles(files));
console.log(`${out} (${files.length} files)`);
