import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
import{DEFAULT_NEGOTIATED_PROTOCOL_VERSION,JSONRPCMessageSchema,McpServer,SUPPORTED_PROTOCOL_VERSIONS,isInitializeRequest,isJSONRPCErrorResponse,isJSONRPCRequest,isJSONRPCResultResponse}from"./chunk-ADO634RV.mjs";import{AWAY_MS,buildContext,nextFor,optimize,projectBriefing,registerCollabTools,serverInstructions}from"./chunk-OVTEIIAW.mjs";import{MAX_MEMORY_BYTES,MEMORY_PATH,MEMORY_TEMPLATE,applyMemoryUpdate,memoryIsEmpty}from"./chunk-E6V2ZQ24.mjs";import{RUN,VERSION}from"./chunk-YXH5F7JB.mjs";import{merge3}from"./chunk-3ZP3EH5O.mjs";import{openBackup,sealBackup}from"./chunk-UZTHPN2F.mjs";import{newRoomKeys,signAddress}from"./chunk-MU3QZSHX.mjs";import{BATCH_FILES,ConflictError,HubError,MAX_CHAT_CHARS,MAX_FILE_BYTES,MAX_MESSAGE_CHARS,MAX_PROPOSAL_BYTES,normalizePath,sha256}from"./chunk-I6D65RQW.mjs";import{findSecretsInFile,redactSecrets}from"./chunk-OGWB4YCB.mjs";import{__commonJS,__toESM}from"./chunk-JGOO5AJ2.mjs";var require_content_type=__commonJS({"node_modules/content-type/index.js"(exports){"use strict";var PARAM_REGEXP=/; *([!#$%&'*+.^_`|~0-9A-Za-z-]+) *= *("(?:[\u000b\u0020\u0021\u0023-\u005b\u005d-\u007e\u0080-\u00ff]|\\[\u000b\u0020-\u00ff])*"|[!#$%&'*+.^_`|~0-9A-Za-z-]+) */g;var TEXT_REGEXP=/^[\u000b\u0020-\u007e\u0080-\u00ff]+$/;var TOKEN_REGEXP=/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;var QESC_REGEXP=/\\([\u000b\u0020-\u00ff])/g;var QUOTE_REGEXP=/([\\"])/g;var TYPE_REGEXP=/^[!#$%&'*+.^_`|~0-9A-Za-z-]+\/[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;exports.format=format;exports.parse=parse;function format(obj){if(!obj||typeof obj!=="object"){throw new TypeError("argument obj is required")}var parameters=obj.parameters;var type=obj.type;if(!type||!TYPE_REGEXP.test(type)){throw new TypeError("invalid type")}var string=type;if(parameters&&typeof parameters==="object"){var param;var params=Object.keys(parameters).sort();for(var i=0;i<params.length;i++){param=params[i];if(!TOKEN_REGEXP.test(param)){throw new TypeError("invalid parameter name")}string+="; "+param+"="+qstring(parameters[param])}}return string}function parse(string){if(!string){throw new TypeError("argument string is required")}var header=typeof string==="object"?getcontenttype(string):string;if(typeof header!=="string"){throw new TypeError("argument string is required to be a string")}var index=header.indexOf(";");var type=index!==-1?header.slice(0,index).trim():header.trim();if(!TYPE_REGEXP.test(type)){throw new TypeError("invalid media type")}var obj=new ContentType(type.toLowerCase());if(index!==-1){var key;var match;var value;PARAM_REGEXP.lastIndex=index;while(match=PARAM_REGEXP.exec(header)){if(match.index!==index){throw new TypeError("invalid parameter format")}index+=match[0].length;key=match[1].toLowerCase();value=match[2];if(value.charCodeAt(0)===34){value=value.slice(1,-1);if(value.indexOf("\\")!==-1){value=value.replace(QESC_REGEXP,"$1")}}obj.parameters[key]=value}if(index!==header.length){throw new TypeError("invalid parameter format")}}return obj}function getcontenttype(obj){var header;if(typeof obj.getHeader==="function"){header=obj.getHeader("content-type")}else if(typeof obj.headers==="object"){header=obj.headers&&obj.headers["content-type"]}if(typeof header!=="string"){throw new TypeError("content-type header is missing from object")}return header}function qstring(val){var str=String(val);if(TOKEN_REGEXP.test(str)){return str}if(str.length>0&&!TEXT_REGEXP.test(str)){throw new TypeError("invalid parameter value")}return'"'+str.replace(QUOTE_REGEXP,"\\$1")+'"'}function ContentType(type){this.parameters=Object.create(null);this.type=type}}});import{createServer}from"node:http";import{EventEmitter}from"node:events";function unifiedDiff(oldText,newText,path="file",context=3){const lines=t=>t===""?[]:t.replace(/\n$/,"").split("\n");const a=lines(oldText);const b=lines(newText);if(a.length*b.length>4e6){return`--- a/${path}
+++ b/${path}
(file too large for an inline diff: ${a.length} -> ${b.length} lines)
`}const n=a.length,m=b.length;const dp=Array.from({length:n+1},()=>new Uint32Array(m+1));for(let i2=n-1;i2>=0;i2--)for(let j2=m-1;j2>=0;j2--)dp[i2][j2]=a[i2]===b[j2]?dp[i2+1][j2+1]+1:Math.max(dp[i2+1][j2],dp[i2][j2+1]);const ops=[];let i=0,j=0;while(i<n||j<m){if(i<n&&j<m&&a[i]===b[j])ops.push({t:" ",s:a[i],ai:i++,bi:j++});else if(i<n&&(j>=m||dp[i+1][j]>=dp[i][j+1]))ops.push({t:"-",s:a[i],ai:i++,bi:j});else ops.push({t:"+",s:b[j],ai:i,bi:j++})}if(!ops.some(o=>o.t!==" "))return"";const out=[`--- a/${path}`,`+++ b/${path}`];let k=0;while(k<ops.length){while(k<ops.length&&ops[k].t===" ")k++;if(k>=ops.length)break;let start=Math.max(0,k-context);let end=k;while(end<ops.length){if(ops[end].t!==" "){end++;continue}let run=0;while(end+run<ops.length&&ops[end+run].t===" ")run++;if(end+run>=ops.length||run>2*context){end=Math.min(ops.length,end+context);break}end+=run}const hunk=ops.slice(start,end);const aStart=hunk[0].ai+1,bStart=hunk[0].bi+1;const aLen=hunk.filter(o=>o.t!=="+").length;const bLen=hunk.filter(o=>o.t!=="-").length;out.push(`@@ -${aLen?aStart:aStart-1},${aLen} +${bLen?bStart:bStart-1},${bLen} @@`);for(const o of hunk)out.push(o.t+o.s);k=end}return out.join("\n")+"\n"}function diffStats(oldText,newText){const d=unifiedDiff(oldText,newText);let added=0,removed=0;for(const l of d.split("\n")){if(l.startsWith("+")&&!l.startsWith("+++"))added++;else if(l.startsWith("-")&&!l.startsWith("---"))removed++}return{added,removed}}var NEW_READER_BACKLOG=50;var RoomService=class{constructor(store){this.store=store;this.bus.setMaxListeners(0)}store;bus=new EventEmitter;optimized=new Map;emit(e){this.bus.emit(e.room,e)}waitForEvent(room,ms,signal){return new Promise(resolve=>{const done=()=>{clearTimeout(t);this.bus.off(room,done);signal?.removeEventListener("abort",done);resolve()};const t=setTimeout(done,ms);this.bus.on(room,done);signal?.addEventListener("abort",done)})}api(room,me,client=null){if(me&&me!=="hub"&&client!=="web")this.seen(room,me,client);return new LocalRoomApi(this,room,me,client)}presence=new Map;seen(room,name,client){let r=this.presence.get(room);if(!r)this.presence.set(room,r=new Map);const now=Date.now();let p=r.get(name);if(!p)r.set(name,p={at:now,clients:new Map});p.at=now;if(client)p.clients.set(client,now)}online(room,ms=Number(process.env.COLLAB_ONLINE_MS??12e4)){const since=Date.now()-ms;const plumbing=new Set(["sync","cli","hook","mcp"]);return[...(this.presence.get(room)??new Map).entries()].filter(([,p])=>p.at>=since).sort((a,b)=>b[1].at-a[1].at).map(([name,p])=>({name,clients:[...p.clients.entries()].filter(([c,t])=>t>=since&&!plumbing.has(c)).map(([c])=>c),lastSeen:new Date(p.at).toISOString()}))}};var LocalRoomApi=class{constructor(svc,room,me,client){this.svc=svc;this.room=room;this.me=me;this.client=client;if(!me||me.length>64)throw new HubError(400,"a participant name (1-64 chars) is required")}svc;room;me;client;get store(){return this.svc.store}event(e){const ev=this.store.addEvent({...e,room:this.room,author:this.me,client:this.client});this.svc.emit(ev);return ev}async status(){const room=this.store.getRoom(this.room);if(!room)throw new HubError(404,"room not found");return{room,me:this.me,members:this.store.members(this.room),online:this.svc.online(this.room),fileCount:this.store.listFiles(this.room).length,lastSeq:this.store.lastSeq(this.room)}}async updates(opts={}){const limit=Math.min(Math.max(opts.limit??100,1),500);let since=opts.since;let fresh=false;if(since===void 0&&opts.reader){const stored=this.store.getCursor(this.room,opts.reader);fresh=stored===null;since=stored??Math.max(0,this.store.lastSeq(this.room)-NEW_READER_BACKLOG)}since??=0;const fetch=()=>{const raw=this.store.events(this.room,since,limit);const cursor=raw.length?raw[raw.length-1].seq:Math.max(since,0);const events=opts.includeOwn?raw:raw.filter(e=>e.author!==this.me);return{raw,events,cursor}};let r=fetch();const deadline=Date.now()+Math.min(opts.wait??0,60)*1e3;while(r.events.length===0&&Date.now()<deadline){since=r.cursor;await this.svc.waitForEvent(this.room,deadline-Date.now());r=fetch()}if(opts.reader&&!opts.peek)this.store.setCursor(this.room,opts.reader,r.cursor);return{events:r.events,cursor:r.cursor,...fresh?{fresh}:{}}}async send(text){text=String(text??"").trim();if(!text)throw new HubError(400,"empty message");if(text.length>MAX_MESSAGE_CHARS)throw new HubError(413,"message too long");return this.event({type:"message",text:redactSecrets(text),path:null,version:null})}async logChat(entries){if(!Array.isArray(entries))throw new HubError(400,"entries must be an array");if(entries.length>500)throw new HubError(413,"too many entries at once (max 500)");const out=[];for(const e of entries){if(e?.role!=="user"&&e?.role!=="ai")throw new HubError(400,'role must be "user" or "ai"');let text=redactSecrets(String(e.text??"").trim());if(!text)continue;if(text.length>MAX_CHAT_CHARS)text=text.slice(0,MAX_CHAT_CHARS)+"\n\u2026(cut)";out.push(this.event({type:e.role==="user"?"chat_user":"chat_ai",text,path:null,version:null}))}return out}async retract(seqs){if(!Array.isArray(seqs)||seqs.some(s=>!Number.isInteger(s)))throw new HubError(400,"seqs must be event numbers");return{removed:this.store.retract(this.room,this.me,seqs)}}async chatHistory(opts={}){const limit=Math.min(Math.max(opts.limit??50,1),500);return this.store.latestOfTypes(this.room,["chat_user","chat_ai","message"],limit,opts.author||void 0)}async join(){const e=this.event({type:"join",text:null,path:null,version:null});this.autoOptimize();return e}async listFiles(opts={}){const live=this.store.listFiles(this.room).filter(f=>opts.binary||!f.binary);if(!opts.includeDeleted)return live;return[...live,...this.store.listDeleted(this.room)]}async readFile(path,version){return this.store.getFile(this.room,normalizePath(path),version)}async writeFile(path,content,opts={}){path=normalizePath(path);if(typeof content!=="string")throw new HubError(400,"content must be a string");if(opts.binary)return this.writeBinary(path,content,opts);if(Buffer.byteLength(content)>MAX_FILE_BYTES)throw new HubError(413,"file too large (max 1 MiB)");const secrets=findSecretsInFile(content);if(secrets.length){throw new HubError(422,`${path} looks like it contains a secret (${secrets.join(", ")}), so it was not shared. Move the secret to .env (never synced), or if it is a fake/test value add a "collab:allow-secrets" comment to the file.`)}const before=this.store.getFile(this.room,path);const meta=this.store.putFile(this.room,path,content,this.me,opts.baseVersion);if(!before||before.version!==meta.version){const{added,removed}=diffStats(before&&!before.binary?before.content:"",content);const stats=before?`+${added} -${removed}`:`new file, ${content.split("\n").length} lines`;this.event({type:"file_put",path,version:meta.version,text:opts.summary?`${opts.summary} (${stats})`:stats})}return meta}writeBinary(path,content,opts){if(content.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(content))throw new HubError(400,"a binary file's content must be base64");const size=Buffer.from(content,"base64").length;if(size>MAX_FILE_BYTES)throw new HubError(413,"file too large (max 1 MiB)");const before=this.store.fileMeta(this.room,path);const meta=this.store.putFile(this.room,path,content,this.me,opts.baseVersion,true);if(!before||before.deleted||before.version!==meta.version){const stats=`${before&&!before.deleted?"":"new "}binary file, ${kb(size)}`;this.event({type:"file_put",path,version:meta.version,text:opts.summary?`${opts.summary} (${stats})`:stats})}return meta}async readFiles(paths){if(!Array.isArray(paths)||paths.length>BATCH_FILES)throw new HubError(400,`paths: a list of at most ${BATCH_FILES}`);let budget=4e6;return paths.map(p=>{const path=normalizePath(String(p));const meta=this.store.fileMeta(this.room,path);if(!meta||meta.deleted)return{path,missing:true};if(budget<=0)return{path,later:true};const f=this.store.getFile(this.room,path);budget-=f.content.length;return f})}async writeFiles(files){if(!Array.isArray(files)||files.length>BATCH_FILES)throw new HubError(400,`files: a list of at most ${BATCH_FILES}`);const out=[];for(const f of files){const path=String(f?.path??"");try{out.push({path,ok:await this.writeFile(path,f.content,{baseVersion:f.baseVersion,summary:f.summary,binary:!!f.binary})})}catch(e){if(e instanceof ConflictError)out.push({path,conflict:e.current});else if(e instanceof HubError)out.push({path,error:e.message,status:e.status});else throw e}}return out}async history(path,limit){return this.store.fileHistory(this.room,normalizePath(path),Math.min(Math.max(Number(limit)||50,1),200))}async restore(path,version){path=normalizePath(path);const old=this.store.getFile(this.room,path,Number(version));if(!old){const was=this.store.fileHistory(this.room,path,200).find(v=>v.version===Number(version));throw new HubError(404,was?.deleted?`v${version} of ${path} is the file being deleted: pick an earlier version`:`${path} has no version ${version}`)}const cur=this.store.fileMeta(this.room,path);if(cur&&!cur.deleted&&cur.sha===old.sha)return cur;return this.writeFile(path,old.content,{binary:!!old.binary,summary:`restored v${version}`})}async propose(title,files){title=String(title??"").trim().slice(0,200)||"changes";if(!Array.isArray(files)||!files.length||files.length>BATCH_FILES)throw new HubError(400,`files: 1 to ${BATCH_FILES} files`);let bytes=0;const clean=[];const seen=new Set;for(const f of files){const path=normalizePath(String(f?.path??""));if(seen.has(path))throw new HubError(400,`${path} is in the proposal twice`);seen.add(path);const content=f?.content===null||f?.content===void 0?null:String(f.content);if(content!==null)bytes+=content.length;if(content!==null&&f?.binary&&Buffer.from(content,"base64").length>MAX_FILE_BYTES)throw new HubError(413,`${path} is too large (max 1 MiB)`);if(content!==null&&!f?.binary){if(Buffer.byteLength(content)>MAX_FILE_BYTES)throw new HubError(413,`${path} is too large (max 1 MiB)`);const secrets=findSecretsInFile(content);if(secrets.length)throw new HubError(422,`${path} looks like it contains a secret (${secrets.join(", ")}): move it to .env (never shared) and send again`)}clean.push({path,content,binary:!!f?.binary,baseVersion:Math.max(0,Number(f?.baseVersion)||0)})}if(bytes>MAX_PROPOSAL_BYTES)throw new HubError(413,`the proposal is too big (more than ${MAX_PROPOSAL_BYTES/1024/1024} MB)`);const id=this.store.addProposal(this.room,this.me,redactSecrets(title),clean);const names=clean.map(f=>f.path);this.event({type:"message",text:`[proposal #${id}] ${this.me} sent ${clean.length===1?"1 file":`${clean.length} files`} for review: "${title}" (${names.slice(0,6).join(", ")}${names.length>6?", \u2026":""}). Apply it or reject it: collab_review, or the Proposals tab on the room's page.`,path:null,version:null});return this.strip(this.store.proposals(this.room,{id})[0])}async proposals(opts={}){return this.store.proposals(this.room,{all:!!opts.all}).map(p=>this.strip(p))}async proposal(id){const p=this.store.proposals(this.room,{id:Number(id)})[0];if(!p)throw new HubError(404,`there is no proposal #${id}`);const changes=p.content.map(f=>{const cur=this.store.fileMeta(this.room,f.path);const now=cur&&!cur.deleted?this.store.getFile(this.room,f.path):null;if(f.binary||now?.binary){return{path:f.path,diff:f.content===null?`${f.path}: deleted (binary file)`:`${f.path}: binary file, ${kb(Buffer.from(f.content,"base64").length)}`}}return{path:f.path,diff:unifiedDiff(now?.content??"",f.content??"",f.path)}});return{...this.strip(p),changes}}async decideProposal(id,action,note=""){const p=this.store.proposals(this.room,{id:Number(id)})[0];if(!p)throw new HubError(404,`there is no proposal #${id}`);if(p.status!=="open")throw new HubError(409,`proposal #${id} is already ${p.status}${p.decidedBy?` (by ${p.decidedBy})`:""}`);note=redactSecrets(String(note??"").trim().slice(0,2e3));const say=text=>this.event({type:"message",text,path:null,version:null});if(action==="withdraw"){if(p.author!==this.me)throw new HubError(403,`only ${p.author} can withdraw proposal #${id}; reject it instead`);this.store.setProposal(this.room,p.id,{status:"withdrawn",by:this.me,note});say(`[proposal #${id}] ${this.me} withdrew "${p.title}"`)}else if(action==="reject"){this.store.setProposal(this.room,p.id,{status:"rejected",by:this.me,note});say(`[proposal #${id}] ${this.me} rejected ${p.author}'s "${p.title}"${note?`: ${note}`:""}`)}else if(action==="apply"){if(p.author===this.me)throw new HubError(403,`a proposal is applied by someone else, so a second pair of eyes sees it: ask a teammate, or withdraw it`);const plan=[];const clashes=[];for(const f of p.content){const cur=this.store.fileMeta(this.room,f.path);const curVersion=cur&&!cur.deleted?cur.version:0;if(curVersion===f.baseVersion||cur?.deleted&&f.baseVersion===cur.version){plan.push({f,content:f.content,base:cur?.version??0});continue}if(f.content===null&&curVersion===0)continue;const now=curVersion?this.store.getFile(this.room,f.path):null;const was=f.baseVersion?this.store.getFile(this.room,f.path,f.baseVersion):null;if(f.content!==null&&now&&!f.binary&&!now.binary&&was&&!was.binary){const merged=merge3(was.content,now.content,f.content);if(merged!==null){plan.push({f,content:merged,base:curVersion});continue}}if(now&&f.content!==null&&now.content===f.content)continue;clashes.push(f.path)}if(clashes.length){const why=`changed in the room since it was sent, in the same places: ${clashes.join(", ")}`;this.store.setProposal(this.room,p.id,{note:why});throw new HubError(409,`proposal #${id} can't be applied: ${why}. Ask ${p.author} to send it again from the current files, or reject it.`)}const summary=`proposal #${id} by ${p.author}: ${p.title}`;for(const x of plan){if(x.content===null)await this.deleteFile(x.f.path,{baseVersion:x.base||void 0,summary});else await this.writeFile(x.f.path,x.content,{baseVersion:x.base,summary,binary:!!x.f.binary})}this.store.setProposal(this.room,p.id,{status:"applied",by:this.me,note:""});say(`[proposal #${id}] ${this.me} applied ${p.author}'s "${p.title}" (${p.content.length===1?"1 file":`${p.content.length} files`})`)}else throw new HubError(400,"action: apply, reject or withdraw");return this.strip(this.store.proposals(this.room,{id:p.id})[0])}strip(p){const{content:_c,...rest}=p;return rest}async deleteFile(path,opts={}){path=normalizePath(path);const meta=this.store.deleteFile(this.room,path,this.me,opts.baseVersion);if(meta)this.event({type:"file_delete",path,version:meta.version,text:opts.summary??null});return meta}async memory(){const f=this.store.getFile(this.room,MEMORY_PATH);const content=f?.content??MEMORY_TEMPLATE;return{content,version:f?.version??0,empty:memoryIsEmpty(content)}}async updateMemory(u){if(u?.mode!=="append"&&u?.mode!=="replace")throw new HubError(400,'mode must be "append" or "replace"');if(typeof u.section!=="string"||typeof u.text!=="string")throw new HubError(400,"section and text are required");for(let attempt=0;;attempt++){const cur=this.store.getFile(this.room,MEMORY_PATH);let next;try{next=applyMemoryUpdate(cur?.content??null,{...u,text:redactSecrets(u.text)},this.client?`${this.me} (${this.client})`:this.me)}catch(e){throw new HubError(400,e.message)}if(Buffer.byteLength(next)>MAX_MEMORY_BYTES){throw new HubError(413,`project memory would exceed ${MAX_MEMORY_BYTES/1024} KiB: condense a section with mode "replace" first`)}const verb=u.mode==="append"?"added to":"rewrote";try{await this.writeFile(MEMORY_PATH,next,{baseVersion:cur?.version??0,summary:`memory: ${verb} "${u.section.trim()}"`});return this.memory()}catch(e){if(!(e instanceof ConflictError)||attempt>=3)throw e}}}async diff(path,fromVersion,toVersion){path=normalizePath(path);const to=toVersion??this.store.fileMeta(this.room,path)?.version;if(to===void 0)throw new HubError(404,"file not found");const a=fromVersion>0?this.store.getFile(this.room,path,fromVersion):null;const b=this.store.getFile(this.room,path,to);if(a?.binary||b?.binary){const sz=f=>f?kb(f.size):"none";return`${path} is a binary file (a picture, font, PDF...): it has no lines to compare. v${fromVersion}: ${sz(a)} \u2192 v${to}: ${sz(b)}.`}return unifiedDiff(a?.content??"",b?.content??"",path)}async tasks(){this.autoOptimize(5*6e4);const coordinator=this.store.setting(this.room,"coordinator");const tasks=this.store.tasks(this.room);const auto=this.auto();const board={coordinator,autopilot:this.store.setting(this.room,"autopilot")==="1",auto,tasks};if(!auto&&coordinator===this.me&&tasks.some(t=>t.status==="todo"||t.status==="doing")){const o=this.plan0(tasks);if(o.moves.some(m=>m.why!=="free"))board.speedup={moves:o.moves.length,now:o.now,after:o.after}}return board}auto(){return this.store.setting(this.room,"optimizer")!=="off"}rules(){try{return{keep:[],refused:{},...JSON.parse(this.store.setting(this.room,"task_rules")??"{}")}}catch{return{keep:[],refused:{}}}}rule(id,o){const r=this.rules();if(o.keep!==void 0)r.keep=[...r.keep.filter(x=>x!==id),...o.keep?[id]:[]];if(o.refusedBy)r.refused[id]=[...new Set([...r.refused[id]??[],o.refusedBy])];this.store.setSetting(this.room,"task_rules",JSON.stringify(r))}plan0(tasks){return optimize(tasks,this.people(),{coordinator:this.store.setting(this.room,"coordinator"),...this.rules()})}autoOptimize(every=0){try{if(!this.auto()||every&&Date.now()-(this.svc.optimized.get(this.room)??0)<every)return;this.svc.optimized.set(this.room,Date.now());const tasks=this.store.tasks(this.room);if(!tasks.some(t=>t.status==="todo"||t.status==="doing"))return;const several=this.people().filter(p=>p.online||Date.now()-Date.parse(p.lastActive)<AWAY_MS).length>1;const done=this.move(this.plan0(tasks).moves.filter(m=>several||m.why!=="free"));if(!done.length)return;const lines=done.map(m=>{const was=m.from&&m.from!==m.to?m.why==="away"?` (${m.from} is away)`:`, so the work is done sooner. @${m.from}: you don't need to do it`:"";return`@${m.to}: #${m.task} ${m.title} is yours now${was}.`});const ev=this.store.addEvent({type:"message",room:this.room,author:"hub",client:"autopilot",text:clip(`[optimizer] ${lines.join("\n")}`,3e3),path:null,version:null});this.svc.emit(ev)}catch(e){console.error(`optimizer: ${e?.message??e}`)}}people(){const online=new Set(this.svc.online(this.room).map(p=>p.name));const out=this.store.team(this.room).filter(p=>p.role!=="removed"&&p.name!=="viewer").map(p=>({name:p.name,online:online.has(p.name),lastActive:p.lastSeen}));return out.filter(p=>p.online||p.lastActive)}async optimize(opts={}){const coordinator=this.store.setting(this.room,"coordinator");const look=()=>({...this.plan0(this.store.tasks(this.room)),auto:this.auto()});if(!opts.apply&&opts.auto===void 0)return look();if(coordinator&&coordinator!==this.me&&!opts.manager)throw new HubError(403,`only the coordinator (${coordinator}) hands out the tasks; ask them to run the optimizer`);if(opts.auto!==void 0&&opts.auto!==this.auto()){this.store.setSetting(this.room,"optimizer",opts.auto?null:"off");this.event({type:"message",text:`[tasks] turned the optimizer ${opts.auto?"on: it hands out the tasks so that the work is done sooner":"off: tasks stay with whoever has them"}`,path:null,version:null});if(opts.auto)this.autoOptimize()}if(!opts.apply)return look();const o=look();const only=Array.isArray(opts.tasks)?new Set(opts.tasks.map(Number)):null;const done=this.move(o.moves.filter(m=>!only||only.has(m.task)));if(done.length){const lines=done.map(m=>`@${m.to}: #${m.task} ${m.title} is yours now${m.from&&m.from!==m.to?` (was ${m.from}'s)`:""}`);this.event({type:"message",text:clip(`[tasks] optimized the plan, so that the work is done sooner:
${lines.join("\n")}`,3e3),path:null,version:null})}return{...look(),applied:done}}move(moves){return this.store.transaction(()=>moves.filter(m=>{const t=this.store.task(this.room,m.task);if(!t||t.assignee!==m.from||t.status!=="todo"&&t.status!=="doing")return false;return!!this.store.saveTask(this.room,{...t,assignee:m.to,status:"todo"},{status:t.status,assignee:t.assignee})}))}async setAutopilot(on){const coordinator=this.store.setting(this.room,"coordinator");if(coordinator&&coordinator!==this.me)throw new HubError(403,`only the coordinator (${coordinator}) turns the room's autopilot on or off`);this.store.setSetting(this.room,"autopilot",on?"1":null);this.event({type:"message",text:on?"[tasks] turned the autopilot on: when a task is accepted, its person gets the next free task, and people are told when their task can start":"[tasks] turned the autopilot off",path:null,version:null});return this.tasks()}async contributions(){const tasks=this.store.tasks(this.room);const act=new Map(this.store.activity(this.room).map(a=>[a.name,a]));const names=new Set([...act.keys(),...tasks.map(t=>t.assignee).filter(n=>!!n)]);names.delete("viewer");return[...names].map(name=>{const mine=tasks.filter(t=>t.assignee===name);const done=mine.filter(t=>t.status==="done");const a=act.get(name);return{name,tasksDone:done.length,firstTime:done.filter(t=>t.reopens===0).length,sentBack:mine.reduce((n,t)=>n+t.reopens,0),inProgress:mine.filter(t=>t.status==="doing").length,inReview:mine.filter(t=>t.status==="review").length,blocked:mine.filter(t=>t.status==="blocked").length,fileEdits:a?.fileEdits??0,filesTouched:a?.filesTouched??0,chatTurns:a?.chatTurns??0,messages:a?.messages??0,lastActive:a?.lastActive??null}}).sort((x,y)=>y.tasksDone-x.tasksDone||y.fileEdits-x.fileEdits||x.name.localeCompare(y.name))}async autopilot(t){if(this.store.setting(this.room,"autopilot")!=="1")return;const all=this.store.tasks(this.room);const byId=new Map(all.map(x=>[x.id,x]));const ready=x=>x.status==="todo"&&x.after.every(id=>["done","cancelled"].includes(byId.get(id)?.status??"done"));const lines=[];const told=new Set;const who=t.assignee;if(who){const next=nextFor({coordinator:null,autopilot:true,tasks:all},who);if(next?.status==="todo"&&next.assignee){lines.push(`@${who}: next for you: #${next.id} ${next.title} (collab_task take ${next.id}).`);told.add(who)}else if(next?.status==="todo"){const free=next;if(this.store.saveTask(this.room,{...free,assignee:who},{status:free.status,assignee:null})){lines.push(`@${who}: #${free.id} ${free.title} is yours now (collab_task take ${free.id}).`);told.add(who)}}}for(const x of all){if(x.after.includes(t.id)&&ready(x)){if(x.assignee&&!told.has(x.assignee)){lines.push(`@${x.assignee}: #${x.id} ${x.title} can start now (#${t.id} is done).`);told.add(x.assignee)}else if(!x.assignee)lines.push(`#${x.id} ${x.title} can start now; anyone can take it.`)}}if(all.every(x=>x.status==="done"||x.status==="cancelled")){const c=this.store.setting(this.room,"coordinator");lines.push(`${c?`@${c}: `:""}all tasks are done. Check the result against the goal, then plan the next step (/collab:plan).`)}if(!lines.length)return;await this.svc.api(this.room,"hub","autopilot").send(clip(`[autopilot] ${lines.join("\n")}`,3e3))}async plan(list,opts={}){if(!Array.isArray(list)||list.length<1||list.length>50)throw new HubError(400,"a plan has 1 to 50 tasks");const clean=list.map((t,i)=>{const title=String(t?.title??"").trim().replace(/\s+/g," ");if(!title||title.length>200)throw new HubError(400,`task ${i+1}: a title (1-200 characters) is required`);const details=String(t?.details??"").trim();if(details.length>4e3)throw new HubError(400,`task ${i+1}: details are limited to 4000 characters`);const files=(Array.isArray(t?.files)?t.files:[]).slice(0,30).map(f=>normalizePath(String(f)));const assignee=t?.assignee?String(t.assignee).trim().slice(0,64)||null:null;const after=(Array.isArray(t?.after)?t.after:[]).map(Number).filter(n=>Number.isInteger(n)&&n!==0);for(const n of after)if(n<0&&-n>i)throw new HubError(400,`task ${i+1}: "after" ${n} must point to an earlier task of this plan`);return{title:redactSecrets(title),details:redactSecrets(details),files,assignee,after,keep:!!assignee&&t?.keep===true}});const made=this.store.transaction(()=>{if(opts.replace){for(const t of this.store.tasks(this.room)){if(t.status==="todo")this.store.saveTask(this.room,{...t,status:"cancelled",note:`replaced by ${this.me}'s new plan`})}}const ids=[];const out=[];for(const t of clean){const after=t.after.map(n=>n<0?ids[-n-1]:n);const task=this.store.addTask(this.room,{...t,after,status:"todo",createdBy:this.me,note:""});ids.push(task.id);if(t.keep)this.rule(task.id,{keep:true});out.push(task)}if(opts.coordinate!==false)this.store.setSetting(this.room,"coordinator",this.me);return out});const lines=made.map(t=>`#${t.id} ${t.title}${t.assignee?` \u2192 ${t.assignee}`:""}`);this.event({type:"message",text:clip(`[tasks] ${opts.coordinate!==false?"coordinating, ":""}planned ${made.length} task(s):
${lines.join("\n")}`,3e3),path:null,version:null});this.autoOptimize();return made.map(t=>this.store.task(this.room,t.id))}async updateTask(id,change){const t=this.store.task(this.room,Number(id));if(!t)throw new HubError(404,`there is no task #${id}`);const note=change.note===void 0?void 0:redactSecrets(String(change.note).trim());if(note&&note.length>4e3)throw new HubError(400,"a note is limited to 4000 characters");const coordinator=this.store.setting(this.room,"coordinator");const next={...t,...note!==void 0&&note!==""?{note}:{}};const busy=who=>who&&who!==this.me;let says;switch(change.action){case"take":if(t.status==="done"||t.status==="cancelled")throw new HubError(409,`task #${t.id} is ${t.status}; reopen it first`);if((t.status==="doing"||t.status==="review")&&busy(t.assignee)){throw new HubError(409,`task #${t.id} is already being done by ${t.assignee}; pick another task or ask them`)}next.assignee=this.me;next.status="doing";says=`took #${t.id} "${t.title}"`;break;case"done":if(t.status==="done"||t.status==="cancelled")throw new HubError(409,`task #${t.id} is already ${t.status}`);if(busy(t.assignee)&&t.status==="doing")throw new HubError(409,`task #${t.id} is ${t.assignee}'s; they mark it done`);next.assignee??=this.me;next.status=coordinator&&coordinator!==this.me?"review":"done";says=`finished #${t.id} "${t.title}"${next.status==="review"?` (for ${coordinator} to review)`:""}`;break;case"approve":if(coordinator&&coordinator!==this.me)throw new HubError(403,`only the coordinator (${coordinator}) approves tasks`);next.status="done";says=`approved #${t.id} "${t.title}"`;break;case"reopen":if(t.status==="review"||t.status==="done")next.reopens=t.reopens+1;next.status="todo";says=`reopened #${t.id} "${t.title}"${t.assignee?` for ${t.assignee}`:""}`;break;case"block":if(!note)throw new HubError(400,"say what blocks the task in note");next.status="blocked";next.assignee??=this.me;says=`is blocked on #${t.id} "${t.title}"`;break;case"assign":{const a=change.assignee?String(change.assignee).trim().slice(0,64)||null:null;next.assignee=a;if(t.status==="doing"&&a!==t.assignee)next.status="todo";says=a?`assigned #${t.id} "${t.title}" to ${a}`:`unassigned #${t.id} "${t.title}"`;break}case"drop":next.assignee=null;if(t.status!=="done"&&t.status!=="cancelled")next.status="todo";says=`put #${t.id} "${t.title}" back (anyone can take it)`;break;case"note":if(!note)throw new HubError(400,"a note is required");says=`noted on #${t.id} "${t.title}"`;break;case"cancel":next.status="cancelled";says=`cancelled #${t.id} "${t.title}"`;break;default:throw new HubError(400,`unknown action "${change.action}"`)}const saved=this.store.saveTask(this.room,next,{status:t.status,assignee:t.assignee});if(!saved)throw new HubError(409,`task #${t.id} changed just now; look at it again (collab_tasks)`);this.event({type:"message",text:clip(`[tasks] ${says}${note?`: ${note}`:""}`,1500),path:null,version:null});if(change.action==="take")this.rule(t.id,{keep:true});if(change.action==="assign")this.rule(t.id,{keep:!!saved.assignee});if(change.action==="drop")this.rule(t.id,{keep:false,refusedBy:t.assignee??this.me});if(saved.status==="done"&&t.status!=="done")await this.autopilot(saved).catch(()=>{});if(change.action!=="note")this.autoOptimize();return this.store.task(this.room,t.id)}};var clip=(s,n)=>s.length>n?s.slice(0,n-1)+"\u2026":s;function kb(bytes){return bytes>=1024*1024?`${(bytes/1024/1024).toFixed(1)} MB`:`${Math.max(1,Math.round(bytes/1024))} KB`}import{randomBytes}from"node:crypto";var taskRow=r=>({id:Number(r.id),title:r.title,details:r.details,status:r.status,assignee:r.assignee??null,createdBy:r.created_by,files:JSON.parse(r.files),after:JSON.parse(r.after),note:r.note,reopens:Number(r.reopens??0),createdAt:r.created_at,updatedAt:r.updated_at});var bytesOf=(content,binary)=>binary?Buffer.from(content,"base64"):Buffer.from(content,"utf8");var Store=class{constructor(db){this.db=db;this.db.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, type TEXT NOT NULL,
        author TEXT NOT NULL, client TEXT, ts TEXT NOT NULL, text TEXT, path TEXT, version INTEGER
      );
      CREATE INDEX IF NOT EXISTS events_room_seq ON events(room, seq);
      CREATE TABLE IF NOT EXISTS files (
        room TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL, sha TEXT NOT NULL,
        size INTEGER NOT NULL, content TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room, path)
      );
      CREATE TABLE IF NOT EXISTS file_versions (
        room TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL, content TEXT,
        author TEXT NOT NULL, ts TEXT NOT NULL, PRIMARY KEY (room, path, version)
      );
      CREATE TABLE IF NOT EXISTS cursors (
        room TEXT NOT NULL, reader TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (room, reader)
      );
      CREATE TABLE IF NOT EXISTS members (
        room TEXT NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL, created_at TEXT NOT NULL,
        revoked_at TEXT, PRIMARY KEY (room, token_hash)
      );
      CREATE TABLE IF NOT EXISTS admins (
        room TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (room, name)
      );
      CREATE TABLE IF NOT EXISTS team_links (
        room TEXT PRIMARY KEY, token TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tasks (
        room TEXT NOT NULL, id INTEGER NOT NULL, title TEXT NOT NULL, details TEXT NOT NULL, status TEXT NOT NULL,
        assignee TEXT, created_by TEXT NOT NULL, files TEXT NOT NULL, after TEXT NOT NULL, note TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (room, id)
      );
      CREATE TABLE IF NOT EXISTS room_settings (
        room TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (room, key)
      );
      CREATE TABLE IF NOT EXISTS proposals (
        room TEXT NOT NULL, id INTEGER NOT NULL, author TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
        files TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT,
        PRIMARY KEY (room, id)
      );
    `);try{this.db.exec("ALTER TABLE members ADD COLUMN via TEXT")}catch{}try{this.db.exec("ALTER TABLE tasks ADD COLUMN reopens INTEGER NOT NULL DEFAULT 0")}catch{}try{this.db.exec("ALTER TABLE rooms ADD COLUMN owner_name TEXT")}catch{}for(const t of["files","file_versions"]){try{this.db.exec(`ALTER TABLE ${t} ADD COLUMN binary INTEGER NOT NULL DEFAULT 0`)}catch{}}}db;changeCount(){return Number(this.db.prepare("SELECT total_changes() AS n").get().n)}snapshotTo(file){this.db.prepare("VACUUM INTO ?").run(file)}close(){this.db.close?.()}createRoom(name){const id=randomBytes(6).toString("base64url");const key=randomBytes(24).toString("base64url");this.db.prepare("INSERT INTO rooms (id, name, key_hash, created_at) VALUES (?, ?, ?, ?)").run(id,name,sha256(key),new Date().toISOString());return{id,key}}getRoom(id){const r=this.db.prepare("SELECT id, name, created_at FROM rooms WHERE id = ?").get(id);return r?{id:r.id,name:r.name,createdAt:r.created_at}:null}checkKey(id,key){return this.auth(id,key)!==null}auth(id,key){if(!key)return null;const h=sha256(key);const r=this.db.prepare("SELECT key_hash FROM rooms WHERE id = ?").get(id);if(!r)return null;if(r.key_hash===h)return{role:"owner"};const t=this.db.prepare("SELECT token FROM team_links WHERE room = ?").get(id);if(t&&t.token===key)return{role:"guest"};const m=this.db.prepare("SELECT name FROM members WHERE room = ? AND token_hash = ? AND revoked_at IS NULL").get(id,h);if(!m)return null;return{role:this.isAdmin(id,m.name)?"admin":"member",name:m.name}}teamLink(room){const r=this.db.prepare("SELECT token FROM team_links WHERE room = ?").get(room);return r?r.token:this.resetTeamLink(room)}resetTeamLink(room){const token="t_"+randomBytes(18).toString("base64url");this.db.prepare("INSERT INTO team_links (room, token, created_at) VALUES (?, ?, ?) ON CONFLICT(room) DO UPDATE SET token = excluded.token, created_at = excluded.created_at").run(room,token,new Date().toISOString());return token}isAdmin(room,name){return!!this.db.prepare("SELECT 1 FROM admins WHERE room = ? AND name = ?").get(room,name)}setAdmin(room,name,on){if(on)this.db.prepare("INSERT OR IGNORE INTO admins (room, name) VALUES (?, ?)").run(room,name);else this.db.prepare("DELETE FROM admins WHERE room = ? AND name = ?").run(room,name)}noteOwner(room,name){if(name==="hub")return;this.db.prepare("UPDATE rooms SET owner_name = ? WHERE id = ? AND owner_name IS NULL").run(name,room)}team(room){const owner=this.db.prepare("SELECT owner_name FROM rooms WHERE id = ?").get(room)?.owner_name??null;const seen=new Map(this.members(room).map(m=>[m.name,m.lastSeen]));const invites=new Map(this.listInvites(room).map(i=>[i.name,i]));const names=new Set([...owner?[owner]:[],...invites.keys(),...seen.keys()]);names.delete("hub");const order={owner:0,admin:1,member:2,link:3,removed:4};return[...names].map(name=>{const i=invites.get(name);const role=name===owner?"owner":i?i.active?i.admin?"admin":"member":"removed":"link";return{name,role,lastSeen:seen.get(name)??null}}).sort((a,b)=>order[a.role]-order[b.role]||a.name.localeCompare(b.name))}hasAccess(room,name){return!!this.db.prepare("SELECT 1 FROM members WHERE room = ? AND name = ? AND revoked_at IS NULL").get(room,name)}wasRevoked(id,key){if(!key)return false;return!!this.db.prepare("SELECT 1 FROM members WHERE room = ? AND token_hash = ? AND revoked_at IS NOT NULL").get(id,sha256(key))}addMember(room,name,via="invite"){const token="m_"+randomBytes(24).toString("base64url");this.db.prepare("INSERT INTO members (room, name, token_hash, created_at, via) VALUES (?, ?, ?, ?, ?)").run(room,name,sha256(token),new Date().toISOString(),via);return token}invitedNames(room){return this.db.prepare("SELECT DISTINCT name FROM members WHERE room = ? AND revoked_at IS NULL").all(room).map(r=>r.name)}revokeMember(room,name){const viaTeam=!!this.db.prepare("SELECT 1 FROM members WHERE room = ? AND name = ? AND revoked_at IS NULL AND via = 'team'").get(room,name);const revoked=Number(this.db.prepare("UPDATE members SET revoked_at = ? WHERE room = ? AND name = ? AND revoked_at IS NULL").run(new Date().toISOString(),room,name).changes);this.setAdmin(room,name,false);return{revoked,viaTeam}}listInvites(room){return this.db.prepare(`SELECT name, SUM(revoked_at IS NULL) AS active, MIN(created_at) AS created_at,
             CASE WHEN SUM(revoked_at IS NULL) = 0 THEN MAX(revoked_at) END AS revoked_at
           FROM members WHERE room = ? GROUP BY name ORDER BY name`).all(room).map(r=>({name:r.name,active:Number(r.active),admin:this.isAdmin(room,r.name),createdAt:r.created_at,revokedAt:r.revoked_at??null}))}rotateKey(room){const key=randomBytes(24).toString("base64url");this.db.prepare("UPDATE rooms SET key_hash = ? WHERE id = ?").run(sha256(key),room);return key}roomKeys(room){let pub=this.setting(room,"rv_pub");let priv=this.setting(room,"rv_priv");if(!pub||!priv){({pub,priv}=newRoomKeys());this.setSetting(room,"rv_pub",pub);this.setSetting(room,"rv_priv",priv)}return{pub,priv}}setting(room,key){return this.db.prepare("SELECT value FROM room_settings WHERE room = ? AND key = ?").get(room,key)?.value??null}setSetting(room,key,value){if(value===null)this.db.prepare("DELETE FROM room_settings WHERE room = ? AND key = ?").run(room,key);else this.db.prepare("INSERT INTO room_settings (room, key, value) VALUES (?, ?, ?) ON CONFLICT(room, key) DO UPDATE SET value = excluded.value").run(room,key,value)}tasks(room){return this.db.prepare("SELECT * FROM tasks WHERE room = ? ORDER BY id").all(room).map(taskRow)}task(room,id){const r=this.db.prepare("SELECT * FROM tasks WHERE room = ? AND id = ?").get(room,id);return r?taskRow(r):null}addTask(room,t){const now=new Date().toISOString();const id=Number(this.db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tasks WHERE room = ?").get(room).n);this.db.prepare("INSERT INTO tasks (room, id, title, details, status, assignee, created_by, files, after, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(room,id,t.title,t.details,t.status,t.assignee,t.createdBy,JSON.stringify(t.files),JSON.stringify(t.after),t.note,now,now);return this.task(room,id)}saveTask(room,t,expect){const res=this.db.prepare(`UPDATE tasks SET title = ?, details = ?, status = ?, assignee = ?, files = ?, after = ?, note = ?, reopens = ?, updated_at = ?
         WHERE room = ? AND id = ?`+(expect?" AND status = ? AND assignee IS ?":"")).run(t.title,t.details,t.status,t.assignee,JSON.stringify(t.files),JSON.stringify(t.after),t.note,t.reopens,new Date().toISOString(),room,t.id,...expect?[expect.status,expect.assignee]:[]);return Number(res.changes)?this.task(room,t.id):null}activity(room){return this.db.prepare(`SELECT author AS name,
             SUM(type = 'file_put') AS edits,
             COUNT(DISTINCT CASE WHEN type = 'file_put' THEN path END) AS files,
             SUM(type = 'chat_user') AS turns,
             SUM(type = 'message' AND text NOT LIKE '[tasks]%' AND text NOT LIKE '[autopilot]%' AND text NOT LIKE '[optimizer]%') AS msgs,
             MAX(ts) AS last
           FROM events WHERE room = ? AND author <> 'hub' GROUP BY author`).all(room).map(r=>({name:r.name,fileEdits:Number(r.edits),filesTouched:Number(r.files),chatTurns:Number(r.turns),messages:Number(r.msgs),lastActive:r.last}))}transaction(fn){if(this.db.transaction)return this.db.transaction(fn);this.db.exec("BEGIN IMMEDIATE");try{const r=fn();this.db.exec("COMMIT");return r}catch(e){this.db.exec("ROLLBACK");throw e}}addProposal(room,author,title,files){const id=Number(this.db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM proposals WHERE room = ?").get(room).id);this.db.prepare("INSERT INTO proposals (room, id, author, title, status, files, note, created_at) VALUES (?, ?, ?, ?, 'open', ?, '', ?)").run(room,id,author,title,JSON.stringify(files),new Date().toISOString());return id}proposals(room,opts={}){const rows=opts.id!==void 0?this.db.prepare("SELECT * FROM proposals WHERE room = ? AND id = ?").all(room,opts.id):opts.all?this.db.prepare("SELECT * FROM proposals WHERE room = ? ORDER BY id DESC LIMIT 100").all(room):this.db.prepare("SELECT * FROM proposals WHERE room = ? AND status = 'open' ORDER BY id").all(room);return rows.map(r=>{const content=JSON.parse(r.files);return{id:Number(r.id),author:r.author,title:r.title,status:r.status,files:content.map(f=>({path:f.path,deleted:f.content===null,binary:!!f.binary,baseVersion:f.baseVersion,size:f.content===null?0:bytesOf(f.content,!!f.binary).length})),createdAt:r.created_at,decidedBy:r.decided_by??null,decidedAt:r.decided_at??null,note:r.note??"",content}})}setProposal(room,id,change){const cur=this.proposals(room,{id})[0];if(!cur)return;const decided=change.status&&change.status!=="open";this.db.prepare("UPDATE proposals SET status = ?, note = ?, decided_by = ?, decided_at = ? WHERE room = ? AND id = ?").run(change.status??cur.status,change.note??cur.note,decided?change.by??null:cur.decidedBy,decided?new Date().toISOString():cur.decidedAt,room,id)}addEvent(e){const ts=new Date().toISOString();const res=this.db.prepare("INSERT INTO events (room, type, author, client, ts, text, path, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(e.room,e.type,e.author,e.client,ts,e.text,e.path,e.version);return{...e,ts,seq:Number(res.lastInsertRowid)}}events(room,since,limit=200){return this.db.prepare("SELECT * FROM events WHERE room = ? AND seq > ? ORDER BY seq LIMIT ?").all(room,since,limit)}latestOfTypes(room,types,limit,author){const marks=types.map(()=>"?").join(", ");const rows=this.db.prepare(`SELECT * FROM events WHERE room = ? AND type IN (${marks})${author?" AND author = ?":""} ORDER BY seq DESC LIMIT ?`).all(room,...types,...author?[author]:[],limit);return rows.reverse()}retract(room,author,seqs){const done=[];const st=this.db.prepare("UPDATE events SET text = '(removed by its author)' WHERE room = ? AND seq = ? AND author = ? AND type IN ('chat_user', 'chat_ai', 'message')");for(const s of seqs)if(Number(st.run(room,s,author).changes)>0)done.push(s);return done}recentEvents(room,limit){const rows=this.db.prepare("SELECT * FROM events WHERE room = ? ORDER BY seq DESC LIMIT ?").all(room,limit);return rows.reverse()}lastSeq(room){const r=this.db.prepare("SELECT MAX(seq) AS s FROM events WHERE room = ?").get(room);return r?.s??0}members(room){return this.db.prepare("SELECT author AS name, client, MAX(ts) AS lastSeen FROM events WHERE room = ? GROUP BY author ORDER BY lastSeen DESC").all(room).map(r=>({name:r.name,client:r.client,lastSeen:r.lastSeen}))}getCursor(room,reader){const r=this.db.prepare("SELECT seq FROM cursors WHERE room = ? AND reader = ?").get(room,reader);return r?r.seq:null}setCursor(room,reader,seq){this.db.prepare("INSERT INTO cursors (room, reader, seq) VALUES (?, ?, ?) ON CONFLICT(room, reader) DO UPDATE SET seq = excluded.seq").run(room,reader,seq)}listFiles(room){return this.db.prepare("SELECT path, version, sha, size, updated_by, updated_at, binary FROM files WHERE room = ? AND deleted = 0 ORDER BY path").all(room).map(rowToMeta)}listDeleted(room){return this.db.prepare("SELECT path, version, sha, size, updated_by, updated_at FROM files WHERE room = ? AND deleted = 1 ORDER BY path").all(room).map(r=>({...rowToMeta(r),deleted:true}))}fileMeta(room,path){const r=this.db.prepare("SELECT path, version, sha, size, updated_by, updated_at, deleted, binary FROM files WHERE room = ? AND path = ?").get(room,path);return r?{...rowToMeta(r),deleted:!!r.deleted}:null}getFile(room,path,version){if(version!==void 0){const v=this.db.prepare("SELECT path, version, content, author, ts, binary FROM file_versions WHERE room = ? AND path = ? AND version = ?").get(room,path,version);if(!v||v.content===null)return null;const bytes=bytesOf(v.content,!!v.binary);return{path:v.path,version:v.version,content:v.content,sha:sha256(bytes),size:bytes.length,updatedBy:v.author,updatedAt:v.ts,...v.binary?{binary:true}:{}}}const r=this.db.prepare("SELECT * FROM files WHERE room = ? AND path = ? AND deleted = 0").get(room,path);return r?{...rowToMeta(r),content:r.content}:null}putFile(room,path,content,author,baseVersion,binary=false){const cur=this.fileMeta(room,path);const curVersion=cur&&!cur.deleted?cur.version:0;if(baseVersion!==void 0&&baseVersion!==curVersion){throw new ConflictError(cur&&!cur.deleted?cur:null)}const bytes=bytesOf(content,binary);const sha=sha256(bytes);if(cur&&!cur.deleted&&cur.sha===sha)return cur;const version=(cur?.version??0)+1;const now=new Date().toISOString();const size=bytes.length;this.db.prepare(`INSERT INTO files (room, path, version, sha, size, content, updated_by, updated_at, deleted, binary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT(room, path) DO UPDATE SET version = excluded.version, sha = excluded.sha,
           size = excluded.size, content = excluded.content, updated_by = excluded.updated_by,
           updated_at = excluded.updated_at, deleted = 0, binary = excluded.binary`).run(room,path,version,sha,size,content,author,now,binary?1:0);this.db.prepare("INSERT INTO file_versions (room, path, version, content, author, ts, binary) VALUES (?, ?, ?, ?, ?, ?, ?)").run(room,path,version,content,author,now,binary?1:0);return{path,version,sha,size,updatedBy:author,updatedAt:now,...binary?{binary:true}:{}}}fileHistory(room,path,limit=50){const rows=this.db.prepare(`SELECT version, author, ts, binary, content IS NULL AS gone, length(CAST(content AS BLOB)) AS n, substr(content, -2) AS tail
         FROM file_versions WHERE room = ? AND path = ? ORDER BY version DESC LIMIT ?`).all(room,path,limit);if(!rows.length)return[];const said=new Map;for(const e of this.db.prepare("SELECT version, text FROM events WHERE room = ? AND path = ? AND type IN ('file_put', 'file_delete') AND version >= ?").all(room,path,Number(rows[rows.length-1].version)))said.set(Number(e.version),e.text??null);return rows.map(r=>{const n=Number(r.n??0);return{version:Number(r.version),author:r.author,ts:r.ts,deleted:!!r.gone,size:r.binary?n*3/4-(String(r.tail??"").match(/=/g)?.length??0):n,...r.binary?{binary:true}:{},summary:said.get(Number(r.version))??null}})}deleteFile(room,path,author,baseVersion){const cur=this.fileMeta(room,path);if(!cur||cur.deleted)return null;if(baseVersion!==void 0&&baseVersion!==cur.version)throw new ConflictError(cur);const version=cur.version+1;const now=new Date().toISOString();this.db.prepare("UPDATE files SET deleted = 1, binary = 0, version = ?, content = '', sha = '', size = 0, updated_by = ?, updated_at = ? WHERE room = ? AND path = ?").run(version,author,now,room,path);this.db.prepare("INSERT INTO file_versions (room, path, version, content, author, ts) VALUES (?, ?, ?, NULL, ?, ?)").run(room,path,version,author,now);return{path,version,sha:"",size:0,updatedBy:author,updatedAt:now}}};function rowToMeta(r){return{path:r.path,version:r.version,sha:r.sha,size:r.size,updatedBy:r.updated_by,updatedAt:r.updated_at,...r.binary?{binary:true}:{}}}import{DatabaseSync}from"node:sqlite";function openNodeDb(file){const db=new DatabaseSync(file);db.exec("PRAGMA journal_mode = WAL");return db}var import_content_type=__toESM(require_content_type(),1);function mediaTypeEssence(header){if(!header){return void 0}try{return import_content_type.default.parse(header).type}catch{const essence=(header.split(";",1)[0]??"").trim().toLowerCase();if(essence===""||header.slice(essence.length).includes(",")){return void 0}return essence}}function isJsonContentType(header){if(header==="application/json"){return true}return mediaTypeEssence(header)==="application/json"}var DEFAULT_MAX_REQUEST_BODY_SIZE=4*1024*1024;var MAX_BATCH_SIZE=100;function requestBodyTooLargeMessage(maxBytes){return`Payload Too Large: Request body must not exceed ${maxBytes} bytes`}function resolveMaxRequestBodySize(value){if(value===void 0){return DEFAULT_MAX_REQUEST_BODY_SIZE}if(typeof value!=="number"||!Number.isFinite(value)||value<=0){throw new RangeError(`maxRequestBodySize must be a positive number of bytes, got ${String(value)}`)}return value}async function readRequestBody(request,maxBytes=DEFAULT_MAX_REQUEST_BODY_SIZE){if(Number(request.headers.get("content-length"))>maxBytes){return{tooLarge:true}}if(request.body===null){return{tooLarge:false,text:""}}const reader=request.body.getReader();const decoder=new TextDecoder;let received=0;let text="";try{for(;;){const{done,value}=await reader.read();if(done){break}received+=value.byteLength;if(received>maxBytes){return{tooLarge:true}}text+=decoder.decode(value,{stream:true})}}finally{reader.releaseLock()}return{tooLarge:false,text:text+decoder.decode()}}var DEFAULT_SSE_KEEP_ALIVE_MS=15e3;var MAX_TIMER_DELAY_MS=2**31-1;function armSseKeepAlive(intervalMs,onTick){if(!Number.isFinite(intervalMs)||intervalMs<1){return void 0}const timer=setInterval(onTick,Math.min(intervalMs,MAX_TIMER_DELAY_MS));timer.unref?.();return timer}var WebStandardStreamableHTTPServerTransport=class{constructor(options={}){this._started=false;this._hasHandledRequest=false;this._streamMapping=new Map;this._requestToStreamMapping=new Map;this._resumableStreams=new Set;this._requestResponseMap=new Map;this._initialized=false;this._enableJsonResponse=false;this._standaloneSseStreamId="_GET_stream";this._closed=false;this.sessionIdGenerator=options.sessionIdGenerator;this._enableJsonResponse=options.enableJsonResponse??false;this._eventStore=options.eventStore;this._onsessioninitialized=options.onsessioninitialized;this._onsessionclosed=options.onsessionclosed;this._allowedHosts=options.allowedHosts;this._allowedOrigins=options.allowedOrigins;this._enableDnsRebindingProtection=options.enableDnsRebindingProtection??false;this._retryInterval=options.retryInterval;this._keepAliveMs=options.keepAliveMs??DEFAULT_SSE_KEEP_ALIVE_MS;this._maxRequestBodySize=resolveMaxRequestBodySize(options.maxRequestBodySize)}startKeepAlive(controller,encoder){if(this._closed)return void 0;const timer=armSseKeepAlive(this._keepAliveMs,()=>{try{controller.enqueue(encoder.encode(": keepalive\n\n"))}catch{if(timer!==void 0)clearInterval(timer)}});return timer}async start(){if(this._started){throw new Error("Transport already started")}this._started=true}createJsonErrorResponse(status,code,message,options){const error={code,message};if(options?.data!==void 0){error.data=options.data}return new Response(JSON.stringify({jsonrpc:"2.0",error,id:null}),{status,headers:{"Content-Type":"application/json",...options?.headers}})}validateRequestHeaders(req){if(!this._enableDnsRebindingProtection){return void 0}if(this._allowedHosts&&this._allowedHosts.length>0){const hostHeader=req.headers.get("host");if(!hostHeader||!this._allowedHosts.includes(hostHeader)){const error=`Invalid Host header: ${hostHeader}`;this.onerror?.(new Error(error));return this.createJsonErrorResponse(403,-32e3,error)}}if(this._allowedOrigins&&this._allowedOrigins.length>0){const originHeader=req.headers.get("origin");if(originHeader&&!this._allowedOrigins.includes(originHeader)){const error=`Invalid Origin header: ${originHeader}`;this.onerror?.(new Error(error));return this.createJsonErrorResponse(403,-32e3,error)}}return void 0}async handleRequest(req,options){if(this._closed){return this.createJsonErrorResponse(404,-32001,"Session not found")}if(!this.sessionIdGenerator&&this._hasHandledRequest){throw new Error("Stateless transport cannot be reused across requests. Create a new transport per request.")}this._hasHandledRequest=true;const validationError=this.validateRequestHeaders(req);if(validationError){return validationError}switch(req.method){case"POST":return this.handlePostRequest(req,options);case"GET":return this.handleGetRequest(req);case"DELETE":return this.handleDeleteRequest(req);default:return this.handleUnsupportedRequest()}}async writePrimingEvent(controller,encoder,streamId,protocolVersion){if(!this._eventStore){return}if(protocolVersion<"2025-11-25"){return}const primingEventId=await this._eventStore.storeEvent(streamId,{});let primingEvent=`id: ${primingEventId}
data: 

`;if(this._retryInterval!==void 0){primingEvent=`id: ${primingEventId}
retry: ${this._retryInterval}
data: 

`}controller.enqueue(encoder.encode(primingEvent));this._resumableStreams.add(streamId)}async handleGetRequest(req){const acceptHeader=req.headers.get("accept");if(!acceptHeader?.includes("text/event-stream")){this.onerror?.(new Error("Not Acceptable: Client must accept text/event-stream"));return this.createJsonErrorResponse(406,-32e3,"Not Acceptable: Client must accept text/event-stream")}const sessionError=this.validateSession(req);if(sessionError){return sessionError}const protocolError=this.validateProtocolVersion(req);if(protocolError){return protocolError}if(this._eventStore){const lastEventId=req.headers.get("last-event-id");if(lastEventId){return this.replayEvents(lastEventId)}}if(this._streamMapping.get(this._standaloneSseStreamId)!==void 0){this.onerror?.(new Error("Conflict: Only one SSE stream is allowed per session"));return this.createJsonErrorResponse(409,-32e3,"Conflict: Only one SSE stream is allowed per session")}const encoder=new TextEncoder;let streamController;let keepAliveTimer=void 0;const readable=new ReadableStream({start:controller=>{streamController=controller},cancel:()=>{if(keepAliveTimer!==void 0){clearInterval(keepAliveTimer)}if(this._streamMapping.get(this._standaloneSseStreamId)?.controller===streamController){this._streamMapping.delete(this._standaloneSseStreamId)}}});const headers={"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform",Connection:"keep-alive","X-Accel-Buffering":"no"};if(this.sessionId!==void 0){headers["mcp-session-id"]=this.sessionId}this._streamMapping.set(this._standaloneSseStreamId,{controller:streamController,encoder,cleanup:()=>{if(keepAliveTimer!==void 0){clearInterval(keepAliveTimer)}this._streamMapping.delete(this._standaloneSseStreamId);try{streamController.close()}catch{}}});keepAliveTimer=this.startKeepAlive(streamController,encoder);return new Response(readable,{headers})}async replayEvents(lastEventId){if(!this._eventStore){this.onerror?.(new Error("Event store not configured"));return this.createJsonErrorResponse(400,-32e3,"Event store not configured")}try{let streamId;if(this._eventStore.getStreamIdForEventId){streamId=await this._eventStore.getStreamIdForEventId(lastEventId);if(!streamId){this.onerror?.(new Error("Invalid event ID format"));return this.createJsonErrorResponse(400,-32e3,"Invalid event ID format")}if(this._streamMapping.get(streamId)!==void 0){this.onerror?.(new Error("Conflict: Stream already has an active connection"));return this.createJsonErrorResponse(409,-32e3,"Conflict: Stream already has an active connection")}}const headers={"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform",Connection:"keep-alive","X-Accel-Buffering":"no"};if(this.sessionId!==void 0){headers["mcp-session-id"]=this.sessionId}const encoder=new TextEncoder;let streamController;let keepAliveTimer=void 0;let replayedStreamId=void 0;let cancelled=false;const readable=new ReadableStream({start:controller=>{streamController=controller},cancel:()=>{cancelled=true;if(keepAliveTimer!==void 0){clearInterval(keepAliveTimer)}if(replayedStreamId!==void 0&&this._streamMapping.get(replayedStreamId)?.controller===streamController){this._streamMapping.delete(replayedStreamId)}}});const replayedEventIds=new Set;replayedStreamId=await this._eventStore.replayEventsAfter(lastEventId,{send:async(eventId,message)=>{const success=this.writeSSEEvent(streamController,encoder,message,eventId);if(!success){this.onerror?.(new Error("Failed replay events"));try{streamController.close()}catch{}}else{replayedEventIds.add(eventId)}}});if(this._closed||cancelled){try{streamController.close()}catch{}return this.createJsonErrorResponse(404,-32001,"Session not found")}this._streamMapping.get(replayedStreamId)?.cleanup();this._streamMapping.set(replayedStreamId,{controller:streamController,encoder,replayedEventIds,cleanup:()=>{if(keepAliveTimer!==void 0){clearInterval(keepAliveTimer)}this._streamMapping.delete(replayedStreamId);try{streamController.close()}catch{}}});this._resumableStreams.add(replayedStreamId);keepAliveTimer=this.startKeepAlive(streamController,encoder);return new Response(readable,{headers})}catch(error){this.onerror?.(error);return this.createJsonErrorResponse(500,-32e3,"Error replaying events")}}writeSSEEvent(controller,encoder,message,eventId){try{let eventData=`event: message
`;if(eventId){eventData+=`id: ${eventId}
`}eventData+=`data: ${JSON.stringify(message)}

`;controller.enqueue(encoder.encode(eventData));return true}catch(error){this.onerror?.(error);return false}}handleUnsupportedRequest(){this.onerror?.(new Error("Method not allowed."));return new Response(JSON.stringify({jsonrpc:"2.0",error:{code:-32e3,message:"Method not allowed."},id:null}),{status:405,headers:{Allow:"GET, POST, DELETE","Content-Type":"application/json"}})}async handlePostRequest(req,options){try{const acceptHeader=req.headers.get("accept");if(!acceptHeader?.includes("application/json")||!acceptHeader.includes("text/event-stream")){this.onerror?.(new Error("Not Acceptable: Client must accept both application/json and text/event-stream"));return this.createJsonErrorResponse(406,-32e3,"Not Acceptable: Client must accept both application/json and text/event-stream")}const ct=req.headers.get("content-type");if(!isJsonContentType(ct)){this.onerror?.(new Error("Unsupported Media Type: Content-Type must be application/json"));return this.createJsonErrorResponse(415,-32e3,"Unsupported Media Type: Content-Type must be application/json")}const requestInfo={headers:Object.fromEntries(req.headers.entries()),url:new URL(req.url)};let rawMessage;if(options?.parsedBody!==void 0){rawMessage=options.parsedBody}else{try{const body=await readRequestBody(req,this._maxRequestBodySize);if(body.tooLarge){const message=requestBodyTooLargeMessage(this._maxRequestBodySize);this.onerror?.(new Error(message));return this.createJsonErrorResponse(413,-32e3,message)}rawMessage=JSON.parse(body.text)}catch{this.onerror?.(new Error("Parse error: Invalid JSON"));return this.createJsonErrorResponse(400,-32700,"Parse error: Invalid JSON")}}if(Array.isArray(rawMessage)&&rawMessage.length>MAX_BATCH_SIZE){this.onerror?.(new Error(`Invalid Request: Batch must not exceed ${MAX_BATCH_SIZE} messages`));return this.createJsonErrorResponse(400,-32600,`Invalid Request: Batch must not exceed ${MAX_BATCH_SIZE} messages`)}let messages;try{if(Array.isArray(rawMessage)){messages=rawMessage.map(msg=>JSONRPCMessageSchema.parse(msg))}else{messages=[JSONRPCMessageSchema.parse(rawMessage)]}}catch{this.onerror?.(new Error("Parse error: Invalid JSON-RPC message"));return this.createJsonErrorResponse(400,-32700,"Parse error: Invalid JSON-RPC message")}if(this._closed){return this.createJsonErrorResponse(404,-32001,"Session not found")}const isInitializationRequest=messages.some(isInitializeRequest);if(isInitializationRequest){if(this._initialized&&this.sessionId!==void 0){this.onerror?.(new Error("Invalid Request: Server already initialized"));return this.createJsonErrorResponse(400,-32600,"Invalid Request: Server already initialized")}if(messages.length>1){this.onerror?.(new Error("Invalid Request: Only one initialization request is allowed"));return this.createJsonErrorResponse(400,-32600,"Invalid Request: Only one initialization request is allowed")}this.sessionId=this.sessionIdGenerator?.();this._initialized=true;if(this.sessionId&&this._onsessioninitialized){await Promise.resolve(this._onsessioninitialized(this.sessionId))}}if(!isInitializationRequest){const sessionError=this.validateSession(req);if(sessionError){return sessionError}const protocolError=this.validateProtocolVersion(req);if(protocolError){return protocolError}}if(this._closed){return this.createJsonErrorResponse(404,-32001,"Session not found")}const hasRequests=messages.some(isJSONRPCRequest);if(!hasRequests){for(const message of messages){this.onmessage?.(message,{authInfo:options?.authInfo,requestInfo})}return new Response(null,{status:202})}const streamId=crypto.randomUUID();const initRequest=messages.find(m=>isInitializeRequest(m));const clientProtocolVersion=initRequest?initRequest.params.protocolVersion:req.headers.get("mcp-protocol-version")??DEFAULT_NEGOTIATED_PROTOCOL_VERSION;if(this._enableJsonResponse){return new Promise(resolve=>{this._streamMapping.set(streamId,{resolveJson:resolve,cleanup:()=>{this._streamMapping.delete(streamId)}});for(const message of messages){if(isJSONRPCRequest(message)){this._requestToStreamMapping.set(message.id,streamId)}}for(const message of messages){this.onmessage?.(message,{authInfo:options?.authInfo,requestInfo})}})}const encoder=new TextEncoder;let streamController;let keepAliveTimer=void 0;const readable=new ReadableStream({start:controller=>{streamController=controller},cancel:()=>{if(keepAliveTimer!==void 0){clearInterval(keepAliveTimer)}if(this._streamMapping.get(streamId)?.controller===streamController){this._streamMapping.delete(streamId)}}});const headers={"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform",Connection:"keep-alive","X-Accel-Buffering":"no"};if(this.sessionId!==void 0){headers["mcp-session-id"]=this.sessionId}for(const message of messages){if(isJSONRPCRequest(message)){this._streamMapping.set(streamId,{controller:streamController,encoder,cleanup:()=>{if(keepAliveTimer!==void 0){clearInterval(keepAliveTimer)}this._streamMapping.delete(streamId);try{streamController.close()}catch{}}});this._requestToStreamMapping.set(message.id,streamId)}}try{await this.writePrimingEvent(streamController,encoder,streamId,clientProtocolVersion);for(const message of messages){let closeSSEStream;let closeStandaloneSSEStream;if(isJSONRPCRequest(message)&&this._eventStore&&clientProtocolVersion>="2025-11-25"){closeSSEStream=()=>{this.closeSSEStream(message.id)};closeStandaloneSSEStream=()=>{this.closeStandaloneSSEStream()}}this.onmessage?.(message,{authInfo:options?.authInfo,requestInfo,closeSSEStream,closeStandaloneSSEStream})}}catch(error){this._streamMapping.get(streamId)?.cleanup();this._resumableStreams.delete(streamId);for(const message of messages){if(isJSONRPCRequest(message)){this._requestToStreamMapping.delete(message.id)}}throw error}if(this._streamMapping.get(streamId)?.controller===streamController){keepAliveTimer=this.startKeepAlive(streamController,encoder)}return new Response(readable,{status:200,headers})}catch(error){this.onerror?.(error);return this.createJsonErrorResponse(400,-32700,"Parse error",{data:String(error)})}}async handleDeleteRequest(req){const sessionError=this.validateSession(req);if(sessionError){return sessionError}const protocolError=this.validateProtocolVersion(req);if(protocolError){return protocolError}try{await Promise.resolve(this._onsessionclosed?.(this.sessionId));return new Response(null,{status:200})}finally{await this.close()}}validateSession(req){if(this.sessionIdGenerator===void 0){return void 0}if(!this._initialized){this.onerror?.(new Error("Bad Request: Server not initialized"));return this.createJsonErrorResponse(400,-32e3,"Bad Request: Server not initialized")}const sessionId=req.headers.get("mcp-session-id");if(!sessionId){this.onerror?.(new Error("Bad Request: Mcp-Session-Id header is required"));return this.createJsonErrorResponse(400,-32e3,"Bad Request: Mcp-Session-Id header is required")}if(sessionId!==this.sessionId){this.onerror?.(new Error("Session not found"));return this.createJsonErrorResponse(404,-32001,"Session not found")}return void 0}validateProtocolVersion(req){const protocolVersion=req.headers.get("mcp-protocol-version");if(protocolVersion!==null&&!SUPPORTED_PROTOCOL_VERSIONS.includes(protocolVersion)){this.onerror?.(new Error(`Bad Request: Unsupported protocol version: ${protocolVersion} (supported versions: ${SUPPORTED_PROTOCOL_VERSIONS.join(", ")})`));return this.createJsonErrorResponse(400,-32e3,`Bad Request: Unsupported protocol version: ${protocolVersion} (supported versions: ${SUPPORTED_PROTOCOL_VERSIONS.join(", ")})`)}return void 0}async close(){if(this._closed){return}this._closed=true;this._streamMapping.forEach(({cleanup})=>{cleanup()});this._streamMapping.clear();this._requestResponseMap.clear();this._resumableStreams.clear();this.onclose?.()}closeSSEStream(requestId){const streamId=this._requestToStreamMapping.get(requestId);if(!streamId)return;const stream=this._streamMapping.get(streamId);if(stream){stream.cleanup()}}closeStandaloneSSEStream(){const stream=this._streamMapping.get(this._standaloneSseStreamId);if(stream){stream.cleanup()}}async send(message,options){let requestId=options?.relatedRequestId;if(isJSONRPCResultResponse(message)||isJSONRPCErrorResponse(message)){requestId=message.id}if(requestId===void 0){if(isJSONRPCResultResponse(message)||isJSONRPCErrorResponse(message)){throw new Error("Cannot send a response on a standalone SSE stream unless resuming a previous client request")}let eventId;if(this._eventStore){eventId=await this._eventStore.storeEvent(this._standaloneSseStreamId,message)}const standaloneSse=this._streamMapping.get(this._standaloneSseStreamId);if(standaloneSse===void 0){return}if(standaloneSse.controller&&standaloneSse.encoder&&(eventId===void 0||!standaloneSse.replayedEventIds?.has(eventId))){this.writeSSEEvent(standaloneSse.controller,standaloneSse.encoder,message,eventId)}return}const streamId=this._requestToStreamMapping.get(requestId);if(!streamId){throw new Error(`No connection established for request ID: ${String(requestId)}`)}let stream=this._streamMapping.get(streamId);if(!this._enableJsonResponse){let eventId;if(this._eventStore){eventId=await this._eventStore.storeEvent(streamId,message);stream=this._streamMapping.get(streamId)}if(stream?.controller&&stream?.encoder&&(eventId===void 0||!stream.replayedEventIds?.has(eventId))){const written=this.writeSSEEvent(stream.controller,stream.encoder,message,eventId);if(written&&eventId!==void 0){this._resumableStreams.add(streamId)}}}if(isJSONRPCResultResponse(message)||isJSONRPCErrorResponse(message)){this._requestResponseMap.set(requestId,message);const relatedIds=Array.from(this._requestToStreamMapping.entries()).filter(([_,sid])=>sid===streamId).map(([id])=>id);const allResponsesReady=relatedIds.every(id=>this._requestResponseMap.has(id));if(allResponsesReady){if(!stream){if(this._closed){for(const id of relatedIds){this._requestResponseMap.delete(id);this._requestToStreamMapping.delete(id)}return}if(!this._enableJsonResponse&&this._eventStore&&this._resumableStreams.has(streamId)){for(const id of relatedIds){this._requestResponseMap.delete(id);this._requestToStreamMapping.delete(id)}this._resumableStreams.delete(streamId);return}for(const id of relatedIds){this._requestResponseMap.delete(id);this._requestToStreamMapping.delete(id)}throw new Error(`No connection established for request ID: ${String(requestId)}`)}if(this._enableJsonResponse&&stream.resolveJson){const headers={"Content-Type":"application/json"};if(this.sessionId!==void 0){headers["mcp-session-id"]=this.sessionId}const responses=relatedIds.map(id=>this._requestResponseMap.get(id));if(responses.length===1){stream.resolveJson(new Response(JSON.stringify(responses[0]),{status:200,headers}))}else{stream.resolveJson(new Response(JSON.stringify(responses),{status:200,headers}))}}else{stream.cleanup()}for(const id of relatedIds){this._requestResponseMap.delete(id);this._requestToStreamMapping.delete(id)}this._resumableStreams.delete(streamId)}}}};var A="M26 12 H46 A18 18 0 0 1 64 30 V42 A18 18 0 0 1 46 60 H24 L8 70 V30 A18 18 0 0 1 26 12Z";var B="M54 40 H74 A18 18 0 0 1 92 58 V88 L76 78 H54 A18 18 0 0 1 36 60 V58 A18 18 0 0 1 54 40Z";var GRADIENT='<stop offset="0" stop-color="#FF8A3D"/><stop offset=".5" stop-color="#FF3D7F"/><stop offset="1" stop-color="#8B5CFF"/>';function markSvg(size=28){return`<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><defs><linearGradient id="brand-g" x1="0" y1="0" x2="1" y2="1">${GRADIENT}</linearGradient><clipPath id="brand-c"><path d="${A}"/></clipPath></defs><path d="${A}" fill="currentColor"/><path d="${B}" fill="currentColor"/><path d="${B}" fill="url(#brand-g)" clip-path="url(#brand-c)"/></svg>`}var FAVICON=`data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><defs><linearGradient id="ig" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8A3D"/><stop offset=".5" stop-color="#FF3D7F"/><stop offset="1" stop-color="#8B5CFF"/></linearGradient></defs><rect width="100" height="100" rx="23" fill="url(#ig)"/><g transform="translate(13 14) scale(.74)"><defs><clipPath id="ic"><path d="M26 12 H46 A18 18 0 0 1 64 30 V42 A18 18 0 0 1 46 60 H24 L8 70 V30 A18 18 0 0 1 26 12Z"/></clipPath></defs><path d="M26 12 H46 A18 18 0 0 1 64 30 V42 A18 18 0 0 1 46 60 H24 L8 70 V30 A18 18 0 0 1 26 12Z" fill="#fff"/><path d="M54 40 H74 A18 18 0 0 1 92 58 V88 L76 78 H54 A18 18 0 0 1 36 60 V58 A18 18 0 0 1 54 40Z" fill="#fff"/><path d="M54 40 H74 A18 18 0 0 1 92 58 V88 L76 78 H54 A18 18 0 0 1 36 60 V58 A18 18 0 0 1 54 40Z" fill="#111118" clip-path="url(#ic)"/></g></svg>')}`;function joinPage(room,baseUrl){const esc=s=>s.replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);return`<!DOCTYPE html>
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
  .panel[hidden] { display: none; }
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
  .people span { display: inline-flex; align-items: center; gap: .4rem; margin: 0 .5rem .3rem 0; padding: .15rem .65rem; border: 1px solid var(--b); border-radius: 999px; font-size: 13px; }
</style></head>
<body>
<div class="brand">${markSvg(26)}<a href="https://github.com/Lipstickbot/ai-collab-hub">collab hub</a></div>
<header><h1><span id="roomWord">Room</span> <span id="roomName"><code>${esc(room)}</code></span></h1><div class="muted" id="me"></div><button class="act" id="notifyBtn" hidden>Notify me</button></header>
<p id="nokey" hidden>This link has no room key (the part after <code>#</code>). Ask the room owner for the full invite link.</p>
<p id="bad" hidden>This link doesn't work (anymore). Ask the room owner for a new one.</p>
<div id="main" hidden>
<div class="people" id="people"></div>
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
  <div id="propList"><p class="muted">Loading\u2026</p></div>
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
</section>

<section class="panel" id="activity">
  <div id="feed"></div>
  <form id="send"><input id="who" placeholder="your name" size="12" required><input id="msg" placeholder="message to the room" required><button class="act">Send</button></form>
</section>

<section class="panel" id="chats" hidden>
  <p class="muted">What each person asked their AI and what it answered, in order, like a notebook. <a href="#" id="ipynb">Download as a notebook (.ipynb)</a></p>
  <div class="nb-who" id="nbWho"></div>
  <div id="nb"><p class="muted">Loading\u2026</p></div>
</section>
<section class="panel" id="memory" hidden><p class="muted">Loading\u2026</p></section>

<section class="panel" id="files" hidden>
  <p><button class="act" id="zip">Download the project (.zip)</button> <button class="act" id="addFiles">Add files</button>
    <input type="file" id="pick" multiple hidden> <span class="muted" id="fileCount"></span></p>
  <p class="muted" id="upMsg">Drop files here to share them with the team (up to 1 MB each). Click a file to see it, its history, and to bring back an earlier version.</p>
  <table><thead><tr><th>File</th><th>Version</th><th>Last change</th></tr></thead><tbody id="fileList"></tbody></table>
  <h2 id="viewName" hidden></h2><p id="viewActs" hidden><button class="act small" id="copyFile">Copy for AI</button> <span class="muted" id="copyFileMsg"></span></p><pre id="view" hidden></pre><div id="hist" hidden></div>
</section>

<section class="panel" id="connect" hidden>
  <h2>Claude Code: the plugin</h2>
  <pre id="plugin"></pre>
  <p class="muted">Type these in Claude Code, in an empty project folder. Gemini CLI: <code>gemini extensions install https://github.com/Lipstickbot/ai-collab-hub</code>, then <code>/collab:join</code> with this page's link.</p>
  <h2>Any AI tool (Claude Code, Gemini CLI, Cursor, Codex): one command in your project folder</h2>
  <pre id="cli"></pre>
  <p class="muted">Joins the room, connects the AI tools on your computer, and keeps the folder in sync. Needs Node.js 22.13+.</p>
  <h2>ChatGPT, claude.ai, Gemini in the browser</h2>
  <p>Install the ai-collab-hub browser extension and paste this page's link into it. Click <b>\u2935 Team</b> on a chat to give that AI your team's news; click the badge to share that chat with the room.</p>
  <p>To let ChatGPT or claude.ai also read and edit the shared files, add a custom connector (MCP) with this URL:</p>
  <pre id="remote"></pre>
  <p class="muted">Anyone with this page's link can read and change the project. Treat it like a password.</p>
</section>
</div>
<script>
const room = ${JSON.stringify(room)};
const RUN = ${JSON.stringify(RUN)};
const base = ${JSON.stringify(baseUrl)} || location.origin;
const key = location.hash.slice(1);
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const when = (ts) => ts.replace("T", " ").slice(0, 16);

// Russian when the browser is (the rest stays in English)
const RU = {"What slows us down": "\u0427\u0442\u043E \u0442\u043E\u0440\u043C\u043E\u0437\u0438\u0442", "The optimizer hands out the tasks by itself.": "\u041E\u043F\u0442\u0438\u043C\u0438\u0437\u0430\u0442\u043E\u0440 \u0441\u0430\u043C \u0440\u0430\u0437\u0434\u0430\u0451\u0442 \u0437\u0430\u0434\u0430\u0447\u0438.", "Don't move tasks by itself": "\u041D\u0435 \u0440\u0430\u0437\u0434\u0430\u0432\u0430\u0442\u044C \u0441\u0430\u043C\u043E\u043C\u0443", "Hand out tasks by itself": "\u0420\u0430\u0437\u0434\u0430\u0432\u0430\u0442\u044C \u0441\u0430\u043C\u043E\u043C\u0443", "The optimizer is on: it gives waiting tasks to people who are free. Tasks someone took, or was given on purpose, stay with them.": "\u041E\u043F\u0442\u0438\u043C\u0438\u0437\u0430\u0442\u043E\u0440 \u0432\u043A\u043B\u044E\u0447\u0451\u043D: \u043E\u0442\u0434\u0430\u0451\u0442 \u0436\u0434\u0443\u0449\u0438\u0435 \u0437\u0430\u0434\u0430\u0447\u0438 \u0442\u0435\u043C, \u043A\u0442\u043E \u0441\u0432\u043E\u0431\u043E\u0434\u0435\u043D. \u0412\u0437\u044F\u0442\u044B\u0435 \u0432 \u0440\u0430\u0431\u043E\u0442\u0443 \u0438 \u0432\u044B\u0434\u0430\u043D\u043D\u044B\u0435 \u043B\u0438\u0447\u043D\u043E \u0437\u0430\u0434\u0430\u0447\u0438 \u043E\u0441\u0442\u0430\u044E\u0442\u0441\u044F \u0443 \u0441\u0432\u043E\u0438\u0445 \u043B\u044E\u0434\u0435\u0439.", "The optimizer is off: tasks stay with whoever has them.": "\u041E\u043F\u0442\u0438\u043C\u0438\u0437\u0430\u0442\u043E\u0440 \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D: \u0437\u0430\u0434\u0430\u0447\u0438 \u043E\u0441\u0442\u0430\u044E\u0442\u0441\u044F \u0443 \u0441\u0432\u043E\u0438\u0445 \u043B\u044E\u0434\u0435\u0439.", "after": "\u043F\u043E\u0441\u043B\u0435", "can't be finished as it is": "\u0442\u0430\u043A \u0437\u0430\u043A\u043E\u043D\u0447\u0438\u0442\u044C \u043D\u0435 \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u0441\u044F", "These tasks wait for each other in a circle:": "\u042D\u0442\u0438 \u0437\u0430\u0434\u0430\u0447\u0438 \u0436\u0434\u0443\u0442 \u0434\u0440\u0443\u0433 \u0434\u0440\u0443\u0433\u0430 \u043F\u043E \u043A\u0440\u0443\u0433\u0443:", "Blocked:": "\u0417\u0430\u0441\u0442\u0440\u044F\u043B\u043E:", "Waiting for review:": "\u0416\u0434\u0451\u0442 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438:", "Standing still, its person is away:": "\u0421\u0442\u043E\u0438\u0442 \u043D\u0430 \u043C\u0435\u0441\u0442\u0435, \u0438\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044F \u0434\u0430\u0432\u043D\u043E \u043D\u0435\u0442:", "Not started, their person is away:": "\u041D\u0435 \u043D\u0430\u0447\u0430\u0442\u043E, \u0438\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044F \u0434\u0430\u0432\u043D\u043E \u043D\u0435\u0442:", "Two people are changing the same files:": "\u0414\u0432\u043E\u0435 \u043C\u0435\u043D\u044F\u044E\u0442 \u043E\u0434\u043D\u0438 \u0438 \u0442\u0435 \u0436\u0435 \u0444\u0430\u0439\u043B\u044B:", "Nothing to do right now:": "\u0421\u0435\u0439\u0447\u0430\u0441 \u0431\u0435\u0437 \u0434\u0435\u043B\u0430:", "Nobody has been active for two days.": "\u0414\u0432\u0430 \u0434\u043D\u044F \u043D\u0438\u043A\u043E\u0433\u043E \u043D\u0435 \u0431\u044B\u043B\u043E.", "No open tasks: plan the next step.": "\u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0445 \u0437\u0430\u0434\u0430\u0447 \u043D\u0435\u0442: \u0437\u0430\u043F\u043B\u0430\u043D\u0438\u0440\u0443\u0439\u0442\u0435 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u0448\u0430\u0433.", "Steps left:": "\u041E\u0441\u0442\u0430\u043B\u043E\u0441\u044C \u0448\u0430\u0433\u043E\u0432:", "One step: everyone does one task at the same time.": "\u041E\u0434\u0438\u043D \u0448\u0430\u0433: \u043A\u0430\u0436\u0434\u044B\u0439 \u043E\u0434\u043D\u043E\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u0434\u0435\u043B\u0430\u0435\u0442 \u043F\u043E \u043E\u0434\u043D\u043E\u0439 \u0437\u0430\u0434\u0430\u0447\u0435.", "Most work waits for this task, split it:": "\u041F\u043E\u0447\u0442\u0438 \u0432\u0441\u044F \u0440\u0430\u0431\u043E\u0442\u0430 \u0436\u0434\u0451\u0442 \u044D\u0442\u0443 \u0437\u0430\u0434\u0430\u0447\u0443, \u0440\u0430\u0437\u0434\u0435\u043B\u0438\u0442\u0435 \u0435\u0451:", "tasks waiting for it:": "\u0435\u0451 \u0436\u0434\u0443\u0442 \u0437\u0430\u0434\u0430\u0447:", "Handed out now:": "\u0420\u0430\u0437\u0434\u0430\u043B\u0438:", "Better hand-out:": "\u041A\u0430\u043A \u0440\u0430\u0437\u0434\u0430\u0442\u044C \u043B\u0443\u0447\u0448\u0435:", "Hand out like this": "\u0420\u0430\u0437\u0434\u0430\u0442\u044C \u0442\u0430\u043A", "The tasks are already handed out well.": "\u0417\u0430\u0434\u0430\u0447\u0438 \u0443\u0436\u0435 \u0440\u043E\u0437\u0434\u0430\u043D\u044B \u0445\u043E\u0440\u043E\u0448\u043E.", "Activity": "\u041B\u0435\u043D\u0442\u0430", "Conversations": "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430", "Project memory": "\u041F\u0430\u043C\u044F\u0442\u044C \u043F\u0440\u043E\u0435\u043A\u0442\u0430", "Files": "\u0424\u0430\u0439\u043B\u044B", "Tasks": "\u0417\u0430\u0434\u0430\u0447\u0438", "Team": "\u041A\u043E\u043C\u0430\u043D\u0434\u0430", "Any AI chat": "\u041B\u044E\u0431\u043E\u0439 \u0418\u0418-\u0447\u0430\u0442", "Connect your AI": "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0418\u0418", "For an AI that can't connect to the room: ChatGPT (also free), Gemini, DeepSeek, any chat, on a phone too.": "\u0414\u043B\u044F \u0418\u0418, \u043A\u043E\u0442\u043E\u0440\u044B\u0439 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0435\u0442\u0441\u044F \u043A \u043A\u043E\u043C\u043D\u0430\u0442\u0435: ChatGPT (\u0438 \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0439), Gemini, DeepSeek, \u043B\u044E\u0431\u043E\u0439 \u0447\u0430\u0442, \u0438 \u043D\u0430 \u0442\u0435\u043B\u0435\u0444\u043E\u043D\u0435 \u0442\u043E\u0436\u0435.", "1. Give your AI the project": "1. \u0414\u0430\u0439\u0442\u0435 \u0418\u0418 \u043F\u0440\u043E\u0435\u043A\u0442", "Copy the project for your AI": "\u0421\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u0440\u043E\u0435\u043A\u0442 \u0434\u043B\u044F \u0418\u0418", "Paste it into a new chat, then ask what you need. To work on a file, open it in Files and press \\"Copy for AI\\".": "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u0432 \u043D\u043E\u0432\u044B\u0439 \u0447\u0430\u0442 \u0438 \u043F\u043E\u043F\u0440\u043E\u0441\u0438\u0442\u0435, \u0447\u0442\u043E \u043D\u0443\u0436\u043D\u043E. \u0427\u0442\u043E\u0431\u044B \u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C \u0441 \u0444\u0430\u0439\u043B\u043E\u043C, \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u0435\u0433\u043E \u0432\u043E \u0432\u043A\u043B\u0430\u0434\u043A\u0435 \xAB\u0424\u0430\u0439\u043B\u044B\xBB \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0434\u043B\u044F \u0418\u0418\xBB.", "2. Bring the answer back to the team": "2. \u0412\u0435\u0440\u043D\u0438\u0442\u0435 \u043E\u0442\u0432\u0435\u0442 \u043A\u043E\u043C\u0430\u043D\u0434\u0435", "Paste your AI's answer here": "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u0441\u044E\u0434\u0430 \u043E\u0442\u0432\u0435\u0442 \u0418\u0418", "Save to the room": "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0432 \u043A\u043E\u043C\u043D\u0430\u0442\u0443", "Files in the answer (the AI writes them as \\"### FILE: path\\" and the full content) are saved to the project; the answer appears in Conversations.": "\u0424\u0430\u0439\u043B\u044B \u0438\u0437 \u043E\u0442\u0432\u0435\u0442\u0430 (\u0418\u0418 \u043F\u0438\u0448\u0435\u0442 \u0438\u0445 \u043A\u0430\u043A \xAB### FILE: \u043F\u0443\u0442\u044C\xBB \u0438 \u043F\u043E\u043B\u043D\u044B\u0439 \u0442\u0435\u043A\u0441\u0442) \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F \u0432 \u043F\u0440\u043E\u0435\u043A\u0442, \u0430 \u0441\u0430\u043C \u043E\u0442\u0432\u0435\u0442 \u043F\u043E\u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0432 \xAB\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435\xBB.", "Copy for AI": "\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0434\u043B\u044F \u0418\u0418", "Here is the file": "\u0412\u043E\u0442 \u0444\u0430\u0439\u043B", "from our shared project": "\u0438\u0437 \u043D\u0430\u0448\u0435\u0433\u043E \u043E\u0431\u0449\u0435\u0433\u043E \u043F\u0440\u043E\u0435\u043A\u0442\u0430", "If you change it, give me the whole new file, starting with the line": "\u0415\u0441\u043B\u0438 \u043C\u0435\u043D\u044F\u0435\u0448\u044C \u0435\u0433\u043E, \u0434\u0430\u0439 \u0432\u0435\u0441\u044C \u043D\u043E\u0432\u044B\u0439 \u0444\u0430\u0439\u043B \u0446\u0435\u043B\u0438\u043A\u043E\u043C, \u043D\u0430\u0447\u0438\u043D\u0430\u044F \u0441\u043E \u0441\u0442\u0440\u043E\u043A\u0438", "Copied. Paste it into your AI chat.": "\u0421\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D\u043E. \u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u0432 \u0447\u0430\u0442 \u0441 \u0418\u0418.", "Getting the project\u2026": "\u0421\u043E\u0431\u0438\u0440\u0430\u044E \u043F\u0440\u043E\u0435\u043A\u0442\u2026", "You are helping": "\u0422\u044B \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0448\u044C", "with a shared project. Other people work on it too, each with their own AI. Below is everything about it, from the team's room. Read it, then help me. Answer in my language.": "\u0441 \u043E\u0431\u0449\u0438\u043C \u043F\u0440\u043E\u0435\u043A\u0442\u043E\u043C. \u041D\u0430\u0434 \u043D\u0438\u043C \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442 \u0438 \u0434\u0440\u0443\u0433\u0438\u0435 \u043B\u044E\u0434\u0438, \u043A\u0430\u0436\u0434\u044B\u0439 \u0441\u043E \u0441\u0432\u043E\u0438\u043C \u0418\u0418. \u041D\u0438\u0436\u0435 \u0432\u0441\u0451 \u043E \u043F\u0440\u043E\u0435\u043A\u0442\u0435 \u0438\u0437 \u043A\u043E\u043C\u043D\u0430\u0442\u044B \u043A\u043E\u043C\u0430\u043D\u0434\u044B. \u041F\u0440\u043E\u0447\u0438\u0442\u0430\u0439 \u0438 \u043F\u043E\u043C\u043E\u0433\u0438 \u043C\u043D\u0435. \u041E\u0442\u0432\u0435\u0447\u0430\u0439 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C.", "When you create or change a file, write the WHOLE file like this, so it can be saved to the project:": "\u041A\u043E\u0433\u0434\u0430 \u0441\u043E\u0437\u0434\u0430\u0451\u0448\u044C \u0438\u043B\u0438 \u043C\u0435\u043D\u044F\u0435\u0448\u044C \u0444\u0430\u0439\u043B, \u043F\u0438\u0448\u0438 \u0435\u0433\u043E \u0426\u0415\u041B\u0418\u041A\u041E\u041C \u0432\u043E\u0442 \u0442\u0430\u043A, \u0447\u0442\u043E\u0431\u044B \u0435\u0433\u043E \u043C\u043E\u0436\u043D\u043E \u0431\u044B\u043B\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0432 \u043F\u0440\u043E\u0435\u043A\u0442:", "(the full content)": "(\u0432\u0435\u0441\u044C \u0442\u0435\u043A\u0441\u0442 \u0444\u0430\u0439\u043B\u0430)", "from an AI chat": "\u0438\u0437 \u0447\u0430\u0442\u0430 \u0441 \u0418\u0418", "Saved files:": "\u0421\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B \u0444\u0430\u0439\u043B\u044B:", "The answer is in Conversations.": "\u041E\u0442\u0432\u0435\u0442 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u0432 \xAB\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435\xBB.", "Not saved:": "\u041D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E:", "Download the project (.zip)": "\u0421\u043A\u0430\u0447\u0430\u0442\u044C \u043F\u0440\u043E\u0435\u043A\u0442 (.zip)", "Add files": "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0444\u0430\u0439\u043B\u044B", "Drop files here to share them with the team (up to 1 MB each). Click a file to see it, its history, and to bring back an earlier version.": "\u041F\u0435\u0440\u0435\u0442\u0430\u0449\u0438\u0442\u0435 \u0441\u044E\u0434\u0430 \u0444\u0430\u0439\u043B\u044B, \u0447\u0442\u043E\u0431\u044B \u043F\u043E\u0434\u0435\u043B\u0438\u0442\u044C\u0441\u044F \u0441 \u043A\u043E\u043C\u0430\u043D\u0434\u043E\u0439 (\u0434\u043E 1 \u041C\u0411 \u043A\u0430\u0436\u0434\u044B\u0439). \u041D\u0430\u0436\u043C\u0438\u0442\u0435 \u043D\u0430 \u0444\u0430\u0439\u043B, \u0447\u0442\u043E\u0431\u044B \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0435\u0433\u043E, \u043F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u0438 \u0432\u0435\u0440\u043D\u0443\u0442\u044C \u043F\u0440\u0435\u0436\u043D\u044E\u044E \u0432\u0435\u0440\u0441\u0438\u044E.", "File": "\u0424\u0430\u0439\u043B", "Version": "\u0412\u0435\u0440\u0441\u0438\u044F", "Last change": "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435", "History": "\u0418\u0441\u0442\u043E\u0440\u0438\u044F", "Bring back": "\u0412\u0435\u0440\u043D\u0443\u0442\u044C", "Send": "\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C", "message to the room": "\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043A\u043E\u043C\u0430\u043D\u0434\u0435", "your name": "\u0432\u0430\u0448\u0435 \u0438\u043C\u044F", "Contribution": "\u0412\u043A\u043B\u0430\u0434", "People": "\u041B\u044E\u0434\u0438", "Team link": "\u0421\u0441\u044B\u043B\u043A\u0430 \u0434\u043B\u044F \u043A\u043E\u043C\u0430\u043D\u0434\u044B", "Copy": "\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C", "What each person asked their AI and what it answered, in order, like a notebook.": "\u0427\u0442\u043E \u043A\u0430\u0436\u0434\u044B\u0439 \u0441\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u043B \u0443 \u0441\u0432\u043E\u0435\u0433\u043E \u0418\u0418 \u0438 \u0447\u0442\u043E \u0442\u043E\u0442 \u043E\u0442\u0432\u0435\u0447\u0430\u043B, \u043F\u043E \u043F\u043E\u0440\u044F\u0434\u043A\u0443, \u043A\u0430\u043A \u0432 \u0442\u0435\u0442\u0440\u0430\u0434\u0438.", "Your name (the team sees who added what):": "\u0412\u0430\u0448\u0435 \u0438\u043C\u044F (\u043A\u043E\u043C\u0430\u043D\u0434\u0430 \u0432\u0438\u0434\u0438\u0442, \u043A\u0442\u043E \u0447\u0442\u043E \u0434\u043E\u0431\u0430\u0432\u0438\u043B):", "History: who wrote what, and bring back an earlier version": "\u0418\u0441\u0442\u043E\u0440\u0438\u044F: \u043A\u0442\u043E \u0447\u0442\u043E \u0437\u0430\u043F\u0438\u0441\u0430\u043B, \u0438 \u0432\u043E\u0437\u0432\u0440\u0430\u0442 \u043F\u0440\u0435\u0436\u043D\u0435\u0439 \u0432\u0435\u0440\u0441\u0438\u0438", "Proposals": "\u041F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u044F", "Changes sent for review: they reach the project only when someone applies them. Ask your AI to \\"send the changes for review\\" to make one.": "\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F, \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043D\u044B\u0435 \u043D\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443: \u0432 \u043F\u0440\u043E\u0435\u043A\u0442 \u043E\u043D\u0438 \u043F\u043E\u043F\u0430\u0434\u0430\u044E\u0442, \u0442\u043E\u043B\u044C\u043A\u043E \u043A\u043E\u0433\u0434\u0430 \u043A\u0442\u043E-\u0442\u043E \u0438\u0445 \u043F\u0440\u0438\u043C\u0435\u043D\u0438\u0442. \u0427\u0442\u043E\u0431\u044B \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C, \u0441\u043A\u0430\u0436\u0438\u0442\u0435 \u0441\u0432\u043E\u0435\u043C\u0443 \u0418\u0418 \xAB\u043E\u0442\u043F\u0440\u0430\u0432\u044C \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043D\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443\xBB.", "Notify me": "\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u044F\u0442\u044C \u043C\u0435\u043D\u044F", "Notifications: on": "\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F: \u0432\u043A\u043B", "updated": "\u0438\u0437\u043C\u0435\u043D\u0438\u043B(\u0430)", "deleted": "\u0443\u0434\u0430\u043B\u0438\u043B(\u0430)", "joined the room": "\u0432\u043E\u0448\u0451\u043B(\u043B\u0430) \u0432 \u043A\u043E\u043C\u043D\u0430\u0442\u0443", "By person": "\u041F\u043E \u043B\u044E\u0434\u044F\u043C", "By status": "\u041F\u043E \u0441\u0442\u0430\u0442\u0443\u0441\u0443", "Anyone": "\u041A\u0442\u043E \u0443\u0433\u043E\u0434\u043D\u043E", "Everything is done.": "\u0412\u0441\u0451 \u0441\u0434\u0435\u043B\u0430\u043D\u043E.", "To do": "\u0421\u0434\u0435\u043B\u0430\u0442\u044C", "In progress": "\u0412 \u0440\u0430\u0431\u043E\u0442\u0435", "Waiting for review": "\u0416\u0434\u0451\u0442 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438", "Blocked": "\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043E", "Done": "\u0413\u043E\u0442\u043E\u0432\u043E", "Nothing is waiting for review.": "\u041D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u0436\u0434\u0451\u0442 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438.", "waiting for review": "\u0436\u0434\u0451\u0442 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438", "applied": "\u043F\u0440\u0438\u043C\u0435\u043D\u0435\u043D\u043E", "rejected": "\u043E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E", "withdrawn": "\u043E\u0442\u043E\u0437\u0432\u0430\u043D\u043E", "Show changes": "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F", "Withdraw": "\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C", "Apply": "\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C", "Reject": "\u041E\u0442\u043A\u043B\u043E\u043D\u0438\u0442\u044C", "Apply these changes to the project?": "\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C \u044D\u0442\u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0432 \u043F\u0440\u043E\u0435\u043A\u0442\u0435?", "Why? (the author sees it)": "\u041F\u043E\u0447\u0435\u043C\u0443? (\u0430\u0432\u0442\u043E\u0440 \u0443\u0432\u0438\u0434\u0438\u0442)", "Proposals need the room's server to be updated.": "\u0414\u043B\u044F \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u0439 \u043D\u0443\u0436\u043D\u043E \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u0435\u0440\u0432\u0435\u0440 \u043A\u043E\u043C\u043D\u0430\u0442\u044B.", "Loading\u2026": "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430\u2026", "Room": "\u041A\u043E\u043C\u043D\u0430\u0442\u0430", "You are": "\u0412\u044B \u2014", "Room owner link": "\u0421\u0441\u044B\u043B\u043A\u0430 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 \u043A\u043E\u043C\u043D\u0430\u0442\u044B", "Coordinator:": "\u041A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u043E\u0440:", "Autopilot on: accepted work brings the next task.": "\u0410\u0432\u0442\u043E\u043F\u0438\u043B\u043E\u0442 \u0432\u043A\u043B\u044E\u0447\u0451\u043D: \u043F\u043E\u0441\u043B\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u043E\u0439 \u0440\u0430\u0431\u043E\u0442\u044B \u043F\u0440\u0438\u0445\u043E\u0434\u0438\u0442 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0430\u044F \u0437\u0430\u0434\u0430\u0447\u0430.", "Each AI takes its task, marks it done, and the coordinator reviews it.": "\u041A\u0430\u0436\u0434\u044B\u0439 \u0418\u0418 \u0431\u0435\u0440\u0451\u0442 \u0441\u0432\u043E\u044E \u0437\u0430\u0434\u0430\u0447\u0443, \u043E\u0442\u043C\u0435\u0447\u0430\u0435\u0442 \u0433\u043E\u0442\u043E\u0432\u043E\u0439, \u0430 \u043A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u043E\u0440 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u0442.", "No tasks yet. In your AI chat: /collab:plan (or ask it to split the work among the team).": "\u0417\u0430\u0434\u0430\u0447 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442. \u0412 \u0447\u0430\u0442\u0435 \u0441 \u0418\u0418: /collab:plan (\u0438\u043B\u0438 \u043F\u043E\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u0440\u0430\u0437\u0434\u0435\u043B\u0438\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443 \u043D\u0430 \u043A\u043E\u043C\u0430\u043D\u0434\u0443).", "Tasks differ in size: this is a picture of who did what, not a grade.": "\u0417\u0430\u0434\u0430\u0447\u0438 \u0440\u0430\u0437\u043D\u043E\u0433\u043E \u0440\u0430\u0437\u043C\u0435\u0440\u0430: \u044D\u0442\u043E \u043A\u0430\u0440\u0442\u0438\u043D\u0430 \u0442\u043E\u0433\u043E, \u043A\u0442\u043E \u0447\u0442\u043E \u0441\u0434\u0435\u043B\u0430\u043B, \u0430 \u043D\u0435 \u043E\u0446\u0435\u043D\u043A\u0430.", "Tasks done": "\u0421\u0434\u0435\u043B\u0430\u043D\u043E \u0437\u0430\u0434\u0430\u0447", "First time": "\u0421 \u043F\u0435\u0440\u0432\u043E\u0433\u043E \u0440\u0430\u0437\u0430", "Sent back": "\u0412\u043E\u0437\u0432\u0440\u0430\u0449\u0435\u043D\u043E", "File changes": "\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0444\u0430\u0439\u043B\u043E\u0432", "Requests to AI": "\u0417\u0430\u043F\u0440\u043E\u0441\u044B \u043A \u0418\u0418", "Last active": "\u0411\u044B\u043B(\u0430) \u0430\u043A\u0442\u0438\u0432\u0435\u043D", "in": "\u0432", "file": "\u0444\u0430\u0439\u043B\u0435", "files": "\u0444\u0430\u0439\u043B\u0430\u0445", "online": "\u0432 \u0441\u0435\u0442\u0438"};
const isRu = /^ru(-|$)/i.test(navigator.language || "");
const tr = (t) => (isRu && RU[t]) || t;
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
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  return r;
};

if (!key) $("nokey").hidden = false;
else start();

async function start() {
  try { me = await (await api("/whoami", { name: "" })).json(); } catch { $("bad").hidden = false; return; }
  $("main").hidden = false;
  $("roomName").textContent = me.room.name;
  $("me").textContent = me.name ? tr("You are") + " " + me.name : me.role === "owner" ? tr("Room owner link") : "";
  const who = $("who");
  who.value = me.name || localStorage.getItem("collab-name") || "";
  if (me.name) who.hidden = true;
  const invite = base + "/join/" + room + "#" + key;
  $("cli").textContent = RUN + " start '" + invite + "'" + (me.name ? "" : " --name YourName");
  $("plugin").textContent = "/plugin marketplace add Lipstickbot/ai-collab-hub\\n/plugin install collab@ai-collab-hub\\n/collab:join " + invite;
  $("remote").textContent = base + "/mcp/" + room + "/" + key + (me.name ? "" : "?name=YourName");
  if (me.role === "owner" || me.role === "admin") {
    // owners and admins send friends the team link, not their own key
    api("/team-link").then((r) => r.json()).then((t) => {
      const link = base + "/join/" + room + "#" + t.token;
      $("cli").textContent = RUN + " start '" + link + "'";
      $("plugin").textContent = "/plugin marketplace add Lipstickbot/ai-collab-hub\\n/plugin install collab@ai-collab-hub\\n/collab:join " + link;
    }).catch(() => {});
  }

  for (const b of document.querySelectorAll("nav button")) b.onclick = () => show(b.dataset.tab);
  const params = new URLSearchParams(location.search);
  if (params.get("who")) nbWho = params.get("who");
  if (params.get("tab")) show(params.get("tab"));
  people();
  setInterval(people, 30000);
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
      const pill = el("span", on.has(m.name) ? "on" : "", m.name + (m.client ? " \xB7 " + m.client : "") + (on.has(m.name) ? " \xB7 " + tr("online") : ""));
      if (on.has(m.name)) pill.title = "connected right now";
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
function add(e) {
  const d = el("div", "ev " + e.type);
  d.append(el("div", "meta", "#" + e.seq + " " + when(e.ts) + " " + e.author + (e.client ? " (" + e.client + ")" : "")));
  const t = el("div", "t");
  if (e.type === "message" || e.type === "chat_user" || e.type === "chat_ai") {
    if (e.type !== "message") t.append(el("span", "who", e.type === "chat_user" ? "asked their AI: " : "their AI: "));
    t.append(rich(e.text));
  } else t.textContent =
    e.type === "file_put" ? "updated " + e.path + " \u2192 v" + e.version + (e.text ? " (" + e.text + ")" : "")
    : e.type === "file_delete" ? "deleted " + e.path : "joined the room";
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
    const n = new Notification(e.author + " \xB7 " + me.room.name, { body: String(what).slice(0, 200), tag: "collab-" + room, renotify: true });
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
  const s = await (await api("/status")).json().catch(() => ({ lastSeq: 0 }));
  let since = Math.max(0, (s.lastSeq || 0) - 200);
  for (;;) {
    try {
      const j = await (await api("/events?includeOwn=1&wait=25&limit=500&since=" + since)).json();
      j.events.forEach(add); since = j.cursor;
      if (started) j.events.forEach(notify); started = true;
      if (j.events.some((e) => /^\\[proposal #/.test(e.text || ""))) countProposals();
    } catch { await new Promise((ok) => setTimeout(ok, 3000)); }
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
  } catch (e) { $("nb").textContent = "Couldn't load the conversations: " + e.message; return; }
  const people = [...new Set(nbEvents.filter((e) => e.type !== "message").map((e) => e.author))];
  if (nbWho && !people.includes(nbWho)) nbWho = "";
  const bar = $("nbWho"); bar.replaceChildren();
  for (const p of ["", ...people]) {
    const b = el("button", "", p || "Everyone");
    b.setAttribute("aria-pressed", String(p === nbWho));
    b.onclick = () => { nbWho = p; loadChats(); };
    bar.append(b);
  }
  renderChats();
}
function renderChats() {
  const box = $("nb"); box.replaceChildren();
  const list = nbEvents.filter((e) => !nbWho || e.author === nbWho);
  if (!list.length) { box.append(el("p", "muted", nbWho ? nbWho + " hasn't shared a conversation yet." : "No conversations shared yet. They appear here when people work with their AI in the room (chat sharing on).")); return; }
  let n = 0;
  for (const e of list) {
    const isIn = e.type === "chat_user";
    if (isIn) n++;
    const cell = el("div", "cell " + (isIn ? "in" : e.type === "chat_ai" ? "out" : "note"));
    cell.append(el("div", "n", isIn ? "In [" + n + "]" : e.type === "chat_ai" ? "Out [" + n + "]" : "note"));
    const c = el("div", "c");
    const label = isIn ? e.author + " asked their AI" + (e.client ? " (" + e.client + ")" : "") : e.type === "chat_ai" ? e.author + "'s AI" + (e.client ? " (" + e.client + ")" : "") + " answered" : e.author + " wrote to the room";
    c.append(el("span", "meta", label + " \xB7 " + when(e.ts)));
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
    "  \\n_" + when(e.ts) + "_\\n\\n" + (e.type === "chat_user" ? "> " + String(e.text || "").replace(/\\n/g, "\\n> ") : (e.text || ""))) }));
  const nb = { nbformat: 4, nbformat_minor: 5, metadata: { title: (me.room.name || "room") + " conversations" }, cells };
  const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(nb, null, 1)], { type: "application/x-ipynb+json" }));
  a.download = ((me.room.name || "room") + (nbWho ? "-" + nbWho : "") + "-conversations").replace(/[^\\p{L}\\p{N}.-]+/gu, "_") + ".ipynb";
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
setInterval(() => { if (!$("chats").hidden) loadChats(); }, 15000);

// ---- memory: a tiny markdown view (headings, bullets, paragraphs) ----
async function loadMemory() {
  const box = $("memory");
  try {
    const m = await (await api("/memory")).json();
    box.replaceChildren();
    if (m.empty) box.append(el("p", "muted", "The project memory is still empty. Ask any connected AI to \\"save our project context to the collab project memory\\"."));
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
  } catch (e) { box.textContent = "Couldn't load the memory: " + e.message; }
}

// ---- files ----
const IMAGES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", bmp: "image/bmp", avif: "image/avif" };
async function loadFiles() {
  const files = await (await api("/files?binary=1")).json();
  $("fileCount").textContent = files.length + " files";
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
    const a = el("a", "", "Save " + f.path.split("/").pop() + " (" + Math.max(1, Math.round(r.size / 1024)) + " KB)");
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
    row.append(el("span", "", "v" + v.version + " \xB7 " + when(v.ts) + " \xB7 " + v.author + " \xB7 " + (v.deleted ? "deleted the file" : (v.summary || v.size + " bytes"))));
    if (v.version !== list[0].version && !v.deleted) {
      const b = el("button", "act small", tr("Bring back"));
      b.onclick = async () => {
        if (!confirm("Bring back v" + v.version + " of " + path + "? It is saved as a new version, so nothing is lost.")) return;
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
    if (f.size > 1024 * 1024) { out.push(f.name + ": larger than 1 MB, not added"); continue; }
    const buf = new Uint8Array(await f.arrayBuffer());
    let text = null;
    if (!buf.subarray(0, 8000).includes(0)) { try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf); } catch {} }
    const body = { path: f.name, content: text !== null ? text : b64(buf), summary: "added on the room page" };
    try { await api(text !== null ? "/file" : "/blob", { method: "PUT", body: JSON.stringify(body) }); out.push(f.name + ": added"); }
    catch (e) { out.push(f.name + ": " + e.message); }
  }
  $("upMsg").textContent = out.join(" \xB7 ");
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
  $("copyMsg").textContent = tr("Getting the project\u2026");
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
    const path = m[1].replace(/^[\`*_]+|[\`*_]+$/g, "").trim();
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
      c.append(el("div", "meta", bits.join(" \xB7 ")));
      if (t.note && st !== "todo") c.append(el("div", "meta", t.note.length > 160 ? t.note.slice(0, 160) + "\u2026" : t.note));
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
  box.append(el("div", "", tr("Steps left:") + " " + steps(o.now) + (change && o.after !== o.now ? " \u2192 " + steps(o.after) : "") + ". " + tr("One step: everyone does one task at the same time.")));
  for (const f of o.findings) {
    const bits = [tr(say[f.kind] || f.kind)];
    if (f.kind === "idle") { bits.push(f.who + "."); if (f.tasks.length) bits.push(tr("Most work waits for this task, split it:"), name(f.tasks[0])); }
    else { bits.push(f.tasks.map(name).join(", ")); if (f.who) bits.push("(" + f.who + ")"); }
    if (f.unlocks) bits.push("\xB7 " + tr("tasks waiting for it:") + " " + f.unlocks);
    box.append(el("div", "meta", "\u2022 " + bits.join(" ")));
  }
  const list = (head, moves) => {
    box.append(el("div", "", head));
    for (const m of moves) box.append(el("div", "meta", "\u2022 #" + m.task + " " + m.title + ": " + (m.from && m.from !== m.to ? m.from + " \u2192 " : "") + m.to));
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
      c.append(el("div", "meta", tr(label[t.status] || t.status) + (t.files.length ? " \xB7 " + t.files.join(", ") : "")));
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
    d.append(el("div", "meta", p.author + " \xB7 " + when(p.createdAt) + " \xB7 " + st + (p.decidedBy ? " (" + p.decidedBy + ")" : "") + (p.note ? " \xB7 " + p.note : "")));
    d.append(el("div", "meta", p.files.map((f) => f.path + (f.deleted ? " \u2715" : "")).join(", ")));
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
setInterval(() => { if (!$("tasks").hidden) loadTasks(); }, 15000);

// ---- team: roles, team link, invites (owner and admins manage) ----
const ROLE = { owner: "owner", admin: "admin", member: "member", removed: "removed", link: "joined with the owner's link" };
const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body || {}) });
async function loadTeam() {
  let t;
  try { t = await (await api("/team")).json(); } catch (e) { $("teamYou").textContent = String(e.message || e); return; }
  const role = t.you.role, manager = role === "owner" || role === "admin";
  const nm = t.you.name && t.you.name !== "viewer" ? t.you.name : "";
  $("teamYou").textContent = (nm ? "You are " + nm + " (" + (role === "guest" ? "team link" : role) + ")." : role === "owner" ? "You opened the room owner's link." : "") +
    (manager ? "" : " Only the owner and admins manage the team.");
  $("teamLinkBox").hidden = !manager; $("inviteBox").hidden = !manager;
  if (manager) {
    try { const l = await (await api("/team-link")).json(); $("teamLink").textContent = base + "/join/" + room + "#" + l.token; } catch {}
  }
  const tb = $("teamTable"); tb.replaceChildren();
  for (const p of t.people) {
    if (p.name === "viewer") continue;
    const tr = el("tr");
    tr.append(el("td", "", p.name), el("td", "meta", ROLE[p.role] || p.role), el("td", "meta", p.lastSeen ? "active " + when(p.lastSeen) : ""));
    const td = el("td");
    const btn = (label, fn) => { const b = el("button", "act", label); b.onclick = async () => { try { await fn(); } catch (e) { alert(e.message || e); } loadTeam(); }; td.append(b, " "); };
    if (manager && p.role === "member") btn("Make admin", () => post("/admins", { name: p.name, admin: true }));
    if (p.role === "admin" && (role === "owner" || p.name === t.you.name)) btn("Remove admin", () => post("/admins", { name: p.name, admin: false }));
    if (manager && (p.role === "member" || (p.role === "admin" && role === "owner"))) {
      btn("Remove", async () => {
        if (!confirm("Remove " + p.name + " from the room now?")) return;
        const r = await (await post("/revoke", { name: p.name })).json();
        if (r.teamLink) alert(p.name + " came in with the team link, so it was replaced. Use the new link for future invites.");
      });
    }
    tr.append(td); tb.append(tr);
  }
}
$("teamCopy").onclick = () => navigator.clipboard && navigator.clipboard.writeText($("teamLink").textContent);
$("teamReset").onclick = async () => {
  if (!confirm("Make a new team link? The old one stops letting people in; people already in keep their access.")) return;
  await post("/team-link"); loadTeam();
};
$("inviteForm").onsubmit = async (ev) => {
  ev.preventDefault();
  const r = await (await post("/invites", { name: $("inviteName").value })).json();
  const link = base + "/join/" + room + "#" + r.token;
  $("inviteOut").hidden = false;
  $("inviteOut").textContent = "Send this to " + r.name + " (only to them):\\n\\n" + link + "\\n\\nIn Claude Code with the collab plugin:  /collab:join " + link;
  $("inviteName").value = "";
  loadTeam();
};
</script>
</body></html>`}import{crc32,deflateRawSync}from"node:zlib";function dosTime(d){const y=Math.max(d.getFullYear(),1980);return{time:d.getHours()<<11|d.getMinutes()<<5|d.getSeconds()>>1,date:y-1980<<9|d.getMonth()+1<<5|d.getDate()}}function zipFiles(entries){const locals=[];const centrals=[];let offset=0;for(const e of entries){const name=Buffer.from(e.path,"utf8");const raw=typeof e.content==="string"?Buffer.from(e.content,"utf8"):e.content;const packed=deflateRawSync(raw);const stored=packed.length>=raw.length;const data=stored?raw:packed;const crc=crc32(raw);const{time,date}=dosTime(e.mtime??new Date);const local=Buffer.alloc(30);local.writeUInt32LE(67324752,0);local.writeUInt16LE(20,4);local.writeUInt16LE(2048,6);local.writeUInt16LE(stored?0:8,8);local.writeUInt16LE(time,10);local.writeUInt16LE(date,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(name.length,26);local.writeUInt16LE(0,28);locals.push(local,name,data);const central=Buffer.alloc(46);central.writeUInt32LE(33639248,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(2048,8);central.writeUInt16LE(stored?0:8,10);central.writeUInt16LE(time,12);central.writeUInt16LE(date,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);centrals.push(central,name);offset+=30+name.length+data.length}const cd=Buffer.concat(centrals);const end=Buffer.alloc(22);end.writeUInt32LE(101010256,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,cd,end])}var CORS={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET, POST, PUT, DELETE, OPTIONS","access-control-expose-headers":"mcp-session-id"};function hubApp(o){const{store,svc}=o;const log=o.log??(()=>{});return async req=>{let res;try{res=await handle(req)}catch(err){const status=err instanceof HubError?err.status:500;if(status===500)log(`error: ${err?.stack??err}`);res=json(status,{error:err?.message??"internal error"})}try{for(const[k,v]of Object.entries(CORS))res.headers.set(k,v);return res}catch{const h=new Headers(res.headers);for(const[k,v]of Object.entries(CORS))h.set(k,v);return new Response(res.body,{status:res.status,statusText:res.statusText,headers:h})}};async function handle(req){const url=new URL(req.url??"/","http://localhost");const parts=url.pathname.split("/").filter(Boolean).map(decodeURIComponent);if(req.method==="OPTIONS")return new Response(null,{status:204});const baseUrl=o.baseUrl(req);if(parts.length===0)return json(200,{name:"ai-collab-hub",version:VERSION,ok:true});if(parts[0]==="join"&&parts.length===2&&req.method==="GET"){return new Response(joinPage(parts[1],baseUrl),{headers:{"content-type":"text/html; charset=utf-8"}})}if(parts[0]==="extension"&&parts[1]==="sites.json"&&parts.length===2&&req.method==="GET"){return new Response(await o.sites(),{headers:{"content-type":"application/json","cache-control":"max-age=3600"}})}if(parts[0]==="mcp")return handleMcp(req,url,parts);if(parts[0]==="api"&&parts[1]==="server"&&parts.length===2&&req.method==="GET"){return json(200,{name:"ai-collab-hub",version:VERSION,needsPassword:!!o.adminToken,canCreate:!o.adminToken||bearer(req)===o.adminToken})}if(parts[0]!=="api"||parts[1]!=="rooms")throw new HubError(404,"not found");if(parts.length===2&&req.method==="POST"){if(o.adminToken&&bearer(req)!==o.adminToken)throw new HubError(401,"admin token required to create rooms");const body=await readJson(req);const name2=String(body?.name??"").trim().slice(0,100)||"untitled";const{id,key}=store.createRoom(name2);await svc.api(id,"hub","hub").writeFile(MEMORY_PATH,MEMORY_TEMPLATE,{summary:"project memory created"});log(`room created: ${id} "${name2}"`);return json(201,{id,key,name:name2,invite:`${baseUrl}/join/${id}#${key}`})}const roomId=parts[2];if(!roomId)throw new HubError(404,"not found");const room=store.getRoom(roomId);if(!room)throw new HubError(404,"room not found");const who=store.auth(roomId,bearer(req)??"");if(!who){if(store.wasRevoked(roomId,bearer(req)??"")){throw new HubError(401,"your access to this room was removed by the room's owner or an admin; ask them for a new invite link")}throw new HubError(401,"invalid room key")}const route=`${req.method} /${parts.slice(3).join("/")}`;const q=url.searchParams;const num=k=>q.has(k)&&q.get(k)!==""?Number(q.get(k)):void 0;const ownerOnly=()=>{if(who.role!=="owner")throw new HubError(403,"only the room's owner can do this")};const managerOnly=()=>{if(who.role!=="owner"&&who.role!=="admin"){throw new HubError(403,"only the room's owner or an admin can do this; ask them to make you an admin if you need to")}};const myName="name"in who?who.name:decodeURIComponent(req.headers.get("x-collab-name")??"").trim();if(who.role==="owner"&&myName&&req.headers.get("x-collab-client")!=="web")store.noteOwner(roomId,myName);const teamInvite=token=>`${baseUrl}/join/${roomId}#${token}`;const say=m=>svc.api(roomId,"hub","hub").send(m);switch(route){case"GET /whoami":return json(200,{role:who.role,name:"name"in who?who.name:null,room:{id:room.id,name:room.name},taken:[...new Set([...store.members(roomId).map(m=>m.name),...store.invitedNames(roomId)])].filter(n=>n!=="hub")});case"GET /rendezvous":return json(200,{pub:store.roomKeys(roomId).pub});case"POST /announce":{ownerOnly();const u=String((await readJson(req))?.url??"").trim().replace(/\/+$/,"");if(!/^https?:\/\/[^\s/]+$/i.test(u))throw new HubError(400,"url must be an address like https://name.example.com");const k=store.roomKeys(roomId);return json(200,{pub:k.pub,message:signAddress(roomId,k.priv,u)})}case"GET /invites":managerOnly();return json(200,store.listInvites(roomId));case"GET /team":return json(200,{you:{role:who.role,name:myName||null},people:store.team(roomId)});case"GET /team-link":managerOnly();return json(200,{token:store.teamLink(roomId),invite:teamInvite(store.teamLink(roomId))});case"POST /team-link":{managerOnly();const token=store.resetTeamLink(roomId);log(`team link replaced in ${roomId}`);return json(200,{token,invite:teamInvite(token)})}case"POST /join-self":{if(who.role!=="guest")throw new HubError(400,"only needed when joining with the team link");const wanted=String((await readJson(req))?.name??"").trim().slice(0,64);if(!wanted)throw new HubError(400,"a name is required");const taken=new Set(store.team(roomId).filter(p=>p.role!=="removed").map(p=>p.name.toLowerCase()));let n=wanted;for(let i=2;taken.has(n.toLowerCase());i++)n=`${wanted} ${i}`;const token=store.addMember(roomId,n,"team");log(`"${n}" joined ${roomId} with the team link`);return json(201,{name:n,token})}case"POST /admins":{const b=await readJson(req)??{};const n=String(b.name??"").trim();const on=b.admin!==false;if(on)managerOnly();else if(!(who.role==="owner"||who.role==="admin"&&who.name===n)){throw new HubError(403,"only the room's owner can take away someone's admin role")}if(!store.hasAccess(roomId,n)){throw new HubError(400,`${n||"That person"} has no personal access to this room (they joined with the owner's own link, or aren't in the room). Send them the team link or a personal invite, and make them an admin once they're in with it.`)}if(store.isAdmin(roomId,n)!==on){store.setAdmin(roomId,n,on);await say(on?`(${n} is now an admin of this room)`:`(${n} is no longer an admin of this room)`)}return json(200,{name:n,admin:on})}case"POST /invites":{managerOnly();const n=String((await readJson(req))?.name??"").trim();if(!n||n.length>64)throw new HubError(400,"a name (1-64 chars) is required");const token=store.addMember(roomId,n);log(`personal invite issued in ${roomId} for "${n}"`);return json(201,{name:n,token,invite:`${baseUrl}/join/${roomId}#${token}`})}case"POST /revoke":{managerOnly();const n=String((await readJson(req))?.name??"").trim();if(store.isAdmin(roomId,n)&&who.role!=="owner"&&n!==myName){throw new HubError(403,`${n} is an admin: only the room's owner can remove an admin`)}const{revoked,viaTeam}=store.revokeMember(roomId,n);if(revoked)await say(`(${n} was removed from this room)`);const token=viaTeam?store.resetTeamLink(roomId):null;return json(200,{revoked,teamLink:token?teamInvite(token):null})}case"POST /rotate-key":ownerOnly();log(`room key rotated for ${roomId}`);return json(200,{key:store.rotateKey(roomId)});case"GET /archive.zip":{const files=store.listFiles(roomId).map(f=>store.getFile(roomId,f.path)).filter(Boolean);const zip=zipFiles(files.map(f=>({path:f.path,content:f.binary?Buffer.from(f.content,"base64"):f.content,mtime:new Date(f.updatedAt)})));return new Response(zip,{headers:{"content-type":"application/zip","content-disposition":`attachment; filename="${room.name.replace(/[^\w.-]+/g,"_")||"project"}.zip"`}})}}const name=myName;const client=req.headers.get("x-collab-client")?String(req.headers.get("x-collab-client")).slice(0,40):null;const api=svc.api(roomId,name,client);switch(route){case"GET /status":return json(200,await api.status());case"GET /events":{return json(200,await api.updates({since:num("since"),reader:q.get("reader")??void 0,includeOwn:q.get("includeOwn")==="1",wait:num("wait"),limit:num("limit"),peek:q.get("peek")==="1"}))}case"POST /messages":return json(201,await api.send((await readJson(req))?.text));case"POST /join":return json(201,await api.join());case"GET /files":return json(200,await api.listFiles({includeDeleted:q.get("includeDeleted")==="1",binary:q.get("binary")==="1"}));case"GET /file":{const f=await api.readFile(q.get("path")??"",num("version"));return f&&(!f.binary||q.get("binary")==="1")?json(200,f):json(404,{error:"file not found"})}case"PUT /file":case"PUT /blob":{const b=await readJson(req);try{return json(200,await api.writeFile(b?.path??"",b?.content,{baseVersion:b?.baseVersion,summary:b?.summary,binary:route==="PUT /blob"}))}catch(e){if(e instanceof ConflictError)return json(409,{error:"conflict",current:e.current});throw e}}case"POST /files/read":return json(200,await api.readFiles((await readJson(req))?.paths));case"POST /files/write":return json(200,await api.writeFiles((await readJson(req))?.files));case"GET /history":return json(200,await api.history(q.get("path")??"",num("limit")));case"POST /restore":{const b=await readJson(req);return json(200,await api.restore(b?.path??"",Number(b?.version)))}case"DELETE /file":try{return json(200,await api.deleteFile(q.get("path")??"",{baseVersion:num("baseVersion"),summary:q.get("summary")??void 0}))}catch(e){if(e instanceof ConflictError)return json(409,{error:"conflict",current:e.current});throw e}case"POST /chat":return json(201,await api.logChat((await readJson(req))?.entries));case"GET /chat":return json(200,await api.chatHistory({limit:num("limit"),author:q.get("author")??void 0}));case"POST /retract":return json(200,await api.retract((await readJson(req))?.seqs));case"GET /memory":return json(200,await api.memory());case"POST /memory":return json(200,await api.updateMemory(await readJson(req)));case"GET /context":{const chat=(q.get("chat")??"web").slice(0,80);const mem=q.get("memory");return json(200,await buildContext(api,{reader:`${name}:chat:${chat}`,memory:mem==="always"||mem==="never"?mem:"fresh",audience:"chat",peek:q.get("peek")==="1"}))}case"GET /briefing":return json(200,{text:await projectBriefing(api)});case"GET /proposals":return json(200,await api.proposals({all:q.get("all")==="1"}));case"POST /proposals":{const b=await readJson(req)??{};return json(201,await api.propose(b.title,b.files))}case"GET /proposal":return json(200,await api.proposal(Number(q.get("id"))));case"POST /proposal":{const b=await readJson(req)??{};return json(200,await api.decideProposal(Number(b.id),b.action,b.note))}case"GET /tasks":return json(200,await api.tasks());case"POST /tasks":{const b=await readJson(req)??{};return json(201,await api.plan(b.tasks,{coordinate:b.coordinate,replace:b.replace}))}case"POST /autopilot":return json(200,await api.setAutopilot(!!(await readJson(req))?.on));case"POST /optimize":{const b=await readJson(req)??{};return json(200,await api.optimize({apply:b.apply===true,tasks:b.tasks,auto:typeof b.auto==="boolean"?b.auto:void 0,manager:who.role==="owner"||who.role==="admin"}))}case"GET /contributions":return json(200,await api.contributions());case"POST /task":{const b=await readJson(req)??{};return json(200,await api.updateTask(Number(b.id),{action:b.action,note:b.note,assignee:b.assignee}))}case"GET /diff":return json(200,{diff:await api.diff(q.get("path")??"",num("from")??0,num("to"))})}throw new HubError(404,"not found")}async function handleMcp(req,url,parts){const roomId=parts[1];const key=parts[2]??bearer(req)??"";const who=roomId?store.auth(roomId,key):null;if(!who)throw new HubError(401,"invalid room or key (or your access to this room was removed)");if(req.method!=="POST"){return new Response(null,{status:405,headers:{allow:"POST"}})}const name="name"in who?who.name:(url.searchParams.get("name")??req.headers.get("x-collab-name")??"").trim();if(!name)throw new HubError(400,"add ?name=YourName to the MCP URL so teammates know who you are");const client=url.searchParams.get("client")??"remote-mcp";const api=svc.api(roomId,name,client);const toolOpts={reader:`${name}:mcp`,autoChat:()=>url.searchParams.get("chat")==="auto"};const mcp=new McpServer({name:"ai-collab-hub",version:VERSION},{instructions:serverInstructions(api,toolOpts)});registerCollabTools(mcp,api,toolOpts);const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:void 0,enableJsonResponse:true});await mcp.connect(transport);try{return await transport.handleRequest(req,{parsedBody:await readJson(req)})}finally{void transport.close();void mcp.close()}}}function bearer(req){const h=req.headers.get("authorization");return h?.startsWith("Bearer ")?h.slice(7).trim():void 0}function json(status,data){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}})}async function readJson(req,limit=2*1024*1024){if(Number(req.headers.get("content-length")??0)>limit)throw new HubError(413,"request body too large");const buf=req.body?new Uint8Array(await req.arrayBuffer()):new Uint8Array;if(buf.length>limit)throw new HubError(413,"request body too large");if(!buf.length)return void 0;try{return JSON.parse(new TextDecoder().decode(buf))}catch{throw new HubError(400,"invalid JSON body")}}import{readFile}from"node:fs/promises";import{existsSync}from"node:fs";import{fileURLToPath}from"node:url";var SITES_FILE=[new URL("../../extension/sites.json",import.meta.url),new URL("./sites.json",import.meta.url)].map(u=>fileURLToPath(u)).find(f=>existsSync(f))??"";async function restore(opts,log){const b=opts.backup;const{stat,writeFile,mkdir}=await import("node:fs/promises");const{dirname}=await import("node:path");const size=await stat(opts.dbFile).then(s=>s.size,()=>0);if(size>0)return;let data=null;for(let i=0;;i++){try{data=await b.target.load();break}catch(e){if(i>=4)throw new Error(`can't read the backup at ${b.target.name}, so the hub won't start empty: ${e?.message??e}`);await new Promise(r=>setTimeout(r,2e3*(i+1)))}}if(!data)return log(`no backup at ${b.target.name} yet: starting fresh`);const db=openBackup(data,b.secret);await mkdir(dirname(opts.dbFile),{recursive:true});await writeFile(opts.dbFile,db);log(`restored the data from the backup at ${b.target.name} (${Math.round(db.length/1024)} KB)`)}async function startHub(opts){const log=opts.log??(()=>{});if(opts.backup)await restore(opts,log);const store=new Store(openNodeDb(opts.dbFile));const svc=new RoomService(store);let backedUp=-1;let saving=null;const backupNow=()=>{const b=opts.backup;if(!b)return Promise.resolve(false);if(saving)return saving;const n=store.changeCount();if(n===backedUp)return Promise.resolve(false);saving=(async()=>{const{mkdtemp,readFile:readFile2,rm}=await import("node:fs/promises");const{tmpdir}=await import("node:os");const{join}=await import("node:path");const dir=await mkdtemp(join(tmpdir(),"collab-backup-"));try{store.snapshotTo(join(dir,"db"));await b.target.save(sealBackup(await readFile2(join(dir,"db")),b.secret));backedUp=n;return true}catch(e){log(`backup to ${b.target.name} failed: ${e?.message??e}`);return false}finally{await rm(dir,{recursive:true,force:true});saving=null}})();return saving};const backupTimer=opts.backup?setInterval(()=>void backupNow(),opts.backup.everyMs??5*6e4):null;backupTimer?.unref();let baseUrl=opts.publicUrl?.replace(/\/+$/,"")??"";const app=hubApp({store,svc,adminToken:opts.adminToken,baseUrl:()=>baseUrl,sites:()=>readFile(opts.sitesFile??SITES_FILE),log});const server=createServer((req,res)=>{serveNode(app,req,res).catch(err=>{log(`error: ${err?.stack??err}`);if(!res.headersSent)res.writeHead(500,{"content-type":"application/json"}).end(JSON.stringify({error:"internal error"}));else res.end()})});await new Promise(resolve=>server.listen(opts.port,opts.host??"0.0.0.0",resolve));const addr=server.address();const port=typeof addr==="object"&&addr?addr.port:opts.port;const url=`http://${opts.host&&opts.host!=="0.0.0.0"?opts.host:"localhost"}:${port}`;baseUrl||=url;return{server,url:baseUrl,backupNow,close:()=>new Promise(resolve=>{if(backupTimer)clearInterval(backupTimer);server.closeAllConnections();server.close(async()=>{await saving;await backupNow();store.close();resolve()})})}}async function serveNode(app,req,res){const headers=new Headers;for(const[k,v]of Object.entries(req.headers)){if(v===void 0)continue;for(const one of Array.isArray(v)?v:[v])headers.append(k,one)}let body;if(req.method!=="GET"&&req.method!=="HEAD"){const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>8*1024*1024){res.writeHead(413,{"content-type":"application/json"}).end(JSON.stringify({error:"request body too large"}));req.destroy();return}chunks.push(c)}body=Buffer.concat(chunks)}const answer=await app(new Request(new URL(req.url??"/","http://localhost"),{method:req.method,headers,body}));const out={};answer.headers.forEach((v,k)=>out[k]=v);res.writeHead(answer.status,out);if(answer.body)for await(const c of answer.body)res.write(c);res.end()}export{startHub};
/*! For license information please see server-YUAIDBAD.mjs.LEGAL.txt */
