// Bundles the CLI with its dependencies into plugin/lib/, so the Claude Code plugin and the Gemini CLI extension
// work straight from a git checkout, without `npm install`. Run by `npm run build`; the output is committed.
import { build } from "esbuild";
import { licenses } from "./licenses.mjs";
import { fileURLToPath } from "node:url";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const out = new URL("../plugin/lib/", import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const { metafile } = await build({
  metafile: true,
  entryPoints: { cli: fileURLToPath(new URL("../src/cli.ts", import.meta.url)) },
  outdir: fileURLToPath(out),
  bundle: true,
  splitting: true, // the hub (and node:sqlite) loads only when a hub is started
  format: "esm",
  platform: "node",
  target: "node22",
  outExtension: { ".js": ".mjs" },
  chunkNames: "chunks/[name]-[hash]",
  external: ["node:*"],
  minifyWhitespace: true,
  legalComments: "linked",
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
copyFileSync(new URL("../extension/sites.json", import.meta.url), new URL("sites.json", out));
writeFileSync(new URL("THIRD_PARTY_LICENSES.txt", out), licenses(metafile));
copyFileSync(new URL("../LICENSE", import.meta.url), new URL("../plugin/LICENSE", import.meta.url));

// the list the self-update checks a download against: every file of this build with its SHA-256
const { createHash } = await import("node:crypto");
const { readdirSync } = await import("node:fs");
const files = {};
const { join, relative, sep } = await import("node:path");
const outDir = fileURLToPath(out);
for (const e of readdirSync(outDir, { recursive: true, withFileTypes: true })) {
  if (!e.isFile()) continue;
  const full = join(e.parentPath ?? e.path, e.name);
  const rel = relative(outDir, full).split(sep).join("/");
  if (rel === "files.json") continue;
  files[rel] = createHash("sha256").update(readFileSync(full)).digest("hex");
}
const pkgVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
writeFileSync(new URL("files.json", out), JSON.stringify({ version: pkgVersion, files: Object.fromEntries(Object.entries(files).sort()) }, null, 2) + "\n");

// keep the plugin's and the extension's version in step with the package
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
for (const f of ["../plugin/.claude-plugin/plugin.json", "../plugin/plugin.json", "../.antigravity-plugin/plugin.json", "../gemini-extension.json", "../extension/manifest.json"]) {
  const url = new URL(f, import.meta.url);
  const j = JSON.parse(readFileSync(url, "utf8"));
  if (j.version !== version) writeFileSync(url, JSON.stringify({ ...j, version }, null, 2) + "\n");
}
