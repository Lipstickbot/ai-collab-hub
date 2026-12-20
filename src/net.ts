// fetch that still works where this computer's DNS can't resolve a tunnel's address (some providers can't resolve
// *.trycloudflare.com, for example): the name is then looked up through public DNS servers and the request goes to that
// IP, with the certificate still checked against the real name.
import { Resolver } from "node:dns/promises";
import { request } from "node:https";

const PUBLIC_DNS = ["1.1.1.1", "8.8.8.8", "77.88.8.8", "9.9.9.9"];
const DNS_FAILURE = new Set(["ENOTFOUND", "EAI_AGAIN", "EAI_FAIL", "ENODATA"]);

export function dnsFailed(e: any): boolean {
  for (let x = e; x; x = x.cause) if (DNS_FAILURE.has(x.code)) return true;
  return false;
}

async function resolvePublic(host: string): Promise<string | null> {
  const r = new Resolver({ timeout: 3000, tries: 1 });
  r.setServers(PUBLIC_DNS);
  return r.resolve4(host).then((a) => a[0] ?? null, () => null);
}

export async function robustFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (e) {
    const url = new URL(String(input));
    if (url.protocol !== "https:" || !dnsFailed(e) || process.env.COLLAB_NO_DNS_FALLBACK) throw e;
    const ip = await resolvePublic(url.hostname);
    if (!ip) throw e;
    return viaIp(url, ip, init);
  }
}

function viaIp(url: URL, ip: string, init: RequestInit): Promise<Response> {
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((v, k) => (headers[k] = v));
  headers.host = url.host;
  const body = init.body === undefined || init.body === null ? undefined : String(init.body);
  if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));
  return new Promise((ok, fail) => {
    const req = request(
      {
        host: ip,
        port: url.port || 443,
        servername: url.hostname,
        path: url.pathname + url.search,
        method: init.method ?? "GET",
        headers,
        signal: init.signal ?? undefined,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", fail);
        res.on("end", () => {
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h.set(k, Array.isArray(v) ? v.join(", ") : String(v));
          const status = res.statusCode ?? 502;
          ok(new Response([101, 204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: h }));
        });
      },
    );
    req.on("error", fail);
    req.end(body);
  });
}
