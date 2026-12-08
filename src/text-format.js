export function formatText(value){
 if(typeof value!=='string')return value;
 const lines=value.normalize('NFC').replace(/\r\n?/g,'\n').replace(/^\uFEFF/,'').split('\n');
 let fenced=false;
 const output=lines.map(line=>{
  if(/^\s*```/.test(line)){fenced=!fenced;return line.trimEnd();}
  if(fenced)return line;
  return line.split(/(`[^`\n]*`|https?:\/\/\S+)/g).map((part,i)=>i%2?part:part.replace(/[\t\p{Zs}]+/gu,' ')).join('').trim();
 });
 return output.join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
const fields=new Set(['question','answer','shortAnswer','detailedAnswer','title','description','summary','note','purpose','text','prompt']);
export function formatRecord(record){
 if(!record||typeof record!=='object')return record;
 const result={...record};for(const key of fields)if(typeof result[key]==='string')result[key]=formatText(result[key]);
 return result;
}
export async function migrateStoredText(storage){
 const version='plain-text-v1';
 return storage.transaction(async txn=>{
  const done=await txn.get('text-format:version');if(done?.version===version)return done;
  let changed=0,visited=0;
  for(const prefix of ['faq:','info:','trash:']){
   let startAfter;
   do{
    const rows=await txn.list({prefix,limit:500,...(startAfter?{startAfter}:{})});
    for(const [key,value]of rows){visited++;const next=prefix==='trash:'?{...value,record:formatRecord(value.record)}:formatRecord(value);if(JSON.stringify(next)!==JSON.stringify(value)){await txn.put(key,next);changed++;}}
    const nextCursor=rows.size===500?[...rows.keys()].at(-1):undefined;if(nextCursor===startAfter)break;startAfter=nextCursor;
   }while(startAfter);
  }
  const status={version,visited,changed,completedAt:new Date().toISOString()};await txn.put('text-format:version',status);return status;
 });
}

export function friendlyText(value){return formatText(value).replaceAll('Энэ нөхцөл, үзүүлэлт одоогоор баталгаажаагүй.','Одоогоор энэ мэдээлэл баталгаажаагүй байна.').replaceAll('Бодит сонголт, нөхцөлийг ажилтнаар баталгаажуулна:','Сонголт, нөхцөлөө ажилтнаас лавлаарай:');}
