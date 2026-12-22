import {WEBHOOK_FIELDS,permissionReport} from './setup.js';
export async function scheduleCleanup(storage,when){const existing=typeof storage.getAlarm==='function'?await storage.getAlarm():null;if(existing===null||existing<=Date.now()||when<existing)await storage.setAlarm(when);}
export async function connectionAudit(env){
 const lines=['Серверийн шалгалт:',`Бот: ${env.BOT_ENABLED==='true'?'асаалттай':'унтраалттай'}`,`Хадгалалт: ${env.KNOWLEDGE&&env.MEDIA&&env.INBOX?'бүрдсэн':'binding дутуу'}`,`Админ горим: ${env.ADMIN_AUTH_MODE==='psid'?'Messenger ID жагсаалт':'Facebook Login'}`];
 if(!env.META_PAGE_ACCESS_TOKEN||!env.META_PAGE_ID)return {text:lines.concat('Page токен эсвэл Page ID дутуу.').join('\n')};
 try{
  const auth={Authorization:`Bearer ${env.META_PAGE_ACCESS_TOKEN}`};
  const me=await fetch(`https://graph.facebook.com/${env.META_GRAPH_VERSION}/me?fields=id`,{headers:auth,signal:AbortSignal.timeout(10000)});
  if(!me.ok)return {text:lines.concat(`Page токен шалгалт амжилтгүй: HTTP ${me.status}. Токен, эрх, хугацааг Meta дээр шалгана уу.`).join('\n')};
  const page=await me.json(),match=String(page.id)===String(env.META_PAGE_ID);lines.push('Page токен: хүчинтэй','Page ID: '+(match?'таарсан':'ТААРАХГҮЙ'));
  if(!match)return {text:lines.join('\n')};
  const r=await fetch(`https://graph.facebook.com/${env.META_GRAPH_VERSION}/${env.META_PAGE_ID}/subscribed_apps?fields=id,subscribed_fields`,{headers:auth,signal:AbortSignal.timeout(10000)});
  if(r.ok){const data=await r.json(),app=data.data?.find(a=>String(a.id)===String(env.META_APP_ID));lines.push('messages subscription: '+(app?.subscribed_fields?.includes('messages')?'байна':'батлагдсангүй'));const off=WEBHOOK_FIELDS.filter(f=>f!=='messages'&&!app?.subscribed_fields?.includes(f));if(off.length)lines.push('Асаагаагүй: '+off.join(', ')+'. /tohiruulah гэж асаана.');}
  else lines.push(`Subscription унших эрх хүрэлцэхгүй эсвэл API алдаа: HTTP ${r.status}. Meta дээр шалгана уу.`);
 }catch{lines.push('Meta API холболтыг одоогоор шалгаж чадсангүй. Дахин оролдоно уу.');}
 if(env.META_APP_SECRET)lines.push(await permissionReport(env));
 lines.push('App Review/Live болон бүх хэрэглэгчид хариулах эрхийг энэ шалгалт батлахгүй.');
 return {text:lines.join('\n')};
}
