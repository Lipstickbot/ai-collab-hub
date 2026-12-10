// Generated from src/redact.ts by `npm run build`. Do not edit.
// Secret detection and masking. Pure functions, no Node APIs: the browser extension uses this file too.
//
// Defence in depth:
//  1. known secret formats (API keys of OpenAI/Anthropic/GitHub/AWS/Google/Slack/Stripe, private keys, JWTs...)
//  2. credentials in URLs and `password = ...`-style assignments
//  3. any long random-looking token (high Shannon entropy), whatever its format
//  4. the exact values found in the user's own .env files (passed in as `literals`)
// Masking runs on the user's machine before anything is sent, and again on the hub.
const KNOWN = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]"],
    [/\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}/g, "[REDACTED]"], // OpenAI / Anthropic / generic sk-
    [/\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g, "[REDACTED]"], // Stripe
    [/\bgithub_pat_[A-Za-z0-9_]{30,}/g, "[REDACTED]"],
    [/\bgh[pousr]_[A-Za-z0-9]{30,}/g, "[REDACTED]"],
    [/\bglpat-[A-Za-z0-9_-]{20,}/g, "[REDACTED]"], // GitLab
    [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[REDACTED]"], // AWS access key id
    [/\bAIza[0-9A-Za-z_-]{35}\b/g, "[REDACTED]"], // Google API key
    [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, "[REDACTED]"], // Slack
    [/\bhf_[A-Za-z0-9]{30,}/g, "[REDACTED]"], // Hugging Face
    [/\bnpm_[A-Za-z0-9]{36}\b/g, "[REDACTED]"],
    [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[REDACTED JWT]"],
];
const CONTEXTUAL = [
    [/\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g, "Bearer [REDACTED]"],
    // credentials inside URLs: scheme://user:password@host
    [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi, "$1[REDACTED]@"],
    // room keys inside invite links and remote MCP URLs
    [/(\/join\/[\w-]+#)[\w-]{16,}/g, "$1[REDACTED]"],
    [/(\/mcp\/[\w-]+\/)[\w-]{16,}/g, "$1[REDACTED]"],
    // key = value / "password": "value"
    [/((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*)(["']?)[^\s"',;]{6,}\2/gi, "$1$2[REDACTED]$2"],
];
/** Shannon entropy in bits per character. */
export function entropy(s) {
    const freq = new Map();
    for (const c of s)
        freq.set(c, (freq.get(c) ?? 0) + 1);
    let h = 0;
    for (const n of freq.values()) {
        const p = n / s.length;
        h -= p * Math.log2(p);
    }
    return h;
}
/** A long token that looks machine-generated: mixed letters and digits, high entropy, not a plain hex hash. */
export function looksRandom(token) {
    if (token.length < 24)
        return false;
    if (/^[0-9a-f-]+$/i.test(token))
        return false; // commit hashes, checksums, UUIDs
    const digits = /[0-9]/.test(token), upper = /[A-Z]/.test(token), lower = /[a-z]/.test(token);
    if (!digits || !upper || !lower)
        return false;
    // Random strings use almost every character once; identifiers repeat letters. Compare with the maximum
    // entropy possible for this length.
    const h = entropy(token);
    return h >= 4.0 && h / Math.log2(token.length) >= 0.86;
}
function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
// Characters a person can't see but an AI reads: zero-width spaces, word joiners, bidi overrides
// ("Trojan Source") and Unicode tag characters, a known way to hide instructions in text. Zero-width
// (non-)joiners stay (emoji and several scripts need them), and so do tag characters inside a flag emoji.
const HIDDEN = /[\u200B\u2060-\u2064\uFEFF\u202A-\u202E\u2066-\u2069\uFFF9-\uFFFB]|(?<!\u{1F3F4}[\u{E0020}-\u{E007E}]*)[\u{E0000}-\u{E007F}]/gu;
/** Remove invisible characters that could hide text from the people in the room. */
export function stripHidden(text) {
    return text.replace(HIDDEN, "");
}
/** Mask secrets in text that is about to be shared (chat turns, messages, memory); drops hidden characters too. */
export function redactSecrets(text, literals = []) {
    let out = stripHidden(text);
    for (const lit of literals)
        if (lit.length >= 6)
            out = out.replace(new RegExp(escapeRe(lit), "g"), "[REDACTED]");
    for (const [re, rep] of KNOWN)
        out = out.replace(re, rep);
    for (const [re, rep] of CONTEXTUAL)
        out = out.replace(re, rep);
    out = out.replace(/[A-Za-z0-9_+=-]{24,}/g, (tok) => (looksRandom(tok) ? "[REDACTED]" : tok));
    return out;
}
/**
 * High-confidence check for file contents (code legitimately contains long identifiers and hashes,
 * so only well-known key formats and the user's own .env values count). Returns short descriptions.
 */
export function findSecretsInFile(content, literals = []) {
    if (content.includes("collab:allow-secrets"))
        return [];
    const found = [];
    for (const [re] of KNOWN) {
        re.lastIndex = 0;
        const m = re.exec(content);
        if (m)
            found.push(m[0].slice(0, 12) + "…");
    }
    for (const lit of literals)
        if (lit.length >= 8 && content.includes(lit))
            found.push(`a value from your .env (${lit.slice(0, 3)}…)`);
    return found;
}
/** Marker a person can put in a message to keep that exchange out of the room. */
export function isPrivate(text) {
    return /(^|\s)#private(\s|$|[.,!?])/i.test(text);
}
