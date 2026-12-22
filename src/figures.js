const thousands=(n,word)=>word?n*1000:n;
/** Money, shoe size and number of pairs named in a message. */
export function figures(text){
 const q=String(text).toLowerCase().replace(/(\d)[ ,.'’](?=\d{3}(?!\d))/g,'$1');
 const budget=[...q.matchAll(/(?<!\d)(\d{2,7})(?!\d)\s*-?(мян|мнг|myan|myn|mng|m[yi]?ang|k(?![a-zа-я])|к(?![a-zа-я]))?/g)].map(m=>thousands(Number(m[1]),m[2])).find(n=>n>=50000&&n<=3000000)??null;
 const measured=/\d\s*(?:см|sm|cm|нас|nas|сант|sant)|(?:см|sm|cm)(?![a-zа-яөү])|(?<!\d)(?:1\d|2\d|30)[.,]\d(?!\d)|(?:^|\s)(?:урт|urt)/.test(q);
 const sizes=measured?[]:[...q.matchAll(/(?<!\d)(?<!\d\.)(\d{2})(?![\d%])(?!\s*(?:-?(?:нд|ны|nd|nii|nd)(?!\p{L})|хос|hos|мян|myan|k(?![a-z])|градус|gradus|хоног|honog|жил|jil|хувь|huv))/gu)].map(m=>Number(m[1])).filter(n=>n>=20&&n<=50);
 const count=Number(q.match(/(?<!\d)(\d{1,3})\s*(?:хос|hos)/)?.[1]??q.match(/(?<!\d)([2-9]|10)\s*(?:хос|ш(?:ирхэг)?(?![а-я])|hos|sh(?:irheg)?(?![a-z])|гутал|gutal|ii?g(?![a-z])|ийг(?![а-я]))/)?.[1])||null,age=Number(q.match(/(\d{1,3})\s*(?:нас|nas)/)?.[1])||null;
 return {budget,size:sizes[0]??null,sizes:[...new Set(sizes)],count:count>1?count:null,age};
}
