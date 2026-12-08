import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KnowledgeBase,parseCommand,hasPageManagement,adminRoute} from '../src/admin.js';
function state(){const data=new Map();const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k),setAlarm:async()=>{},list:async({prefix,limit=500,startAfter}={})=>new Map([...data.entries()].filter(([k])=>(!prefix||k.startsWith(prefix))&&(!startAfter||k>startAfter)).sort(([a],[b])=>a.localeCompare(b)).slice(0,limit)),transaction:async fn=>fn(storage)};return {storage};}
const env={META_PAGE_ID:'456',META_GRAPH_VERSION:'v25.0',META_APP_ID:'111',PUBLIC_ORIGIN:'https://test',META_APP_SECRET:'test-secret'};
const call=(obj,action,data={})=>obj.fetch(new Request('https://internal',{method:'POST',body:JSON.stringify({action,...data})})).then(r=>r.json());
const event=(text,mid='m1')=>({sender:'123',text,mid,timestamp:Date.now()});
test('command parses quotes and rejects malformed or oversized changes',()=>{assert.equal(parseCommand('/tohirgoo “Үнэ хэд вэ?” “100000 төгрөг”').answer,'100000 төгрөг');assert.throws(()=>parseCommand('/tohirgoo "асуулт"'));assert.throws(()=>parseCommand('/tohirgoo "" "хариулт"'));assert.throws(()=>parseCommand('/tohirgoo "асуулт" "'+ 'a'.repeat(1501)+'"'));assert.equal(parseCommand('hi'),null);});
test('unlinked sender cannot change data; receives expiring link',async()=>{const s=state(),obj=new KnowledgeBase(s,env);const r=await call(obj,'reply',{event:event('/tohirgoo "Үнэ" "100"')});assert.match(r.text,/admin\/login/);assert.equal((await s.storage.list({prefix:'faq:'})).size,0);});
test('fresh MANAGE task required, content-only permission denied',async()=>{const original=fetch;try{globalThis.fetch=async()=>Response.json({data:[{id:'456',tasks:['CREATE_CONTENT']}]});assert.equal(await hasPageManagement('token',env),false);globalThis.fetch=async()=>Response.json({data:[{id:'456',tasks:['MANAGE']}]});assert.equal(await hasPageManagement('token',env),true);globalThis.fetch=async()=>new Response('',{status:401});assert.equal(await hasPageManagement('token',env),false);}finally{globalThis.fetch=original;}});
test('admin writes survive new instance, override FAQ, idempotency prevents replay reverting new values',async()=>{const s=state(),obj=new KnowledgeBase(s,env),original=fetch;await s.storage.put('admin:123',{token:'user-test-token',expires:Date.now()+60000});globalThis.fetch=async()=>Response.json({data:[{id:'456',tasks:['MANAGE']}]});try{const first=event('/tohirgoo "Утас хэд вэ?" "Шинэ дугаар"');await call(obj,'reply',{event:first});const next={...event('/tohirgoo "Утас хэд вэ?" "Шинэ хариулт"','m2'),timestamp:first.timestamp+1};await call(obj,'reply',{event:next});await call(obj,'reply',{event:first});const reloaded=new KnowledgeBase(s,env);assert.equal((await call(reloaded,'reply',{event:event('Утас хэд вэ?')})).text,'Шинэ хариулт');}finally{globalThis.fetch=original;}});
test('revoked Page admin cannot edit; expired token cannot edit',async()=>{const s=state(),obj=new KnowledgeBase(s,env),original=fetch;await s.storage.put('admin:123',{token:'token',expires:Date.now()+60000});globalThis.fetch=async()=>Response.json({data:[{id:'456',tasks:['MESSAGING']}]});try{await call(obj,'reply',{event:event('/tohirgoo "Үнэ" "100"')});assert.equal((await s.storage.list({prefix:'faq:'})).size,0);await s.storage.put('admin:123',{token:'token',expires:0});await call(obj,'reply',{event:event('/tohirgoo "Үнэ" "100"')});assert.equal((await s.storage.list({prefix:'faq:'})).size,0);}finally{globalThis.fetch=original;}});
test('OAuth state consumed once and linking requires confirmation',async()=>{const s=state(),obj=new KnowledgeBase(s,env);await s.storage.put('ticket:t',{sender:'123',expires:Date.now()+60000});await call(obj,'oauth-start',{ticket:'t',state:'nonce'});await call(obj,'oauth-valid',{state:'nonce'});assert.equal((await call(obj,'oauth-consume',{state:'nonce'})).ok,true);assert.equal((await call(obj,'oauth-consume',{state:'nonce'})).ok,false);await call(obj,'oauth-ready',{state:'nonce',token:'private-token',expires:Date.now()+60000});assert.equal(await s.storage.get('admin:123'),undefined);assert.equal((await call(obj,'oauth-confirm',{state:'nonce'})).ok,true);assert.equal((await s.storage.get('admin:123')).token,'private-token');assert.equal((await call(obj,'oauth-confirm',{state:'nonce'})).ok,false);});
test('OAuth callback rejects missing/mismatched browser cookie before exchanging tokens',async()=>{const r=await adminRoute(new Request('https://test/admin/callback?state=attacker&code=test',{headers:{cookie:'nomadic_oauth=different'}}),{...env,KNOWLEDGE:{}});assert.equal(r.status,403);});
test('export requires browser session and current Page rights',async()=>{const s=state(),obj=new KnowledgeBase(s,env);assert.equal((await call(obj,'export',{session:'bad'})).ok,false);});

test('Messenger previews and browser refreshes leave login ticket valid until real OAuth callback',async()=>{
 const s=state(),obj=new KnowledgeBase(s,env);await s.storage.put('ticket:t',{sender:'123',expires:Date.now()+60000});
 const binding={idFromName:x=>x,get:()=>({fetch:(url,options)=>obj.fetch(new Request(url,options))})};
 const fullEnv={...env,KNOWLEDGE:binding};
 for(let i=0;i<3;i++){
  const r=await adminRoute(new Request('https://test/admin/login?ticket=t'),fullEnv);assert.equal(r.status,200);assert.match(await r.text(),/Facebook-ээр үргэлжлүүлэх/);
 }
 assert.equal((await call(obj,'ticket',{ticket:'t'})).sender,'123');
 await call(obj,'oauth-start',{ticket:'t',state:'real'});
 assert.equal((await call(obj,'oauth-consume',{state:'real'})).ok,false);
 assert.equal((await call(obj,'oauth-valid',{state:'real'})).ok,true);
 assert.equal((await call(obj,'oauth-consume',{state:'real'})).ok,true);
 assert.equal((await call(obj,'ticket',{ticket:'t'})).sender,undefined);
});
test('expired tickets cannot start login',async()=>{const s=state(),obj=new KnowledgeBase(s,env);await s.storage.put('ticket:old',{sender:'123',expires:0});assert.equal((await call(obj,'oauth-start',{ticket:'old',state:'x'})).ok,false);});
