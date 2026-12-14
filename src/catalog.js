import catalog from '../data/confirmed-catalog.json' with {type:'json'};
import knowledge from '../data/felt-footwear-knowledge.json' with {type:'json'};
import {fold,tokens} from './language.js';
const byId=new Map(knowledge.records.map(r=>[r.id,r]));
const modelWords={office:['оффис','офис','office'],balerina:['balerina','ballerina','valerina','blerina'],combo:['kombo','combo'],lace:['udeestei','udeeste','vdeestei','vdeeste','uyaatai','uyatai','hagas tur','hagas tvr']};
export function catalogModelForFaq(id){return catalog.models.find(m=>[m.priceFaqId,m.sizeFaqId,m.detailFaqId].includes(id))?.id??null;}
export function catalogModels(text){
 const q=fold(text);
 return catalog.models.filter(m=>modelWords[m.id].map(fold).some(word=>new RegExp('(?:^| )'+word).test(q)));
}
function facets(text){
 const q=fold(text),ts=tokens(text),has=word=>ts.includes(word);
 const explicitPrice=has('une')||/(?:^| )(?:hedin|hedim|hediim|hed|hedve|hedeer|price|vne)(?: |$)/.test(q);
 const size=has('razmer')||/hemje|size|razmer|sm eer|santimetr/.test(q)||/(?:^| )\d{2}(?:tai|toi)?(?: |$)/.test(q);
 const price=has('une')||(!size&&explicitPrice);
 return {price,size};
}
export function catalogFollowup(text){
 const ts=tokens(text),q=fold(text);
 return ts.length>0&&ts.every(t=>['une','razmer','size','hedin','hedim','hediim','songolt','belen','ongo','avya','avna','medeh','zurag','haruul','ug','ene','ter'].includes(t)||/^\d{2}(tai|toi)?$/.test(t))&&!/soli|butsa/.test(q);
}
export function resolveCatalog(text,custom=[],selectedModel=null){
 const explicit=catalogModels(text),models=explicit.length?explicit:catalog.models.filter(m=>m.id===selectedModel);
 if(!models.length)return null;
 if(/(?:^| )(?:sm|cm|santimetr)(?: |$)|\d(?:sm|cm)(?: |$)/.test(fold(text)))return null;
 const q=fold(text),{price,size}=facets(text);
 // These are separate facts: never answer delivery, materials, refunds or stock with a catalog price/range.
 if(/hurg|hyrg|hvrg|soli|butsa|ulavch|material|noos|uga|ortoped|halti|jin|honog|hugats|urdchil|zeel|dans|tsag|batalga/.test(q))return null;
 const availability=/(?:^| )(?:belen|bga|baigaa|bnu)(?: |$)/.test(q)||q.includes('uldegdel');
 const color=/(?:^| )ongo/.test(q),image=/zurag|zurg|video/.test(q);
 if(image)return null;
 const genericOnly=tokens(text).every(t=>/^(?:ofis|offis|office|balerina|ballerina|valerina|kombo|combo|udestei|vdestei|udeestei|vdeestei|hagas|tur|tvr|uya|gutal|gutl|zagvar|medelel|tailbar|avya)/.test(t));
 if(!price&&!size&&!availability&&!color&&!genericOnly&&!q.includes('zuzai'))return null;
 const replies=models.map(m=>{
  let id=price&&!size&&!color?m.priceFaqId:size&&!price&&!color?m.sizeFaqId:m.detailFaqId;
  if(q.includes('zuzai')&&m.id!=='balerina')return null;
  const base=byId.get(id),override=custom.find(r=>fold(r.question)===fold(base.question));
  if(override)return {text:override.answer,recordId:override.id??override.key??override.question,question:override.question,custom:true};
  let answer=base.answer;
  const number=q.match(/(?:^| )(\d{2})(?:tai|toi)?(?: |$)/)?.[1];
  if(size&&number){const n=Number(number);answer=(n>=m.sizeMin&&n<=m.sizeMax?`${m.name}ын ${n} размер нь бүртгэлтэй ${m.sizeMin}–${m.sizeMax} хүрээнд багтана.`:`${m.name}ын бүртгэлтэй размер ${m.sizeMin}–${m.sizeMax}; ${n} размер энэ хүрээнд орохгүй. Тусгай хэмжээ хийх боломжийг ажилтнаас лавлаарай.`)+(price?` Үндсэн үнэ ${m.basePrice.toLocaleString('en-US')}₮.`:'')+' Бэлэн үлдэгдлийг ажилтнаас шалгуулна.';}
  if(availability&&!answer.includes('үлдэгд'))answer+=' Бодит үлдэгдэл харах боломжгүй тул бэлэн эсэхийг ажилтнаас лавлаарай.';
  if(color&&m.id!=='balerina')answer+=' Тухайн загварын өнгөний жагсаалт баталгаажаагүй; хүссэн өнгөө ажилтанд хэлээрэй.';
  return {text:answer,recordId:id,question:base.question,category:base.category};
 });
 if(replies.some(r=>!r))return null;
 if(replies.length===1)return {...replies[0],kind:'answer',confidence:1,catalogModel:models[0].id};
 return {text:replies.map(r=>r.text).join('\n'),kind:'answer',recordIds:replies.map(r=>r.recordId)};
}

export function resolveConfirmedPolicy(text,custom=[]){
 const q=fold(text);
 if(/butsa|tsuts|hurg|hadgal|soli|batalga|uldegdel/.test(q))return null;
 let id;
 if(/huvaj|huvan|huvaaj|huvaan|hesegchlen/.test(q)&&/tol/.test(q))id='felt-052';
 else if(/store ?pay|storp[eэ]i|storp[eэ]y|storp[eэ]|pocket|lendpay|ze[l]?in app|zelin app|zeliin app/.test(q))id='felt-052';
 else if((/urdchil/.test(q)&&!/heze|honog|hugatsa|ehleh/.test(q))||(/(?:^| )tal(?: |$)/.test(q)&&/mong|tol/.test(q)&&/ehl|urd/.test(q))||/dara.*tol|tol.*dara|avahda.*tol/.test(q))id='felt-050';
 else if(/honog|hugatsa/.test(q)&&/zahial|oyo|oyu|uildver|hiilge|hiih/.test(q))id='felt-046';
 else if(/zahialahda|zahialga/.test(q)&&/bich|yaj|yamar.*medelel/.test(q)&&!/ner|logo|shilju|dan[s]?/.test(q))id='felt-048';
 if(!id)return null;
 const base=byId.get(id),override=custom.find(r=>fold(r.question)===fold(base.question));
 return {text:override?.answer??base.answer,kind:'answer',recordId:override?.id??id,question:base.question,category:base.category,custom:!!override,confidence:1};
}
