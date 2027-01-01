import fs from 'node:fs';
import path from 'node:path';
import {readSavedPage} from '../src/sources/product-page.ts';
import {classifyProduct} from '../src/matching/match.ts';
import {interpretInput} from '../src/product/profile.ts';

/**
 * Counts proven customer videos in product pages saved from a browser. Opens no website.
 * npx tsx scripts/read-pages.ts "Night Guard for Teeth Grinding" 100 page1.html page2.html ...
 */
const [name,want,...files]=process.argv.slice(2);if(!files.length)throw Error('usage: read-pages.ts "<product name>" <target> <files...>');
const profile=interpretInput({name,marketplace:'amazon.com'},false).profile;const seen=new Set<string>();const rows:string[]=['asin,market,match,review_id,rating,title,source_url,video_url'];let repeats=0;
const cell=(v:unknown)=>{const s=String(v??'');return `"${(/^[=+\-@\t\r]/.test(s)?"'"+s:s).replace(/"/g,'""')}"`;};
for(const file of files){
 try{
  const p=readSavedPage(fs.readFileSync(file,'utf8'));const match=classifyProduct(profile,p.title||'').class;let kept=0;
  if(match!=='rejected')for(const r of p.reviews){if(!r.videos.length||!r.id)continue;if(seen.has(r.id)){repeats++;continue;}seen.add(r.id);kept++;rows.push([p.asin,p.market,match,r.id,r.rating,r.title,r.sourceUrl,r.videos[0].url].map(cell).join(','));}
  console.log(`${path.basename(file)}: ${p.asin} ${p.market} ${match}, ${kept} customer videos, excluded ${JSON.stringify(p.excluded)}`);
 }catch(e){console.log(`${path.basename(file)}: ${(e as Error).message}`);}
}
fs.writeFileSync('customer-videos.csv','\ufeff'+rows.join('\n'));console.log(`TOTAL ${seen.size} of ${want} proven customer videos, ${repeats} repeats dropped. customer-videos.csv written`);
