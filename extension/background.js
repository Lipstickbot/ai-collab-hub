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
    const text = e.role === "user" ? stripRoomContext(e.text) : e.text;
    if (!state.skip && text) out.push({ role: e.role, text: redactSecrets(text) });
  }
  return out;
}

/** A prompt that starts with the room's news (inserted by the "Team" button) is shared without it: the room has it. */
export function stripRoomContext(text) {
  if (!text.startsWith("[Context from my team's shared project room")) return text;
  const end = Math.max(text.lastIndexOf("</team-updates>") + 15, text.lastIndexOf("</project-memory>") + 17);
  return end > 16 ? text.slice(end).trim() : text;
}

// ---- which selectors to use on each chat site: the bundled sites.json, or the hub's copy if newer ----

const SITES_REFRESH_MS = 6 * 3600 * 1000;

function validSites(j) {
  if (!j || typeof j.version !== "number" || typeof j.sites !== "object") return false;
  const strs = (a) => Array.isArray(a) && a.every((x) => typeof x === "string");
  const rules = (a) => Array.isArray(a) && a.every((r) => r && typeof r.match === "string" && (r.inner === undefined || typeof r.inner === "string"));
  return Object.values(j.sites).every((s) => s && strs(s.hosts) && rules(s.user) && rules(s.ai) && strs(s.streaming ?? []) && strs(s.composer ?? []));
}

async function sites(cfg) {
  const bundled = await fetch(chrome.runtime.getURL("sites.json")).then((r) => r.json());
  let remote = await get("remoteSites");
  const fetchedAt = (await get("remoteSitesAt")) ?? 0;
  if (cfg && Date.now() - fetchedAt > SITES_REFRESH_MS) {
    try {
      const r = await fetch(`${cfg.hub}/extension/sites.json`);
      const j = r.ok ? await r.json() : null;
      if (validSites(j)) remote = j;
    } catch { /* offline or an older hub: keep what we have */ }
    await set({ remoteSites: remote ?? null, remoteSitesAt: Date.now() });
  }
  return validSites(remote) && remote.version > bundled.version ? remote : bundled;
}

/** One read cursor per chat on the hub, so each chat gets the news it hasn't seen yet. */
function chatId(convKey) {
  let h = 0x811c9dc5;
  for (let i = 0; i < convKey.length; i++) h = Math.imul(h ^ convKey.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

async function handle(msg) {
  const cfg = await get("config");
  const links = (await get("links")) ?? {};
  switch (msg.type) {
    case "state":
      return { configured: !!cfg, linked: links[msg.convKey] ?? null };

    case "configure": {
      // nothing is sent anywhere until the person has read and accepted what the extension shares
      if (!msg.consent && !(await get("consent"))) throw new Error("accept what the extension shares first (in its popup)");
      const inv = parseInvite(msg.invite);
      // a personal invite comes with its name; with the shared room link the person picks one
      const who = await api({ ...inv, name: "" }, "GET", "/whoami"); // also checks the key
      const name = who.name ?? String(msg.name ?? "").trim();
      if (!name) throw new Error("enter your name");
      const next = { ...inv, name, client: "browser" };
      await set({ config: next, remoteSitesAt: 0, consent: (await get("consent")) ?? { v: 1, at: new Date().toISOString() } });
      return { ok: true, name };
    }

    case "sites":
      return sites(cfg);

    case "pending": {
      if (!cfg) return { ok: false };
      const r = await api(cfg, "GET", `/context?peek=1&chat=${chatId(msg.convKey)}`);
      return { ok: true, count: r.count };
    }

    case "catchup": {
      if (!cfg) throw new Error("set up the room in the extension first");
      const r = await api(cfg, "GET", `/context?chat=${chatId(msg.convKey)}`);
      return { ok: true, text: r.text, count: r.count };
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
