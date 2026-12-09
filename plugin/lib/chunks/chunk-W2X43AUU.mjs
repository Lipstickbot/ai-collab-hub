import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
import{renderMemory,renderUpdates}from"./chunk-WNFKTYIN.mjs";async function buildContext(api,o){const r=await api.updates({reader:o.reader,peek:o.peek,limit:200});const fresh=!!r.fresh;if(o.peek)return{text:"",count:r.events.length,fresh};const parts=[];const chat=o.audience==="chat";if(o.memory==="always"||o.memory==="fresh"&&fresh){const m=await api.memory();if(!chat){parts.push(`<collab-project-memory>
You are "${api.me}" in a shared collaboration room; other people and their AIs work on this project too. This is the shared project memory. Keep it current with collab_memory_update.

${renderMemory(m)}
</collab-project-memory>`)}else if(!m.empty){parts.push(`<project-memory>
${m.content.trim()}
</project-memory>`)}}if(r.events.length){const feed=chat?await renderUpdates(api,r.events,true,4e3,12e3):await renderUpdates(api,r.events,true,8e3);parts.push(chat?`<team-updates>
${feed}
</team-updates>`:`<collab-room-updates>
New activity from teammates in the shared room since your last turn (the project folder is live-synced, file changes are already on disk). Mention anything relevant to the user.

${feed}
</collab-room-updates>`)}if(chat&&parts.length){parts.unshift(`[Context from my team's shared project room (ai-collab-hub). Teammates work on the same project with their own AIs. Take it into account; my request follows after it.]`)}return{text:parts.join("\n\n"),count:r.events.length,fresh}}export{buildContext};
