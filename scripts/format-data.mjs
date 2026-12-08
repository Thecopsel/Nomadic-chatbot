import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {formatText} from '../src/text-format.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','data');
const textFields=new Set(['question','answer','shortAnswer','detailedAnswer','title','description','summary','note','purpose','text','prompt','address','conflictingIntro']);
let changedFields=0,inspectedFields=0,changedFiles=0;
function walk(value,key=''){
 if(typeof value==='string'&&textFields.has(key)){inspectedFields++;const cleaned=formatText(value);if(cleaned!==value)changedFields++;return cleaned;}
 if(Array.isArray(value))return value.map(v=>walk(v,key));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,walk(v,k)]));
 return value;
}
for(const name of fs.readdirSync(root).filter(n=>n.endsWith('.json')&&!n.includes('evaluation'))){const file=path.join(root,name),old=fs.readFileSync(file,'utf8'),data=walk(JSON.parse(old));if(JSON.stringify(data)!==JSON.stringify(JSON.parse(old))){fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');changedFiles++;}}
execFileSync('python3',[path.join(root,'..','scripts','sync-data-views.py')]);
// Both footwear JSON views must remain identical.
const footwear=JSON.parse(fs.readFileSync(path.join(root,'felt-footwear-knowledge.json'),'utf8')).records;
fs.writeFileSync(path.join(root,'nomadic-faq.json'),JSON.stringify(footwear,null,2)+'\n');
console.log(JSON.stringify({inspectedFields,changedFields,changedFiles}));
