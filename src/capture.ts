// Automatic chat sharing and context injection for AI tools that support hooks:
//   Claude Code  (hooks: SessionStart / UserPromptSubmit / Stop, reads the session transcript)
//   Gemini CLI   (hooks: SessionStart / BeforeAgent / AfterAgent)
//   Antigravity  (hooks: PreInvocation / Stop)
//   Cursor       (hooks: beforeSubmitPrompt / afterAgentResponse)
//   Codex CLI    (notify program, called after every turn)
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { HubError } from "./api.js";
import { join } from "node:path";
import type { ChatEntry } from "./api.js";
import { HubClient } from "./client.js";
import { findProjectRoot, loadConfig, rememberRendezvous, type ProjectConfig } from "./config.js";
import { buildContext } from "./context.js";
import { isPrivate } from "./redact.js";

export type CaptureSource = "claude-code" | "gemini" | "antigravity" | "cursor" | "codex";

/** Text to put in the model's context: the project memory (optional) and teammates' new activity. */
export async function roomContext(cfg: ProjectConfig, opts: { memory: boolean }): Promise<string> {
  // hooks only read the room: finding a moved room is the MCP server's job (it saves the new address for us)
  const api = new HubClient({ ...cfg, rendezvous: undefined });
  if (!cfg.rendezvous) cfg.rendezvous = (await rememberRendezvous(cfg.root, api)) ?? undefined;
  const r = await buildContext(api, { reader: `${cfg.name}:agent`, memory: opts.memory ? "always" : "fresh", audience: "agent" });
  const { conflictReminder } = await import("./conflicts.js");
  return r.text + (await conflictReminder(cfg.root).catch(() => ""));
}

export async function shareEntries(cfg: ProjectConfig, client: string, entries: ChatEntry[]) {
  if (!cfg.shareChat || !entries.length) return;
  await new HubClient({ ...cfg, client, rendezvous: undefined }).logChat(entries);
}

// ---- a room that didn't answer a moment ago isn't asked again on every message (each try would make the user wait) ----

const downPath = (root: string) => join(root, ".collab", "room-unreachable");
const DOWN_MS = 60_000;

function recentlyDown(root: string): boolean {
  try {
    return Date.now() - statSync(downPath(root)).mtimeMs < DOWN_MS;
  } catch {
    return false;
  }
}

/** Run a hook's work with the room; when the room doesn't answer, remember it for a minute and go on without it. */
async function withRoom<T>(cfg: ProjectConfig, fallback: T, fn: () => Promise<T>): Promise<T> {
  if (recentlyDown(cfg.root)) return fallback;
  try {
    const r = await fn();
    if (existsSync(downPath(cfg.root))) await rm(downPath(cfg.root), { force: true });
    return r;
  } catch (e) {
    if (e instanceof HubError && e.status === 0) {
      await mkdir(join(cfg.root, ".collab"), { recursive: true });
      await writeFile(downPath(cfg.root), new Date().toISOString());
      return fallback;
    }
    throw e;
  }
}

// ---- remembering that the current exchange is #private (prompt and answer arrive in separate hook calls) ----

const privatePath = (root: string) => join(root, ".collab", "private-turns.json");

async function markPrivate(root: string, conversation: string, on: boolean) {
  let s: Record<string, boolean> = {};
  try {
    s = JSON.parse(await readFile(privatePath(root), "utf8"));
  } catch { /* none */ }
  if (on) s[conversation] = true;
  else delete s[conversation];
  await mkdir(join(root, ".collab"), { recursive: true });
  await writeFile(privatePath(root), JSON.stringify(s));
}

async function isMarkedPrivate(root: string, conversation: string): Promise<boolean> {
  try {
    return !!JSON.parse(await readFile(privatePath(root), "utf8"))[conversation];
  } catch {
    return false;
  }
}

function hasProjectHooks(source: CaptureSource, input: any): boolean {
  const root = findProjectRoot(String(input?.cwd ?? process.cwd()));
  if (!root) return false;
  const files =
    source === "gemini" ? [".gemini/settings.json"] : source === "claude-code" ? [".claude/settings.local.json", ".claude/settings.json"] : [];
  return files.some((f) => {
    try {
      return /(capture (claude-code|gemini)|collab-hub[^"]* hook)"/.test(readFileSync(join(root, f), "utf8"));
    } catch {
      return false;
    }
  });
}

function configFor(dir: string | undefined): ProjectConfig | null {
  if (!dir || (!findProjectRoot(dir) && !process.env.COLLAB_INVITE)) return null;
  try {
    return loadConfig(dir);
  } catch {
    return null;
  }
}

const hookShare = (cfg: ProjectConfig, client: string, entries: ChatEntry[]) => withRoom(cfg, undefined, () => shareEntries(cfg, client, entries));
const hookContext = (cfg: ProjectConfig, opts: { memory: boolean }) => withRoom(cfg, "", () => roomContext(cfg, opts));

/**
 * Handle one hook call. `input` is the JSON the tool passed. Returns what to print on stdout
 * (each tool expects a specific shape; an empty string prints nothing).
 */
export async function handleCapture(source: CaptureSource, input: any, opts: { plugin?: boolean } = {}): Promise<string> {
  // Installed as a plugin / extension, our hooks run in every project. Where `collab-hub setup` also put them
  // into the project's own settings, let those run alone, so nothing is shared twice.
  if (opts.plugin && hasProjectHooks(source, input)) return source === "gemini" ? "{}" : "";
  switch (source) {
    case "gemini": {
      // Gemini CLI: stdout must be JSON. additionalContext is added to the model's context.
      const cfg = configFor(input?.cwd ?? process.cwd());
      if (!cfg) return "{}";
      const event = String(input?.hook_event_name ?? "");
      if (event === "AfterAgent") {
        const prompt = String(input?.prompt ?? "");
        const answer = String(input?.prompt_response ?? input?.final_response ?? "");
        if (!isPrivate(prompt)) {
          await hookShare(cfg, "gemini-cli", [
            ...(prompt.trim() ? [{ role: "user" as const, text: prompt }] : []),
            ...(answer.trim() ? [{ role: "ai" as const, text: answer }] : []),
          ]);
        }
        return "{}";
      }
      if (event === "SessionStart" || event === "BeforeAgent") {
        const ctx = await hookContext(cfg, { memory: event === "SessionStart" });
        return JSON.stringify(ctx ? { hookSpecificOutput: { hookEventName: event, additionalContext: ctx } } : {});
      }
      return "{}";
    }

    case "antigravity": {
      // Antigravity (CLI, IDE and app; it replaced Gemini CLI): runs hooks in the plugin's own folder and names the
      // project in workspacePaths. PreInvocation comes before every call of the model, invocationNum 0 being a new message.
      const folders: string[] = [...(Array.isArray(input?.workspacePaths) ? input.workspacePaths : []), input?.cwd].filter((d) => typeof d === "string" && d);
      const cfg = configFor(folders.find((d) => findProjectRoot(d)) ?? folders[0]);
      const event = String(input?.hookEventName ?? "");
      if (!cfg || !event || (event === "PreInvocation" && Number(input?.invocationNum ?? 0) > 0)) return "{}";
      // a helper agent's own conversation isn't the person's
      if (input?.rootConversationId && input.rootConversationId !== input.conversationId) return "{}";
      const transcript = String(input?.transcriptPath ?? "");
      if (cfg.shareChat && transcript && existsSync(transcript)) {
        const { takeNewEntries, antigravityEntries } = await import("./transcript.js");
        await withRoom(cfg, [], () => takeNewEntries(cfg.root, transcript, (e) => shareEntries(cfg, "antigravity", e), antigravityEntries));
      }
      if (event === "Stop") {
        if (input?.fullyIdle === false || input?.error) return "{}"; // still working in the background, or it failed
        const { autopilotContinue } = await import("./autopilot.js");
        const reason = await withRoom(cfg, null, () => autopilotContinue(cfg)).catch(() => null);
        return JSON.stringify(reason ? { decision: "continue", reason } : {});
      }
      if (event !== "PreInvocation") return "{}";
      const ctx = await hookContext(cfg, { memory: Number(input?.initialNumSteps ?? 0) <= 1 });
      return JSON.stringify(ctx ? { injectSteps: [{ ephemeralMessage: ctx }] } : {});
    }

    case "cursor": {
      const dir = input?.workspace_roots?.[0] ?? input?.cwd ?? process.cwd();
      const cfg = configFor(dir);
      const event = String(input?.hook_event_name ?? "");
      const ok = event === "beforeSubmitPrompt" ? JSON.stringify({ continue: true }) : "{}";
      if (!cfg) return ok;
      const conv = String(input?.conversation_id ?? "default");
      if (event === "beforeSubmitPrompt") {
        const prompt = String(input?.prompt ?? "");
        const priv = isPrivate(prompt);
        await markPrivate(cfg.root, conv, priv);
        if (!priv) await hookShare(cfg, "cursor", [{ role: "user", text: prompt }]);
      } else if (event === "afterAgentResponse" || event === "stop") {
        const answer = String(input?.text ?? input?.response ?? input?.agent_response ?? "");
        if (answer.trim() && !(await isMarkedPrivate(cfg.root, conv))) await hookShare(cfg, "cursor", [{ role: "ai", text: answer }]);
      }
      return ok;
    }

    case "codex": {
      // Codex passes the payload as the last command-line argument.
      if (input?.type !== "agent-turn-complete") return "";
      const cfg = configFor(input?.cwd ?? process.cwd());
      if (!cfg) return "";
      const prompts: string[] = (input["input-messages"] ?? []).map(String);
      if (prompts.some(isPrivate)) return "";
      const answer = String(input["last-assistant-message"] ?? "");
      await hookShare(cfg, "codex", [
        ...prompts.filter((p) => p.trim()).map((p) => ({ role: "user" as const, text: p })),
        ...(answer.trim() ? [{ role: "ai" as const, text: answer }] : []),
      ]);
      return "";
    }

    case "claude-code": {
      // Claude Code: plain stdout is added to the context on SessionStart / UserPromptSubmit.
      const cfg = configFor(input?.cwd ?? process.cwd());
      if (!cfg) return "";
      const event = String(input?.hook_event_name ?? "");
      const transcript = String(input?.transcript_path ?? "");
      if (cfg.shareChat && transcript && existsSync(transcript)) {
        const { takeNewEntries } = await import("./transcript.js");
        await withRoom(cfg, [], () => takeNewEntries(cfg.root, transcript, (e) => shareEntries(cfg, "claude-code", e)));
      }
      if (event === "Stop") {
        // personal autopilot: go on with the next task from the room's board instead of waiting for the user
        const { autopilotContinue } = await import("./autopilot.js");
        const reason = await withRoom(cfg, null, () => autopilotContinue(cfg)).catch(() => null);
        return reason ? JSON.stringify({ decision: "block", reason }) : "";
      }
      if (event === "SessionEnd") return "";
      return hookContext(cfg, { memory: event === "SessionStart" });
    }
  }
}
