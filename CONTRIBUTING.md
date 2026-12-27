# Contributing

Ideas, bug reports and pull requests are welcome, in English or Russian.

- **Something doesn't work?** Run `/collab:doctor` (or `collab-hub doctor`) and open an
  [issue](https://github.com/Lipstickbot/ai-collab-hub/issues/new/choose) with what it says. Never paste a room link:
  it contains the key. Security problems: see [SECURITY.md](SECURITY.md).
- **Be kind:** see the [code of conduct](CODE_OF_CONDUCT.md).
- **A change:** for anything bigger than a small fix, open an issue first, so nobody works for nothing.

```bash
npm install
npm test              # unit and end-to-end tests
npm run test:network  # three folders editing at once on a network that keeps breaking
npm run build         # also refreshes plugin/lib and cloudflare/worker.mjs: commit them with your change
```

The only binary here, `plugin/bin/collab-hub.exe`, is built from `launcher` with Go 1.24.7: `npm run build:launcher`
gives exactly the same file, and CI checks it.

Where things are: `src/hub` (the server and the room's page), `src/sync.ts` (folder sync), `src/mcp` (the tools AIs
use), `plugin` and `commands` (Claude Code and Gemini), `extension` (the browser extension).

What you send is published under the project's [MIT license](LICENSE). Changes written with an AI are fine: say so, and
check that you understand them and that the tests pass.
