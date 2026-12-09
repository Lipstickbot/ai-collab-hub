// Runs the REAL Claude Code CLI (headless, `claude -p`) in a project joined to a room, with our hooks and MCP
// server installed by `collab-hub setup claude-code`. The model is replaced by a small local server that
// speaks the Messages API and plays a fixed script, so the test needs no API key and is deterministic.
// It records what Claude Code sends, which shows whether the room context reached the model.
// Skipped when the `claude` command isn't installed. Run with: npm run test:real
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom } from "../src/client.js";
import { saveConfig } from "../src/config.js";

let claudeBin: string | null = null;
try {
  claudeBin = execFileSync("which", ["claude"], { encoding: "utf8" }).trim() || null;
} catch { /* not installed */ }

const CLI = join(import.meta.dirname, "..", "dist", "cli.js");
let tmp: string, hub: Awaited<ReturnType<typeof startHub>>, room: { id: string; key: string };
let bob: HubClient, model: Server, modelUrl: string;
const requests: any[] = [];

/** A fake Messages API: tool call to collab_status for the main prompt, then a final answer. */
function startFakeModel(): Promise<void> {
  model = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (!req.url?.startsWith("/v1/messages") || req.method !== "POST") {
      res.writeHead(404).end("{}");
      return;
    }
    const r = JSON.parse(body || "{}");
    requests.push(r);
    const msgs = r.messages ?? [];
    // tool results anywhere in the conversation (Claude Code may add other messages after them)
    const results = msgs.flatMap((m: any) => (Array.isArray(m.content) ? m.content : []).filter((b: any) => b.type === "tool_result"));
    const resultFor = (id: string) => results.find((b: any) => b.tool_use_id === id);
    const toolNames = (r.tools ?? []).map((t: any) => t.name);
    const whole = JSON.stringify(r);
    let content: any[];
    if (resultFor("toolu_status")) {
      // step 3: answer using the tool result
      const out = JSON.stringify(resultFor("toolu_status").content);
      content = [{ type: "text", text: `Checked the room. Status: ${out.includes("you are") ? "connected" : "unknown"}. All good.` }];
    } else if (toolNames.includes("mcp__collab__collab_status") || (resultFor("toolu_search") && whole.includes("mcp__collab__collab_status"))) {
      // step 2: the tool is available, call it
      content = [{ type: "tool_use", id: "toolu_status", name: "mcp__collab__collab_status", input: {} }];
    } else if (toolNames.includes("ToolSearch") && whole.includes("mcp__collab__collab_status") && whole.includes("Check the room")) {
      // step 1: MCP tools are deferred in recent Claude Code versions; load ours first, like a real model would
      content = [{ type: "tool_use", id: "toolu_search", name: "ToolSearch", input: { query: "select:mcp__collab__collab_status" } }];
    } else {
      content = [{ type: "text", text: "ok" }];
    }
    const stop = content[0].type === "tool_use" ? "tool_use" : "end_turn";
    const msg = { id: "msg_test", type: "message", role: "assistant", model: r.model ?? "test", content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } };
    if (!r.stream) {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(msg));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (type: string, data: any) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    ev("message_start", { message: { ...msg, content: [], stop_reason: null } });
    content.forEach((b, index) => {
      if (b.type === "text") {
        ev("content_block_start", { index, content_block: { type: "text", text: "" } });
        ev("content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
      } else {
        ev("content_block_start", { index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
        ev("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
      }
      ev("content_block_stop", { index });
    });
    ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } });
    ev("message_stop", {});
    res.end();
  });
  return new Promise((ok) =>
    model.listen(0, "127.0.0.1", () => {
      modelUrl = `http://127.0.0.1:${(model.address() as any).port}`;
      ok();
    }),
  );
}

function runClaude(cwd: string, prompt: string, configDir: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(
      claudeBin!,
      ["-p", prompt, "--model", "sonnet", "--allowedTools", "mcp__collab__collab_status,ToolSearch", "--output-format", "text", ...(process.env.COLLAB_DEBUG ? ["--debug"] : [])],
      {
        cwd,
        env: {
          ...process.env,
          CLAUDE_CONFIG_DIR: configDir, // isolated from the user's own Claude Code settings
          ANTHROPIC_BASE_URL: modelUrl,
          ANTHROPIC_API_KEY: "test-key-not-real",
          ANTHROPIC_AUTH_TOKEN: "",
          CLAUDE_CODE_OAUTH_TOKEN: "",
          DISABLE_TELEMETRY: "1",
          DISABLE_AUTOUPDATER: "1",
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    const t = setTimeout(() => p.kill("SIGKILL"), 90_000);
    p.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? -1, out });
    });
  });
}

before(async () => {
  if (!claudeBin) return;
  tmp = await mkdtemp(join(tmpdir(), "collab-real-cc-"));
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  room = await createRoom(hub.url, "real claude code");
  bob = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob", client: "chatgpt" });
  await bob.updateMemory({ section: "Overview", mode: "replace", text: "A todo app built by Alice and Bob." });
  await startFakeModel();
});

after(async () => {
  model?.close();
  await hub?.close();
  if (tmp) await rm(tmp, { recursive: true, force: true });
});

test("real Claude Code: hooks inject memory and teammates' news, MCP tools work, the chat is shared", { skip: !claudeBin && "claude not installed", timeout: 180_000 }, async () => {
  const project = join(tmp, "project");
  const configDir = join(tmp, "claude-config");
  await mkdir(project, { recursive: true });
  await mkdir(configDir, { recursive: true });
  await saveConfig(project, { hub: hub.url, room: room.id, key: room.key, name: "alice" });
  // install exactly what users get, pointing at this build
  execFileSync(process.execPath, [CLI, "setup", "claude-code", "--command", `${process.execPath} ${CLI}`], { cwd: project });
  // trust the project folder in the isolated config, as a user would on first run
  await writeFile(join(configDir, ".claude.json"), JSON.stringify({
    hasCompletedOnboarding: true,
    projects: { [project]: { hasTrustDialogAccepted: true, enabledMcpjsonServers: ["collab"] } },
  }));
  await bob.send("Alice, the login page is done, please add the signup page next");

  const r = await runClaude(project, "Check the room and tell me the status.", configDir);
  if (process.env.COLLAB_DEBUG) {
    console.log(r.out.split("\n").filter((l) => /mcp|collab/i.test(l)).slice(0, 40).join("\n"));
    console.log(`${requests.length} model requests`);
  }
  assert.equal(r.code, 0, `claude exited with ${r.code}:\n${r.out}`);
  assert.match(r.out, /Checked the room\. Status: connected\. All good\./, "the MCP tool ran and returned room status");

  // what reached the model: the hook context (memory + Bob's message) and the MCP tools
  const main = requests.find((q) => JSON.stringify(q).includes("Check the room"));
  assert.ok(main, "the prompt reached the model");
  assert.ok(requests.some((q) => JSON.stringify(q).includes("mcp__collab__collab_status")), "Claude Code offered the collab MCP tools");
  const seen = JSON.stringify(main);
  assert.match(seen, /collab-project-memory/, "SessionStart hook put the project memory into context");
  assert.match(seen, /A todo app built by Alice and Bob/);
  assert.match(seen, /the login page is done, please add the signup page next/, "UserPromptSubmit hook put Bob's message into context");

  // the conversation reached the room (Stop hook), so Bob's AI can continue from it
  const deadline = Date.now() + 15_000;
  let h: any[] = [];
  while (Date.now() < deadline) {
    h = await bob.chatHistory({ author: "alice", limit: 20 });
    if (h.some((e) => e.type === "chat_ai")) break;
    await new Promise((ok) => setTimeout(ok, 300));
  }
  assert.ok(h.some((e) => e.type === "chat_user" && e.client === "claude-code" && e.text === "Check the room and tell me the status."), JSON.stringify(h));
  assert.ok(h.some((e) => e.type === "chat_ai" && e.text?.includes("Checked the room. Status: connected.")), JSON.stringify(h));
  const status = await bob.status();
  assert.ok(status.members.some((m) => m.name === "alice" && m.client === "claude-code"), "Alice shows up as using Claude Code");
});
