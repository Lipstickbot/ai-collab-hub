# Privacy policy

ai-collab-hub is free, open-source software (MIT). It has no company server, no accounts and no analytics:
the authors receive none of your data. This page covers the command-line tool, the Claude Code plugin, the
Gemini CLI extension and the browser extension.

## Where your data goes

Everything goes to **one place only: the room server (the "hub") named in your invite link**. Usually that is
the computer of the person who started the room, or a server they host. Whoever runs the hub can read what is
stored on it, and so can everyone in the room. Only join rooms of people you trust.

Two other connections carry none of your data: at most once an hour the tool asks GitHub for the latest version
(`raw.githubusercontent.com`, or its mirror `cdn.jsdelivr.net` when GitHub doesn't answer) and, if there is one, downloads
it from this repository and checks every file against the published SHA-256 list. It then also refreshes the Claude
app's copy of this plugin's marketplace (`git pull` in `~/.claude/plugins/marketplaces/ai-collab-hub`, from GitHub), so
the app can update the plugin's commands (`COLLAB_NO_SELF_UPDATE=1`: only tell me; `COLLAB_NO_UPDATE_CHECK=1`: don't
check). A room opened to the internet
uses a free tunnel service: a Cloudflare quick tunnel (`trycloudflare.com`), or where that doesn't work from your
network, localhost.run, Pinggy or Serveo (over SSH). The service relays the room's traffic to your computer, the same way
Cloudflare serves many websites. So that friends' computers can follow the room when this temporary address changes,
the computer hosting the room posts the address, signed with the room's key, to the public notice board `ntfy.sh` under a
topic that only people in the room can work out; their computers read it there when the old address stops answering.
Only the address is posted, nothing that lets anyone in (`COLLAB_RENDEZVOUS=off` turns this off). Where this computer
can't resolve a tunnel's name, it is looked up through public DNS servers (Cloudflare, Google, Yandex, Quad9;
`COLLAB_NO_DNS_FALLBACK=1` turns that off). Use `--local` or your own hub if you don't want any of this.

A hub on your own server can keep a backup of its data (`COLLAB_BACKUP_REPO`): a copy of its database, encrypted
(AES-256-GCM) with a key derived from your password, saved in the private GitHub repository you name, with the token you
give it. Only you have both the repository and the password.

## What is shared

- **Project files** in the folder you connect to a room, except `.env*`, `*.pem`, `*.key`, `.git/`,
  `node_modules/`, files in `.gitignore`, and per-computer AI settings. Files that contain a known kind of API key
  are not uploaded until you confirm.
- **Your conversations with your AI**, so teammates can continue where you stopped: your messages and a summary
  or the text of the AI's answers. You can turn this off per room (`shareChat: false`), leave out one exchange by
  writing `#private`, and take back what was shared (`collab_unshare` or the room page).
- **Project memory** and messages that you or your AI write to the room.
- Your **name in the room** and which AI tool you use.

Before anything leaves your computer, values that look like keys, tokens or passwords are replaced with
`[REDACTED]`, and invisible characters are removed.

## Browser extension

- It runs only on chatgpt.com, chat.openai.com, claude.ai and gemini.google.com, and talks only to the hub in the
  invite link you enter. It asks for permission to reach that one hub.
- It reads a chat **only after you click the badge on that chat**, and stops when you click it again. It doesn't
  read other sites, other chats or your browsing history.
- **⤵ Team** puts your teammates' news into your message box. It never presses send: you decide.
- It stores the invite link, your name and which chats you connected in the browser's local extension storage.
- Before you can connect it to a room, it shows what it shares and asks you to agree.
- It doesn't sell or transfer data, use it for advertising or credit decisions, or let people read it except as
  described here (Chrome Web Store Limited Use).

## Keeping and deleting data

Data stays on the hub until the room's owner deletes the room (the Team tab of its page, `collab-hub delete-room`, or ask
your AI), or whoever runs the hub deletes its data folder (`~/.collab-hub` by default, or the `--data` folder). Deleting a room
removes its files with their history, conversations, memory, tasks and links from the hub. A server on Cloudflare: Cloudflare
itself keeps a recovery log of the database for up to 30 days. Copies in people's folders stay with them. Remove a person with `collab-hub invite revoke`. Uninstalling the extension
deletes its local storage.

## Contact

Questions and requests: open an issue at https://github.com/Lipstickbot/ai-collab-hub/issues.
