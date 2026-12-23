import {normalize} from './answers.js';
import {fold} from './language.js';
import {handleInformation} from './information.js';
import {answerConversation} from './conversation.js';
import {manageCommand,backupResponse} from './manage.js';
import {scheduleCleanup} from './maintenance.js';
import {formatText,migrateStoredText} from './text-format.js';
import {detailReply,presentReply} from './presentation.js';
import {variantTarget} from './variants.js';
import {handleOrder,pruneClosedOrders} from './orders.js';
import {recordUnanswered} from './unanswered.js';
import {commentReply,publicPause,isInterest} from './comments.js';
import {interestReply,modelCards} from './catalog.js';
import {STAFF_BUTTON,BOT_BUTTON} from './setup.js';
import {rememberTurn} from './chat-ai.js';
import {isStaffRequest} from './dialogue.js';
// The bot stays silent this long after a customer asks for staff, or after the latest staff reply.
const HUMAN_PAUSE=3*60*60*1000;
// The Page's own instant reply arrives within seconds and looks like a staff message. Nobody types that fast.
const INSTANT_REPLY=8000;
const TTL=10*60*1000;
const random=()=>crypto.randomUUID()+crypto.randomUUID();
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cookie=(name,value,age)=>`${name}=${value}; Path=/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const cookies=req=>Object.fromEntries((req.headers.get('cookie')??'').split(';').map(s=>s.trim().split('=')));
function html(content,status=200,headers={}){return new Response(`<!doctype html><html lang="mn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nomadicstep админ</title><style>body{font:18px system-ui;max-width:650px;margin:60px auto;padding:20px;line-height:1.7}button,a{font:inherit}button{padding:12px 22px;cursor:pointer}</style>${content}</html>`,{status,headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff',...headers}});}
function stub(env){return env.KNOWLEDGE.get(env.KNOWLEDGE.idFromName(String(env.META_PAGE_ID)));}
export async function knowledgeCall(env,action,data={}){const r=await stub(env).fetch('https://knowledge/internal',{method:'POST',body:JSON.stringify({action,...data})});if(!r.ok)throw new Error('Knowledge service unavailable');return r.json();}
export function parseCommand(text){
 const canonical=text.trim().replace(/[“”]/g,'"');
 if(!/^\/tohirgoo(?:\s|$)/i.test(canonical))return null;
 const match=canonical.match(/^\/tohirgoo\s+("(?:[^"\\]|\\.)*")\s+("(?:[^"\\]|\\.)*")\s*$/i);
 if(!match)throw new Error('Формат: /tohirgoo "асуулт" "хариулт"');
 let question,answer;try{question=formatText(JSON.parse(match[1]));answer=formatText(JSON.parse(match[2]));}catch{throw new Error('Хашилтаа шалгана уу. Формат: /tohirgoo "асуулт" "хариулт"');}
 if(!normalize(question)||question.length>300||!answer||answer.length>1500)throw new Error('Асуулт 1–300, хариулт 1–1500 тэмдэгт байна.');
 return {question,answer,key:normalize(question)};
}
export async function hasPageManagement(token,env){
 // A personal Facebook user token, never the Page token. Read fresh tasks for every edit.
 let after;
 for(let i=0;i<30;i++){
  const url=new URL(`https://graph.facebook.com/${env.META_GRAPH_VERSION}/me/accounts`);
  if(env.META_APP_SECRET){const proofKey=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.META_APP_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);const proof=await crypto.subtle.sign('HMAC',proofKey,new TextEncoder().encode(token));url.searchParams.set('appsecret_proof',Array.from(new Uint8Array(proof),b=>b.toString(16).padStart(2,'0')).join(''));}
  url.searchParams.set('fields','id,tasks');url.searchParams.set('limit','100');if(after)url.searchParams.set('after',after);
  const r=await fetch(url,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000)});
  if(!r.ok)return false;const data=await r.json();
  const page=data.data?.find(p=>String(p.id)===String(env.META_PAGE_ID));
  if(page)return Array.isArray(page.tasks)&&page.tasks.includes('MANAGE');
  if(!data.paging?.next||!data.paging?.cursors?.after)return false;
  after=data.paging.cursors.after;
 }
 return false;
}
export async function adminRoute(request,env){
 const url=new URL(request.url),origin=env.PUBLIC_ORIGIN;
 if(env.ADMIN_AUTH_MODE==='psid')return html('Админ тохиргоог Messenger чат дотроос ашиглана.',404);
 if(!origin||url.origin!==origin||!env.KNOWLEDGE||!env.META_APP_ID||!env.META_APP_SECRET)return html('<h1>Админ нэвтрэлт тохируулагдаагүй байна.</h1>',503);
 const jar=cookies(request);
 if(url.pathname==='/admin/login'&&request.method==='GET'){
  const result=await knowledgeCall(env,'ticket',{ticket:url.searchParams.get('ticket')});
  if(!result.sender)return html('<p>Холбоосын хугацаа дууссан. Messenger дээр /tohirgoo гэж дахин бичнэ үү.</p>',403);
  const state=random();const started=await knowledgeCall(env,'oauth-start',{ticket:url.searchParams.get('ticket'),state});
  if(!started.ok)return html('<p>Холбоосын хугацаа дууссан. Messenger дээр /tohirgoo гэж дахин бичнэ үү.</p>',403);
  return html(`<h1>Page админаар нэвтрэх</h1><p>Энэ нэвтрэлт Messenger ID <strong>${escape(result.sender)}</strong>-д мэдээллийн сан өөрчлөх эрх холбоно.</p><p>Өөрийн Messenger ID мөн эсэхийг чатад /miniiid гэж бичиж шалгаарай. Бусдын илгээсэн холбоосоор эрх бүү холбоорой.</p><form method="post" action="/admin/connect"><input type="hidden" name="state" value="${escape(state)}"><button>Facebook-ээр үргэлжлүүлэх</button></form>`,200,{'Set-Cookie':cookie('nomadic_oauth',state,600)});
 }
 if(url.pathname==='/admin/connect'&&request.method==='POST'){
  if(request.headers.get('origin')!==origin)return html('Forbidden',403);
  const form=await request.formData(),state=String(form.get('state')??'');
  if(!state||jar.nomadic_oauth!==state)return html('Forbidden',403);
  const valid=await knowledgeCall(env,'oauth-valid',{state});if(!valid.ok)return html('Хугацаа дууссан',403);
  const auth=new URL(`https://www.facebook.com/${env.META_GRAPH_VERSION}/dialog/oauth`);
  auth.searchParams.set('client_id',env.META_APP_ID);auth.searchParams.set('redirect_uri',origin+'/admin/callback');auth.searchParams.set('state',state);auth.searchParams.set('response_type','code');if(env.META_LOGIN_CONFIG_ID)auth.searchParams.set('config_id',env.META_LOGIN_CONFIG_ID);else auth.searchParams.set('scope','pages_show_list');
  return new Response(null,{status:303,headers:{Location:auth.toString(),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
 if(url.pathname==='/admin/callback'&&request.method==='GET'){
  const state=url.searchParams.get('state');
  if(!state||jar.nomadic_oauth!==state)return html('Нэвтрэлтийн баталгаажуулалт тохирсонгүй.',403);
  const valid=await knowledgeCall(env,'oauth-consume',{state});if(!valid.ok)return html('Холбоос ашиглагдсан эсвэл хугацаа дууссан.',403);
  if(url.searchParams.has('error')||!url.searchParams.get('code'))return html('Facebook нэвтрэлт цуцлагдлаа.',403);
  const params={client_id:env.META_APP_ID,client_secret:env.META_APP_SECRET,redirect_uri:origin+'/admin/callback',code:url.searchParams.get('code')};
  const r=await fetch(`https://graph.facebook.com/${env.META_GRAPH_VERSION}/oauth/access_token`,{method:'POST',body:new URLSearchParams(params),signal:AbortSignal.timeout(15000)});
  if(!r.ok)return html('Facebook нэвтрэлтийг баталгаажуулж чадсангүй. Redirect URI болон App ID-г шалгана уу.',403);
  const data=await r.json();
  if(!data.access_token||!Number.isFinite(data.expires_in)||data.expires_in<=0||!await hasPageManagement(data.access_token,env))return html('Энэ Facebook хаяг Nomadicstep Page-ийн MANAGE удирдах эрхтэй нь батлагдсангүй. Page сонголт, pages_show_list зөвшөөрөл болон бүрэн удирдах эрхээ шалгана уу.',403);
  const pending=await knowledgeCall(env,'oauth-ready',{state,token:data.access_token,expires:Date.now()+data.expires_in*1000});
  return html(`<h1>Page удирдах эрх батлагдлаа</h1><p>Messenger ID <strong>${escape(pending.sender)}</strong>-г өөрийн хаяг мөн гэж баталгаажуулна уу.</p><form method="post" action="/admin/confirm"><input type="hidden" name="state" value="${escape(state)}"><button>Өөрийн хаяг мөн, эрх холбох</button></form>`);
 }
 if(url.pathname==='/admin/confirm'&&request.method==='POST'){
  if(request.headers.get('origin')!==origin)return html('Forbidden',403);
  const form=await request.formData(),state=String(form.get('state')??'');
  if(!state||jar.nomadic_oauth!==state)return html('Forbidden',403);
  const result=await knowledgeCall(env,'oauth-confirm',{state});
  if(!result.ok)return html('Нэвтрэлтийн хугацаа дууссан.',403);
  return html('<h1>Админ эрх холбогдлоо</h1><p>Messenger рүү буцаад /tohirgoo "асуулт" "хариулт" командаа дахин илгээнэ үү.</p><p><a href="/admin/export">Чатаас нэмсэн FAQ-г JSON татах</a></p>',200,{'Set-Cookie':cookie('nomadic_admin',result.session,1800)});
 }
 if(url.pathname==='/admin/export'&&request.method==='GET'){
  const result=await knowledgeCall(env,'export',{session:jar.nomadic_admin});
  if(!result.ok)return html('Messenger дээр /tohirgoo гэж бичиж дахин нэвтэрнэ үү.',403);
  return new Response(JSON.stringify({brand:'Nomadicstep',exportedAt:new Date().toISOString(),records:result.records},null,2),{headers:{'Content-Type':'application/json;charset=utf-8','Content-Disposition':'attachment; filename="nomadicstep-chat-faq.json"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 return html('Not found',404);
}
export class KnowledgeBase {
 constructor(state,env){this.state=state;this.env=env;this.ready=typeof state.blockConcurrencyWhile==='function'?state.blockConcurrencyWhile(()=>migrateStoredText(state.storage)):migrateStoredText(state.storage);}
 async authorized(sender){
  if(this.env.ADMIN_AUTH_MODE==='psid'){
   const allowed=String(this.env.ADMIN_PSIDS??'').split(',').map(id=>id.trim()).filter(id=>/^\d+$/.test(id));
   return typeof sender==='string'&&allowed.includes(sender);
  }
  const grant=await this.state.storage.get('admin:'+sender);return !!grant&&grant.expires>Date.now()&&await hasPageManagement(grant.token,this.env);}
 /** Silences the bot for this customer and tells the administrators. */
 async handOver(event){
  const s=this.state.storage,now=Date.now();
  await s.put('human:'+event.sender,{expires:now+HUMAN_PAUSE});await scheduleCleanup(s,now+HUMAN_PAUSE);
  const admins=String(this.env.ADMIN_PSIDS??'').split(',').map(id=>id.trim()).filter(id=>/^\d+$/.test(id)&&id!==event.sender);
  return {text:'За, ажилтан энэ чатаар хариулна. Асуух зүйлээ бичээд үлдээгээрэй. Яаралтай бол 9152 0402. Одооноос автомат хариулт түр зогслоо.',quickReplies:[{title:BOT_BUTTON}],
   ...(this.env.ADMIN_AUTH_MODE==='psid'&&admins.length?{notify:{to:admins,text:'Нэг хэрэглэгч “'+STAFF_BUTTON+'” гэж хүслээ. Page inbox-оо шалгаарай.'}}:{})};
 }
 // Shows the customer that a reply is being written.
 typing(sender){
  return fetch(`https://graph.facebook.com/${this.env.META_GRAPH_VERSION}/${this.env.META_PAGE_ID}/messages`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${this.env.META_PAGE_ACCESS_TOKEN}`},body:JSON.stringify({recipient:{id:sender},sender_action:'typing_on'}),signal:AbortSignal.timeout(3000)}).catch(()=>{});
 }
 async fetch(request){
  await this.ready;
  const p=await request.json(),s=this.state.storage,now=Date.now();
  const response=value=>Response.json(value);
  if(p.action==='format-status')return response(await s.get('text-format:version'));
  if(p.action==='backup-download')return backupResponse(s,p.token);
  if(p.action==='ticket'){const ticket=await s.get('ticket:'+p.ticket);return response(ticket&&ticket.expires>now?{sender:ticket.sender}:{});}
  if(p.action==='oauth-start'){
   const ticket=await s.get('ticket:'+p.ticket);if(!ticket||ticket.expires<=now)return response({ok:false});
   // GET previews and refreshes must not consume a Messenger login ticket.
   await s.put('oauth:'+p.state,{sender:ticket.sender,ticket:p.ticket,expires:Math.min(ticket.expires,now+TTL)});await scheduleCleanup(s,now+TTL);return response({ok:true});
  }
  if(p.action.startsWith('oauth-')){
   return response(await s.transaction(async txn=>{
    const pending=await txn.get('oauth:'+p.state);if(!pending||pending.expires<=now)return {ok:false};
    if(p.action==='oauth-valid'){
     const ticket=await txn.get('ticket:'+pending.ticket);
     if(pending.consumed||!ticket||ticket.expires<=now)return {ok:false};
     pending.connected=true;await txn.put('oauth:'+p.state,pending);return {ok:true};
    }
    if(p.action==='oauth-consume'){
     const ticket=await txn.get('ticket:'+pending.ticket);
     if(pending.consumed||!pending.connected||!ticket||ticket.expires<=now||ticket.sender!==pending.sender)return {ok:false};
     pending.consumed=true;await txn.delete('ticket:'+pending.ticket);await txn.put('oauth:'+p.state,pending);return {ok:true};
    }
    if(p.action==='oauth-ready'){if(!pending.consumed||pending.token)return {ok:false};Object.assign(pending,{token:p.token,tokenExpires:p.expires});await txn.put('oauth:'+p.state,pending);return {sender:pending.sender};}
    if(p.action==='oauth-confirm'){
     if(!pending.token||pending.tokenExpires<=now)return {ok:false};
     await txn.put('admin:'+pending.sender,{token:pending.token,expires:pending.tokenExpires});
     const session=random();await txn.put('session:'+session,{sender:pending.sender,expires:now+1800000});await txn.delete('oauth:'+p.state);return {ok:true,session};
    }
    return {ok:false};
   }));
  }
  if(p.action==='export'){
   const session=await s.get('session:'+p.session);if(!session||session.expires<=now||!await this.authorized(session.sender))return response({ok:false});
   return response({ok:true,records:[...(await s.list({prefix:'faq:',limit:501})).values()]});
  }
  if(p.action==='human-reply'){
   const asked=(await s.get('asked:'+p.customer))?.at;
   if(asked&&p.timestamp-asked<INSTANT_REPLY)return response({ok:true,ignored:true});
   const paused=(await s.get('human:'+p.customer))?.expires>now;
   await s.put('human:'+p.customer,{...(paused?{}:{repliedAt:p.timestamp}),expires:now+HUMAN_PAUSE});await scheduleCleanup(s,now+HUMAN_PAUSE);return response({ok:true});
  }
  if(p.action==='comment-reply')return response(await commentReply(s,this.env,p.event,[...(await s.list({prefix:'faq:',limit:501})).entries()].map(([id,r])=>({...r,id}))));
  if(p.action==='public-pause')return response(await publicPause(s,p.outcome));
  if(p.action!=='reply')return new Response('Unknown action',{status:400});
  const event=p.event,text=(event.text??'').trim();
  await s.put('asked:'+event.sender,{at:event.timestamp,expires:now+3600000});await scheduleCleanup(s,now+3600000);
  let human=await s.get('human:'+event.sender);
  // The instant reply to this very message may have been reported first.
  if(human?.repliedAt>=event.timestamp&&human.repliedAt-event.timestamp<INSTANT_REPLY){await s.delete('human:'+event.sender);human=null;}
  if(!text.startsWith('/')&&human?.expires>now){
   // A staff member is answering in the Page inbox. Stay silent unless the customer calls the bot back.
   if(!/^(bot|bott|boto|bot ru butsah)$/.test(fold(text)))return response({text:''});
   await s.delete('human:'+event.sender);
   return response({text:'Автомат туслах буцаад ирлээ. Юу асуух вэ?'});
  }
  if(isStaffRequest(text)){
   return response(await this.handOver(event));
  }
  const detail=await detailReply(s,event);if(detail)return response(detail);
  if(/^\/(tuslamj|jagsaalt|haih|harah|ustgah|sergeeh|export|stat|bolih|shalgah|huvilbar|zahialga|asuult|tohiruulah)(?:\s|$)/i.test(text)){
   const managed=await manageCommand(s,this.env,event,await this.authorized(event.sender));if(managed)return response(managed);
  }
  if(/^\/medeelel(?:\s|$)/i.test(text)||(event.images?.length??0)>0){
   const result=await handleInformation(s,this.env,event,await this.authorized(event.sender));
   if(result){if(!text.startsWith('/'))await rememberTurn(s,event.sender,text||'(зураг илгээсэн)',result.text);return response(result);}
  }
  if(text==='/miniiid')return response({text:'Таны Messenger ID: '+event.sender});
  if(/^\/tohirgoo(?:\s|$)/i.test(text)){
   // No grant is derived from a claimed Facebook ID or Page access token.
   if(!await this.authorized(event.sender)){
    if(this.env.ADMIN_AUTH_MODE==='psid')return response({text:'Танд мэдээллийн сан өөрчлөх админ эрх байхгүй байна.'});
    if(!this.env.META_APP_ID||!this.env.PUBLIC_ORIGIN)return response({text:'Facebook админ нэвтрэлт хараахан тохируулагдаагүй байна.'});
    const ticket=random();await s.put('ticket:'+ticket,{sender:event.sender,expires:now+TTL});await scheduleCleanup(s,now+TTL);
    return response({text:'Мэдээлэл өөрчлөхийн өмнө Page админ эрхээ Facebook-ээр баталгаажуулна уу. Зөвхөн өөрийн холбоосыг ашиглаарай (10 минут хүчинтэй):\n'+this.env.PUBLIC_ORIGIN+'/admin/login?ticket='+ticket});
   }
   let command;try{command=parseCommand(text);}catch(e){return response({text:e.message});}
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(command.key))),b=>b.toString(16).padStart(2,'0')).join('');
   return response(await s.transaction(async txn=>{
    const prior=await txn.get('command:'+event.mid);if(prior)return {text:prior.text};
    const key='faq:'+hash,existing=await txn.get(key);
    if(existing&&existing.messageTimestamp>event.timestamp)return {text:'Үүнээс шинэ засвар хадгалагдсан тул хуучин командыг дахин хэрэгжүүлсэнгүй.'};
    const all=await txn.list({prefix:'faq:',limit:501});
    if(!existing&&all.size>=500)return {text:'500 FAQ-ийн хязгаарт хүрсэн. Админ экспорт хийж сангаа цэгцэлнэ үү.'};
    await txn.put(key,{question:command.question,answer:command.answer,normalized:command.key,updatedAt:new Date().toISOString(),messageTimestamp:event.timestamp});
    const result={text:`${existing?'Шинэчиллээ':'Нэмлээ'}: ${command.question}\nХариултыг хадгаллаа.`};
    await txn.put('command:'+event.mid,{...result,expires:now+2*86400000});return result;
   }));
  }
  const custom=[...(await s.list({prefix:'faq:',limit:501})).entries()].map(([id,r])=>({...r,id}));
  const records=[...(await s.list({prefix:'info:',limit:201})).entries()].map(([id,r])=>({...r,id}));
  const target=await variantTarget(s,text);
  const queryEvent=target?{...event,text:target}:event;
  const choosing=(await s.get('context:'+event.sender)),listed=choosing?.expires>now&&choosing.choices;
  const drafting=(await s.get('order-draft:'+event.sender))?.expires>now;
  if(!listed&&!drafting&&(isInterest(text)||/^zagvar une razmer$/.test(fold(text)))&&!custom.some(r=>fold(r.question)===fold(text))){
   const listing=interestReply(custom).text;await rememberTurn(s,event.sender,text,listing);
   return response({text:listing,cards:modelCards(records,custom),quickReplies:['Оффис','Балерина','Комбо','Үдээстэй','Захиалга өгөх',STAFF_BUTTON].map(title=>({title}))});
  }
  const order=target?null:await handleOrder(s,this.env,event,custom,records);
  if(order?.text)return response(order);
  const {kind,staff,...answer}=await answerConversation(s,queryEvent,custom,records,this.env,()=>this.typing(event.sender));
  if(staff)return response(await this.handOver(event));
  if(kind==='unknown'||kind==='clarify')await recordUnanswered(s,text);
  const reply=await presentReply(s,event,answer);
  await rememberTurn(s,event.sender,text,reply.text);
  return response(order?{...reply,text:reply.text+'\n\n'+order.reminder,quickReplies:order.quickReplies}:reply);
 }
 async alarm(){
  const s=this.state.storage,now=Date.now();
  // Prune ephemeral login state and expired user tokens; retain FAQ indefinitely.
  for(const prefix of ['ticket:','oauth:','session:','admin:','command:','pending-info:','info-event:','context:','manage-event:','reply-detail:','order-draft:','order-event:','human:','asked:','ai-use:','chat:','said:','post-model:','seen-photo:','miss:','comment-event:','commented:','replied:']){
   let startAfter;
   do{const rows=await s.list({prefix,limit:500,...(startAfter?{startAfter}:{})});if(!rows.size)break;for(const [key,value]of rows){if(value.expires<=now)await s.delete(key);}startAfter=rows.size===500?[...rows.keys()].at(-1):undefined;}while(startAfter);
  }
  await pruneClosedOrders(s,now);
  const backups=await s.list({prefix:'backup:',limit:1000});
  for(const [key,value] of backups)if(value.expires<=now){const token=key.slice(7);for(let i=0;i<value.count;i++)await s.delete(`backup-chunk:${token}:${i}`);await s.delete(key);}
  await scheduleCleanup(s,now+3600000);
 }
}
