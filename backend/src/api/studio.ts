import {createHash,randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {Store,ApiError,type Job} from '../jobs/store.ts';
import type {SourceAdapter} from '../sources/adapter.ts';
import {parseImport} from '../sources/adapter.ts';
import {readSavedPage} from '../sources/product-page.ts';
import {readReviews,ReviewInputError} from '../revupulse/index.ts';
import {collected} from '../matching/match.ts';
import {interpretInput,type ProductInput} from '../product/profile.ts';
import {imageSignature} from '../matching/vision.ts';
import {produce} from '../insights/factory.ts';
import {resultsHtml,toCsv,toMarkdown,type Report} from '../insights/export.ts';
import {markets,SourceError,type Marketplace} from '../types.ts';
import {safeMediaUrl} from '../utils.ts';
import type {createAuth} from '../auth.ts';
import {usage,workersAlive} from '../accounts.ts';
import {adminRoutes} from './admin.ts';
import {adFiles,adRoutes,removeFiles} from '../ads/routes.ts';
import type {Storage} from '../ads/storage.ts';

const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const bad=(message:string)=>new ApiError(400,message);
const id=(v:unknown)=>{if(typeof v!=='string'||!uuid.test(v))throw bad('معرّف غير صالح');return v;};
const str=(v:unknown,max:number,label:string,min=0)=>{const s=typeof v==='string'?v.trim():'';if(s.length>max||s.length<min)throw bad(`${label}: ${min?`من ${min} إلى`:'بحد أقصى'} ${max} حرف`);return s;};
const byMatch=(t='')=>`case ${t}match_class when 'exact' then 0 when 'close' then 1 when 'unverified' then 2 when 'related' then 3 else 4 end,${t}match_score desc`;
export const tokenHash=(token:string)=>createHash('sha256').update(token).digest('hex');

export async function studioRoutes(app:FastifyInstance,options:{store:Store;auth:ReturnType<typeof createAuth>;adapter:SourceAdapter;storage?:Storage;wake?:()=>void}){
 const {store,auth,adapter}=options;const db=store.db;
 app.addContentTypeParser(/^image\/(png|jpeg|webp)$/,{parseAs:'buffer',bodyLimit:6*1024*1024},(_req,body,done)=>done(null,body));
 app.addHook('preHandler',async req=>{
  // The shared hook has checked the session. Ones issued before per-code identities all said "authorized": they cannot be told apart.
  if(!(req as any).user)throw new ApiError(401,'سجل الدخول من جديد','UNAUTHENTICATED');
 });
 app.addHook('preHandler',app.rateLimit({max:600,timeWindow:'1 minute'}));
 app.setErrorHandler((error:any,req,reply)=>{
  if(error instanceof ApiError)return reply.code(error.status).send({error:error.message,code:error.code});
  if(error.statusCode&&error.statusCode<500)return reply.code(error.statusCode).send({error:error.statusCode===413?'الملف أكبر من المسموح':error.statusCode===429?'طلبات كثيرة؛ انتظر دقيقة':'طلب غير صالح',code:'BAD_REQUEST'});
  req.log.error({errorType:error?.name,message:error?.message},'studio request failed');return reply.code(500).send({error:'حدث خطأ في السيرفر',code:'INTERNAL'});
 });
 const user=(req:FastifyRequest)=>(req as any).user as string;const param=(req:FastifyRequest,name='id')=>id((req.params as any)[name]);
 const publicJob=(j:Job)=>{const {lease_token,input,user_id,...rest}=j as any;return {...rest,lease_owner:undefined,markets:input?.markets?.length?input.markets:[j.marketplace],match_level:input?.matchLevel||'near',skip_seen:input?.skipSeen===true,cancelling:Boolean(j.cancel_requested&&!j.finished_at)};};

 app.get('/status',async req=>{await adapter.refresh?.(db);const [me]=await db.query('select role from users where id=$1',[user(req)]);return {
  admin:me?.role==='admin',
  database:db.kind,durable:db.durable,worker:await workersAlive(db)>0,source:{id:adapter.id,label:adapter.label,markets:Object.fromEntries(Object.keys(markets).map(m=>[m,adapter.status(m as Marketplace)]))}};});
 app.get('/dashboard',async req=>{
  const jobs=await db.query(`select j.*,p.name as project_name from jobs j join projects p on p.id=j.project_id where j.user_id=$1 order by (j.finished_at is null) desc,j.updated_at desc limit 20`,[user(req)]);
  return {projects:await store.projects(user(req)),jobs:jobs.map(publicJob)};
 });
 app.get('/account',async req=>{const [u]=await db.query('select name,role from users where id=$1',[user(req)]);return {id:user(req),...u,...await usage(db,user(req))};});
 await app.register(scope=>adminRoutes(scope,{db,switchable:Boolean(adapter.refresh)}),{prefix:'/admin'});
 app.delete('/projects/:id',async req=>{const files=await adFiles(db,user(req),param(req));await store.deleteProject(user(req),param(req));await removeFiles(options.storage,files);return {ok:true};});
 adRoutes(app,{store,auth,storage:options.storage,wake:options.wake});
 app.post('/projects',async req=>store.createProject(user(req),str((req.body as any)?.name,120,'اسم المشروع',2)));
 app.patch('/projects/:id',async req=>{const b=(req.body||{}) as any;await store.updateProject(user(req),param(req),{name:b.name===undefined?undefined:str(b.name,120,'اسم المشروع',2),archived:typeof b.archived==='boolean'?b.archived:undefined});return {ok:true};});
 app.get('/projects/:id',async req=>{
  const pid=param(req);const project=await store.project(user(req),pid);
  const jobs=await db.query('select * from jobs where project_id=$1 and user_id=$2 order by created_at desc limit 50',[pid,user(req)]);
  const history=await db.query('select generation,profile,input,image_id,created_at from product_profiles where project_id=$1 and user_id=$2 order by generation desc',[pid,user(req)]);
  return {project,profile:await store.currentProfile(user(req),pid)||null,jobs:jobs.map(publicJob),history};
 });
 app.post('/projects/:id/image',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async req=>{
  if(!Buffer.isBuffer(req.body))throw bad('ارفع صورة PNG أو JPG أو WebP');
  let signature;try{signature=await imageSignature(req.body);}catch{throw bad('الملف ليس صورة صالحة');}
  return {imageId:await store.saveImage(user(req),param(req),String(req.headers['content-type']),req.body,signature)};
 });
 app.get('/images/:id',async(req,reply)=>{const image=await store.image(user(req),param(req));return reply.type(image.mime).header('Content-Security-Policy',"default-src 'none'").send(Buffer.from(image.bytes));});

 const readInput=(body:any):ProductInput=>{
  if(!Object.hasOwn(markets,body?.marketplace))throw bad('اختر متجر أمازون');
  const a=body.attributes||{};const attributes=Object.fromEntries(['brand','model','color','material','dimensions'].map(k=>[k,str(a[k],80,'المواصفة')]));
  const pieces=a.pieces===undefined||a.pieces===''?undefined:Number(a.pieces);if(pieces!==undefined&&!(Number.isInteger(pieces)&&pieces>0&&pieces<10000))throw bad('عدد القطع غير صالح');
  const input={name:str(body.name,300,'اسم المنتج'),reference:str(body.reference,2000,'الرابط'),searchQuery:str(body.searchQuery,200,'عبارة البحث'),notes:str(body.notes,1000,'الملاحظات'),marketplace:body.marketplace,attributes:{...attributes,pieces}};
  if(!input.name&&!input.reference)throw bad('اكتب اسم المنتج أو رابطه أو ASIN');return input;
 };
 const interpret=(input:ProductInput,image:boolean)=>{try{return interpretInput(input,image);}catch(e){throw bad(e instanceof Error?e.message:'رابط غير صالح');}};
 app.post('/interpret',async req=>interpret(readInput(req.body),Boolean((req.body as any)?.imageId)));
 app.put('/projects/:id/product',async req=>{
  const body=req.body as any,input=readInput(body);const imageId=body.imageId?id(body.imageId):undefined;const interpreted=interpret(input,Boolean(imageId));
  if(interpreted.needsSearchQuery)throw new ApiError(422,'اكتب عبارة البحث بالإنجليزية أو أكدها','NEEDS_QUERY');
  if(interpreted.conflicts.length&&body.confirmConflicts!==true)throw new ApiError(409,interpreted.conflicts.join(' '),'CONFLICT');
  return store.setProduct(user(req),param(req),input,interpreted,imageId);
 });
 app.post('/projects/:id/jobs',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(req,reply)=>{
  const b=(req.body||{}) as any;if(!['exact','discovery'].includes(b.mode))throw bad('وضع البحث غير معروف');
  const count=(v:unknown,label:string)=>{const n=Number(v??0);if(!Number.isInteger(n)||n<0||n>100)throw bad(`${label}: من 1 إلى 100`);return n;};
  const videos=count(b.videos,'عدد الفيديوهات'),images=count(b.images,'عدد الصور');if(!videos&&!images)throw bad('اختر عدد فيديوهات أو صور');
  const list=b.markets===undefined?undefined:Array.isArray(b.markets)&&b.markets.length&&b.markets.length<=Object.keys(markets).length&&b.markets.every((m:unknown)=>typeof m==='string'&&Object.hasOwn(markets,m))?[...new Set(b.markets)]:null;if(list===null)throw bad('اختر متجرًا واحدًا على الأقل من القائمة');
  if(b.matchLevel!==undefined&&!Object.hasOwn(collected,b.matchLevel))throw bad('درجة التطابق غير معروفة');
  await adapter.refresh?.(db);
  const job=await store.createJob(user(req),param(req),{mode:b.mode,source:adapter.id,videos,images,input:{markets:b.mode==='discovery'?list:undefined,matchLevel:b.matchLevel,skipSeen:b.skipSeen===true},idempotencyKey:b.requestId?id(b.requestId):undefined});
  return reply.code(202).send(publicJob(job));
 });
 app.post('/projects/:id/import',{bodyLimit:3*1024*1024},async(req,reply)=>{
  const b=(req.body||{}) as any;const profile=await store.currentProfile(user(req),param(req));if(!profile)throw new ApiError(409,'أدخل المنتج أولًا');
  if(b.confirmRights!==true)throw bad('أكد أن لديك حق استخدام هذه البيانات للتحليل');
  const market=(b.marketplace??profile.input.marketplace) as Marketplace;if(!Object.hasOwn(markets,market))throw bad('المتجر غير معروف');
  const {items,errors}=parseImport(b.items,market,profile.input.asin);
  if(errors.length)throw new ApiError(422,errors.slice(0,8).join(' — '),'IMPORT_INVALID');
  const job=await store.createJob(user(req),param(req),{mode:'import',source:'import',videos:0,images:0,marketplace:market,input:{items},idempotencyKey:b.requestId?id(b.requestId):undefined});
  return reply.code(202).send(publicJob(job));
 });
 /** Written reviews, read by RevuPulse's reader. Each addition joins the ones already added, so they can come in parts. */
 app.post('/projects/:id/reviews',{bodyLimit:8*1024*1024,config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(req,reply)=>{
  const b=(req.body||{}) as any,owner=user(req),pid=param(req);const project=await store.project(owner,pid);const profile=await store.currentProfile(owner,pid);if(!profile)throw new ApiError(409,'أدخل المنتج أولًا');
  if(b.confirmRights!==true)throw bad('أكد إن ليك حق تستخدم الريفيوهات دي في التحليل');
  if(typeof b.text!=='string'||!b.text.trim())throw bad('الصق الريفيوهات أو اختار ملف الأول');
  const {asin,marketplace}=profile.input;const link=typeof b.url==='string'?b.url.trim():'';let read;
  try{read=await readReviews(b.text,link||(asin?{asin,marketplace,canonicalUrl:`https://www.${marketplace}/dp/${asin}`}:null));}
  catch(e){if(e instanceof ReviewInputError)throw new ApiError(422,e.message,e.code);throw e;}
  const {items,errors}=parseImport(read.rows,read.market);if(errors.length)throw new ApiError(422,errors.slice(0,8).join('، '),'IMPORT_INVALID');
  // The id makes a retried request return its first job, so what that job already holds is not counted as new again.
  const requestId=b.requestId?id(b.requestId):randomUUID();
  const [last]=b.replace===true?[]:await db.query(`select marketplace,input from jobs where project_id=$1 and generation=$2 and mode='import' and id<>$3 order by created_at desc limit 1`,[pid,project.generation,requestId]);
  const before=(last?.input?.items||[]) as typeof items;
  if(before.length&&last.marketplace!==read.market)throw new ApiError(422,`الريفيوهات اللي عندك من ${last.marketplace} ودي من ${read.market}. خليهم من متجر واحد، أو علّم «ابدأ من جديد».`,'OTHER_MARKET');
  const all=new Map([...before,...items].map(i=>[i.productAsin+(i.id||i.body||i.videos[0]?.url),i]));
  if(all.size>500)throw new ApiError(422,'الحد الأقصى 500 ريفيو للمنتج','TOO_MANY');
  const job=await store.createJob(owner,pid,{mode:'import',source:'revupulse',videos:0,images:0,marketplace:read.market,input:{items:[...all.values()]},idempotencyKey:requestId});
  return reply.code(202).send({jobId:job.id,added:all.size-before.length,total:all.size,notes:read.notes});
 });
 /** Reads a product page the user saved in their own browser. Nothing is stored and nothing is fetched here. */
 app.addContentTypeParser('text/html',{parseAs:'string',bodyLimit:8*1024*1024},(_req,body,done)=>done(null,body));
 app.post('/read-page',{bodyLimit:8*1024*1024,config:{rateLimit:{max:60,timeWindow:'1 minute'}}},async req=>{
  if(typeof req.body!=='string')throw bad('ارفع ملف HTML');
  try{const p=readSavedPage(req.body);return {asin:p.asin,market:p.market,title:p.title,excluded:p.excluded,items:p.reviews.map(r=>({asin:p.asin,...(r.asin!==p.asin?{asin:r.asin}:{}),productTitle:p.title,reviewId:r.id,title:r.title,body:r.body,rating:r.rating,date:r.date,sourceUrl:r.sourceUrl,videos:r.videos,images:r.images})).filter(r=>r.videos.length||r.images.length||r.body)};}
  catch(error){if(error instanceof SourceError)throw new ApiError(422,error.message,error.code);throw error;}
 });
 app.get('/jobs/:id/export',async(req,reply)=>{
  const job=await store.job(user(req),param(req));const format=(req.query as any).format;if(format!=='csv'&&format!=='html')throw bad('صيغة غير معروفة');
  const media=await db.query(`select m.*,p.title as product_title,p.url as product_url,p.image_url as product_image from media_references m left join discovered_products p on p.job_id=m.job_id and p.marketplace=m.marketplace and p.asin=m.asin where m.job_id=$1 and m.playback_status<>'invalid' order by ${byMatch('m.')},m.created_at,m.id`,[job.id]);
  const [project]=await db.query('select name from projects where id=$1',[job.project_id]);
  return reply.type(format==='csv'?'text/csv; charset=utf-8':'text/html; charset=utf-8').header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'").header('Content-Disposition',`attachment; filename="creative-radaar-results.${format}"`).send(format==='csv'?toCsv(media):resultsHtml(project.name,job,media));
 });
 app.get('/jobs/:id',async req=>{
  const job=await store.job(user(req),param(req));const after=Number((req.query as any).after)||0;
  return {job:publicJob(job),events:await db.query('select id::int,at,level,code,message from job_events where job_id=$1 and id>$2 order by id limit 200',[job.id,after])};
 });
 app.get('/jobs/:id/results',async req=>{
  const job=await store.job(user(req),param(req));
  const products=await db.query(`select * from discovered_products where job_id=$1 order by ${byMatch()},ratings_count desc`,[job.id]);
  const media=await db.query(`select * from media_references where job_id=$1 order by ${byMatch()},created_at,id`,[job.id]);
  const attempts=await db.query('select marketplace,operation,outcome,count(*)::int as n from source_attempts where job_id=$1 group by 1,2,3 order by 1,2,3',[job.id]);
  const strip=({user_id,...r}:any)=>r;return {products:products.map(strip),media:media.map(strip),attempts};
 });
 app.post('/jobs/:id/cancel',async req=>publicJob(await store.cancel(user(req),param(req))));
 app.post('/jobs/:id/pause',async req=>publicJob(await store.pause(user(req),param(req))));
 app.post('/jobs/:id/resume',async req=>publicJob(await store.resume(user(req),param(req))));
 /** The user vouches for a product we could not verify; only then is its media collected. */
 app.post('/jobs/:id/products/:pid/confirm',async req=>{
  const job=await store.job(user(req),param(req));const [row]=await db.query(`update discovered_products set user_confirmed=true,inspect_status=case when inspected_at is null then 'pending' else inspect_status end where id=$1 and job_id=$2 and match_class in ('unverified','related') returning id`,[param(req,'pid'),job.id]);
  if(!row)throw new ApiError(409,'لا يمكن تأكيد منتج مرفوض');
  return publicJob(await store.resume(user(req),job.id));
 });
 /** The same vouching for every product of the same kind at once. Ones with a stated difference still need their own tap. */
 app.post('/jobs/:id/confirm-same-kind',async req=>{
  const job=await store.job(user(req),param(req));const rows=await db.query(`update discovered_products set user_confirmed=true where job_id=$1 and match_class='unverified' and not user_confirmed and inspect_status='pending' returning id`,[job.id]);
  if(!rows.length)throw new ApiError(409,'لا توجد منتجات تنتظر تأكيدك');
  return publicJob(await store.resume(user(req),job.id));
 });
 app.patch('/media/:id',async req=>{
  const b=(req.body||{}) as any;const tags=b.tags===undefined?null:JSON.stringify(Object.fromEntries(['format','camera','demo','hook','note'].map(k=>[k,str(b.tags?.[k],200,'الملاحظة')]).filter(([,v])=>v)));
  const [row]=await db.query('update media_references set selected=coalesce($3,selected),tags=coalesce($4::jsonb,tags) where id=$1 and user_id=$2 returning id,selected,tags',[param(req),user(req),typeof b.selected==='boolean'?b.selected:null,tags]);
  if(!row)throw new ApiError(404,'المرجع غير موجود','NOT_FOUND');return row;
 });
 app.post('/media/:id/ticket',async req=>{
  const [m]=await db.query('select url,rights from media_references where id=$1 and user_id=$2',[param(req),user(req)]);if(!m)throw new ApiError(404,'المرجع غير موجود','NOT_FOUND');
  if(!safeMediaUrl(m.url))throw new ApiError(409,'هذا الملف خارج مواقع المعاينة المسموحة؛ افتحه من رابطه');
  const path='/api/media?'+new URLSearchParams({u:m.url,ticket:auth.issue('media',m.url,15*60000)});
  return {path,download:m.rights==='reference_only'?null:'/api/media?'+new URLSearchParams({u:m.url,download:'1',ticket:auth.issue('download',m.url,15*60000)})};
 });

 /** Selected references and the newest analysed job of the current product generation. */
 const workspace=async(owner:string,pid:string):Promise<Report&{jobId:string|null;batches:any[]}>=>{
  const project=await store.project(owner,pid);const profile=await store.currentProfile(owner,pid);
  const [job]=await db.query(`select j.* from jobs j where j.project_id=$1 and j.generation=$2 and exists(select 1 from review_insights i where i.job_id=j.id) order by j.created_at desc limit 1`,[pid,project.generation]);
  const insights=job?await db.query('select kind,theme,label,basis,mentions,evidence from review_insights where job_id=$1 order by mentions desc,theme',[job.id]):[];
  const angles=job?await db.query('select id,payload from angles where job_id=$1 order by position',[job.id]):[];
  const media=await db.query(`select distinct on(m.media_key) m.* from media_references m join jobs j on j.id=m.job_id where m.project_id=$1 and j.generation=$2 and m.selected order by m.media_key,m.created_at desc`,[pid,project.generation]);
  const briefs=await db.query(`select b.id,b.batch_id,b.kind,b.payload,b.created_at from creative_briefs b join jobs j on j.id=b.job_id where b.project_id=$1 and j.generation=$2 order by b.created_at desc,b.position`,[pid,project.generation]);
  const latest=briefs[0]?.batch_id;const experiments=await db.query('select id,angle_id,name,hypothesis,variable,status,metrics,learning,created_at from experiments where project_id=$1 order by created_at desc',[pid]);
  return {project:project.name,product:profile?.profile,generatedAt:new Date().toISOString(),job:job&&{status:job.status,reason:job.reason},jobId:job?.id||null,insights,angles:angles.map(a=>({id:a.id,...a.payload})),media:media.map(({user_id,...m}:any)=>m),
   briefs:briefs.filter(b=>b.batch_id===latest),batches:[...new Map(briefs.map(b=>[b.batch_id,{id:b.batch_id,created_at:b.created_at}])).values()],experiments};
 };
 app.get('/projects/:id/workspace',async req=>workspace(user(req),param(req)));
 app.post('/projects/:id/briefs',async req=>{
  const b=(req.body||{}) as any,w=await workspace(user(req),param(req));
  const chosen=Array.isArray(b.angles)&&b.angles.length?w.angles.filter((a:any)=>b.angles.includes(a.id)):w.angles.slice(0,5);
  if(!chosen.length||!w.jobId)throw new ApiError(409,'لا توجد زوايا مبنية على مراجعات بعد. اجمع أو استورد مراجعات أولًا، لأننا لا نكتب إعلانات بلا دليل.');
  const hooks=Number(b.hooks??8);if(!Number.isInteger(hooks)||hooks<5||hooks>10)throw bad('عدد الافتتاحيات من 5 إلى 10');
  const ratios=(Array.isArray(b.ratios)?b.ratios:['9:16','1:1']).filter((r:any)=>r==='9:16'||r==='1:1');if(!ratios.length)throw bad('اختر مقاسًا واحدًا على الأقل');
  const briefs=produce(w.product,chosen,{hooks,ratios,videoTool:str(b.videoTool,40,'أداة الفيديو')||'Gemini',name:str(b.name,120,'اسم المنتج')||undefined});const batch=randomUUID();
  await db.tx(async q=>{let n=0;for(const x of briefs)await q.query('insert into creative_briefs(id,batch_id,user_id,project_id,job_id,kind,position,payload) values($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),batch,user(req),param(req),w.jobId,x.kind,n++,JSON.stringify(x.payload)]);});
  return workspace(user(req),param(req));
 });
 app.post('/projects/:id/experiments',async req=>{
  const b=(req.body||{}) as any;await store.project(user(req),param(req));
  let angle:string|null=null;if(b.angleId){const [a]=await db.query('select id from angles where id=$1 and project_id=$2 and user_id=$3',[id(b.angleId),param(req),user(req)]);if(!a)throw bad('الزاوية غير موجودة');angle=a.id;}
  const [row]=await db.query('insert into experiments(id,user_id,project_id,angle_id,name,hypothesis,variable) values($1,$2,$3,$4,$5,$6,$7) returning *',[randomUUID(),user(req),param(req),angle,str(b.name,160,'اسم التجربة',2),str(b.hypothesis,1000,'الفرضية',3),str(b.variable,200,'المتغير')]);
  const {user_id,...out}=row;return out;
 });
 app.patch('/experiments/:id',async req=>{
  const b=(req.body||{}) as any;if(b.status!==undefined&&!['planned','running','won','lost','inconclusive'].includes(b.status))throw bad('حالة غير معروفة');
  const metrics=b.metrics===undefined?null:JSON.stringify(Object.fromEntries(['spend','impressions','clicks','orders','revenue'].filter(k=>b.metrics?.[k]!==undefined&&b.metrics[k]!=='').map(k=>{const n=Number(b.metrics[k]);if(!Number.isFinite(n)||n<0)throw bad('الأرقام غير صالحة');return [k,n];})));
  const [row]=await db.query('update experiments set status=coalesce($3,status),metrics=coalesce($4::jsonb,metrics),learning=coalesce($5,learning),updated_at=now() where id=$1 and user_id=$2 returning id,status,metrics,learning',[param(req),user(req),b.status??null,metrics,b.learning===undefined?null:str(b.learning,2000,'ما تعلمته')]);
  if(!row)throw new ApiError(404,'التجربة غير موجودة','NOT_FOUND');return row;
 });
 app.get('/projects/:id/export',async(req,reply)=>{
  const format=(req.query as any).format||'md';const w=await workspace(user(req),param(req));
  const send=(type:string,ext:string,body:string)=>reply.type(type).header('Content-Disposition',`attachment; filename="creative-radaar.${ext}"`).send(body);
  if(format==='csv')return send('text/csv; charset=utf-8','csv',toCsv(w.media));
  if(format==='json')return send('application/json; charset=utf-8','json',JSON.stringify(w,null,2));
  if(format==='md')return send('text/markdown; charset=utf-8','md',toMarkdown(w));throw bad('صيغة غير معروفة');
 });
}
