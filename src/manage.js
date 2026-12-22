import {normalize,fold} from './language.js';
import knowledge from '../data/felt-footwear-knowledge.json' with {type:'json'};
import {scheduleCleanup,connectionAudit} from './maintenance.js';
import {orderCommand} from './orders.js';
import {unansweredReport} from './unanswered.js';
import {setupMeta} from './setup.js';
import {saveVariant} from './variants.js';
const PAGE_SIZE=6;
const help='Админ командууд:\n/zahialga — шинэ захиалгын хүсэлт\n/asuult — ботын хариулж чадаагүй асуулт\n/tohirgoo "асуулт" "хариулт"\n/huvilbar "өөр бичлэг" "үндсэн асуулт"\n/medeelel "тайлбар" + нэг зураг\n/jagsaalt — хадгалсан мэдээлэл\n/haih "үг" — хайх\n/harah "нэр эсвэл ID" — үзэх\n/ustgah "нэр эсвэл ID" — түр устгах\n/sergeeh "нэр эсвэл ID" — сэргээх\n/export — JSON нөөц файл\n/stat — сангийн тоо\n/shalgah — холболтын шалгалт\n/tohiruulah — Meta цэс, коммент, ажилтны хариуг асаах\n/bolih — зураг хүлээхийг болих\n/miniiid — өөрийн Messenger ID\nДэлгэрэнгүй — өмнөх урт хариуг бүтнээр үзэх';
const commands=/^\/(tuslamj|jagsaalt|haih|harah|ustgah|sergeeh|export|stat|bolih|shalgah|huvilbar|zahialga|asuult|tohiruulah)(?:\s|$)/i;
const idFor=key=>key.replace(':','-').slice(0,key.indexOf(':')+11);
const titleOf=r=>r.title??r.question;
const argument=text=>{const s=text.trim();if(!s)return '';if(s[0]==='"'){try{return JSON.parse(s);}catch{throw new Error('Аргументаа давхар хашилтад зөв бичнэ үү.');}}return s;};
async function active(storage){return [...(await storage.list({prefix:'faq:',limit:501})).entries(),...(await storage.list({prefix:'info:',limit:201})).entries()].map(([key,record])=>({key,record,id:idFor(key)}));}
export async function manageCommand(storage,env,event,authorized){
 const match=event.text.trim().match(commands);if(!match)return null;
 if(!authorized)return {text:'Энэ командыг зөвхөн бүртгэлтэй админ ашиглана.'};
 const cmd=match[1].toLowerCase(),raw=event.text.trim().slice(match[0].length).trim(),now=Date.now();
 if(cmd==='tuslamj')return {text:help};
 if(cmd==='shalgah')return connectionAudit(env);
 if(cmd==='huvilbar')return saveVariant(storage,event.text);
 if(cmd==='tohiruulah')return setupMeta(env);
 if(cmd==='zahialga')return orderCommand(storage,event.text);
 if(cmd==='asuult')return unansweredReport(storage,[...(await storage.list({prefix:'faq:',limit:501})).values()]);
 if(cmd==='bolih'){await storage.delete('pending-info:'+event.sender);return {text:'Зураг хүлээхийг цуцаллаа. Хадгалсан тайлбар хэвээр.'};}
 const cached=await storage.get('manage-event:'+event.mid);if(cached)return cached.result;
 const rows=await active(storage);
 if(cmd==='stat')return {text:`Үндсэн сан: ${knowledge.records.length} FAQ.\nАдмины нэмсэн FAQ: ${rows.filter(r=>r.key.startsWith('faq:')).length}\nМэдээлэл: ${rows.filter(r=>r.key.startsWith('info:')).length}\nЗурагтай мэдээлэл: ${rows.filter(r=>r.record.mediaId).length}\nСэргээх боломжтой бичлэг: ${(await storage.list({prefix:'trash:',limit:701})).size}\nШинэ захиалгын хүсэлт: ${[...(await storage.list({prefix:'order:'})).values()].filter(o=>o.status==='new').length}\nБодит үнэ, үлдэгдэл нь ажилтны оруулсан мэдээллээс хамаарна.`};
 if(cmd==='jagsaalt'){
  if(raw&&!/^\d+$/.test(raw))return {text:'Жишээ: /jagsaalt 2'};
  const page=Math.max(1,Number(raw||1)),max=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
  if(page>max)return {text:`Нийт ${max} хуудастай.`};
  return {text:rows.length?`Хадгалсан мэдээлэл (${page}/${max}):\n`+rows.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE).map(r=>`${r.id} · ${titleOf(r.record)}${r.record.mediaId?' [зураг]':''}`).join('\n')+'\nҮзэх: /harah "нэр эсвэл ID"':'Нэмсэн мэдээлэл алга. /tuslamj гэж бичээрэй.'};
 }
 let arg;try{arg=argument(raw.replace(/[“”]/g,'"'));}catch(e){return {text:e.message};}
 if(['haih','harah','ustgah','sergeeh'].includes(cmd)&&!arg)return {text:`Формат: /${cmd} "нэр эсвэл ID"`};
 if(cmd==='haih'){const key=fold(arg),found=rows.filter(r=>fold(titleOf(r.record)+' '+(r.record.answer??r.record.description)).includes(key));return {text:found.length?found.slice(0,8).map(r=>r.id+' · '+titleOf(r.record)).join('\n'):'Таарах мэдээлэл олдсонгүй.'};}
 if(cmd==='export'){
  if(!env.PUBLIC_ORIGIN)return {text:'Нөөц татах хаяг тохируулагдаагүй байна.'};
  const token=(crypto.randomUUID()+crypto.randomUUID()).replaceAll('-','');
  const snapshot={schemaVersion:1,brand:'Nomadicstep',exportedAt:new Date().toISOString(),faq:rows.filter(r=>r.key.startsWith('faq:')).map(r=>({id:r.id,...r.record})),information:rows.filter(r=>r.key.startsWith('info:')).map(r=>({id:r.id,...r.record})),questionVariants:[...(await storage.list({prefix:'variant:',limit:1001})).values()],note:'Зургийн холбоос багтсан. Зургийн бинар файлууд тусдаа Cloudflare MediaAsset-д хадгалагдана.'};
  const bytes=new TextEncoder().encode(JSON.stringify(snapshot,null,2)),count=Math.ceil(bytes.length/65536);
  const result={text:'FAQ, мэдээллийн JSON нөөц файл бэлэн. Холбоос 1 цаг хүчинтэй. Зургийн холбоос багтсан, эх зургийн файлууд тусдаа хадгалагдана.',fileUrl:env.PUBLIC_ORIGIN+'/backup/'+token+'.json'};
  result.text+='\n'+result.fileUrl;
  await storage.transaction(async txn=>{for(let i=0;i<count;i++)await txn.put(`backup-chunk:${token}:${i}`,bytes.slice(i*65536,(i+1)*65536).buffer);await txn.put('backup:'+token,{count,length:bytes.length,expires:now+3600000});await txn.put('manage-event:'+event.mid,{result,expires:now+2*86400000});await scheduleCleanup(txn,now+3600000);});
  return result;
 }
 const trash=cmd==='sergeeh'?[...(await storage.list({prefix:'trash:',limit:701})).entries()].map(([key,value])=>({key:value.key,record:value.record,id:idFor(value.key),trashKey:key})):rows;
 const found=trash.filter(r=>r.id===arg||normalize(titleOf(r.record))===normalize(arg));
 if(found.length!==1)return {text:found.length?'Ижил нэртэй бичлэг байна. /jagsaalt-аас ID-г нь ашиглана уу.':'Яг таарах нэр эсвэл ID олдсонгүй. /jagsaalt, /haih командаар шалгаарай.'};
 const row=found[0];
 if(cmd==='harah')return {text:titleOf(row.record)+'\n'+(row.record.description??row.record.answer),...(row.record.imageUrl?{imageUrl:row.record.imageUrl}:{})};
 return storage.transaction(async txn=>{
  const cached=await txn.get('manage-event:'+event.mid);if(cached)return cached.result;
  let text;
  if(cmd==='ustgah'){
   const record=await txn.get(row.key);if(!record)return {text:'Бичлэг өмнө нь устсан байна.'};
   await txn.put('trash:'+row.key,{key:row.key,record,deletedAt:new Date().toISOString()});await txn.delete(row.key);
   text=`Түр устгалаа: ${titleOf(record)}. Сэргээх: /sergeeh "${row.id}"`;
  }else if(cmd==='sergeeh'){
   if(await txn.get(row.key))return {text:'Ижил нэрээр шинэ бичлэг байна. Шинэ бичлэгийг эхлээд өөр нэртэй болгоно уу.'};
   if(!await txn.get(row.trashKey))return {text:'Бичлэг өмнө нь сэргэсэн байна.'};
   const prefix=row.key.startsWith('info:')?'info:':'faq:',limit=prefix==='info:'?200:500;
   if((await txn.list({prefix,limit:limit+1})).size>=limit)return {text:'Сангийн хязгаарт хүрсэн тул одоогоор сэргээхгүй.'};
   await txn.put(row.key,row.record);await txn.delete(row.trashKey);text='Сэргээлээ: '+titleOf(row.record);
  }else return {text:'Тодорхойгүй команд.'};
  const result={text};await txn.put('manage-event:'+event.mid,{result,expires:now+2*86400000});await scheduleCleanup(txn,now+3600000);return result;
 });
}
export async function backupResponse(storage,token){
 if(!/^[a-f0-9]{64}$/.test(token??''))return new Response('Not found',{status:404});
 const meta=await storage.get('backup:'+token);if(!meta||meta.expires<=Date.now())return new Response('Expired',{status:404});
 const bytes=new Uint8Array(meta.length);let offset=0;
 for(let i=0;i<meta.count;i++){const chunk=await storage.get(`backup-chunk:${token}:${i}`);if(!chunk)return new Response('Unavailable',{status:503});bytes.set(new Uint8Array(chunk),offset);offset+=chunk.byteLength;}
 return new Response(bytes,{headers:{'Content-Type':'application/json;charset=utf-8','Content-Disposition':'attachment; filename="nomadicstep-backup.json"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
}
