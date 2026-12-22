import {normalize,fold,tokens,similarity} from './language.js';
import {mediaIdFor} from './media.js';
import {scheduleCleanup} from './maintenance.js';
import {formatText} from './text-format.js';
import {recognizeModel} from './ai.js';
import {catalogModels,resolveCatalog} from './catalog.js';
const PENDING_TTL=10*60*1000,CONTEXT_TTL=30*60*1000;
const MODEL_BUTTONS=['Оффис','Балерина','Комбо','Үдээстэй'].map(title=>({title}));
/** A customer photo: name the model with its price and sizes, or ask which one it is. */
async function photoReply(storage,env,event){
 const custom=[...(await storage.list({prefix:'faq:',limit:501})).entries()].map(([id,r])=>({...r,id}));
 const records=[...(await storage.list({prefix:'info:',limit:201})).values()];
 const written=catalogModels(event.text??''),seen=written.length===1?{model:written[0]}:await recognizeModel(storage,env,event.sender,event.images?.[0],records);
 if(seen?.notShoe)return {text:'Зургийг хүлээн авлаа. Асуух зүйлээ бичнэ үү.'};
 if(!seen&&(event.text??'').trim())return null; // The written question is answered instead.
 if(!seen)return {text:'Зургийг хүлээн авлаа. Аль загварын үнэ, размерыг мэдэх вэ?',quickReplies:MODEL_BUTTONS};
 await storage.put('context:'+event.sender,{catalogModel:seen.model.id,expires:Date.now()+CONTEXT_TTL});await scheduleCleanup(storage,Date.now()+CONTEXT_TTL);
 const answer=resolveCatalog(seen.model.name,custom,seen.model.id);
 return {text:(written.length===1?'':`Зураг дээрх гутал манай “${seen.model.name}”-тай төстэй байна.\n`)+answer.text+(written.length===1?'':'\nӨөр загвар бол доороос сонгоорой.'),quickReplies:[{title:'Захиалга өгөх'},...MODEL_BUTTONS]};
}
export const cleanDescription=formatText;
export function parseInformation(text){
 const input=text.trim().replace(/[“”]/g,'"');
 const m=input.match(/^\/medeelel\s+("(?:[^"\\]|\\.)*")(?:\s+("(?:[^"\\]|\\.)*"))?\s*$/i);
 if(!m)throw new Error('Формат: /medeelel "тайлбар"\nЭсвэл: /medeelel "загварын нэр" "тайлбар"');
 let first,second;try{first=cleanDescription(JSON.parse(m[1]));second=m[2]?cleanDescription(JSON.parse(m[2])):null;}catch{throw new Error('Хашилтаа шалгана уу. /medeelel "тайлбар"');}
 const description=second??first;
 const title=second?first:first.split(/\n|[.!?]|\s[—–]\s/)[0].trim().slice(0,150);
 if(!normalize(title)||title.length>150||!description||description.length>1500)throw new Error('Нэр 1–150, тайлбар 1–1500 тэмдэгт байна.');
 return {title,description,normalized:normalize(title)};
}
async function hash(text){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');}
async function storeImage(env,event){
 if(!env.MEDIA||!env.PUBLIC_ORIGIN||!env.META_APP_SECRET)throw new Error('Зургийн хадгалалт хараахан тохируулагдаагүй байна.');
 if(event.images.length!==1)throw new Error('Нэг мэдээлэлд нэг зураг илгээнэ үү.');
 const mediaId=await mediaIdFor(event.mid,env.META_APP_SECRET),stub=env.MEDIA.get(env.MEDIA.idFromName(mediaId));
 const r=await stub.fetch('https://media/store',{method:'POST',body:JSON.stringify({sourceUrl:event.images[0]})});
 if(!r.ok){const error=await r.json();throw new Error(error.message??'Зургийг хадгалж чадсангүй.');}
 return {mediaId,imageUrl:env.PUBLIC_ORIGIN+'/media/'+mediaId};
}
export async function handleInformation(storage,env,event,isAdmin){
 const text=(event.text??'').trim(),images=event.images??[],now=Date.now();
 const command=/^\/medeelel(?:\s|$)/i.test(text);
 if(!command&&!images.length)return null;
 if(!isAdmin)return command?{text:'Танд мэдээлэл нэмэх админ эрх байхгүй байна.'}:photoReply(storage,env,event);
 const cached=await storage.get('info-event:'+event.mid);if(cached)return cached.result;
 if(command){
  let info;try{info=parseInformation(text);}catch(e){return {text:e.message};}
  const key='info:'+await hash(info.normalized);
  const before=await storage.get(key);
  if(!before&&(await storage.list({prefix:'info:',limit:201})).size>=200)return {text:'200 мэдээллийн хязгаарт хүрсэн.'};
  let image;try{if(images.length)image=await storeImage(env,event);}catch(e){return {text:e.message};}
  return storage.transaction(async txn=>{
   const cached=await txn.get('info-event:'+event.mid);if(cached)return cached.result;
   const existing=await txn.get(key);
   if(existing?.messageTimestamp>event.timestamp)return {text:'Илүү шинэ мэдээлэл хадгалагдсан тул хуучин командыг алгаслаа.'};
   if(!existing&&(await txn.list({prefix:'info:',limit:201})).size>=200)return {text:'200 мэдээллийн хязгаарт хүрсэн.'};
   const record={...existing,...info,...image,updatedAt:new Date().toISOString(),messageTimestamp:event.timestamp,version:event.mid};
   await txn.put(key,record);
   if(!image)await txn.put('pending-info:'+event.sender,{key,timestamp:event.timestamp,version:event.mid,expires:now+PENDING_TTL});
   else await txn.delete('pending-info:'+event.sender);
   const result={text:`${existing?'Шинэчиллээ':'Мэдээллийг хадгаллаа'}: ${info.title}\n${image?'Зургийг мөн хадгаллаа.':existing?.mediaId?'Одоогийн зураг хэвээр. Солих бол 10 минутын дотор нэг зураг илгээнэ үү.':'Зураг нэмэх бол 10 минутын дотор нэг зураг илгээнэ үү.'}`};
   await txn.put('info-event:'+event.mid,{result,expires:now+2*86400000});
   await scheduleCleanup(txn,now+PENDING_TTL);
   return result;
  });
 }
 const pending=await storage.get('pending-info:'+event.sender);
 if(!pending||pending.expires<=now)return {text:'Зураг холбохын өмнө /medeelel "тайлбар" гэж илгээнэ үү.'};
 if(event.timestamp<pending.timestamp)return {text:'Энэ зураг тайлбараас өмнө ирсэн байна. Зургаа дахин илгээнэ үү.'};
 let image;try{image=await storeImage(env,event);}catch(e){return {text:e.message};}
 return storage.transaction(async txn=>{
  const cached=await txn.get('info-event:'+event.mid);if(cached)return cached.result;
  const current=await txn.get('pending-info:'+event.sender);
  if(!current||current.key!==pending.key||current.version!==pending.version||current.expires<=Date.now())return {text:'Хүлээгдэж буй тайлбар солигдсон байна. /medeelel командаа дахин илгээнэ үү.'};
  const record=await txn.get(current.key);if(!record||record.version!==current.version)return {text:'Энэ мэдээллийг өөр админ шинэчилсэн байна. Тайлбар болон зургаа дахин илгээнэ үү.'};
  await txn.put(current.key,{...record,...image,updatedAt:new Date().toISOString()});await txn.delete('pending-info:'+event.sender);
  const result={text:'Зургийг хадгаллаа: '+record.title};await txn.put('info-event:'+event.mid,{result,expires:now+2*86400000});return result;
 });
}
const productFillers=new Set(['gutal','gutliin','zurag','zurgiig','zurgiin','haray','haruul','uzie','uzey','ug','tailbar','harah','medeelel','zuragiig'].map(fold));
export const facetWords=new Set(['une','razmer','hemjee','hurgelt','tolbor','zahialga','belen','uldegdel','material'].map(fold));
export function rankInformation(query,records){
 const folded=fold(query),key=normalize(query);
 const all=[...new Set(tokens(query).filter(t=>!productFillers.has(t)))];
 const specific=all.filter(t=>!facetWords.has(t));
 const terms=specific.length?specific:all;
 if(!terms.length)return [];
 const memo=new Map(),sim=(a,b)=>{const key=a+'|'+b;if(!memo.has(key))memo.set(key,similarity(a,b));return memo.get(key);};
 return records.map(record=>{
  const title=tokens(record.title),body=tokens(record.description);
  const exact=key===record.normalized||fold(record.title)===folded;
  const score=exact?2:terms.reduce((sum,t)=>sum+Math.max(0,...title.map(w=>sim(t,w)),...body.map(w=>sim(t,w)*.9)),0)/terms.length;
  return {record,score,exact};
 }).filter(x=>x.score>=.8).sort((a,b)=>b.score-a.score);
}
export function findInformation(query,records){
 const candidates=rankInformation(query,records);if(!candidates.length)return null;
 const top=candidates[0];
 if(top.exact||candidates.length===1||top.score-candidates[1].score>.12){const r=top.record;return {text:r.description,...(r.imageUrl?{imageUrl:r.imageUrl}:{})};}
 return {text:'Аль мэдээллийг үзэх вэ?\n'+candidates.slice(0,8).map((r,i)=>`${i+1}. ${r.record.title}`).join('\n')};
}
