import store from '../data/store.json' with {type:'json'};
import {catalogById,catalogModels,interestReply,resolveCatalog} from './catalog.js';
import {resolveMultiple} from './answers.js';
import {recordUnanswered} from './unanswered.js';
import {nextReset,recognizeModel,resting} from './ai.js';
import {converse,prepared} from './chat-ai.js';
import {scheduleCleanup} from './maintenance.js';
import {fold} from './language.js';
import {understand} from './talk-words.js';

const WEEK=7*86400000; // Meta accepts one private reply per comment, within seven days.
const REPEAT=30*1000; // Only an accidental double post is ignored; someone who asks again gets an answer again.
const THANKED=12*60*60*1000;
// Meta blocks a Page that posts the same words under many comments (error 368).
export const PUBLIC_REPLIES=[
 'Чатаар илгээлээ ❤️',
 'Сайн байна уу! Хариуг тань чатаар илгээлээ ❤️',
 'Асуусанд баярлалаа ❤️ Чатаар илгээлээ, хараарай.',
 'Танд чатаар хариу илгээлээ ❤️',
 'Сонирхсонд баярлалаа! Чатаар тань илгээлээ ❤️',
 'Сайн уу! Мэдээллээ чатаар илгээлээ ❤️ Асуух зүйл байвал тэндээ бичээрэй.',
 '❤️ Чатаар илгээлээ, Messenger-ээ нээгээрэй.'
];
export const NOT_DELIVERED='Танд чатаар бичиж чадсангүй. Бидэн рүү Messenger-ээр бичээрэй, шууд хариулъя ❤️';
export const publicReply=commentId=>PUBLIC_REPLIES[[...String(commentId)].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,7)%PUBLIC_REPLIES.length];
/** After a 368 block, public replies rest: 1 hour, doubling up to a day. Private replies go on. */
export async function publicPause(storage,outcome){
 const key='public-pause',row=await storage.get(key),now=Date.now();
 if(outcome==='blocked'){const hours=Math.min(24,(row?.hours??.5)*2);await storage.put(key,{until:now+hours*3600000,hours});}
 else if(outcome==='sent'){if(row)await storage.delete(key);}
 return {allowed:!(row?.until>now)};
}

/** "1", "+", "Үнэ?", "мэдээлэл авъя": the reader wants the models and prices. */
export function isInterest(text){
 const q=fold(text);
 return /^[+➕\s]+$/u.test(String(text).trim())||/^(?:1\s?)+$/.test(q)||/^(?:neg|nig|info|inf|medelel|medeelel|une|vne|hed ve|hed|hedve|hed be|une hed ve|une ni|pm|dm|chat|chatar|chataar)(?: (?:avya|avi|avmar|yavulach|yavula|yavulna u|ogoch|ogooch|ugch|uguch|ve|be|u|yu|pls|please))*$/.test(q);
}
/** Facebook puts the name of the person answered in front of a reply: “Бат Болд үнэ хэд вэ”. */
export function withoutName(text){
 const name=/^@?\p{Lu}[\p{L}.-]+\s+\p{Lu}[\p{L}.-]+\s+(?=\S)/u.exec(text)?.[0];
 return name&&!isInterest(name)&&!catalogModels(name).length&&!understand(name.replace(/solongo(?=\s)|солонго(?=\s)/iu,'')).found.size?text.slice(name.length):text;
}
export function incomingComments(body,pageId){
 if(body?.object!=='page'||!Array.isArray(body.entry))return [];
 const result=[];
 for(const entry of body.entry){
  if(String(entry.id)!==pageId||!Array.isArray(entry.changes))continue;
  for(const {field,value} of entry.changes){
   if(field!=='feed'||value?.item!=='comment'||(value.verb&&value.verb!=='add')||typeof value.message!=='string'||!/^[\d_]+$/.test(value.comment_id??'')){console.log('comment.ignored',JSON.stringify({field,item:value?.item,verb:value?.verb}));continue;}
   const author=String(value.from?.id??'');
   // Never answer the Page itself, or its public reply would start a loop. The Page can appear under either of its IDs.
   if(author===pageId||author===store.pageId||[...PUBLIC_REPLIES,NOT_DELIVERED].includes(value.message.trim()))continue;
   const created=Number(value.created_time),timestamp=Number.isFinite(created)?(created<1e12?created*1000:created):Date.now();
   if(Date.now()-timestamp>WEEK-3600000)continue;
   result.push({mid:'comment:'+value.comment_id,commentId:value.comment_id,...(/^[\d_]+$/.test(value.post_id??'')?{postId:value.post_id}:{}),...(author?{author}:{}),text:(value.parent_id&&value.parent_id!==value.post_id?withoutName(value.message):value.message).slice(0,1000),timestamp});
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
/** A popular post gets many comments, so its photo is looked at once; an unclear one again the next day. */
async function postModel(storage,env,postId,picture){
 const key='post-model:'+postId,known=await storage.get(key);
 if(known?.expires>Date.now())return catalogById(known.id);
 const model=(await recognizeModel(storage,env,'post:'+postId,picture,[...(await storage.list({prefix:'info:',limit:201})).values()]))?.model??null;
 await storage.put(key,{id:model?.id??null,expires:model?Date.now()+30*86400000:resting()?nextReset():Date.now()+86400000});
 return model;
}
/** The one model a post is about, from its caption or, when that names none, from its photo. */
async function modelOfPost(storage,env,postId){
 const post=await fetchPost(env,postId),models=catalogModels(post?.message??'');
 if(models.length)return models.length===1?catalogById(models[0].id):null;
 return post?.full_picture?postModel(storage,env,postId,post.full_picture):null;
}
const PRAISE=/^(?:(?:mash|yamar|ymar|unen|yostoi|ih|sh+de|shd|daa?|da|dee|de|ve|be|ym|yum|yumaa|yuma|bna|baina|bn|ni|n|ene|tanai|gutal|gutluud|gutlud|aa?|oo?|goy\w*|goyo\w*|saihan|saihn|gaihaltai|gaihmshig|mundag|super|wow|vau|hoorhon|horhon|huurhun|amjilt|bayar|hurgey|hurgiye|hvrgie|hurgie) ?)+$/;
const PRAISE_WORD=/(?:^| )(?:goy|saihan|saihn|gaihaltai|gaihmshig|mundag|super|wow|vau|horhon|huurhun|amjilt|bayar)/;
/** Plain compliments and tagged friends are too common to spend AI on. */
export const isPraise=text=>{const q=fold(text);return !text.includes('?')&&PRAISE.test(q)&&PRAISE_WORD.test(q);};
const isTag=text=>/^(?:@?\p{Lu}[\p{L}.-]*[\s,]*){2,5}$/u.test(text.trim())&&!/^\p{Lu}+$/u.test(text.replace(/[^\p{L}]/gu,''));
const THANKS=['Баярлалаа, ийм үг сонсоход урамтай байна!','Маш их баярлалаа!','Баярлалаа, таалагдсанд баяртай байна.'];
const looksLikeQuestion=text=>text.includes('?')||/(?:^| )(?:ve|be|we|uu|vv|u|yu|bolohu|bnu|bga ?u|bii)$/.test(fold(text));
/** Returns {text, publicText}: text goes to the commenter's Messenger, publicText under the comment. Both empty: no answer (tagged friends, emoji). */
export async function commentReply(storage,env,event,custom){
 const cached=await storage.get('comment-event:'+event.commentId);if(cached)return cached.result;
 const none={text:''};
 const interest=isInterest(event.text);
 // Not "commented:": keys an older version stored under that prefix last 12 hours and would still silence people.
 const repeatKey=event.author?`replied:${event.author}:${event.postId??''}:${interest?'interest':fold(event.text).slice(0,60)}`:null;
 if(repeatKey&&(await storage.get(repeatKey))?.expires>Date.now()){console.log('comment.repeat_skipped');return none;}
 let result=none;
 if(interest){
  const model=await modelOfPost(storage,env,event.postId);
  result=privately(event,(model?resolveCatalog(model.name,custom,model.id):null)??interestReply(custom));
 }else{
  const direct=resolveMultiple(event.text,custom),named=catalogModels(event.text).length;
  const known=direct.kind==='answer';
  if(!known&&isTag(event.text))return none;
  if(isPraise(event.text)){
   if(!event.author)return none;
   result={text:'',publicText:THANKS[event.commentId.length?Number(event.commentId.at(-1))%THANKS.length||0:0]};
   await storage.put('comment-event:'+event.commentId,{result,expires:Date.now()+2*86400000});if(repeatKey)await storage.put(repeatKey,{expires:Date.now()+THANKED});await scheduleCleanup(storage,Date.now()+THANKED);
   return result;
  }
  const records=[...(await storage.list({prefix:'info:',limit:201})).values()];
  const about=prepared(event.text,{custom,records}),needsModel=about?.ids.some(id=>/^c-(?:price|size|fits|color|count)$/.test(id));
  const bare=(known||needsModel)&&!named&&(needsModel||['pricing','sizing'].includes(direct.category)),model=bare||looksLikeQuestion(event.text)&&!named&&!about?.sure?await modelOfPost(storage,env,event.postId):null;
  const talk=about&&model?prepared(event.text,{custom,records,model}):about;
  // AI is the last resort: small talk is settled here, and a short remark that asks nothing gets no answer.
  const chat=talk?.ids.includes('nice')&&!looksLikeQuestion(event.text)?'nice':talk?.sure&&talk.ids.find(id=>/^(?:mood|thanks|bye|nice|love|joke|think|wait|laugh|noneed)$/.test(id));
  if(chat){if(!event.author||!/^(?:thanks|nice|love)$/.test(chat))return none;}
  else if(!known&&!talk&&!looksLikeQuestion(event.text)&&fold(event.text).split(' ').length<=3)return none;
  const written=chat?{kind:'praise',reply:THANKS[Number(event.commentId.at(-1))%THANKS.length||0]}:(talk?.sure||talk?.usable||talk?.guess&&!known)?{kind:'question',reply:talk.text,unsure:talk.unsure}:known?null:await converse(storage,env,'comment:'+(event.author??'unknown'),event.text,{custom,records,model,comment:true,hints:talk?[talk.text]:[]});
  // Only a known author gets a public thank-you: the Page's own comments must never start a loop.
  if(written?.kind==='praise')result=event.author&&!written.unsure&&!/\d/.test(written.reply)?{text:'',publicText:written.reply.slice(0,300)}:none;
  else if(written?.kind==='question')result={text:`Сайн байна уу! ${written.reply.replace(/^Сайн байна уу[!,.?]?\s*/,'')}\n\nЭндээс үргэлжлүүлээд асуугаарай, хариулаад байя.`,publicText:publicReply(event.commentId)};
  else if(!written&&!known&&looksLikeQuestion(event.text))result=privately(event,interestReply(custom)); // Nobody who asked is left without an answer.
  else if(!written&&known)result=privately(event,bare&&model?resolveCatalog(model.name,custom,model.id):direct);
  if(written?.kind==='question'?written.unsure:!known&&!written&&event.text.includes('?')&&direct.kind!=='greeting')await recordUnanswered(storage,event.text);
 }
 if(!result.text&&!result.publicText)return none;
 await storage.put('comment-event:'+event.commentId,{result,expires:Date.now()+2*86400000});
 if(repeatKey)await storage.put(repeatKey,{expires:Date.now()+REPEAT});
 await scheduleCleanup(storage,Date.now()+REPEAT);
 return result;
}
const privately=(event,answer)=>({text:`Сайн байна уу! Таны сэтгэгдлийн дагуу мэдээлэл илгээлээ.\n\n${answer.text}\n\nЗахиалах бол “Захиалга өгөх”, ажилтантай ярих бол “Ажилтантай холбогдох” гэж бичээрэй.`,publicText:publicReply(event.commentId)});
