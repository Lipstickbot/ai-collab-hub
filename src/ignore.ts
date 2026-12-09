// Minimal .gitignore-style matcher: comments, negation (!), dir-only (trailing /),
// anchored (leading or inner /), and * ** ? globs.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Never synced, whatever the ignore files say. `.env*` is here because it usually holds secrets. */
export const DEFAULT_IGNORES = [
  ".git/", ".collab/", "node_modules/", ".DS_Store", "Thumbs.db",
  ".env", ".env.*", "*.pem", "*.key", "*.conflict-*",
  // per-computer AI tool settings written by `collab-hub setup` (they hold local paths and personal choices)
  "/.mcp.json", ".claude/settings.local.json", ".gemini/settings.json", ".cursor/mcp.json", ".cursor/hooks.json",
];

interface Rule { re: RegExp; negate: boolean; dirOnly: boolean }

function globToRegex(glob: string, anchored: boolean): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(anchored ? `^${re}$` : `(?:^|/)${re}$`);
}

export class Ignore {
  private rules: Rule[] = [];

  constructor(patterns: string[] = []) {
    this.add([...DEFAULT_IGNORES, ...patterns]);
  }

  static forFolder(root: string): Ignore {
    const extra: string[] = [];
    for (const f of [".gitignore", ".collabignore"]) {
      try {
        extra.push(...readFileSync(join(root, f), "utf8").split(/\r?\n/));
      } catch { /* no such file */ }
    }
    const ig = new Ignore(extra);
    ig.add(DEFAULT_IGNORES); // re-apply so a "!" in a project file can't un-ignore secrets or .git
    return ig;
  }

  add(patterns: string[]) {
    for (let p of patterns) {
      p = p.trim();
      if (!p || p.startsWith("#")) continue;
      const negate = p.startsWith("!");
      if (negate) p = p.slice(1);
      const dirOnly = p.endsWith("/");
      if (dirOnly) p = p.slice(0, -1);
      const anchored = p.includes("/");
      if (p.startsWith("/")) p = p.slice(1);
      this.rules.push({ re: globToRegex(p, anchored), negate, dirOnly });
    }
  }

  /** `path` is relative, forward slashes. A path is ignored if it or any parent directory is. */
  ignores(path: string): boolean {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const isDir = i < parts.length;
      if (this.test(parts.slice(0, i).join("/"), isDir)) return true;
    }
    return false;
  }

  private test(p: string, isDir: boolean): boolean {
    let ignored = false;
    for (const r of this.rules) {
      if (r.dirOnly && !isDir) continue;
      if (r.re.test(p)) ignored = !r.negate;
    }
    return ignored;
  }
}
