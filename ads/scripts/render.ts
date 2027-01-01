import {execFileSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,extname,join,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';import {renderMedia,selectComposition} from '@remotion/renderer';
import {problems,type Product} from '../src/schema.ts';import {FPS,timeline} from '../src/timeline.ts';
import {makeSounds} from './sfx.ts';import {inspect} from './quality.ts';

/** npm run ads -- products/night-guard.json [script id …]   Writes out/<product>/<script>.mp4 and quality.json. */
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const [file,...only]=process.argv.slice(2);
if(!file){console.error('npm run ads -- products/<name>.json [script-id …]');process.exit(2);}
const source=resolve(file);const product=JSON.parse(readFileSync(source,'utf8')) as Product;
const found=problems(product);if(found.length){console.error(found.join('\n'));process.exit(1);}
const scripts=product.scripts.filter(s=>!only.length||only.includes(s.id));if(!scripts.length){console.error('لا يوجد سكريبت بهذا الرقم');process.exit(2);}

const pub=join(root,'public'),out=join(root,'out',product.id);mkdirSync(pub,{recursive:true});mkdirSync(out,{recursive:true});
makeSounds(join(pub,'sfx'));
for(const set of ['arabic','latin'])for(const w of [600,700,800])copyFileSync(join(root,`node_modules/@fontsource/baloo-bhaijaan-2/files/baloo-bhaijaan-2-${set}-${w}-normal.woff2`),join(pub,`baloo-${set}-${w}.woff2`));
if(product.image.file){const name='product'+extname(product.image.file);copyFileSync(resolve(dirname(source),product.image.file),join(pub,name));product.image.file=name;}
const seconds=(f:string)=>Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',f],{encoding:'utf8'}));

// A recording goes in voices/<product>/<script>/<scene number>.mp3 (or .wav) and then sets that scene's length.
const voicesFor=(script:Product['scripts'][number])=>script.scenes.map((_,i)=>{
 const f=['mp3','wav'].map(x=>join(root,'voices',product.id,script.id,`${i+1}.${x}`)).find(existsSync);if(!f)return;
 const name=`voice-${script.id}-${i+1}${extname(f)}`;copyFileSync(f,join(pub,name));return {file:name,seconds:seconds(f)};});
const jobs=scripts.map(script=>({script,props:timeline(product,script,voicesFor(script))}));

const browserExecutable=process.env.CHROME_PATH||null;
const serveUrl=await bundle({entryPoint:join(root,'src/index.ts'),publicDir:pub,webpackOverride:c=>({...c,resolve:{...c.resolve,extensionAlias:undefined}})});
const report=[];
try{for(const {script,props} of jobs){
 const composition=await selectComposition({serveUrl,id:'Ad',inputProps:props,browserExecutable});
 const raw=join(out,script.id+'.raw.mp4'),final=join(out,script.id+'.mp4');const start=Date.now();
 await renderMedia({composition,serveUrl,codec:'h264',crf:20,pixelFormat:'yuv420p',colorSpace:'bt709',outputLocation:raw,inputProps:props,browserExecutable,concurrency:Number(process.env.RENDER_CONCURRENCY)||null});
 // Level the sound for phones and move the index to the front so playback starts before the download ends.
 execFileSync('ffmpeg',['-v','error','-y','-i',raw,'-c:v','copy','-af','loudnorm=I=-16:TP=-1.5:LRA=11','-ar','48000','-c:a','aac','-b:a','160k','-movflags','+faststart',final+'.tmp.mp4']);
 rmSync(raw);renameSync(final+'.tmp.mp4',final);
 const quality=inspect(final,props.total/FPS);report.push({id:script.id,angle:script.angle,...quality,renderSeconds:Math.round((Date.now()-start)/1000),voice:props.scenes.every(s=>s.voiceFile)?'recorded':'missing',placeholder:props.placeholder});
 console.log(script.id,quality.issues.length?'✗ '+quality.issues.join('، '):'✓',`${quality.seconds}s ${quality.megabytes}MB`);
}}finally{rmSync(serveUrl,{recursive:true,force:true});}
writeFileSync(join(out,'quality.json'),JSON.stringify(report,null,1));
if(report.some(r=>r.issues.length))process.exitCode=1;
