// Bundles the hub for Cloudflare into cloudflare/worker.mjs: one file with no dependencies, so the cloudflare/
// folder deploys by itself (the "Deploy to Cloudflare" button copies only that folder). Run by `npm run build`;
// the output is committed.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const sites = readFileSync(new URL("../extension/sites.json", import.meta.url), "utf8");
await build({
  entryPoints: [new URL("../src/hub/cloudflare.ts", import.meta.url).pathname],
  outfile: new URL("../cloudflare/worker.mjs", import.meta.url).pathname,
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
