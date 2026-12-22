import {catalogById,catalogModels} from './catalog.js';
import {downloadMetaImage} from './media.js';
import {scheduleCleanup} from './maintenance.js';
import catalog from '../data/confirmed-catalog.json' with {type:'json'};

const JUDGE='clef-2',IMAGE_THRESHOLD=.7;
const DAILY_LIMIT=60;
const REFERENCES_PER_MODEL=2,REFERENCE_BYTES=6*1024*1024;
const DAY=86400000;
const DESCRIPTIONS={balerina:'ballet flat (балерина): low-cut felt shoe with an open instep, no laces, no shaft',lace:'laced half-boot (үдээстэй, хагас түрийтэй): felt boot with laces and a shaft that covers the ankle'};

/** Counts AI calls per customer, so one sender cannot use up the daily allowance. */
export async function allowed(storage,who){
 const key='ai-use:'+who,now=Date.now(),row=await storage.get(key),used=row?.expires>now?row:{count:0,expires:now+DAY};
 if(used.count>=DAILY_LIMIT)return false;
 await storage.put(key,{...used,count:used.count+1});await scheduleCleanup(storage,used.expires);
 return true;
}
/** Any failure, timeout or exhausted free quota gives null, and the bot answers as it did without AI. */
export async function run(env,model,input,timeout,options){
 let timer;
 try{return await Promise.race([env.AI.run(model,input,options),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),timeout);})]);}
 catch(e){console.error('ai.failed',JSON.stringify({model,reason:String(e?.message??e).slice(0,120)}));return null;}
 finally{clearTimeout(timer);}
}
async function judge(env,input,timeout){
 const answer=(await run(env,'@cf/cloudflare/'+JUDGE,{model:JUDGE,...input},timeout))?.answers?.pick;
 return typeof answer?.choice==='string'?{choice:answer.choice,probability:Number(answer.probabilities?.[answer.choice])||0}:null;
}
function dataUrl({bytes,type}){
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return `data:${type};base64,${btoa(binary)}`;
}
/** Administrator photos whose title names exactly one model are the examples to compare with. */
async function references(env,records){
 const result=[];let total=0;
 for(const m of catalog.models){
  const photos=records.filter(r=>r.mediaId&&catalogModels(r.title).length===1&&catalogModels(r.title)[0].id===m.id).slice(0,REFERENCES_PER_MODEL);
  for(const photo of photos)try{
   const r=await env.MEDIA.get(env.MEDIA.idFromName(photo.mediaId)).fetch('https://media/read');if(!r.ok)continue;
   const bytes=new Uint8Array(await r.arrayBuffer());if(total+bytes.length>REFERENCE_BYTES)continue;
   total+=bytes.length;result.push({id:m.id,url:dataUrl({bytes,type:r.headers.get('content-type')})});
  }catch{console.error('ai.reference_unavailable');}
 }
 return result;
}
export function imageRequest(image,examples){
 const criteria={};
 for(const m of catalog.models){
  const at=examples.flatMap((e,i)=>e.id===m.id?[i+2]:[]);
  if(at.length||DESCRIPTIONS[m.id])criteria[m.id]=[at.length?`Same shoe model as image ${at.join(' and ')}`:'',DESCRIPTIONS[m.id]??''].filter(Boolean).join('; ');
 }
 criteria.other='A shoe that matches none of the other options, or several different shoe models together, or too unclear to tell';
 criteria.not_shoe='The first image does not show shoes';
 return {
  state:'Image 1 is the photo to classify. '+(examples.length?'The following images are the shop\'s own example photos of its felt shoe models. ':'')+'The shop sells handmade felt shoes in many colours and decorations.',
  images:[image,...examples.map(e=>e.url)],
  questions:{pick:{type:'choice',instructions:'Which felt shoe model does image 1 show? Judge the cut and construction (height, opening, laces, sole, seams), not the colour, decoration or background. Choose "other" when unsure.',criteria}}};
}
/** Returns {model} when sure, {notShoe:true} for other pictures, or null when it cannot tell. */
export async function recognizeModel(storage,env,who,url,records){
 if(!env.AI||!url||!await allowed(storage,who))return null;
 let image;try{image=await downloadMetaImage(url);}catch{console.error('ai.image_unavailable');return null;}
 if(image.type==='image/gif')return null;
 const examples=env.MEDIA?await references(env,records):[];
 const picked=await judge(env,imageRequest(dataUrl(image),examples),20000);
 console.log('ai.image',JSON.stringify({choice:picked?.choice??null,probability:picked?.probability??null,examples:examples.length}));
 if(!picked||picked.probability<IMAGE_THRESHOLD)return null;
 if(picked.choice==='not_shoe')return {notShoe:true};
 const model=catalogById(picked.choice);return model?{model}:null;
}
