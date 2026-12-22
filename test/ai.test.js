import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KnowledgeBase} from '../src/admin.js';
import {topicOptions} from '../src/answers.js';
import {imageRequest} from '../src/ai.js';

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
 const AI={run:async(model,input)=>{calls.push({model,input});if(error)throw new Error('3040: capacity');return model.includes('gemma')?{choices:[{message:{content:read}}]}:judged;}};
 const kb=new KnowledgeBase(s,{META_PAGE_ID:'456',META_GRAPH_VERSION:'v25.0',ADMIN_AUTH_MODE:'psid',ADMIN_PSIDS:'900',META_PAGE_ACCESS_TOKEN:'t',AI});let n=0;
 const act=body=>kb.fetch(new Request('https://k',{method:'POST',body:JSON.stringify(body)})).then(r=>r.json());
 return {s,calls,say:(text,more={})=>act({action:'reply',event:{sender:'123',text,mid:'m'+(++n),timestamp:Date.now(),...more}}),comment:(text,more={})=>act({action:'comment-reply',event:{author:'5',commentId:'c'+(++n),postId:'456_1',text,timestamp:Date.now(),...more}})};
}
const jpeg=()=>new Response(new Uint8Array([255,216,255,224,0,0]));
async function withFetch(fake,run){const original=globalThis.fetch;globalThis.fetch=fake;try{return await run();}finally{globalThis.fetch=original;}}
const photo={images:['https://scontent.fbcdn.net/a.jpg']};

test('an unknown wording gets the stored answer when both models agree',async()=>{
 const {say,calls}=bot({read:'Хот руу явуулдаг уу?\nfelt_058',judged:pick('felt_058',.4)});
 const reply=await say('hot ruu yavuuldag uu 99112233');
 assert.match(reply.text,/^Орон нутагт явуулдаг уу\?/);assert.match(reply.text,/9152 0402/);
 assert.equal(calls.length,2);assert.doesNotMatch(JSON.stringify(calls),/99112233/);
});
test('model text is never shown and disagreement becomes a question',async()=>{
 const odd=await bot({read:'ХУДАЛ ҮНЭ 1₮\nfelt_046',judged:pick('felt_047')}).say('hed honogt beldej ogoh be nadad yaaraltai heregtei');
 assert.doesNotMatch(odd.text,/ХУДАЛ/);assert.match(odd.text,/• Хэд хоногт хийх вэ\?\n• Яаралтай/);
});
test('unsure, invalid or failing AI falls back and records the question',async()=>{
 for(const config of [{read:'x\nnone',judged:pick('felt_052',.5)},{read:'x\nfelt_999',judged:pick('felt_052')},{read:'felt_058',judged:pick('felt_058')},{read:'x\nfelt_058',judged:pick('none')},{error:true}]){
  const {say,s}=bot(config);assert.match((await say('hot ruu yavuuldag uu')).text,/баталгаатай мэдээлэл одоогоор алга/,JSON.stringify(config));
  assert.equal([...s.storage.data.keys()].filter(k=>k.startsWith('miss:')).length,1);
 }
});
test('known questions cost no AI call and one sender has a daily limit',async()=>{
 const known=bot({read:'x\nnone',judged:pick('none')});await known.say('Үнэ хэд вэ?');assert.equal(known.calls.length,0);
 const {say,calls}=bot({read:'x\nnone',judged:pick('none')});for(let i=0;i<65;i++)await say('hot ruu yavuuldag uu');assert.equal(calls.length,120);
});
test('administrator questions are options and replace the built-in one',()=>{
 const options=topicOptions([{id:'faq:1',question:'Үнэ хэд вэ?'},{id:'faq:2',question:'Зогсоолтой юу?'}]);
 assert(!options.some(o=>o.id==='felt-017'));assert.equal(options.at(-1).question,'Зогсоолтой юу?');
 assert.equal(new Set(options.map(o=>o.key)).size,options.length);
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
test('praise in comments never reaches AI, a question does',async()=>{
 const {comment,calls}=bot({read:'Хот руу явуулдаг уу?\nfelt_058',judged:pick('felt_058')});
 assert.equal((await comment('goy yum aa')).text,'');assert.equal(calls.length,0);
 assert.match((await comment('hot ruu yavuuldag uu')).text,/Орон нутагт/);
});
test('reference photos are numbered after the customer photo',()=>{
 const r=imageRequest('A',[{id:'office',url:'B'},{id:'combo',url:'C'},{id:'office',url:'D'}]);
 assert.deepEqual(r.images,['A','B','C','D']);assert.match(r.questions.pick.criteria.office,/image 2 and 4/);assert.match(r.questions.pick.criteria.combo,/image 3/);
});
