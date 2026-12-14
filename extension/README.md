# Browser extension (ChatGPT, claude.ai, Gemini)

Connects ChatGPT, claude.ai and Gemini in the browser to your ai-collab-hub room, in both directions:

- **⤵ Team** puts what your teammates did (and, the first time in a chat, the project memory) into your message
  box, so this AI knows it. You see the text and press send yourself.
- **The badge** shares the conversations **you choose** with the room, so teammates and their AIs can read
  them and continue where you stopped.

## Install (Chrome, Edge, Brave, Arc)

1. Download **`ai-collab-hub-extension.zip`** from the [latest release](https://github.com/Lipstickbot/ai-collab-hub/releases/latest)
   and unzip it (or use this `extension` folder from a copy of the repository).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped folder.
3. Click the extension icon, paste your invite link (with a personal invite your name is filled in), **Save**.

## Use

- **⤵ Team** (bottom-right, next to the badge) shows how many new things happened in the room since this chat
  last got them. Click it before you write: the news lands at the top of the message box, your own text stays
  below. Each chat keeps track of what it has already received. When you send such a message from a shared
  chat, only your own words are shared, not the news (the room already has it).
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

## When a site changes its layout

How to find messages, the "still answering" indicator and the message box on each site is data, not code:
[`sites.json`](sites.json). Your hub serves its own copy at `/extension/sites.json`; the extension checks it
every few hours and uses whichever has the higher `version`. So a fix reaches every user as soon as the hub is
upgraded (or started with `collab-hub serve --sites-file my-sites.json`), without a new extension release.
If the extension finds no messages on a chat page you shared, the badge turns red and says it can't read the
page, instead of silently sharing nothing.
