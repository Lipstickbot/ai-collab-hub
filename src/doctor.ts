// `collab-hub doctor` / collab_doctor / /collab:doctor: check everything that has to work for this folder's room and
// say, in plain words, what doesn't and how to fix it. It changes nothing itself (asking for the latest version may
// download it in the background, as every start does).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HubError } from "./api.js";
import { HubClient, TEMP_TUNNEL_HOST } from "./client.js";
import { findProjectRoot, loadConfig, userSettings } from "./config.js";
import { dnsFailed, robustFetch } from "./net.js";
import { rendezvousBases } from "./rendezvous.js";
import { VERSION } from "./version.js";

type Line = { ok: boolean | null; text: string; fix?: string };

const within = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`${what}: no answer in ${Math.round(ms / 1000)} s`)), ms).unref())]);

async function answers(url: string, ms = 8000): Promise<{ ok: boolean; why?: string; cut?: boolean }> {
  try {
    const r = await robustFetch(url, { signal: AbortSignal.timeout(ms) });
    const j: any = await r.json().catch(() => null);
    return j?.name === "ai-collab-hub" ? { ok: true } : { ok: false, why: `HTTP ${r.status}` };
  } catch (e: any) {
    let code = "";
    for (let x = e; x && !code; x = x.cause) code = x.code ?? "";
    // cut off or timed out (not a missing name, not an answer): this network may be what blocks it
    return { ok: false, why: code || String(e?.message ?? e), cut: !dnsFailed(e) };
  }
}

const isLan = (u: string) => /\/\/(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|localhost|127\.)/.test(u);

export async function doctor(dir: string): Promise<string> {
  const out: Line[] = [];
  const add = (ok: boolean | null, text: string, fix?: string) => out.push({ ok, text, fix });

  // ---- version ----
  const { checkForUpdate } = await import("./update-check.js");
  const { pluginVersion, isNewer } = await import("./self-update.js");
  const latest = await within(checkForUpdate(true), 10_000, "update check").catch(() => null);
  if (latest && isNewer(latest, VERSION)) add(false, `ai-collab-hub ${VERSION} is running; ${latest} is out.`, `say "update collab", then restart your AI app`);
  else add(true, `ai-collab-hub ${VERSION}${latest ? " (the latest)" : ""}.`);
  const pv = pluginVersion();
  if (pv && isNewer(VERSION, pv)) {
    add(false, `The plugin's commands are from ${pv}, older than the engine.`, `Claude app: Settings > Plugins > collab > Update (or remove and install it again), then restart`);
  }

  // ---- AI tools on this computer ----
  const { hasClaudePlugin, codexInstalled, hasGeminiExtension } = await import("./start.js");
  const { antigravityPluginVersion } = await import("./antigravity.js");
  const tools = [hasClaudePlugin() && "Claude plugin", codexInstalled() && "Codex", hasGeminiExtension() && "Gemini CLI extension", antigravityPluginVersion() && "Antigravity"].filter(Boolean);
  add(null, `Connected AI tools on this computer: ${tools.join(", ") || "none found"}.`);

  // ---- your own server ----
  const s = userSettings();
  if (s.server) {
    const a = await answers(`${s.server}/api/server`, 90_000);
    if (!a.ok) add(false, `Your server ${s.server} doesn't answer (${a.why}).`, `a free server may be waking up: try again in a minute; check it is "Live" on render.com; from Russia it may need a VPN`);
    else {
      const r: any = await robustFetch(`${s.server}/api/server`, { headers: s.serverPassword ? { authorization: `Bearer ${s.serverPassword}` } : {} })
        .then((x) => x.json())
        .catch(() => null);
      if (r && !r.canCreate) add(false, `Your server ${s.server} answers, but the saved password doesn't let you create rooms.`, `/collab:server <address> <password> with the right password`);
      else add(true, `Your server ${s.server} answers; new rooms are created there.`);
      // a server a few versions behind still works, but misses fixes
      const sv = typeof r?.version === "string" ? r.version : null;
      const newest = latest && isNewer(latest, VERSION) ? latest : VERSION;
      if (sv && isNewer(newest, sv) && newest.split(".").slice(0, 2).join(".") !== sv.split(".").slice(0, 2).join(".")) {
        add(
          false,
          `Your server runs ${sv}; ${newest} is out.`,
          /workers\.dev/i.test(s.server)
            ? `a Cloudflare server updates itself once a day; to do it now: on GitHub, open your server's repository > Actions > "Update ai-collab-hub" > Run workflow`
            : /onrender\.com/i.test(s.server)
              ? `on render.com, open your server > Manual Deploy > Deploy latest commit (the rooms are kept)`
              : `update the server the way it was installed`,
        );
      }
    }
  }

  // ---- this folder's room ----
  const root = findProjectRoot(dir);
  if (!root) {
    add(null, `This folder (${dir}) isn't in a room.`, `/collab:start to open one, or /collab:join <link> to join a friend's`);
    return render(out);
  }
  let cfg;
  try {
    cfg = loadConfig(root);
  } catch (e: any) {
    add(false, `This folder's room settings can't be read: ${e?.message ?? e}`, `join the room again: /collab:join <link>`);
    return render(out);
  }
  const saved = JSON.parse(readFileSync(join(root, ".collab", "config.json"), "utf8"));
  const hosting = !!saved.hostedHub;
  add(null, `Folder ${root} is in room ${cfg.room} as "${cfg.name}", on ${cfg.hub}${hosting ? " (this computer hosts the room)" : ""}.`);

  const api = new HubClient({ ...cfg, client: "doctor" });
  let reached = false;
  try {
    const st = await within(api.status(), 30_000, "the room");
    reached = true;
    const me = await api.whoami().catch(() => null);
    add(true, `The room answers: "${st.room.name}", ${st.fileCount} files${me ? `; you are ${me.role}` : ""}.`);
    const others = (st.online ?? []).filter((p) => p.name !== cfg.name);
    if (st.online) add(null, others.length ? `Online now: ${others.map((p) => p.name + (p.clients.length ? ` (${p.clients.join(", ")})` : "")).join("; ")}.` : `Nobody else is connected right now.`);
  } catch (e: any) {
    const status = e instanceof HubError ? e.status : 0;
    if (status === 401) add(false, `The room says your access isn't valid (removed, or the room's key was replaced).`, `ask the owner for a new link and join with it: /collab:join <link>`);
    else if (status === 404) add(false, `The room doesn't exist on ${cfg.hub} any more (the server was reset?).`, `the owner opens a new room (/collab:start) and sends the link`);
    else if (hosting) {
      const local = await answers(cfg.hub, 3000);
      add(false, local.ok ? `The room's server on this computer answers, but the room didn't (${e?.message ?? e}).` : `The room's server on this computer isn't running.`, `open your AI in this folder (it starts the room again), or /collab:start`);
    } else {
      const a = await answers(cfg.hub, 10_000);
      const dns = /ENOTFOUND|EAI_AGAIN/.test(a.why ?? "");
      const tunnel = TEMP_TUNNEL_HOST.test(new URL(cfg.hub).hostname);
      add(
        false,
        dns
          ? `This computer can't find the room's address ${cfg.hub} (its name doesn't resolve on your network).`
          : `The room at ${cfg.hub} doesn't answer (${a.why ?? e?.message ?? e}).`,
        tunnel
          ? `the owner's computer or AI is off, or their link changed. ` +
              (cfg.rendezvous
                ? `This computer finds the new address by itself once the owner opens their AI in the project folder.`
                : `Ask the owner for the current link and join with it (/collab:join <link>); after that, new addresses are found automatically.`) +
              (dns ? ` If it keeps failing, your network may block it: a VPN helps.` : "")
          : isLan(cfg.hub)
            ? `this is a local-network address: it works only on the same network as the owner. The owner can switch to a tunnel or a server (/collab:server).`
            : `check that the server is running; a free server may need a minute to wake up.`,
      );
    }
  }

  // ---- hosting: can friends reach it? ----
  if (hosting) {
    const pub = saved.publicHub as string | undefined;
    if (!pub || isLan(pub)) {
      add(
        false,
        `Friends can reach this room only from your network: no free tunnel worked from here.`,
        `let a teammate on another network (another country) start the room, or turn on a VPN and start it again, or set up your own free server (/collab:server)`,
      );
    } else if (reached) {
      const a = await answers(pub, 15_000);
      if (a.ok) add(true, `Friends reach the room at ${pub}.`);
      else if (a.cut && TEMP_TUNNEL_HOST.test(new URL(pub).hostname)) {
        add(
          null,
          `This computer's network blocks the room's tunnel address ${pub} (${a.why}), so it can't be checked from here. ` +
            `Friends in other countries can most likely open it; if they can't: a VPN on this computer, or your own free server (/collab:server).`,
        );
      } else add(false, `The room's public address ${pub} doesn't answer (${a.why}).`, `it is replaced automatically within a few minutes while your AI is open; if it keeps failing, a VPN or your own server helps`);
    }
    if (pub && TEMP_TUNNEL_HOST.test(new URL(pub).hostname)) {
      add(null, `The room lives on this computer: it works while this computer and your AI are on. For an always-on room, /collab:server.`);
    }
  } else if (reached && !cfg.rendezvous && TEMP_TUNNEL_HOST.test(new URL(cfg.hub).hostname)) {
    add(null, `This computer doesn't have the room's key for finding it again yet; it gets it on the next connection.`);
  }

  // ---- notice board for moved rooms ----
  if (rendezvousBases().length && (hosting || cfg.rendezvous)) {
    const b = rendezvousBases()[0];
    const ok = await robustFetch(`${b}/v1/health`, { signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false);
    if (!ok) add(false, `This computer can't reach ${b}, where moved rooms post their new address.`, `rooms still work; when a room's address changes, send the new link by hand (or use a VPN)`);
  }

  // ---- sync ----
  let pid = 0;
  try {
    pid = Number(JSON.parse(readFileSync(join(root, ".collab", "sync.lock"), "utf8")).pid) || 0;
    process.kill(pid, 0);
  } catch {
    pid = 0;
  }
  if (pid) add(true, `The folder is syncing (process ${pid}).`);
  else add(null, `The folder isn't syncing right now: it syncs while your AI (or collab-hub sync) is open in this folder.`);
  const logFile = join(root, ".collab", "sync.log");
  if (existsSync(logFile)) {
    const recent = readFileSync(logFile, "utf8").trim().split("\n").slice(-200);
    const errors = recent.filter((l) => /error|fail|can't|cannot/i.test(l)).slice(-3);
    if (errors.length) add(null, `Recent sync problems:\n    ${errors.map((l) => l.slice(0, 300)).join("\n    ")}`);
  }

  // ---- edits that collided ----
  const { findConflicts } = await import("./conflicts.js");
  const conflicts = await findConflicts(root).catch(() => []);
  if (conflicts.length) add(false, `${conflicts.length} file(s) were edited by two people at once and wait to be merged.`, `/collab:merge`);

  add(null, `Sharing your conversation with the room: ${cfg.shareChat ? "on" : "off"}. Autopilot on this computer: ${cfg.autopilot ? "on" : "off"}.`);
  return render(out);
}

function render(lines: Line[]): string {
  const mark = (ok: boolean | null) => (ok === true ? "OK " : ok === false ? "!! " : "-  ");
  const body = lines.map((l) => mark(l.ok) + l.text + (l.fix ? `\n   Fix: ${l.fix}` : "")).join("\n");
  const bad = lines.filter((l) => l.ok === false).length;
  return `collab doctor: ${bad ? `${bad} problem(s) found` : "everything works"}\n\n${body}`;
}
