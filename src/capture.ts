// Automatic chat sharing and context injection for AI tools that support hooks:
//   Claude Code  (hooks: SessionStart / UserPromptSubmit / Stop, reads the session transcript)
//   Gemini CLI   (hooks: SessionStart / BeforeAgent / AfterAgent)
//   Cursor       (hooks: beforeSubmitPrompt / afterAgentResponse)
//   Codex CLI    (notify program, called after every turn)
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChatEntry } from "./api.js";
import { HubClient } from "./client.js";
import { findProjectRoot, loadConfig, rememberRendezvous, type ProjectConfig } from "./config.js";
import { buildContext } from "./context.js";
import { isPrivate } from "./redact.js";

export type CaptureSource = "claude-code" | "gemini" | "cursor" | "codex";

/** Text to put in the model's context: the project memory (optional) and teammates' new activity. */
export async function roomContext(cfg: ProjectConfig, opts: { memory: boolean }): Promise<string> {
  const api = new HubClient(cfg);
  if (!cfg.rendezvous) cfg.rendezvous = (await rememberRendezvous(cfg.root, api)) ?? undefined;
  const r = await buildContext(api, { reader: `${cfg.name}:agent`, memory: opts.memory ? "always" : "fresh", audience: "agent" });
  const { conflictReminder } = await import("./conflicts.js");
  return r.text + (await conflictReminder(cfg.root).catch(() => ""));
}

export async function shareEntries(cfg: ProjectConfig, client: string, entries: ChatEntry[]) {
  if (!cfg.shareChat || !entries.length) return;
  await new HubClient({ ...cfg, client }).logChat(entries);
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
          await shareEntries(cfg, "gemini-cli", [
            ...(prompt.trim() ? [{ role: "user" as const, text: prompt }] : []),
            ...(answer.trim() ? [{ role: "ai" as const, text: answer }] : []),
          ]);
        }
        return "{}";
      }
      if (event === "SessionStart" || event === "BeforeAgent") {
        const ctx = await roomContext(cfg, { memory: event === "SessionStart" });
        return JSON.stringify(ctx ? { hookSpecificOutput: { hookEventName: event, additionalContext: ctx } } : {});
      }
      return "{}";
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
        if (!priv) await shareEntries(cfg, "cursor", [{ role: "user", text: prompt }]);
      } else if (event === "afterAgentResponse" || event === "stop") {
        const answer = String(input?.text ?? input?.response ?? input?.agent_response ?? "");
        if (answer.trim() && !(await isMarkedPrivate(cfg.root, conv))) await shareEntries(cfg, "cursor", [{ role: "ai", text: answer }]);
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
      await shareEntries(cfg, "codex", [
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
        await shareEntries(cfg, "claude-code", await takeNewEntries(cfg.root, transcript));
      }
      if (event === "Stop") {
        // personal autopilot: go on with the next task from the room's board instead of waiting for the user
        const { autopilotContinue } = await import("./autopilot.js");
        const reason = await autopilotContinue(cfg).catch(() => null);
        return reason ? JSON.stringify({ decision: "block", reason }) : "";
      }
      if (event === "SessionEnd") return "";
      return roomContext(cfg, { memory: event === "SessionStart" });
    }
  }
}
