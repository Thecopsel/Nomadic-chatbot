import {catalogModels,catalogById,effectivePrice} from './catalog.js';
import {rankInformation} from './information.js';
import {resolveMultiple} from './answers.js';
import {socialReply} from './dialogue.js';
import {scheduleCleanup} from './maintenance.js';
import {formatText} from './text-format.js';
import {fold} from './language.js';

const DRAFT_TTL=2*60*60*1000;
const EVENT_TTL=2*86400000;
export const CLOSED_ORDER_TTL=90*86400000;
const MAX_OPEN_PER_SENDER=5;
const STAFF='9152 0402';
const CANCEL='Болих';
const has=(q,pattern)=>new RegExp(`(?:^| )(?:${pattern})(?: |$)`).test(q);
const buttons=titles=>titles.map(title=>({title}));

const BUY='avya|avna|avi|avmar|avah gesen|zahialya|zahialna|zahialmar|zahiali|zahialah gesen|zahialga (?:ogye|oge|ugye|uguy|ugii|ogii|ogno|ogoh|uguh|ogmor|ugmur|hie|hii|hiye|hiiye|hiine|hiih)';
// "Мэдээлэл авъя", "үнэ авъя" зэрэг нь худалдан авах хүсэлт биш.
const NOT_BUY='dara|daraa|bodoj|bodod|ochij|ochod|medelel|une|vne|unin|zurag|zurgig|hayag|utas|dugar|zovlogo|zuvlugu|dans|bish|butsa\\S*|soli\\S*|tsuts\\S*|hyamdral|batalga\\S*';
const QUESTION='u|yu|uu|yuu|ve|be|we|hed|heden|hedn|hedve|yaj|yaz|hezee|heze|hana|yamar|ymar|yagad|bolohu|bhu|bgau|yu ve';
export const isQuestion=text=>/\?/.test(text)||has(fold(text),QUESTION);
export function isOrderIntent(text){
 const q=fold(text);
 return has(q,BUY)&&!has(q,NOT_BUY)&&!isQuestion(text);
}

const COLORS={
 'хар':'har','цагаан':'tsagan|tsagaan|cagan','улаан':'ulan','хөх':'hoh|huh','ногоон':'nogon','шар':'shar','бор':'bor','хүрэн':'huren|hvren',
 'саарал':'saral','ягаан':'yagan','улбар':'ulbar','цэнхэр':'tsenher|cenher','нил':'nil','шаргал':'shargal'
};
const PHONE=/(?<!\d)(?:\+?976[\s-]*)?([6-9](?:[\s-]?\d){7})(?!\d)/;
export function parseSlots(text,records=[]){
 const slots={},phone=text.match(PHONE);
 if(phone)slots.phone=phone[1].replace(/\D/g,'');
 const rest=phone?text.replace(phone[0],' '):text,q=fold(rest);
 const size=q.match(/(?:^| )([2-4]\d|50)(?:tai|toi|tei|iig|ig|g|r|razmer)?(?= |$)/);
 if(size)slots.size=Number(size[1]);
 const colors=Object.entries(COLORS).filter(([,pattern])=>has(q,pattern)).map(([name])=>name);
 if(colors.length)slots.color=colors.join(' ');
 // An administrator-added product is more specific than the four base models ("Хөх балерина").
 const words=rest.replace(/(?<!\d)\d{2}(?!\d)/g,' ');
 const saved=rankInformation(words,records),models=catalogModels(rest);
 if(saved[0]?.exact)slots.model=modelFromRecord(saved[0].record);
 else if(models.length===1)slots.model={id:models[0].id,name:models[0].name};
 return slots;
}
function modelFromRecord(record){const models=catalogModels(record.title);return {id:models.length===1?models[0].id:null,name:record.title,saved:true};}

function sizeProblem(draft){
 const model=draft.model?.id?catalogById(draft.model.id):null;
 if(!model||!draft.size||(draft.size>=model.sizeMin&&draft.size<=model.sizeMax))return null;
 return `${model.name} ${model.sizeMin}–${model.sizeMax} размертай, ${draft.size} энэ хүрээнд орохгүй. Тусгай хэмжээ хийлгэх бол ажилтнаас ${STAFF} дугаараар лавлаарай.`;
}
export function missingSlot(draft){return ['model','size','color','phone'].find(slot=>!draft[slot])??null;}
function summary(draft,custom){
 const price=draft.model.id&&!draft.model.saved?effectivePrice(draft.model.id,custom):null;
 return [`Загвар: ${draft.model.name}`,`Размер: ${draft.size}`,`Өнгө: ${draft.color}`,`Утас: ${draft.phone}`,...(price?[`Үндсэн үнэ: ${price.toLocaleString('en-US')}₮`]:[])].join('\n');
}
function prompt(draft,custom){
 const slot=missingSlot(draft);
 if(slot==='model')return {text:'Ямар загвар захиалах вэ?',quickReplies:buttons(['Оффис','Балерина','Комбо','Үдээстэй',CANCEL])};
 if(slot==='size'){
  const model=draft.model.id?catalogById(draft.model.id):null;
  const sizes=model?Array.from({length:model.sizeMax-model.sizeMin+1},(_,i)=>String(model.sizeMin+i)):[];
  return {text:`${draft.model.name}. Ямар размер авах вэ?`,quickReplies:buttons([...sizes,CANCEL])};
 }
 if(slot==='color')return {text:'Ямар өнгөтэйг авах вэ? Хүссэн өнгөө бичээрэй.',quickReplies:buttons([CANCEL])};
 if(slot==='phone')return {text:'Ажилтан холбогдох утасны дугаараа бичээрэй. Зөвхөн энэ захиалгад ашиглана.',quickReplies:[{phone:true},{title:CANCEL}]};
 return {text:`Захиалгын хүсэлтээ шалгаарай:\n${summary(draft,custom)}\n\nЗөв бол “Тийм” гэж бичээрэй. Засах бол шинэ утгаа бичээрэй.`,quickReplies:buttons(['Тийм',CANCEL])};
}

const draftKey=sender=>'order-draft:'+sender;
const orderKey=number=>'order:'+String(number).padStart(6,'0');
async function saveDraft(storage,sender,draft){
 await storage.put(draftKey(sender),{...draft,expires:Date.now()+DRAFT_TTL});
 await scheduleCleanup(storage,Date.now()+DRAFT_TTL);
}
async function submit(storage,env,event,draft,custom){
 return storage.transaction(async txn=>{
  const orders=[...(await txn.list({prefix:'order:'})).values()];
  if(orders.filter(o=>o.sender===event.sender&&o.status==='new').length>=MAX_OPEN_PER_SENDER){
   await txn.delete(draftKey(event.sender));
   return {text:`Таны ${MAX_OPEN_PER_SENDER} хүсэлт шийдвэрлэгдээгүй байна. Нэмж захиалах бол ажилтантай ${STAFF} дугаараар холбогдоорой.`};
  }
  const number=(await txn.get('order-seq')??0)+1;
  const details=summary(draft,custom);
  await txn.put('order-seq',number);
  await txn.put(orderKey(number),{number,sender:event.sender,details,phone:draft.phone,status:'new',createdAt:new Date().toISOString()});
  await txn.delete(draftKey(event.sender));
  const admins=String(env.ADMIN_PSIDS??'').split(',').map(id=>id.trim()).filter(id=>/^\d+$/.test(id));
  const result={
   text:`Захиалгын хүсэлт №${number} бүртгэгдлээ.\n${details}\n\nАжилтан үлдэгдэл, нийт дүн, дансыг баталгаажуулна. 100% урьдчилгаа төлснөөр захиалга баталгаажиж, 3–7 хоногт гарна. Яаралтай бол ${STAFF}.`,
   ...(env.ADMIN_AUTH_MODE==='psid'&&admins.length?{notify:{to:admins,text:`Шинэ захиалгын хүсэлт №${number}\n${details}\n\nДуусгах: /zahialga ${number} bolson`}}:{})
  };
  await txn.put('order-event:'+event.mid,{result,expires:Date.now()+EVENT_TTL});
  return result;
 });
}

/** Returns a reply, or {reminder} when the message is an ordinary question asked during an order, or null. */
export async function handleOrder(storage,env,event,custom,records){
 const cached=await storage.get('order-event:'+event.mid);if(cached)return cached.result;
 const result=await advance(storage,env,event,custom,records);
 // A retried delivery must not submit the order again or fall through to the FAQ.
 if(result&&event.mid){await storage.put('order-event:'+event.mid,{result,expires:Date.now()+EVENT_TTL});await scheduleCleanup(storage,Date.now()+EVENT_TTL);}
 return result;
}
async function advance(storage,env,event,custom,records){
 const text=event.text.trim(),q=fold(text);
 const stored=await storage.get(draftKey(event.sender)),draft=stored?.expires>Date.now()?stored:null;
 if(text.startsWith('/'))return null;
 // An answer the administrator wrote for exactly this message always wins over starting an order.
 if(!draft&&(!isOrderIntent(text)||custom.some(r=>fold(r.question)===q)))return null;
 if(draft&&has(q,'bolih|bolyo|boliyo|bolii|tsutslah|tsutsal|tsutslaya|heregui|avahgui|cancel|boli')){
  await storage.delete(draftKey(event.sender));
  return {text:'За, захиалгын хүсэлтийг цуцаллаа. Өөр асуух зүйл байвал бичээрэй.'};
 }
 let current=draft??{};
 if(!draft){
  const saved=await storage.get('context:'+event.sender),context=saved?.expires>Date.now()?saved:null;
  const record=records.find(r=>r.id===context?.selected),model=context?.catalogModel?catalogById(context.catalogModel):null;
  if(record)current={model:modelFromRecord(record)};
  else if(model)current={model:{id:model.id,name:model.name}};
 }
 const expected=draft?missingSlot(draft):null;
 const reminder=()=>({reminder:'Захиалгаа үргэлжлүүлэх бол: '+prompt(current,custom).text,quickReplies:prompt(current,custom).quickReplies});
 if(draft&&isQuestion(text))return reminder();
 if(draft&&!expected){
  if(/^(?:tim|tiim|tiin|za|ok|okei|okay|zov|zuv|batlah|batalya|bolno|yes|tim zov|za tim)$/.test(q))return submit(storage,env,event,draft,custom);
  if(/^(?:ugui|ugu|uguy|buru|no)$/.test(q))return {...prompt(draft,custom),text:'Аль хэсгийг засах вэ? Жишээ нь “39 размер” эсвэл “хар өнгө” гэж бичээрэй. Захиалахгүй бол “Болих” гэж бичнэ үү.'};
 }
 const slots=parseSlots(text,records);
 if(draft&&!Object.keys(slots).length){
  const faq=resolveMultiple(text,custom);
  if(expected==='color'&&text.length<=60&&!socialReply(text,null)&&(faq.kind!=='answer'||faq.category==='design'))slots.color=formatText(text);
  else if(faq.kind==='answer'||faq.kind==='greeting'||socialReply(text,null))return reminder();
  else return prompt(draft,custom);
 }
 current={...current,...slots};
 const problem=sizeProblem(current);
 if(problem)delete current.size;
 await saveDraft(storage,event.sender,current);
 const next=prompt(current,custom);
 return problem?{...next,text:problem+'\n\n'+next.text}:next;
}

const STATUS={new:'шинэ',done:'дууссан',cancelled:'цуцалсан'};
export async function orderCommand(storage,text){
 const [,number,action]=text.trim().match(/^\/zahialga(?:\s+(\d+))?(?:\s+(\S+))?\s*$/i)??[null,null,'?'];
 const usage='Формат:\n/zahialga — шинэ захиалгууд\n/zahialga 12 — дэлгэрэнгүй\n/zahialga 12 bolson — дууссан\n/zahialga 12 tsutslah — цуцлах';
 if(!number){
  if(action)return {text:usage};
  const open=[...(await storage.list({prefix:'order:'})).values()].filter(o=>o.status==='new');
  if(!open.length)return {text:'Шинэ захиалгын хүсэлт алга.'};
  return {text:`Шинэ захиалгын хүсэлт: ${open.length}\n\n`+open.slice(0,8).map(o=>`№${o.number} · ${o.createdAt.slice(0,10)}\n${o.details}`).join('\n\n')+(open.length>8?`\n\nЭхний 8-г харууллаа. Дуусгасны дараа дараагийнх нь гарна.`:'')+'\n\nДуусгах: /zahialga дугаар bolson'};
 }
 const status={bolson:'done',tsutslah:'cancelled',tsutsal:'cancelled'}[action?.toLowerCase()];
 if(action&&!status)return {text:usage};
 return storage.transaction(async txn=>{
  const key=orderKey(Number(number)),order=await txn.get(key);
  if(!order)return {text:`№${number} захиалга олдсонгүй.`};
  if(!status)return {text:`Захиалга №${order.number} (${STATUS[order.status]})\n${order.createdAt.slice(0,10)}\n${order.details}`};
  await txn.put(key,{...order,status,closedAt:Date.now()});
  return {text:`Захиалга №${order.number}: ${STATUS[status]}.`};
 });
}
export async function pruneClosedOrders(storage,now){
 for(const [key,order] of await storage.list({prefix:'order:'}))if(order.closedAt&&order.closedAt+CLOSED_ORDER_TTL<=now)await storage.delete(key);
}
