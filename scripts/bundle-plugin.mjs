// Bundles the CLI with its dependencies into plugin/lib/, so the Claude Code plugin and the Gemini CLI extension
// work straight from a git checkout, without `npm install`. Run by `npm run build`; the output is committed.
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const out = new URL("../plugin/lib/", import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: { cli: new URL("../src/cli.ts", import.meta.url).pathname },
  outdir: out.pathname,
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

// keep the plugin's and the extension's version in step with the package
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
for (const f of ["../plugin/.claude-plugin/plugin.json", "../gemini-extension.json", "../extension/manifest.json"]) {
  const url = new URL(f, import.meta.url);
  const j = JSON.parse(readFileSync(url, "utf8"));
  if (j.version !== version) writeFileSync(url, JSON.stringify({ ...j, version }, null, 2) + "\n");
}
