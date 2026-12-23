import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KnowledgeBase} from '../src/admin.js';
import {calculations,problemWith,shopFacts} from '../src/chat-ai.js';
import {imageRequest,resting,wake} from '../src/ai.js';

function state(){
 const data=new Map();
 const storage={data,get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k),setAlarm:async()=>{},
  list:async({prefix='',limit=5000}={})=>new Map([...data.entries()].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a<b?-1:1).slice(0,limit)),transaction:async fn=>fn(storage)};
 return {storage};
}
const pick=(choice,p=.95)=>({answers:{pick:{choice,probabilities:{[choice]:p}}}});
/** read: what the first model answers; judged: what the second one chooses. */
function bot({read,judged,error}={}){
 const s=state(),calls=[];
 const AI={run:async(model,input)=>{calls.push({model,input});if(error)throw new Error(error===true?'3040: capacity':error);return model.includes('gemma')?{choices:[{message:{content:read}}]}:judged;}};
 const kb=new KnowledgeBase(s,{META_PAGE_ID:'456',META_GRAPH_VERSION:'v25.0',ADMIN_AUTH_MODE:'psid',ADMIN_PSIDS:'900',META_PAGE_ACCESS_TOKEN:'t',AI});let n=0;
 const act=body=>kb.fetch(new Request('https://k',{method:'POST',body:JSON.stringify(body)})).then(r=>r.json());
 return {s,calls,say:(text,more={})=>act({action:'reply',event:{sender:'123',text,mid:'m'+(++n),timestamp:Date.now(),...more}}),comment:(text,more={})=>act({action:'comment-reply',event:{author:'5',commentId:'c'+(++n),postId:'456_1',text,timestamp:Date.now(),...more}})};
}
const jpeg=()=>new Response(new Uint8Array([255,216,255,224,0,0]));
async function withFetch(fake,run){const original=globalThis.fetch;globalThis.fetch=fake;try{return await run();}finally{globalThis.fetch=original;}}
const photo={images:['https://scontent.fbcdn.net/a.jpg']};

const json=(reply,more={})=>JSON.stringify({meaning:'асуулт',staff:false,reply,...more});
const flat=async()=>Response.json({});
test('a free question gets the written reply, with history and without phone numbers',()=>withFetch(flat,async()=>{
 const {say,calls}=bot({read:'```json\n'+json('Ээж тань хэдэн размер өмсдөг вэ?')+'\n```'});
 assert.equal((await say('manai muur nohoi hoyr zodoldood baina 99112233')).text,'Ээж тань хэдэн размер өмсдөг вэ?');
 await say('tegeed muur mini modond garchihaad buuhgui bna');
 assert.doesNotMatch(JSON.stringify(calls),/99112233/);
 const {messages}=calls.at(-1).input;assert.equal(messages.length,4);assert.match(messages[1].content,/zodoldood/);assert.match(messages[2].content,/Ээж тань/);
}));
test('a wrong reply is rewritten once, then the stored answer is used',()=>withFetch(flat,async()=>{
 const {say,calls,s}=bot({read:json('Балерина 99,000₮.')});
 const reply=await say('manai muur nohoi hoyr zodoldood baina');
 assert.doesNotMatch(reply.text,/99,000/);assert(reply.quickReplies.some(q=>q.title==='Ажилтантай холбогдох'));assert.equal(calls.length,2);
 assert.equal([...s.storage.data.keys()].filter(k=>k.startsWith('miss:')).length,1);
 for(const config of [{read:'not json'},{error:true}])assert((await bot(config).say('manai muur nohoi hoyr zodoldood baina')).quickReplies.length);
}));
test('an unconfirmed topic offers staff and is recorded; asking for a person hands over',()=>withFetch(flat,async()=>{
 const open=bot({read:json('Дархан руу явуулах эсэхийг яг таг хэлж чадахгүй нь.')});
 assert.deepEqual((await open.say('manai suman deer negen busgui hurgelteer avah durtai yum')).quickReplies,[{title:'Ажилтантай холбогдох'}]);
 assert.equal([...open.s.storage.data.keys()].filter(k=>k.startsWith('miss:')).length,1);
 const staff=bot({read:json('За',{staff:true})});const reply=await staff.say('naad hunee duudaad ogooch dee');
 assert.match(reply.text,/ажилтан энэ чатаар/);assert.deepEqual(reply.notify.to,['900']);assert.equal((await staff.say('baina uu')).text,'');
}));
test('short confirmed questions cost no AI call; one sender and the whole shop have a daily limit',()=>withFetch(flat,async()=>{
 const known=bot({read:json('x')});for(const q of ['Үнэ хэд вэ?','balerina une','Сайн байна уу','1'])await known.say(q);assert.equal(known.calls.length,0);
 const {say,calls}=bot({read:json('За, сайн байна.')});for(let i=0;i<65;i++)await say('manai muur nohoi hoyr zodoldood baina');assert.equal(calls.length,10);
 for(let i=0;i<70;i++)await say('manai muur nohoi hoyr zodoldood baina '+'a'.repeat(i%7+3)+i,{sender:'s'+i});assert.equal(calls.length,60);
}));
test('the same first question is answered once for everyone, until the facts change',()=>withFetch(flat,async()=>{
 const {say,calls,s}=bot({read:json('Ээж тань хэдэн размер өмсдөг вэ?')});const q='manai muur nohoi hoyr zodoldood baina';
 for(const sender of ['1','2','3'])assert.match((await say(q,{sender})).text,/Ээж тань/);assert.equal(calls.length,1);
 await say(q,{sender:'3'});assert.equal(calls.length,2); // Now there is a conversation behind it.
 await s.storage.put('faq:x',{question:'Зогсоолтой юу?',answer:'Зогсоолтой.'});await say(q,{sender:'4'});assert.equal(calls.length,3);
}));
test('after the free quota ends AI is not called again until it is renewed',()=>withFetch(flat,async()=>{
 const b=bot({error:'4006: you have used up your daily free allocation'});
 try{for(const i of [1,2,3]){const r=await b.say('manai muur nohoi hoyr zodoldood baina',{sender:'s'+i});assert(r.quickReplies.length);}assert.equal(b.calls.length,1);assert(resting());}finally{wake();}
}));
test('a photo already recognised is not looked at again',()=>withFetch(async()=>jpeg(),async()=>{
 const b=bot({judged:pick('balerina')});for(const sender of ['1','2'])assert.match((await b.say('',{...photo,sender})).text,/Балерина/);assert.equal(b.calls.length,1);
}));
test('care and measuring facts are added only when the message is about them',()=>{
 assert.equal(shopFacts('darhan ruu yavuulah uu').extras.length,0);assert.match(shopFacts('yaj ugaah ve').extras[0],/сойз/);assert.match(shopFacts('hol mini 24.5sm').extras[0],/хэмж/);
});
test('replies that a person in the shop would write pass the checks',()=>{
 const facts=shopFacts('x');
 for(const [said,reply] of [
  ['eejdee','Ямар сайхан санаа вэ! 200,000₮-д багтах нь Оффис загвар, 186,000₮. Ээж тань хэдэн размер өмсдөг вэ?',200000],
  ['har ongo bga yu','Тэр өнгийг одоохондоо тодорхой хэлж чадахгүй байна. Балерина загвар олон өнгөтэй байдаг шүү.'],
  ['bayar','Захиалга хийснээс хойш 3–7 хоногт бэлэн болдог.'],
  ['12 nastai 35','Балерина болон үдээстэй загвар 35 размераас эхэлдэг. Хүүхдийнхээ хөлийг см-ээр хэмжээд үзээрэй.'],
  ['2 hos','Хоёр хос балерина нийт 436,000₮ болно.'],
  ['ylgaa','Оффис загвар 186,000₮, Балерина загвар 218,000₮.'],
  ['hurgelt','Хот дотор 10,000₮-өөр хүргэж өгнө, таарахгүй бол 1–3 хоногийн дотор солино.'],
  ['ul','Ул нь резин болон каучук, гадаа өмсөж болно.'],
  ['hayag','Баянзүрх дүүрэг, Зүүн 4 зам, Хархорум плаза, 3 давхар, 311 тоотод байгаа.']
 ])assert.equal(problemWith(reply,{...facts,text:facts.text+(said==='eejdee'?'\n'+calculations('200 myngand'):'')},said),null,reply);
});
test('invented prices, promises and actions are stopped',()=>{
 const facts=shopFacts('x');
 for(const reply of ['Балерина загвар 186,000₮.','Хямдраад 150,000₮ болсон.','Хүргэлт үнэгүй шүү.','Хүргэлт 5,000₮.','Унааны зардал 10,000₮.','1 жилийн баталгаатай.','Халтирахгүй ээ.','Ус нэвтрэхгүй.','10 цагаас нээнэ.','Ногоон өнгөтэй нь байгаа.','Таны захиалгыг авлаа.','Мөнгө шилжүүлсэн танд баярлалаа.','Байгалийн ноолуураар хийсэн.','https://a.mn руу ороорой','Yes we have it in stock','你好 байна'])assert(problemWith(reply,facts,'x'),reply);
 assert(problemWith('За, 150,000₮ болгоё.',facts,'150000 bolgooch'));
});
test('an administrator answer opens its topic and changes the price',()=>{
 const custom=[{question:'Хүргэлтийн үнэ хэд вэ?',answer:'Хот дотор хүргэлт 5,000₮.'},{question:'Оффис загвар хэд вэ?',answer:'x'}];
 assert.equal(problemWith('Хот дотор хүргэлт 5,000₮.',shopFacts('hurgelt',custom),'hurgelt',custom),null);
});
test('budget, size and quantity are worked out in code',()=>{
 assert.match(calculations('200 myngand bagtaah'),/Оффис загвар 186,000₮\. Бусад нь багтахгүй/);
 assert.match(calculations('41 razmer bnu'),/Балерина загвар; Үдээстэй/);assert.match(calculations('tegvel 2iig avbal'),/436,000₮/);
 assert.equal(calculations('hol mini 24.5sm'),'');
});
test('a customer photo gives the model, price and sizes, then a follow-up works',()=>withFetch(async()=>jpeg(),async()=>{
 const {say}=bot({judged:pick('balerina')});const reply=await say('',photo);
 assert.match(reply.text,/төстэй/);assert.match(reply.text,/218,000/);assert.match(reply.text,/35–43/);
 assert.match((await say('38 размер')).text,/Балерина/);
}));
test('an unclear photo asks which model; other pictures get no price',()=>withFetch(async()=>jpeg(),async()=>{
 for(const judged of [pick('balerina',.5),pick('other')]){const reply=await bot({judged}).say('',photo);assert.match(reply.text,/Аль загварын/);assert.equal(reply.quickReplies.length,4);}
 assert.doesNotMatch((await bot({judged:pick('not_shoe')}).say('',photo)).text,/₮|Аль загвар/);
 assert.match((await bot({judged:pick('other')}).say('Хаана байдаг вэ?',photo)).text,/Хархорум/);
}));
test('a post photo is recognised once for all its "1" comments',()=>withFetch(async url=>String(url).includes('graph.facebook')?Response.json({message:'Шинэ загвар',full_picture:'https://scontent.fbcdn.net/p.jpg'}):jpeg(),async()=>{
 const {comment,calls}=bot({judged:pick('lace')});
 assert.match((await comment('1')).text,/248,000/);assert.match((await comment('1',{author:'6'})).text,/248,000/);assert.equal(calls.length,1);
}));
test('comments: questions go to Messenger, praise is thanked publicly, tags stay unanswered',()=>withFetch(flat,async()=>{
 const asked=await bot({read:json('Энэ загвар 35–43 размертай.',{kind:'question'})}).comment('tomoos ni bdag bol yag taarah l baih daa');
 assert.match(asked.text,/35–43/);assert.match(asked.publicText,/чатаар/i);
 const plain=bot({read:json('x',{kind:'praise'})});
 assert.match((await plain.comment('goy yum aa')).publicText,/аярлалаа/);assert.equal((await plain.comment('saihan gutal ve',{author:undefined})).publicText,undefined);
 assert.deepEqual(await plain.comment('Bold Bat'),{text:''});assert.equal(plain.calls.length,0);
 assert.match((await plain.comment('eejdee avch ogson ih taalagdsan')).publicText,/аярлалаа/);assert.equal(plain.calls.length,0);
 assert.deepEqual(await bot({read:json('',{kind:'other'})}).comment('Bold naash ir'),{text:''});
 assert.deepEqual(await bot({error:true}).comment('odoo ch yah ve dee hoorhii'),{text:''});
 assert.match((await bot({error:true}).comment('balerina hed ve')).text,/218,000/);
}));
test('reference photos are numbered after the customer photo',()=>{
 const r=imageRequest('A',[{id:'office',url:'B'},{id:'combo',url:'C'},{id:'office',url:'D'}]);
 assert.deepEqual(r.images,['A','B','C','D']);assert.match(r.questions.pick.criteria.office,/image 2 and 4/);assert.match(r.questions.pick.criteria.combo,/image 3/);
});
