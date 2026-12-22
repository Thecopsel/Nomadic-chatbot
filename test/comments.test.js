import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KnowledgeBase} from '../src/admin.js';
import {MessageInbox,incomingMessages,outgoingParts} from '../src/worker.js';
import {incomingComments,isInterest,PUBLIC_REPLIES,NOT_DELIVERED,publicReply} from '../src/comments.js';
import {pageStatus,setupMeta,WEBHOOK_FIELDS} from '../src/setup.js';
function state(){
 const data=new Map();
 const storage={data,get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k),setAlarm:async()=>{},deleteAll:async()=>data.clear(),
  list:async({prefix='',limit=5000}={})=>new Map([...data.entries()].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a<b?-1:1).slice(0,limit)),transaction:async fn=>fn(storage)};
 return {storage};
}
const env={META_PAGE_ID:'456',META_GRAPH_VERSION:'v25.0',ADMIN_AUTH_MODE:'psid',ADMIN_PSIDS:'900',BOT_ENABLED:'true',META_PAGE_ACCESS_TOKEN:'page-token',META_APP_ID:'111',META_APP_SECRET:'secret',META_VERIFY_TOKEN:'verify',PUBLIC_ORIGIN:'https://bot.test'};
const call=(kb,action,event)=>kb.fetch(new Request('https://k',{method:'POST',body:JSON.stringify({action,event})})).then(r=>r.json());
const feed=(value={})=>({object:'page',entry:[{id:'456',changes:[{field:'feed',value:{item:'comment',verb:'add',comment_id:'77_88',post_id:'456_77',from:{id:'5',name:'A'},message:'1',created_time:Math.floor(Date.now()/1000),...value}}]}]});
async function withFetch(fn,run){const original=globalThis.fetch;globalThis.fetch=fn;try{return await run();}finally{globalThis.fetch=original;}}
let n=0;const say=(kb,text,sender='123')=>call(kb,'reply',{sender,text,mid:`m${++n}`,timestamp:Date.now()});

test('new comments are read; edits, own replies and old ones are not',()=>{
 assert.equal(incomingComments(feed(),'456')[0].commentId,'77_88');
 for(const v of [{verb:'edited'},{verb:'remove'},{item:'reaction'},{from:{id:'456'}},{from:{id:'100063886036432'}},{message:PUBLIC_REPLIES[3],from:undefined},{message:NOT_DELIVERED,from:undefined},{comment_id:'a/b'},{created_time:Math.floor(Date.now()/1000)-8*86400}])assert.equal(incomingComments(feed(v),'456').length,0,JSON.stringify(v));
 assert.equal(incomingComments(feed(),'789').length,0);
});
test('a reply under a comment is read, without the name Facebook puts first',()=>{
 const reply=message=>incomingComments(feed({comment_id:'77_99',parent_id:'77_88',message}),'456')[0]?.text;
 assert.equal(reply('Soko Solongo une hed we'),'une hed we');assert.equal(reply('une hed we'),'une hed we');
 for(const q of ['Үнэ Хэд вэ','Balerina Combo hed ve','Bold Bat'])assert.equal(reply(q),q);
});
test('interest wording covers what readers write under a post',()=>{
 for(const q of ['1','1️⃣','11','+','Үнэ?','une','үнэ хэд вэ','мэдээлэл авъя','info','pm','чатаар'])assert(isInterest(q),q);
 for(const q of ['Гоё гутал байна','2','38','Сайхан','хүргэлт хэд вэ'])assert(!isInterest(q),q);
});
test('"1" gets all models; the model named in the post narrows the answer',async()=>{
 const kb=new KnowledgeBase(state(),env),e=(id,author)=>({commentId:id,postId:'456_77',author,text:'1'});
 const all=await withFetch(async()=>new Response('{}',{status:403}),()=>call(kb,'comment-reply',e('1_1','5')));
 assert.match(all.text,/186,000₮[\s\S]*248,000₮/);
 const one=await withFetch(async()=>Response.json({message:'Шинэ балерина ирлээ'}),()=>call(kb,'comment-reply',e('1_2','6')));
 assert.match(one.text,/218,000₮/);assert.match(one.text,/35–43/);assert.doesNotMatch(one.text,/186,000/);
});
test('questions are answered, praise is ignored, only an immediate repeat is skipped',async()=>{
 const s=state(),kb=new KnowledgeBase(s,env),e=(id,text)=>({commentId:id,author:'5',text});
 assert.match((await call(kb,'comment-reply',e('1_1','Хаяг хаана вэ?'))).text,/Зүүн 4 зам/);
 assert.equal((await call(kb,'comment-reply',e('1_2','Ямар гоё юм бэ'))).text,'');
 assert.notEqual((await call(kb,'comment-reply',e('1_3','1'))).text,'');
 assert.equal((await call(kb,'comment-reply',e('1_4','1'))).text,'');
 assert.notEqual((await call(kb,'comment-reply',e('1_3','1'))).text,'');
 for(const [k,v] of s.storage.data)if(k==='replied:5::interest')s.storage.data.set(k,{expires:v.expires-31000});
 assert.notEqual((await call(kb,'comment-reply',e('1_5','une hed we'))).text,'');
});
test('a 12-hour mark left by the previous version does not silence anyone',async()=>{
 const s=state(),kb=new KnowledgeBase(s,env);await s.storage.put('commented:5::interest',{expires:Date.now()+11*3600000});
 assert.match((await call(kb,'comment-reply',{commentId:'2_1',author:'5',text:'une hed we'})).text,/₮/);
});
test('the Page restriction Meta reports is put in words',async()=>{
 const said=await withFetch(async()=>Response.json({status:'restricted',restrictions:[{feature:'page_publish',description:'spam',status:'RESTRICTED',expiration_time:1763675775},{feature:'x',status:'UNRESTRICTED'}]}),()=>pageStatus(env));
 assert.match(said,/restricted.*page_publish: spam \(2025-11-21 05:56 хүртэл\)$/);
 assert.match(await withFetch(async()=>Response.json({error:{code:100}},{status:400}),()=>pageStatus(env)),/HTTP 400, код 100/);
});
test('public replies vary, and rest after Meta blocks them while private replies continue',async()=>{
 assert(new Set(Array.from({length:40},(_,i)=>publicReply('77_'+i))).size>=5);
 const kb=new KnowledgeBase(state(),env),live={...env,KNOWLEDGE:{idFromName:x=>x,get:()=>({fetch:(u,o)=>kb.fetch(new Request(u,o))})}},calls=[];
 const run=async(id,blocked)=>{const s=state();await s.storage.put('job',{status:'pending',attempt:0,event:{commentId:id,text:'1',timestamp:Date.now()},reply:{text:'Үнэ'}});
  await withFetch(async u=>{calls.push(String(u).split('/').at(-1));return blocked&&String(u).endsWith('/comments')?Response.json({error:{code:368}},{status:400}):Response.json({});},()=>new MessageInbox(s,live).alarm());};
 await run('1_1',true);await run('1_2',false);assert.deepEqual(calls,['messages','likes','comments','page_status','messages','likes','page_status']);
});
test('the answer goes to chat and a short line under the comment; a refused chat message is said honestly',async()=>{
 const kb=new KnowledgeBase(state(),env);
 const r=await call(kb,'comment-reply',{commentId:'9_1',author:'5',text:'hurgelt hed ve'});assert.match(r.text,/10,000₮/);assert(PUBLIC_REPLIES.includes(r.publicText));
 for(const refused of [false,true]){
  const s=state(),sent=[];await s.storage.put('job',{status:'pending',attempt:0,event:{commentId:'9_1',text:'x',timestamp:Date.now()},reply:r});
  await withFetch(async(u,o)=>{if(String(u).endsWith('/comments'))sent.push(JSON.parse(o.body).message);return Response.json({},{status:refused&&String(u).endsWith('/messages')?400:200});},()=>new MessageInbox(s,env).alarm());
  assert.deepEqual(sent,[refused?NOT_DELIVERED:r.publicText]);
 }
});
test('ignored comment sends nothing',async()=>{
 const s=state();await s.storage.put('job',{status:'pending',attempt:0,event:{commentId:'1_1',text:'гоё',timestamp:Date.now()},reply:{text:''}});
 await withFetch(async()=>{throw new Error('must not send');},()=>new MessageInbox(s,env).alarm());assert.equal((await s.storage.get('job')).status,'sent');
});
test('"1" in chat shows models with photos, but still selects from an open list',async()=>{
 const s=state(),kb=new KnowledgeBase(s,env);
 await s.storage.put('info:a',{title:'Хөх балерина',normalized:'хөх балерина',description:'Хөх өнгө.',imageUrl:'https://bot.test/media/a',mediaId:'a'});
 const r=await say(kb,'1');assert.match(r.text,/186,000₮/);assert.equal(r.cards.length,1);assert.equal(r.cards[0].title,'Балерина загвар');
 const parts=outgoingParts(r);assert.equal(parts[0].attachment.payload.template_type,'generic');assert(parts[1].quick_replies.length);
 await s.storage.put('context:123',{choices:['info:a'],expires:Date.now()+60000});assert.match((await say(kb,'1')).text,/Хөх өнгө/);
});
test('a rejected photo card does not block the text',async()=>{
 const s=state(),sent=[];await s.storage.put('job',{status:'pending',attempt:0,event:{sender:'1',text:'1',timestamp:Date.now()},reply:{text:'Үнэ',cards:[{title:'a',subtitle:'b',imageUrl:'https://x/y'}]}});
 await withFetch(async(u,o)=>{const b=JSON.parse(o.body);sent.push(b);return new Response('{}',{status:b.message.attachment?400:200});},()=>new MessageInbox(s,env).alarm());
 assert.equal(sent.length,2);assert.equal(sent[0].message.optional,undefined);assert.equal(sent[1].message.text,'Үнэ');
});
test('menu taps arrive as text; staff request silences the bot until it is called back',async()=>{
 const tap={object:'page',entry:[{id:'456',messaging:[{sender:{id:'123'},recipient:{id:'456'},timestamp:String(Date.now()),postback:{title:'x',payload:'Ажилтантай холбогдох',mid:'p1'}}]}]};
 const [event]=incomingMessages(tap,'456');assert.equal(event.text,'Ажилтантай холбогдох');
 const kb=new KnowledgeBase(state(),env),r=await call(kb,'reply',event);
 assert.match(r.text,/ажилтан/i);assert.deepEqual(r.notify.to,['900']);
 assert.equal((await say(kb,'Үнэ хэд вэ?')).text,'');assert.notEqual((await say(kb,'Үнэ хэд вэ?','124')).text,'');
 assert.match((await say(kb,'Бот руу буцах')).text,/буцаад/);
});
test('setup keeps fields that are already on, reports failures and is for administrators only',async()=>{
 const kb=new KnowledgeBase(state(),env),posts=[];
 assert.match((await say(kb,'/tohiruulah')).text,/админ/);
 const r=await withFetch(async(u,o)=>{
  if(o.method==='POST'){posts.push([u,JSON.parse(o.body)]);return u.includes('messenger_profile')?new Response('{"error":{"code":200}}',{status:403}):Response.json({success:true});}
  if(u.includes('debug_token'))return Response.json({data:{scopes:['pages_messaging']}});
  return Response.json({data:u.includes('subscribed_apps')?[{id:'111',subscribed_fields:['messages','leadgen']}]:[{object:'page',fields:[{name:'messages'},{name:'mention'}]}]});
 },()=>setupMeta(env));
 assert(posts[0][1].fields.includes('mention'));assert.deepEqual(posts[1][1].subscribed_fields.sort(),[...WEBHOOK_FIELDS,'leadgen'].sort());
 assert.match(r.text,/✗ Чатны цэс: HTTP 403, код 200/);assert.match(r.text,/pages_read_user_content/);assert.doesNotMatch(r.text,/secret|page-token/);
});
