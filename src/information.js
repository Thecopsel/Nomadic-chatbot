import {normalize} from './answers.js';
import {mediaIdFor} from './media.js';
const PENDING_TTL=10*60*1000;
export const cleanDescription=value=>value.normalize('NFC').replace(/\r\n?/g,'\n').split('\n').map(line=>line.replace(/[\t \u00a0]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim();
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
 if(!isAdmin)return {text:command?'Танд мэдээлэл нэмэх админ эрх байхгүй байна.':'Зургийг хүлээн авлаа. Энэ бот зураг танихгүй. Асуух зүйлээ бичнэ үү.'};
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
   const result={text:`${existing?'Шинэчиллээ':'Мэдээллийг хадгаллаа'}: ${info.title}\n${info.description}\n\n${image?'Зургийг мөн хадгаллаа.':existing?.mediaId?'Одоогийн зураг хэвээр. Солих бол 10 минутын дотор нэг зураг илгээнэ үү.':'Зураг нэмэх бол 10 минутын дотор нэг зураг илгээнэ үү.'}`};
   await txn.put('info-event:'+event.mid,{result,expires:now+2*86400000});
   await txn.setAlarm(now+PENDING_TTL);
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
const stop=new Set(['юу','уу','үү','вэ','в','нь','бэ','байна','байдаг','бол','талаар','үзье','зураг','зургийг','харъя','харуул','өгөөч','тухай','мэдээлэл','тайлбар','авъя','авах','ямар','байгаа','юмуу','эсэх']);
export function findInformation(query,records){
 const key=normalize(query);if(!key)return null;
 const exact=records.find(r=>r.normalized===key);if(exact)return {text:exact.description,...(exact.imageUrl?{imageUrl:exact.imageUrl}:{})};
 const terms=key.split(' ').filter(t=>t.length>=3&&!stop.has(t));if(!terms.length)return null;
 const candidates=records.filter(r=>{const words=new Set(normalize(r.title+' '+r.description).split(' '));return terms.every(t=>words.has(t));});
 if(candidates.length===1){const r=candidates[0];return {text:r.description,...(r.imageUrl?{imageUrl:r.imageUrl}:{})};}
 if(candidates.length>1)return {text:'Аль мэдээллийг үзэх вэ?\n'+candidates.slice(0,8).map(r=>'• '+r.title).join('\n')};
 return null;
}
