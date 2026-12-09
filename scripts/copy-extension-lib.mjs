// The extension reuses the compiled secret-masking module, so both sides mask the same way.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const src = readFileSync(new URL("../dist/redact.js", import.meta.url), "utf8").replace(/\n\/\/# sourceMappingURL=.*\n?$/, "\n");
mkdirSync(new URL("../extension/lib/", import.meta.url), { recursive: true });
writeFileSync(new URL("../extension/lib/redact.js", import.meta.url), "// Generated from src/redact.ts by `npm run build`. Do not edit.\n" + src);
