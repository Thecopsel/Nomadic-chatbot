// One command instead of several Meta dashboard screens: webhook fields, Get Started button and the persistent menu.
export const WEBHOOK_FIELDS=['messages','messaging_postbacks','message_echoes','feed'];
export const NEEDED_PERMISSIONS=['pages_messaging','pages_manage_metadata','pages_read_engagement','pages_read_user_content','pages_manage_engagement'];
export const STAFF_BUTTON='Ажилтантай холбогдох';
export const BOT_BUTTON='Бот руу буцах';
const MENU=['Загвар, үнэ, размер','Захиалга өгөх',STAFF_BUTTON,BOT_BUTTON];
const graph=(env,path)=>`https://graph.facebook.com/${env.META_GRAPH_VERSION}/${path}`;
async function call(url,token,body){
 const r=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 let data=null;try{data=await r.json();}catch{}
 if(!r.ok)throw new Error(`HTTP ${r.status}${Number.isInteger(data?.error?.code)?', код '+data.error.code:''}`);
 return data;
}
const appToken=env=>`${env.META_APP_ID}|${env.META_APP_SECRET}`;
/** What Meta says about the stored token, in words the owner can act on. */
export async function permissionReport(env){
 try{
  const data=await call(graph(env,'debug_token?input_token='+encodeURIComponent(env.META_PAGE_ACCESS_TOKEN)),appToken(env)),token=data.data??{};
  if(token.is_valid===false)return 'Токен хүчингүй байна. Шинэ Page токен авна уу.';
  if(token.app_id&&String(token.app_id)!==String(env.META_APP_ID))return 'Токен өөр Meta аппынх байна. Энэ ботын аппаас Page токен авна уу.';
  if(token.type&&token.type!=='PAGE')return `Токен нь Page токен биш (${token.type}). Messenger тохиргооны “Generate token”-оос Page токен авна уу.`;
  if(token.profile_id&&String(token.profile_id)!==String(env.META_PAGE_ID))return 'Токен өөр Page-ийнх байна. Nomadicstep Page-ийг сонгож токен авна уу.';
  const missing=NEEDED_PERMISSIONS.filter(p=>!data.data?.scopes?.includes(p));
  return missing.length?'Токенд дутуу эрх: '+missing.join(', '):'Токены эрх: бүрэн';
 }catch(e){return 'Токены эрхийг шалгаж чадсангүй: '+safe(e);}
}
/** Restrictions Meta reports for the Page itself (Page Integrity API), e.g. a spam limit on comments. */
export async function pageStatus(env){
 try{
  const d=await call(graph(env,env.META_PAGE_ID+'/page_status'),env.META_PAGE_ACCESS_TOKEN),p=d?.data?.[0]??d?.data??d??{};
  const limits=(p.restrictions??[]).filter(r=>r.status!=='UNRESTRICTED').map(r=>`${r.feature}: ${r.description??''}${r.expiration_time?` (${new Date(r.expiration_time*1000+8*3600000).toISOString().slice(0,16).replace('T',' ')} хүртэл)`:''}`);
  return `Page-ийн төлөв: ${p.status??'тодорхойгүй'}${limits.length?'. Хязгаарлалт: '+limits.join('; '):''}`.slice(0,900);
 }catch(e){return 'Page-ийн төлөвийг шалгаж чадсангүй: '+safe(e);}
}
const safe=e=>/^HTTP \d/.test(e.message)?e.message:'сүлжээний алдаа';
export async function setupMeta(env){
 if(!env.META_PAGE_ACCESS_TOKEN||!env.META_PAGE_ID||!env.META_APP_SECRET||!env.META_APP_ID||!env.META_VERIFY_TOKEN||!env.PUBLIC_ORIGIN)return {text:'Meta тохиргооны утга дутуу байна. /shalgah гэж шалгаарай.'};
 const lines=['Meta тохиргоо:'];
 const step=async(name,run)=>{try{await run();lines.push('✓ '+name);}catch(e){lines.push(`✗ ${name}: ${safe(e)}`);}};
 // Existing fields are always sent again, so that nothing already switched on is lost.
 await step('Апп webhook талбарууд',async()=>{
  const current=(await call(graph(env,env.META_APP_ID+'/subscriptions'),appToken(env))).data?.find(s=>s.object==='page');
  const fields=[...new Set([...(current?.fields??[]).map(f=>f.name??f),...WEBHOOK_FIELDS])];
  await call(graph(env,env.META_APP_ID+'/subscriptions'),appToken(env),{object:'page',callback_url:env.PUBLIC_ORIGIN+'/webhook',verify_token:env.META_VERIFY_TOKEN,fields:fields.join(','),include_values:true});
 });
 await step('Page-ийн холболт (коммент, цэс, ажилтны хариу)',async()=>{
  const url=graph(env,env.META_PAGE_ID+'/subscribed_apps');
  const current=(await call(url,env.META_PAGE_ACCESS_TOKEN)).data?.find(a=>String(a.id)===String(env.META_APP_ID));
  await call(url,env.META_PAGE_ACCESS_TOKEN,{subscribed_fields:[...new Set([...(current?.subscribed_fields??[]),...WEBHOOK_FIELDS])]});
 });
 await step('Чатны цэс',()=>call(graph(env,'me/messenger_profile'),env.META_PAGE_ACCESS_TOKEN,{
  get_started:{payload:'Сайн байна уу'},
  persistent_menu:[{locale:'default',composer_input_disabled:false,call_to_actions:MENU.map(title=>({type:'postback',title,payload:title}))}]
 }));
 lines.push(await permissionReport(env),await pageStatus(env));
 // The reply itself may be undeliverable when the token is wrong, so the outcome is also kept in the log.
 console.log('meta.setup',lines.join(' | '));
 return {text:lines.join('\n')};
}
