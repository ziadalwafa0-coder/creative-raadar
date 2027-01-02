import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Queryable} from '../db/index.ts';
import {ApiError,type Store} from '../jobs/store.ts';
import type {createAuth} from '../auth.ts';
import {videoType} from '../utils.ts';
import {audit} from '../accounts.ts';
import {problems,type Product,type Script} from './schema.ts';
import {cast,shortlist,type Found} from './shortlist.ts';
import {writeScripts} from './scripts.ts';
import {diskFile,type Storage} from './storage.ts';

const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id=(v:unknown)=>{if(typeof v!=='string'||!uuid.test(v))throw new ApiError(400,'معرّف غير صالح');return v;};
const text=(v:unknown,max:number,label:string,min=1)=>{const s=typeof v==='string'?v.trim():'';if(s.length<min||s.length>max)throw new ApiError(400,`${label}: من ${min} إلى ${max} حرف`);return s;};
/** Videos of this product's own search, same product only, working, newest copy of each. */
export async function usableVideos(q:Queryable,project:string,generation:number){
 return q.query(`select distinct on(m.media_key) m.id,m.media_key,m.url,m.poster,m.source_url,m.title,m.rating,m.match_class,m.playback_status,r.title as review_title,r.body
  from media_references m join jobs j on j.id=m.job_id left join reviews r on r.job_id=m.job_id and r.asin=m.asin and r.review_id=m.review_id
  where m.project_id=$1 and j.generation=$2 and m.kind='video' and m.match_class in ('exact','close') and m.playback_status<>'invalid' order by m.media_key,m.created_at desc`,[project,generation]);
}
const asFound=(m:any):Found=>({url:m.url,source_url:m.source_url,review_id:m.id,title:m.review_title||m.title||'',body:m.body||'',rating:m.rating,match_class:m.match_class,playback_status:m.playback_status});
const product=(set:any,scripts:Script[]):Product=>({id:set.id,name:set.name,facts:set.facts,image:{rights:set.image_id?'owned':'placeholder',file:set.image_id?'image':undefined},basis:{kind:'reviews',note:'زوايا من مراجعات المشترين'},scripts});

export interface AdOptions {store:Store;auth:ReturnType<typeof createAuth>;storage?:Storage;wake?:()=>void}
export function adRoutes(app:FastifyInstance,{store,auth,storage,wake}:AdOptions){
 const db=store.db;const user=(req:FastifyRequest)=>(req as any).user as string;const param=(req:FastifyRequest,name='id')=>id((req.params as any)[name]);
 const latest=async(owner:string,project:any)=>(await db.query('select * from ad_sets where project_id=$1 and user_id=$2 and generation=$3 order by created_at desc limit 1',[project.id,owner,project.generation]))[0];
 const ownSet=async(owner:string,set:string)=>{const [row]=await db.query('select * from ad_sets where id=$1 and user_id=$2',[set,owner]);if(!row)throw new ApiError(404,'الإعلانات غير موجودة','NOT_FOUND');return row;};

 async function view(owner:string,pid:string){
  const project=await store.project(owner,pid);const [profile]=await db.query('select image_id from product_profiles where project_id=$1 and generation=$2',[pid,project.generation]);
  const [set,videos,permissions]=await Promise.all([latest(owner,project),usableVideos(db,pid,project.generation),db.query('select id,media_key,given_by,proof,created_at from clip_permissions where project_id=$1 and user_id=$2 and revoked_at is null',[pid,owner])]);
  const granted=new Map(permissions.map(p=>[p.media_key,p]));const scripts=(set?.scripts||[]) as Script[];
  // One list for all five ads: a video is approved once, whichever ads it suits.
  const suggested=new Map<string,{score:number;for:{script:number;scene:number;why:string[]}[]}>();const found=videos.map(asFound);
  scripts.forEach((s,n)=>{for(const p of shortlist(s,found,6)){const e=suggested.get(p.id)||{score:0,for:[]};e.score=Math.max(e.score,p.score);e.for.push({script:n,scene:p.scene,why:p.why});suggested.set(p.id,e);}});
  const clips=videos.map(v=>({id:v.id,url:v.url,type:videoType(v.url)||'mp4',poster:v.poster,source_url:v.source_url,title:v.review_title||v.title||'',body:(v.body||'').slice(0,240),match_class:v.match_class,score:suggested.get(v.id)?.score??(v.match_class==='exact'?1:0),for:suggested.get(v.id)?.for||[],permission:granted.get(v.media_key)||null}))
   .sort((a,b)=>Number(Boolean(b.permission))-Number(Boolean(a.permission))||b.score-a.score).slice(0,40);
  const renders=set?await db.query(`select distinct on(script_id) id,script_id,status,step,error,quality,extra,media_keys,created_at,finished_at,created_at<$2 as outdated from ad_renders where set_id=$1 order by script_id,created_at desc`,[set.id,set.updated_at]):[];
  const [added]=await db.query(`select j.id,j.finished_at,(select count(*)::int from reviews r where r.job_id=j.id) as count from jobs j where j.project_id=$1 and j.generation=$2 and j.mode='import' order by j.created_at desc limit 1`,[pid,project.generation]);
  return {reviews:{count:added?.count||0,reading:Boolean(added&&!added.finished_at)},hasImage:Boolean(profile?.image_id),videos:videos.length,ready:Boolean(storage),
   set:set&&{id:set.id,name:set.name,facts:set.facts,useImage:Boolean(set.image_id),scripts},clips,
   renders:renders.map(({media_keys,...r})=>({...r,revoked:media_keys.some((k:string)=>!granted.has(k))}))};
 }
 app.get('/projects/:id/ads',async req=>view(user(req),param(req)));
 app.post('/projects/:id/ads',async req=>{
  const owner=user(req),pid=param(req),project=await store.project(owner,pid);const profile=await store.currentProfile(owner,pid);
  // Searches here are for videos. What buyers say comes from the RevuPulse file, which arrives as an import, or from the same reader on this page.
  const [job]=await db.query(`select id from jobs j where project_id=$1 and generation=$2 and mode='import' and exists(select 1 from angles a where a.job_id=j.id) order by created_at desc limit 1`,[pid,project.generation]);
  const angles=job?(await db.query('select payload from angles where job_id=$1 order by position',[job.id])).map(a=>a.payload):[];
  const complaints=new Map((job?await db.query(`select theme,evidence from review_insights where job_id=$1 and kind='pain'`,[job.id]):[]).map(r=>[r.theme,r.evidence]));
  // The mined line is often only a title; the owner reads the review itself.
  const words=new Map((job?await db.query('select asin,review_id,title,body from reviews where job_id=$1',[job.id]):[]).map(r=>[r.asin+r.review_id,[r.title,r.body].filter(Boolean).join('. ')]));
  const full=(list:any[]=[])=>[...new Map(list.map(e=>[e.asin+e.reviewId,{...e,quote:((t:string)=>t.length>240?t.slice(0,237)+'…':t)(words.get(e.asin+e.reviewId)||e.quote)}])).values()];
  for(const a of angles)a.evidence=full(a.evidence);for(const [k,v]of complaints)complaints.set(k,full(v));
  const previous=await latest(owner,project);const scripts=profile?writeScripts(profile.profile,angles,previous?.name,complaints):[];
  if(!scripts.length)throw new ApiError(409,'السكريبتات بتتكتب من كلام المشترين، ولسه مفيش ريفيوهات كفاية فيها مشكلة أو ميزة واضحة. ضيف ريفيوهات أكتر.','NO_ANGLES');
  await db.query('insert into ad_sets(id,user_id,project_id,job_id,generation,name,facts,image_id,scripts) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',[randomUUID(),owner,pid,job.id,project.generation,previous?.name||profile!.profile.name||profile!.profile.searchQuery,JSON.stringify(previous?.facts||[]),previous?.image_id||null,JSON.stringify(scripts)]);
  return view(owner,pid);
 });
 app.put('/ads/:id',async req=>{
  const owner=user(req),set=await ownSet(owner,param(req));const b=(req.body||{}) as any;
  if(b.name!==undefined)set.name=text(b.name,80,'اسم المنتج في الإعلان',2);
  if(b.facts!==undefined){if(!Array.isArray(b.facts)||b.facts.length>20)throw new ApiError(400,'حتى 20 معلومة مؤكدة');set.facts=b.facts.map((f:any)=>text(f,160,'المعلومة'));}
  if(b.useImage!==undefined){const [p]=await db.query('select image_id from product_profiles where project_id=$1 and generation=$2',[set.project_id,set.generation]);set.image_id=b.useImage===true?p?.image_id||null:null;}
  if(b.script!==undefined){
   const s=(set.scripts as Script[]).find(x=>x.id===b.script.id);if(!s||!Array.isArray(b.script.scenes)||b.script.scenes.length!==s.scenes.length)throw new ApiError(400,'السكريبت غير مطابق');
   s.scenes.forEach((scene,i)=>{const voice=text(b.script.scenes[i]?.voice,160,`كلام المشهد ${i+1}`);if(voice!==scene.voice)scene.loud=[];scene.voice=voice;scene.text=text(b.script.scenes[i]?.text??'',40,`النص على الشاشة في المشهد ${i+1}`,0);});s.title=s.scenes[0].voice;
  }
  const wrong=problems(product(set,set.scripts));if(wrong.length)throw new ApiError(422,wrong.slice(0,4).join(' / '),'AD_COPY');
  await db.query('update ad_sets set name=$3,facts=$4,image_id=$5,scripts=$6,updated_at=now() where id=$1 and user_id=$2',[set.id,owner,set.name,JSON.stringify(set.facts),set.image_id,JSON.stringify(set.scripts)]);return view(owner,set.project_id);
 });

 /** The owner's own statement, video by video. Nothing else in the system writes this table. */
 app.post('/projects/:id/permissions',async req=>{
  const owner=user(req),pid=param(req),project=await store.project(owner,pid);const b=(req.body||{}) as any;
  if(!Array.isArray(b.media)||!b.media.length||b.media.length>40)throw new ApiError(400,'اختار من 1 إلى 40 فيديو');const wanted=new Set(b.media.map(id));
  const from=text(b.givenBy,200,'مين وافق',2),proof=text(b.proof,500,'الإثبات',3);
  const videos=(await usableVideos(db,pid,project.generation)).filter(v=>wanted.has(v.id));if(videos.length!==wanted.size)throw new ApiError(404,'فيديو من المختارين غير موجود في نتائج المنتج الحالي','NOT_FOUND');
  await db.tx(async q=>{for(const v of videos)await q.query(`insert into clip_permissions(id,user_id,project_id,media_key,source_url,given_by,proof,recorded_by) values($1,$2,$3,$4,$5,$6,$7,$2) on conflict(project_id,media_key) where revoked_at is null do update set given_by=excluded.given_by,proof=excluded.proof`,[randomUUID(),owner,pid,v.media_key,v.source_url,from,proof]);
   await audit(q,owner,'clips.permitted',pid,{videos:videos.length,from,proof});});
  return view(owner,pid);
 });
 app.delete('/permissions/:id',async req=>{
  const [p]=await db.query('update clip_permissions set revoked_at=now() where id=$1 and user_id=$2 and revoked_at is null returning project_id,media_key',[param(req),user(req)]);if(!p)throw new ApiError(404,'الإذن غير موجود','NOT_FOUND');
  await db.query(`update ad_renders set status='cancelled',finished_at=now(),lease_token=null,error='الإذن اتسحب' where project_id=$1 and status in ('queued','rendering') and media_keys ? $2`,[p.project_id,p.media_key]);
  await audit(db,user(req),'clip.revoked',p.project_id,{media:p.media_key});return view(user(req),p.project_id);
 });

 app.post('/ads/:id/renders',async req=>{
  const owner=user(req),set=await ownSet(owner,param(req));const b=(req.body||{}) as any;if(!storage)throw new ApiError(503,'مكان حفظ الإعلانات لم يُضبط على السيرفر بعد','NO_STORAGE');
  const project=await store.project(owner,set.project_id);if(project.generation!==set.generation)throw new ApiError(409,'المنتج اتغير. اكتب سكريبتات جديدة للمنتج الحالي');
  const chosen=(set.scripts as Script[]).filter(s=>!Array.isArray(b.scripts)||b.scripts.includes(s.id));if(!chosen.length)throw new ApiError(400,'اختار إعلان واحد على الأقل');
  const live=await db.query('select media_key,given_by,proof,recorded_by,created_at from clip_permissions where project_id=$1 and revoked_at is null',[set.project_id]);const granted=new Map(live.map(p=>[p.media_key,p]));
  const videos=(await usableVideos(db,set.project_id,set.generation)).filter(v=>granted.has(v.media_key));
  if(!videos.length)throw new ApiError(409,'أكد الإذن لفيديو واحد على الأقل قبل المونتاج','NO_PERMITTED_CLIP');
  const rows=chosen.map(s=>{const {script,used,extra}=cast(s,videos.map(asFound));const clips=used.map(u=>videos.find(v=>v.id===u)!);
   const input:Product={...product(set,[script]),footage:clips.map(v=>{const p=granted.get(v.media_key)!;return {id:v.id,url:v.url,source:v.source_url,rights:'permitted',proof:p.proof,permission:{from:p.given_by,confirmedBy:p.recorded_by,date:new Date(p.created_at).toISOString().slice(0,10)}};})};
   const wrong=problems(input);if(wrong.length)throw new ApiError(422,wrong.slice(0,4).join(' / '),'AD_COPY');return {s,input,keys:clips.map(v=>v.media_key),extra};});
  await db.tx(async q=>{
   await q.query('select 1 from users where id=$1 for no key update',[owner]);
   const waiting=new Set((await q.query(`select set_id||script_id as k from ad_renders where user_id=$1 and status in ('queued','rendering')`,[owner])).map(r=>r.k));
   const fresh=rows.filter(r=>!waiting.has(set.id+r.s.id));if(waiting.size+fresh.length>10)throw new ApiError(429,'فيه 10 إعلانات في الانتظار. استنى لما يخلصوا','RENDER_LIMIT');
   for(const r of fresh)await q.query('insert into ad_renders(id,user_id,project_id,set_id,script_id,input,media_keys,extra) values($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),owner,set.project_id,set.id,r.s.id,JSON.stringify(r.input),JSON.stringify(r.keys),JSON.stringify(r.extra)]);
  });
  wake?.();return view(owner,set.project_id);
 });
 app.delete('/renders/:id',async req=>{const [r]=await db.query(`update ad_renders set status='cancelled',finished_at=now(),lease_token=null where id=$1 and user_id=$2 and status in ('queued','rendering') returning project_id`,[param(req),user(req)]);if(!r)throw new ApiError(409,'الإعلان لا ينتظر المونتاج');return view(user(req),r.project_id);});
 app.get('/renders/:id/file',async req=>{
  const [r]=await db.query(`select * from ad_renders where id=$1 and user_id=$2 and status='done'`,[param(req),user(req)]);if(!r||!storage)throw new ApiError(404,'الإعلان غير جاهز','NOT_FOUND');
  const live=new Set((await db.query('select media_key from clip_permissions where project_id=$1 and revoked_at is null',[r.project_id])).map(p=>p.media_key));
  if(r.media_keys.some((k:string)=>!live.has(k)))throw new ApiError(409,'إذن فيديو في الإعلان ده اتسحب. اعمل مونتاج جديد من غيره','PERMISSION_REVOKED');
  const name=(req.query as any).download==='1'?`ad-${r.script_id}.mp4`:undefined;
  return {url:storage.kind==='bucket'?storage.get(r.file_key,name):`/api/render/file/${r.id}?`+new URLSearchParams({ticket:auth.issue('ad',r.id,3600000),...(name?{name}:{})})};
 });
}
/** Call before the project's rows go: afterwards nothing remembers where its videos were. */
export async function adFiles(db:Queryable,owner:string,project:string):Promise<string[]>{return(await db.query('select file_key from ad_renders where project_id=$1 and user_id=$2 and file_key is not null',[project,owner])).map(r=>r.file_key);}
export async function removeFiles(storage:Storage|undefined,keys:string[]){if(storage)for(const key of keys)await(storage.kind==='bucket'?storage.remove(key):fs.promises.rm(diskFile(storage.dir,key),{force:true})).catch(()=>{});}
