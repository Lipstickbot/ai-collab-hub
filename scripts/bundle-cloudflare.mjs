// Bundles the hub for Cloudflare into cloudflare/worker.mjs: one file with no dependencies, so the cloudflare/
// folder deploys by itself (the "Deploy to Cloudflare" button copies only that folder). Run by `npm run build`;
// the output is committed.
import { build } from "esbuild";
import { licenses } from "./licenses.mjs";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";

const sites = readFileSync(new URL("../extension/sites.json", import.meta.url), "utf8");
const outfile = fileURLToPath(new URL("../cloudflare/worker.mjs", import.meta.url));
const { metafile } = await build({
  metafile: true,
  entryPoints: [fileURLToPath(new URL("../src/hub/cloudflare.ts", import.meta.url))],
  outfile,
  bundle: true,
  format: "esm",
  platform: "node", // Cloudflare's runtime provides node:crypto, node:zlib, node:events (nodejs_compat)
  target: "es2022",
  external: ["node:*"],
  define: { COLLAB_SITES_JSON: JSON.stringify(JSON.stringify(JSON.parse(sites))) },
  minifyWhitespace: true,
  legalComments: "eof",
  logLevel: "warning",
});
// in the file itself: a server's update job takes only this file
writeFileSync(outfile, readFileSync(outfile, "utf8") + "/*\n" + licenses(metafile).replaceAll("*/", "* /") + "*/\n");
// what the server's own update job (cloudflare/.github/workflows/update.yml, in each user's copy) compares against
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
writeFileSync(new URL("../cloudflare/VERSION", import.meta.url), version + "\n");
