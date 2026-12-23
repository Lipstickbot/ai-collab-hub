// What keeps a hub on the open internet safe: names nobody can borrow, limits on guessing the password, answers that
// browsers treat carefully, and plain words when the hosting's free allowance is used up.
import { HubError } from "../api.js";
import { stripHidden } from "../redact.js";

/** A person's name as it is kept: no invisible characters (two names that look the same), no line breaks. */
export function cleanName(name: unknown): string {
  // eslint-disable-next-line no-control-regex
  return stripHidden(String(name ?? "")).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\s]+/g, " ").trim();
}

/** The names the hub itself uses: "hub" writes the room's own notes, "viewer" is the page without a name. */
export const reservedName = (name: string) => /^(hub|viewer)$/i.test(name);

/** Wrong passwords per address: after a few, no more tries for a while (the right one neither). */
export class Attempts {
  private seen = new Map<string, { n: number; until: number }>();
  constructor(private max = 10, private forMs = 10 * 60_000) {}

  /** Throws when this address has to wait. */
  check(who: string) {
    const a = this.seen.get(who);
    if (a && a.until <= Date.now()) this.seen.delete(who);
    else if (a && a.n >= this.max) {
      const e = new HubError(429, `too many wrong passwords: try again in ${Math.ceil((a.until - Date.now()) / 60_000)} min`);
      e.retryAfter = Math.ceil((a.until - Date.now()) / 1000);
      throw e;
    }
  }

  wrong(who: string) {
    if (this.seen.size > 5000) this.seen.clear();
    const a = this.seen.get(who);
    if (a) a.n++;
    else this.seen.set(who, { n: 1, until: Date.now() + this.forMs });
  }
}

/** Seconds until the free plan's allowances start again (midnight UTC). */
export const untilMidnightUtc = (now = Date.now()) => Math.ceil((86_400_000 - (now % 86_400_000)) / 1000);

/** An error of the hosting, not of the hub: what to tell people, or null. */
export function hostingError(err: any): HubError | null {
  const m = String(err?.message ?? err);
  const make = (status: number, text: string, retryAfter: number) => {
    const e = new HubError(status, text);
    e.retryAfter = retryAfter;
    return e;
  };
  if (/free tier|exceeded allowed|spending (cap|limit)/i.test(m)) {
    return make(503, "the server has used up today's free allowance at Cloudflare: it works again after 00:00 UTC. Nothing is lost: files you change stay on disk and are shared then", untilMidnightUtc());
  }
  if (/SQLITE_FULL|database or disk is full/i.test(m)) {
    return make(507, "the server's storage is full: delete rooms you no longer need (collab-hub delete-room), or give the server more space", 3600);
  }
  if (/overloaded/i.test(m)) return make(503, "the server is overloaded: try again in a moment", 15);
  if (err?.retryable || /durable object|internal error; reference|network connection lost/i.test(m)) return make(503, "the server is restarting: try again in a moment", 3);
  return null;
}

/** For every answer: never guess its type, never keep it, never say where a link with a key was opened from. */
export const SAFE_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
};

/** For the room's page: only its own script runs, it talks only to its own hub, and no other site can put it in a frame. */
export function pageHeaders(nonce: string, hub: string): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "content-security-policy":
      `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' data: blob:; ` +
      `connect-src 'self'${/^https?:\/\/[^\s;,'"]+$/.test(hub) ? ` ${hub}` : ""}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
}
