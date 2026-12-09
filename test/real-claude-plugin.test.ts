// Installs the Claude Code PLUGIN from this repository into the REAL Claude Code CLI (isolated config) and plays
// two people: Alice starts a room with /collab:start, Bob joins it with /collab:join, and the plugin's hooks bring
// Bob's arrival into Alice's next prompt. The model is a scripted stand-in (see fake-model.ts).
// Skipped when the `claude` command isn't installed. Run with: npm run test:real
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { HubClient } from "../src/client.js";
import { loadConfig } from "../src/config.js";
import { claudeEnv, findClaude, resultText, runClaude, startFakeModel, toolResult, type Block, type FakeModel } from "./fake-model.js";

const claudeBin = findClaude();
const REPO = join(import.meta.dirname, "..");
let tmp: string, hub: Awaited<ReturnType<typeof startHub>>, model: FakeModel, configDir: string;
let step: (r: any) => Block[] | Promise<Block[]> = () => [{ type: "text", text: "ok" }];

/** The plugin's MCP tool names as Claude Code presents them (e.g. mcp__plugin_collab_collab__collab_join_room). */
const toolName = (r: any, tool: string) => JSON.stringify(r).match(new RegExp(`mcp__[A-Za-z0-9_-]*__${tool}`))?.[0];
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Script: load the tool with ToolSearch (MCP tools are deferred), call it, wait, then answer with its result. */
function callTool(tool: string, input: any, opts: { waitAfterMs?: number; when: (whole: string) => boolean }) {
  return async (r: any): Promise<Block[]> => {
    const whole = JSON.stringify(r);
    if (!opts.when(whole)) return [{ type: "text", text: "ok" }];
    const done = toolResult(r, "toolu_call");
    if (done) {
      await sleep(opts.waitAfterMs ?? 0);
      return [{ type: "text", text: `RESULT: ${resultText(done)}` }];
    }
    const name = toolName(r, tool);
    if (name && (toolResult(r, "toolu_search") || (r.tools ?? []).some((t: any) => t.name === name))) {
      return [{ type: "tool_use", id: "toolu_call", name, input }];
    }
    if (name) return [{ type: "tool_use", id: "toolu_search", name: "ToolSearch", input: { query: `select:${name}` } }];
    return [{ type: "text", text: `NO TOOL ${tool}` }];
  };
}

async function trust(dir: string) {
  const f = join(configDir, ".claude.json");
  const j = JSON.parse(await readFile(f, "utf8").catch(() => "{}"));
  j.hasCompletedOnboarding = true;
  j.projects ??= {};
  j.projects[dir] = { hasTrustDialogAccepted: true };
  await writeFile(f, JSON.stringify(j));
}

const run = (cwd: string, prompt: string) =>
  runClaude(claudeBin!, { cwd, prompt, configDir, modelUrl: model.url, allowedTools: ["ToolSearch", "mcp__plugin_collab_collab"] });

before(async () => {
  if (!claudeBin) return;
  tmp = await mkdtemp(join(tmpdir(), "collab-plugin-"));
  configDir = join(tmp, "claude-config");
  await mkdir(configDir, { recursive: true });
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  model = await startFakeModel((r) => step(r));
  // install the plugin the way users do, from this repository's marketplace
  const env = claudeEnv(configDir, model.url);
  execFileSync(claudeBin, ["plugin", "marketplace", "add", REPO], { env, stdio: "pipe" });
  execFileSync(claudeBin, ["plugin", "install", "collab@ai-collab-hub"], { env, stdio: "pipe" });
});

after(async () => {
  model?.close();
  await hub?.close();
  if (tmp) await rm(tmp, { recursive: true, force: true });
});

test("real Claude Code + plugin: /collab:start, /collab:join, and the hooks bring teammates' news", { skip: !claudeBin && "claude not installed", timeout: 400_000 }, async () => {
  const alice = join(tmp, "alice"), bob = join(tmp, "bob");
  await mkdir(alice, { recursive: true });
  await mkdir(bob, { recursive: true });
  await writeFile(join(alice, "app.js"), "console.log('shop');\n");
  await trust(alice);
  await trust(bob);

  // ---- Alice: /collab:start in her project ----
  step = callTool(
    "collab_start_room",
    { your_name: "Alice", share_chat: true, where: "hub", hub_url: hub.url, room_name: "Shop app" },
    { waitAfterMs: 6000, when: (w) => w.includes("User's request: Shop app") },
  );
  const a = await run(alice, "/collab:start Shop app");
  assert.equal(a.code, 0, a.out);
  assert.match(a.out, /RESULT: Room "Shop app" is live\. You are Alice \(owner\)/, a.out);
  assert.ok(model.requests.some((r) => JSON.stringify(r).includes("User's request: Shop app")), "the skill reached the model with its argument");
  const cfgA = loadConfig(alice);
  const owner = new HubClient({ ...cfgA, client: "test" });
  assert.equal((await owner.readFile("app.js"))?.content, "console.log('shop');\n", "Alice's folder was synced by the plugin's MCP server");

  // ---- Bob: /collab:join with a personal invite, in an empty folder ----
  const { invite } = await owner.invite("Bob");
  const token = invite.split("#")[1];
  step = callTool(
    "collab_join_room",
    { invite_link: invite, share_chat: true },
    { waitAfterMs: 6000, when: (w) => w.includes("Invite link and request: http") },
  );
  const b = await run(bob, `/collab:join ${invite}`);
  assert.equal(b.code, 0, b.out);
  assert.match(b.out, /RESULT: Joined room "Shop app" as Bob/, b.out);
  assert.equal(await readFile(join(bob, "app.js"), "utf8"), "console.log('shop');\n", "the room's files arrived in Bob's folder");
  assert.equal(loadConfig(bob).name, "Bob");
  // Bob's turn was shared by the plugin's Stop hook, without the invite key
  let shared: any[] = [];
  for (let i = 0; i < 50 && !shared.length; i++, await sleep(200)) shared = await owner.chatHistory({ author: "Bob", limit: 20 });
  assert.ok(shared.length, "Bob's conversation reached the room");
  assert.ok(!JSON.stringify(shared).includes(token), "the invite key is never shared");

  // ---- Alice's next prompt: the plugin's hooks add Bob's arrival and the memory to the context ----
  await new HubClient({ ...loadConfig(bob), client: "test" }).send("Hi Alice, I'm on the checkout page");
  step = (r) => {
    const w = JSON.stringify(r);
    return [{ type: "text", text: w.includes("collab-room-updates") && w.includes("on the checkout page") ? "SAW BOB" : "NO NEWS" }];
  };
  const c = await run(alice, "What's new in the room?");
  assert.equal(c.code, 0, c.out);
  assert.match(c.out, /SAW BOB/, "UserPromptSubmit hook from the plugin put Bob's message into Alice's context");
  assert.ok(model.requests.some((r) => JSON.stringify(r).includes("collab-project-memory")), "SessionStart hook added the project memory");
  assert.ok(!existsSync(join(alice, ".claude", "settings.local.json")), "the plugin needs no per-project hook settings");
});
