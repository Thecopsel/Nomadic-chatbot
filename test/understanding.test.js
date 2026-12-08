import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolveMultiple,resolveFaq,answerFor} from '../src/answers.js';
import {answerConversation} from '../src/conversation.js';
const cases=JSON.parse(fs.readFileSync(new URL('../data/understanding-evaluation.json',import.meta.url))).cases;
for(const c of cases)test(`customer wording: ${c.query}`,()=>{const result=resolveMultiple(c.query);if(c.expected)assert.equal(result.recordId,c.expected);else assert(['unknown','clarify'].includes(result.kind),JSON.stringify(result));});
function storage(){const map=new Map();return {get:async k=>structuredClone(map.get(k)),put:async(k,v)=>map.set(k,structuredClone(v)),setAlarm:async()=>{}};}
const information=[{id:'info:one',title:'Ногоон балерина',normalized:'ногоон балерина',description:'Ногоон балерина. Үнэ 120,000 төгрөг. Размер 36–40.',imageUrl:'https://example.test/one'},{id:'info:two',title:'Хөх балерина',normalized:'хөх балерина',description:'Хөх балерина. Үнэ 130,000 төгрөг.',imageUrl:'https://example.test/two'}];
const e=(text,sender='123')=>({text,sender});
test('independent paraphrases outside fixture keep topics separated',()=>{assert.equal(resolveFaq('хаягаа өгөөч').recordId,'felt-006');assert.equal(resolveFaq('утсаа өгөөч').recordId,'felt-005');assert.equal(resolveFaq('бөөнөөр захиалах үнэ').recordId,'felt-019');assert.equal(resolveFaq('гараар урладаг уу').recordId,'felt-002');});
test('multiple questions answered separately with no fabricated facts',()=>{const r=resolveMultiple('Үнэ болон хүргэлт');assert.deepEqual(r.recordIds,['felt-017','felt-008']);assert(!/үнэгүй хүргэлт/.test(r.text));});
test('custom administrator FAQ handles Latin and typo variants over built-in unknown values',()=>{const r=resolveFaq('hurgeltiin une hed ve',[{id:'custom:delivery',question:'Хүргэлтийн үнэ хэд вэ?',answer:'БЗД дотор хүргэлт 5000 төгрөг.'}]);assert.equal(r.text,'БЗД дотор хүргэлт 5000 төгрөг.');assert(r.custom);});
test('clarification number selects right product and follow-up price uses that product',async()=>{const s=storage();const options=await answerConversation(s,e('balerina zurag'),[],information);assert.match(options.text,/1\./);const selected=await answerConversation(s,e('2'),[],information);assert.equal(selected.imageUrl,'https://example.test/two');const price=await answerConversation(s,e('une hed ve'),[],information);assert.match(price.text,/130,000/);assert(!price.text.includes('120,000'));});
test('context never crosses customers and expires after thirty minutes',async()=>{const s=storage();await answerConversation(s,e('Ногоон балерина'),[],information);const other=await answerConversation(s,e('Үнэ хэд вэ?','789'),[],information);assert(!other.text.includes('120,000'));await s.put('context:123',{selected:'info:one',expires:0});assert(!(await answerConversation(s,e('Үнэ хэд вэ?'),[],information)).text.includes('120,000'));});
test('unknown product size is not invented from a different product',async()=>{const s=storage();await answerConversation(s,e('Хөх балерина'),[],information);const size=await answerConversation(s,e('размер'),[],information);assert(!size.text.includes('36–40'));assert.match(size.text,/баталгаажаагүй/);});
test('deleted information cannot be selected from stale context',async()=>{const s=storage();await s.put('context:123',{selected:'info:one',expires:Date.now()+10000});const reply=await answerConversation(s,e('зураг'),[],[]);assert(!reply.imageUrl);});
test('Page facts remain qualified and source dated',()=>{assert.match(answerFor('hayag'),/Хархорум плаза/);assert.match(answerFor('хямдрал'),/2026-12-08/);assert.match(answerFor('100 хувь ноос'),/100% гараар|баталгааж/);});

test('bare contact pair is answered as two business questions rather than private-data advice',()=>{assert.deepEqual(resolveMultiple('утас хаяг').recordIds,['felt-005','felt-006']);});
