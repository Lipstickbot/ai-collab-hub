// The page behind an invite link: how to connect each AI client, plus a live feed of the room.
// The room key stays in the URL fragment and is only read by the browser.

export function joinPage(room: string, baseUrl: string): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ai-collab-hub room</title>
<style>
  :root { color-scheme: light dark; --b: #8884; }
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 860px; margin: 2rem auto; padding: 0 1rem; }
  code, pre { font: 13px ui-monospace, monospace; }
  pre { background: #8881; border: 1px solid var(--b); border-radius: 6px; padding: .75rem; overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
  h2 { margin-top: 2rem; font-size: 1.1rem; }
  #feed { border: 1px solid var(--b); border-radius: 6px; padding: .5rem .75rem; max-height: 50vh; overflow-y: auto; }
  .ev { padding: .2rem 0; border-bottom: 1px solid #8882; white-space: pre-wrap; }
  .meta { opacity: .65; font-size: 13px; }
  form { display: flex; gap: .5rem; margin-top: .5rem; }
  input { font: inherit; padding: .35rem .5rem; } #msg { flex: 1; }
</style></head>
<body>
<h1>Room <code id="room">${esc(room)}</code></h1>
<p id="nokey" hidden>This link has no room key (the part after <code>#</code>). Ask the room owner for the full invite link.</p>
<div id="main" hidden>
<p>Anyone with this link can join the room. Treat it like a password.</p>

<h2>Claude Code, Gemini CLI, Cursor, Claude Desktop (local install)</h2>
<pre id="cli"></pre>

<h2>ChatGPT, claude.ai or any client that takes a remote MCP URL</h2>
<p>Add a custom connector / MCP server with this URL (replace <code>YourName</code>):</p>
<pre id="remote"></pre>

<h2>Live feed</h2>
<div id="feed"></div>
<form id="send"><input id="who" placeholder="your name" size="12" required><input id="msg" placeholder="message to the room" required><button>Send</button></form>
</div>
<script>
const room = ${JSON.stringify(room)};
const base = ${JSON.stringify(baseUrl)} || location.origin;
const key = location.hash.slice(1);
if (!key) { document.getElementById("nokey").hidden = false; }
else {
  document.getElementById("main").hidden = false;
  const invite = base + "/join/" + room + "#" + key;
  document.getElementById("cli").textContent =
    "npx ai-collab-hub join '" + invite + "' --name YourName\\n" +
    "npx ai-collab-hub setup claude-code   # or: gemini, cursor, claude-desktop";
  document.getElementById("remote").textContent = base + "/mcp/" + room + "/" + key + "?name=YourName";
  const who = document.getElementById("who");
  who.value = localStorage.getItem("collab-name") || "";
  const headers = (n) => ({ authorization: "Bearer " + key, "x-collab-name": encodeURIComponent(n), "x-collab-client": "web" });
  const feed = document.getElementById("feed");
  const add = (e) => {
    const d = document.createElement("div"); d.className = "ev";
    const m = document.createElement("div"); m.className = "meta";
    m.textContent = "#" + e.seq + " " + e.ts.replace("T", " ").slice(0, 16) + " " + e.author + (e.client ? " (" + e.client + ")" : "");
    const t = document.createElement("div");
    t.textContent = e.type === "message" ? e.text
      : e.type === "chat_user" ? "asked their AI: " + e.text
      : e.type === "chat_ai" ? "their AI: " + e.text
      : e.type === "file_put" ? "updated " + e.path + " -> v" + e.version + (e.text ? " (" + e.text + ")" : "")
      : e.type === "file_delete" ? "deleted " + e.path : "joined the room";
    d.append(m, t); feed.append(d); feed.scrollTop = feed.scrollHeight;
  };
  let since = 0;
  (async function poll() {
    for (;;) {
      try {
        const r = await fetch(base + "/api/rooms/" + room + "/events?includeOwn=1&wait=25&since=" + since, { headers: headers("viewer") });
        if (!r.ok) throw new Error(r.status);
        const j = await r.json(); j.events.forEach(add); since = j.cursor;
      } catch { await new Promise((ok) => setTimeout(ok, 3000)); }
    }
  })();
  document.getElementById("send").onsubmit = async (ev) => {
    ev.preventDefault();
    const msg = document.getElementById("msg");
    localStorage.setItem("collab-name", who.value);
    await fetch(base + "/api/rooms/" + room + "/messages", { method: "POST", headers: { ...headers(who.value), "content-type": "application/json" }, body: JSON.stringify({ text: msg.value }) });
    msg.value = "";
  };
}
</script>
</body></html>`;
}
