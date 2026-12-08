export const MAX_IMAGE_BYTES=4*1024*1024;
export function isMetaImageUrl(value){try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&(!url.port||url.port==='443')&&(url.hostname.endsWith('.fbcdn.net')||url.hostname.endsWith('.fbsbx.com')||url.hostname==='fbcdn.net'||url.hostname==='fbsbx.com');}catch{return false;}}
function imageType(b){
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return 'image/png';
 const head=new TextDecoder().decode(b.subarray(0,12));
 if(head.startsWith('GIF87a')||head.startsWith('GIF89a'))return 'image/gif';
 if(head.startsWith('RIFF')&&head.slice(8)==='WEBP')return 'image/webp';
 return null;
}
export async function downloadMetaImage(source){
 let url=source;
 for(let hop=0;hop<4;hop++){
  if(!isMetaImageUrl(url))throw new Error('Зургийг Messenger-ийн зураг хавсаргах товчоор илгээнэ үү.');
  const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(20000)});
  if([301,302,303,307,308].includes(r.status)){const location=r.headers.get('location');await r.body?.cancel();if(!location)throw new Error('Зургийн холбоос буруу байна.');url=new URL(location,url).href;continue;}
  if(!r.ok)throw new Error('Зургийг татаж чадсангүй. Зургаа дахин илгээнэ үү.');
  if(Number(r.headers.get('content-length'))>MAX_IMAGE_BYTES){await r.body?.cancel();throw new Error('4 MB-аас бага зураг илгээнэ үү.');}
  if(!r.body)throw new Error('Хоосон зураг байна.');
  const reader=r.body.getReader(),chunks=[];let length=0;
  while(true){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>MAX_IMAGE_BYTES){await reader.cancel();throw new Error('4 MB-аас бага зураг илгээнэ үү.');}chunks.push(value);}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const type=imageType(bytes);if(!type)throw new Error('JPG, PNG, WebP эсвэл GIF зураг илгээнэ үү.');
  return {bytes,type};
 }
 throw new Error('Зургийн холбоосыг дагаж чадсангүй. Зургаа дахин илгээнэ үү.');
}
export async function mediaIdFor(mid,secret){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('image:'+mid))),b=>b.toString(16).padStart(2,'0')).join('');}
export class MediaAsset{
 constructor(state){this.state=state;}
 async fetch(request){
  const s=this.state.storage;
  if(request.method==='POST'){
   if(await s.get('meta'))return Response.json({ok:true});
   const {sourceUrl}=await request.json();let image;
   try{image=await downloadMetaImage(sourceUrl);}catch(e){return Response.json({ok:false,message:e.message},{status:400});}
   const chunkSize=64*1024,count=Math.ceil(image.bytes.length/chunkSize);
   await s.transaction(async txn=>{if(await txn.get('meta'))return;for(let i=0;i<count;i++)await txn.put('chunk:'+i,image.bytes.slice(i*chunkSize,(i+1)*chunkSize).buffer);await txn.put('meta',{type:image.type,length:image.bytes.length,count});});
   return Response.json({ok:true});
  }
  if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405});
  const meta=await s.get('meta');if(!meta)return new Response('Not found',{status:404});
  const headers={'Content-Type':meta.type,'Content-Length':String(meta.length),'Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"};
  if(request.method==='HEAD')return new Response(null,{headers});
  const bytes=new Uint8Array(meta.length);let offset=0;
  for(let i=0;i<meta.count;i++){const chunk=await s.get('chunk:'+i);if(!chunk)return new Response('Unavailable',{status:503});bytes.set(new Uint8Array(chunk),offset);offset+=chunk.byteLength;}
  return new Response(bytes,{headers});
 }
}
