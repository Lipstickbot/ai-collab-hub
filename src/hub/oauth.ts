// Sign-in for Gemini. The Gemini app adds a "custom app" only from a server that speaks MCP's OAuth (metadata, dynamic
// registration, code + PKCE), while a room is opened by a link that already holds the person's own key. So Gemini gets
// an address of its own, /gemini/<room>/<key>, where OAuth is served for that one key: the person presses "Allow" once.
// Nothing is stored: client ids, codes and tokens are signed with the key, and removing the person ends them all.
// /mcp/... stays as it is for ChatGPT, claude.ai and the rest, which connect without signing in.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { HubError } from "../api.js";

const CODE_MS = 5 * 60_000;
const ACCESS_S = 30 * 24 * 3600;

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const mac = (key: string, what: string) => createHmac("sha256", `collab-oauth:${key}`).update(what).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A signed note to ourselves: `<kind>.<data>.<signature>`. */
const seal = (key: string, kind: string, data: unknown) => {
  const body = `${kind}.${b64(JSON.stringify(data))}`;
  return `${body}.${mac(key, body)}`;
};
const open = (key: string, kind: string, s: string): any => {
  const [k, body, sig] = String(s ?? "").split(".");
  if (k !== kind || !body || !sig || !same(sig, mac(key, `${k}.${body}`))) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
};

/** Where a code may be sent: Google's own sign-in pages, and apps on the person's own computer. */
export function allowedRedirect(uri: unknown): boolean {
  let u: URL;
  try {
    u = new URL(String(uri));
  } catch {
    return false;
  }
  if (u.username || u.password || u.hash) return false;
  if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  return u.protocol === "https:" && (/^oauth-redirect(-[a-z]+)?\.googleusercontent\.com$/.test(u.hostname) || u.hostname === "gemini.google.com");
}

export function validAccess(key: string, token: string | undefined): boolean {
  const t = open(key, "a", token ?? "");
  return !!t && Number(t.exp) > Date.now();
}

const reply = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const oauthError = (error: string, error_description: string, status = 400) => reply(status, { error, error_description });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What Gemini asks before it signs in: `/.well-known/<document>/gemini/<room>/<key>` (or the document under the address). */
export function oauthMetadata(doc: string, address: string, room: string): Response {
  if (doc === "oauth-protected-resource") {
    return reply(200, { resource: address, authorization_servers: [address], bearer_methods_supported: ["header"], resource_name: `collab hub: ${room}` });
  }
  if (doc !== "oauth-authorization-server" && doc !== "openid-configuration") throw new HubError(404, "not found");
  return reply(200, {
    issuer: address,
    authorization_endpoint: `${address}/authorize`,
    token_endpoint: `${address}/token`,
    registration_endpoint: `${address}/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
  });
}

const secretOf = (key: string, clientId: string) => mac(key, `secret:${clientId}`);

export async function oauthRoute(req: Request, action: string, key: string, who: { room: string; name: string }): Promise<Response> {
  if (action === "register" && req.method === "POST") {
    const b: any = await req.json().catch(() => null);
    const uris = (Array.isArray(b?.redirect_uris) ? b.redirect_uris : []).filter(allowedRedirect).slice(0, 10).map(String);
    if (!uris.length) return oauthError("invalid_redirect_uri", "this address is for Google Gemini only");
    const method = ["client_secret_basic", "client_secret_post"].includes(b.token_endpoint_auth_method) ? b.token_endpoint_auth_method : "none";
    const id = seal(key, "c", { r: uris, m: method === "none" ? 0 : 1 });
    return reply(201, {
      client_id: id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      ...(method === "none" ? {} : { client_secret: secretOf(key, id), client_secret_expires_at: 0 }),
      client_name: String(b.client_name ?? "Gemini").slice(0, 100),
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: method,
    });
  }

  if (action === "authorize") {
    const q = req.method === "POST" ? new URLSearchParams(await req.text()) : new URL(req.url, "http://localhost").searchParams;
    const get = (k: string) => q.get(k) ?? "";
    const client = open(key, "c", get("client_id"));
    // an unknown client or address gets no redirect: only a page
    if (!client) return page(400, req, "bad", who);
    const redirect = get("redirect_uri") || (client.r.length === 1 ? client.r[0] : "");
    if (!client.r.includes(redirect)) return page(400, req, "bad", who);
    const back = (params: Record<string, string>) => {
      const u = new URL(redirect);
      for (const [k, v] of Object.entries({ ...params, ...(get("state") ? { state: get("state") } : {}) })) u.searchParams.set(k, v);
      return new Response(null, { status: 302, headers: { location: u.href, "cache-control": "no-store" } });
    };
    if (get("response_type") !== "code") return back({ error: "unsupported_response_type" });
    // without PKCE only a client that has to prove itself with its secret
    if (get("code_challenge") ? get("code_challenge_method") !== "S256" : !client.m) return back({ error: "invalid_request", error_description: "PKCE with S256 is required" });
    if (req.method !== "POST") return page(200, req, "ask", who, [...q]);
    if (get("decision") !== "allow") return back({ error: "access_denied" });
    const code = seal(key, "k", { exp: Date.now() + CODE_MS, u: redirect, p: get("code_challenge"), c: mac(key, get("client_id")) });
    return back({ code });
  }

  if (action === "token" && req.method === "POST") {
    const body = new URLSearchParams(await req.text());
    let id = body.get("client_id") ?? "";
    let secret = body.get("client_secret") ?? "";
    const basic = /^Basic (.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    if (basic) {
      const [u = "", p = ""] = Buffer.from(basic, "base64").toString("utf8").split(":");
      id = decodeURIComponent(u);
      secret = decodeURIComponent(p);
    }
    const client = open(key, "c", id);
    if (!client || (client.m && !same(secret, secretOf(key, id)))) return oauthError("invalid_client", "unknown client", 401);
    const grant = body.get("grant_type");
    if (grant === "authorization_code") {
      const c = open(key, "k", body.get("code") ?? "");
      const verifier = body.get("code_verifier") ?? "";
      const proven = c?.p ? same(createHash("sha256").update(verifier).digest("base64url"), c.p) : !!client.m;
      if (!c || Number(c.exp) < Date.now() || c.c !== mac(key, id) || !proven || (body.get("redirect_uri") ?? c.u) !== c.u) {
        return oauthError("invalid_grant", "the code is wrong or too old: connect again");
      }
    } else if (grant === "refresh_token") {
      if (open(key, "r", body.get("refresh_token") ?? "")?.c !== mac(key, id)) return oauthError("invalid_grant", "connect again");
    } else return oauthError("unsupported_grant_type", "authorization_code or refresh_token");
    return reply(200, {
      access_token: seal(key, "a", { exp: Date.now() + ACCESS_S * 1000 }),
      token_type: "Bearer",
      expires_in: ACCESS_S,
      refresh_token: seal(key, "r", { c: mac(key, id) }),
    });
  }
  throw new HubError(404, "not found");
}

/** The page the person sees once: allow or not. */
function page(status: number, req: Request, kind: "ask" | "bad", who: { room: string; name: string }, fields: [string, string][] = []): Response {
  const ru = /^\s*ru\b/i.test(req.headers.get("accept-language") ?? "");
  const t = (en: string, r: string) => (ru ? r : en);
  const hidden = fields.filter(([k]) => k !== "decision").map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const body =
    kind === "bad"
      ? `<h1>${t("This sign-in link doesn't work", "Эта ссылка для входа не работает")}</h1><p>${t("Remove the app in Gemini and add it again with the link you were sent.", "Удалите приложение в Gemini и добавьте его снова по присланной вам ссылке.")}</p>`
      : `<h1>${t("Connect Gemini to", "Подключить Gemini к комнате")} «${esc(who.room)}»?</h1>` +
        `<p>${t(`Gemini will work in this room as <b>${esc(who.name)}</b>: read and change the shared project files, read the project memory and the team's messages, and write to the team.`, `Gemini будет работать в этой комнате как <b>${esc(who.name)}</b>: читать и менять общие файлы проекта, читать память проекта и сообщения команды, писать команде.`)}</p>` +
        `<form method="post">${hidden}<button name="decision" value="allow">${t("Allow", "Разрешить")}</button> <button class="no" name="decision" value="deny">${t("Cancel", "Отмена")}</button></form>`;
  return new Response(
    `<!doctype html><html lang="${ru ? "ru" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>collab hub</title>` +
      `<style>body{font:17px/1.5 system-ui,sans-serif;max-width:32rem;margin:12vh auto;padding:0 1.2rem;color:#111}h1{font-size:1.5rem}button{font:inherit;font-weight:600;padding:.6rem 1.4rem;border-radius:.7rem;border:1px solid #111;background:#111;color:#fff;cursor:pointer}.no{background:#fff;color:#111}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}button{background:#eee;color:#111}.no{background:#111;color:#eee;border-color:#777}}</style>${body}</html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer" } },
  );
}
