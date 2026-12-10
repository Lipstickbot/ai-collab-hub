// The cloudflared program, for a free Cloudflare quick tunnel (no account): the one on this computer, or the official
// release downloaded once from Cloudflare's GitHub into ~/.collab-hub/runtime, so nobody has to install it.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const exe = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";

function runtimeDir(): string {
  return join(process.env.COLLAB_HOME ?? join(homedir(), ".collab-hub"), "runtime");
}

/** Works: it answers `--version` like cloudflared does. */
function works(bin: string): boolean {
  try {
    const out = execFileSync(bin, ["--version"], { encoding: "utf8", timeout: 15_000, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    return /cloudflared version/i.test(out);
  } catch {
    return false;
  }
}

/** cloudflared already on this computer, or null. */
export function findCloudflared(): string | null {
  const candidates: string[] = [];
  for (const d of (process.env.PATH ?? "").split(delimiter)) if (d) candidates.push(join(d, exe));
  if (process.platform === "win32") {
    for (const v of ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]) {
      const d = process.env[v];
      if (d) candidates.push(join(d, "cloudflared", exe), join(d, "Cloudflare", "cloudflared", exe));
    }
  } else {
    candidates.push("/opt/homebrew/bin/cloudflared", "/usr/local/bin/cloudflared", "/usr/bin/cloudflared");
  }
  candidates.push(join(runtimeDir(), exe));
  for (const c of candidates) if (existsSync(c) && works(c)) return c;
  return null;
}

/** The release file for this computer, or null when Cloudflare doesn't publish one. */
export function cloudflaredAsset(platform = process.platform, arch = process.arch): string | null {
  const a = arch === "arm64" ? "arm64" : arch === "x64" ? "amd64" : null;
  if (!a) return null;
  if (platform === "linux") return `cloudflared-linux-${a}`;
  if (platform === "darwin") return `cloudflared-darwin-${a}.tgz`;
  if (platform === "win32") return "cloudflared-windows-amd64.exe"; // also runs on Windows on ARM
  return null;
}

/** cloudflared on this computer, downloading the official release once if needed. */
export async function ensureCloudflared(say: (m: string) => void): Promise<string> {
  const found = findCloudflared();
  if (found) return found;
  if (process.env.COLLAB_NO_DOWNLOAD === "1") throw new Error("cloudflared isn't installed");
  const asset = cloudflaredAsset();
  if (!asset) throw new Error(`no cloudflared download for ${process.platform}/${process.arch}`);
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`;
  say("Getting Cloudflare's free tunnel program (cloudflared), once…");
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`couldn't download cloudflared (${res.status} from github.com)`);
  const data = Buffer.from(await res.arrayBuffer());
  const dir = runtimeDir();
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, exe);
  const part = `${dest}.part-${process.pid}`;
  if (asset.endsWith(".tgz")) {
    const tmp = join(tmpdir(), `cloudflared-${process.pid}`);
    mkdirSync(tmp, { recursive: true });
    writeFileSync(join(tmp, "c.tgz"), data);
    execFileSync("tar", ["-xzf", join(tmp, "c.tgz"), "-C", tmp]);
    renameSync(join(tmp, "cloudflared"), part);
    rmSync(tmp, { recursive: true, force: true });
  } else {
    writeFileSync(part, data);
  }
  chmodSync(part, 0o755);
  if (!works(part)) {
    rmSync(part, { force: true });
    throw new Error("the downloaded cloudflared doesn't run on this computer");
  }
  renameSync(part, dest);
  return dest;
}
