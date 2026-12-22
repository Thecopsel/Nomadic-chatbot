import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {UNCONFIRMED,prepared,problemWith,shopFacts} from '../src/chat-ai.js';
import {talkReply} from '../src/talk.js';
import {CONCEPTS,understand} from '../src/talk-words.js';
import {figures} from '../src/figures.js';
const read=name=>JSON.parse(readFileSync(new URL('../data/'+name,import.meta.url)));
const {records}=read('talk-knowledge.json'),cases=read('talk-evaluation.json'),open=new Set(UNCONFIRMED.map(t=>t.id));

test('every prepared answer uses known words, topics and confirmed facts',()=>{
 assert.equal(new Set(records.map(r=>r.id)).size,records.length);
 const facts={...shopFacts(''),open:UNCONFIRMED.filter(t=>['transit','payment','offers','warranty'].includes(t.id))};
 for(const r of records){
  assert(!r.topic||open.has(r.topic),r.id);
  for(const set of r.match)for(const c of set.split(' '))assert(CONCEPTS.has(c),`${r.id}: ${c}`);
  for(const answer of r.answers){assert(answer.length<450,r.id);assert.doesNotMatch(answer,/—/);assert.equal((answer.match(/\{phone\}/g)??[]).length<2,true,r.id);}
 }
 for(const [q] of cases.answered){const said=talkReply(q,{open});assert.doesNotMatch(said.text,/[{}]|undefined|null/,q);const problem=problemWith(said.text,facts,q);assert(!problem||/^(?:length|number|unconfirmed|material)/.test(problem),`${q}: ${problem}`);}
});
test('written messages reach the right answer without AI; unclear ones are left to it',()=>{
 for(const [q,ids] of cases.answered){const r=talkReply(q,{open});assert(r?.sure,q);assert.equal(r.ids.join('+'),ids,q);}
 for(const q of cases.left)assert(!talkReply(q,{open})?.sure,q);
});
test('one word is recognised however it is typed',()=>{
 for(const q of ['хүргэлт','hurgelt','hvrgelt','hurgelttei','hurglt'])assert(understand(q).found.has('delivery'),q);
 for(const q of ['үнэ','une','vne','үнийг'])assert(understand(q).found.has('price'),q);
 assert(!understand('zaragddag').found.has('photo'));assert(!understand('бодсон').found.has('dye'));
});
test('sizes, sums and pairs are read from the message',()=>{
 assert.equal(figures('37той').size,37);assert.equal(figures('24.5 sm').size,null);assert.equal(figures('28нд бэлэн үү').size,null);
 assert.equal(figures('200 мянга').budget,200000);assert.equal(figures('123456789').budget,null);assert.equal(figures('30 хос').count,30);
 assert.match(talkReply('комбо 43 байна уу').text,/орохгүй.*Балерина/s);assert.match(talkReply('2 hos hed ve').text,/372,000₮/);
});
test('the owner’s own answer replaces the prepared one, and a new price stops old prices',()=>{
 assert.match(prepared('хүргэлттэй юу').text,/10,000₮/);
 assert.match(shopFacts('x').text,/10,000₮.*резин/);assert.doesNotMatch(shopFacts('x',[{question:'Хүргэлт хэд вэ?',answer:'Хотод 5,000₮.'}]).text,/10,000/);
 assert.doesNotMatch(prepared('hotod hurgej ogdog uu',{custom:[{question:'Хүргэлтийн үнэ хэд вэ?',answer:'Хотод 5,000₮.'}]})?.text??'',/10,000/);
 assert.equal(prepared('hurgelt hed ve',{custom:[{question:'Хүргэлтийн үнэ хэд вэ?',answer:'Хотод 5,000₮.'}]}),null);
 const custom=[{question:'Балерина загварын үнэ хэд вэ?',answer:'Шинэ үнэ 230,000₮.'}];
 assert.doesNotMatch(prepared('хямд нь аль вэ',{custom})?.text??'',/₮/);
});
test('the same question gets another wording, and the model in hand is remembered',()=>{
 const first=prepared('ugaaj boloh uu'),again=prepared('ugaaj boloh uu',{turns:[{said:'x',replied:first.text}]});assert.notEqual(first.text,again.text);
 assert.match(prepared('hed ve',{model:{id:'lace'}}).text,/248,000/);
});
import {KnowledgeBase} from '../src/admin.js';
function shop(){
 const data=new Map(),calls=[];
 const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k),setAlarm:async()=>{},list:async({prefix=''}={})=>new Map([...data].filter(([k])=>k.startsWith(prefix))),transaction:async fn=>fn(storage)};
 const AI={run:async(model,input)=>{calls.push(input);return {choices:[{message:{content:JSON.stringify({meaning:'x',staff:false,kind:'question',reply:'Кофены толбыг дарж арчаарай.'})}}]};}};
 const kb=new KnowledgeBase({storage},{META_PAGE_ID:'456',META_GRAPH_VERSION:'v25.0',ADMIN_AUTH_MODE:'psid',ADMIN_PSIDS:'900',META_PAGE_ACCESS_TOKEN:'t',AI});let n=0;
 const act=body=>kb.fetch(new Request('https://k',{method:'POST',body:JSON.stringify(body)})).then(r=>r.json());
 return {data,calls,say:text=>act({action:'reply',event:{sender:'1',text,mid:'m'+(++n),timestamp:Date.now()}}),comment:text=>act({action:'comment-reply',event:{author:'5',commentId:'c'+(++n),postId:'456_1',text,timestamp:Date.now()}})};
}
test('chat and comments answer from the shop’s knowledge; AI gets only the rest, with the nearest answer beside it',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>Response.json({});
 try{
  const {say,comment,calls,data}=shop();
  assert.match((await say('sain bnu gutal ugaaj bolohu')).text,/машинд ч угааж болно/);
  assert.match((await say('udeestei hed ve')).text,/248,000/);assert.match((await say('42 bga yu')).text,/Үдээстэй.*42/);
  const asked=await say('darhan luu yavuulah uu');assert.match(asked.text,/9152 0402/);assert.deepEqual(asked.quickReplies,[{title:'Ажилтантай холбогдох'}]);
  assert([...data.keys()].some(k=>k.startsWith('miss:')));
  const under=await comment('uutsnii ovol dulaahan uu');assert.match(under.text,/^Сайн байна уу! /);assert.match(under.publicText,/Messenger|чат/i);
  assert.equal(calls.length,0);
  await say('kofe asgachihsan naiz maani uurlachihsan yanaa');assert.equal(calls.length,1);assert.match(calls[0].messages.at(-1).content,/\[Мэдээлэл: .*Кофе/);
 }finally{globalThis.fetch=original;}
});
