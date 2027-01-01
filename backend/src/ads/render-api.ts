import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import fs from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Db} from '../db/index.ts';
import type {createAuth} from '../auth.ts';
import {openMedia,rewriteManifest} from '../media.ts';
import {diskFile,type Storage} from './storage.ts';
import {removeFiles} from './routes.ts';

const LEASE="now()+interval '3 minutes'",MOST=200*1024*1024;
const digest=(v:string)=>createHash('sha256').update(v).digest();
export interface RenderOptions {db:Db;auth:ReturnType<typeof createAuth>;storage?:Storage;token?:string;open?:typeof openMedia}
/**
 * The renderer runs elsewhere and speaks only to these addresses, with its own secret. It never sees the database, and
 * receives a source video only while the owner's permission for that video is in force.
 */
export async function renderApi(app:FastifyInstance,{db,auth,storage,token,open=openMedia}:RenderOptions){
 app.addContentTypeParser('video/mp4',(_req,body,done)=>done(null,body));
 app.addHook('onRequest',app.rateLimit({max:3000,timeWindow:'1 minute'}));
 const ticketed=(req:FastifyRequest)=>['/file/:id','/source'].some(p=>req.routeOptions.url?.endsWith('/render'+p));
 app.addHook('onRequest',async(req,reply)=>{
  if(ticketed(req))return;const given=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!token||token.length<32||!timingSafeEqual(digest(given),digest(token)))return reply.code(401).send({error:'unauthorized'});
 });
 const held=async(req:FastifyRequest)=>{const lease=String(req.headers['x-lease']||'');const key=String((req.params as any).id);
  if(!/^[0-9a-f-]{36}$/.test(lease)||!/^[0-9a-f-]{36}$/.test(key))return;
  return(await db.query(`select * from ad_renders where id=$1 and lease_token=$2 and status='rendering' and lease_expires_at>now()`,[key,lease]))[0];};
 const permitted=async(project:string,mediaKey:string)=>(await db.query('select 1 from clip_permissions where project_id=$1 and media_key=$2 and revoked_at is null',[project,mediaKey])).length>0;
 const lost={error:'lease lost'};

 app.post('/claim',async(_req,reply)=>{
  if(!storage)return reply.code(503).send({error:'no storage'});
  await db.query(`update ad_renders set status='failed',finished_at=now(),lease_token=null,error='المونتاج وقف 3 مرات من غير ما يكمل' where status='rendering' and lease_expires_at<now() and attempts>=3`);
  const lease=randomUUID();
  const [r]=await db.query(`update ad_renders set status='rendering',lease_token=$1,lease_expires_at=${LEASE},attempts=attempts+1,step='بيجهز' where id=(
   select id from ad_renders where status='queued' or (status='rendering' and lease_expires_at<now()) order by created_at limit 1 for update skip locked) returning id,input,attempts`,[lease]);
  if(!r)return reply.code(204).send();return {id:r.id,lease,product:r.input,attempt:r.attempts};
 });
 app.post('/:id/heartbeat',async(req,reply)=>{const r=await held(req);if(!r)return reply.code(409).send(lost);await db.query(`update ad_renders set lease_expires_at=${LEASE},step=$2 where id=$1`,[r.id,String((req.body as any)?.step||'').slice(0,60)]);return {ok:true};});
 app.get('/:id/image',async(req,reply)=>{const r=await held(req);if(!r)return reply.code(409).send(lost);
  const [i]=await db.query('select i.mime,i.bytes from product_images i join ad_sets s on s.image_id=i.id where s.id=$1 and i.user_id=$2',[r.set_id,r.user_id]);if(!i||r.input.image.rights!=='owned')return reply.code(404).send({error:'no image'});return reply.type(i.mime).send(Buffer.from(i.bytes));});
 app.get('/:id/clips/:clip',async(req,reply)=>{
  const r=await held(req);if(!r)return reply.code(409).send(lost);const n=r.input.footage.findIndex((c:any)=>c.id===(req.params as any).clip);if(n<0)return reply.code(404).send({error:'unknown clip'});
  return relay(req,reply,r.input.footage[n].url,r.project_id,r.media_keys[n]);
 });
 /** Pieces of a playlist video, each link signed for one address and one permission. */
 app.get('/source',async(req,reply)=>{const q=req.query as any;const [url,project,key]=[String(q.u||''),String(q.p||''),String(q.k||'')];if(!auth.verify(String(q.ticket||''),'clip',JSON.stringify([url,project,key])))return reply.code(403).send({error:'forbidden'});return relay(req,reply,url,project,key);});
 async function relay(req:FastifyRequest,reply:any,url:string,project:string,key:string){
  if(!await permitted(project,key))return reply.code(403).send({error:'no permission'});
  const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),180000);reply.raw.on('close',()=>abort.abort());let close:(()=>Promise<void>)|undefined;
  try{
   const range=req.headers.range;const opened=await open(url,range&&/^bytes=\d*-\d*$/.test(range)?{Range:range}:{},abort.signal);close=opened.close;const remote=opened.response;
   // A refusal is final: the renderer reports it and does not ask again.
   if(remote.status!==200&&remote.status!==206)return reply.code(502).send({error:`source answered ${remote.status}`});
   const type=remote.headers.get('content-type')||'';
   if(/mpegurl/i.test(type)||/\.m3u8(?:[?#]|$)/i.test(url)){
    const body=await remote.text();if(body.length>2*1024*1024||!body.startsWith('#EXTM3U'))return reply.code(422).send({error:'not a video'});
    return reply.type('application/vnd.apple.mpegurl').send(rewriteManifest(body,url,u=>'/api/render/source?'+new URLSearchParams({u,p:project,k:key,ticket:auth.issue('clip',JSON.stringify([u,project,key]),1800000)})));
   }
   if(!/^(video\/|audio\/|application\/octet-stream)/i.test(type))return reply.code(422).send({error:'not a video'});
   if(Number(remote.headers.get('content-length'))>MOST)return reply.code(413).send({error:'too large'});
   const headers:Record<string,string>={'Content-Type':type};for(const h of ['content-length','content-range','accept-ranges']){const v=remote.headers.get(h);if(v)headers[h]=v;}
   reply.hijack();reply.raw.writeHead(remote.status,headers);await pipeline(Readable.fromWeb(remote.body as any),reply.raw,{signal:abort.signal});
  }catch{if(!reply.raw.headersSent)return reply.code(502).send({error:'source unreachable'});reply.raw.destroy();}
  finally{clearTimeout(timer);await close?.().catch(()=>{});}
 }
 app.post('/:id/upload',async(req,reply)=>{const r=await held(req);if(!r||!storage)return reply.code(409).send(lost);const key=`ads/${r.id}-${r.attempts}.mp4`;return storage.kind==='bucket'?{url:storage.put(key)}:{url:`/api/render/${r.id}/file`,own:true};});
 app.put('/:id/file',{bodyLimit:MOST},async(req,reply)=>{
  const r=await held(req);if(!r||storage?.kind!=='disk')return reply.code(409).send(lost);const file=diskFile(storage.dir,`${r.id}-${r.attempts}.mp4`);let size=0;
  try{await pipeline(req.body as Readable,async function*(s){for await(const c of s){size+=c.length;if(size>MOST)throw Error('too large');yield c;}},fs.createWriteStream(file));}catch{await fs.promises.rm(file,{force:true});return reply.code(413).send({error:'upload failed'});}
  return {size};
 });
 app.post('/:id/finish',async(req,reply)=>{
  const r=await held(req);if(!r||!storage)return reply.code(409).send(lost);const q=(req.body as any)?.quality||{};const key=`ads/${r.id}-${r.attempts}.mp4`;
  if(storage.kind==='disk'&&!fs.existsSync(diskFile(storage.dir,key)))return reply.code(422).send({error:'no file'});
  const quality={seconds:Number(q.seconds)||0,megabytes:Number(q.megabytes)||0,loudness:Number(q.loudness)||null,issues:(Array.isArray(q.issues)?q.issues:[]).slice(0,10).map((i:any)=>String(i).slice(0,120)),voice:q.voice==='recorded'?'recorded':'missing'};
  const [done]=await db.query(`update ad_renders set status='done',file_key=$3,quality=$4,error=null,step='',lease_token=null,finished_at=now() where id=$1 and lease_token=$2 returning id`,[r.id,r.lease_token,key,JSON.stringify(quality)]);if(!done)return reply.code(409).send(lost);
  // Only the newest version of each ad is kept, so storage does not grow with every try.
  const old=await db.query('update ad_renders o set file_key=null from ad_renders n where n.id=$1 and o.set_id=n.set_id and o.script_id=n.script_id and o.id<>n.id and o.file_key is not null returning (select file_key from ad_renders x where x.id=o.id) as file_key',[r.id]);
  await removeFiles(storage,old.map(o=>o.file_key).filter(Boolean));return {ok:true};
 });
 app.post('/:id/fail',async(req,reply)=>{const r=await held(req);if(!r)return reply.code(409).send(lost);await db.query(`update ad_renders set status='failed',lease_token=null,finished_at=now(),step='',error=$2 where id=$1`,[r.id,String((req.body as any)?.error||'فشل المونتاج').slice(0,300)]);return {ok:true};});

 /** iPhone players ask for a video in pieces, so ranges are answered. */
 app.get('/file/:id',async(req,reply)=>{
  const key=String((req.params as any).id),q=req.query as any;if(storage?.kind!=='disk'||!auth.verify(String(q.ticket||''),'ad',key))return reply.code(403).send({error:'forbidden'});
  const [r]=await db.query(`select file_key from ad_renders where id=$1 and status='done' and file_key is not null`,[key]);if(!r)return reply.code(404).send({error:'not found'});
  const file=diskFile(storage.dir,r.file_key);const size=await fs.promises.stat(file).then(s=>s.size,()=>0);if(!size)return reply.code(404).send({error:'not found'});
  reply.type('video/mp4').header('Accept-Ranges','bytes');if(/^[\w.-]+$/.test(String(q.name||'')))reply.header('Content-Disposition',`attachment; filename="${q.name}"`);
  const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');if(!m||!m[1]&&!m[2])return reply.header('Content-Length',size).send(fs.createReadStream(file));
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2])),end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;if(start>end)return reply.code(416).header('Content-Range',`bytes */${size}`).send();
  return reply.code(206).header('Content-Range',`bytes ${start}-${end}/${size}`).header('Content-Length',end-start+1).send(fs.createReadStream(file,{start,end}));
 });
}
