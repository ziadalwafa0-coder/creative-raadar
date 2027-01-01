import {execFileSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,renameSync,rmSync} from 'node:fs';
import {dirname,extname,join,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';import {renderMedia,selectComposition} from '@remotion/renderer';
import {problems,type Clip,type Product} from '../src/schema.ts';import {FPS,timeline} from '../src/timeline.ts';
import {makeSounds} from './sfx.ts';import {inspect} from './quality.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
/** out: where the files go. file(path): reads a product's own file. clip: gives the local copy of a clip that is allowed in an ad. */
export interface Inputs {out:string;file(path:string):string;clip(clip:Clip):Promise<string>;voices?:string;progress?(script:string,done:number):void}
export async function renderProduct(product:Product,inputs:Inputs,only:string[]=[]){
 const found=problems(product);if(found.length)throw Error(found.join('\n'));
 const scripts=product.scripts.filter(s=>!only.length||only.includes(s.id));if(!scripts.length)throw Error('لا يوجد سكريبت بهذا الرقم');
const pub=join(root,'public'),out=inputs.out;product=structuredClone(product);mkdirSync(pub,{recursive:true});mkdirSync(out,{recursive:true});
makeSounds(join(pub,'sfx'));
for(const set of ['arabic','latin'])for(const w of [600,700,800])copyFileSync(join(root,`node_modules/@fontsource/baloo-bhaijaan-2/files/baloo-bhaijaan-2-${set}-${w}-normal.woff2`),join(pub,`baloo-${set}-${w}.woff2`));
if(product.image.file){const name='product'+(extname(product.image.file)||'.jpg');copyFileSync(inputs.file(product.image.file),join(pub,name));product.image.file=name;}
const seconds=(f:string)=>Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',f],{encoding:'utf8'}));

// A recording goes in voices/<product>/<script>/<scene number>.mp3 (or .wav) and then sets that scene's length.
const voicesFor=(script:Product['scripts'][number])=>script.scenes.map((_,i)=>{
 if(!inputs.voices)return;const f=['mp3','wav'].map(x=>join(inputs.voices!,product.id,script.id,`${i+1}.${x}`)).find(existsSync);if(!f)return;
 const name=`voice-${script.id}-${i+1}${extname(f)}`;copyFileSync(f,join(pub,name));return {file:name,seconds:seconds(f)};});
// Clips become vertical, 30 frames a second and standard colour (phones film HDR), and lose their own sound.
const clipsFor=async(script:Product['scripts'][number])=>{const all=[];
 for(const [i,scene] of script.scenes.entries()){const row=[];
  for(const [n,shot] of (scene.shots||[]).entries()){
   const input=await inputs.clip(product.footage!.find(c=>c.id===shot.clip)!);const name=`clip-${script.id}-${i+1}-${n+1}.mp4`;const [x,y]=shot.focus||[.5,.5];const speed=shot.speed||1;
   const still=/\.(jpe?g|png|webp)$/i.test(input);
   // A start past the end would leave the scene empty, so it moves back to leave two seconds.
   const start=still?0:Math.max(0,Math.min(shot.start||0,seconds(input)-2));
   const transfer=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=color_transfer','-of','csv=p=0',input],{encoding:'utf8'}).trim();
   const hdr=/arib-std-b67|smpte2084/.test(transfer)?'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,':'';
   execFileSync('ffmpeg',['-v','error','-y',...(still?['-loop','1','-framerate',String(FPS)]:['-ss',String(start)]),'-t','8','-i',input,'-an','-vf',`${hdr}setpts=PTS/${speed},fps=${FPS},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:(iw-1080)*${x}:(ih-1920)*${y},eq=contrast=1.06:saturation=1.1,unsharp=5:5:0.4,format=yuv420p`,'-c:v','libx264','-preset','veryfast','-crf','17','-g','15',join(pub,name)]);
   row.push({file:name,seconds:seconds(join(pub,name))});
  }all.push(row);}
 return all;};
const jobs=[];for(const script of scripts)jobs.push({script,props:timeline(product,script,voicesFor(script),await clipsFor(script))});

const browserExecutable=process.env.CHROME_PATH||null;
const serveUrl=await bundle({entryPoint:join(root,'src/index.ts'),publicDir:pub,webpackOverride:c=>({...c,resolve:{...c.resolve,extensionAlias:undefined}})});
const report=[];
try{for(const {script,props} of jobs){
 const composition=await selectComposition({serveUrl,id:'Ad',inputProps:props,browserExecutable});
 const raw=join(out,script.id+'.raw.mp4'),final=join(out,script.id+'.mp4');const start=Date.now();
 await renderMedia({composition,serveUrl,codec:'h264',crf:20,pixelFormat:'yuv420p',colorSpace:'bt709',outputLocation:raw,inputProps:props,browserExecutable,concurrency:Number(process.env.RENDER_CONCURRENCY)||null,onProgress:({progress})=>inputs.progress?.(script.id,progress)});
 // Level the sound for phones and move the index to the front so playback starts before the download ends.
 execFileSync('ffmpeg',['-v','error','-y','-i',raw,'-c:v','copy','-af','loudnorm=I=-16:TP=-1.5:LRA=11','-ar','48000','-c:a','aac','-b:a','160k','-movflags','+faststart',final+'.tmp.mp4']);
 rmSync(raw);renameSync(final+'.tmp.mp4',final);
 const quality=inspect(final,props.total/FPS);report.push({id:script.id,file:final,angle:script.angle,...quality,renderSeconds:Math.round((Date.now()-start)/1000),voice:props.scenes.every(s=>s.voiceFile)?'recorded':'missing',placeholder:props.placeholder,missingShots:props.style==='footage'?props.scenes.filter(s=>!s.cuts.length).length:0});
 console.log(script.id,quality.issues.length?'✗ '+quality.issues.join('، '):'✓',`${quality.seconds}s ${quality.megabytes}MB`);
}}finally{rmSync(serveUrl,{recursive:true,force:true});}
 return report;
}
