import{test}from'node:test';import assert from'node:assert/strict';import fs from'node:fs';
import{resolveMultiple}from'../src/answers.js';import{parseVariantCommand,saveVariant,variantTarget}from'../src/variants.js';import{manageCommand}from'../src/manage.js';
const corpus=JSON.parse(fs.readFileSync(new URL('../data/question-variants.json',import.meta.url)));
for(const c of corpus.evaluationCases)test('held-out writing: '+c.query,()=>assert.equal(resolveMultiple(c.query).recordId,c.expected));
function store(){const m=new Map();return {get:async k=>structuredClone(m.get(k)),put:async(k,v)=>m.set(k,structuredClone(v)),list:async({prefix,limit=1000})=>new Map([...m].filter(([k])=>k.startsWith(prefix)).slice(0,limit))};}
test('variant corpus is explicitly authored and does not claim real customer messages',()=>{assert.equal(corpus.actualCustomerMessages,0);assert.match(corpus.provenance,/not_actual/);assert.equal(corpus.records.length,20);});
test('administrator can link wording without copying or inventing the answer',async()=>{const s=store();const r=await saveVariant(s,'/huvilbar "үнэний тухай хэлээд өгөөч" "Үнэ хэд вэ?"');assert.match(r.text,/Холболоо/);assert.equal(await variantTarget(s,'үнэний тухай хэлээд өгөөч'),'Үнэ хэд вэ?');assert.equal(await variantTarget(s,'өөр асуулт'),null);});
test('unapproved sender cannot create aliases',async()=>{const s=store(),r=await manageCommand(s,{}, {text:'/huvilbar "энэ хэд" "Үнэ хэд вэ?"'},false);assert.match(r.text,/зөвхөн/);assert.equal((await s.list({prefix:'variant:'})).size,0);});
test('unknown canonical target and command-as-target cannot register a variant',async()=>{const s=store();assert.throws(()=>parseVariantCommand('/huvilbar "үг" "/ustgah"'));assert.match((await saveVariant(s,'/huvilbar "үг" "Байхгүй асуулт"')).text,/олдсонгүй/);assert.equal((await s.list({prefix:'variant:'})).size,0);});
test('all 400 canonical FAQ remain independently retrievable after expansion',async()=>{
 const {resolveFaq}=await import('../src/answers.js');
 const records=JSON.parse(fs.readFileSync(new URL('../data/felt-footwear-knowledge.json',import.meta.url))).records;
 assert.equal(records.length,400);
 for(const record of records)assert.equal(resolveFaq(record.question).recordId,record.id,record.question);
});
