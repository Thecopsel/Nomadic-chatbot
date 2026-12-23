import talk from '../data/talk-knowledge.json' with {type:'json'};
import store from '../data/store.json' with {type:'json'};
import catalog from '../data/confirmed-catalog.json' with {type:'json'};
import {catalogById,effectivePrice} from './catalog.js';
import {figures} from './figures.js';
import {understand,isSoft} from './talk-words.js';

const PHONE='9152 0402';
const MODELS=['office','balerina','combo','lace'];
const COLORS=[['har','хар'],['tsagan','цагаан'],['ulan','улаан'],['huh','хөх'],['nugun','ногоон'],['shar','шар'],['bur','бор'],['huren','хүрэн'],['saral','саарал'],['iagan','ягаан'],['tsenher','цэнхэр'],['nil','нил']];
const money=n=>n.toLocaleString('en-US')+'₮';
const short=m=>({office:'Оффис',balerina:'Балерина',combo:'Комбо',lace:'Үдээстэй, хагас түрийтэй'})[m.id];
const INTENTS=talk.records.map(r=>({...r,sets:r.match.map(m=>m.split(' '))}));

function priced(custom){const models=catalog.models.map(m=>({...m,price:effectivePrice(m.id,custom)}));return models.every(m=>m.price)?models:null;}
/** Fills {…} from confirmed facts. Null when the owner has replaced a price the text would name. */
function fill(text,custom){
 let missing=false;
 const out=text.replace(/\{([\w.]+)\}/g,(_,name)=>{
  if(name==='phone')return PHONE;
  if(name==='address')return store.address;
  if(name==='address.short')return 'Хархорум плазагийн 3 давхарт';
  const models=priced(custom);if(!models){missing=true;return '';}
  const low=models.reduce((a,b)=>b.price<a.price?b:a);
  if(name==='low')return `${low.name}, ${money(low.price)}`;
  if(name==='low.price')return money(low.price);
  const model=models.find(m=>'price.'+m.id===name);if(model)return money(model.price);
  missing=true;return '';
 });
 return missing?null:out;
}
const range=m=>`${m.sizeMin}–${m.sizeMax}`;
const list=models=>models.map(m=>`${short(m)} ${money(m.price)}`).join('\n');
/** Questions whose answer depends on the model, size, sum or colour named in the message. */
const COMPUTED={
 price:({models,model,named})=>{
  if(model)return [`${model.name} ${money(model.price)}. Размер нь ${range(model)}. Хэдэн размер өмсдөг вэ?`,`${model.name} маань ${money(model.price)}, бүгдийг нь гараар оёсон. Танд хэдэн размер хэрэгтэй вэ?`];
  const shown=named.length?named:models;
  return [`Үнэ нь ийм байгаа:\n${list(shown)}\nАль нь танд таалагдаж байна?`,`Загвараасаа хамаараад:\n${list(shown)}\nӨөртөө авах уу, бэлэгт үү?`];
 },
 size:({models,model,named})=>model?[`${model.name} ${range(model)} размертай. Та хэдэн размер өмсдөг вэ?`]
  :[`${(named.length?named:models).map(m=>`${short(m)}: ${range(m)}`).join('\n')}\nТа хэдэн размер өмсдөг вэ? Мэдэхгүй бол хэмжих аргыг нь хэлж өгье.`],
 fits:({models,model,size})=>{
  if(model)return size>=model.sizeMin&&size<=model.sizeMax?[`Тийм ээ, ${model.name} ${size} размерт хийгддэг, үнэ нь ${money(model.price)}. Ямар өнгө бодож байна вэ?`]
   :[`${model.name} ${range(model)} размертай болохоор ${size} нь орохгүй байна. ${other(models,size)}`];
  const fit=models.filter(m=>size>=m.sizeMin&&size<=m.sizeMax);
  return fit.length===models.length?[`${size} размерт дөрвөн загвар бүгд бий:\n${list(fit)}\nАль нь таалагдаж байна?`]
   :fit.length?[`${size} размерт ийм загвар байна:\n${list(fit)}\nАль нь таалагдаж байна?`]:[other(models,size)];
 },
 // Two or more sizes in one message: “37, 42 байна уу”.
 pair:({models,model,sizes})=>[sizes.slice(0,4).map(size=>{const fit=(model?[model]:models).filter(m=>size>=m.sizeMin&&size<=m.sizeMax);return `${size} размер: ${fit.length===4?'дөрвөн загвар бүгд бий':fit.length?fit.map(short).join(', '):'бүртгэлтэй загварт алга'}.`;}).join('\n')+'\nАль загвар нь таалагдаж байна?'],
 overview:({models,model})=>model?COMPUTED.price({models,model,named:[]}):[`${models.map(m=>`${short(m)}: ${money(m.price)}, размер ${range(m)}`).join('\n')}\nТа хэдэн размер өмсдөг вэ?`],
 budget:({models,budget})=>{
  const fit=models.filter(m=>m.price<=budget);
  return fit.length?[`${money(budget)}-д ${fit.length===models.length?'бүх загвар багтана':'эдгээр нь багтана'}:\n${list(fit)}\nАль нь таалагдаж байна?`]
   :[`${money(budget)}-д багтах загвар алга даа, уучлаарай. Хамгийн ойр нь ${models.reduce((a,b)=>b.price<a.price?b:a).name}, ${money(Math.min(...models.map(m=>m.price)))}.`];
 },
 count:({models,model,count,named})=>[`${count} хос авбал нийт:\n${(model?[model]:named.length?named:models).map(m=>`${short(m)} ${money(m.price*count)}`).join('\n')}\nРазмеруудаа хэлээрэй, хамтдаа тооцъё.`],
 models:({models})=>[`Манайд дөрвөн загвар бий, бүгдийг гараар оёдог:\n${list(models)}\nАль нь таны сонирхлыг татаж байна?`,`Дөрвөн загвартай:\n${list(models)}\nГэртээ, ажилдаа, эсвэл бэлэгт авах гэж байна уу?`],
 detail:({model})=>[`${model.name}: ${money(model.price)}, размер ${range(model)}.${model.id==='balerina'?' Олон өнгөтэй, давхар зуузайтай ба зуузайгүй хувилбартай.':''} Гараар оёдог, захиалснаас хойш 3–7 хоногт бэлэн болно. Хэдэн размер өмсдөг вэ?`],
 color:({model,color})=>{
  if(color&&(!model||model.id==='balerina'))return [`${color[0].toUpperCase()+color.slice(1)} өнгө сайхан сонголт шүү. Балерина загвар олон өнгөтэй, хүссэн өнгөө захиалгадаа бичээрэй. Яг тэр туяа байгаа эсэхийг ${PHONE} дугаараас тулгаж болно.`];
  if(!model||model.id==='balerina')return ['Балерина загвар хамгийн олон өнгийн сонголттой. Ямар өнгөнд дуртай вэ, ямар хувцастай өмсөх вэ?','Өнгө сонгох бол Балерина загвараас эхлээрэй, олон өнгөтэй. Та тод өнгөнд дуртай юу, даруухан өнгөнд үү?'];
  return [`${model.name}ын өнгөний жагсаалт надад алга. Хүссэн өнгөө хэлээрэй, болох эсэхийг ${PHONE} дугаараас тулгаж болно. Өнгө сонголт ихтэй нь Балерина.`];
 },
 photo:({pictured,model})=>pictured.length?[model?`${model.name}ын зургийг илгээлээ. Таалагдаж байна уу?`:'Зургуудыг нь илгээлээ. Аль нь таалагдаж байна?']
  :['Чатаар явуулах зураг надад одоогоор алга. Манай Facebook хуудасны зургуудаас хараад, таалагдсанаа над руу явуулаарай, аль загвар болохыг нь хэлж өгье.']
};
function other(models,size){
 const fit=models.filter(m=>size>=m.sizeMin&&size<=m.sizeMax);
 return fit.length?`Харин ${fit.map(m=>`${short(m)} ${money(m.price)}`).join(', ')} загварт ${size} размер бий.`
  :`Манай бүртгэлтэй загварууд 35–43 размертай, ${size} нь үүнд ороогүй. Тусгайлан хийх боломжийг ${PHONE} дугаараас асуугаарай.`;
}
// Ideas too general to trust when the rest of the message was not understood.
const VAGUE=new Set(['fast','days','stock','color','nice','think','hours','big','small','outdoor','home','order','ready','child','info','other','real','budget','sizenum']);
// Plain facts read well one after the other. Any other mix of topics needs a reply of its own.
const PAIRS=new Set(['c-price','c-size','c-fits','c-count','c-pair','c-color','c-photo','c-detail','address','phone','hours','lead','delivery','delivery-price','rural','account','pay','material','hand','warranty','swap','back','wash','winter','summer','sole','stock','expensive','lace','child','elder','wide']);
const RULES=[
 ['pair','sizenum'],['pair','sizenum count'],['pair','sizenum price'],['pair','sizenum count order'],['pair','sizenum order'],['pair','sizenum between'],['pair','sizenum size'],['pair','sizenum stock'],
 ['photo','photo'],['photo','photo model'],['photo','photo give'],['photo','photo color'],
 ['price','price'],['price','hed'],['price','price model'],['price','hed model'],['price','price hed'],
 ['fits','sizenum'],['fits','sizenum size'],['fits','sizenum order'],['fits','sizenum child'],['fits','sizenum men'],['fits','sizenum women'],['fits','sizenum price'],['fits','sizenum stock'],
 ['overview','price size'],['overview','price size model'],['size','size'],['size','size hed'],['size','size have'],['size','size model'],
 ['budget','budget'],['budget','budget price'],['budget','budget order'],['budget','budget gift'],['budget','budget advise'],['budget','budget cheap'],
 ['count','count'],['count','count price'],['count','count order'],['count','count hed'],['count','count bulk'],['count','count gift'],
 ['models','model'],['models','model have'],['models','model what'],['models','felt have'],['models','model info'],
 ['color','color'],['color','color have'],['color','color model'],['color','color order'],['color','color which'],['color','color advise'],
 ...MODELS.flatMap(m=>[['detail',m],['detail',m+' model'],['detail',m+' info']])
].map(([compute,match])=>({id:'c-'+compute,compute,sets:[match.split(' ')]}));

/**
 * Finds the prepared answers for a message. `sure` means every idea in it was understood and answered,
 * so nothing is left for AI to do.
 */
export function talkReply(text,{custom=[],open=new Set(),replaced=new Set(),pictured=[],model=null,avoid=[],pick=0}={}){
 const seen=understand(text),n=figures(text),found=new Set(seen.found);
 if(n.size&&!/ (?:nas|hunug|tsag|minut)/.test(seen.key)){found.add('sizenum');found.delete('size');}
 if(found.has('info'))found.delete('order');
 if(n.budget)found.add('budget');if(n.count)found.add(n.count>=10?'bulk':'count');
 if(n.age>15||found.has('elder'))found.delete('child');if(n.age>=60)found.add('elder');
 if(found.has('hed')&&![...found].some(c=>!isSoft(c)&&!MODELS.includes(c)&&!['greet','info','thanks'].includes(c)))found.add('price'); // “Энэ хэд вэ?”
 const named=MODELS.filter(m=>found.has(m)),hard=[...found].filter(c=>!isSoft(c)&&!MODELS.includes(c));
 // A wish to buy, or a model name, is only the setting when something else is asked.
 const known=n.size||n.budget,main=hard.filter(c=>!(known&&['gift','men','women','elder','couple'].includes(c))&&!['order','greet','info','real','home','thanks'].includes(c)),rest=new Set(main.length?main:hard.length>1?hard.filter(c=>c!=='greet'):hard);
 const models=priced(custom),target=named.length===1?catalogById(named[0]):named.length?null:model;
 const facts={models,model:target&&models?models.find(m=>m.id===target.id):null,named:models?models.filter(m=>named.includes(m.id)):[],size:n.size,sizes:n.sizes,budget:n.budget,count:n.count,pictured,color:COLORS.find(([k])=>new RegExp(` ${k}(?: |$)`).test(seen.key))?.[1]};
 const answerOf=intent=>{
  if(intent.compute){if(!models||(intent.compute==='detail'&&!facts.model)||(intent.compute==='fits'&&(!n.size||n.sizes.length>1))||(intent.compute==='pair'&&n.sizes.length<2))return null;return COMPUTED[intent.compute](facts);}
  if(intent.topic&&!open.has(intent.topic))return null; // The owner has since given a real answer.
  if(replaced.has(intent.fact))return null;
  const answers=intent.answers.map(a=>fill(a,custom)).filter(Boolean);return answers.length?answers:null;
 };
 const matches=[];
 for(const intent of [...INTENTS,...RULES]){
  let best=null;
  for(const set of intent.sets){
   if(!set.every(c=>found.has(c)))continue;
   const covers=set.filter(c=>rest.has(c)),score=covers.length*10+set.filter(c=>!isSoft(c)).length*2+set.length;
   if(!best||score>best.score)best={intent,covers,score};
  }
  if(best)matches.push(best);
 }
 matches.sort((a,b)=>b.score-a.score);
 const chosen=[],left=new Set(rest);
 for(const m of matches){
  if(chosen.length>=3)break;
  if(chosen.length&&!(m.covers.length&&m.covers.every(c=>left.has(c))))continue;
  const answers=answerOf(m.intent);if(!answers)continue;
  chosen.push({...m,answers});m.covers.forEach(c=>left.delete(c));
  if(!left.size)break;
 }
 if(!chosen.length)return null;
 const parts=chosen.map(({answers})=>{const fresh=answers.filter(a=>!avoid.some(old=>old.includes(a.slice(0,60))));const from=fresh.length?fresh:answers;return from[pick%from.length];});
 // Only the last part keeps its closing question, and the phone number is said once.
 const joined=parts.map((p,i)=>i<parts.length-1?p.replace(/\s*[^.!?\n]*\?$/u,'')||p:p).join('\n\n');
 const words=seen.unknown.length,answered=rest.size-left.size,clear=[...rest].some(c=>!left.has(c)&&!VAGUE.has(c));
 const negative=seen.unknown.some(w=>/chih|(?:lah|leh|h|d|s)gui/.test(w));
 return {text:found.has('greet')&&rest.size&&!rest.has('greet')&&!/^Сайн байна уу/.test(joined)?'Сайн байна уу! '+joined:joined,ids:chosen.map(c=>c.intent.id),model:facts.model?.id??null,photo:chosen.some(c=>c.intent.compute==='photo'),
  unsure:chosen.some(c=>c.intent.topic),sure:!left.size&&(chosen.length===1||chosen.length===2&&chosen.every(c=>PAIRS.has(c.intent.id)))&&(n.sizes.length<2||chosen.some(c=>c.intent.compute==='pair'))&&(!words||words===1&&(answered>=2||clear)&&!negative),
  usable:words<=2&&clear&&!negative,
  // Close enough to answer when nothing better is known; asking AI costs more than it adds.
  guess:!negative&&words<=1&&answered>0,unknown:seen.unknown,left:[...left]};
}
