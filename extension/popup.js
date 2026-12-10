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
    status(`Connected to room ${config.room} as ${config.name}.`, "ok");
    showMcp();
  }
});

$("save").addEventListener("click", async () => {
  try {
    if (!$("consent").checked) return status("Please read what the extension sends and tick \u201cI agree\u201d first.", "err");
    const origin = new URL($("invite").value.trim()).origin;
    // ask for access to this hub only (needs the click as a user gesture)
    if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      const ok = await chrome.permissions.request({ origins: [origin + "/*"] });
      if (!ok) return status("The extension needs permission to talk to your hub.", "err");
    }
    const r = await chrome.runtime.sendMessage({ type: "configure", invite: $("invite").value, name: $("name").value, consent: true });
    if (!r?.ok) return status(r?.error ?? "Could not connect.", "err");
    $("name").value = r.name;
    $("consentBox").hidden = true;
    status(`Saved: you are ${r.name}. Open a chat and click the badge to share it.`, "ok");
    showMcp();
  } catch (e) {
    status(String(e.message ?? e), "err");
  }
});
