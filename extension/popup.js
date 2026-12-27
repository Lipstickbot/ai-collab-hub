// what the person sees, in Russian for Russian browsers
const RU = {
  "Shares the ChatGPT, Claude or Gemini chats you choose with your room, so teammates and their AIs can continue where you stopped. Click the badge on a chat page to share that chat; click ⤵ Team to put what your teammates did into your message.": "Делится выбранными чатами ChatGPT, Claude или Gemini с вашей комнатой, чтобы команда и её ИИ могли продолжить с того же места. Нажмите значок на странице чата, чтобы поделиться им; нажмите «⤵ Команда», чтобы вставить в сообщение новости команды.",
  "Room invite link": "Ссылка на комнату",
  "Your name": "Ваше имя",
  "(not needed with a personal invite)": "(не нужно, если ссылка личная)",
  "What this extension sends, and where": "Что расширение отправляет и куда",
  "Only the chats you choose, by clicking the badge on that chat: your messages and the AI's answers.": "Только чаты, которые вы выбрали, нажав на значок: ваши сообщения и ответы ИИ.",
  "They go only to the room server in your invite link, never to us or anyone else. Your teammates in that room can read them.": "Они идут только на сервер комнаты из вашей ссылки, не к нам и не к кому-то ещё. Их может читать ваша команда в этой комнате.",
  "Messages with #private and anything that looks like a key or password are left out or masked.": "Сообщения с #private не отправляются, а всё похожее на ключ или пароль скрывается.",
  "It reads nothing else: no other sites, no other chats, no browsing history. Stop sharing a chat by clicking its badge again.": "Больше ничего не читает: ни другие сайты, ни другие чаты, ни историю браузера. Чтобы перестать делиться чатом, нажмите на значок ещё раз.",
  "I understand and agree.": "Мне понятно, я согласен(на).",
  "Details:": "Подробнее:",
  "privacy policy": "политика конфиденциальности",
  "Save": "Сохранить",
  "To let this AI also read and edit the shared project, add this as a custom connector (MCP) in ChatGPT or claude.ai. It's secret: it contains the room key.": "Чтобы этот ИИ мог ещё читать и менять общий проект, добавьте этот адрес как свой коннектор (MCP) в ChatGPT или claude.ai. Никому его не показывайте: в нём ключ комнаты.",
  "Connected to room {0} as {1}.": "Комната {0} подключена, вы — {1}.",
  "Please read what the extension sends and tick “I agree” first.": "Сначала прочитайте, что отправляет расширение, и отметьте согласие.",
  "The extension needs permission to talk to your hub.": "Расширению нужно разрешение на связь с вашим сервером.",
  "Could not connect.": "Не удалось подключиться.",
  "Saved: you are {0}. Open a chat and click the badge to share it.": "Сохранено: вы — {0}. Откройте чат и нажмите значок, чтобы поделиться им.",
};
const isRu = /^ru(-|$)/i.test(navigator.language || "");
const say = (t, ...a) => ((isRu && RU[t]) || t).replace(/\{(\d)\}/g, (_, i) => a[i]);
if (isRu) {
  document.documentElement.lang = "ru";
  for (const e of document.querySelectorAll("body *")) if (!e.children.length && RU[e.textContent.trim()]) e.textContent = RU[e.textContent.trim()];
}

const $ = (id) => document.getElementById(id);
const status = (t, cls) => { $("status").textContent = t; $("status").className = cls ?? ""; };

async function showMcp() {
  const r = await chrome.runtime.sendMessage({ type: "mcpUrl" });
  if (r?.url) { $("mcpUrl").textContent = r.url; $("mcp").hidden = false; }
}

chrome.storage.local.get(["config", "consent"]).then(({ config, consent }) => {
  if (consent) { $("consent").checked = true; $("consentBox").hidden = true; }
  if (config) {
    $("invite").value = `${config.hub}/join/${config.room}#${config.key}`;
    $("name").value = config.name;
    status(say("Connected to room {0} as {1}.", config.room, config.name), "ok");
    showMcp();
  }
});

$("save").addEventListener("click", async () => {
  try {
    if (!$("consent").checked) return status(say("Please read what the extension sends and tick “I agree” first."), "err");
    const origin = new URL($("invite").value.trim()).origin;
    // ask for access to this hub only (needs the click as a user gesture)
    if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      const ok = await chrome.permissions.request({ origins: [origin + "/*"] });
      if (!ok) return status(say("The extension needs permission to talk to your hub."), "err");
    }
    const r = await chrome.runtime.sendMessage({ type: "configure", invite: $("invite").value, name: $("name").value, consent: true });
    if (!r?.ok) return status(r?.error ?? say("Could not connect."), "err");
    $("name").value = r.name;
    $("consentBox").hidden = true;
    status(say("Saved: you are {0}. Open a chat and click the badge to share it.", r.name), "ok");
    showMcp();
  } catch (e) {
    status(String(e.message ?? e), "err");
  }
});
