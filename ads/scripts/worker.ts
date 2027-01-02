import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {createServer} from 'node:http';
import {createReadStream,createWriteStream,mkdirSync,mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {Readable} from 'node:stream';import {pipeline} from 'node:stream/promises';
import type {Clip,Product} from '../src/schema.ts';import {renderProduct} from './engine.ts';

/**
 * SITE_URL=https://… RENDER_TOKEN=… npm run worker          renders what is waiting, then stops
 * the same with PORT=8080                                    sleeps until the site calls, then renders what is waiting
 * It asks the site only while there is work, so the site's free host can go to sleep.
 */
const site=(process.env.SITE_URL||'').replace(/\/$/,''),token=process.env.RENDER_TOKEN||'';
if(!site||token.length<32){console.error('SITE_URL و RENDER_TOKEN (32 حرف على الأقل) مطلوبين');process.exit(2);}
const ask=(method:string,path:string,lease?:string,body?:unknown)=>fetch(site+'/api/render'+path,{method,headers:{authorization:`Bearer ${token}`,...(lease?{'x-lease':lease}:{}),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(200000)});
class Lost extends Error{}
const need=async(r:Response,what:string)=>{if(r.status===409)throw new Lost(what);if(!r.ok)throw Error(`${what}: ${r.status} ${(await r.text()).slice(0,200)}`);return r;};
const reason:Record<number,string>={403:'الإذن اتسحب',413:'الفيديو أكبر من 200 ميجابايت',422:'الرابط مرجعش فيديو',502:'مصدر الفيديو رفض أو مش متاح'};

async function one(job:{id:string;lease:string;product:Product}){
 const dir=mkdtempSync(join(tmpdir(),'ad-'));let step='بينزل الفيديوهات المسموحة',gone=false;const files=new Map<string,string>();
 const beat=setInterval(()=>{ask('POST',`/${job.id}/heartbeat`,job.lease,{step}).then(r=>{if(r.status===409)gone=true;},()=>{});},20000);
 const check=()=>{if(gone)throw new Lost('cancelled');};
 const clip=async(c:Clip)=>{
  if(files.has(c.id))return files.get(c.id)!;check();const path=`/${job.id}/clips/${c.id}`;const r=await ask('GET',path,job.lease);if(r.status===409)throw new Lost('clip');if(!r.ok)throw Error(`${reason[r.status]||'تعذر تنزيل الفيديو'}: ${c.source||c.id}`);
  const out=join(dir,c.id+'.mp4');
  if(/mpegurl/.test(r.headers.get('content-type')||'')){
   await r.body?.cancel();const {stdout}=await promisify(execFile)('ffmpeg',['-hide_banner','-h','demuxer=hls'],{maxBuffer:1<<22});
   await promisify(execFile)('ffmpeg',['-v','error','-y','-headers',`Authorization: Bearer ${token}\r\nX-Lease: ${job.lease}\r\n`,'-allowed_extensions','ALL',...(stdout.includes('extension_picky')?['-extension_picky','0']:[]),'-i',site+'/api/render'+path,'-t','120','-c','copy',out],{timeout:300000});
  }else await pipeline(Readable.fromWeb(r.body as any),createWriteStream(out));
  files.set(c.id,out);return out;};
 try{
  await ask('POST',`/${job.id}/heartbeat`,job.lease,{step});
  if(job.product.image.file){const r=await need(await ask('GET',`/${job.id}/image`,job.lease),'image');const f=join(dir,'product.'+((r.headers.get('content-type')||'').split('/')[1]||'jpeg'));writeFileSync(f,Buffer.from(await r.arrayBuffer()));job.product.image.file=f;}
  const [result]=await renderProduct(job.product,{out:join(dir,'out'),file:f=>f,clip,progress:(_id,p)=>{step=`المونتاج ${Math.round(p*100)}%`;}});
  step='بيرفع الإعلان';check();
  const up=await(await need(await ask('POST',`/${job.id}/upload`,job.lease,{}),'upload')).json() as {url:string;own?:boolean};
  await need(await fetch(up.own?site+up.url:up.url,{method:'PUT',headers:{'content-type':'video/mp4','content-length':String(statSync(result.file).size),...(up.own?{authorization:`Bearer ${token}`,'x-lease':job.lease}:{})},body:Readable.toWeb(createReadStream(result.file)) as any,duplex:'half'} as RequestInit),'upload');
  await need(await ask('POST',`/${job.id}/finish`,job.lease,{quality:result}),'finish');console.log(job.id,'✓',`${result.seconds}s ${result.megabytes}MB ${result.issues.join('، ')}`);
 }catch(e){
  if(e instanceof Lost){console.log(job.id,'اتلغى');return;}
  const message=(e as Error).message;console.error(job.id,'✗',message);await ask('POST',`/${job.id}/fail`,job.lease,{error:message.split('\n')[0]}).catch(()=>{});
 }finally{clearInterval(beat);rmSync(dir,{recursive:true,force:true});}
}
async function drain(){let n=0;for(;;){const r=await ask('POST','/claim');if(r.status===204)return n;if(!r.ok)throw Error(`claim: ${r.status}`);await one(await r.json() as any);n++;}}

if(process.env.PORT){
 let busy=false,again=false;const run=async()=>{if(busy){again=true;return;}busy=true;try{do{again=false;await drain();}while(again);}catch(e){console.error((e as Error).message);}finally{busy=false;}};
 createServer((req,res)=>{if(req.url==='/health')return void res.end('ok');if(req.method!=='POST'||req.headers.authorization!==`Bearer ${token}`)return void res.writeHead(401).end();void run();res.writeHead(202).end();}).listen(Number(process.env.PORT),()=>console.log('ready'));
}else console.log(`${await drain()} إعلان`);
