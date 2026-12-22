import knowledge from '../data/felt-footwear-knowledge.json' with {type:'json'};
import {fold,normalize} from './language.js';
import {formatText} from './text-format.js';
export async function sha256(text){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');}
async function variantKey(text){return 'variant:'+await sha256(fold(text));}
export function parseVariantCommand(text){
 const m=text.trim().replace(/[“”]/g,'"').match(/^\/huvilbar\s+("(?:[^"\\]|\\.)*")\s+("(?:[^"\\]|\\.)*")\s*$/i);
 if(!m)throw new Error('Формат: /huvilbar "өөр бичлэг" "үндсэн асуулт"');
 let alternate,target;try{alternate=formatText(JSON.parse(m[1]));target=formatText(JSON.parse(m[2]));}catch{throw new Error('Хашилтаа шалгана уу.');}
 if(!normalize(alternate)||!normalize(target)||alternate.length>300||target.length>300||alternate.startsWith('/')||target.startsWith('/'))throw new Error('Хоёр тал нь 1–300 тэмдэгттэй энгийн асуулт байна. Команд холбохгүй.');
 return {alternate,target};
}
export async function saveVariant(storage,text){
 let command;try{command=parseVariantCommand(text);}catch(e){return {text:e.message};}
 const custom=[...(await storage.list({prefix:'faq:',limit:501})).values()];
 const target=custom.find(r=>normalize(r.question)===normalize(command.target))??knowledge.records.find(r=>normalize(r.question)===normalize(command.target));
 if(!target)return {text:'Үндсэн асуулт олдсонгүй. Асуултыг яг нэрээр нь бичээрэй. Шинэ FAQ бол эхлээд /tohirgoo ашиглана.'};
 const key=await variantKey(command.alternate),existing=await storage.get(key);
 if(!existing&&(await storage.list({prefix:'variant:',limit:1001})).size>=1000)return {text:'1000 өөр бичлэгийн хязгаарт хүрсэн.'};
 await storage.put(key,{alternate:command.alternate,targetQuestion:target.question,updatedAt:new Date().toISOString(),provenance:'administrator_approved_variant_not_customer_chat_import'});
 return {text:`Холболоо: ${command.alternate}\nҮндсэн асуулт: ${target.question}`};
}
export async function variantTarget(storage,text){const result=await storage.get(await variantKey(text));return result?.targetQuestion??null;}
