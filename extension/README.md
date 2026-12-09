# Browser extension (ChatGPT, claude.ai, Gemini)

Shares the conversations **you choose** with your ai-collab-hub room. Your teammates and their AIs can
then read them and continue where you stopped. This is the automatic option for AIs used in the browser,
which offer no hooks of their own.

## Install (Chrome, Edge, Brave, Arc)

1. Open `chrome://extensions`, turn on **Developer mode**.
2. **Load unpacked** and pick this `extension` folder.
3. Click the extension icon, paste the room's invite link and your name, **Save**.

## Use

- On a ChatGPT / claude.ai / Gemini chat page, a badge in the bottom-right corner shows whether this chat is
  shared. Click it to connect the chat: **the whole existing conversation is shared** (so older chats can be
  handed over too), then new messages are shared as soon as the AI finishes answering.
- Chats you didn't connect are never read or sent.
- Secrets (API keys, tokens, passwords, private keys) are masked in the browser before sending, and again on the hub.
- Start a message with `#private` to keep that exchange out of the room.
- Click the badge again to stop sharing. Remove something already shared with `collab-hub chat delete`.

The popup also shows a remote MCP URL ending in `&chat=auto`. Add it as a custom connector in ChatGPT or
claude.ai, and that AI can also read teammates' updates and edit the shared files. Because of `chat=auto`, it
won't log the conversation a second time.

If a site changes its layout and messages stop being picked up, the selectors to update are all in the
`SITES` table at the top of `content.js`.
