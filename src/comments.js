import store from '../data/store.json' with {type:'json'};
import {catalogById,catalogModels,interestReply,resolveCatalog} from './catalog.js';
import {resolveMultiple} from './answers.js';
import {recordUnanswered} from './unanswered.js';
import {recognizeModel,understand} from './ai.js';
import {scheduleCleanup} from './maintenance.js';
import {fold} from './language.js';

const WEEK=7*86400000; // Meta accepts one private reply per comment, within seven days.
const REPEAT=12*60*60*1000;
export const PUBLIC_REPLY='Сайн байна уу! Мэдээллийг чатаар илгээлээ. Messenger-ээ шалгаарай.';

/** "1", "+", "Үнэ?", "мэдээлэл авъя": the reader wants the models and prices. */
export function isInterest(text){
 const q=fold(text);
 return /^[+➕\s]+$/u.test(String(text).trim())||/^(?:1\s?)+$/.test(q)||/^(?:neg|nig|info|inf|medelel|medeelel|une|vne|hed ve|hed|hedve|hed be|une hed ve|une ni|pm|dm|chat|chatar|chataar)(?: (?:avya|avi|avmar|yavulach|yavula|yavulna u|ogoch|ogooch|ugch|uguch|ve|be|u|yu|pls|please))*$/.test(q);
}
export function incomingComments(body,pageId){
 if(body?.object!=='page'||!Array.isArray(body.entry))return [];
 const result=[];
 for(const entry of body.entry){
  if(String(entry.id)!==pageId||!Array.isArray(entry.changes))continue;
  for(const {field,value} of entry.changes){
   if(field!=='feed'||value?.item!=='comment'||(value.verb&&value.verb!=='add')||typeof value.message!=='string'||!/^[\d_]+$/.test(value.comment_id??''))continue;
   const author=String(value.from?.id??'');
   // Never answer the Page itself, or its public reply would start a loop. The Page can appear under either of its IDs.
   if(author===pageId||author===store.pageId||value.message.trim()===PUBLIC_REPLY)continue;
   const created=Number(value.created_time),timestamp=Number.isFinite(created)?(created<1e12?created*1000:created):Date.now();
   if(Date.now()-timestamp>WEEK-3600000)continue;
   result.push({mid:'comment:'+value.comment_id,commentId:value.comment_id,...(/^[\d_]+$/.test(value.post_id??'')?{postId:value.post_id}:{}),...(author?{author}:{}),text:value.message.slice(0,1000),timestamp});
  }
 }
 return result;
}
export async function fetchPost(env,postId){
 if(!postId)return null;
 try{
  const r=await fetch(`https://graph.facebook.com/${env.META_GRAPH_VERSION}/${postId}?fields=message,full_picture`,{headers:{Authorization:`Bearer ${env.META_PAGE_ACCESS_TOKEN}`},signal:AbortSignal.timeout(10000)});
  if(r.ok)return await r.json();
  console.error('comment.post_unavailable',JSON.stringify({httpStatus:r.status}));
 }catch{console.error('comment.post_unavailable');}
 return null;
}
/** A popular post gets many comments, so its photo is looked at once a day. */
async function postModel(storage,env,postId,picture){
 const key='post-model:'+postId,known=await storage.get(key);
 if(known?.expires>Date.now())return catalogById(known.id);
 const model=(await recognizeModel(storage,env,'post:'+postId,picture,[...(await storage.list({prefix:'info:',limit:201})).values()]))?.model??null;
 await storage.put(key,{id:model?.id??null,expires:Date.now()+86400000});
 return model;
}
/** Returns {text}. Empty text means the comment needs no answer (praise, tags, emoji). */
export async function commentReply(storage,env,event,custom){
 const cached=await storage.get('comment-event:'+event.commentId);if(cached)return cached.result;
 const named=catalogModels(event.text),interest=isInterest(event.text);
 let direct=interest?null:resolveMultiple(event.text,custom);
 // Only a question earns a reply: praise and tagged friends must stay unanswered.
 if(direct&&direct.kind!=='answer'&&direct.kind!=='greeting'&&(event.text.includes('?')||/(?:^| )(?:ve|be|we|uu|vv|u|yu|bolohu|bnu|bga ?u|bii)$/.test(fold(event.text)))){
  const understood=await understand(storage,env,event.author??'comments',event.text,custom);if(understood?.kind==='answer')direct=understood;
 }
 if(!interest&&direct.kind!=='answer'){
  if(event.text.includes('?')&&direct.kind!=='greeting')await recordUnanswered(storage,event.text);
  return {text:''};
 }
 const repeatKey=event.author?`commented:${event.author}:${event.postId??''}:${interest?'interest':fold(event.text).slice(0,60)}`:null;
 if(repeatKey&&(await storage.get(repeatKey))?.expires>Date.now())return {text:''};
 let answer=direct;
 // A bare "1" or "үнэ?" is about whatever the post shows.
 if(interest||(!named.length&&['pricing','sizing'].includes(direct.category))){
  const post=await fetchPost(env,event.postId),models=catalogModels(post?.message??'');
  let model=models.length===1?catalogById(models[0].id):null;
  // The caption names no model: look at the photo itself.
  if(!models.length&&post?.full_picture)model=await postModel(storage,env,event.postId,post.full_picture);
  if(model)answer=resolveCatalog(model.name,custom,model.id);
  else if(interest)answer=interestReply(custom);
 }
 const result={text:`Сайн байна уу! Таны сэтгэгдлийн дагуу мэдээлэл илгээлээ.\n\n${answer.text}\n\nЗахиалах бол “Захиалга өгөх”, ажилтантай ярих бол “Ажилтантай холбогдох” гэж бичээрэй.`};
 await storage.put('comment-event:'+event.commentId,{result,expires:Date.now()+2*86400000});
 if(repeatKey)await storage.put(repeatKey,{expires:Date.now()+REPEAT});
 await scheduleCleanup(storage,Date.now()+REPEAT);
 return result;
}
