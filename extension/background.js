// Background worker: keeps the room settings, masks secrets and sends chat turns to the hub.
import { redactSecrets, isPrivate } from "./lib/redact.js";

const get = (k) => chrome.storage.local.get(k).then((r) => r[k]);
const set = (o) => chrome.storage.local.set(o);

/** Parse "<hub>/join/<room>#<key>". */
export function parseInvite(invite) {
  const u = new URL(invite.trim());
  const m = u.pathname.match(/\/join\/([^/]+)\/?$/);
  const key = u.hash.replace(/^#/, "");
  if (!m || !key) throw new Error("not a valid invite link");
  return { hub: u.origin + u.pathname.slice(0, m.index), room: m[1], key };
}

async function api(cfg, method, path, body) {
  const res = await fetch(`${cfg.hub}/api/rooms/${encodeURIComponent(cfg.room)}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${cfg.key}`,
      "x-collab-name": encodeURIComponent(cfg.name),
      "x-collab-client": cfg.client ?? "browser",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`hub answered ${res.status}`);
  return res.json();
}

/** Drop exchanges marked #private: the prompt and the answer after it. */
function withoutPrivate(entries, state) {
  const out = [];
  for (const e of entries) {
    if (e.role === "user") state.skip = isPrivate(e.text);
    if (!state.skip) out.push({ role: e.role, text: redactSecrets(e.text) });
  }
  return out;
}

async function handle(msg) {
  const cfg = await get("config");
  const links = (await get("links")) ?? {};
  switch (msg.type) {
    case "state":
      return { configured: !!cfg, linked: links[msg.convKey] ?? null };

    case "configure": {
      const inv = parseInvite(msg.invite);
      const name = String(msg.name ?? "").trim();
      if (!name) throw new Error("enter your name");
      const next = { ...inv, name, client: "browser" };
      await api(next, "GET", "/status"); // checks the key
      await set({ config: next });
      return { ok: true };
    }

    case "link": {
      if (!cfg) throw new Error("not configured");
      links[msg.convKey] = { sharedCount: 0, title: msg.title, service: msg.service, privateState: {} };
      await set({ links });
      await api({ ...cfg, client: msg.service }, "POST", "/messages", {
        text: `(${cfg.name} connected a ${msg.service} conversation to the room: "${String(msg.title).slice(0, 120)}")`,
      });
      return { ok: true };
    }

    case "unlink":
      delete links[msg.convKey];
      await set({ links });
      return { ok: true };

    case "share": {
      const link = links[msg.convKey];
      if (!cfg || !link) return { ok: false };
      const entries = withoutPrivate(msg.entries, (link.privateState ??= {}));
      for (let i = 0; i < entries.length; i += 200) {
        await api({ ...cfg, client: link.service }, "POST", "/chat", { entries: entries.slice(i, i + 200) });
      }
      link.sharedCount = msg.upTo;
      await set({ links });
      return { ok: true };
    }

    case "mcpUrl":
      return cfg ? { url: `${cfg.hub}/mcp/${cfg.room}/${cfg.key}?name=${encodeURIComponent(cfg.name)}&chat=auto` } : {};
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  handle(msg).then(reply, (e) => reply({ ok: false, error: String(e?.message ?? e) }));
  return true; // async reply
});
