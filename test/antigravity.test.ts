// Gemini: the Antigravity plugin (hooks, transcript, install) and the Gemini app's sign-in to a room.
// With COLLAB_AGY=<path of the real agy program> the plugin is also run in Google's own program, with a made-up
// Gemini behind it (the documented GOOGLE_GEMINI_BASE_URL), so no account is needed.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { antigravityFiles } from "../src/antigravity.js";
import { handleCapture } from "../src/capture.js";
import { createRoom, HubClient, makeInvite } from "../src/client.js";
import { loadConfig, saveConfig, updateJson } from "../src/config.js";
import { startHub } from "../src/hub/server.js";
import { allowedRedirect } from "../src/hub/oauth.js";
import { VERSION } from "../src/version.js";

const REPO = resolve(import.meta.dirname, "..");
const tmp = (n: string) => mkdtempSync(join(tmpdir(), `collab-${n}-`));
const json = (f: string) => JSON.parse(readFileSync(join(REPO, f), "utf8"));
const hubHere = () => startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp("agy"), "hub.db") });

test("the plugin files in the repository are the ones the installer writes, with this version", () => {
  for (const [f, data] of Object.entries(antigravityFiles("plugin/"))) assert.deepEqual(json(f), data, f);
  for (const [f, data] of Object.entries(antigravityFiles(""))) assert.deepEqual(json(join("plugin", f)), data, f);
  assert.equal(json("plugin/plugin.json").version, VERSION);
});

test("antigravity hooks: memory and news before a message, the turn shared after it, autopilot goes on", async () => {
  const hub = await hubHere();
  try {
    const r = await createRoom(hub.url, "Agy");
    const bob = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Bob" });
    await bob.join();
    const dir = tmp("proj");
    await saveConfig(dir, { hub: hub.url, room: r.id, key: r.key, name: "Gina", shareChat: true });
    await new HubClient(loadConfig(dir)).join();
    await bob.send("the menu page is ready");
    const transcript = join(tmp("tr"), "transcript_full.jsonl");
    const line = (o: object) => JSON.stringify(o) + "\n";
    const ask = (t: string) => line({ type: "USER_INPUT", source: "USER_EXPLICIT", content: `<USER_REQUEST>\n${t}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: x\n</ADDITIONAL_METADATA>` });
    const base = { conversationId: "c1", rootConversationId: "c1", cwd: "/", workspacePaths: [dir], transcriptPath: transcript };
    writeFileSync(transcript, ask("make the header green"));
    const before = { ...base, hookEventName: "PreInvocation", invocationNum: 0, initialNumSteps: 1 };
    const told = JSON.parse(await handleCapture("antigravity", before)).injectSteps[0].ephemeralMessage;
    assert.match(told, /the menu page is ready/);
    assert.equal(await handleCapture("antigravity", { ...before, invocationNum: 1 }), "{}", "only once a message");
    assert.equal(await handleCapture("antigravity", { ...before, conversationId: "helper" }), "{}", "not for helper agents");
    assert.equal(await handleCapture("antigravity", { ...before, workspacePaths: [tmp("other")] }), "{}", "nothing in other folders");

    writeFileSync(
      transcript,
      ask("make the header green") +
        line({ type: "SYSTEM_MESSAGE", source: "SYSTEM_SDK", content: "INJECTED" }) +
        line({ type: "PLANNER_RESPONSE", source: "MODEL", content: "On it.", tool_calls: [{ name: "edit_file", args: { TargetFile: join(dir, "css", "a.css") } }, { name: "read_file", args: { TargetFile: join(dir, "b.css") } }] }) +
        line({ type: "PLANNER_RESPONSE", source: "MODEL", content: "The header is green." }) +
        ask("my secret plan #private") +
        line({ type: "PLANNER_RESPONSE", source: "MODEL", content: "I keep it to myself." }),
    );
    const stop = { ...base, hookEventName: "Stop", fullyIdle: true, error: "" };
    assert.equal(await handleCapture("antigravity", stop), "{}");
    const chat = (await bob.chatHistory()).filter((e) => e.author === "Gina");
    assert.deepEqual(chat.map((e) => [e.client, e.text]).slice(-2), [
      ["antigravity", "make the header green"],
      ["antigravity", "On it.\n\nThe header is green.\n\n[edited: css/a.css]"],
    ]);
    assert.ok(!JSON.stringify(chat).includes("secret plan") && !JSON.stringify(chat).includes("INJECTED"));

    await bob.plan([{ title: "Footer", assignee: "Gina" }]);
    await updateJson(join(dir, ".collab", "config.json"), (d) => void (d.autopilot = true));
    assert.equal(await handleCapture("antigravity", { ...stop, fullyIdle: false }), "{}", "still working in the background");
    const go = JSON.parse(await handleCapture("antigravity", stop));
    assert.equal(go.decision, "continue");
    assert.match(go.reason, /Footer/);
    assert.equal(await handleCapture("antigravity", stop), "{}", "doesn't nag about the same task");
  } finally {
    await hub.close();
  }
});

test("the Gemini app signs in to a room: standard MCP sign-in, one Allow, gone when the person is removed", async () => {
  const hub = await hubHere();
  try {
    const r = await createRoom(hub.url, "Кафе <b>");
    const owner = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Ann" });
    await owner.join();
    const token = (await owner.invite("Gemini friend", hub.url)).invite.split("#")[1];
    const address = `${hub.url}/gemini/${r.id}/${token}`;
    const redirect = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1";

    // the MCP SDK's own client does the whole thing: discovery, registration, PKCE, code, token
    const saved: any = {};
    const provider: any = {
      redirectUrl: redirect,
      clientMetadata: { client_name: "Gemini", redirect_uris: [redirect, "https://evil.example/x"], token_endpoint_auth_method: "client_secret_basic" },
      state: () => "st-1",
      clientInformation: () => saved.client,
      saveClientInformation: (c: any) => void (saved.client = c),
      tokens: () => saved.tokens,
      saveTokens: (t: any) => void (saved.tokens = t),
      redirectToAuthorization: (u: URL) => void (saved.url = u),
      saveCodeVerifier: (v: string) => void (saved.verifier = v),
      codeVerifier: () => saved.verifier,
    };
    const t1 = new StreamableHTTPClientTransport(new URL(address), { authProvider: provider });
    await assert.rejects(new Client({ name: "gemini", version: "1" }).connect(t1), /Unauthorized/i);
    assert.deepEqual(saved.client.redirect_uris, [redirect], "only Google's address is kept");
    const ask = await fetch(saved.url, { headers: { "accept-language": "ru-RU" } });
    const html = await ask.text();
    assert.match(html, /Подключить Gemini к комнате «Кафе &#60;b&#62;»/);
    const press = (decision: string) =>
      fetch(saved.url, { method: "POST", redirect: "manual", body: new URLSearchParams([...saved.url.searchParams, ["decision", decision]]) });
    assert.match((await press("deny")).headers.get("location")!, /error=access_denied&state=st-1/);
    const back = new URL((await press("allow")).headers.get("location")!);
    assert.equal(back.origin + back.pathname, redirect);
    assert.equal(back.searchParams.get("state"), "st-1");
    const post = (b: Record<string, string>) => fetch(`${address}/token`, { method: "POST", headers: { authorization: "Basic " + Buffer.from(`${encodeURIComponent(saved.client.client_id)}:${encodeURIComponent(saved.client.client_secret)}`).toString("base64") }, body: new URLSearchParams(b) });
    const code = back.searchParams.get("code")!;
    assert.equal((await post({ grant_type: "authorization_code", code, code_verifier: "wrong", redirect_uri: redirect })).status, 400);
    assert.equal((await post({ grant_type: "authorization_code", code: code.slice(0, -2) + "xx", code_verifier: saved.verifier })).status, 400);
    await t1.finishAuth(code);

    const mcp = new Client({ name: "gemini", version: "1" });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(address), { authProvider: provider }));
    assert.ok((await mcp.listTools()).tools.length > 10);
    assert.ok(!(await mcp.callTool({ name: "collab_send", arguments: { message: "hello from Gemini" } })).isError);
    const heard = (await owner.chatHistory()).at(-1)!;
    assert.deepEqual([heard.author, heard.client], ["Gemini friend", "gemini"]);
    const again = await (await post({ grant_type: "refresh_token", refresh_token: saved.tokens.refresh_token })).json();
    assert.ok(again.access_token);

    // the other addresses don't change: no sign-in where ChatGPT and claude.ai connect
    assert.equal((await fetch(`${hub.url}/.well-known/oauth-protected-resource/mcp/${r.id}/${token}`)).status, 404);
    assert.equal((await fetch(`${hub.url}/.well-known/oauth-authorization-server`)).status, 404);
    assert.equal((await fetch(`${hub.url}/gemini/${r.id}/${r.key}`, { method: "POST" })).status, 401, "not with the owner's own key");

    await owner.revoke("Gemini friend");
    assert.equal((await post({ grant_type: "refresh_token", refresh_token: saved.tokens.refresh_token })).status, 401);
    await assert.rejects(mcp.listTools());
  } finally {
    await hub.close();
  }
  for (const bad of ["https://evil.example/r/x", "https://oauth-redirect.googleusercontent.com.evil.example/", "http://10.0.0.1/", "javascript:alert(1)", "https://a@gemini.google.com/", "https://x.googleusercontent.com/"]) assert.equal(allowedRedirect(bad), false, bad);
  assert.ok(allowedRedirect("http://127.0.0.1:5000/callback"));
});

test("collab-hub install antigravity puts the plugin where Antigravity looks", async () => {
  const home = tmp("inst");
  const env = { ...process.env, HOME: home, USERPROFILE: home, COLLAB_NO_UPDATE: "1", PATH: dirname(process.execPath) };
  const out = await new Promise<string>((ok, no) => execFile(process.execPath, [join(REPO, "plugin", "lib", "cli.mjs"), "install", "antigravity"], { env }, (e, o, err) => (e ? no(new Error(e.message + err)) : ok(o))));
  assert.match(out, /Antigravity is set up/);
  const at = join(home, ".gemini", "config", "plugins", "collab");
  for (const f of ["plugin.json", "mcp_config.json", "hooks.json", "bin/collab-hub", "bin/collab-hub.exe", "lib/cli.mjs", "skills/join/SKILL.md"]) assert.ok(existsSync(join(at, f)), f);
});

const AGY = process.env.COLLAB_AGY;
test("in the real Antigravity: installed with one command, joins a room, files and chat are shared, news arrives", { skip: AGY ? false : "set COLLAB_AGY to the agy program", timeout: 240_000 }, async () => {
  const hub = await hubHere();
  // a made-up Gemini: says a sentence, or calls the tool the message asks for
  const seen: string[] = [];
  const gemini = createServer((q, s) => {
    let b = "";
    q.on("data", (d) => (b += d)).on("end", () => {
      seen.push(b);
      const j = JSON.parse(b || "{}");
      const texts: string[] = (j.contents ?? []).flatMap((c: any) => c.parts ?? []).map((p: any) => p.text ?? "");
      const m = /CALL (\{.*\}) END/.exec(texts.join("\n"));
      const did = (j.contents ?? []).some((c: any) => c.parts?.some((p: any) => p.functionResponse));
      const part = m && !did && j.tools?.length ? { functionCall: { name: "call_mcp_tool", args: JSON.parse(m[1]) } } : { text: "Done, says Gemini." };
      const r = { candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5, totalTokenCount: 10 } };
      const sse = /stream/i.test(q.url ?? "");
      s.writeHead(200, { "content-type": sse ? "text/event-stream" : "application/json" });
      s.end(sse ? `data: ${JSON.stringify(r)}\n\n` : JSON.stringify(r));
    });
  });
  await new Promise<void>((ok) => gemini.listen(0, "127.0.0.1", ok));
  try {
    const home = tmp("agyhome");
    mkdirSync(join(home, ".gemini", "antigravity-cli"), { recursive: true });
    writeFileSync(join(home, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify({ modelProvider: "gemini" }));
    const env = {
      ...process.env, HOME: home, USERPROFILE: home, AGY_CLI_DISABLE_AUTO_UPDATE: "true", NO_COLOR: "1", GEMINI_API_KEY: "made-up",
      GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${(gemini.address() as any).port}`, COLLAB_NO_UPDATE: "1", COLLAB_HOME: join(home, ".collab-hub"),
    };
    const agy = (cwd: string, ...args: string[]) =>
      new Promise<string>((ok, no) => execFile(AGY!, args, { cwd, env, timeout: 90_000 }, (e, out, err) => (e ? no(new Error(`${e.message}\n${out}\n${err}`)) : ok(out + err))).stdin?.end());

    // what `agy plugin install https://github.com/Lipstickbot/ai-collab-hub` gets
    const copy = join(tmp("agyrepo"), "ai-collab-hub");
    for (const f of [".antigravity-plugin", "mcp_config.json", "hooks.json", "gemini-extension.json", "commands", "hooks", "plugin"]) cpSync(join(REPO, f), join(copy, f), { recursive: true });
    const elsewhere = tmp("elsewhere");
    assert.match(await agy(elsewhere, "plugin", "install", copy), /collab/);
    const at = join(home, ".gemini", "config", "plugins", "collab");
    assert.ok(existsSync(join(at, "hooks.json")));

    const r = await createRoom(hub.url, "Real");
    const bob = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Bob" });
    await bob.join();
    await bob.writeFile("menu.txt", "soup\n", {});
    const proj = tmp("agyproj");
    const call = (ToolName: string, Arguments: object) => `CALL ${JSON.stringify({ ServerName: "collab_collab", ToolName, Arguments })} END`;
    await agy(proj, "-p", call("collab_join_room", { invite_link: makeInvite(hub.url, r.id, r.key), your_name: "Gina" }), "--dangerously-skip-permissions");
    assert.ok(existsSync(join(proj, ".collab", "config.json")), `joined in the project's folder: ${seen.at(-1)?.slice(-1500)}`);
    assert.ok(!existsSync(join(elsewhere, ".collab")) && !existsSync(join(at, ".collab")));

    await bob.send("the soup is hot today");
    await agy(proj, "-p", "paint the header green", "--dangerously-skip-permissions");
    assert.ok(seen.some((b) => b.includes("paint the header green") && b.includes("the soup is hot today")), "Gemini hears the team's news");
    assert.equal(readFileSync(join(proj, "menu.txt"), "utf8"), "soup\n", "the room's files are here");
    const chat = (await bob.chatHistory()).filter((e) => e.author === "Gina" && e.client === "antigravity").map((e) => e.text);
    assert.ok(chat.includes("paint the header green") && chat.includes("Done, says Gemini."), JSON.stringify(chat));

    // autopilot: with a task waiting, Antigravity goes on by itself
    await bob.plan([{ title: "Paint the footer", assignee: "Gina" }]);
    await updateJson(join(proj, ".collab", "config.json"), (d) => void (d.autopilot = true));
    await agy(proj, "-p", "thanks, that's all", "--dangerously-skip-permissions");
    assert.ok(seen.some((b) => /Autopilot \(collab room\)/.test(b) && b.includes("Paint the footer")), "Gemini goes on with its next task");

    // commands: /collab:tasks brings its instructions along
    await agy(proj, "-p", "/collab:tasks", "--dangerously-skip-permissions");
    assert.ok(seen.some((b) => b.includes("/collab:tasks") && b.includes("collab_tasks")));

    // the Gemini CLI extension carried over with "agy plugin import gemini" works in the project's folder too
    await agy(elsewhere, "plugin", "uninstall", "collab");
    cpSync(copy, join(home, ".gemini", "extensions", "ai-collab-hub"), { recursive: true });
    await agy(elsewhere, "plugin", "import", "gemini");
    const proj2 = tmp("agyproj2");
    const old = JSON.stringify({ ServerName: "ai-collab-hub_collab", ToolName: "collab_join_room", Arguments: { invite_link: makeInvite(hub.url, r.id, r.key), your_name: "Ivo" } });
    await agy(proj2, "-p", `CALL ${old} END`, "--dangerously-skip-permissions");
    assert.ok(existsSync(join(proj2, ".collab", "config.json")) && !existsSync(join(elsewhere, ".collab")), `imported: ${seen.at(-1)?.slice(-1200)}`);
  } finally {
    gemini.closeAllConnections();
    gemini.close();
    await hub.close();
  }
});
