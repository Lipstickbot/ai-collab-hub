// Helpers for tests that run the REAL Claude Code CLI with a scripted stand-in for the model: a tiny server that
// speaks the Messages API (JSON and SSE). Each test passes a script: request in, content blocks out.
import { createServer, type Server } from "node:http";
import { execFileSync, spawn } from "node:child_process";

export type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: any };

export interface FakeModel {
  url: string;
  requests: any[];
  close(): void;
}

/** Tool results anywhere in a request's conversation, by tool_use id. */
export function toolResult(r: any, id: string): any {
  for (const m of r.messages ?? []) {
    for (const b of Array.isArray(m.content) ? m.content : []) if (b.type === "tool_result" && b.tool_use_id === id) return b;
  }
  return undefined;
}

export const resultText = (b: any): string =>
  b ? (typeof b.content === "string" ? b.content : (b.content ?? []).map((c: any) => c.text ?? "").join("\n")) : "";

export function startFakeModel(script: (r: any) => Block[] | Promise<Block[]>): Promise<FakeModel> {
  const requests: any[] = [];
  const server: Server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (!req.url?.startsWith("/v1/messages") || req.method !== "POST" || req.url.includes("count_tokens")) {
      res.writeHead(404).end("{}");
      return;
    }
    const r = JSON.parse(body || "{}");
    requests.push(r);
    let content: Block[];
    try {
      content = await script(r);
    } catch (e: any) {
      content = [{ type: "text", text: `script error: ${e?.message ?? e}` }];
    }
    const stop = content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn";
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
    server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as any).port}`, requests, close: () => server.close() })),
  );
}

export function findClaude(): string | null {
  try {
    return execFileSync("which", ["claude"], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

/** Environment for a Claude Code run that is isolated from the user's own settings and talks to the fake model. */
export function claudeEnv(configDir: string, modelUrl: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    CLAUDE_CONFIG_DIR: configDir,
    ANTHROPIC_BASE_URL: modelUrl,
    ANTHROPIC_API_KEY: "test-key-not-real",
    ANTHROPIC_AUTH_TOKEN: "",
    CLAUDE_CODE_OAUTH_TOKEN: "",
    DISABLE_TELEMETRY: "1",
    DISABLE_AUTOUPDATER: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
}

export function runClaude(
  claudeBin: string,
  o: { cwd: string; prompt: string; configDir: string; modelUrl: string; allowedTools: string[] },
): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(
      claudeBin,
      ["-p", o.prompt, "--model", "sonnet", "--allowedTools", o.allowedTools.join(","), "--output-format", "text", ...(process.env.COLLAB_DEBUG ? ["--debug"] : [])],
      { cwd: o.cwd, env: claudeEnv(o.configDir, o.modelUrl), stdio: ["ignore", "pipe", "pipe"] },
    );
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    const t = setTimeout(() => p.kill("SIGKILL"), 120_000);
    p.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? -1, out });
    });
  });
}
