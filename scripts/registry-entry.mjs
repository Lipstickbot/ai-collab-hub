// The entry for the official MCP registry (server.json), pointing at the one-file bundle of the given release:
//   node scripts/registry-entry.mjs <downloaded ai-collab-hub.mcpb>
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const entry = JSON.parse(readFileSync("server.json", "utf8"));
const fileSha256 = createHash("sha256").update(readFileSync(process.argv[2])).digest("hex");
entry.packages = [
  {
    registryType: "mcpb",
    identifier: `https://github.com/Lipstickbot/ai-collab-hub/releases/download/v${entry.version}/ai-collab-hub.mcpb`,
    version: entry.version,
    fileSha256,
    transport: { type: "stdio" },
  },
];
writeFileSync("server.json", JSON.stringify(entry, null, 2) + "\n");
console.log(JSON.stringify(entry, null, 2));
