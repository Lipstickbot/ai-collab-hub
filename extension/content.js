// Runs on ChatGPT, claude.ai and Gemini. Reads the conversation from the page and, for chats the person has
// connected to their room, hands new messages to the background worker (which masks secrets and sends them).
// Nothing is sent from a chat until the person clicks the badge to connect it.
(() => {
  const POLL_MS = 2000;
  const STABLE_POLLS = 2; // an answer counts as finished once its text stops changing for this many polls

  const text = (el) =>
    (el?.innerText ?? el?.textContent ?? "")
      .split("\n")
      .filter((l) => !/^\s*(Copy|Copy code|Edit|Retry|Share|Show more|Show drafts)\s*$/i.test(l))
      .join("\n")
      .trim();
  const inOrder = (els) => [...new Set(els)].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const all = (sel) => [...document.querySelectorAll(sel)];

  // Each site: how to find messages (in order) and whether an answer is still being written.
  // Selectors live here only, so a site redesign means updating one place.
  const SITES = {
    chatgpt: {
      service: "chatgpt",
      messages: () =>
        all("[data-message-author-role]").map((el) => ({
          role: el.getAttribute("data-message-author-role") === "user" ? "user" : "ai",
          el,
        })).filter((m) => ["user", "assistant"].includes(m.el.getAttribute("data-message-author-role"))),
      streaming: () => !!document.querySelector('[data-testid="stop-button"], button[aria-label*="Stop" i]'),
    },
    claude: {
      service: "claude.ai",
      messages: () => {
        const users = all('[data-testid="user-message"]');
        const ais = all(".font-claude-response, .font-claude-message, [data-testid='assistant-message']").filter(
          (el) => !el.parentElement?.closest(".font-claude-response, .font-claude-message, [data-testid='assistant-message']"),
        );
        return inOrder([...users, ...ais]).map((el) => ({ role: users.includes(el) ? "user" : "ai", el }));
      },
      streaming: () => !!document.querySelector('[data-is-streaming="true"]'),
    },
    gemini: {
      service: "gemini",
      messages: () => {
        const users = all("user-query");
        const ais = all("model-response");
        return inOrder([...users, ...ais]).map((el) => ({
          role: el.tagName.toLowerCase() === "user-query" ? "user" : "ai",
          el: el.querySelector(el.tagName.toLowerCase() === "user-query" ? ".query-text" : "message-content") ?? el,
        }));
      },
      streaming: () => !!document.querySelector('button[aria-label*="Stop" i]'),
    },
  };

  const host = location.hostname;
  const site = host.includes("claude.ai") ? SITES.claude : host.includes("gemini.google") ? SITES.gemini : SITES.chatgpt;
  const convKey = () => location.hostname + location.pathname;

  // ---- badge -------------------------------------------------------------------------------
  const badge = document.createElement("div");
  badge.id = "collab-hub-badge";
  Object.assign(badge.style, {
    position: "fixed", right: "16px", bottom: "16px", zIndex: 2147483647, padding: "6px 12px",
    borderRadius: "999px", font: "12px/1.4 system-ui, sans-serif", cursor: "pointer",
    boxShadow: "0 2px 8px rgba(0,0,0,.25)", userSelect: "none",
  });
  const setBadge = (state) => {
    const s = {
      off: ["Collab: not shared · click to share this chat", "#444", "#fff"],
      on: ["Collab: sharing this chat ✓", "#16794a", "#fff"],
      unconfigured: ["Collab: set up the room in the extension", "#8a5a00", "#fff"],
      error: ["Collab: can't reach the room, retrying…", "#a32020", "#fff"],
    }[state];
    badge.textContent = s[0];
    badge.style.background = s[1];
    badge.style.color = s[2];
    badge.dataset.state = state;
  };

  let linked = null; // { sharedCount } for the current conversation, or null
  let configured = false;
  let lastKey = convKey();
  const prev = new Map(); // element -> { text, stableFor }

  async function loadState() {
    const r = await chrome.runtime.sendMessage({ type: "state", convKey: convKey() });
    configured = !!r?.configured;
    linked = r?.linked ?? null;
    setBadge(!configured ? "unconfigured" : linked ? "on" : "off");
  }

  badge.addEventListener("click", async () => {
    if (!configured) return alert("Open the ai-collab-hub extension (toolbar icon) and paste your room's invite link first.");
    if (linked) {
      if (!confirm("Stop sharing this chat with the room? (Already shared messages stay; use `collab-hub chat delete` to remove them.)")) return;
      await chrome.runtime.sendMessage({ type: "unlink", convKey: convKey() });
    } else {
      if (!confirm("Share this whole chat with your room, and keep sharing new messages?\n\nSecrets are masked automatically; exchanges marked #private are skipped.")) return;
      await chrome.runtime.sendMessage({ type: "link", convKey: convKey(), title: document.title, service: site.service });
    }
    await loadState();
    tick();
  });

  // ---- reading and sharing -------------------------------------------------------------------
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      if (convKey() !== lastKey) {
        lastKey = convKey();
        prev.clear();
        await loadState();
      }
      if (!linked) return;
      const msgs = site.messages();
      const streaming = site.streaming();
      // find how many leading messages are final
      let ready = 0;
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        const t = text(m.el);
        const p = prev.get(m.el);
        const stableFor = p && p.text === t ? p.stableFor + 1 : 0;
        prev.set(m.el, { text: t, stableFor });
        const isLast = i === msgs.length - 1;
        const final = m.role === "user" || (t && stableFor >= STABLE_POLLS && !(isLast && streaming));
        if (!final) break;
        ready = i + 1;
      }
      if (ready < linked.sharedCount) linked.sharedCount = ready; // the person edited or regenerated: continue from here
      if (ready > linked.sharedCount) {
        const entries = msgs.slice(linked.sharedCount, ready).map((m) => ({ role: m.role, text: text(m.el) })).filter((e) => e.text);
        const r = await chrome.runtime.sendMessage({ type: "share", convKey: convKey(), entries, upTo: ready });
        if (r?.ok) {
          linked.sharedCount = ready;
          setBadge("on");
        } else setBadge("error");
      }
    } catch {
      setBadge("error");
    } finally {
      busy = false;
    }
  }

  document.documentElement.appendChild(badge);
  loadState().then(tick, () => setBadge("unconfigured"));
  setInterval(tick, POLL_MS);
  chrome.storage.onChanged.addListener(() => loadState());
})();
