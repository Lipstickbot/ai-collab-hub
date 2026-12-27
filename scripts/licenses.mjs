// The licenses of the libraries inside a bundle: MIT, ISC and BSD ask for their text to travel with every copy.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** `metafile`: esbuild's list of what went into the bundle. Fails when a library comes without a license text. */
export function licenses(metafile) {
  const found = new Map();
  for (const input of Object.keys(metafile.inputs)) {
    if (!input.includes("node_modules/")) continue;
    // up from the file to the package it belongs to (some packages have nested, nameless package.json files)
    let dir = dirname(input), pkg;
    for (; ; dir = dirname(dir)) {
      const p = join(dir, "package.json");
      if (existsSync(p) && (pkg = JSON.parse(readFileSync(p, "utf8"))).name && pkg.version) break;
      if (dirname(dir) === dir) throw new Error(`no package found for ${input}`);
    }
    const id = `${pkg.name} ${pkg.version}`;
    if (found.has(id)) continue;
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
    if (!file) throw new Error(`${id} has no license file: add its text before shipping it`);
    found.set(id, `${id} (${pkg.license})\n\n${readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n").trim()}\n`);
  }
  const line = "-".repeat(80) + "\n";
  return "ai-collab-hub is MIT licensed. It includes these open-source libraries:\n\n" +
    [...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, t]) => line + t).join("\n");
}
