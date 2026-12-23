import {resolveCatalog,catalogFollowup} from './catalog.js';
import {fold,tokens} from './language.js';
import {resolveMultiple} from './answers.js';
import {scheduleCleanup} from './maintenance.js';
import {rankInformation,facetWords} from './information.js';
import {clarify,socialReply} from './dialogue.js';
import {converse,prepared,recentTurns} from './chat-ai.js';
import {recordUnanswered} from './unanswered.js';
import {catalogById,modelCards} from './catalog.js';
import {STAFF_BUTTON} from './setup.js';
const TTL=30*60*1000;
const informationReply=r=>({text:r.description,...(r.imageUrl?{imageUrl:r.imageUrl}:{})});
const categoryMarkers={pricing:['une','hyamdral','togrog'],sizing:['razmer','hemjee','sm'],delivery:['hurgelt','oron nutag'],ordering:['zahialga','tolbor','dans'],material:['material','noos','esgii']};
function facetReply(record,faq){
 const markers=categoryMarkers[faq.category]??[];
 const chunks=record.description.split(/\n|(?<=[.!?])\s+/u).filter(Boolean);
 const lines=chunks.filter(line=>markers.some(marker=>fold(line).includes(fold(marker))));
 if(lines.length)return {text:record.title+'\n'+lines.join('\n')};
 return {text:record.title+' — энэ үзүүлэлт тусад нь баталгаажаагүй. Ажилтнаас 9152 0402 дугаараар лавлаарай.'};
}
// settled: the stored answer is complete as it is and goes before a prepared one.
async function storedAnswer(storage,event,custom,records){
 const now=Date.now(),key='context:'+event.sender,stored=await storage.get(key);
 const context=stored?.expires>now?stored:null;
 const text=event.text,query=fold(text);
 const social=socialReply(text,context);if(social){if(social.resetContext){await storage.put(key,{expires:0});await storage.put('reply-detail:'+event.sender,{expires:0});}return {text:social.text,preserveDetails:true,settled:/^(?:greeting|thanks|bye|ack)$/.test(social.group),...(social.quickReplies?{quickReplies:social.quickReplies}:{})};}
 const faq=resolveMultiple(text,custom);
 const remember=async data=>{await storage.put(key,{...data,expires:now+TTL});await scheduleCleanup(storage,now+TTL);};
 const getRecord=id=>records.find(r=>r.id===id);
 if(/^[1-8]$/.test(query)&&context?.choices){const id=context.choices[Number(query)-1],chosen=getRecord(id);if(chosen){await remember({selected:chosen.id});return {...informationReply(chosen),settled:true};}return {settled:true,text:'Сонголтын хугацаа дууссан байна. Загварын нэрээ дахин бичнэ үү.'};}
 if(faq.kind==='greeting'||(faq.kind==='answer'&&(faq.category==='contact'||(faq.custom&&fold(text)===fold(faq.question)))))return {text:faq.text,settled:faq.kind==='greeting'||fold(text)===fold(faq.question??'')};
 const catalogFollow=context?.catalogModel&&catalogFollowup(text)?resolveCatalog(text,custom,context.catalogModel):null;
 const candidates=rankInformation(text,records),top=candidates[0];
 const selected=context?.selected?getRecord(context.selected):null;
 const terms=tokens(text).filter(t=>!['zurag','haruul','ug','tailbar','medeelel'].includes(t));
 const followup=terms.length===0||terms.every(t=>facetWords.has(t));
 if(selected&&followup){
  if(/zurag|zurg/.test(query)){await remember({selected:selected.id});return {...informationReply(selected),settled:true};}
  if(faq.kind==='answer'){await remember({selected:selected.id});return facetReply(selected,faq);}
  if(!terms.length){await remember({selected:selected.id});return informationReply(selected);}
 }
 if(top){
  if(top.exact||candidates.length===1||top.score-candidates[1].score>.12){
   const record=top.record;await remember({selected:record.id});
   if(!top.exact&&faq.kind==='answer'&&categoryMarkers[faq.category]&&tokens(text).some(t=>facetWords.has(t)))return facetReply(record,faq);
   return {...informationReply(record),settled:top.exact||/zurag|zurg/.test(query)};
  }
  const options=candidates.slice(0,8);await remember({choices:options.map(x=>x.record.id)});
  return {text:'Аль загварын мэдээлэл хэрэгтэй вэ? Нэр эсвэл дугаарыг бичээрэй:\n'+options.map((x,i)=>`${i+1}. ${x.record.title}`).join('\n')};
 }
 if(records.length&&/(zagvar|buteegdehuun|songolt)/.test(query)&&!/une|razmer|material/.test(query)){
  const options=records.slice(0,8);await remember({choices:options.map(x=>x.id)});
  return {text:'Мэдээлэл нь бүртгэлтэй загварууд (бэлэн үлдэгдлийн баталгаа биш):\n'+options.map((x,i)=>`${i+1}. ${x.title}`).join('\n')+'\nНэр эсвэл дугаарыг бичээрэй.'};
 }
 if(faq.catalogModel){await remember({catalogModel:faq.catalogModel});return {...faq,settled:plain(text,faq)};}
 if(!selected&&catalogFollow){await remember({catalogModel:catalogFollow.catalogModel});return {...catalogFollow,settled:plain(text,catalogFollow)};}
 return {text:faq.text,kind:faq.kind,settled:plain(text,faq)};
}
// A short question with a confirmed answer: "балерина үнэ", "хаяг".
const plain=(text,reply)=>reply.kind==='answer'&&fold(text).split(' ').length<=3&&!/баталгаажаагүй|ажилтн|лавла/i.test(reply.text);
export async function answerConversation(storage,event,custom,records,env={},onStart){
 const key='context:'+event.sender,before=await storage.get(key),context=before?.expires>Date.now()?before:null;
 const text=event.text,social=socialReply(text,context),selected=records.find(r=>r.id===context?.selected),model=catalogById(context?.catalogModel);
 const keep=async(modelId)=>{const {choices,...kept}=context??{};await storage.put(key,{...kept,...(modelId?{catalogModel:modelId,selected:undefined}:{}),expires:Date.now()+TTL});await scheduleCleanup(storage,Date.now()+TTL);};
 const turns=await recentTurns(storage,event.sender);
 // A number picks from the list just shown, and an open listing keeps its own follow-ups.
 const talk=/^[1-8]$/.test(fold(text))||selected||social&&!['greeting','thanks','bye'].includes(social.group)?null:prepared(text,{custom,records,model,turns});
 const say=async()=>{
  await keep(talk.model);
  if(talk.unsure)await recordUnanswered(storage,text);
  const shown=talk.photo?modelCards(records,custom).filter(c=>!talk.model||c.title===catalogById(talk.model).name):[];
  return {text:talk.text,preserveDetails:true,...(shown.length?{cards:shown}:{}),...(talk.unsure?{quickReplies:[{title:STAFF_BUTTON}]}:social?.quickReplies?{quickReplies:social.quickReplies}:{})};
 };
 if(talk?.sure)return talk.ids.includes('callstaff')?{staff:true}:say();
 const {settled,...stored}=await storedAnswer(storage,event,custom,records);
 if(settled)return stored;
 // AI is the last resort: anything the shop's own knowledge can answer, even roughly, is answered from it.
 if(talk?.usable)return say();
 if(stored.kind!=='unknown'&&stored.kind!=='clarify')return stored;
 if(talk?.guess)return say();
 if(fold(text).split(' ').length<=2){await recordUnanswered(storage,text);return stored.kind==='clarify'?stored:clarify(turns.length);}
 console.log('ai.needed',JSON.stringify({found:talk?.ids??[],unknown:talk?.unknown.length??null,left:talk?.left??[]}));
 const written=await converse(storage,env,event.sender,event.text,{custom,records,model:selected?{name:selected.title}:model,hints:talk?[talk.text]:[],onStart});
 if(!written){await recordUnanswered(storage,text);return stored.kind==='clarify'?stored:clarify(turns.length);}
 if(written.staff)return {staff:true};
 // The list the stored answer would have shown was never sent, so its numbers must not be remembered.
 await keep(written.model?.id);
 if(written.unsure)await recordUnanswered(storage,event.text);
 const wanted=/зураг|зургийг|харуул|үзүүл/i.test(written.meaning)?modelCards(records,custom).filter(c=>!written.model||c.title===written.model.name):[];
 return {text:written.reply,preserveDetails:true,...(wanted.length?{cards:wanted}:{}),...(written.unsure?{quickReplies:[{title:STAFF_BUTTON}]}:{})};
}
