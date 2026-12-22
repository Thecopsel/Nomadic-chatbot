import {resolveCatalog,catalogFollowup} from './catalog.js';
import {fold,tokens} from './language.js';
import {resolveMultiple} from './answers.js';
import {scheduleCleanup} from './maintenance.js';
import {rankInformation,facetWords} from './information.js';
import {socialReply} from './dialogue.js';
import {understand} from './ai.js';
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
export async function answerConversation(storage,event,custom,records,env={}){
 const now=Date.now(),key='context:'+event.sender,stored=await storage.get(key);
 const context=stored?.expires>now?stored:null;
 const text=event.text,query=fold(text);
 const social=socialReply(text,context);if(social){if(social.resetContext){await storage.put(key,{expires:0});await storage.put('reply-detail:'+event.sender,{expires:0});}return {text:social.text,preserveDetails:true,...(social.quickReplies?{quickReplies:social.quickReplies}:{})};}
 const faq=resolveMultiple(text,custom);
 const remember=async data=>{await storage.put(key,{...data,expires:now+TTL});await scheduleCleanup(storage,now+TTL);};
 const getRecord=id=>records.find(r=>r.id===id);
 if(/^[1-8]$/.test(query)&&context?.choices){const id=context.choices[Number(query)-1],chosen=getRecord(id);if(chosen){await remember({selected:chosen.id});return informationReply(chosen);}return {text:'Сонголтын хугацаа дууссан байна. Загварын нэрээ дахин бичнэ үү.'};}
 if(faq.kind==='greeting'||(faq.kind==='answer'&&(faq.category==='contact'||(faq.custom&&fold(text)===fold(faq.question)))))return {text:faq.text};
 const catalogFollow=context?.catalogModel&&catalogFollowup(text)?resolveCatalog(text,custom,context.catalogModel):null;
 const candidates=rankInformation(text,records),top=candidates[0];
 const selected=context?.selected?getRecord(context.selected):null;
 const terms=tokens(text).filter(t=>!['zurag','haruul','ug','tailbar','medeelel'].includes(t));
 const followup=terms.length===0||terms.every(t=>facetWords.has(t));
 if(selected&&followup){
  if(/zurag|zurg/.test(query)){await remember({selected:selected.id});return informationReply(selected);}
  if(faq.kind==='answer'){await remember({selected:selected.id});return facetReply(selected,faq);}
  if(!terms.length){await remember({selected:selected.id});return informationReply(selected);}
 }
 if(top){
  if(top.exact||candidates.length===1||top.score-candidates[1].score>.12){
   const record=top.record;await remember({selected:record.id});
   if(!top.exact&&faq.kind==='answer'&&categoryMarkers[faq.category]&&tokens(text).some(t=>facetWords.has(t)))return facetReply(record,faq);
   return informationReply(record);
  }
  const options=candidates.slice(0,8);await remember({choices:options.map(x=>x.record.id)});
  return {text:'Аль загварын мэдээлэл хэрэгтэй вэ? Нэр эсвэл дугаарыг бичээрэй:\n'+options.map((x,i)=>`${i+1}. ${x.record.title}`).join('\n')};
 }
 if(records.length&&/(zagvar|buteegdehuun|songolt)/.test(query)&&!/une|razmer|material/.test(query)){
  const options=records.slice(0,8);await remember({choices:options.map(x=>x.id)});
  return {text:'Мэдээлэл нь бүртгэлтэй загварууд (бэлэн үлдэгдлийн баталгаа биш):\n'+options.map((x,i)=>`${i+1}. ${x.title}`).join('\n')+'\nНэр эсвэл дугаарыг бичээрэй.'};
 }
 if(faq.catalogModel){await remember({catalogModel:faq.catalogModel});return {...faq};}
 if(!selected&&catalogFollow){await remember({catalogModel:catalogFollow.catalogModel});return {...catalogFollow};}
 if(faq.kind==='unknown'||faq.kind==='clarify'){
  const understood=await understand(storage,env,event.sender,text,custom,context?.catalogModel);
  if(understood){if(understood.catalogModel)await remember({catalogModel:understood.catalogModel});return understood;}
 }
 return {text:faq.text,kind:faq.kind};
}
