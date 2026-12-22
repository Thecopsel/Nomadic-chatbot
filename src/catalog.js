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
export const catalogById=id=>catalog.models.find(m=>m.id===id)??null;
const overrideFor=(faqId,custom)=>custom.find(r=>fold(r.question)===fold(byId.get(faqId).question));
/** The confirmed price, or null when an administrator has since written a different price answer. */
export function effectivePrice(id,custom=[]){const m=catalogById(id);return [m.priceFaqId,m.detailFaqId,'felt-017'].some(faq=>byId.has(faq)&&overrideFor(faq,custom))?null:m.basePrice;}
/** Whole-range questions: which models exist, all prices, the cheapest one, who makes size 44. */
export function resolveOverview(text,custom=[]){
 if(catalogModels(text).length)return null;
 const q=fold(text),size=q.match(/^(?:tanaid |tanaih )?(\d{2})(?:tai|toi)? ?(?:razmer\S*|size|hemje\S*)?(?: (?:gutal|bga|bgaa|baiga|baina|bna|bnu|bi|bii|bga yum|u|yu))*$/)?.[1];
 if(size&&/razmer|size|hemje/.test(q)){
  const n=Number(size);if(n<20||n>50||overrideFor('felt-021',custom))return null;
  const fit=catalog.models.filter(m=>n>=m.sizeMin&&n<=m.sizeMax);
  const text=fit.length?`${n} размер хийдэг загварууд:\n${fit.map(m=>`• ${m.name}`).join('\n')}\nБэлэн үлдэгдлийг ажилтнаас шалгуулна.`:`Бүртгэлтэй загварууд 35–43 размертай тул ${n} энэ хүрээнд орохгүй. Тусгай хэмжээ хийх боломжийг ажилтнаас 9152 0402 дугаараар лавлаарай.`;
  return {text,kind:'answer',recordId:'felt-021',question:byId.get('felt-021').question,category:'sizing',confidence:1};
 }
 const cheapest=/^(?:hamgin |hamgiin )?(?:hyamd|hyamdhan|hyamdhn)(?: (?:ni|n|gutal|zagvar|al|ali|yamar|ve|be|we|une|unetei))*$/.test(q);
 const list=/^(?:katalog|catalog)(?: |$)/.test(q)||/^(?:buh |bugd |tanaid |tanai )*(?:yamar |ymar )?(?:yamar |ymar )?zagvar(?:ud|uud|udtai|tai|ud ni|udig)?(?: (?:baina|bna|bga|bgaa|baidag|bdag|bi|ve|be|we|u|yu|haruul\S*|uzuul\S*|gutal))*$/.test(q)&&q!=='zagvar';
 const all=/^(?:buh|bugd|bugdin|bugdiin)(?: zagvar\S*| gutal\S*)?(?: ni)? (?:hed\S*|une|vne)(?: (?:togrog|togrogiin|hed|ve|be|we))*$/.test(q);
 if(!cheapest&&!list&&!all)return null;
 if(catalog.models.some(m=>effectivePrice(m.id,custom)===null))return null;
 const line=m=>`• ${m.name} — ${m.basePrice.toLocaleString('en-US')}₮, размер ${m.sizeMin}–${m.sizeMax}`;
 const low=Math.min(...catalog.models.map(m=>m.basePrice));
 const answer=cheapest?'Хамгийн хямд загвар:\n'+catalog.models.filter(m=>m.basePrice===low).map(line).join('\n'):'Манай загварууд:\n'+catalog.models.map(line).join('\n')+'\nЗахиалга 3–7 хоногт гарна. Аль загвар сонирхож байна вэ?';
 return {text:answer,kind:'answer',recordId:'catalog-overview',question:'Ямар загварууд байна?',category:'pricing',confidence:1};
}
/** Reply to "1": every model with price and sizes. Falls back to the administrator's own price answer when there is one. */
export function interestReply(custom=[]){
 const overview=resolveOverview('Ямар загварууд байна',custom);if(overview)return overview;
 const price=overrideFor('felt-017',custom);
 return {text:price?.answer??byId.get('felt-017').answer,kind:'answer',recordId:price?.id??'felt-017',question:byId.get('felt-017').question,category:'pricing',confidence:1};
}
/** One card per model that has an administrator photo. */
export function modelCards(records,custom=[]){
 return catalog.models.flatMap(m=>{
  const photo=records.find(r=>r.imageUrl&&catalogModels(r.title).length===1&&catalogModels(r.title)[0].id===m.id);
  if(!photo)return [];
  const price=effectivePrice(m.id,custom);
  return [{title:m.name,subtitle:`${price?price.toLocaleString('en-US')+'₮ · ':''}размер ${m.sizeMin}–${m.sizeMax}`,imageUrl:photo.imageUrl}];
 });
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
