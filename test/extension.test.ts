// Loads the real browser extension into Chromium and drives fake ChatGPT / claude.ai / Gemini pages
// (same markup the extension looks for) against a real hub. Skipped when Playwright isn't installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom, makeInvite } from "../src/client.js";

let playwright: any = null;
try {
  playwright = createRequire(import.meta.url)("playwright");
} catch { /* not installed */ }

const EXT = join(import.meta.dirname, "..", "extension");
let tmp: string, hub: Awaited<ReturnType<typeof startHub>>, room: { id: string; key: string };
let ctx: any, reader: HubClient, team: HubClient;

const PAGES: Record<string, { url: string; html: string; addTurn: string; streamTo: string; finish: string }> = {
  chatgpt: {
    url: "https://chatgpt.com/c/test-conv-1",
    html: `<main id="t">
      <div data-message-author-role="user"><div>Build a todo app</div></div>
      <div data-message-author-role="assistant"><div>Sure. Here is the plan.</div><button>Copy code</button></div>
    </main>
    <div id="prompt-textarea" class="ProseMirror" contenteditable="true"><p>my question</p></div>
    <script>
      // like ProseMirror: a paste becomes paragraphs at the caret
      document.getElementById("prompt-textarea").addEventListener("paste", (e) => {
        e.preventDefault();
        const ps = e.clipboardData.getData("text/plain").split("\\n").map((l) => { const p = document.createElement("p"); p.textContent = l; return p; });
        e.currentTarget.prepend(...ps);
      });
    </script>`,
    addTurn: `(q, a) => { const t = document.getElementById("t");
      t.insertAdjacentHTML("beforeend", '<div data-message-author-role="user"><div></div></div><div data-message-author-role="assistant"><div id="live"></div></div><button data-testid="stop-button">Stop</button>');
      t.querySelectorAll('[data-message-author-role="user"] div')[t.querySelectorAll('[data-message-author-role="user"]').length - 1].textContent = q;
      document.getElementById("live").textContent = a; }`,
    streamTo: `(a) => { document.getElementById("live").textContent = a; }`,
    finish: `() => { document.querySelector('[data-testid="stop-button"]').remove(); document.getElementById("live").removeAttribute("id"); }`,
  },
  claude: {
    url: "https://claude.ai/chat/test-conv-2",
    html: `<div id="t">
      <div data-testid="user-message">Build a todo app</div>
      <div class="font-claude-response"><p>Sure. Here is the plan.</p></div>
    </div>
    <div class="ProseMirror" contenteditable="true">my question</div>`,
    addTurn: `(q, a) => { const t = document.getElementById("t");
      const u = document.createElement("div"); u.setAttribute("data-testid", "user-message"); u.textContent = q; t.append(u);
      const r = document.createElement("div"); r.className = "font-claude-response"; r.id = "live"; r.setAttribute("data-is-streaming", "true"); r.textContent = a; t.append(r); }`,
    streamTo: `(a) => { document.getElementById("live").textContent = a; }`,
    finish: `() => { const r = document.getElementById("live"); r.setAttribute("data-is-streaming", "false"); r.removeAttribute("id"); }`,
  },
  gemini: {
    url: "https://gemini.google.com/app/test-conv-3",
    html: `<div id="t">
      <user-query><div class="query-text">Build a todo app</div></user-query>
      <model-response><message-content>Sure. Here is the plan.</message-content></model-response>
    </div>
    <rich-textarea><div class="ql-editor" contenteditable="true">my question</div></rich-textarea>`,
    addTurn: `(q, a) => { const t = document.getElementById("t");
      t.insertAdjacentHTML("beforeend", '<user-query><div class="query-text"></div></user-query><model-response><message-content id="live"></message-content></model-response><button aria-label="Stop response">Stop</button>');
      const qs = t.querySelectorAll(".query-text"); qs[qs.length - 1].textContent = q; document.getElementById("live").textContent = a; }`,
    streamTo: `(a) => { document.getElementById("live").textContent = a; }`,
    finish: `() => { document.querySelector('button[aria-label="Stop response"]').remove(); document.getElementById("live").removeAttribute("id"); }`,
  },
};

async function waitFor(fn: () => Promise<boolean>, what: string, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.fail(`timed out waiting for: ${what}`);
}

async function openChat(site: keyof typeof PAGES) {
  const p = PAGES[site];
  const page = await ctx.newPage();
  await page.route(p.url, (route: any) => route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><title>${site} test chat</title><body>${p.html}</body>` }));
  page.on("dialog", (d: any) => d.accept());
  await page.goto(p.url);
  return page;
}

before(async () => {
  if (!playwright) return;
  tmp = await mkdtemp(join(tmpdir(), "collab-ext-"));
  // the hub serves newer selectors than the bundled ones: ChatGPT messages may also look like .custom-user-msg
  const sites = JSON.parse(await readFile(join(EXT, "sites.json"), "utf8"));
  sites.version = 99;
  sites.sites.chatgpt.user.push({ match: ".custom-user-msg" });
  await writeFile(join(tmp, "sites.json"), JSON.stringify(sites));
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db"), sitesFile: join(tmp, "sites.json") });
  room = await createRoom(hub.url, "ext test");
  reader = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "reader" });
  ctx = await playwright.chromium.launchPersistentContext(join(tmp, "profile"), {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent("serviceworker");
  const extId = new URL(sw.url()).host;
  const popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.fill("#invite", makeInvite(hub.url, room.id, room.key));
  await popup.fill("#name", "alice");
  // nothing is connected before the person accepts what the extension shares
  await popup.click("#save");
  await popup.waitForSelector("#status.err");
  assert.match(await popup.textContent("#status"), /I agree/);
  await popup.check("#consent");
  await popup.click("#save");
  await popup.waitForSelector("#status.ok");
  assert.equal(await popup.isVisible("#consentBox"), false);
  team = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob", client: "claude-code" });
  assert.match(await popup.textContent("#mcpUrl"), /\/mcp\/.+&chat=auto$/);
  await popup.close();
});

after(async () => {
  await ctx?.close();
  await hub?.close();
  if (tmp) await rm(tmp, { recursive: true, force: true });
});

for (const site of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
  test(`extension shares a ${site} chat: history on connect, then each finished answer once`, { skip: !playwright && "playwright not installed" }, async () => {
    const page = await openChat(site);
    const badge = page.locator("#collab-hub-badge");
    await waitFor(async () => (await badge.getAttribute("data-state")) === "off", "badge shows 'not shared'");
    const before = (await reader.chatHistory({ author: "alice", limit: 500 })).length;

    await badge.click(); // connect this chat (confirm dialog is accepted)
    await waitFor(async () => (await badge.getAttribute("data-state")) === "on", "badge shows 'sharing'");
    const service = site === "claude" ? "claude.ai" : site;
    await waitFor(async () => {
      const h = await reader.chatHistory({ author: "alice", limit: 500 });
      return h.some((e) => e.client === service && e.type === "chat_ai" && e.text === "Sure. Here is the plan.");
    }, "existing conversation shared");
    const hist = (await reader.chatHistory({ author: "alice", limit: 500 })).slice(before);
    assert.ok(hist.some((e) => e.type === "chat_user" && e.text === "Build a todo app"));
    assert.ok(!hist.some((e) => e.text?.includes("Copy code")), "UI labels are stripped");

    // a new exchange, the answer streams in over several seconds
    await page.evaluate(`(${PAGES[site].addTurn})("Add a login. My key: sk-ant-api03-abcdefghijklmnopqrstuvwxyz", "Adding")`);
    for (const partial of ["Adding a log", "Adding a login form", "Adding a login form with email"]) {
      await page.waitForTimeout(1500);
      await page.evaluate(`(${PAGES[site].streamTo})(${JSON.stringify(partial)})`);
    }
    await page.evaluate(`(${PAGES[site].finish})()`);
    await waitFor(async () => {
      const h = await reader.chatHistory({ author: "alice", limit: 500 });
      return h.some((e) => e.text === "Adding a login form with email");
    }, "finished answer shared");
    const after = (await reader.chatHistory({ author: "alice", limit: 500 })).slice(before);
    assert.ok(after.some((e) => e.type === "chat_user" && e.text === "Add a login. My key: [REDACTED]"), "secret masked in the browser");
    assert.ok(!after.some((e) => /Adding a log$|login form$/.test(e.text ?? "")), "partial answers are never shared");

    // a #private exchange is skipped
    await page.evaluate(`(${PAGES[site].addTurn})("#private what's my salary?", "It's private")`);
    await page.evaluate(`(${PAGES[site].finish})()`);
    await page.waitForTimeout(6000);
    const last = (await reader.chatHistory({ author: "alice", limit: 500 })).slice(before);
    assert.ok(!last.some((e) => /salary|It's private/.test(e.text ?? "")), "#private exchange not shared");
    await page.close();
  });
}

test("chats that were not connected are never shared", { skip: !playwright && "playwright not installed" }, async () => {
  const p = await ctx.newPage();
  const url = "https://chatgpt.com/c/some-other-chat";
  await p.route(url, (r: any) => r.fulfill({ contentType: "text/html", body: `<div data-message-author-role="user">secret plans for my startup</div>` }));
  await p.goto(url);
  await p.waitForTimeout(5000);
  const h = await reader.chatHistory({ limit: 500 });
  assert.ok(!h.some((e) => e.text?.includes("secret plans")));
  assert.equal(await p.locator("#collab-hub-badge").getAttribute("data-state"), "off");
});

for (const site of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
  test(`⤵ Team puts teammates' news and the memory into a ${site} message; it isn't shared back`, { skip: !playwright && "playwright not installed" }, async () => {
    await team.updateMemory({ section: "Overview", mode: "replace", text: `Todo app for ${site} test, Express + SQLite` });
    await team.send(`Bob here: I added login to api.ts for the ${site} test`);
    const page = await openChat(site);
    const news = page.locator("#collab-hub-catchup");
    await waitFor(async () => Number(await news.getAttribute("data-count")) > 0, "news count shown");
    await news.click();
    const composer = page.locator('[contenteditable="true"]').last();
    await waitFor(async () => (await composer.innerText()).includes("Bob here"), "news inserted into the message box");
    const box = await composer.innerText();
    assert.match(box, /team's shared project room/);
    assert.match(box, /<project-memory>[\s\S]*Express \+ SQLite[\s\S]*<\/project-memory>/, "memory included the first time");
    assert.match(box, new RegExp(`Bob here: I added login to api.ts for the ${site} test`));
    assert.match(box.trim(), /my question$/, "what the person typed is kept, after the news");
    assert.equal(await news.getAttribute("data-count"), "0");

    // nothing new: the second click inserts nothing
    await news.click();
    await page.waitForTimeout(800);
    assert.equal(await composer.innerText(), box);

    // the person sends it: their prompt is shared without the inserted news (the room already has it)
    const badge = page.locator("#collab-hub-badge");
    if ((await badge.getAttribute("data-state")) !== "on") await badge.click();
    await waitFor(async () => (await badge.getAttribute("data-state")) === "on", "sharing");
    await page.evaluate(`(${PAGES[site].addTurn})(${JSON.stringify(box)}, "Login looks good")`);
    await page.evaluate(`(${PAGES[site].finish})()`);
    await waitFor(async () => (await reader.chatHistory({ author: "alice", limit: 500 })).some((e) => e.text === "Login looks good"), "answer shared");
    const h = await reader.chatHistory({ author: "alice", limit: 500 });
    const prompt = h.filter((e) => e.type === "chat_user").pop();
    assert.equal(prompt?.text, "my question");
    await page.close();
  });
}

test("a chat page the extension can't read says so instead of failing silently", { skip: !playwright && "playwright not installed" }, async () => {
  const p = await ctx.newPage();
  const url = "https://claude.ai/chat/redesigned";
  await p.route(url, (r: any) => r.fulfill({ contentType: "text/html", body: `<div class="new-design-message">hello</div>` }));
  p.on("dialog", (d: any) => d.accept());
  await p.goto(url);
  const badge = p.locator("#collab-hub-badge");
  await waitFor(async () => (await badge.getAttribute("data-state")) === "off", "badge");
  await badge.click();
  await waitFor(async () => (await badge.getAttribute("data-state")) === "blind", "badge says it can't read the page", 20000);
  await p.close();
});

test("selectors served by the hub (newer version) are used without updating the extension", { skip: !playwright && "playwright not installed" }, async () => {
  const p = await ctx.newPage();
  const url = "https://chatgpt.com/c/custom-markup";
  await p.route(url, (r: any) => r.fulfill({ contentType: "text/html", body: `<div class="custom-user-msg">hello from the new markup</div>` }));
  p.on("dialog", (d: any) => d.accept());
  await p.goto(url);
  const badge = p.locator("#collab-hub-badge");
  await waitFor(async () => (await badge.getAttribute("data-state")) === "off", "badge");
  await badge.click();
  await waitFor(async () => (await reader.chatHistory({ author: "alice", limit: 500 })).some((e) => e.text === "hello from the new markup"), "message read with the hub's selector");
  await p.close();
});

test("the room page works in a real browser: feed, memory, connect instructions, no script errors", { skip: !playwright && "playwright not installed" }, async () => {
  await team.send("page check message with **bold** and `code`");
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  try {
    await page.goto(makeInvite(hub.url, room.id, room.key));
    await page.waitForSelector(".ev", { timeout: 10_000 });
    assert.match(await page.textContent("#feed"), /page check message with bold and code/);
    assert.equal(await page.locator("#feed b").last().textContent(), "bold");
    await page.click('nav button[data-tab="memory"]');
    await page.waitForFunction(() => (document.getElementById("memory")?.textContent ?? "").length > 20);
    await page.click('nav button[data-tab="connect"]');
    const plugin = await page.textContent("#plugin");
    assert.match(plugin, /^\/plugin marketplace add Lipstickbot\/ai-collab-hub\n\/plugin install collab@ai-collab-hub\n\/collab:join http/);
    // every tab, with something in it
    await team.writeFile("page-check.txt", "x\n");
    await team.plan([{ title: "Page check task", assignee: team.me }], { coordinate: false });
    await team.propose("Page check proposal", [{ path: "page-check.txt", content: "y\n", baseVersion: 1 }]);
    await page.click('nav button[data-tab="tasks"]');
    await page.waitForSelector("#contrib td");
    await page.click("#byPerson");
    await page.waitForSelector("#board .task");
    await page.click("#optimize");
    await page.waitForSelector("#optBox:not([hidden])");
    assert.match(await page.textContent("#optBox"), /Steps left: 1/);
    await page.click('nav button[data-tab="proposals"]');
    await page.waitForSelector("#propList .task");
    for (const tab of ["files", "team", "chats", "aichat", "activity"]) {
      await page.click(`nav button[data-tab="${tab}"]`);
      await page.waitForTimeout(200);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("on a phone every tab of the room page fits the screen, and a newcomer sees how to connect", { skip: !playwright && "playwright not installed" }, async () => {
  const page = await ctx.newPage();
  try {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(makeInvite(hub.url, room.id, room.key));
    await page.waitForSelector(".ev", { timeout: 10_000 });
    for (const tab of await page.locator("nav button").all()) {
      const box = await tab.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 360, `${await tab.textContent()} is off the screen`);
      await tab.click({ timeout: 3000 });
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 360, `${await tab.textContent()} is wider than the screen`);
    }
    await page.click('#start [data-go="aichat"]');
    assert.ok(await page.locator("#aichat").isVisible());
    await page.click("#startHide");
    await page.reload();
    await page.waitForSelector(".ev");
    assert.equal(await page.locator("#start").isVisible(), false, "closed for good");
  } finally {
    await page.close();
  }
});
