// Notifications on the screen when teammates change something, send a message or send changes for review, so
// nobody has to keep the room open to know. Shown by the running sync (collab-hub start, the AI tool's collab
// server), gathered for a few seconds into one, at most one per room even with several AI windows open.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HubEvent } from "./api.js";
import { userSettings } from "./config.js";

export function notificationsOn(): boolean {
  return !process.env.COLLAB_NO_NOTIFY && userSettings().notify !== false;
}

function run(cmd: string, args: string[], env?: Record<string, string>): Promise<boolean> {
  return new Promise((ok) => {
    try {
      const p = spawn(cmd, args, { stdio: "ignore", windowsHide: true, env: { ...process.env, ...env } });
      p.on("error", () => ok(false));
      p.on("exit", (code) => ok(code === 0));
      p.unref();
    } catch {
      ok(false);
    }
  });
}

// the text goes in environment variables, so nothing in it is ever read as a command
const WINDOWS = [
  "Add-Type -AssemblyName System.Windows.Forms, System.Drawing",
  "$n = New-Object System.Windows.Forms.NotifyIcon",
  "$n.Icon = [System.Drawing.SystemIcons]::Information",
  "$n.Visible = $true",
  "$n.ShowBalloonTip(8000, $env:COLLAB_NOTE_TITLE, $env:COLLAB_NOTE_BODY, 'Info')",
  "Start-Sleep -Seconds 9",
  "$n.Dispose()",
].join("; ");

/** Show one notification on this computer's screen. False when it can't be shown here. */
export async function desktopNotify(title: string, body: string): Promise<boolean> {
  title = title.replace(/[\r\n]+/g, " ").slice(0, 120);
  body = body.replace(/\r/g, "").slice(0, 400);
  if (process.env.COLLAB_NOTIFY_LOG) {
    // tests: written down instead of shown
    appendFileSync(process.env.COLLAB_NOTIFY_LOG, JSON.stringify({ title, body }) + "\n");
    return true;
  }
  const env = { COLLAB_NOTE_TITLE: title, COLLAB_NOTE_BODY: body };
  if (process.platform === "darwin") {
    // as arguments, not in the script or the environment: nothing in them is read as a command, and any alphabet arrives intact
    return run("osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", "--", title, body]);
  }
  if (process.platform === "win32") return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", WINDOWS], env);
  return run("notify-send", ["-a", "collab hub", title, body]);
}

const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + "…" : t);

/** What a batch of teammates' events says, in one notification. */
export function summarize(events: HubEvent[], project: string): { title: string; body: string } | null {
  if (!events.length) return null;
  const proposal = events.filter((e) => e.type === "message" && /^\[proposal #\d+\]/.test(e.text ?? ""));
  const messages = events.filter((e) => e.type === "message" && !proposal.includes(e));
  const files = [...new Set(events.filter((e) => e.type === "file_put" || e.type === "file_delete").map((e) => e.path!))];
  const joins = events.filter((e) => e.type === "join").map((e) => e.author);
  const who = [...new Set(events.map((e) => e.author))];
  const lines: string[] = [];
  for (const e of proposal.slice(-3)) lines.push(clip(e.text!.replace(/ Apply it or reject it:.*$/, ""), 160));
  for (const e of messages.slice(-3)) lines.push(`${e.author}: ${clip(e.text ?? "", 140)}`);
  if (files.length) lines.push(`${files.length === 1 ? "Changed" : `${files.length} files changed`}: ${files.slice(0, 4).join(", ")}${files.length > 4 ? ", …" : ""}`);
  if (joins.length) lines.push(`${[...new Set(joins)].join(", ")} joined`);
  if (!lines.length) return null;
  const title = proposal.length ? `Changes to review · ${project}` : `${clip(who.join(", "), 50)} · ${project}`;
  return { title, body: lines.join("\n") };
}

/**
 * Gathers teammates' events and shows them as one notification after a few quiet seconds. Several processes of the
 * same person (two AI windows, the terminal) show each event once: the last one shown is kept in a file per room.
 */
export class Notifier {
  private batch: HubEvent[] = [];
  private timer?: NodeJS.Timeout;
  private mark: string;

  constructor(private room: string, private me: string, private project: string, private waitMs = Number(process.env.COLLAB_NOTIFY_MS ?? 8000)) {
    const dir = join(process.env.COLLAB_HOME ?? join(homedir(), ".collab-hub"), "notified");
    try {
      mkdirSync(dir, { recursive: true });
    } catch {}
    this.mark = join(dir, room.replace(/[^\w-]/g, "_"));
  }

  private since = Date.now() - 2 * 60_000;

  push(e: HubEvent) {
    // what happened before this started (joining a room with a long history) is in the AI's briefing, not on the screen
    if (Date.parse(e.ts) < this.since) return;
    if (e.author === this.me || e.author === "viewer" || e.type === "chat_user" || e.type === "chat_ai") return;
    if (e.path === "PROJECT_MEMORY.md" || e.path?.startsWith(".collab/")) return;
    this.batch.push(e);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.waitMs);
    this.timer.unref?.();
  }

  async flush() {
    clearTimeout(this.timer);
    const events = this.batch;
    this.batch = [];
    if (!events.length || !notificationsOn()) return;
    let last = 0;
    try {
      last = Number(readFileSync(this.mark, "utf8")) || 0;
    } catch {}
    const fresh = events.filter((e) => e.seq > last);
    if (!fresh.length) return;
    try {
      writeFileSync(this.mark, String(Math.max(...fresh.map((e) => e.seq))));
    } catch {}
    const n = summarize(fresh, this.project);
    if (n) await desktopNotify(n.title, n.body).catch(() => false);
  }

  stop() {
    clearTimeout(this.timer);
    this.batch = [];
  }
}

/** The notifier for a synced folder, or nothing when notifications are off. */
export function notifierFor(cfg: { room: string; name: string; root: string }): Notifier | undefined {
  if (!notificationsOn()) return undefined;
  return new Notifier(cfg.room, cfg.name, cfg.root.split(/[\\/]/).filter(Boolean).pop() || "project");
}
