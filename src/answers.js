import {resolveCatalog,resolveOverview,catalogModels,catalogModelForFaq,resolveConfirmedPolicy} from './catalog.js';
import knowledge from '../data/felt-footwear-knowledge.json' with {type:'json'};
import aliases from '../data/search-aliases.json' with {type:'json'};
import {normalize,fold,tokens,similarity} from './language.js';
export {normalize} from './language.js';
export const fallback='Энэ асуултад баталгаатай мэдээлэл одоогоор алга. Nomadicstep-ийн ажилтантай 9152 0402 дугаараар холбогдож тодруулаарай.';
const generic=new Set(['gutal','gutliin','esgii','tanai','balerina','huh','nogon','bor','ulbar','har','tsagan','zagvar','zagvariin','buteegdehuun','delguur'].map(fold));
function lookupTokens(text){return tokens(text).filter(t=>!generic.has(t)&&!['gutal','balerina','esgi'].some(g=>similarity(t,g)>=.84));}
const baseIdentities=new Map();
for(const base of knowledge.records)for(const phrase of [base.question,...(base.aliases??[]),...(aliases[base.id]??[])]){const key=fold(phrase),matches=baseIdentities.get(key)??[];if(!matches.some(r=>r.id===base.id))matches.push(base);baseIdentities.set(key,matches);}
function compile(record){
 let inherited=[];
 if(record.custom){const matches=(baseIdentities.get(fold(record.question))??[]);if(matches.length===1){const linked=matches[0];record={...record,category:linked.category,replacesId:linked.id};inherited=[...(linked.aliases??[]),...(aliases[linked.id]??[])];}}
 return {record,phrases:[record.question,...(record.aliases??[]),...inherited,...(record.custom?[]:aliases[record.id]??[])].map(phrase=>({folded:fold(phrase),terms:lookupTokens(phrase)}))};
}
const baseIndex=knowledge.records.map(compile);
export function rankFaq(text,custom=[]){
 const folded=fold(text),query=lookupTokens(text),numeric=query.filter(t=>/^\d/.test(t));
 const q=query.includes('razmer')?query.filter(t=>!/^\d/.test(t)):query;
 const docs=[...custom.map(r=>compile({id:r.id??r.key??r.question,question:r.question,answer:r.answer,custom:true,aliases:r.aliases??[]})),...baseIndex];
 const modelIds=new Set(catalogModels(text).map(m=>m.id));
 const replaced=new Set(docs.filter(d=>d.record.custom&&d.record.replacesId).map(d=>d.record.replacesId));
 const effective=docs.filter(d=>{const model=catalogModelForFaq(d.record.replacesId??d.record.id);return (!model||modelIds.has(model))&&(d.record.custom||!replaced.has(d.record.id));});
 const memo=new Map(),sim=(a,b)=>{const key=a+'|'+b;if(!memo.has(key))memo.set(key,similarity(a,b));return memo.get(key);};
 return effective.map(({record,phrases})=>{
  let score=0,exact=false,bestPrecision=0;
  // Holding a finished order is a distinct intent from production lead time.
  if(record.id==='felt-374'&&!folded.includes('hadgal'))return {record,score:0,exact:false};
  for(const phrase of phrases){
   if(phrase.folded===folded){score=Math.max(score,2+(record.custom?.1:0));exact=true;continue;}
   if(phrase.terms.some(t=>/^\d/.test(t)&&!numeric.includes(t)))continue;
   const p=phrase.terms;if(!p.length||!q.length)continue;
   if(record.id==='felt-057'&&p.length===1&&p[0]==='hurgelt')continue;
   const coverage=q.reduce((sum,t)=>sum+Math.max(0,...p.map(x=>sim(t,x))),0)/q.length;
   const precision=p.reduce((sum,t)=>sum+Math.max(0,...q.map(x=>sim(t,x))),0)/p.length;
   bestPrecision=Math.max(bestPrecision,precision);
   score=Math.max(score,coverage*.78+precision*.22);
  }
  if(!exact&&q.length){const union=[...new Set(phrases.filter(p=>!(record.id==='felt-057'&&p.terms.length===1&&p.terms[0]==='hurgelt')).flatMap(p=>p.terms))];const coverage=q.reduce((sum,t)=>sum+Math.max(0,...union.map(w=>sim(t,w))),0)/q.length;score=Math.max(score,coverage*.82+bestPrecision*.18);}
  return {record,score,exact};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||(b.record.custom?1:0)-(a.record.custom?1:0));
}
function format(record){return record.answer+(record.requiresStaffConfirmation&&!record.answer.includes('9152 0402')?'\n\nБодит сонголт, нөхцөлийг ажилтнаар баталгаажуулна: 9152 0402.':'');}
export function resolveFaq(text,custom=[]){
 const original=String(text??'').trim(),folded=fold(original);
 if(/^(sain u|sain baina u|sainu|sainbainu|hello|hi|hey|sn u|sn bnu|sn baina u)$/.test(folded))return {text:'Сайн байна уу! Nomadicstep-ийн автомат туслах байна. Загвар, зураг, үнэ, размер, хүргэлт, арчилгааны талаар асуугаарай.',kind:'greeting'};
 if(/^(bayarlala|bayarla|thank you|thanks)$/.test(folded))return {text:'Баярлалаа! Өөр асуух зүйл байвал бичээрэй.',kind:'greeting'};
 if(/^(tuslamj|help|yu asuj boloh)$/.test(folded))return {text:'Үнэ, размер, хүргэлт, хаяг, эсгий материал, гар хийц, загвар болон арчилгааны талаар асууж болно. Жишээ: “Хаяг хаана вэ?”, “balerina une hed ve?”, “Хэрхэн угаах вэ?”',kind:'greeting'};
 const canonical=knowledge.records.find(r=>fold(r.question)===folded);
 if(canonical&&!custom.some(r=>fold(r.question)===folded))return {text:format(canonical),kind:'answer',recordId:canonical.id,question:canonical.question,category:canonical.category,...(catalogModelForFaq(canonical.id)?{catalogModel:catalogModelForFaq(canonical.id)}:{})};
 const exactCustom=custom.find(r=>fold(r.question)===folded);
 if(!exactCustom){const policy=resolveConfirmedPolicy(original,custom);if(policy)return policy;const catalog=resolveCatalog(original,custom);if(catalog)return catalog;const overview=resolveOverview(original,custom);if(overview)return overview;}
 const cleaned=original.replace(/^(сайн\s*(?:байна\s*)?уу|sain\s*(?:baina\s*)?uu|hi|hello)[,!\s]+/i,'');
 let query=cleaned;
 const rawFold=fold(cleaned),rawTerms=tokens(cleaned,{keepFillers:true});
 if((/(?:^| )(?:hedin|hedim|hedinh)(?: |$)/.test(rawFold)||(/(?:gutal|balerina|zagvar)/.test(rawFold)&&/(?:^| )hed(?: |$)/.test(rawFold)))&&!rawTerms.some(t=>['utas','dugar','hayag','razmer'].includes(t)))query+=' үнэ';
 if(/(?:avah gesen|avmaar|^avya$|^avna$|^zahialya$)/.test(rawFold)&&!/(butsa|soli|hayag|utas|hurgelt|une)/.test(rawFold))query+=' захиалга';
 if(/(?:^|\s)(?:[2-4]\d|50)(?:тай|той|toi|tai)?(?:\s|$)/i.test(query)&&!/хэдэн\s*(градус|хоног|сар)|төгрөг|price|une/i.test(query)&&!/(размер|size|razmer)/i.test(query))query+=' размер';
 const ranked=rankFaq(query,custom),top=ranked[0],next=ranked[1];
 if(!top||top.score<.79)return {text:fallback,kind:'unknown'};
 if(!top.exact&&next&&top.score-next.score<.065&&top.record.id!==next.record.id)return {text:'Асуултаа бага зэрэг тодруулна уу:\n'+ranked.slice(0,3).map(x=>'• '+x.record.question).join('\n'),kind:'clarify',options:ranked.slice(0,3).map(x=>x.record.id)};
 return {text:format(top.record),kind:'answer',recordId:top.record.id,question:top.record.question,category:top.record.category,confidence:Math.min(1,top.score),custom:!!top.record.custom,...(catalogModelForFaq(top.record.replacesId??top.record.id)?{catalogModel:catalogModelForFaq(top.record.replacesId??top.record.id)}:{})};
}
export function resolveMultiple(text,custom=[]){
 if(knowledge.records.some(r=>fold(r.question)===fold(text)))return resolveFaq(text,custom);
 const catalog=resolveCatalog(text,custom)??resolveOverview(text,custom);if(catalog&&!custom.some(r=>fold(r.question)===fold(text)))return catalog;
 let parts=String(text).split(/\s*(?:[?;\n]+|,\s*|\s+(?:болон|бас|тэгээд|ба|bolon|bas|tegeed|ba)\s+)\s*/i).filter(p=>p.trim());
 if(parts.length<2){const t=tokens(text);if(t.includes('utas')&&t.includes('hayag')&&t.length<=3&&!fold(text).includes('huviin'))parts=['утас','хаяг'];}
 if(parts.length<2||parts.length>3)return resolveFaq(text,custom);
 const replies=parts.map(p=>resolveFaq(p,custom)).filter(r=>r.kind!=='greeting');
 if(replies.length<2||replies.some(r=>r.kind!=='answer'))return resolveFaq(text,custom);
 const unique=[...new Map(replies.map(r=>[r.recordId,r])).values()];
 return unique.length===1?unique[0]:{text:unique.map(r=>r.question+'\n'+r.text).join('\n\n'),kind:'answer',recordIds:unique.map(r=>r.recordId)};
}
export const answerFor=text=>resolveMultiple(text).text;
// What customers ask about. Background articles are left out: they would only distract the AI choice.
const TOPICS=[1,2,3,4,5,6,7,8,11,14,15,17,18,19,20,21,22,23,24,28,29,30,32,40,41,42,44,45,46,47,48,49,50,51,52,53,55,56,57,58,59,60,61,62,63,64,65,66,68,73,79,80].map(n=>'felt-'+String(n).padStart(3,'0'));
/** The questions an AI may choose between: common FAQ topics plus the administrator's own questions. */
export function topicOptions(custom=[]){
 const own=custom.slice(0,40).map((r,i)=>({key:'own_'+i,id:r.id,question:r.question,replaces:(baseIdentities.get(fold(r.question))??[]).map(b=>b.id)}));
 const replaced=new Set(own.flatMap(o=>o.replaces));
 return [...TOPICS.filter(id=>!replaced.has(id)).map(id=>({key:id.replace('-','_'),id,question:knowledge.records.find(r=>r.id===id).question})),...own];
}
