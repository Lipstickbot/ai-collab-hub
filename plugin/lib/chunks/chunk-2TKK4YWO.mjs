import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
import{HubClient,findProjectRoot,loadConfig,parseInvite,saveConfig,updateJson}from"./chunk-EFYANA55.mjs";import{readFileSync}from"node:fs";import{homedir,platform}from"node:os";import{join,resolve}from"node:path";function readJsonSafe(file){try{return JSON.parse(readFileSync(file,"utf8"))}catch{return null}}async function joinFolder(invite,o){const say=o.say??(m=>say(m));const inv=parseInvite(invite);const root=resolve(o.dir??".");const prev=readJsonSafe(join(root,".collab","config.json"));if(prev?.room&&prev.room!==inv.room){throw new Error(`This folder is already connected to another room (${prev.room}). Join this room from another, empty folder.`)}const who=await new HubClient({...inv,name:o.name??"",client:o.client??"cli"}).whoami();const name=who.name??o.name??await ask("Your name (how teammates will see you): ")??"";if(!name.trim())throw new Error("--name <you> is required (how teammates will see you)");if(who.name&&o.name&&o.name!==who.name)say(`(this is ${who.name}'s personal invite, so you appear as ${who.name})`);let shareChat=o.shareChat??true;if(o.shareChat===void 0){const a=await ask("Share your conversation with your AI in this room, so teammates can continue where you stop?\n(secrets are masked; messages marked #private are never shared; you can change this later) [Y/n] ");if(a!==null)shareChat=!/^n/i.test(a.trim())}const conn={...inv,name:name.trim(),shareChat};const api=new HubClient({hub:conn.hub,room:conn.room,key:conn.key,name:conn.name,client:o.client??"cli"});const st=await api.status();await saveConfig(root,conn);await api.join();say(`Joined room "${st.room.name}" as ${conn.name}. Config saved to ${join(root,".collab","config.json")} (git-ignored).`);say(`${st.fileCount} shared files, ${st.members.length} members so far.
`);say(shareChat?`Chat sharing is ON: your requests to your AI and its answers are shared with the room, so teammates can
continue where you stopped (obvious secrets are masked). Turn it off any time: collab-hub chat off
`:`Chat sharing is OFF. Turn it on with: collab-hub chat on
`);return{root,name:conn.name,shareChat,role:who.role,roomName:st.room.name,fileCount:st.fileCount,members:st.members.map(m=>m.name)}}async function ask(q){if(!process.stdin.isTTY)return null;const{createInterface}=await import("node:readline/promises");const rl=createInterface({input:process.stdin,output:process.stdout});try{return await rl.question(q)}finally{rl.close()}}var env=k=>process.env[k];async function setup(client,command,dir){const root=findProjectRoot(dir??process.cwd());if(!root)throw new Error("Run `collab-hub join ...` in your project folder first.");let[cmd,...cmdArgs]=command.split(" ").filter(Boolean);if(platform()==="win32"&&!/\.exe$/i.test(cmd))[cmd,cmdArgs]=["cmd",["/c",cmd,...cmdArgs]];const server={command:cmd,args:[...cmdArgs,"mcp"]};const serverWithDir={command:cmd,args:[...cmdArgs,"mcp","--dir",root]};const capture=src=>`${command} capture ${src}`;const isOurs=list=>JSON.stringify(list).includes(" capture ")||JSON.stringify(list).includes(' hook"');const markCaptured=key=>updateJson(join(root,".collab","config.json"),d=>{d.captured=[...new Set([...d.captured??[],key])]});switch(client){case"claude-code":case"claude":{await updateJson(join(root,".mcp.json"),d=>{d.mcpServers??={};d.mcpServers.collab=server});await updateJson(join(root,".claude","settings.local.json"),d=>{d.enabledMcpjsonServers=[...new Set([...d.enabledMcpjsonServers??[],"collab"])];d.hooks??={};for(const ev of["SessionStart","UserPromptSubmit","Stop"]){const list=d.hooks[ev]??=[];if(!isOurs(list))list.push({hooks:[{type:"command",command:capture("claude-code"),timeout:10}]})}});await markCaptured("claude-code");console.log(`Claude Code configured:
  .mcp.json                    -> MCP server "collab" (tools + live folder sync)
  .claude/settings.local.json  -> hooks: project memory at session start, teammates' news on every prompt,
                                  your chat shared with the room after every turn${loadConfig(root).shareChat?"":" (currently off)"}
Restart Claude Code in ${root}.`);return}case"gemini":case"gemini-cli":await updateJson(join(root,".gemini","settings.json"),d=>{d.mcpServers??={};d.mcpServers.collab=server;d.hooks??={};for(const ev of["SessionStart","BeforeAgent","AfterAgent"]){const list=d.hooks[ev]??=[];if(!isOurs(list))list.push({hooks:[{type:"command",name:"collab",command:capture("gemini"),timeout:1e4}]})}});await markCaptured("gemini");console.log(`Gemini CLI configured in .gemini/settings.json:
  MCP server "collab" (tools + live folder sync)
  hooks: project memory at session start, teammates' news before each prompt, your chat shared after each answer
Restart gemini in ${root}. If Gemini asks whether you trust this folder, answer yes: Gemini runs
project hooks only in trusted folders (it also shows a one-time notice listing them).`);return;case"cursor":await updateJson(join(root,".cursor","mcp.json"),d=>{d.mcpServers??={};d.mcpServers.collab=serverWithDir});await updateJson(join(root,".cursor","hooks.json"),d=>{d.version??=1;d.hooks??={};for(const ev of["beforeSubmitPrompt","afterAgentResponse"]){const list=d.hooks[ev]??=[];if(!isOurs(list))list.push({command:capture("cursor")})}});await markCaptured("cursor");console.log(`Cursor configured:
  .cursor/mcp.json   -> MCP server "collab" (enable it in Cursor settings > MCP)
  .cursor/hooks.json -> your chat shared with the room after each prompt and answer`);return;case"claude-desktop":{const p=platform()==="darwin"?join(homedir(),"Library","Application Support","Claude","claude_desktop_config.json"):platform()==="win32"?join(env("APPDATA")??homedir(),"Claude","claude_desktop_config.json"):join(homedir(),".config","Claude","claude_desktop_config.json");await updateJson(p,d=>{d.mcpServers??={};d.mcpServers.collab=serverWithDir});console.log(`Claude Desktop configured in ${p}. Restart Claude Desktop.`);return}case"codex":await markCaptured("codex");console.log(`Codex reads ~/.codex/config.toml (user level). Add:

notify = ${JSON.stringify([cmd,...cmdArgs,"capture","codex"])}   # shares each turn with the room

(Codex allows one notify program: if you already have one, keep yours and call
 "${command} capture codex '<payload>'" from it with the same JSON argument.)
`);console.log(`Add this to ~/.codex/config.toml:

[mcp_servers.collab]
command = ${JSON.stringify(cmd)}
args = ${JSON.stringify(serverWithDir.args)}
`);return;case"remote":case"chatgpt":{const cfg=loadConfig(root);const url=`${cfg.hub.replace(/\/+$/,"")}/mcp/${cfg.room}/${cfg.key}?name=${encodeURIComponent(cfg.name)}`;console.log(`Remote MCP URL (secret, it contains the room key):

  ${url}

ChatGPT: enable developer mode in the connector/apps settings and add a custom connector with this URL (no auth).
claude.ai: Settings > Connectors > Add custom connector, paste the URL.
Note: these clients can't see your local folder; they read and write the shared files through the hub.
Run "collab-hub sync" on your machine to mirror those changes into your local folder.

To share your ChatGPT / claude.ai / Gemini conversation automatically, install the browser extension
(see extension/README.md) and use this URL instead, so the AI doesn't log turns twice:

  ${url}&chat=auto`);return}default:throw new Error("usage: collab-hub setup <claude-code|gemini|cursor|claude-desktop|codex|remote> [--command '<how to run collab-hub>']")}}export{joinFolder,setup};
