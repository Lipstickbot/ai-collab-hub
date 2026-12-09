// Best-effort removal of secrets from text that is about to be shared with the room (chat, messages).
// It catches the common formats; it is not a guarantee, so the docs still say "don't paste secrets".

const RULES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]"],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g, "[REDACTED]"], // OpenAI / Anthropic
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/g, "[REDACTED]"],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/g, "[REDACTED]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]"], // AWS access key id
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, "[REDACTED]"], // Google API key
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/g, "[REDACTED]"], // Slack
  [/\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g, "Bearer [REDACTED]"],
  // room keys inside invite links and remote MCP URLs
  [/(\/join\/[\w-]+#)[\w-]{16,}/g, "$1[REDACTED]"],
  [/(\/mcp\/[\w-]+\/)[\w-]{16,}/g, "$1[REDACTED]"],
  // key = value / "password": "value"
  [/((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[:=]\s*)(["']?)[^\s"',;]{6,}\2/gi, "$1$2[REDACTED]$2"],
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return out;
}
