import {formatText,friendlyText} from './text-format.js';
import {fold} from './language.js';
import {scheduleCleanup} from './maintenance.js';
export const isDetailRequest=text=>/^\/?(delgerengui|details|butneer ni|bugdiig ni)$/.test(fold(text));
export async function detailReply(storage,event){
 if(!isDetailRequest(event.text))return null;
 const item=await storage.get('reply-detail:'+event.sender);
 if(!item||item.expires<=Date.now())return {text:'Аль мэдээллийг дэлгэрэнгүй үзэх вэ? Асуулт эсвэл загварын нэрээ бичээрэй.'};
 return {...item.reply,text:formatText(item.reply.text)};
}
function previewText(text){
 const first=text.split(/\n\n/)[0];
 if(first.length>=100&&first.length<=340)return first;
 const sentences=text.split(/\n+|(?<=[.!?])\s+(?!\d)/u).filter(Boolean);
 let summary='';
 for(const sentence of sentences){const next=(summary?summary+' ':'')+sentence.trim();if(next.length>340)break;summary=next;if(summary.length>130)break;}
 if(!summary)summary='Тайлбар урт байгаа тул бүтэн мэдээллийг дэлгэрүүлж үзээрэй.';
 const caution=sentences.find(s=>/баталгаажаагүй|баталгаажуул|амлахгүй|эмчилгээ.*биш|ерөнхий зөвлөгөө/.test(s));
 if(caution&&!summary.includes(caution.trim())&&(summary+' '+caution.trim()).length<=480)summary+='\n'+caution.trim();
 return summary;
}
export async function presentReply(storage,event,reply){
 const result={...reply,text:friendlyText(reply.text)};
 if(event.text.trim().startsWith('/')||isDetailRequest(event.text)||result.preserveDetails)return result;
 await storage.put('reply-detail:'+event.sender,{reply:result,expires:Date.now()+30*60*1000});await scheduleCleanup(storage,Date.now()+30*60*1000);
 if(result.text.length<=450)return result;
 return {...result,text:'Товч мэдээлэл:\n'+previewText(result.text)+'\n\n“Дэлгэрэнгүй” гэж бичвэл бүтнээр нь харуулъя.'};
}
