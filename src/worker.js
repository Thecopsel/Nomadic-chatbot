import { answerFor } from './answers.js';
import {friendlyText} from './text-format.js';
import {incomingComments,publicReply,NOT_DELIVERED} from './comments.js';
import {pageStatus,permissionReport} from './setup.js';
import { adminRoute, knowledgeCall } from './admin.js';
export { KnowledgeBase } from './admin.js';
export { MediaAsset } from './media.js';
const encoder = new TextEncoder();
const MAX_BODY = 1024 * 1024;
export async function validSignature(raw, header, secret) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/i.test(header ?? '')) return false;
  const bytes = Uint8Array.from(header.slice(7).match(/../g), pair => parseInt(pair,16));
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['verify']);
  return crypto.subtle.verify('HMAC',key,bytes,raw);
}
export function incomingMessages(body, pageId) {
  if (body?.object !== 'page' || !Array.isArray(body.entry)) return [];
  const result = [];
  for (const entry of body.entry) {
    if (String(entry.id) !== pageId || !Array.isArray(entry.messaging)) continue;
    for (const incoming of entry.messaging) {
      // A menu tap arrives as a postback; its payload is the phrase a customer would type.
      const tap=incoming?.postback,event=tap&&typeof tap.payload==='string'?{...incoming,timestamp:Number(incoming.timestamp),message:{mid:tap.mid??`postback:${incoming.sender?.id}:${incoming.timestamp}`,text:tap.payload}}:incoming;
      const images=Array.isArray(event?.message?.attachments)?event.message.attachments.filter(a=>a?.type==='image'&&typeof a?.payload?.url==='string'&&a.payload.url.length<=8192).slice(0,10).map(a=>a.payload.url):[];
      if (event?.message?.is_echo || (typeof event?.message?.text !== 'string'&&!images.length) ||
          typeof event.message.mid !== 'string' || !/^\d+$/.test(event?.sender?.id ?? '') ||
          String(event?.recipient?.id) !== pageId || !Number.isFinite(event.timestamp)) continue;
      const age = Date.now() - event.timestamp;
      if (age < -300000 || age > 23 * 60 * 60 * 1000) continue;
      result.push({mid:event.message.mid, sender:event.sender.id, text:(typeof event.message.text==='string'?event.message.text:'').slice(0,4000), timestamp:event.timestamp,...(images.length?{images}:{})});
    }
  }
  return result;
}
// Meta labels messages a person sends from the Page inbox with this app ID (message_echoes reference). The second is a longer variant of the same ID, accepted in case the reference has a typo.
const PAGE_INBOX_APP_IDS=['26390203743090','263902037430900'];
export function humanReplies(body,pageId){
  if(body?.object!=='page'||!Array.isArray(body.entry))return [];
  const latest=new Map(body.entry.filter(e=>String(e.id)===pageId&&Array.isArray(e.messaging)).flatMap(e=>e.messaging)
    .filter(e=>e?.message?.is_echo&&PAGE_INBOX_APP_IDS.includes(String(e.message.app_id))&&String(e?.sender?.id)===pageId&&/^\d+$/.test(e?.recipient?.id??'')&&Date.now()-e.timestamp<3600000)
    .map(e=>[e.recipient.id,e.timestamp]));
  return [...latest].map(([customer,timestamp])=>({customer,timestamp}));
}
// Tapping a button sends its title back as ordinary message text.
const quickReply=button=>button.phone?{content_type:'user_phone_number'}:{content_type:'text',title:button.title.slice(0,20),payload:button.title.slice(0,20)};
export function outgoingParts(reply){
 let remaining=friendlyText(reply.text??'');const parts=[];
 // Photos first, so the text and its buttons stay at the bottom of the chat.
 if(reply.cards?.length)parts.push({optional:true,attachment:{type:'template',payload:{template_type:'generic',image_aspect_ratio:'square',elements:reply.cards.slice(0,10).map(c=>({title:c.title.slice(0,80),subtitle:c.subtitle.slice(0,80),image_url:c.imageUrl}))}}});
 while(remaining.length){let end=Math.min(1800,remaining.length);if(end<remaining.length){const boundary=Math.max(remaining.lastIndexOf('\n',end),remaining.lastIndexOf(' ',end));if(boundary>500)end=boundary;const char=remaining.charCodeAt(end-1);if(char>=0xD800&&char<=0xDBFF)end--;}
  parts.push({text:remaining.slice(0,end)});remaining=remaining.slice(end).trimStart();
 }
 if(reply.quickReplies?.length&&parts.length&&!reply.fileUrl&&!reply.imageUrl)parts.at(-1).quick_replies=reply.quickReplies.slice(0,13).map(quickReply);
 if(reply.fileUrl)parts.push({attachment:{type:'file',payload:{url:reply.fileUrl,is_reusable:true}}});
 if(reply.imageUrl)parts.push({attachment:{type:'image',payload:{url:reply.imageUrl,is_reusable:true}}});
 return parts;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if(url.pathname.startsWith('/backup/')&&request.method==='GET'){
      const match=url.pathname.match(/^\/backup\/([a-f0-9]{64})\.json$/);if(!match||!env.KNOWLEDGE)return new Response('Not found',{status:404});
      return env.KNOWLEDGE.get(env.KNOWLEDGE.idFromName(String(env.META_PAGE_ID))).fetch('https://knowledge/internal',{method:'POST',body:JSON.stringify({action:'backup-download',token:match[1]})});
    }
    if(url.pathname.startsWith('/media/')&&['GET','HEAD'].includes(request.method)){
      const id=url.pathname.slice(7);if(!/^[a-f0-9]{64}$/.test(id)||!env.MEDIA)return new Response('Not found',{status:404});
      return env.MEDIA.get(env.MEDIA.idFromName(id)).fetch('https://media/read',{method:request.method});
    }
    if (url.pathname.startsWith('/admin/')) {
      try { return await adminRoute(request,env); } catch { console.error('admin.request_failed'); return new Response('Админ үйлчилгээ түр боломжгүй байна.',{status:503,headers:{'Cache-Control':'no-store'}}); }
    }
    if (url.pathname === '/health' && request.method === 'GET') {
      let formatVersion='pending';
      try{if(env.KNOWLEDGE)formatVersion=(await knowledgeCall(env,'format-status')).version??'pending';}catch{}
      return Response.json({ok:true,service:'nomadic-chatbot',revision:'talk-20261222-4',textFormatting:formatVersion,botEnabled:env.BOT_ENABLED === 'true',adminMode:env.ADMIN_AUTH_MODE==='psid'?'psid':'facebook',configured:{verifyToken:!!env.META_VERIFY_TOKEN,appSecret:!!env.META_APP_SECRET,pageToken:!!env.META_PAGE_ACCESS_TOKEN,pageId:/^\d+$/.test(env.META_PAGE_ID ?? ''),inbox:!!env.INBOX,knowledge:!!env.KNOWLEDGE,media:!!env.MEDIA,adminLogin:!!env.META_APP_ID&&!!env.PUBLIC_ORIGIN}});
    }
    if (url.pathname !== '/webhook') return new Response('Not found', {status:404});
    if (request.method === 'GET') {
      if (!env.META_VERIFY_TOKEN) return new Response('Not configured',{status:503});
      const challenge = url.searchParams.get('hub.challenge');
      if (url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.META_VERIFY_TOKEN && challenge) return new Response(challenge);
      return new Response('Forbidden',{status:403});
    }
    if (request.method !== 'POST') return new Response('Method not allowed',{status:405,headers:{Allow:'GET, POST'}});
    if (!env.META_APP_SECRET || !env.META_PAGE_ID || !env.INBOX) { console.error('webhook.missing_configuration'); return new Response('Not configured',{status:503}); }
    if (Number(request.headers.get('content-length')) > MAX_BODY) return new Response('Too large',{status:413});
    const reader = request.body?.getReader();
    if (!reader) return new Response('Bad request',{status:400});
    const chunks = []; let length = 0;
    while (true) {
      const {value,done} = await reader.read(); if (done) break;
      length += value.length;
      if (length > MAX_BODY) { await reader.cancel(); return new Response('Too large',{status:413}); }
      chunks.push(value);
    }
    const raw = new Uint8Array(length); let offset = 0;
    for (const chunk of chunks) {raw.set(chunk,offset);offset+=chunk.length;}
    if (!await validSignature(raw,request.headers.get('x-hub-signature-256'),env.META_APP_SECRET)) { console.error('webhook.invalid_signature'); return new Response('Forbidden',{status:403}); }
    let body; try {body=JSON.parse(new TextDecoder().decode(raw));} catch {return new Response('Bad JSON',{status:400});}
    if (body?.object !== 'page') return new Response('Not found',{status:404});
    if (env.BOT_ENABLED !== 'true') { console.log('webhook.bot_disabled'); return new Response('EVENT_RECEIVED'); }
    if (!env.META_PAGE_ACCESS_TOKEN) { console.error('webhook.missing_page_token'); return new Response('Not configured',{status:503}); }
    try {
      const events = incomingMessages(body, String(env.META_PAGE_ID));
      const comments = incomingComments(body, String(env.META_PAGE_ID));
      console.log('webhook.accepted', JSON.stringify({entries:Array.isArray(body.entry)?body.entry.length:0,pageMatched:Array.isArray(body.entry)&&body.entry.some(e=>String(e.id)===String(env.META_PAGE_ID)),textMessages:events.length,comments:comments.length}));
      if(env.KNOWLEDGE)for(const reply of humanReplies(body,String(env.META_PAGE_ID)))await knowledgeCall(env,'human-reply',reply);
      for (const event of [...events,...comments]) {
        const id = env.INBOX.idFromName(`${env.META_PAGE_ID}:${event.mid}`);
        const response = await env.INBOX.get(id).fetch('https://inbox/accept',{method:'POST',body:JSON.stringify(event)});
        if (!response.ok) throw new Error('Inbox rejected event');
      }
    } catch {console.error('webhook.inbox_failure');return new Response('Please retry',{status:503});}
    return new Response('EVENT_RECEIVED');
  }
};
// One durable object per message. Persist before acknowledging Meta; alarms retry delivery.
export class MessageInbox {
  constructor(state,env) {this.state=state;this.env=env;}
  async fetch(request) {
    const event = await request.json();
    await this.state.storage.transaction(async txn => {
      if (await txn.get('job')) return;
      await txn.put('job',{event,attempt:0,status:'pending'});
      await txn.setAlarm(Date.now()+100);
    });
    return new Response('stored');
  }
  async alarm() {
    const job=await this.state.storage.get('job');
    if (!job) return;
    if (job.status !== 'pending') {await this.state.storage.deleteAll();return;}
    if (Date.now()-job.event.timestamp > (job.event.commentId?7*24:23)*60*60*1000 || this.env.BOT_ENABLED !== 'true') return this.finish('expired');
    try {
      if (!job.reply) {
        job.reply = this.env.KNOWLEDGE ? await knowledgeCall(this.env,job.event.commentId?'comment-reply':'reply',{event:job.event}) : {text:job.event.commentId?'':answerFor(job.event.text)};
        await this.state.storage.put('job',job);
      }
      // Old queued jobs may contain a string reply. New jobs can contain text + image.
      const reply=typeof job.reply==='string'?{text:job.reply}:job.reply;
      const parts=outgoingParts(reply);
      for(let i=job.sentParts??0;i<parts.length;i++){
        const {optional,...message}=parts[i];
        const response=await this.send(job.event.commentId?{comment_id:job.event.commentId}:{id:job.event.sender},message);
        if(response.ok){job.sentParts=i+1;await this.state.storage.put('job',job);continue;}
        let details;try{details=await response.json();}catch{}
        console.error('messenger.delivery_failed',JSON.stringify({httpStatus:response.status,part:i,code:Number.isInteger(details?.error?.code)?details.error.code:null,subcode:Number.isInteger(details?.error?.error_subcode)?details.error.error_subcode:null,message:String(details?.error?.message??'').slice(0,300)}));
        if(response.status===400||response.status===401||response.status===403)console.error('messenger.token_check',await permissionReport(this.env));
        // A rejected photo card must not cost the customer the text answer.
        if(optional&&response.status<500){job.sentParts=i+1;continue;}
        if(response.status>=400&&response.status<500&&![408,429].includes(response.status)){await this.notify(job);if(job.event.commentId)await this.replyPublicly(job.event.commentId,NOT_DELIVERED);return this.finish('failed');}
        throw new Error('Temporary delivery failure');
      }
      if(job.event.commentId){if(parts.length)console.log('comment.sent');const note=reply.publicText??(parts.length?publicReply(job.event.commentId):'');if(note)await this.replyPublicly(job.event.commentId,note);return this.finish('sent');}
      console.log('messenger.sent');await this.notify(job);return this.finish('sent');
    } catch { console.error('Messenger delivery network failure'); }
    job.attempt++;
    if (job.attempt >= 8) return this.finish('failed');
    await this.state.storage.transaction(async txn=>{
      await txn.put('job',job);
      await txn.setAlarm(Date.now()+Math.min(3600000,30000*2**job.attempt));
    });
  }
  // Best effort: Meta allows this only within 24 hours of the admin's own last message. /zahialga always has the order.
  async notify(job) {
    for(const id of job.reply?.notify?.to??[]){
      try{
        const response=await this.send({id},{text:job.reply.notify.text});
        if(!response.ok)console.error('order.notify_failed',JSON.stringify({httpStatus:response.status}));
      }catch{console.error('order.notify_failed');}
    }
  }
  // Best effort and tried once: the information itself has already been sent privately.
  async replyPublicly(commentId,message) {
    const pause=async outcome=>this.env.KNOWLEDGE?knowledgeCall(this.env,'public-pause',{outcome}):{allowed:true};
    try{
      await this.like(commentId); // Meta blocks comments and likes separately, so a pause of comments must not stop likes.
      if(!(await pause()).allowed){console.log('comment.public_reply_paused',await pageStatus(this.env));return;}
      const response=await fetch(`https://graph.facebook.com/${this.env.META_GRAPH_VERSION}/${commentId}/comments`,{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${this.env.META_PAGE_ACCESS_TOKEN}`},
        body:JSON.stringify({message}),signal:AbortSignal.timeout(15000)
      });
      if(response.ok){await pause('sent');return;}
      let details;try{details=await response.json();}catch{}
      console.error('comment.public_reply_failed',JSON.stringify({httpStatus:response.status,code:details?.error?.code??null,subcode:details?.error?.error_subcode??null,message:String(details?.error?.message??'').slice(0,300)}));
      if(details?.error?.code===368){await pause('blocked');console.log('page.status',await pageStatus(this.env));}
    }catch{console.error('comment.public_reply_failed');}
  }
  // The API lets a Page like a comment; a heart cannot be created (Comment Reactions reference: "You can't perform this operation").
  async like(commentId) {
    try{
      const response=await fetch(`https://graph.facebook.com/${this.env.META_GRAPH_VERSION}/${commentId}/likes`,{method:'POST',headers:{Authorization:`Bearer ${this.env.META_PAGE_ACCESS_TOKEN}`},signal:AbortSignal.timeout(10000)});
      if(response.ok)console.log('comment.liked');
      else{const details=await response.json().catch(()=>null);console.error('comment.like_failed',JSON.stringify({httpStatus:response.status,code:details?.error?.code??null,message:String(details?.error?.message??'').slice(0,200)}));}
    }catch{console.error('comment.like_failed');}
  }
  send(recipient,message) {
    return fetch(`https://graph.facebook.com/${this.env.META_GRAPH_VERSION}/${this.env.META_PAGE_ID}/messages`,{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${this.env.META_PAGE_ACCESS_TOKEN}`},
      body:JSON.stringify({recipient,...(recipient.comment_id?{}:{messaging_type:'RESPONSE'}),message}),
      signal:AbortSignal.timeout(15000)
    });
  }
  async finish(status) {
    await this.state.storage.transaction(async txn=>{
      await txn.put('job',{status}); // Remove recipient and message content after processing.
      await txn.setAlarm(Date.now()+7*24*60*60*1000);
    });
  }
}
