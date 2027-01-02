import {createHash,randomUUID} from 'node:crypto';
import {count} from '../accounts.ts';
import type {Db,Queryable} from '../db/index.ts';
import {activeStatuses,LeaseLost,type Job,type JobStatus} from './store.ts';
import {ImportAdapter,productUrl,refusalCodes,type SourceAdapter,type SourceProduct,type SourceReview} from '../sources/adapter.ts';
import {classifyProduct,collected,type MatchLevel,type MatchResult} from '../matching/match.ts';
import {compareSignatures,imageSignature,visionFailed,type ImageSignature,type VisionResult} from '../matching/vision.ts';
import {familyOf,searchPhrases} from '../matching/families.ts';
import {fetchImage,probeMedia,type ProbeResult} from '../media.ts';
import {mineReviews} from '../insights/mine.ts';
import {buildAngles} from '../insights/angles.ts';
import type {ProductProfile} from '../product/profile.ts';
import {similarity,type Embed} from '../matching/embed.ts';
import {safeMediaUrl,videoType} from '../utils.ts';
import {markets as allMarkets,SourceError,type Marketplace} from '../types.ts';

const active=`('${activeStatuses.join("','")}')`;
export interface WorkerOptions {
 db:Db;adapter:SourceAdapter;concurrency?:number;/** Jobs of one account that may run at once across all workers, so nobody waits behind a single busy customer. */perUser?:number;pollMs?:number;leaseMs?:number;timeoutMs?:number;maxAttempts?:number;retryMs?:number;
 maxProducts?:number;maxSearchPages?:number;maxReviewPages?:number;maxSourceRequests?:number;cooldownMs?:number;
 probe?:(url:string,kind:'video'|'image',signal:AbortSignal)=>Promise<ProbeResult>;loadImage?:(url:string,signal:AbortSignal)=>Promise<Uint8Array>;
 /** Optional photo model, loaded on first use. Without it, ranking uses the listing text and the photo signature. */
 embedder?:()=>Promise<Embed>;
 log?:(level:'info'|'warn'|'error',event:string,data:Record<string,unknown>)=>void;
}
/** Same clip with a different resolution suffix or query string is still the same clip. */
export function mediaKey(url:string):string {
 const u=new URL(url);
 const path=u.pathname.replace(/\._[^/]*(?=\.\w+$)/,'').replace(/\/(?:default|embedded)\.[^/]*$/i,'').replace(/\.(?:mp4|hls)\..*$/i,'');
 return u.hostname+path;
}

export class Worker {
 private running=new Map<string,{controller:AbortController;done:Promise<void>}>();
 private timer?:ReturnType<typeof setTimeout>;private stopped=true;private ticking?:Promise<void>;
 readonly id=`${process.pid}-${randomUUID().slice(0,8)}`;
 private o:Required<Omit<WorkerOptions,'embedder'>>&Pick<WorkerOptions,'embedder'>;
 constructor(options:WorkerOptions){
  this.o={concurrency:2,pollMs:1000,leaseMs:30000,timeoutMs:20*60000,maxAttempts:3,retryMs:15000,maxProducts:80,maxSearchPages:3,maxReviewPages:5,maxSourceRequests:120,cooldownMs:30*60000,
   probe:probeMedia,loadImage:fetchImage,log:()=>{},...options,perUser:options.perUser||Math.max(1,(options.concurrency||2)-1)};
 }
 start(){if(!this.stopped)return;this.stopped=false;this.schedule(0);}
 private schedule(ms:number){if(!this.stopped)this.timer=setTimeout(()=>{this.ticking=this.tick().catch(error=>this.o.log('error','poll failed',{error:String(error)})).finally(()=>this.schedule(this.o.pollMs));},ms);}
 /** Hands unfinished jobs back to the queue at their checkpoint, so a redeploy resumes them at once. */
 async stop(){
  this.stopped=true;clearTimeout(this.timer);await this.ticking;
  for(const run of this.running.values())run.controller.abort('shutdown');
  await Promise.all([...this.running.values()].map(r=>r.done));
  await this.o.db.query('delete from workers where id=$1',[this.id]).catch(()=>{});
 }
 private reported=0;private cleaned=0;
 /** Says this worker is alive, and now and then clears what has no further use: ended sessions and uploads never attached to a product. */
 private async report(){
  if(Date.now()-this.reported<10000)return;
  await this.o.db.query(`insert into workers(id,running,capacity) values($1,$2,$3) on conflict(id) do update set seen_at=now(),running=excluded.running`,[this.id,this.running.size,this.o.concurrency]);this.reported=Date.now();
  if(Date.now()-this.cleaned<3600000)return;this.cleaned=Date.now();
  await this.o.db.query('delete from revoked_sessions where expires_at<now()');await this.o.db.query(`delete from workers where seen_at<now()-interval '1 day'`);
  await this.o.db.query(`delete from product_images i where i.created_at<now()-interval '1 day' and not exists(select 1 from product_profiles p where p.image_id=i.id)`);
 }
 private async tick(){
  await this.report();await this.o.adapter.refresh?.(this.o.db);
  while(!this.stopped&&this.running.size<this.o.concurrency){
   const job=await this.claim();if(!job)return;
   const controller=new AbortController();
   const done=this.run(job,controller).catch(error=>this.o.log('error','job crashed',{job:job.id,error:String(error)})).finally(()=>this.running.delete(job.id));
   this.running.set(job.id,{controller,done});
  }
 }
 async claim():Promise<Job|undefined>{
  const token=randomUUID();
  return this.o.db.tx(async q=>{
  // One claim at a time: the per-account count below must include what another worker took a moment ago.
  await q.query('select pg_advisory_xact_lock(727002)');
  const [job]=await q.query(`update jobs set lease_token=$1,lease_owner=$2,lease_expires_at=now()+make_interval(secs=>$3),
   crashes=crashes+case when lease_expires_at is null then 0 else 1 end,started_at=coalesce(started_at,now()),updated_at=now()
   where id=(select j.id from jobs j left join (select user_id,count(*) as n from jobs where lease_expires_at>now() group by 1) busy on busy.user_id=j.user_id
    where j.status in ${active} and j.run_after<=now() and (j.lease_expires_at is null or j.lease_expires_at<now()) and coalesce(busy.n,0)<$4
    order by coalesce(busy.n,0),j.run_after,j.created_at limit 1 for update of j skip locked) returning *`,
   [token,this.id,this.o.leaseMs/1000,this.o.perUser]);
  return job as Job|undefined;});
 }

 private async run(job:Job,controller:AbortController){
  const {db,o}={db:this.o.db,o:this.o};const signal=controller.signal;let since=Date.now();
  /** Every write proves this worker still owns the job; a late answer from a cancelled or replaced job is refused. */
  const guarded=<T>(write:(q:Queryable)=>Promise<T>)=>db.tx(async q=>{
   const [row]=await q.query(`select 1 from jobs where id=$1 and lease_token=$2 and status in ${active} for update`,[job.id,job.lease_token]);
   if(!row)throw new LeaseLost();return write(q);
  });
  const release=`lease_token=null,lease_owner=null,lease_expires_at=null,updated_at=now()`;
  const beat=async()=>{
   const elapsed=Date.now()-since;since=Date.now();
   const [row]=await db.query(`update jobs set lease_expires_at=now()+make_interval(secs=>$3),active_ms=active_ms+$4 where id=$1 and lease_token=$2 returning cancel_requested,active_ms`,[job.id,job.lease_token,o.leaseMs/1000,elapsed]);
   if(!row)controller.abort('lost');else if(row.cancel_requested)controller.abort('cancel');else if(row.active_ms>o.timeoutMs*(Math.max(job.want_videos,job.want_images)>50?2:1))controller.abort('timeout');
  };
  const heart=setInterval(()=>{void beat().catch(error=>o.log('warn','heartbeat failed',{job:job.id,error:String(error)}));},Math.max(50,Math.min(5000,o.leaseMs/3)));
  const event=(level:string,code:string,message:string)=>guarded(q=>q.query('insert into job_events(job_id,level,code,message) values($1,$2,$3,$4)',[job.id,level,code,message]));
  const stage=async(status:JobStatus)=>{if(job.status===status)return;job.status=status;await guarded(q=>q.query('update jobs set status=$2,updated_at=now() where id=$1',[job.id,status]));};
  const checkpoint=(q:Queryable,patch:object)=>{Object.assign(job.checkpoint,patch);return q.query('update jobs set checkpoint=$2,updated_at=now() where id=$1',[job.id,JSON.stringify(job.checkpoint)]);};
  const counts=async(q:Queryable=db)=>{
   const [c]=await q.query(`select count(*) filter(where kind='video' and playback_status<>'invalid')::int as videos,count(*) filter(where kind='image' and playback_status<>'invalid')::int as images,
    count(*) filter(where playback_status='playable')::int as playable,count(*) filter(where playback_status='invalid')::int as invalid from media_references where job_id=$1`,[job.id]);
   const [p]=await q.query(`select count(*)::int as found,count(*) filter(where inspected_at is not null)::int as inspected,count(*) filter(where match_class='rejected')::int as rejected from discovered_products where job_id=$1`,[job.id]);
   const [r]=await q.query('select count(*)::int as reviews from reviews where job_id=$1',[job.id]);
   return {...c,products:p.found,inspected:p.inspected,rejectedProducts:p.rejected,...r} as {videos:number;images:number;playable:number;invalid:number;products:number;inspected:number;rejectedProducts:number;reviews:number};
  };
  const progress=(extra:object={})=>guarded(async q=>{Object.assign(job.progress,await counts(q),extra);await q.query('update jobs set progress=$2,updated_at=now() where id=$1',[job.id,JSON.stringify(job.progress)]);});
  const finish=async(status:JobStatus,code:string|null,reason:string|null)=>{
   await progress({current:null});
   await guarded(q=>q.query(`update jobs set status=$2,reason_code=$3,reason=$4,finished_at=now(),cancel_requested=null,${release} where id=$1`,[job.id,status,code,reason]));
   const [{withText}]=await db.query(`select count(*)::int as "withText" from reviews where job_id=$1 and coalesce(body,'')<>''`,[job.id]);const {videos,playable,products,inspected,reviews}=job.progress as any;
   const waiting=await db.query(`select match_class as class,count(*)::int as n from discovered_products where job_id=$1 and inspect_status='pending' and not user_confirmed group by 1`,[job.id]);
   o.log('info','job finished',{job:job.id,status,code,videos,playable,products,inspected,reviews,withText,notOpened:Object.fromEntries(waiting.map(w=>[w.class,w.n]))});
  };
  /** Counted before the call, so a crash can only over-count paid requests. */
  const request=async<T>(operation:string,market:Marketplace,target:string,call:()=>Promise<T>,size:(value:T)=>[number,string?]=()=>[1]):Promise<T>=>{
   if(adapter.id==='import')return call();
   signal.throwIfAborted();
   const [row]=await guarded(async q=>{await count(q,job.user_id,0,1);return q.query('update jobs set source_requests=source_requests+1 where id=$1 returning source_requests',[job.id]);});
   if(row.source_requests-(job.checkpoint.requestsBefore||0)>maxRequests)throw new SourceError('RATE_LIMITED',`وصلت المهمة لحد ${maxRequests} طلب للمصدر، وهو سقف لحماية التكلفة`);
   const began=Date.now();const note=(outcome:string,items=0)=>guarded(q=>q.query('insert into source_attempts(job_id,marketplace,operation,target,outcome,items,ms) values($1,$2,$3,$4,$5,$6,$7)',[job.id,market,operation,target.slice(0,200),outcome,items,Date.now()-began]));
   let result:T;
   try{result=await call();}catch(error){signal.throwIfAborted();o.log('warn','source request failed',{job:job.id,market,operation,code:error instanceof SourceError?error.code:'error',reason:error instanceof Error?error.message.slice(0,200):''});await note(error instanceof SourceError?error.code.toLowerCase():'error');throw error;}
   signal.throwIfAborted();const [items,empty]=size(result);o.log('info','source request ok',{job:job.id,market,operation,items});await note(items?'ok':empty||'empty',items);return result;
  };

  let adapter=o.adapter;
  /** Where the request in flight goes, so a refusal is recorded against the right marketplace. */
  let current=job.marketplace;const open:Marketplace[]=[];
  const asked:Marketplace[]=job.mode==='discovery'&&job.input?.markets?.length?job.input.markets.filter((m:string)=>Object.hasOwn(allMarkets,m)):[job.marketplace];
  const level:MatchLevel=Object.hasOwn(collected,job.input?.matchLevel)?job.input.matchLevel:'near';const again=job.input?.skipSeen===true;
  // A large target needs more pages; the ceiling still protects the source and the cost.
  // Both ceilings are per round: each time the user continues, a new round opens the next products.
  const scale=Math.max(job.want_videos,job.want_images)>50?2:1,maxRequests=o.maxSourceRequests*scale,maxProducts=o.maxProducts*scale;
  try{
   if(job.crashes>5)return await finish('failed','CRASH_LOOP','توقفت المهمة أكثر من مرة بشكل غير متوقع');
   if(job.cancel_requested){controller.abort('cancel');signal.throwIfAborted();}
   if(job.mode==='import')adapter=new ImportAdapter(job.input.items||[]);
   else{
    const refused:[Marketplace,SourceError][]=[];
    for(const market of asked){
     let status=adapter.status(market);
     const [cool]=await db.query('select * from source_state where source=$1 and marketplace=$2 and blocked_until>now()',[adapter.id,market]);
     if(status.state==='ready'&&cool){refused.push([market,new SourceError(cool.code,`${cool.reason} لن نرسل طلبات جديدة لهذا المصدر قبل ${new Date(cool.blocked_until).toISOString().slice(11,16)} UTC.`)]);continue;}
     if(status.state==='ready'&&adapter.prepare){current=market;status=await adapter.prepare(market,job.mode,signal);}
     if(status.state==='blocked')refused.push([market,new SourceError((status.code||'CONFIG') as 'CONFIG',status.reason!)]);else open.push(market);
    }
    if(!open.length){const [market,error]=refused[0];current=market;throw error;}
    for(const [market,error]of refused)if(!job.checkpoint.markets?.[market]?.done){await event('warn','MARKET_SKIPPED',`${market}: ${error.message}`);}
   }
   const [row]=await db.query('select f.*,i.signature from product_profiles f left join product_images i on i.id=f.image_id where f.id=$1',[job.profile_id]);
   const profile=row.profile as ProductProfile,reference=row.signature as ImageSignature|null;

   const saveProduct=(q:Queryable,market:Marketplace,p:SourceProduct,match:MatchResult,position:number,confirmed=false)=>q.query(`insert into discovered_products(id,job_id,user_id,project_id,marketplace,asin,title,url,image_url,rating,ratings_count,position,match_class,match_score,match_reasons,user_confirmed,inspect_status,inspect_note)
     select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,case when seen then 'skipped' else 'pending' end,case when seen then 'فُحص في بحث سابق لنفس المنتج' end
     from (select $17::boolean and exists(select 1 from discovered_products d join jobs j on j.id=d.job_id where d.project_id=$4 and d.job_id<>$2 and j.generation=$18 and d.marketplace=$5 and d.asin=$6 and d.inspect_status='done') as seen) s
     on conflict(job_id,marketplace,asin) do nothing`,
    [randomUUID(),job.id,job.user_id,job.project_id,market,p.asin,p.title,p.url,p.imageUrl??null,p.rating??null,p.ratingsCount,position,match.class,match.score,JSON.stringify(match.reasons),confirmed,again,job.generation]);
   const look=async(p:SourceProduct):Promise<VisionResult|undefined>=>{
    if(!reference)return undefined;if(!p.imageUrl)return visionFailed('المصدر لم يوفر صورة للمنتج');
    try{const bytes=await o.loadImage(p.imageUrl,signal);const result=compareSignatures(reference,await imageSignature(bytes));const alike=await likeness();return alike?{...result,similarity:await alike(bytes)}:result;}
    catch{signal.throwIfAborted();return visionFailed('الصورة غير قابلة للقراءة');}
   };
   let measure:Promise<((bytes:Uint8Array)=>Promise<number>)|undefined>|undefined;
   const likeness=()=>measure??=(async()=>{
    if(!o.embedder||!row.image_id)return undefined;
    try{const embed=await o.embedder();const [image]=await db.query('select bytes from product_images where id=$1',[row.image_id]);const mine=await embed(image.bytes);return async(bytes:Uint8Array)=>similarity(mine,await embed(bytes));}
    catch(error){o.log('warn','photo model unavailable',{error:String(error)});await event('warn','VISION_OFF','نموذج مقارنة الصور غير متاح الآن؛ رتبنا النتائج بالاسم والمواصفات');return undefined;}
   })();

   if(job.mode==='import'&&!job.checkpoint.prepared){
    await stage('matching');
    await guarded(async q=>{
     let n=0;for(const {asin,title}of (adapter as ImportAdapter).products()){
      const exact=asin===row.input.asin;
      await saveProduct(q,job.marketplace,{asin,title,url:productUrl(asin,job.marketplace),ratingsCount:0},{class:exact?'exact':'unverified',score:exact?100:0,reasons:[{ok:exact||null,text:exact?'نفس رقم المنتج الذي حددته':'أنت من ربط هذا الرقم بالمنتج؛ لم نتحقق منه آليًا'}]},n++,true);
     }
     await checkpoint(q,{prepared:true,searchDone:true});
    });
   }
   if(job.mode==='exact'&&!job.checkpoint.prepared){
    await stage('searching');const asin=job.asin!;
    const p=await request('product',job.marketplace,asin,()=>adapter.product(asin,job.marketplace,signal),v=>[v?1:0,'not_found']);
    if(!p)throw new SourceError('NOT_FOUND',`المصدر لا يعرف المنتج ${asin} في ${job.marketplace}`);
    await stage('matching');const reasons:MatchResult['reasons']=[{ok:true,text:'نفس رقم المنتج ASIN الذي أدخلته'}];
    const family=familyOf(p.title);
    if(profile.family&&family&&family.id!==profile.family){
     reasons.push({ok:false,text:`الاسم الذي كتبته «${profile.familyLabel}» لكن هذا الرقم يخص «${family.ar}»`});
     await event('warn','NAME_CONFLICT',`تعارض: كتبت «${profile.name}» لكن الرابط يخص «${p.title}». الجمع مستمر من الرابط لأنه المحدد؛ راجعه.`);
    }
    const vision=await look(p);if(vision)reasons.push({ok:vision.verdict==='same'||null,text:vision.note});
    await guarded(async q=>{await saveProduct(q,job.marketplace,p,{class:'exact',score:100,reasons},0);await checkpoint(q,{prepared:true,searchDone:true});});
   }

   /** Products turned away before the rules learned their wording get a second look when the search continues. */
   const rejudge=async()=>{
    for(const r of await db.query(`select id,asin,title,url,image_url from discovered_products where job_id=$1 and match_class='rejected' and inspect_status='pending'`,[job.id])){
     signal.throwIfAborted();let m=classifyProduct(profile,r.title);if(m.class==='rejected')continue;
     if(reference&&(m.class!=='related'||level!=='exact'))m=classifyProduct(profile,r.title,await look({asin:r.asin,title:r.title,url:r.url,imageUrl:r.image_url||undefined,ratingsCount:0}));
     await guarded(q=>q.query('update discovered_products set match_class=$2,match_score=$3,match_reasons=$4 where id=$1',[r.id,m.class,m.score,JSON.stringify(m.reasons)]));
    }
   };
   const wants=async()=>{const c=await counts();return {videos:c.videos<job.want_videos,images:c.images<job.want_images,any:c.videos<job.want_videos||c.images<job.want_images};};
   const collect=async()=>{
    while((job.mode==='import'||(await wants()).any)){
     signal.throwIfAborted();
     const [{n}]=await db.query('select count(*)::int as n from discovered_products where job_id=$1 and inspected_at is not null',[job.id]);
     if(n-(job.checkpoint.openedBefore||0)>=maxProducts&&job.mode==='discovery')return;
     const [product]=await db.query(`select * from discovered_products where job_id=$1 and inspect_status='pending' and (user_confirmed or match_class=any($2::text[])) and marketplace=any($3::text[])
      order by user_confirmed desc,array_position($2::text[],match_class) nulls last,match_score desc,ratings_count desc,position limit 1`,[job.id,collected[level],job.mode==='import'?[job.marketplace]:open]);
     if(!product)return;
     current=product.marketplace;await stage('collecting');await progress({current:product.title});
     await this.collectProduct(job,product,adapter,{guarded,event,request,stage,progress,wants,signal});
    }
   };
   if(job.mode==='discovery')await rejudge();
   await collect();
   // Every marketplace is searched one page at a time before collecting, so the best matches come first wherever they are.
   const state=job.checkpoint.markets||={[job.marketplace]:{page:job.checkpoint.page||0,done:Boolean(job.checkpoint.searchDone)}};
   // A store that has refused before is asked last, so its refusal cannot keep ending the job before the others are tried.
   const reluctant=new Set((await db.query('select marketplace from source_state where source=$1',[adapter.id])).map(r=>r.marketplace as Marketplace));
   while(!job.checkpoint.searchDone&&(await wants()).any){
    const [{n}]=await db.query('select count(*)::int as n from discovered_products where job_id=$1 and inspected_at is not null',[job.id]);if(n-(job.checkpoint.openedBefore||0)>=maxProducts)break;
    const waitingMarkets=open.filter(m=>!state[m]?.done).sort((a,b)=>Number(reluctant.has(a))-Number(reluctant.has(b)));if(!waitingMarkets.length)break;const round=Math.min(...waitingMarkets.map(m=>state[m]?.page||0))+1;
    for(const market of waitingMarkets.filter(m=>(state[m]?.page||0)<round)){
     current=market;await stage('searching');await progress({current:null,searchPage:round,market});
     const phrases=searchPhrases(profile.searchQuery,profile.family,market).slice(0,level==='exact'?1:undefined);const was=state[market];const which=was?.phrase??0,at=(was?.at??was?.page??0)+1;const phrase=phrases[which];
     let found:{products:SourceProduct[];hasMore:boolean};
     try{found=await request('search',market,`${phrase}#${at}`,()=>adapter.search(phrase,market,at,signal),v=>[v.products.length]);}
     catch(error){
      // An unreadable results page costs this marketplace only; a refusal still ends the job below.
      if(open.length<2||!(error instanceof SourceError)||!['PARSE_EMPTY','NOT_FOUND'].includes(error.code))throw error;
      signal.throwIfAborted();await event('warn',error.code,`${market}: ${error.message}`);found={products:[],hasMore:false};
     }
     await stage('matching');const judged:[SourceProduct,MatchResult][]=[];
     for(const p of found.products.slice(0,50)){
      if(p.asin===row.input.asin&&market===job.marketplace){judged.push([p,{class:'exact',score:100,reasons:[{ok:true,text:'نفس رقم المنتج ASIN الذي أدخلته'}]}]);continue;}
      // The photo is only fetched when it can still change something.
      const byText=classifyProduct(profile,p.title);
      judged.push([p,reference&&byText.class!=='rejected'&&(byText.class!=='related'||level!=='exact')?classifyProduct(profile,p.title,await look(p)):byText]);signal.throwIfAborted();
     }
     await guarded(async q=>{
      let i=0;for(const [p,m]of judged)await saveProduct(q,market,p,m,round*1000+open.indexOf(market)*100+i++);
      // This wording is used up: go on to the next one, and close the marketplace after the last.
      const ended=!found.hasMore||!found.products.length||at>=o.maxSearchPages;
      state[market]={page:round,phrase:ended?which+1:which,at:ended?0:at,done:ended&&which+1>=phrases.length};
      await checkpoint(q,{markets:state,searchDone:open.every(m=>state[m]?.done)});
     });
     await progress();
    }
    await collect();
   }

   await stage('analyzing');await this.analyze(job,profile,guarded);
   const c=await counts();
   const [{waiting}]=await db.query(`select count(*)::int as waiting from discovered_products where job_id=$1 and match_class<>'rejected' and not user_confirmed and inspect_status='pending'`,[job.id]);
   const [{errors}]=await db.query(`select count(*)::int as errors from discovered_products where job_id=$1 and inspect_status='error'`,[job.id]);
   if(job.mode==='import')return await (c.videos+c.images+c.reviews?finish('completed',null,null):finish('failed','NO_MEDIA','لم يصلح أي عنصر من العناصر المستوردة'));
   if(c.videos>=job.want_videos&&c.images>=job.want_images)return await finish('completed',null,null);
   const got=`جمعنا ${[job.want_videos&&`${c.videos} فيديو من ${job.want_videos}`,job.want_images&&`${c.images} صورة من ${job.want_images}`].filter(Boolean).join(' و')}.`;
   if(!c.products)return await finish('partial','NO_RESULTS','المصدر لم يرجع منتجات لهذا البحث. جرّب عبارة بحث أخرى.');
   if(!c.inspected)return await finish('partial','NO_MATCH',waiting?`وجدنا ${waiting} منتجًا مشابهًا، لكن هذا البحث لنفس الموديل بالظبط فقط. ابدأ بحثًا بالمنتجات المشابهة لفحصها.`:'لم نجد منتجًا مشابهًا. لم نعرض بدائل عشوائية.');
   if(level!=='exact'&&waiting&&job.mode==='discovery')return await finish('partial','ROUND_DONE',`${got} فحصنا ${c.inspected} منتج، وباقي ${waiting} منتج مشابه لم نفتحه بعد. اضغط «استكمال» لفحص الباقي.`);
   return await finish('partial',c.videos+c.images?'SOURCE_EXHAUSTED':'NO_MEDIA',`${got} المصدر لم يوفر ميديا أكثر للمنتجات المطابقة${errors?`، وتعذر فحص ${errors} منتج`:''}.`);
  }catch(error){
   const why=signal.aborted?signal.reason:undefined;
   try{
    if(error instanceof LeaseLost||why==='lost'){
     // Cancelled while unowned, or taken over by another worker after a stall: nothing of ours may be written.
     o.log('warn','lease lost',{job:job.id});return;
    }
    if(why==='shutdown'){await guarded(q=>q.query(`update jobs set status='queued',${release} where id=$1`,[job.id]));return;}
    if(why==='cancel'){const [r]=await db.query('select cancel_requested from jobs where id=$1',[job.id]);
     if(!r.cancel_requested){await guarded(q=>q.query(`update jobs set status='queued',${release} where id=$1`,[job.id]));return;}
     if(r.cancel_requested==='pause')return await finish('paused','PAUSED','أوقفت المهمة مؤقتًا. اضغط استكمال لتبدأ من نفس النقطة.');
     return await finish('cancelled',r.cancel_requested==='superseded'?'SUPERSEDED':'CANCELLED',r.cancel_requested==='superseded'?'توقفت لأن المنتج تغيّر. نتائجها محفوظة في الأرشيف.':'ألغيت المهمة. ما جُمع قبل الإلغاء محفوظ.');}
    const c=await counts();const kept=c.videos+c.images+c.reviews>0;
    if(kept)await this.analyzeSaved(job,guarded);
    if(why==='timeout')return await finish(kept?'partial':'failed','TIMEOUT','انتهى الوقت المسموح للمهمة. يمكنك استكمالها من حيث توقفت.');
    const typed=error instanceof SourceError?error:new SourceError('NETWORK','حدث خطأ غير متوقع أثناء التنفيذ');
    if(!(error instanceof SourceError))o.log('error','unexpected failure',{job:job.id,error:error instanceof Error?error.stack:String(error)});
    await event('error',typed.code,typed.message);
    if(refusalCodes.has(typed.code)){
     if(typed.code!=='CONFIG'&&typed.code!=='SWITCHED_OFF'&&!/سقف لحماية|لن نرسل/.test(typed.message))await db.query(`insert into source_state(source,marketplace,blocked_until,code,reason) values($1,$2,now()+make_interval(secs=>$3),$4,$5)
       on conflict(source,marketplace) do update set blocked_until=excluded.blocked_until,code=excluded.code,reason=excluded.reason`,[adapter.id,current,o.cooldownMs/1000,typed.code,typed.message]);
     return await finish(kept?'partial':'blocked',typed.code,typed.message);
    }
    if(typed.code==='NOT_FOUND'||typed.code==='PARSE_EMPTY')return await finish(kept?'partial':'failed',typed.code,typed.message);
    if(job.attempts+1<o.maxAttempts){
     await guarded(q=>q.query(`update jobs set status='queued',attempts=attempts+1,reason_code='RETRYING',reason=$2,run_after=now()+make_interval(secs=>$3),${release} where id=$1`,[job.id,`${typed.message}. سنعيد المحاولة تلقائيًا.`,o.retryMs*2**job.attempts/1000]));return;
    }
    await finish(kept?'partial':'failed',typed.code,`${typed.message}. توقفنا بعد ${o.maxAttempts} محاولات.`);
   }catch(second){if(!(second instanceof LeaseLost))throw second;}
  }finally{clearInterval(heart);}
 }

 private async collectProduct(job:Job,product:any,adapter:SourceAdapter,ctx:{guarded:<T>(w:(q:Queryable)=>Promise<T>)=>Promise<T>;event:(l:string,c:string,m:string)=>Promise<unknown>;request:<T>(o:string,m:Marketplace,t:string,c:()=>Promise<T>,size:(v:T)=>[number,string?])=>Promise<T>;stage:(s:JobStatus)=>Promise<void>;progress:(x?:object)=>Promise<void>;wants:()=>Promise<{videos:boolean;images:boolean;any:boolean}>;signal:AbortSignal}){
  const {guarded,signal}=ctx;let cursor=product.cursor as string|null,pages=product.pages as number;
  const close=(status:string,note:string|null)=>guarded(q=>q.query('update discovered_products set inspect_status=$2,inspect_note=$3,inspected_at=now() where id=$1',[product.id,status,note]));
  // Pages stored before a restart may still hold unchecked links.
  await this.validate(job,ctx);
  while(true){
   if(job.mode!=='import'&&!(await ctx.wants()).any){await close('done',pages?null:'اكتمل العدد المطلوب');return;}
   if(pages>=this.o.maxReviewPages&&job.mode!=='import'){await close('done',`فحصنا أول ${pages} صفحات مراجعات`);return;}
   await ctx.stage('collecting');
   let page;
   try{page=await ctx.request('reviews',product.marketplace,product.asin,()=>adapter.reviews(product.asin,product.marketplace,cursor,signal),v=>[v.reviews.reduce((n,x)=>n+x.videos.length+x.images.length,0),'no_media']);}
   catch(error){
    signal.throwIfAborted();
    if(error instanceof SourceError&&(error.code==='NOT_FOUND'||error.code==='PARSE_EMPTY')){await close('error',error.message);await ctx.event('warn',error.code,`${product.asin}: ${error.message}`);return;}
    throw error;
   }
   pages++;let variants=0,unsafe=0,repeats=0,offered=0;const next=page.nextCursor??null;
   await guarded(async q=>{
    const have=await q.query('select kind,count(*)::int as n from media_references where job_id=$1 and playback_status<>\'invalid\' group by kind',[job.id]);
    const left={video:job.mode==='import'?Infinity:job.want_videos-(have.find(h=>h.kind==='video')?.n||0),image:job.mode==='import'?Infinity:job.want_images-(have.find(h=>h.kind==='image')?.n||0)};
    for(const review of page.reviews){
     // Reviews of another variant are not evidence about this product, even on the same listing page.
     if(review.asin&&review.asin!==product.asin){variants++;continue;}
     const id=review.id||'local-'+createHash('sha256').update([product.asin,review.title,review.body,review.videos[0]?.url,review.images[0]].join('|')).digest('hex').slice(0,20);
     const source=sourceLink(review,product.url);
     // A search keeps the words that describe its own media; written reviews on their own come from RevuPulse.
     if((review.body||review.title)&&(job.mode==='import'||review.videos.length||review.images.length))await q.query(`insert into reviews(id,job_id,user_id,project_id,marketplace,asin,review_id,rating,title,body,review_date,source_url) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict do nothing`,
      [randomUUID(),job.id,job.user_id,job.project_id,product.marketplace,product.asin,id,review.rating??null,review.title??null,review.body??null,review.date??null,source]);
     for(const item of [...review.videos.map(v=>({kind:'video' as const,url:v.url,poster:v.poster})),...review.images.map(url=>({kind:'image' as const,url,poster:url}))]){
      offered++;if(left[item.kind]<=0)continue;
      const format=item.kind==='video'?videoType(item.url):'image';const own=review.rights&&review.rights!=='reference_only';
      if(!format||(!own&&!safeMediaUrl(item.url))){unsafe++;continue;}
      const key=mediaKey(item.url);
      // One review is one result, whichever country or file it shows up in. Imports are the user's own list and stay whole.
      if(job.mode!=='import'){
       const [twin]=await q.query(`select 1 from media_references m join jobs j on j.id=m.job_id where m.kind=$2 and ((m.kind='video' and m.review_id=$3) or m.media_key=$4)
        and (m.job_id=$1 or ($5::boolean and m.project_id=$6 and j.generation=$7)) limit 1`,[job.id,item.kind,id,key,job.input?.skipSeen===true,job.project_id,job.generation]);
       if(twin){repeats++;continue;}
      }
      const saved=await q.query(`insert into media_references(id,job_id,user_id,project_id,marketplace,asin,review_id,kind,url,media_key,format,poster,source_url,title,rating,review_date,match_class,match_score,rights,rights_note)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) on conflict(job_id,media_key) do nothing returning id`,
       [randomUUID(),job.id,job.user_id,job.project_id,product.marketplace,product.asin,id,item.kind,item.url,key,format,item.poster&&safeMediaUrl(item.poster)?item.poster:null,source,review.title??null,review.rating??null,review.date??null,product.match_class,product.match_score,review.rights||'reference_only',review.rightsNote??null]);
      if(saved.length)left[item.kind]--;
     }
    }
    await q.query('update discovered_products set cursor=$2,pages=$3,inspected_at=now() where id=$1',[product.id,next,pages]);
   });
   const x=page.excluded;
   if(x)this.o.log('info','page read',{job:job.id,market:product.marketplace,asin:product.asin,reviews:page.reviews.length,videos:page.reviews.reduce((n,r)=>n+r.videos.length,0),repeats,otherVariant:variants,...x});
   if(repeats)job.progress.duplicates=(job.progress.duplicates||0)+repeats;
   if(x)job.progress.unclassified=(job.progress.unclassified||0)+x.unclassified+x.unsafe;
   if(x&&(x.seller||x.otherProduct||x.unclassified||x.unsafe||x.malformed))await ctx.event('info','SELLER_MEDIA',`${product.asin}: استبعدنا ${[x.seller&&`${x.seller} فيديو بائع أو مؤثر`,x.otherProduct&&`${x.otherProduct} لمنتج آخر`,x.unclassified&&`${x.unclassified} بلا إثبات أنه من عميل`,x.unsafe&&`${x.unsafe} برابط غير موثوق`,x.malformed&&`${x.malformed} بيانات تالفة`].filter(Boolean).join('، ')}`);
   else if(page.unattributed)await ctx.event('info','SELLER_MEDIA',`${product.asin}: استبعدنا ${page.unattributed} ملف لأن المصدر لم يثبت أنه من عميل`);
   if(variants)await ctx.event('info','OTHER_VARIANT',`${product.asin}: استبعدنا ${variants} مراجعة تخص لونًا أو مقاسًا آخر`);
   if(unsafe)await ctx.event('warn','UNSAFE_MEDIA',`${product.asin}: رفضنا ${unsafe} رابط من خارج مواقع الميديا المسموحة`);
   await this.validate(job,ctx);await ctx.progress();cursor=next;
   if(!next){await close('done',offered?null:'الصفحة مفتوحة لكن لا يوجد بها ميديا عميل مثبتة');return;}
  }
 }

 /** Confirms each link really returns a video or picture. HTML and error pages are discarded, network doubt is stated. */
 private async validate(job:Job,ctx:{guarded:<T>(w:(q:Queryable)=>Promise<T>)=>Promise<T>;stage:(s:JobStatus)=>Promise<void>;signal:AbortSignal}){
  const rows=await this.o.db.query(`select id,url,kind from media_references where job_id=$1 and playback_status='unchecked' order by created_at`,[job.id]);
  if(!rows.length)return;await ctx.stage('validating');
  for(let i=0;i<rows.length;i+=4){
   const checked=await Promise.all(rows.slice(i,i+4).map(async m=>({id:m.id,...(safeMediaUrl(m.url)?await this.o.probe(m.url,m.kind,ctx.signal):{status:'external' as const,http:undefined,type:undefined,note:'مستضاف خارج مواقع المعاينة المسموحة؛ افتحه من رابطه'})})));
   ctx.signal.throwIfAborted();
   await ctx.guarded(async q=>{for(const c of checked)await q.query('update media_references set playback_status=$2,playback_note=$3,http_status=$4,content_type=$5 where id=$1',[c.id,c.status,c.note,c.http??null,c.type??null]);});
  }
 }

 private async analyzeSaved(job:Job,guarded:<T>(w:(q:Queryable)=>Promise<T>)=>Promise<T>){
  const [row]=await this.o.db.query('select profile from product_profiles where id=$1',[job.profile_id]);await this.analyze(job,row.profile,guarded);
 }
 private async analyze(job:Job,profile:ProductProfile,guarded:<T>(w:(q:Queryable)=>Promise<T>)=>Promise<T>){
  const reviews=await this.o.db.query('select asin,review_id,rating,title,body,source_url from reviews where job_id=$1 order by review_id',[job.id]);
  const media=await this.o.db.query(`select id,kind,title,asin,review_id,source_url,tags from media_references where job_id=$1 and playback_status<>'invalid'`,[job.id]);
  const insights=mineReviews(reviews,media,profile.family);const angles=buildAngles(profile,insights);
  await guarded(async q=>{
   await q.query('delete from review_insights where job_id=$1',[job.id]);
   for(const i of insights)await q.query('insert into review_insights(id,job_id,user_id,project_id,kind,theme,label,basis,mentions,evidence) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[randomUUID(),job.id,job.user_id,job.project_id,i.kind,i.theme,i.label,i.basis,i.mentions,JSON.stringify(i.evidence)]);
   // Upsert keeps angle ids stable, so experiments and briefs still point at the right angle after a resume.
   let n=0;for(const a of angles)await q.query('insert into angles(id,job_id,user_id,project_id,key,payload,position) values($1,$2,$3,$4,$5,$6,$7) on conflict(job_id,key) do update set payload=excluded.payload,position=excluded.position',[randomUUID(),job.id,job.user_id,job.project_id,a.key,JSON.stringify(a),n++]);
  });
 }
}
function sourceLink(review:SourceReview,fallback:string){try{const u=new URL(review.sourceUrl||'');if(u.protocol==='https:'&&!u.username)return u.href;}catch{}return fallback;}
