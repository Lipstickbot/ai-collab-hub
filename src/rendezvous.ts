// Finding a room again when its address changes.
//
// A room hosted on someone's computer is reachable through a temporary tunnel, whose address changes every time the
// tunnel is reopened. So that friends never have to ask for a new link, the computer hosting the room posts its current
// address to a public notice board (ntfy.sh by default; COLLAB_RENDEZVOUS lists others, "off" turns it off), under a
// topic nobody can guess, signed with the room's private key. When a friend's AI can't reach the room, it reads the
// board, checks the signature with the room's public key (which it got when it joined) and reconnects to the new
// address by itself. Only the address is posted: nothing that lets anyone into the room.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { join } from "node:path";
import { robustFetch } from "./net.js";

export interface SignedAddress {
  /** The room's current address. */
  u: string;
  /** When it was posted (ms). */
  t: number;
  /** Ed25519 signature over room, address and time. */
  s: string;
}

export function rendezvousBases(): string[] {
  const v = process.env.COLLAB_RENDEZVOUS;
  if (v !== undefined && /^(off|0|false|no|)$/i.test(v.trim())) return [];
  return (v ?? "https://ntfy.sh")
    .split(",")
    .map((x) => x.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/** A new key pair for a room: the private key stays on the hub, the public key goes to everyone in the room. */
export function newRoomKeys(): { pub: string; priv: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    pub: publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
    priv: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
  };
}

export function topicFor(room: string, pub: string): string {
  return "aich-" + createHash("sha256").update(`ai-collab-hub\n${room}\n${pub}`).digest("hex").slice(0, 40);
}

const signed = (room: string, u: string, t: number) => Buffer.from(`ai-collab-hub address\n${room}\n${u}\n${t}`);

export function signAddress(room: string, priv: string, u: string, t = Date.now()): SignedAddress {
  const key = createPrivateKey({ key: Buffer.from(priv, "base64url"), format: "der", type: "pkcs8" });
  return { u, t, s: sign(null, signed(room, u, t), key).toString("base64url") };
}

export function checkAddress(room: string, pub: string, m: any): m is SignedAddress {
  if (!m || typeof m.u !== "string" || typeof m.t !== "number" || typeof m.s !== "string") return false;
  if (!/^https?:\/\/[^\s/]+$/i.test(m.u)) return false;
  try {
    const key = createPublicKey({ key: Buffer.from(pub, "base64url"), format: "der", type: "spki" });
    return verify(null, signed(room, m.u, m.t), key, Buffer.from(m.s, "base64url"));
  } catch {
    return false;
  }
}

/** Post the room's signed address to every notice board. Returns how many took it. */
export async function postAddress(room: string, pub: string, msg: SignedAddress): Promise<number> {
  const topic = topicFor(room, pub);
  let ok = 0;
  await Promise.all(
    rendezvousBases().map((b) =>
      robustFetch(`${b}/${topic}`, { method: "POST", body: JSON.stringify(msg), signal: AbortSignal.timeout(10_000) })
        .then((r) => void (r.ok && ok++))
        .catch(() => {}),
    ),
  );
  return ok;
}

/** The newest correctly signed address on the notice boards, if any. */
export async function lookupAddress(room: string, pub: string): Promise<SignedAddress | null> {
  const topic = topicFor(room, pub);
  let best: SignedAddress | null = null;
  await Promise.all(
    rendezvousBases().map(async (b) => {
      const text = await robustFetch(`${b}/${topic}/json?poll=1&since=all`, { signal: AbortSignal.timeout(10_000) })
        .then((r) => (r.ok ? r.text() : ""))
        .catch(() => "");
      for (const line of text.split("\n")) {
        let m: any;
        try {
          const ev = JSON.parse(line);
          m = JSON.parse(ev.message ?? "");
        } catch {
          continue;
        }
        if (checkAddress(room, pub, m) && (!best || m.t > best.t)) best = m;
      }
    }),
  );
  return best;
}

/** Whether a collab hub answers at `url`. */
export async function hubAnswers(url: string, ms = 8000): Promise<boolean> {
  return robustFetch(url, { signal: AbortSignal.timeout(ms) })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: any) => j?.name === "ai-collab-hub")
    .catch(() => false);
}

/** Rooms whose new address this process already found (old address -> new), so every client here follows at once. */
const moved = new Map<string, string>();
const lastLook = new Map<string, number>();

/**
 * The room's address has stopped answering: find where it is now. Returns the new address, saved in the folder's
 * config so every later session uses it, or null (the room isn't up anywhere, or nobody posted a new address).
 */
export async function findRoomAgain(c: { hub: string; room: string; rendezvous?: string; root?: string }): Promise<string | null> {
  const known = moved.get(`${c.room} ${c.hub}`);
  if (known) return known;
  if (!c.rendezvous || !rendezvousBases().length) return null;
  // the computer hosting the room restarts it itself: it never moves to the room's public address
  if (c.root) {
    const { readFile } = await import("node:fs/promises");
    const saved = await readFile(join(c.root, ".collab", "config.json"), "utf8").then(JSON.parse, () => ({}));
    if (saved.hostedHub) return null;
  }
  const k = `${c.room} ${c.rendezvous}`;
  const gap = Number(process.env.COLLAB_RENDEZVOUS_GAP_MS ?? 20_000);
  if (Date.now() - (lastLook.get(k) ?? 0) < gap) return null;
  lastLook.set(k, Date.now());
  const found = await lookupAddress(c.room, c.rendezvous);
  if (!found || found.u === c.hub.replace(/\/+$/, "") || !(await hubAnswers(found.u))) return null;
  moved.set(`${c.room} ${c.hub}`, found.u);
  if (c.root) {
    const { updateJson } = await import("./config.js");
    await updateJson(join(c.root, ".collab", "config.json"), (d) => {
      if (d.room === c.room) d.hub = found.u;
    }).catch(() => {});
  }
  return found.u;
}
