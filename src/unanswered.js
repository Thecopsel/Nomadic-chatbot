import {resolveMultiple} from './answers.js';
import {fold} from './language.js';
import {formatText} from './text-format.js';
import {scheduleCleanup} from './maintenance.js';
import {variantTarget,sha256} from './variants.js';
const TTL=60*86400000;
const LIMIT=300;
/** Keeps the question only: no sender, and long numbers or addresses that could identify someone are masked. */
export function anonymize(text){
 return formatText(text).replace(/https?:\/\/\S+|\S+@\S+/g,'[холбоос]').replace(/\d(?:[\s-]?\d){5,}/g,'[дугаар]').slice(0,200);
}
export async function recordUnanswered(storage,text){
 const question=anonymize(text),identity=fold(question);
 if(identity.length<3||!/\p{L}{2}/u.test(question))return;
 const key='miss:'+await sha256(identity),existing=await storage.get(key),now=Date.now();
 if(!existing&&(await storage.list({prefix:'miss:',limit:LIMIT})).size>=LIMIT)return;
 await storage.put(key,{question:existing?.question??question,count:(existing?.count??0)+1,expires:now+TTL});
 await scheduleCleanup(storage,now+TTL);
}
export async function unansweredReport(storage,custom){
 const open=[];
 for(const [key,row] of await storage.list({prefix:'miss:',limit:LIMIT})){
  // Once an administrator adds the answer or a wording link, the question leaves the list by itself.
  if(row.expires<=Date.now()||await variantTarget(storage,row.question)||resolveMultiple(row.question,custom).kind==='answer')await storage.delete(key);
  else open.push(row);
 }
 if(!open.length)return {text:'Хариулж чадаагүй асуулт алга.'};
 open.sort((a,b)=>b.count-a.count);
 return {text:`Бот хариулж чадаагүй асуулт: ${open.length}\n`+open.slice(0,15).map((r,i)=>`${i+1}. ${r.question}${r.count>1?` (${r.count} удаа)`:''}`).join('\n')+'\n\nХариулт нэмэх: /tohirgoo "асуулт" "хариулт"\nБайгаа асуулттай холбох: /huvilbar "өөр бичлэг" "үндсэн асуулт"'};
}
