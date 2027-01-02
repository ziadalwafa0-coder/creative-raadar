import {readFileSync,writeFileSync} from 'node:fs';import {basename,resolve} from 'node:path';
import type {Product} from '../src/schema.ts';import {approvedClips,place,shortlist,type Found,type Pick} from '../src/shortlist.ts';
/**
 * npm run shortlist -- <product.json> <script id> <found.json>        suggests videos, writes <script id>.shortlist.json
 * npm run shortlist -- <product.json> approve <shortlist.json> <name> adds the ones marked "approved": true to the script's scenes
 */
const [file,a,b,name]=process.argv.slice(2);if(!file||!a||!b){console.error('product.json, then a script id and found.json, or: approve shortlist.json <name>');process.exit(2);}
const product=JSON.parse(readFileSync(resolve(file),'utf8')) as Product;const input=JSON.parse(readFileSync(resolve(b),'utf8'));
if(a==='approve'){
 if(!name?.trim()){console.error('اكتب اسم اللي أكد الإذن');process.exit(2);}
 const clips=approvedClips(input as Pick[],name,new Date().toISOString().slice(0,10));const ids=new Set(clips.map(c=>c.id));
 const id=basename(b).replace(/\.shortlist\.json$/,'');const script=product.scripts.find(s=>s.id===id);if(!script){console.error(`اسم الملف لازم يبدأ برقم السكريبت: ${id}`);process.exit(2);}
 place(script,input as Pick[]);
 product.footage=[...(product.footage||[]).filter(c=>!ids.has(c.id)),...clips];writeFileSync(resolve(file),JSON.stringify(product,null,1));console.log(`${clips.length} فيديو بإذن مسجل`);
}else{
 const script=product.scripts.find(s=>s.id===a);if(!script){console.error('السكريبت غير موجود');process.exit(2);}
 const picks=shortlist(script,input as Found[]);writeFileSync(`${a}.shortlist.json`,JSON.stringify(picks,null,1));
 for(const p of picks)console.log(`مشهد ${p.scene+1}: ${p.title} (${p.why.join('؛ ')}) ${p.source}`);
}
