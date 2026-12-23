// Packs the Gemini CLI extension for a GitHub release: dist-release/<platform>.ai-collab-hub.tar.gz for darwin, linux
// and win32. `gemini extensions install https://github.com/...` takes the release asset named for its own platform; with
// a single other asset in the release (the browser extension's zip) it would take that one and fail. The three archives
// are the same: the extension runs anywhere (plugin/bin has the macOS/Linux launcher and the Windows one).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const parts = ["gemini-extension.json", ".antigravity-plugin", "mcp_config.json", "hooks.json", "commands", "hooks", "plugin", "LICENSE", "README.md"].filter((p) => existsSync(join(root, p)));
const out = join(root, "dist-release");
mkdirSync(out, { recursive: true });
for (const platform of ["darwin", "linux", "win32"]) {
  // relative paths, run from the repository: a Windows tar can take "C:\..." for a remote host
  const file = `dist-release/${platform}.ai-collab-hub.tar.gz`;
  execFileSync("tar", ["-czf", file, "--exclude=.DS_Store", ...parts], { cwd: root, stdio: "inherit" });
  console.log(join(root, file));
}
