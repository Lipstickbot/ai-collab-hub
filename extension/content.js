// Runs on ChatGPT, claude.ai and Gemini.
//  - Reads the conversation from the page and, for chats the person has connected to their room, hands new
//    messages to the background worker (which masks secrets and sends them). Nothing is sent from a chat until
//    the person clicks the badge to connect it.
//  - Shows how much happened in the room, and on click puts teammates' news (and the project memory) into the
//    message box, so this AI knows what the others did. The person reviews it and presses send themselves.
// How to find messages on each site is data (sites.json), which the hub can update; see background.js.
(() => {
  // what the person sees, in Russian for Russian browsers
  const RU = {
    "Put what your teammates did (and the project memory) into your message, so this AI knows it": "Вставить в ваше сообщение, что сделала команда (и память проекта), чтобы этот ИИ был в курсе",
    "Collab: not shared · click to share this chat": "Collab: чат не общий · нажмите, чтобы поделиться",
    "Collab: sharing this chat ✓": "Collab: чат общий ✓",
    "Collab: set up the room in the extension": "Collab: укажите комнату в расширении",
    "Collab: can't reach the room, retrying…": "Collab: комната не отвечает, пробую снова…",
    "Collab: can't read this page (the site changed?) · update the hub or extension": "Collab: не могу прочитать страницу (сайт изменился?) · обновите сервер или расширение",
    "Open the ai-collab-hub extension (toolbar icon) and paste your room's invite link first.": "Сначала откройте расширение ai-collab-hub (значок на панели браузера) и вставьте ссылку на комнату.",
    "Stop sharing this chat with the room? (Already shared messages stay; use `collab-hub chat delete` to remove them.)": "Перестать делиться этим чатом? (То, чем уже поделились, останется в комнате; удалить можно командой `collab-hub chat delete`.)",
    "Share this whole chat with your room, and keep sharing new messages?\n\nSecrets are masked automatically; exchanges marked #private are skipped.": "Поделиться всем этим чатом с комнатой, и новыми сообщениями тоже?\n\nПароли и ключи скрываются сами; сообщения с #private не отправляются.",
    "Nothing new from your team since you last added it to this chat.": "С прошлого раза у команды ничего нового.",
    "Couldn't find the message box on this page. The team's news was copied: paste it into your message.": "Не нашёл поле для сообщения на этой странице. Новости команды скопированы: вставьте их в сообщение сами.",
    "Couldn't get the room's news:": "Не удалось получить новости комнаты:",
    "⤵ Team": "⤵ Команда",
    "new": "нов.",
  };
  const tr = (s) => (/^ru(-|$)/i.test(navigator.language || "") && RU[s]) || s;
  const POLL_MS = 2000;
  const STABLE_POLLS = 2; // an answer counts as finished once its text stops changing for this many polls
  const PENDING_EVERY_MS = 15000; // how often to check the room for news
  const BLIND_AFTER_MS = 10000; // on a conversation page with no readable messages for this long: say so

  const text = (el) =>
    (el?.innerText ?? el?.textContent ?? "")
      .split("\n")
      .filter((l) => !/^\s*(Copy|Copy code|Edit|Retry|Share|Show more|Show drafts)\s*$/i.test(l))
      .join("\n")
      .trim();
  const inOrder = (items) =>
    items.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const safeAll = (sel) => {
    try {
      return [...document.querySelectorAll(sel)];
    } catch {
      return []; // a bad selector from sites.json must not break the page
    }
  };
  const safeOne = (sels) => {
    for (const s of sels ?? []) {
      const els = safeAll(s).filter((e) => !box.contains(e));
      const el = els.find((e) => e.offsetParent !== null) ?? els[0];
      if (el) return el;
    }
    return null;
  };

  let SITE = null; // this site's entry from sites.json

  /** Messages in page order: { role, el (outer), textEl }. */
  function readMessages() {
    const items = [];
    for (const role of ["user", "ai"]) {
      const found = [];
      for (const rule of SITE[role] ?? []) {
        for (const el of safeAll(rule.match)) found.push({ el, rule });
      }
      const els = found.map((f) => f.el);
      for (const f of found) {
        // keep the outermost match only (a reply can contain elements that match again)
        if (els.some((o) => o !== f.el && o.contains(f.el))) continue;
        if (items.some((i) => i.el === f.el)) continue;
        let inner = null;
        try {
          inner = f.rule.inner ? f.el.querySelector(f.rule.inner) : null;
        } catch { /* bad selector */ }
        items.push({ role, el: f.el, textEl: inner ?? f.el });
      }
    }
    return inOrder(items);
  }
  const isStreaming = () => (SITE.streaming ?? []).some((s) => safeAll(s).length > 0);
  const onConversationPage = () => {
    try {
      return !!SITE.conversationPath && new RegExp(SITE.conversationPath).test(location.pathname);
    } catch {
      return false;
    }
  };
  const convKey = () => location.hostname + location.pathname;

  // ---- UI: [ ⤵ team news ] [ share toggle ] -----------------------------------------------------
  const box = document.createElement("div");
  box.id = "collab-hub";
  Object.assign(box.style, {
    position: "fixed", right: "16px", bottom: "16px", zIndex: 2147483647, display: "flex", gap: "6px",
    font: "12px/1.4 system-ui, sans-serif", userSelect: "none",
  });
  const pill = (id) => {
    const b = document.createElement("div");
    b.id = id;
    Object.assign(b.style, { padding: "6px 12px", borderRadius: "999px", cursor: "pointer", boxShadow: "0 2px 8px rgba(0,0,0,.25)" });
    return b;
  };
  const badge = pill("collab-hub-badge");
  const news = pill("collab-hub-catchup");
  Object.assign(news.style, { background: "#2457c5", color: "#fff", display: "none" });
  news.title = tr("Put what your teammates did (and the project memory) into your message, so this AI knows it");
  box.append(news, badge);

  const setBadge = (state) => {
    const s = {
      off: [tr("Collab: not shared · click to share this chat"), "#444"],
      on: [tr("Collab: sharing this chat ✓"), "#16794a"],
      unconfigured: [tr("Collab: set up the room in the extension"), "#8a5a00"],
      error: [tr("Collab: can't reach the room, retrying…"), "#a32020"],
      blind: [tr("Collab: can't read this page (the site changed?) · update the hub or extension"), "#a32020"],
    }[state];
    badge.textContent = s[0];
    badge.style.background = s[1];
    badge.style.color = "#fff";
    badge.dataset.state = state;
  };
  const setNews = (count) => {
    news.dataset.count = String(count);
    news.textContent = count ? `${tr("⤵ Team")}: ${count} ${tr("new")}` : tr("⤵ Team");
    news.style.display = configured ? "block" : "none";
  };

  let linked = null; // { sharedCount } for the current conversation, or null
  let configured = false;
  let lastKey = convKey();
  let pageSince = Date.now();
  let lastPending = 0;
  const prev = new Map(); // element -> { text, stableFor }

  async function loadState() {
    const r = await chrome.runtime.sendMessage({ type: "state", convKey: convKey() });
    configured = !!r?.configured;
    linked = r?.linked ?? null;
    setBadge(!configured ? "unconfigured" : linked ? "on" : "off");
    setNews(Number(news.dataset.count ?? 0));
  }

  badge.addEventListener("click", async () => {
    if (!configured) return alert(tr("Open the ai-collab-hub extension (toolbar icon) and paste your room's invite link first."));
    if (linked) {
      if (!confirm(tr("Stop sharing this chat with the room? (Already shared messages stay; use `collab-hub chat delete` to remove them.)"))) return;
      await chrome.runtime.sendMessage({ type: "unlink", convKey: convKey() });
    } else {
      if (!confirm(tr("Share this whole chat with your room, and keep sharing new messages?\n\nSecrets are masked automatically; exchanges marked #private are skipped."))) return;
      await chrome.runtime.sendMessage({ type: "link", convKey: convKey(), title: document.title, service: SITE.service });
    }
    await loadState();
    tick();
  });

  news.addEventListener("click", async () => {
    const r = await chrome.runtime.sendMessage({ type: "catchup", convKey: convKey() });
    if (!r?.ok) return alert(tr("Couldn't get the room's news:") + " " + (r?.error ?? "unknown error"));
    setNews(0);
    if (!r.text) return alert(tr("Nothing new from your team since you last added it to this chat."));
    if (!insertIntoComposer(r.text + "\n\n")) {
      await navigator.clipboard?.writeText(r.text).catch(() => {});
      alert(tr("Couldn't find the message box on this page. The team's news was copied: paste it into your message."));
    }
  });

  /** Put text at the start of the message box, keeping what the person already typed. Returns success. */
  function insertIntoComposer(t) {
    const el = safeOne(SITE.composer);
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
      set.call(el, t + el.value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    // rich editors (ProseMirror on ChatGPT / claude.ai, Quill on Gemini): caret to the start, then paste,
    // which these editors turn into proper paragraphs; fall back to insertText, then to plain text
    const before = el.innerText;
    const sel = getSelection();
    const range = document.createRange();
    range.setStart(el, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    if (el.innerText !== before) return true;
    document.execCommand("insertText", false, t);
    if (el.innerText !== before) return true;
    el.textContent = t + el.textContent;
    el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    return el.innerText !== before;
  }

  // ---- reading and sharing -------------------------------------------------------------------
  let busy = false;
  async function tick() {
    if (busy || !SITE) return;
    busy = true;
    try {
      if (convKey() !== lastKey) {
        lastKey = convKey();
        pageSince = Date.now();
        prev.clear();
        lastPending = 0;
        await loadState();
      }
      if (configured && Date.now() - lastPending > PENDING_EVERY_MS) {
        lastPending = Date.now();
        chrome.runtime.sendMessage({ type: "pending", convKey: convKey() }).then((r) => r?.ok && setNews(r.count), () => {});
      }
      if (!linked) return;
      const msgs = readMessages();
      if (!msgs.length) {
        if (onConversationPage() && Date.now() - pageSince > BLIND_AFTER_MS) setBadge("blind");
        return;
      }
      if (badge.dataset.state === "blind") setBadge("on");
      const streaming = isStreaming();
      // find how many leading messages are final
      let ready = 0;
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        const t = text(m.textEl);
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
        const entries = msgs.slice(linked.sharedCount, ready).map((m) => ({ role: m.role, text: text(m.textEl) })).filter((e) => e.text);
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

  (async () => {
    const r = await chrome.runtime.sendMessage({ type: "sites" });
    const host = location.hostname;
    SITE = Object.values(r?.sites ?? {}).find((s) => (s.hosts ?? []).some((h) => host === h || host.endsWith("." + h)));
    if (!SITE) return;
    document.documentElement.appendChild(box);
    await loadState().catch(() => setBadge("unconfigured"));
    tick();
    setInterval(tick, POLL_MS);
    chrome.storage.onChanged.addListener(() => loadState());
  })();
})();
