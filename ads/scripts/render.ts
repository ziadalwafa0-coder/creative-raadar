import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,extname,join,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import type {Clip,Product} from '../src/schema.ts';import {renderProduct} from './engine.ts';

/** npm run ads -- products/night-guard.json [script id …]   Writes out/<product>/<script>.mp4 and quality.json. */
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const [file,...only]=process.argv.slice(2);
if(!file){console.error('npm run ads -- products/<name>.json [script-id …]');process.exit(2);}
const source=resolve(file);const product=JSON.parse(readFileSync(source,'utf8')) as Product;
const cache=join(root,'out','.clips');mkdirSync(cache,{recursive:true});
const clip=async(clip:Clip)=>{
 if(clip.file)return resolve(dirname(source),clip.file);
 const f=join(cache,`${product.id}-${clip.id}${extname(new URL(clip.url!).pathname)||'.mp4'}`);
 if(!existsSync(f)){const r=await fetch(clip.url!);if(!r.ok||!String(r.headers.get('content-type')).match(/^(video|image)\//))throw Error(`${clip.id}: ${r.status} ${r.headers.get('content-type')}`);writeFileSync(f,Buffer.from(await r.arrayBuffer()));}
 return f;};
const out=join(root,'out',product.id);
const report=await renderProduct(product,{out,file:f=>resolve(dirname(source),f),clip,voices:join(root,'voices')},only).catch(e=>{console.error(e.message);process.exit(1);});
writeFileSync(join(out,'quality.json'),JSON.stringify(report.map(({file,...r})=>r),null,1));
if(report.some(r=>r.issues.length))process.exitCode=1;
