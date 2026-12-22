import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KnowledgeBase} from '../src/admin.js';
import worker,{MessageInbox,humanReplies,outgoingParts} from '../src/worker.js';
import {isOrderIntent,parseSlots} from '../src/orders.js';
import {anonymize} from '../src/unanswered.js';
import {resolveMultiple} from '../src/answers.js';

function state(){
 const data=new Map();
 const storage={data,get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k),setAlarm:async()=>{},
  list:async({prefix='',limit=5000,startAfter}={})=>new Map([...data.entries()].filter(([k])=>k.startsWith(prefix)&&(!startAfter||k>startAfter)).sort(([a],[b])=>a<b?-1:1).slice(0,limit)),
  transaction:async fn=>fn(storage)};
 return {storage};
}
const env={META_PAGE_ID:'456',META_GRAPH_VERSION:'v25.0',ADMIN_AUTH_MODE:'psid',ADMIN_PSIDS:'900,901',BOT_ENABLED:'true',META_PAGE_ACCESS_TOKEN:'token'};
function chat(sender='123',s=state()){
 const kb=new KnowledgeBase(s,env);let n=0;
 const say=(text,{from=sender,mid=`${from}-${++n}`}={})=>kb.fetch(new Request('https://k',{method:'POST',body:JSON.stringify({action:'reply',event:{sender:from,text,mid,timestamp:Date.now()}})})).then(r=>r.json());
 return {s,kb,say};
}
const orders=async s=>[...(await s.storage.list({prefix:'order:'})).values()];

test('order starts from a purchase request, not from a question about buying',()=>{
 for(const q of ['Захиалга өгье','захиалъя','Балерина 38 размер авъя','37 размер улаан өнгөтэй авмаар байна','zahialga ugye','zahialya','avii'])assert(isOrderIntent(q),q);
 for(const q of ['Яаж захиалах вэ?','авч болох уу','мэдээлэл авъя','үнэ авъя','дараа авъя','буцааж авна уу','Захиалга хэд хоногт гарах вэ','Баярлалаа'])assert(!isOrderIntent(q),q);
});
test('slots read model, size, colour and phone in either script',()=>{
 assert.deepEqual(parseSlots('Балерина хар 38, 9911-2233'),{phone:'99112233',size:38,color:'хар',model:{id:'balerina',name:'Балерина загвар'}});
 assert.deepEqual(parseSlots('huh ongotei 40'),{size:40,color:'хөх'});
 assert.equal(parseSlots('+976 9911 2233').phone,'99112233');
 assert.deepEqual(parseSlots('99112233'),{phone:'99112233'});
});
test('customer completes an order step by step and administrators are notified',async()=>{
 const {s,say}=chat();
 assert.match((await say('Захиалга өгье')).text,/Ямар загвар/);
 assert.match((await say('Балерина')).text,/размер/);
 assert.match((await say('38')).text,/өнг/);
 assert.match((await say('цэцэгтэй ногоон')).text,/утас/);
 const check=await say('99112233');assert.match(check.text,/218,000₮/);assert.equal((await orders(s)).length,0);
 const done=await say('Тийм');
 assert.match(done.text,/№1 бүртгэгдлээ/);assert.match(done.text,/урьдчилгаа/);
 assert.deepEqual(done.notify.to,['900','901']);assert.match(done.notify.text,/99112233/);
 assert.equal((await orders(s))[0].status,'new');
});
test('one message can carry everything and later messages correct it',async()=>{
 const {say}=chat();
 assert.match((await say('Комбо хар 37 размер авъя 99112233')).text,/Размер: 37/);
 const r=await say('39 болгоё');assert.match(r.text,/Размер: 39/);assert.match(r.text,/Өнгө: хар/);
});
test('size outside the model range is not accepted',async()=>{
 const {say}=chat();const r=await say('Оффис 43 размер авъя');
 assert.match(r.text,/36–40/);assert.match(r.text,/Ямар размер/);
});
test('questions during an order are answered and the order is kept',async()=>{
 const {s,say}=chat();await say('Балерина авъя');
 const r=await say('Хэд хоногт хийх вэ?');assert.match(r.text,/3–7 хоног/);assert.match(r.text,/үргэлжлүүлэх/);
 assert.match((await say('38')).text,/өнг/);
 assert.match((await say('Болих')).text,/цуцаллаа/);assert.equal(s.storage.data.has('order-draft:123'),false);
 assert.equal((await orders(s)).length,0);
});
test('model chosen earlier in the chat is reused',async()=>{
 const {say}=chat();await say('Оффис загвар үнэ хэд вэ?');
 assert.match((await say('авъя')).text,/Оффис загвар\. Ямар размер/);
});
test('retried delivery returns the same order instead of a second one',async()=>{
 const {s,say}=chat();await say('Балерина хар 38 авъя 99112233');
 const first=await say('Тийм',{mid:'same'}),again=await say('Тийм',{mid:'same'});
 assert.deepEqual(first,again);assert.equal((await orders(s)).length,1);
});
test('only administrators see and close orders; closed ones expire',async()=>{
 const {s,kb,say}=chat();await say('Балерина хар 38 авъя 99112233');await say('Тийм');
 assert.doesNotMatch((await say('/zahialga')).text,/99112233/);
 assert.match((await say('/zahialga',{from:'900'})).text,/99112233/);
 assert.match((await say('/zahialga 1 bolson',{from:'900'})).text,/дууссан/);
 assert.match((await say('/zahialga',{from:'900'})).text,/алга/);
 assert.match((await say('/zahialga 1 gedeg',{from:'900'})).text,/Формат/);
 await kb.alarm();assert.equal((await orders(s)).length,1);
 const o=(await orders(s))[0];await s.storage.put('order:000001',{...o,closedAt:Date.now()-91*86400000});
 await kb.alarm();assert.equal((await orders(s)).length,0);
});
test('administrator FAQ for the exact phrase wins over the order flow',async()=>{
 const {say}=chat();await say('/tohirgoo "Захиалга өгье" "Одоогоор захиалга авахгүй."',{from:'900'});
 assert.equal((await say('Захиалга өгье')).text,'Одоогоор захиалга авахгүй.');
});
test('unanswered questions are listed without personal data and disappear once answered',async()=>{
 const {s,say}=chat();await say('Дархан руу унаанд тавих уу 99112233');await say('Дархан руу унаанд тавих уу 88112233');
 const row=[...(await s.storage.list({prefix:'miss:'})).values()][0];
 assert.equal(row.count,2);assert.doesNotMatch(JSON.stringify([...s.storage.data].filter(([k])=>k.startsWith('miss:'))),/99112233|"123"/);
 assert.match((await say('/asuult',{from:'900'})).text,/2 удаа/);assert.doesNotMatch((await say('/asuult')).text,/Дархан/);
 await say(`/tohirgoo "${row.question}" "Тийм, болно."`,{from:'900'});
 assert.match((await say('/asuult',{from:'900'})).text,/алга/);
 assert.equal(anonymize('a@b.mn https://x.mn 9911 2233'),'[холбоос] [холбоос] [дугаар]');
});
test('bot is silent after a staff reply until called back; admin commands still work',async()=>{
 const {kb,say}=chat();
 await kb.fetch(new Request('https://k',{method:'POST',body:JSON.stringify({action:'human-reply',customer:'123'})}));
 assert.deepEqual(outgoingParts(await say('Үнэ хэд вэ?')),[]);
 assert.match((await say('/zahialga',{from:'900'})).text,/алга/);
 assert.match((await say('бот')).text,/буцаад/);assert.match((await say('Үнэ хэд вэ?')).text,/186,000/);
});
test('the Page instant reply never silences the bot, a real staff reply does',async()=>{
 const {kb,say}=chat();const human=delay=>kb.fetch(new Request('https://k',{method:'POST',body:JSON.stringify({action:'human-reply',customer:'123',timestamp:Date.now()+delay})}));
 await human(1500); // reported before the bot has read the message
 assert.match((await say('Үнэ хэд вэ?')).text,/186,000/);
 await human(1500); // reported after it
 assert.match((await say('Үнэ хэд вэ?')).text,/186,000/);
 await human(60000);assert.equal((await say('Үнэ хэд вэ?')).text,'');
 await human(1000);assert.equal((await say('Үнэ хэд вэ?')).text,'');
});
test('a rejected token is explained in the log without the token itself',async()=>{
 const original=globalThis.fetch,error=console.error,logs=[];console.error=(...a)=>logs.push(a.join(' '));
 globalThis.fetch=async url=>String(url).includes('debug_token')?Response.json({data:{is_valid:true,type:'USER',app_id:'1',scopes:[]}}):Response.json({error:{message:'Bad',code:100,error_subcode:2018019}},{status:400});
 try{
  const s=state(),box=new MessageInbox(s,{...env,META_PAGE_ACCESS_TOKEN:'very-secret',META_APP_ID:'1',META_APP_SECRET:'x'});
  await s.storage.put('job',{status:'pending',attempt:0,event:{sender:'123',text:'a',mid:'m',timestamp:Date.now()},reply:{text:'Сайн уу'}});
  await box.alarm();assert.equal((await s.storage.get('job')).status,'failed');
 }finally{globalThis.fetch=original;console.error=error;}
 assert.match(logs.join('\n'),/"message":"Bad"/);assert.match(logs.join('\n'),/Page токен биш \(USER\)/);assert.doesNotMatch(logs.join('\n'),/very-secret/);
});
test('only Page inbox echoes pause the bot',()=>{
 const body=app_id=>({object:'page',entry:[{id:'456',messaging:[{sender:{id:'456'},recipient:{id:'123'},timestamp:Date.now(),message:{is_echo:true,app_id,mid:'m'}}]}]});
 assert.deepEqual(humanReplies(body(26390203743090),'456').map(r=>r.customer),['123']);
 assert.deepEqual(humanReplies(body(2278101979770823),'456'),[]);assert.deepEqual(humanReplies(body(undefined),'456'),[]);
});
test('quick replies respect Messenger limits and never follow an attachment',()=>{
 const parts=outgoingParts({text:'Сайн уу',quickReplies:[...Array.from({length:14},()=>({title:'ж'.repeat(30)})),{phone:true}]});
 assert.equal(parts[0].quick_replies.length,13);assert.equal(parts[0].quick_replies[0].title.length,20);
 assert.equal(outgoingParts({text:'a',imageUrl:'https://x/y',quickReplies:[{title:'b'}]})[0].quick_replies,undefined);
 assert.deepEqual(outgoingParts({text:'a',quickReplies:[{phone:true}]})[0].quick_replies,[{content_type:'user_phone_number'}]);
});
test('a failed administrator notice does not repeat the customer message',async()=>{
 const s=state();s.storage.deleteAll=async()=>s.storage.data.clear();
 await s.storage.put('job',{status:'pending',attempt:0,event:{sender:'123',text:'Тийм',mid:'m',timestamp:Date.now()},reply:{text:'ok',notify:{to:['900','901'],text:'Шинэ'}}});
 const original=globalThis.fetch,sent=[];
 globalThis.fetch=async(u,o)=>{const id=JSON.parse(o.body).recipient.id;sent.push(id);return new Response('{}',{status:id==='900'?400:200});};
 try{await new MessageInbox(s,env).alarm();}finally{globalThis.fetch=original;}
 assert.deepEqual(sent,['123','900','901']);assert.deepEqual(await s.storage.get('job'),{status:'sent'});
});
test('overview questions list confirmed models and yield to administrator prices',()=>{
 for(const q of ['Ямар загварууд байна?','Каталог харуулаач','Бүгд хэдэн төгрөг вэ','ymar zagvaruud bna'])assert.match(resolveMultiple(q).text,/186,000₮[\s\S]*248,000₮/,q);
 assert.match(resolveMultiple('Хамгийн хямд нь аль вэ?').text,/Оффис/);
 assert.match(resolveMultiple('42 размер байна уу?').text,/Балерина/);assert.match(resolveMultiple('45 размер байна уу?').text,/орохгүй/);
 assert.doesNotMatch(resolveMultiple('Ямар загварууд байна?',[{question:'Үнэ хэд вэ?',answer:'Шинэ үнэ 200,000₮'}]).text,/186,000/);
 assert.match(resolveMultiple('Хэдэн цагт хаадаг вэ?').text,/цаг/);
});
