// The page behind an invite link: the room's dashboard (activity, project memory, files, download) and how to
// connect each AI. The key stays in the URL fragment and is only read by the browser, never sent in the URL.

import { RUN } from "../version.js";
import { FAVICON, markSvg } from "../brand.js";

/** For a value inside the page's script: nothing in it can end the script. */
const inScript = (v: unknown) => JSON.stringify(v).replace(/[<>\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

export function joinPage(room: string, baseUrl: string, nonce = ""): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ai-collab-hub room</title>
<link rel="icon" href="${FAVICON}">
<style>
  :root { color-scheme: light dark; --b: #8884; --soft: #8881; --accent: #e8366f; }
  .brand { display: flex; align-items: center; gap: .5rem; font-weight: 650; letter-spacing: -.01em; margin-bottom: .75rem; }
  .brand a { color: inherit; text-decoration: none; }
  body { font: 15px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; max-width: 980px; margin: 1.5rem auto; padding: 0 1rem; }
  code, pre { font: 13px ui-monospace, monospace; }
  textarea { width: 100%; box-sizing: border-box; font: 14px ui-monospace, monospace; padding: .5rem; border-radius: 10px; border: 1px solid var(--b); background: var(--soft); color: inherit; }
  img.pic { max-width: 100%; max-height: 60vh; border-radius: 6px; background: repeating-conic-gradient(#8882 0 25%, transparent 0 50%) 0 0 / 16px 16px; }
  pre { background: var(--soft); border: 1px solid var(--b); border-radius: 10px; padding: .75rem; overflow-x: auto; white-space: pre-wrap; word-break: break-word; }
  h1 { font-size: 1.45rem; margin: 0; letter-spacing: -.02em; } h2 { margin-top: 1.5rem; font-size: 1.05rem; }
  header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; }
  .muted, .meta { opacity: .65; font-size: 13px; }
  nav { display: flex; gap: .25rem; margin: 1rem 0; border-bottom: 1px solid var(--b); }
  nav button { font: inherit; background: none; border: 0; padding: .5rem .9rem; cursor: pointer; border-bottom: 2px solid transparent; color: inherit; }
  nav button[aria-selected="true"] { border-color: var(--accent); font-weight: 600; }
  .panel[hidden], .start[hidden] { display: none; }
  .start { display: flex; align-items: center; gap: .5rem .75rem; flex-wrap: wrap; margin: 1rem 0; padding: .8rem 1rem; border: 1px solid #ff3d7f66; border-radius: 14px; background: linear-gradient(100deg, #ff8a3d1f, #ff3d7f1f 50%, #8b5cff1f); }
  .start p { margin: 0; font-weight: 600; flex: 1 1 14rem; }
  .start .x { font: inherit; font-size: 1.2rem; line-height: 1; padding: .4rem .55rem; border: 0; background: none; color: inherit; opacity: .6; cursor: pointer; }
  #feed { border: 1px solid var(--b); border-radius: 12px; padding: .5rem .75rem; height: 55vh; overflow-y: auto; }
  .ev { padding: .3rem 0; border-bottom: 1px solid #8882; white-space: pre-wrap; }
  .ev.chat_ai { padding-left: 1rem; } .ev .who { opacity: .65; } .ev code { background: var(--soft); padding: 0 .25rem; border-radius: 4px; } .ev.file_put .t, .ev.file_delete .t { font-family: ui-monospace, monospace; font-size: 13px; }
  form { display: flex; gap: .5rem; margin-top: .5rem; flex-wrap: wrap; }
  input { font: inherit; padding: .45rem .7rem; border: 1px solid var(--b); border-radius: 10px; background: transparent; color: inherit; }
  input:focus { outline: 2px solid var(--accent); outline-offset: -1px; } #msg { flex: 1; min-width: 12rem; }
  button.act { font: inherit; font-weight: 600; padding: .45rem 1rem; cursor: pointer; border: 0; border-radius: 10px; background: #111118; color: #fff; }
  button.small { padding: .15rem .6rem; font-size: .85em; }
  #files.drop { outline: 2px dashed #8b5cff; outline-offset: 6px; border-radius: 10px; }
  .hv { padding: .25rem 0; border-bottom: 1px solid #8882; }
  button.act:hover { background: linear-gradient(135deg, #ff8a3d, #ff3d7f 50%, #8b5cff); }
  @media (prefers-color-scheme: dark) { button.act { background: #f5f5f7; color: #111118; } button.act:hover { color: #fff; } }
  table { border-collapse: collapse; width: 100%; } td, th { text-align: left; padding: .3rem .5rem; border-bottom: 1px solid #8882; }
  tr.file { cursor: pointer; } tr.file:hover { background: var(--soft); }
  #memory h3 { margin: 1.2rem 0 .3rem; font-size: 1rem; } #memory ul { margin: .2rem 0; }
  .board { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: .6rem; }
  .col { background: var(--soft); border-radius: 12px; padding: .5rem; min-height: 4rem; }
  .col h3 { margin: .1rem .25rem .5rem; font-size: 14px; }
  .task { background: var(--bg, #fff); border: 1px solid var(--b); border-radius: 10px; padding: .45rem .55rem; margin-bottom: .45rem; font-size: 14px; }
  .task .meta { font-size: 12px; }
  .nb-who { display: flex; gap: .35rem; flex-wrap: wrap; margin: .25rem 0 .75rem; }
  .nb-who button { font: inherit; font-size: 13px; padding: .2rem .7rem; border: 1px solid var(--b); border-radius: 999px; background: none; color: inherit; cursor: pointer; }
  .nb-who button[aria-pressed="true"] { border-color: var(--accent); background: var(--soft); font-weight: 600; }
  .cell { display: grid; grid-template-columns: 4.5rem 1fr; gap: .5rem; margin: .35rem 0; }
  .cell .n { font: 12px ui-monospace, monospace; opacity: .6; text-align: right; padding-top: .55rem; }
  .cell .c { border: 1px solid var(--b); border-radius: 10px; padding: .5rem .75rem; white-space: pre-wrap; word-break: break-word; min-width: 0; }
  .cell.in .c { background: var(--soft); } .cell.in .n { color: var(--accent); opacity: 1; }
  .cell.note .c { border-style: dashed; font-size: 13px; }
  .cell .c .meta { display: block; margin-bottom: .2rem; } .cell .c pre { margin: .4rem 0; }
  .people i { width: .5rem; height: .5rem; border-radius: 50%; display: inline-block; }
  .people span.on { border-color: #22c55e; box-shadow: 0 0 0 1px #22c55e inset; }
  .people { margin-top: .6rem; }
  /* a phone: all the tabs are in sight and big enough for a finger, instead of running off the screen */
  @media (max-width: 760px) {
    body { margin: 1rem auto; }
    nav { flex-wrap: wrap; gap: .4rem; border: 0; }
    nav button { padding: .45rem .8rem; border: 1px solid var(--b); border-radius: 999px; font-size: 14px; }
    nav button[aria-selected="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
    .cell { grid-template-columns: 1fr; gap: .15rem; } .cell .n { text-align: left; padding: 0 0 0 .3rem; }
    input, textarea { font-size: 16px; } #send #who { flex: 1 1 100%; }
    td, th { padding: .45rem .35rem; word-break: break-word; }
    .start .act { flex: 1 1 auto; }
  }
  .people span { display: inline-flex; align-items: center; gap: .4rem; margin: 0 .5rem .3rem 0; padding: .15rem .65rem; border: 1px solid var(--b); border-radius: 999px; font-size: 13px; }
</style></head>
<body>
<div class="brand">${markSvg(26)}<a href="https://github.com/Lipstickbot/ai-collab-hub">collab hub</a></div>
<header><h1><span id="roomWord">Room</span> <span id="roomName"><code>${esc(room)}</code></span></h1><div class="muted" id="me"></div><button class="act" id="notifyBtn" hidden>Notify me</button></header>
<p id="nokey" hidden>This link has no room key (the part after #). Ask the room owner for the full invite link.</p>
<p id="bad" hidden>This link doesn't work (anymore). Ask the room owner for a new one.</p>
<div id="main" hidden>
<div class="people" id="people"></div>
<div class="start" id="start" hidden>
  <p>You're in the room. Now connect your AI to the project:</p>
  <button class="act" data-go="connect">On a computer</button> <button class="act" data-go="aichat">On a phone, in any AI chat</button>
  <button class="x" id="startHide" aria-label="Close">×</button>
</div>
<nav role="tablist">
  <button role="tab" data-tab="activity" aria-selected="true">Activity</button>
  <button role="tab" data-tab="chats">Conversations</button>
  <button role="tab" data-tab="memory">Project memory</button>
  <button role="tab" data-tab="files">Files</button>
  <button role="tab" data-tab="tasks">Tasks</button>
  <button role="tab" data-tab="proposals">Proposals</button>
  <button role="tab" data-tab="team">Team</button>
  <button role="tab" data-tab="aichat">Any AI chat</button>
  <button role="tab" data-tab="connect">Connect your AI</button>
</nav>

<section class="panel" id="aichat" hidden>
  <p class="muted">For an AI that can't connect to the room: ChatGPT (also free), Gemini, DeepSeek, any chat, on a phone too.</p>
  <h2>1. Give your AI the project</h2>
  <p><button class="act" id="copyAll">Copy the project for your AI</button> <span class="muted" id="copyMsg"></span></p>
  <p class="muted">Paste it into a new chat, then ask what you need. To work on a file, open it in Files and press "Copy for AI".</p>
  <h2>2. Bring the answer back to the team</h2>
  <textarea id="answer" rows="8" placeholder="Paste your AI's answer here"></textarea>
  <p><button class="act" id="sendAnswer">Save to the room</button> <span class="muted" id="answerMsg"></span></p>
  <p class="muted">Files in the answer (the AI writes them as "### FILE: path" and the full content) are saved to the project; the answer appears in Conversations.</p>
</section>

<section class="panel" id="proposals" hidden>
  <p class="muted">Changes sent for review: they reach the project only when someone applies them. Ask your AI to "send the changes for review" to make one.</p>
  <div id="propList"><p class="muted">Loading…</p></div>
</section>

<section class="panel" id="tasks" hidden>
  <p><span id="tasksHead" class="muted"></span> <button class="act" id="byPerson">By person</button> <button class="act" id="optimize">What slows us down</button></p>
  <div id="optBox" class="task" hidden></div>
  <div class="board" id="board"></div>
  <h2>Contribution</h2>
  <p class="muted">Tasks differ in size: this is a picture of who did what, not a grade.</p>
  <table id="contrib"></table>
</section>

<section class="panel" id="team" hidden>
  <p id="teamYou" class="muted"></p>
  <div id="teamLinkBox" hidden>
    <h2>Team link</h2>
    <p class="muted">Send it to the people you want in. Everyone who joins with it appears under their own name, and you can remove them one by one.</p>
    <pre id="teamLink"></pre>
    <button class="act" id="teamCopy">Copy</button> <button class="act" id="teamReset">New link (the old one stops working)</button>
  </div>
  <h2>People</h2>
  <table id="teamTable"></table>
  <div id="inviteBox" hidden>
    <h2>Personal link for one person</h2>
    <p class="muted">They always appear under that name.</p>
    <form id="inviteForm"><input id="inviteName" placeholder="their name" required><button class="act">Create link</button></form>
    <pre id="inviteOut" hidden></pre>
  </div>
  <p class="muted">Owner: created the room, manages everything. Admins: invite people, remove members, replace the team link. Members: work on the project.</p>
  <div id="deleteBox" hidden>
    <h2>Delete this room</h2>
    <p><button class="act" id="deleteRoom">Delete this room</button> <span class="muted">Deletes everything the server keeps about this room.</span></p>
  </div>
</section>

<section class="panel" id="activity">
  <div id="feed"></div>
  <form id="send"><input id="who" placeholder="your name" size="12" required><input id="msg" placeholder="message to the room" required><button class="act">Send</button></form>
</section>

<section class="panel" id="chats" hidden>
  <p class="muted"><span>What each person asked their AI and what it answered, in order, like a notebook.</span> <a href="#" id="ipynb">Download as a notebook (.ipynb)</a></p>
  <div class="nb-who" id="nbWho"></div>
  <div id="nb"><p class="muted">Loading…</p></div>
</section>
<section class="panel" id="memory" hidden><p class="muted">Loading…</p></section>

<section class="panel" id="files" hidden>
  <p><button class="act" id="zip">Download the project (.zip)</button> <button class="act" id="addFiles">Add files</button>
    <input type="file" id="pick" multiple hidden> <span class="muted" id="fileCount"></span></p>
  <p class="muted" id="upMsg">Drop files here to share them with the team (up to 1 MB each). Click a file to see it, its history, and to bring back an earlier version.</p>
  <table><thead><tr><th>File</th><th>Version</th><th>Last change</th></tr></thead><tbody id="fileList"></tbody></table>
  <h2 id="viewName" hidden></h2><p id="viewActs" hidden><button class="act small" id="copyFile">Copy for AI</button> <span class="muted" id="copyFileMsg"></span></p><pre id="view" hidden></pre><div id="hist" hidden></div>
</section>

<section class="panel" id="connect" hidden>
  <h2>Claude (app, Claude Code)</h2>
  <pre id="plugin"></pre>
  <p class="muted">Send these lines in the chat one after the other, in an empty project folder.</p>
  <h2>Gemini on a computer (Google Antigravity)</h2>
  <pre id="gemini"></pre>
  <p class="muted">The first line in a terminal, once. Then restart Antigravity, open an empty project folder and type the second line.</p>
  <h2>Any AI tool on a computer (Claude Code, Cursor, Codex): one command in your project folder</h2>
  <pre id="cli"></pre>
  <p class="muted">Joins the room, connects the AI tools on your computer, and keeps the folder in sync. Needs Node.js 22.13+.</p>
  <h2>ChatGPT, claude.ai, Gemini in the browser</h2>
  <p>Install the ai-collab-hub browser extension and paste this page's link into it. The ⤵ Team button gives that AI your team's news; a click on the badge shares that chat with the room.</p>
  <p>To let ChatGPT or claude.ai also read and edit the shared files, add a custom connector (MCP) with this URL:</p>
  <pre id="remote"></pre>
  <p>For Gemini in the browser, ask a teammate for a link: they type /collab:connect gemini in their Claude.</p>
  <p class="muted">Anyone with this page's link can read and change the project. Treat it like a password.</p>
</section>
</div>
<script nonce="${nonce}">
const room = ${inScript(room)};
const RUN = ${inScript(RUN)};
const base = ${inScript(baseUrl)} || location.origin;
const key = location.hash.slice(1);
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
// the reader's own time, not the server's
const when = (ts, full) => { const d = new Date(ts); return isNaN(d) ? String(ts) : !full && d.toDateString() === new Date().toDateString()
  ? d.toLocaleTimeString(navigator.language, { hour: "2-digit", minute: "2-digit" })
  : d.toLocaleString(navigator.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", ...(!full && d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) }); };

// Russian when the browser is (the rest stays in English)
const RU = {"collab hub": "collab hub", "This link has no room key (the part after #). Ask the room owner for the full invite link.": "В этой ссылке нет ключа комнаты (часть после #). Попросите у владельца комнаты полную ссылку.", "This link doesn't work (anymore). Ask the room owner for a new one.": "Эта ссылка не работает (или больше не работает). Попросите у владельца комнаты новую.", "Send it to the people you want in. Everyone who joins with it appears under their own name, and you can remove them one by one.": "Отправьте её тем, кого хотите позвать. Каждый войдёт под своим именем, и любого можно удалить отдельно.", "New link (the old one stops working)": "Новая ссылка (старая перестанет работать)", "Personal link for one person": "Личная ссылка для одного человека", "They always appear under that name.": "Он всегда будет под этим именем.", "Create link": "Создать ссылку", "Owner: created the room, manages everything. Admins: invite people, remove members, replace the team link. Members: work on the project.": "Владелец создал комнату и управляет всем. Админы приглашают и удаляют людей, меняют ссылку для команды. Участники работают над проектом.", "Download as a notebook (.ipynb)": "Скачать как блокнот (.ipynb)", "their name": "имя человека", "connected right now": "сейчас в сети", "asked their AI": "спрашивает у своего ИИ", "their AI": "ответ ИИ", "Couldn't load the conversations:": "Не удалось загрузить переписку:", "Everyone": "Все", "note": "запись", "{0} hasn't shared a conversation yet.": "{0}: переписки пока нет.", "No conversations shared yet. They appear here when people work with their AI in the room (chat sharing on).": "Переписки пока нет. Она появится здесь, когда люди начнут работать со своими ИИ в комнате (если они делятся перепиской).", "{0} asked their AI{1}": "{0} → своему ИИ{1}", "{0}'s AI{1} answered": "ИИ участника {0}{1}", "{0} wrote to the room{1}": "{0} → в комнату{1}", "The project memory is still empty. Ask any connected AI to save the project context to the collab project memory.": "Память проекта пока пустая. Попросите любой подключённый ИИ: «сохрани контекст проекта в память collab».", "Couldn't load the memory:": "Не удалось загрузить память:", "Files: {0}": "Файлов: {0}", "Save {0} ({1} KB)": "Сохранить {0} ({1} КБ)", "deleted the file": "файл удалён", "{0} bytes": "{0} байт", "Bring back v{0} of {1}? It is saved as a new version, so nothing is lost.": "Вернуть v{0} файла {1}? Она сохранится как новая версия, ничего не пропадёт.", "{0}: larger than 1 MB, not added": "{0}: больше 1 МБ, не добавлен", "You are {0} ({1}).": "Вы — {0} ({1}).", "team link": "по ссылке для команды", "owner": "владелец", "admin": "админ", "member": "участник", "removed": "удалён", "joined with the owner's link": "вход по ссылке владельца", "You opened the room owner's link.": "Вы открыли ссылку владельца комнаты.", "Only the owner and admins manage the team.": "Командой управляют только владелец и админы.", "active {0}": "был(а) {0}", "Make admin": "Сделать админом", "Remove admin": "Убрать из админов", "Remove": "Удалить", "Remove {0} from the room now?": "Удалить {0} из комнаты?", "{0} came in with the team link, so it was replaced. Use the new link for future invites.": "{0} входил(а) по ссылке для команды, поэтому она заменена. Дальше приглашайте по новой.", "Make a new team link? The old one stops letting people in; people already in keep their access.": "Сделать новую ссылку для команды? По старой больше никто не войдёт; у тех, кто уже внутри, доступ останется.", "Send this to {0} (only to them):": "Отправьте это только {0}:", "In Claude with the collab plugin:": "В Claude с плагином collab:", "Deletes everything the server keeps about this room.": "Удаляет всё, что сервер хранит об этой комнате.", "Delete this room": "Удалить комнату", "The room was deleted.": "Комната удалена.", "This deletes the room for everyone: files, history, conversations, tasks. Files in people's folders stay. It can't be undone. To confirm, type the room's name:": "Комната удалится у всех: файлы, история, переписка, задачи. Файлы в папках у людей останутся. Вернуть комнату нельзя. Для подтверждения напишите её название:", "The room's server can't answer right now. Reload the page in a minute.": "Сервер комнаты сейчас не отвечает. Обновите страницу через минуту.", "Claude (app, Claude Code)": "Claude (приложение, Claude Code)", "Send these lines in the chat one after the other, in an empty project folder.": "Отправьте эти строки в чат по одной, в пустой папке проекта.", "Gemini on a computer (Google Antigravity)": "Gemini на компьютере (Google Antigravity)", "The first line in a terminal, once. Then restart Antigravity, open an empty project folder and type the second line.": "Первую строку — в терминале, один раз. Потом перезапустите Antigravity, откройте пустую папку проекта и напишите вторую.", "Any AI tool on a computer (Claude Code, Cursor, Codex): one command in your project folder": "Любой ИИ на компьютере (Claude Code, Cursor, Codex): одна команда в папке проекта", "Joins the room, connects the AI tools on your computer, and keeps the folder in sync. Needs Node.js 22.13+.": "Входит в комнату, подключает ИИ на вашем компьютере и синхронизирует папку. Нужен Node.js 22.13+.", "ChatGPT, claude.ai, Gemini in the browser": "ChatGPT, claude.ai, Gemini в браузере", "Install the ai-collab-hub browser extension and paste this page's link into it. The ⤵ Team button gives that AI your team's news; a click on the badge shares that chat with the room.": "Поставьте расширение ai-collab-hub для браузера и вставьте в него ссылку на эту страницу. Кнопка ⤵ Team передаёт этому ИИ новости команды, щелчок по значку делится чатом с комнатой.", "To let ChatGPT or claude.ai also read and edit the shared files, add a custom connector (MCP) with this URL:": "Чтобы ChatGPT или claude.ai сам читал и менял общие файлы, добавьте коннектор (MCP) с этим адресом:", "For Gemini in the browser, ask a teammate for a link: they type /collab:connect gemini in their Claude.": "Для Gemini в браузере попросите у команды ссылку: кто-то пишет в своём Claude /collab:connect gemini.", "Anyone with this page's link can read and change the project. Treat it like a password.": "Любой, у кого есть ссылка на эту страницу, может читать и менять проект. Храните её как пароль.", "What slows us down": "Что тормозит", "The optimizer hands out the tasks by itself.": "Оптимизатор сам раздаёт задачи.", "Don't move tasks by itself": "Не раздавать самому", "Hand out tasks by itself": "Раздавать самому", "The optimizer is on: it gives waiting tasks to people who are free. Tasks someone took, or was given on purpose, stay with them.": "Оптимизатор включён: отдаёт ждущие задачи тем, кто свободен. Взятые в работу и выданные лично задачи остаются у своих людей.", "The optimizer is off: tasks stay with whoever has them.": "Оптимизатор выключен: задачи остаются у своих людей.", "after": "после", "can't be finished as it is": "так закончить не получится", "These tasks wait for each other in a circle:": "Эти задачи ждут друг друга по кругу:", "Blocked:": "Застряло:", "Waiting for review:": "Ждёт проверки:", "Standing still, its person is away:": "Стоит на месте, исполнителя давно нет:", "Not started, their person is away:": "Не начато, исполнителя давно нет:", "Two people are changing the same files:": "Двое меняют одни и те же файлы:", "Nothing to do right now:": "Сейчас без дела:", "Nobody has been active for two days.": "Два дня никого не было.", "No open tasks: plan the next step.": "Открытых задач нет: запланируйте следующий шаг.", "Steps left:": "Осталось шагов:", "One step: everyone does one task at the same time.": "Один шаг: каждый одновременно делает по одной задаче.", "Most work waits for this task, split it:": "Почти вся работа ждёт эту задачу, разделите её:", "tasks waiting for it:": "её ждут задач:", "Handed out now:": "Раздали:", "Better hand-out:": "Как раздать лучше:", "Hand out like this": "Раздать так", "The tasks are already handed out well.": "Задачи уже розданы хорошо.", "Activity": "Лента", "Conversations": "Переписка", "Project memory": "Память проекта", "Files": "Файлы", "Tasks": "Задачи", "Team": "Команда", "Any AI chat": "Любой ИИ-чат", "Connect your AI": "Подключить ИИ", "For an AI that can't connect to the room: ChatGPT (also free), Gemini, DeepSeek, any chat, on a phone too.": "Для ИИ, который не подключается к комнате: ChatGPT (и бесплатный), Gemini, DeepSeek, любой чат, и на телефоне тоже.", "1. Give your AI the project": "1. Дайте ИИ проект", "Copy the project for your AI": "Скопировать проект для ИИ", "Paste it into a new chat, then ask what you need. To work on a file, open it in Files and press \\"Copy for AI\\".": "Вставьте в новый чат и попросите, что нужно. Чтобы работать с файлом, откройте его во вкладке «Файлы» и нажмите «Копировать для ИИ».", "2. Bring the answer back to the team": "2. Верните ответ команде", "Paste your AI's answer here": "Вставьте сюда ответ ИИ", "Save to the room": "Сохранить в комнату", "Files in the answer (the AI writes them as \\"### FILE: path\\" and the full content) are saved to the project; the answer appears in Conversations.": "Файлы из ответа (ИИ пишет их как «### FILE: путь» и полный текст) сохраняются в проект, а сам ответ появляется в «Переписке».", "Copy for AI": "Копировать для ИИ", "Here is the file": "Вот файл", "from our shared project": "из нашего общего проекта", "If you change it, give me the whole new file, starting with the line": "Если меняешь его, дай весь новый файл целиком, начиная со строки", "Copied. Paste it into your AI chat.": "Скопировано. Вставьте в чат с ИИ.", "Getting the project…": "Собираю проект…", "You are helping": "Ты помогаешь", "with a shared project. Other people work on it too, each with their own AI. Below is everything about it, from the team's room. Read it, then help me. Answer in my language.": "с общим проектом. Над ним работают и другие люди, каждый со своим ИИ. Ниже всё о проекте из комнаты команды. Прочитай и помоги мне. Отвечай на русском.", "When you create or change a file, write the WHOLE file like this, so it can be saved to the project:": "Когда создаёшь или меняешь файл, пиши его ЦЕЛИКОМ вот так, чтобы его можно было сохранить в проект:", "(the full content)": "(весь текст файла)", "from an AI chat": "из чата с ИИ", "Saved files:": "Сохранены файлы:", "The answer is in Conversations.": "Ответ сохранён в «Переписке».", "Not saved:": "Не сохранено:", "Download the project (.zip)": "Скачать проект (.zip)", "Add files": "Добавить файлы", "Drop files here to share them with the team (up to 1 MB each). Click a file to see it, its history, and to bring back an earlier version.": "Перетащите сюда файлы, чтобы поделиться с командой (до 1 МБ каждый). Нажмите на файл, чтобы открыть его, посмотреть историю и вернуть прежнюю версию.", "File": "Файл", "Version": "Версия", "Last change": "Последнее изменение", "History": "История", "Bring back": "Вернуть", "Send": "Отправить", "message to the room": "сообщение команде", "your name": "ваше имя", "Contribution": "Вклад", "People": "Люди", "Team link": "Ссылка для команды", "Copy": "Копировать", "What each person asked their AI and what it answered, in order, like a notebook.": "Что каждый спрашивал у своего ИИ и что тот отвечал, по порядку, как в тетради.", "Your name (the team sees who added what):": "Ваше имя (команда видит, кто что добавил):", "History: who wrote what, and bring back an earlier version": "История: кто что записал, и возврат прежней версии", "Proposals": "Предложения", "Changes sent for review: they reach the project only when someone applies them. Ask your AI to \\"send the changes for review\\" to make one.": "Изменения, отправленные на проверку: в проект они попадают, только когда кто-то их применит. Чтобы отправить, скажите своему ИИ «отправь изменения на проверку».", "Notify me": "Уведомлять меня", "Notifications: on": "Уведомления: вкл", "updated": "изменил(а)", "deleted": "удалил(а)", "joined the room": "вошёл(ла) в комнату", "By person": "По людям", "By status": "По статусу", "Anyone": "Кто угодно", "Everything is done.": "Всё сделано.", "To do": "Сделать", "In progress": "В работе", "Waiting for review": "Ждёт проверки", "Blocked": "Заблокировано", "Done": "Готово", "Nothing is waiting for review.": "Ничего не ждёт проверки.", "waiting for review": "ждёт проверки", "applied": "применено", "rejected": "отклонено", "withdrawn": "отозвано", "Show changes": "Показать изменения", "Withdraw": "Отозвать", "Apply": "Применить", "Reject": "Отклонить", "Apply these changes to the project?": "Применить эти изменения в проекте?", "Why? (the author sees it)": "Почему? (автор увидит)", "Proposals need the room's server to be updated.": "Для предложений нужно обновить сервер комнаты.", "Loading…": "Загрузка…", "Room": "Комната", "You are": "Вы —", "Room owner link": "Ссылка владельца комнаты", "Coordinator:": "Координатор:", "Autopilot on: accepted work brings the next task.": "Автопилот включён: после принятой работы приходит следующая задача.", "Each AI takes its task, marks it done, and the coordinator reviews it.": "Каждый ИИ берёт свою задачу, отмечает готовой, а координатор проверяет.", "No tasks yet. In your AI chat: /collab:plan (or ask it to split the work among the team).": "Задач пока нет. В чате с ИИ: /collab:plan (или попросите разделить работу на команду).", "Tasks differ in size: this is a picture of who did what, not a grade.": "Задачи разного размера: это картина того, кто что сделал, а не оценка.", "Tasks done": "Сделано задач", "First time": "С первого раза", "Sent back": "Возвращено", "File changes": "Изменения файлов", "Requests to AI": "Запросы к ИИ", "Last active": "Был(а) активен", "in": "в", "file": "файле", "files": "файлах", "online": "в сети", "added": "добавил(а)", "the room": "комната", "project memory created": "создана память проекта", "new file, lines: {0}": "новый файл, строк: {0}", "You're in the room. Now connect your AI to the project:": "Вы в комнате. Теперь подключите к проекту свой ИИ:", "On a computer": "На компьютере", "On a phone, in any AI chat": "С телефона, в любом ИИ-чате"};
const isRu = /^ru(-|$)/i.test(navigator.language || "");
const tr = (t) => (isRu && RU[t]) || t;
// the same with {0}, {1}... filled in
const say = (t, ...a) => tr(t).replace(/\\{(\\d)\\}/g, (_, i) => a[i]);
if (isRu) {
  document.documentElement.lang = "ru";
  for (const e of document.querySelectorAll("button, h2, h3, th, p, span, a")) {
    if (e.children.length === 0 && RU[e.textContent.trim()]) e.textContent = RU[e.textContent.trim()];
  }
  for (const e of document.querySelectorAll("[placeholder]")) if (RU[e.placeholder]) e.placeholder = RU[e.placeholder];
}
let me = null;
const headers = (n) => ({ authorization: "Bearer " + key, "x-collab-name": encodeURIComponent(n || "viewer"), "x-collab-client": "web" });
const api = async (path, opts = {}) => {
  const r = await fetch(base + "/api/rooms/" + room + path, { ...opts, headers: { ...headers(opts.name ?? $("who").value), ...(opts.body ? { "content-type": "application/json" } : {}) } });
  if (!r.ok) {
    const e = new Error((await r.json().catch(() => ({}))).error || r.status);
    e.status = r.status; e.wait = Number(r.headers.get("retry-after")) || 0;
    throw e;
  }
  return r;
};

if (!key) $("nokey").hidden = false;
else start();

async function start() {
  try { me = await (await api("/whoami", { name: "" })).json(); } catch (e) {
    // the link doesn't work any more, or the server can't answer right now: not the same thing
    if (![401, 403, 404].includes(e.status)) $("bad").textContent = tr("The room's server can't answer right now. Reload the page in a minute.") + (e.status ? " (" + e.message + ")" : "");
    $("bad").hidden = false; return;
  }
  $("main").hidden = false;
  $("roomName").textContent = me.room.name;
  $("me").textContent = me.name ? tr("You are") + " " + me.name : me.role === "owner" ? tr("Room owner link") : "";
  const who = $("who");
  who.value = me.name || localStorage.getItem("collab-name") || "";
  if (me.name) who.hidden = true;
  const invite = base + "/join/" + room + "#" + key;
  $("cli").textContent = RUN + " start '" + invite + "'" + (me.name ? "" : " --name YourName");
  $("plugin").textContent = "/plugin marketplace add Lipstickbot/ai-collab-hub\\n/plugin install collab@ai-collab-hub\\n/collab:join " + invite; $("gemini").textContent = "agy plugin install https://github.com/Lipstickbot/ai-collab-hub\\n/collab:join " + invite;
  $("remote").textContent = base + "/mcp/" + room + "/" + key + (me.name ? "" : "?name=YourName");
  if (me.role === "owner" || me.role === "admin") {
    // owners and admins send friends the team link, not their own key
    api("/team-link").then((r) => r.json()).then((t) => {
      const link = base + "/join/" + room + "#" + t.token;
      $("cli").textContent = RUN + " start '" + link + "'";
      $("plugin").textContent = "/plugin marketplace add Lipstickbot/ai-collab-hub\\n/plugin install collab@ai-collab-hub\\n/collab:join " + link; $("gemini").textContent = "agy plugin install https://github.com/Lipstickbot/ai-collab-hub\\n/collab:join " + link;
    }).catch(() => {});
  }

  for (const b of document.querySelectorAll("nav button")) b.onclick = () => show(b.dataset.tab);
  // the first thing a newcomer needs; gone for good once they close it
  let seen = null; try { seen = localStorage.getItem("collab-start-" + room); } catch {}
  $("start").hidden = seen === "off";
  for (const b of document.querySelectorAll("#start [data-go]")) b.onclick = () => { show(b.dataset.go); document.querySelector("nav").scrollIntoView({ behavior: "smooth" }); };
  $("startHide").onclick = () => { $("start").hidden = true; try { localStorage.setItem("collab-start-" + room, "off"); } catch {} };
  const params = new URLSearchParams(location.search);
  if (params.get("who")) nbWho = params.get("who");
  if (params.get("tab")) show(params.get("tab"));
  people();
  setInterval(() => { if (!document.hidden) people(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) people(); });
  if (canNotify) notifyLabel();
  countProposals();
  poll();
}

function show(tab) {
  for (const b of document.querySelectorAll("nav button")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  for (const p of document.querySelectorAll(".panel")) p.hidden = p.id !== tab;
  if (tab === "chats") loadChats();
  if (tab === "memory") loadMemory();
  if (tab === "files") loadFiles();
  if (tab === "team") loadTeam();
  if (tab === "tasks") loadTasks();
  if (tab === "proposals") loadProposals();
}

async function people() {
  try {
    const s = await (await api("/status")).json();
    const box = $("people"); box.replaceChildren();
    // who is connected right now comes first, then everyone who has been active
    const on = new Map((s.online || []).map((p) => [p.name, p]));
    const list = [...on.values()].map((p) => ({ name: p.name, client: p.clients[0] || null }));
    for (const m of s.members) if (!on.has(m.name)) list.push(m);
    for (const m of list.filter((m) => m.name !== "hub" && m.name !== "viewer")) {
      const dot = el("i", "");
      let h = 0; for (const c of m.name) h = (h * 31 + c.charCodeAt(0)) % 360; // a steady color per person
      dot.style.background = "hsl(" + h + " 75% 58%)";
      const pill = el("span", on.has(m.name) ? "on" : "", m.name + (m.client ? " · " + m.client : "") + (on.has(m.name) ? " · " + tr("online") : ""));
      if (on.has(m.name)) pill.title = tr("connected right now");
      pill.prepend(dot); box.append(pill);
    }
  } catch {}
}

// ---- activity ----
const feed = $("feed");
// **bold** and code spans in AI text, built as DOM nodes (never innerHTML)
function rich(text) {
  const f = document.createDocumentFragment();
  for (const part of String(text).split(/(\\*\\*[^*\\n]+\\*\\*|\\x60[^\\x60\\n]+\\x60)/)) {
    if (/^\\*\\*[^*]+\\*\\*$/.test(part)) f.append(el("b", "", part.slice(2, -2)));
    else if (/^\\x60[^\\x60]+\\x60$/.test(part)) f.append(el("code", "", part.slice(1, -1)));
    else if (part) f.append(part);
  }
  return f;
}
// what the server says about a change, in the reader's language
const note = (t) => String(t).replace(/^project memory created/, tr("project memory created")).replace(/new file, (\\d+) lines/, (_, n) => say("new file, lines: {0}", n));
function add(e) {
  const d = el("div", "ev " + e.type);
  d.append(el("div", "meta", when(e.ts) + " · " + (e.author === "hub" ? tr("the room") : e.author) + (e.client && e.client !== e.author ? " (" + e.client + ")" : "")));
  const t = el("div", "t");
  if (e.type === "message" || e.type === "chat_user" || e.type === "chat_ai") {
    if (e.type !== "message") t.append(el("span", "who", (e.type === "chat_user" ? tr("asked their AI") : tr("their AI")) + ": "));
    t.append(rich(e.text));
  } else t.textContent =
    e.type === "file_put" ? tr(e.version === 1 ? "added" : "updated") + " " + e.path + (e.version > 1 ? " → v" + e.version : "") + (e.text ? " · " + note(e.text) : "")
    : e.type === "file_delete" ? tr("deleted") + " " + e.path : tr("joined the room");
  d.append(t);
  const atEnd = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 30;
  feed.append(d);
  if (atEnd) feed.scrollTop = feed.scrollHeight;
}
// ---- notifications: teammates' news shows up on the screen while the page is in the background ----
let started = false;
const canNotify = typeof Notification !== "undefined";
function notifyOn() { return canNotify && Notification.permission === "granted" && localStorage.getItem("collab-notify") !== "off"; }
function notifyLabel() { $("notifyBtn").textContent = notifyOn() ? tr("Notifications: on") : tr("Notify me"); }
function notify(e) {
  if (!notifyOn() || !document.hidden) return;
  if (e.author === me.name || e.author === "viewer" || e.type === "chat_user" || e.type === "chat_ai") return;
  const what = e.type === "message" ? e.text : e.type === "file_put" ? tr("updated") + " " + e.path : e.type === "file_delete" ? tr("deleted") + " " + e.path : tr("joined the room");
  try {
    const n = new Notification(e.author + " · " + me.room.name, { body: String(what).slice(0, 200), tag: "collab-" + room, renotify: true });
    n.onclick = () => { window.focus(); if (/^\\[proposal #/.test(e.text || "")) show("proposals"); n.close(); };
  } catch {}
}
if (canNotify) {
  $("notifyBtn").hidden = false;
  $("notifyBtn").onclick = async () => {
    if (notifyOn()) localStorage.setItem("collab-notify", "off");
    else { localStorage.removeItem("collab-notify"); if (Notification.permission !== "granted") await Notification.requestPermission(); }
    notifyLabel();
  };
}

async function poll() {
  const s = await api("/status").then((r) => r.json()).catch(() => ({ lastSeq: 0 }));
  let failed = 0;
  let since = Math.max(0, (s.lastSeq || 0) - 200);
  for (;;) {
    try {
      const j = await (await api("/events?includeOwn=1&wait=25&limit=500&since=" + since)).json();
      j.events.forEach(add); since = j.cursor;
      if (started) j.events.forEach(notify); started = true;
      if (j.events.some((e) => /^\\[proposal #/.test(e.text || ""))) countProposals();
      // the open tab follows the news, instead of asking the server for everything again and again
      if (!$("chats").hidden) {
        const news = j.events.filter((e) => /^(chat_user|chat_ai|message)$/.test(e.type) && e.seq > (nbEvents.length ? nbEvents[nbEvents.length - 1].seq : 0));
        if (news.length) { nbEvents = nbEvents.concat(news).slice(-500); showChats(); }
      }
      if (!$("tasks").hidden && j.events.some((e) => /^\\[(tasks|autopilot|optimizer)\\]/.test(e.text || ""))) loadTasks();
      failed = 0;
    } catch (e) {
      // removed from the room, or the room is gone: no use asking on
      if ([401, 403, 404].includes(e.status)) { $("bad").textContent = e.message; $("bad").hidden = false; return; }
      await new Promise((ok) => setTimeout(ok, 1000 * Math.min(e.wait || 3 * 2 ** Math.min(failed++, 5), 600)));
    }
  }
}
$("send").onsubmit = async (ev) => {
  ev.preventDefault();
  const msg = $("msg");
  if (!me.name) localStorage.setItem("collab-name", $("who").value);
  await api("/messages", { method: "POST", body: JSON.stringify({ text: msg.value }) });
  msg.value = "";
};

// ---- conversations, as a notebook: "In" = what the person asked, "Out" = what their AI answered ----
let nbWho = "";
let nbEvents = [];
// text with \\x60\\x60\\x60 code blocks shown as code, the rest with **bold** and \\x60code\\x60
function block(text) {
  const f = document.createDocumentFragment();
  const parts = String(text).split(/\\x60\\x60\\x60[^\\n]*\\n?/);
  parts.forEach((p, i) => { if (i % 2) f.append(el("pre", "", p.replace(/\\n$/, ""))); else if (p) f.append(rich(p)); });
  return f;
}
async function loadChats() {
  try {
    nbEvents = await (await api("/chat?limit=500")).json();
  } catch (e) { $("nb").textContent = tr("Couldn't load the conversations:") + " " + e.message; return; }
  showChats();
}
function showChats() {
  const people = [...new Set(nbEvents.filter((e) => e.type !== "message").map((e) => e.author))];
  if (nbWho && !people.includes(nbWho)) nbWho = "";
  const bar = $("nbWho"); bar.replaceChildren();
  for (const p of ["", ...people]) {
    const b = el("button", "", p || tr("Everyone"));
    b.setAttribute("aria-pressed", String(p === nbWho));
    b.onclick = () => { nbWho = p; showChats(); };
    bar.append(b);
  }
  renderChats();
}
function renderChats() {
  const box = $("nb"); box.replaceChildren();
  const list = nbEvents.filter((e) => !nbWho || e.author === nbWho);
  if (!list.length) { box.append(el("p", "muted", nbWho ? say("{0} hasn't shared a conversation yet.", nbWho) : tr("No conversations shared yet. They appear here when people work with their AI in the room (chat sharing on)."))); return; }
  let n = 0;
  for (const e of list) {
    const isIn = e.type === "chat_user";
    if (isIn) n++;
    const cell = el("div", "cell " + (isIn ? "in" : e.type === "chat_ai" ? "out" : "note"));
    cell.append(el("div", "n", isIn ? "In [" + n + "]" : e.type === "chat_ai" ? "Out [" + n + "]" : tr("note")));
    const c = el("div", "c");
    const from = e.client ? " (" + e.client + ")" : "";
    const label = say(isIn ? "{0} asked their AI{1}" : e.type === "chat_ai" ? "{0}'s AI{1} answered" : "{0} wrote to the room{1}", e.author, from);
    c.append(el("span", "meta", label + " · " + when(e.ts)));
    c.append(block(e.text || ""));
    cell.append(c); box.append(cell);
  }
}
$("ipynb").onclick = (ev) => {
  ev.preventDefault();
  const list = nbEvents.filter((e) => !nbWho || e.author === nbWho);
  const md = (t) => String(t).split("\\n").map((l, i, a) => l + (i < a.length - 1 ? "\\n" : ""));
  const cells = list.map((e) => ({ cell_type: "markdown", metadata: {}, source: md(
    (e.type === "chat_user" ? "### " + e.author + " asked their AI" : e.type === "chat_ai" ? "**" + e.author + "'s AI answered**" : "_" + e.author + " wrote to the room_") +
    "  \\n_" + when(e.ts, true) + "_\\n\\n" + (e.type === "chat_user" ? "> " + String(e.text || "").replace(/\\n/g, "\\n> ") : (e.text || ""))) }));
  const nb = { nbformat: 4, nbformat_minor: 5, metadata: { title: (me.room.name || "room") + " conversations" }, cells };
  const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(nb, null, 1)], { type: "application/x-ipynb+json" }));
  a.download = ((me.room.name || "room") + (nbWho ? "-" + nbWho : "") + "-conversations").replace(/[^\\p{L}\\p{N}.-]+/gu, "_") + ".ipynb";
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

// ---- memory: a tiny markdown view (headings, bullets, paragraphs) ----
async function loadMemory() {
  const box = $("memory");
  try {
    const m = await (await api("/memory")).json();
    box.replaceChildren();
    if (m.empty) box.append(el("p", "muted", tr("The project memory is still empty. Ask any connected AI to save the project context to the collab project memory.")));
    let list = null, quote = null;
    // a line wrapped in _underscores_ is a hint or a signature: show it quietly, without the markers
    const para = (t) => { const it = /^_(.+)_$/.exec(t.trim()); const p = el("p", it ? "muted" : ""); p.append(rich(it ? it[1] : t)); return p; };
    for (const line of m.content.split("\\n")) {
      if (/^#{1,2} /.test(line)) { box.append(el("h3", "", line.replace(/^#+ /, ""))); list = quote = null; }
      else if (/^>/.test(line)) { if (!quote) box.append(quote = el("p", "muted", "")); else quote.textContent += " "; quote.textContent += line.replace(/^>\\s?/, ""); list = null; }
      else if (/^\\s*[-*] /.test(line)) { if (!list) box.append(list = el("ul")); const li = el("li"); li.append(rich(line.replace(/^\\s*[-*] /, ""))); list.append(li); quote = null; }
      else if (line.trim() && !line.startsWith("<!--")) { box.append(para(line)); list = quote = null; }
      else quote = null;
    }
    const h = el("p"); const a = el("a", "", tr("History: who wrote what, and bring back an earlier version")); a.href = "#";
    a.onclick = (ev) => { ev.preventDefault(); show("files"); openFile("PROJECT_MEMORY.md"); };
    h.append(a); box.append(h);
  } catch (e) { box.textContent = tr("Couldn't load the memory:") + " " + e.message; }
}

// ---- files ----
const IMAGES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", bmp: "image/bmp", avif: "image/avif" };
async function loadFiles() {
  const files = await (await api("/files?binary=1")).json();
  $("fileCount").textContent = say("Files: {0}", files.length);
  const body = $("fileList"); body.replaceChildren();
  for (const f of files) {
    const tr = el("tr", "file");
    tr.append(el("td", "", f.path), el("td", "", "v" + f.version), el("td", "meta", f.updatedBy + ", " + when(f.updatedAt)));
    tr.onclick = () => openFile(f.path);
    body.append(tr);
  }
}
async function openFile(path) {
  let r;
  try { r = await (await api("/file?binary=1&path=" + encodeURIComponent(path))).json(); } catch (e) { $("upMsg").textContent = path + ": " + e.message; return; }
  const f = { path };
  $("viewName").hidden = $("view").hidden = false;
  $("viewName").textContent = f.path + " (v" + r.version + ")";
  $("viewActs").hidden = !!r.binary;
  $("copyFileMsg").textContent = "";
  $("copyFile").onclick = () => copyText(
    tr("Here is the file") + " " + path + " (v" + r.version + ") " + tr("from our shared project") + ":\\n\\n" + FENCE + "\\n" + r.content + (r.content.endsWith("\\n") ? "" : "\\n") + FENCE + "\\n\\n" +
      tr("If you change it, give me the whole new file, starting with the line") + " ### FILE: " + path, $("copyFileMsg"));
  if (r.binary) {
    // a picture is shown; anything else (a font, a PDF...) can be saved
    const bytes = Uint8Array.from(atob(r.content), (c) => c.charCodeAt(0));
    const ext = (f.path.split(".").pop() || "").toLowerCase();
    const type = IMAGES[ext] || "application/octet-stream";
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const a = el("a", "", say("Save {0} ({1} KB)", f.path.split("/").pop(), Math.max(1, Math.round(r.size / 1024))));
    a.href = url; a.download = f.path.split("/").pop();
    $("view").replaceChildren(...(IMAGES[ext] ? [Object.assign(el("img", "pic"), { src: url, alt: f.path }), el("br")] : []), a);
  } else $("view").textContent = r.content;
  $("viewName").scrollIntoView({ behavior: "smooth" });
  showHistory(path).catch(() => {});
}

// every saved version of a file, and "bring back" for the earlier ones (saved as a new version: nothing is lost)
async function showHistory(path) {
  const box = $("hist");
  const list = await (await api("/history?path=" + encodeURIComponent(path))).json();
  box.replaceChildren(el("h3", "", tr("History")));
  box.hidden = false;
  for (const v of list) {
    const row = el("div", "hv");
    row.append(el("span", "", "v" + v.version + " · " + when(v.ts) + " · " + v.author + " · " + (v.deleted ? tr("deleted the file") : (v.summary || say("{0} bytes", v.size)))));
    if (v.version !== list[0].version && !v.deleted) {
      const b = el("button", "act small", tr("Bring back"));
      b.onclick = async () => {
        if (!confirm(say("Bring back v{0} of {1}? It is saved as a new version, so nothing is lost.", v.version, path))) return;
        if (!(await askName())) return;
        try { await api("/restore", { method: "POST", body: JSON.stringify({ path, version: v.version }) }); await loadFiles(); openFile(path); }
        catch (e) { alert(e.message); }
      };
      row.append(" ", b);
    }
    box.append(row);
  }
}

// adding files from this page (people without an AI tool: a designer's pictures, a manager's document)
async function askName() {
  if (me.name || $("who").value) return true;
  const n = prompt(tr("Your name (the team sees who added what):"));
  if (!n) return false;
  $("who").value = n; localStorage.setItem("collab-name", n);
  return true;
}
const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
async function upload(files) {
  if (!files.length || !(await askName())) return;
  const out = [];
  for (const f of files) {
    if (f.size > 1024 * 1024) { out.push(say("{0}: larger than 1 MB, not added", f.name)); continue; }
    const buf = new Uint8Array(await f.arrayBuffer());
    let text = null;
    if (!buf.subarray(0, 8000).includes(0)) { try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf); } catch {} }
    const body = { path: f.name, content: text !== null ? text : b64(buf), summary: "added on the room page" };
    try { await api(text !== null ? "/file" : "/blob", { method: "PUT", body: JSON.stringify(body) }); out.push(f.name + ": added"); }
    catch (e) { out.push(f.name + ": " + e.message); }
  }
  $("upMsg").textContent = out.join(" · ");
  loadFiles();
}
$("addFiles").onclick = () => $("pick").click();
$("pick").onchange = () => { upload([...$("pick").files]); $("pick").value = ""; };
const filesPanel = $("files");
filesPanel.ondragover = (ev) => { ev.preventDefault(); filesPanel.classList.add("drop"); };
filesPanel.ondragleave = () => filesPanel.classList.remove("drop");
filesPanel.ondrop = (ev) => { ev.preventDefault(); filesPanel.classList.remove("drop"); upload([...ev.dataTransfer.files]); };
// ---- any AI chat: copy the project into a chat, bring the answer (and the files it writes) back ----
const FENCE = String.fromCharCode(96).repeat(3);
const FILE_RE = /^#{2,4}\\s*FILE:\\s*([^\\n]+?)\\s*\\n+\\x60{3}[^\\n]*\\n([\\s\\S]*?)\\n\\x60{3}\\s*$/gm;
async function copyText(text, msgEl) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    // no clipboard access (an http:// page on a phone): select it so the person can copy it themselves
    const t = $("answer"); const prev = t.value; t.value = text; t.select(); document.execCommand("copy"); t.value = prev;
  }
  msgEl.textContent = tr("Copied. Paste it into your AI chat.");
}
$("copyAll").onclick = async () => {
  if (!(await askName())) return;
  const who = me.name || $("who").value;
  $("copyMsg").textContent = tr("Getting the project…");
  try {
    const b = await (await api("/briefing")).json();
    copyText(
      tr("You are helping") + " " + who + " " + tr("with a shared project. Other people work on it too, each with their own AI. Below is everything about it, from the team's room. Read it, then help me. Answer in my language.") + "\\n" +
        tr("When you create or change a file, write the WHOLE file like this, so it can be saved to the project:") + "\\n### FILE: path/to/file\\n" + FENCE + "\\n" + tr("(the full content)") + "\\n" + FENCE + "\\n\\n" + b.text,
      $("copyMsg"),
    );
  } catch (e) { $("copyMsg").textContent = e.message; }
};
$("sendAnswer").onclick = async () => {
  const text = $("answer").value.trim();
  if (!text || !(await askName())) return;
  const saved = [], failed = [];
  // "### FILE: path" followed by a fenced block: the whole new content of that file
  const re = FILE_RE;
  for (const m of text.matchAll(re)) {
    const path = m[1].replace(/^[\x60*_]+|[\x60*_]+$/g, "").trim();
    try { await api("/file", { method: "PUT", body: JSON.stringify({ path, content: m[2] + "\\n", summary: tr("from an AI chat") }) }); saved.push(path); }
    catch (e) { failed.push(path + ": " + e.message); }
  }
  try { await api("/chat", { method: "POST", body: JSON.stringify({ entries: [{ role: "ai", text }] }) }); }
  catch (e) { failed.push(e.message); }
  $("answer").value = "";
  $("answerMsg").textContent = (saved.length ? tr("Saved files:") + " " + saved.join(", ") + ". " : "") + tr("The answer is in Conversations.") + (failed.length ? " " + tr("Not saved:") + " " + failed.join("; ") : "");
};

$("zip").onclick = async () => {
  const blob = await (await api("/archive.zip")).blob();
  const a = el("a"); a.href = URL.createObjectURL(blob); a.download = (me.room.name || "project").replace(/[^\\w.-]+/g, "_") + ".zip";
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

// ---- tasks: the room's board (each AI takes, finishes and reviews tasks; see /collab:plan) ----
const COLS = [["todo", "To do"], ["doing", "In progress"], ["review", "Waiting for review"], ["blocked", "Blocked"], ["done", "Done"]];
async function loadTasks() {
  let b;
  try { b = await (await api("/tasks")).json(); } catch { return; }
  $("tasksHead").textContent = b.tasks.length
    ? (b.coordinator ? tr("Coordinator:") + " " + b.coordinator + ". " : "") + (b.autopilot ? tr("Autopilot on: accepted work brings the next task.") + " " : "") + (b.auto ? tr("The optimizer hands out the tasks by itself.") + " " : "") + tr("Each AI takes its task, marks it done, and the coordinator reviews it.")
    : tr("No tasks yet. In your AI chat: /collab:plan (or ask it to split the work among the team).");
  const board = $("board"); board.replaceChildren();
  $("byPerson").textContent = byPerson ? tr("By status") : tr("By person");
  if (!b.tasks.length) return;
  if (byPerson) { personBoard(b, board); loadContrib(); return; }
  for (const [st, label] of COLS) {
    const list = b.tasks.filter((t) => t.status === st);
    const col = el("div", "col"); col.append(el("h3", "", tr(label) + " (" + list.length + ")"));
    for (const t of (st === "done" ? list.slice(-20).reverse() : list)) {
      const c = el("div", "task");
      c.append(el("div", "", "#" + t.id + " " + t.title));
      const bits = [t.assignee || tr("Anyone")];
      const wait = t.after.filter((n) => { const d = b.tasks.find((x) => x.id === n); return d && d.status !== "done" && d.status !== "cancelled"; });
      if (wait.length && st === "todo") bits.push(tr("after") + " " + wait.map((n) => "#" + n).join(", "));
      if (t.files.length) bits.push(t.files.join(", "));
      c.append(el("div", "meta", bits.join(" · ")));
      if (t.note && st !== "todo") c.append(el("div", "meta", t.note.length > 160 ? t.note.slice(0, 160) + "…" : t.note));
      if (t.details) c.title = t.details;
      col.append(c);
    }
    board.append(col);
  }
  loadContrib();
}
// each person's column: what they do now, what's next, what waits for review (the team's split of the work)
let byPerson = localStorage.getItem("collab-tasks-by") === "person";
$("byPerson").onclick = () => { byPerson = !byPerson; localStorage.setItem("collab-tasks-by", byPerson ? "person" : "status"); loadTasks(); };
// the optimizer: what holds the team up, and a better hand-out of the tasks to apply with one click
$("optimize").onclick = () => { if ($("optBox").hidden) runOptimize(); else $("optBox").hidden = true; };
async function runOptimize(apply, auto) {
  const box = $("optBox");
  let o, b;
  try {
    o = await (await post("/optimize", { apply: !!apply, tasks: apply, auto })).json();
    b = await (await api("/tasks")).json();
  } catch (e) { box.replaceChildren(el("div", "", e.message)); box.hidden = false; return; }
  const name = (id) => { const t = b.tasks.find((x) => x.id === id); return "#" + id + (t ? " " + t.title : ""); };
  const steps = (n) => n === null ? tr("can't be finished as it is") : String(n);
  const say = {
    loop: "These tasks wait for each other in a circle:", blocked: "Blocked:", review: "Waiting for review:", stalled: "Standing still, its person is away:",
    away: "Not started, their person is away:", same_files: "Two people are changing the same files:", idle: "Nothing to do right now:", nobody: "Nobody has been active for two days.",
  };
  box.replaceChildren();
  if (!o.open) { box.append(el("div", "", tr("No open tasks: plan the next step."))); box.hidden = false; return; }
  const change = o.moves.length > 0;
  box.append(el("div", "", tr("Steps left:") + " " + steps(o.now) + (change && o.after !== o.now ? " → " + steps(o.after) : "") + ". " + tr("One step: everyone does one task at the same time.")));
  for (const f of o.findings) {
    const bits = [tr(say[f.kind] || f.kind)];
    if (f.kind === "idle") { bits.push(f.who + "."); if (f.tasks.length) bits.push(tr("Most work waits for this task, split it:"), name(f.tasks[0])); }
    else { bits.push(f.tasks.map(name).join(", ")); if (f.who) bits.push("(" + f.who + ")"); }
    if (f.unlocks) bits.push("· " + tr("tasks waiting for it:") + " " + f.unlocks);
    box.append(el("div", "meta", "• " + bits.join(" ")));
  }
  const list = (head, moves) => {
    box.append(el("div", "", head));
    for (const m of moves) box.append(el("div", "meta", "• #" + m.task + " " + m.title + ": " + (m.from && m.from !== m.to ? m.from + " → " : "") + m.to));
  };
  if (o.applied.length) list(tr("Handed out now:"), o.applied);
  if (change) {
    list(tr("Better hand-out:"), o.moves);
    const ok = el("button", "act", tr("Hand out like this"));
    ok.onclick = () => runOptimize(o.moves.map((m) => m.task));
    box.append(ok);
  } else if (!o.applied.length && o.now !== null) box.append(el("div", "", tr("The tasks are already handed out well.")));
  const sw = el("button", "act", o.auto ? tr("Don't move tasks by itself") : tr("Hand out tasks by itself"));
  sw.onclick = () => runOptimize(undefined, !o.auto);
  box.append(el("div", "meta", o.auto ? tr("The optimizer is on: it gives waiting tasks to people who are free. Tasks someone took, or was given on purpose, stay with them.") : tr("The optimizer is off: tasks stay with whoever has them.")), sw);
  box.hidden = false;
  if (apply || auto !== undefined) loadTasks();
}
function personBoard(b, board) {
  const open = b.tasks.filter((t) => t.status !== "done" && t.status !== "cancelled");
  const names = [...new Set(open.map((t) => t.assignee || ""))].sort((x, y) => (x === "" ? 1 : y === "" ? -1 : x.localeCompare(y)));
  const order = { doing: 0, review: 1, blocked: 2, todo: 3 };
  const label = Object.fromEntries(COLS);
  for (const n of names) {
    const list = open.filter((t) => (t.assignee || "") === n).sort((x, y) => order[x.status] - order[y.status] || x.id - y.id);
    const col = el("div", "col"); col.append(el("h3", "", (n || tr("Anyone")) + " (" + list.length + ")"));
    for (const t of list) {
      const c = el("div", "task");
      c.append(el("div", "", "#" + t.id + " " + t.title));
      c.append(el("div", "meta", tr(label[t.status] || t.status) + (t.files.length ? " · " + t.files.join(", ") : "")));
      if (t.details) c.title = t.details;
      col.append(c);
    }
    board.append(col);
  }
  if (!names.length) board.append(el("p", "muted", tr("Everything is done.")));
}

// ---- proposals: changes sent for review, applied or rejected here or by an AI (collab_review) ----
async function countProposals() {
  try {
    const list = await (await api("/proposals")).json();
    const tab = document.querySelector('nav button[data-tab="proposals"]');
    tab.textContent = tr("Proposals") + (list.length ? " (" + list.length + ")" : "");
    if (!$("proposals").hidden) renderProposals(list);
  } catch {}
}
async function loadProposals() {
  try { renderProposals(await (await api("/proposals?all=1")).json()); }
  catch (e) { $("propList").textContent = tr("Proposals need the room's server to be updated.") + " (" + e.message + ")"; }
}
function renderProposals(list) {
  const box = $("propList"); box.replaceChildren();
  if (!list.length) { box.append(el("p", "muted", tr("Nothing is waiting for review."))); return; }
  for (const p of list) {
    const d = el("div", "task");
    d.append(el("div", "", "#" + p.id + " " + p.title));
    const st = { open: tr("waiting for review"), applied: tr("applied"), rejected: tr("rejected"), withdrawn: tr("withdrawn") }[p.status] || p.status;
    d.append(el("div", "meta", p.author + " · " + when(p.createdAt) + " · " + st + (p.decidedBy ? " (" + p.decidedBy + ")" : "") + (p.note ? " · " + p.note : "")));
    d.append(el("div", "meta", p.files.map((f) => f.path + (f.deleted ? " ✕" : "")).join(", ")));
    const out = el("pre"); out.hidden = true;
    const btn = (label, fn) => { const b = el("button", "act", label); b.onclick = fn; d.append(b, " "); return b; };
    btn(tr("Show changes"), async () => {
      if (!out.hidden) { out.hidden = true; return; }
      try { const x = await (await api("/proposal?id=" + p.id)).json(); out.textContent = x.changes.map((c) => c.diff).join("\\n\\n"); out.hidden = false; }
      catch (e) { alert(e.message); }
    });
    const decide = async (action, note) => {
      try { await post("/proposal", { id: p.id, action, note }); loadProposals(); countProposals(); }
      catch (e) { alert(e.message); }
    };
    if (p.status === "open") {
      const mine = me.name && p.author === me.name;
      if (mine) btn(tr("Withdraw"), () => decide("withdraw"));
      else {
        btn(tr("Apply"), () => { if (confirm(tr("Apply these changes to the project?"))) decide("apply"); });
        btn(tr("Reject"), () => { const why = prompt(tr("Why? (the author sees it)"), ""); if (why !== null) decide("reject", why); });
      }
    }
    d.append(out);
    box.append(d);
  }
}

async function loadContrib() {
  let list;
  try { list = await (await api("/contributions")).json(); } catch { return; }
  const t = $("contrib"); t.replaceChildren();
  const head = el("tr");
  for (const h of ["", "Tasks done", "First time", "Sent back", "In progress", "File changes", "Requests to AI", "Last active"]) head.append(el("th", "meta", tr(h)));
  t.append(head);
  for (const c of list) {
    const line = el("tr");
    for (const v of [c.name, c.tasksDone, c.firstTime, c.sentBack, c.inProgress + c.inReview, c.fileEdits + " " + tr("in") + " " + c.filesTouched + " " + tr(c.filesTouched === 1 ? "file" : "files"), c.chatTurns, c.lastActive ? when(c.lastActive) : ""]) line.append(el("td", "", String(v)));
    t.append(line);
  }
}
setInterval(() => { if (!$("tasks").hidden && !document.hidden) loadTasks(); }, 120000);

// ---- team: roles, team link, invites (owner and admins manage) ----
const ROLE = { owner: "owner", admin: "admin", member: "member", removed: "removed", link: "joined with the owner's link" };
const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body || {}) });
async function loadTeam() {
  let t;
  try { t = await (await api("/team")).json(); } catch (e) { $("teamYou").textContent = String(e.message || e); return; }
  const role = t.you.role, manager = role === "owner" || role === "admin";
  const nm = t.you.name && t.you.name !== "viewer" ? t.you.name : "";
  $("teamYou").textContent = [nm ? say("You are {0} ({1}).", nm, tr(role === "guest" ? "team link" : role)) : role === "owner" ? tr("You opened the room owner's link.") : "",
    manager ? "" : tr("Only the owner and admins manage the team.")].filter(Boolean).join(" ");
  $("teamLinkBox").hidden = !manager; $("inviteBox").hidden = !manager;
  if (manager) {
    try { const l = await (await api("/team-link")).json(); $("teamLink").textContent = base + "/join/" + room + "#" + l.token; } catch {}
  }
  $("deleteBox").hidden = role !== "owner";
  const tb = $("teamTable"); tb.replaceChildren();
  for (const p of t.people) {
    if (p.name === "viewer") continue;
    const line = el("tr");
    line.append(el("td", "", p.name), el("td", "meta", tr(ROLE[p.role] || p.role)), el("td", "meta", p.lastSeen ? say("active {0}", when(p.lastSeen)) : ""));
    const td = el("td");
    const btn = (label, fn) => { const b = el("button", "act", label); b.onclick = async () => { try { await fn(); } catch (e) { alert(e.message || e); } loadTeam(); }; td.append(b, " "); };
    if (manager && p.role === "member") btn(tr("Make admin"), () => post("/admins", { name: p.name, admin: true }));
    if (p.role === "admin" && (role === "owner" || p.name === t.you.name)) btn(tr("Remove admin"), () => post("/admins", { name: p.name, admin: false }));
    if (manager && (p.role === "member" || (p.role === "admin" && role === "owner"))) {
      btn(tr("Remove"), async () => {
        if (!confirm(say("Remove {0} from the room now?", p.name))) return;
        const r = await (await post("/revoke", { name: p.name })).json();
        if (r.teamLink) alert(say("{0} came in with the team link, so it was replaced. Use the new link for future invites.", p.name));
      });
    }
    line.append(td); tb.append(line);
  }
}
$("deleteRoom").onclick = async () => {
  const n = prompt(tr("This deletes the room for everyone: files, history, conversations, tasks. Files in people's folders stay. It can't be undone. To confirm, type the room's name:") + " " + me.room.name);
  if (n === null) return;
  try { await api("", { method: "DELETE", body: JSON.stringify({ name: n }) }); } catch (e) { alert(e.message); return; }
  $("main").hidden = true; $("bad").textContent = tr("The room was deleted."); $("bad").hidden = false;
};
$("teamCopy").onclick = () => navigator.clipboard && navigator.clipboard.writeText($("teamLink").textContent);
$("teamReset").onclick = async () => {
  if (!confirm(tr("Make a new team link? The old one stops letting people in; people already in keep their access."))) return;
  await post("/team-link"); loadTeam();
};
$("inviteForm").onsubmit = async (ev) => {
  ev.preventDefault();
  const r = await (await post("/invites", { name: $("inviteName").value })).json();
  const link = base + "/join/" + room + "#" + r.token;
  $("inviteOut").hidden = false;
  $("inviteOut").textContent = say("Send this to {0} (only to them):", r.name) + "\\n\\n" + link + "\\n\\n" + tr("In Claude with the collab plugin:") + "  /collab:join " + link;
  $("inviteName").value = "";
  loadTeam();
};
</script>
</body></html>`;
}
