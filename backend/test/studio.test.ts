import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {openDb,type Db} from '../src/db/index.ts';
import {Store,ApiError,type Job} from '../src/jobs/store.ts';
import {Worker,mediaKey,type WorkerOptions} from '../src/jobs/worker.ts';
import {DirectAmazonAdapter,GatewayAdapter,parseImport} from '../src/sources/adapter.ts';
import {interpretInput} from '../src/product/profile.ts';
import {classifyProduct} from '../src/matching/match.ts';
import {familyOf,isAccessory} from '../src/matching/families.ts';
import {compareSignatures,imageSignature,visionFailed} from '../src/matching/vision.ts';
import {mineReviews} from '../src/insights/mine.ts';
import {buildAngles} from '../src/insights/angles.ts';
import {buildApp} from '../src/index.ts';
import {createAuth,userForCode} from '../src/auth.ts';
import {probeMedia} from '../src/media.ts';
import {toCsv} from '../src/insights/export.ts';
import {SourceError} from '../src/types.ts';
import {FixtureAdapter,asinOf,mediaUrl,pagesOf,product,review} from './fixture.ts';

// Runs on embedded Postgres by default; TEST_DATABASE_URL points the same suite at a real server.
let db:Db,store:Store;
before(async()=>{db=await openDb(process.env.TEST_DATABASE_URL?{url:process.env.TEST_DATABASE_URL}:{memory:true});store=new Store(db);});
after(()=>db.close());
const quick=(adapter:any,extra:Partial<WorkerOptions>={})=>new Worker({db,adapter,pollMs:15,leaseMs:400,retryMs:20,probe:async()=>({status:'playable',note:''}),...extra});
const newUser=async()=>{const id='u_'+randomUUID().slice(0,12);await store.ensureUser(id);return id;};
async function setup(name:string,options:{user?:string;reference?:string}={}){
 const user=options.user||await newUser();const project=await store.createProject(user,name);
 const input={name,reference:options.reference,marketplace:'amazon.com' as const};const {profile}=await store.setProduct(user,project.id,input,interpretInput(input));
 return {user,project,profile};
}
const start=(s:{user:string;project:any},videos=3,images=0,mode:'exact'|'discovery'='discovery')=>store.createJob(s.user,s.project.id,{mode,source:'fixture',videos,images});
async function until(user:string,id:string,ok:(j:Job)=>boolean,ms=8000){const end=Date.now()+ms;while(true){const j=await store.job(user,id);if(ok(j))return j;if(Date.now()>end)throw Error(`timeout at ${j.status} ${j.reason_code} ${j.reason}`);await new Promise(r=>setTimeout(r,15));}}
const done=(j:Job)=>Boolean(j.finished_at);
const media=(id:string)=>db.query('select * from media_references where job_id=$1',[id]);
const run=async(worker:Worker,body:()=>Promise<void>)=>{worker.start();try{await body();}finally{await worker.stop();}};
const rack=(n:number,extra='')=>product(n,`9 Tier Shoe Rack with Cover ${extra}`);

test('a job runs in the background, stops at the requested count and saves provenance for every item',async()=>{
 const s=await setup('جزامة ٩ دور بغطاء');const a=new FixtureAdapter([rack(1),product(2,'6 Tier Shoe Rack with Cover')],{[asinOf(1)]:pagesOf(asinOf(1),2,4),[asinOf(2)]:pagesOf(asinOf(2),1,4)});
 const job=await start(s,6,2);assert.equal(job.status,'queued');
 await run(quick(a),async()=>{const end=await until(s.user,job.id,done);assert.equal(end.status,'completed');});
 assert.equal(a.calls[0],'search:9 Tier Shoe Rack with Cover#1');const rows=await media(job.id);
 assert.equal(rows.filter(m=>m.kind==='video').length,6);assert.equal(rows.filter(m=>m.kind==='image').length,2);
 for(const m of rows){assert.equal(m.asin,asinOf(1));assert(m.review_id&&m.source_url&&m.marketplace==='amazon.com'&&m.rights==='reference_only'&&m.playback_status==='playable'&&m.match_class==='close');}
 assert(!a.calls.some(c=>c.includes(asinOf(2))),'the 6-tier rack must never be inspected');
 assert(rows.some(m=>m.rating===2),'critical reviews stay visible');
});
test('a shortfall is partial with the real numbers, never filled with other products',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');const a=new FixtureAdapter([rack(1),product(2,'Double Rod Clothes Rack'),product(3,'Hair Dryer')],{[asinOf(1)]:pagesOf(asinOf(1),1,2),[asinOf(2)]:pagesOf(asinOf(2),1,9)});
 const job=await start(s,50);await run(quick(a),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.status,'partial');assert.equal(e.reason_code,'SOURCE_EXHAUSTED');assert.match(e.reason!,/2 فيديو من 50/);assert.equal(e.progress.inspected,1);assert.equal(e.progress.rejectedProducts,2);});
 assert.equal((await media(job.id)).length,2);
});
test('exact mode reads one ASIN and drops other variants and unattributed seller media',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover',{reference:asinOf(1)});
 const a=new FixtureAdapter([rack(1),rack(2)],{[asinOf(1)]:[{unattributed:3,reviews:[review(asinOf(1),1),review(asinOf(2),2),review(asinOf(1),3,{videos:[{url:'https://evil.test/a.mp4'}],images:[]})]}]});
 const job=await start(s,10,0,'exact');await run(quick(a),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.status,'partial');});
 const rows=await media(job.id);assert.deepEqual(rows.map(m=>m.asin),[asinOf(1)]);assert.equal(rows[0].match_class,'exact');
 const codes=(await db.query('select code from job_events where job_id=$1',[job.id])).map(e=>e.code);for(const c of ['SELLER_MEDIA','OTHER_VARIANT','UNSAFE_MEDIA'])assert(codes.includes(c),c);
 assert(!a.calls.some(c=>c.startsWith('search')));
});
test('a blocked source stops at once, keeps what was collected and pauses later jobs on that source',async()=>{
 const a=new FixtureAdapter([rack(1),rack(2)],{[asinOf(1)]:pagesOf(asinOf(1),1,2)});a.id='blocky-'+randomUUID();
 a.fail=(op,key)=>op==='reviews'&&key.startsWith(asinOf(2))?new SourceError('CAPTCHA','المصدر طلب تحققًا بشريًا'):undefined;
 const s=await setup('9 Tier Shoe Rack with Cover');const job=await start(s,10);const second=await setup('9 Tier Shoe Rack with Cover');
 await run(quick(a),async()=>{
  const e=await until(s.user,job.id,done);assert.equal(e.status,'partial');assert.equal(e.reason_code,'CAPTCHA');assert.equal((await media(job.id)).length,2);
  const before=a.calls.length;const j2=await start(second,10);const e2=await until(second.user,j2.id,done);assert.equal(e2.status,'blocked');assert.equal(a.calls.length,before,'no request may reach a source that just refused');
 });
 assert.equal(a.calls.filter(c=>c.startsWith('reviews:'+asinOf(2))).length,1,'a CAPTCHA is never retried');
});
test('direct Amazon is Blocked with alternatives and sends nothing',async()=>{
 const s=await setup('Water Flosser');const job=await start(s);await run(quick(new DirectAmazonAdapter()),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.status,'blocked');assert.match(e.reason!,/استيراد/);assert.equal(e.source_requests,0);});
});
test('ordinary network errors retry from the checkpoint without duplicates, then fail honestly',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');let fails=1;const a=new FixtureAdapter([rack(1),rack(2)],{[asinOf(1)]:pagesOf(asinOf(1),1,2),[asinOf(2)]:pagesOf(asinOf(2),1,2)});
 a.fail=(_op,key)=>key.startsWith(asinOf(2))&&fails-->0?new SourceError('NETWORK','انقطع الاتصال'):undefined;
 const job=await start(s,4);await run(quick(a),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.status,'completed');assert.equal(e.attempts,1);});
 assert.equal((await media(job.id)).length,4);assert.equal(a.calls.filter(c=>c.startsWith('search')).length,1);assert.equal(a.calls.filter(c=>c.startsWith('reviews:'+asinOf(1))).length,1);
 const b=new FixtureAdapter([rack(1)]);b.fail=()=>new SourceError('NETWORK','انقطع الاتصال');const s2=await setup('9 Tier Shoe Rack with Cover');const j2=await start(s2);
 await run(quick(b),async()=>{const e=await until(s2.user,j2.id,done);assert.equal(e.status,'failed');assert.equal(e.reason_code,'NETWORK');});assert.equal(b.calls.length,3);
});
test('cancel stops a running job, keeps its results, and a queued job closes immediately',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');const a=new FixtureAdapter([rack(1),rack(2)],{[asinOf(1)]:pagesOf(asinOf(1),4,2),[asinOf(2)]:pagesOf(asinOf(2),4,2)});a.delay=60;
 const queued=await start(s);assert.equal((await store.cancel(s.user,queued.id)).status,'cancelled');
 const job=await start(s,50);await run(quick(a),async()=>{await until(s.user,job.id,j=>(j.progress.videos||0)>=2);await store.cancel(s.user,job.id);const e=await until(s.user,job.id,done);assert.equal(e.status,'cancelled');const n=(await media(job.id)).length;assert(n>=2);await new Promise(r=>setTimeout(r,250));assert.equal((await media(job.id)).length,n);});
});
test('graceful restart and a crashed worker both resume at the checkpoint without repeating pages',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');const a=new FixtureAdapter([rack(1),rack(2)],{[asinOf(1)]:pagesOf(asinOf(1),3,2),[asinOf(2)]:pagesOf(asinOf(2),3,2)});a.delay=50;
 const job=await start(s,12);const first=quick(a);first.start();await until(s.user,job.id,j=>(j.progress.videos||0)>=4);await first.stop();
 const paused=await store.job(s.user,job.id);assert.equal(paused.status,'queued');assert.equal(paused.lease_token,null);
 // A crash leaves the lease behind; it must expire before anyone else may continue.
 await db.query(`update jobs set status='collecting',lease_token=$2,lease_expires_at=now()+interval '300 milliseconds' where id=$1`,[job.id,randomUUID()]);
 await run(quick(a),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.status,'completed');assert.equal(e.crashes,1);});
 const rows=await media(job.id);assert.equal(rows.length,12);assert.equal(new Set(rows.map(m=>m.media_key)).size,12);
 assert.equal(a.calls.filter(c=>c.startsWith('search')).length,1);const pages=a.calls.filter(c=>c.startsWith('reviews'));assert(pages.length<=7,`only the interrupted page may repeat: ${pages}`);
});
test('a worker that lost its lease cannot write late results',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');const a=new FixtureAdapter([rack(1)],{[asinOf(1)]:pagesOf(asinOf(1),1,3)});a.delay=80;
 const job=await start(s,3);const w=quick(a,{leaseMs:60000});w.start();await until(s.user,job.id,j=>j.status==='searching');
 await db.query('update jobs set lease_token=$2 where id=$1',[job.id,randomUUID()]);await new Promise(r=>setTimeout(r,300));await w.stop();
 assert.equal((await media(job.id)).length,0);assert.equal((await db.query('select 1 from discovered_products where job_id=$1',[job.id])).length,0);
 await db.query(`update jobs set lease_expires_at=null where id=$1`,[job.id]);await store.cancel(s.user,job.id);
});
test('changing the product stops the old job, archives its results and never mixes generations',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');const a=new FixtureAdapter([rack(1)],{[asinOf(1)]:pagesOf(asinOf(1),4,2)});a.delay=60;const job=await start(s,50);
 await run(quick(a),async()=>{
  await until(s.user,job.id,j=>(j.progress.videos||0)>=2);const input={name:'مكواة محمولة',marketplace:'amazon.com' as const};
  const changed=await store.setProduct(s.user,s.project.id,input,interpretInput(input));assert.equal(changed.changed,true);
  const e=await until(s.user,job.id,done);assert.equal(e.status,'cancelled');assert.equal(e.reason_code,'SUPERSEDED');
  assert((await media(job.id)).length>=2,'the archive is kept');await assert.rejects(store.resume(s.user,job.id),/بحثًا جديدًا/);
  const again=await store.setProduct(s.user,s.project.id,input,interpretInput(input));assert.equal(again.changed,false);
 });
});
test('concurrent jobs of different users stay separate and two workers never share a job',async()=>{
 const names=['9 Tier Shoe Rack with Cover','Water Flosser','Portable Iron','Clothes Rack'];const made=await Promise.all(names.map((n,i)=>setup(n).then(async s=>({s,job:await start(s,2),n:i+1}))));
 const titles=['9 Tier Shoe Rack with Cover','Cordless Water Flosser','Portable Iron','Clothes Rack Stand'];
 const adapter=new FixtureAdapter(titles.map((t,i)=>product(i+1,t)),Object.fromEntries(titles.map((_,i)=>[asinOf(i+1),pagesOf(asinOf(i+1),1,2)])));adapter.delay=10;
 const other=quick(adapter);await run(quick(adapter),async()=>run(other,async()=>{for(const {s,job,n}of made){const e=await until(s.user,job.id,done);assert.equal(e.status,'completed');assert.equal(e.crashes,0);const rows=await media(job.id);assert.equal(rows.length,2);assert(rows.every(m=>m.user_id===s.user&&m.asin===asinOf(n)));}}));
 assert.equal(adapter.calls.filter(c=>c.startsWith('search')).length,4);
});
test('dedupe treats resolutions of one clip as one, and a repeated create returns the same job',async()=>{
 assert.equal(mediaKey('https://m.media-amazon.com/images/I/abc._SL500_.jpg'),mediaKey('https://m.media-amazon.com/images/I/abc.jpg?x=1'));
 assert.equal(mediaKey('https://m.media-amazon.com/images/S/vse/1/default.vertical.jobtemplate.mp4.480.mp4'),mediaKey('https://m.media-amazon.com/images/S/vse/1/default.jobtemplate.hls.m3u8'));
 assert.notEqual(mediaKey(mediaUrl('a')),mediaKey(mediaUrl('b')));
 const s=await setup('Water Flosser');const key=randomUUID();const make=()=>store.createJob(s.user,s.project.id,{mode:'discovery',source:'fixture',videos:1,images:0,idempotencyKey:key});
 assert.equal((await make()).id,(await make()).id);await store.cancel(s.user,key);
 const other=await setup('Water Flosser');await assert.rejects(store.createJob(other.user,other.project.id,{mode:'discovery',source:'fixture',videos:1,images:0,idempotencyKey:key}),ApiError);
});
test('similar products are opened without asking, closest first, and unrelated ones never',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');
 const titles=['9 Tier Tall Shoe Rack Organizer','6 Tier Shoe Rack with Cover','Portable Iron','9 Tier Shoe Rack with Cover'];
 const a=new FixtureAdapter(titles.map((t,i)=>product(i+1,t)),Object.fromEntries([1,2,3,4].map(n=>[asinOf(n),pagesOf(asinOf(n),1,2)])));const job=await start(s,9);
 await run(quick(a),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.status,'partial');assert.equal(e.reason_code,'SOURCE_EXHAUSTED');assert.doesNotMatch(e.reason!,/تأكيد/);});
 assert.deepEqual(a.calls.filter(c=>c.startsWith('reviews')).map(c=>c.split(':')[1].split('#')[0]),[asinOf(4),asinOf(1)]);
 assert.deepEqual([...new Set((await media(job.id)).map((m:any)=>m.match_class))].sort(),['close','unverified']);
});
test('a product whose photo differs is opened too, and keeps its honest class',async()=>{
 const shot=(color:string)=>sharp({create:{width:60,height:60,channels:3,background:'#fff'}}).composite([{input:{create:{width:30,height:20,channels:3,background:color}}}]).png().toBuffer();
 const s=await setup('9 Tier Shoe Rack with Cover');const image=randomUUID();const mine=await shot('#135');
 await db.query('insert into product_images(id,user_id,project_id,mime,bytes,signature) values($1,$2,$3,$4,$5,$6)',[image,s.user,s.project.id,'image/png',mine,JSON.stringify(await imageSignature(mine))]);await db.query('update product_profiles set image_id=$2 where project_id=$1',[s.project.id,image]);
 const a=new FixtureAdapter([{...rack(1),imageUrl:mediaUrl('p')}],{[asinOf(1)]:pagesOf(asinOf(1),1,2)});const job=await start(s,2);
 await run(quick(a,{loadImage:async()=>shot('#e33')}),async()=>{assert.equal((await until(s.user,job.id,done)).status,'completed');});
 assert((await media(job.id)).every((m:any)=>m.match_class==='unverified'));
});
test('a resumed search looks again at titles the rules used to turn away',async()=>{
 for(const t of ['واقي الأسنان الليلي لصرير الأسنان','Paradenti Notturno Modellabile','حامي فم للنوم'])assert.equal(familyOf(t)?.id,'night_guard',t);
 assert.equal(familyOf('واقي أسنان للملاكمة')?.id,'sports_mouthguard');assert.equal(familyOf('واقي شاشة'),undefined);
 for(const t of ['Night Guard Case Box','Cleaning Tablets for Night Guard','علبة واقي أسنان'])assert(isAccessory(t),t);assert(!isAccessory('Mouth Guard with Case, 4 Pack'));
 const s=await setup('Night Guard for Teeth Grinding');const a=new FixtureAdapter([product(1,'واقي الأسنان الليلي'),product(2,'Shoe Rack')],{[asinOf(1)]:pagesOf(asinOf(1),1,2),[asinOf(2)]:pagesOf(asinOf(2),1,2)});const job=await start(s,2);
 await store.pause(s.user,job.id);
 await db.query(`update jobs set checkpoint=$2 where id=$1`,[job.id,JSON.stringify({searchDone:true})]);
 for(const [n,title]of [[1,'واقي الأسنان الليلي'],[2,'Shoe Rack']] as const)await db.query(`insert into discovered_products(id,job_id,user_id,project_id,marketplace,asin,title,url,ratings_count,position,match_class,match_score,match_reasons) values($1,$2,$3,$4,'amazon.com',$5,$6,'https://www.amazon.com/x',0,$7,'rejected',0,'[]')`,[randomUUID(),job.id,s.user,s.project.id,asinOf(n),title,n]);
 await store.resume(s.user,job.id);await run(quick(a),async()=>{assert.equal((await until(s.user,job.id,done)).status,'completed');});
 assert.deepEqual([...new Set((await media(job.id)).map((m:any)=>m.asin))],[asinOf(1)]);
});
test('a search that opened its share says what is left, and continuing opens the rest',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');const a=new FixtureAdapter([rack(1),rack(2),rack(3)],Object.fromEntries([1,2,3].map(n=>[asinOf(n),pagesOf(asinOf(n),1,1)])));const job=await start(s,50);
 const make=()=>quick(a,{maxProducts:2,maxSourceRequests:3});
 await run(make(),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.reason_code,'ROUND_DONE');assert.match(e.reason!,/باقي 1 منتج/);});assert.equal((await media(job.id)).filter(m=>m.kind==='video').length,2);
 await store.resume(s.user,job.id);await run(make(),async()=>{await until(s.user,job.id,done);});assert.equal((await media(job.id)).filter(m=>m.kind==='video').length,3);
});
test('asking for the exact model only says how many similar ones it left',async()=>{
 const s=await setup('9 Tier Shoe Rack with Cover');const a=new FixtureAdapter([product(1,'9 Tier Tall Shoe Rack Organizer')],{[asinOf(1)]:pagesOf(asinOf(1),1,2)});
 const job=await store.createJob(s.user,s.project.id,{mode:'discovery',source:'fixture',videos:2,images:0,input:{matchLevel:'exact'}});
 await run(quick(a),async()=>{const e=await until(s.user,job.id,done);assert.equal(e.reason_code,'NO_MATCH');assert.match(e.reason!,/1 منتجًا مشابهًا/);});assert.equal((await media(job.id)).length,0);
});
test('timeouts and the request budget end a job with its partial results',async()=>{
 const pages={[asinOf(1)]:pagesOf(asinOf(1),5,1)};const slow=new FixtureAdapter([rack(1)],pages);slow.delay=250;const s=await setup('9 Tier Shoe Rack with Cover');const j=await start(s,50);
 await run(quick(slow,{timeoutMs:800}),async()=>{const e=await until(s.user,j.id,done);assert.equal(e.reason_code,'TIMEOUT');assert.equal(e.status,'partial');});
 const s2=await setup('9 Tier Shoe Rack with Cover');const j2=await start(s2,50);await run(quick(new FixtureAdapter([rack(1)],pages),{maxSourceRequests:3}),async()=>{const e=await until(s2.user,j2.id,done);assert.equal(e.status,'partial');assert.match(e.reason!,/سقف/);});
});

test('Arabic names, links and ASINs are read literally and families are never swapped',()=>{
 const read=(name:string)=>interpretInput({name,marketplace:'amazon.com'});
 for(const [name,query,family]of [['جزامة ٩ دور بغطاء','9 Tier Shoe Rack with Cover','shoe_rack'],['ستاند ملابس','Clothes Rack','clothes_rack'],['مكواة محمولة','Portable Iron','iron'],['Water Flosser','Water Flosser','water_flosser'],['فرشة تنظيف','Cleaning Brush','cleaning_brush']] as const){const r=read(name);assert.equal(r.profile.searchQuery,query);assert.equal(r.profile.family,family);assert.equal(r.asin,undefined);}
 assert.equal(read('شيء غير معروف').needsSearchQuery,true);assert.equal(read('https://www.amazon.eg/dp/B0B6ZSSWRL').marketplace,'amazon.eg');assert.equal(read('B0B6ZSSWRL').asin,'B0B6ZSSWRL');
 assert.equal(interpretInput({name:'مكواة محمولة',reference:'https://www.amazon.com/9-Tier-Shoe-Rack/dp/B0B6ZSSWRL',marketplace:'amazon.com'}).conflicts.length,1);
 assert.throws(()=>read('https://evil.test/dp/B0B6ZSSWRL'));
});
test('matching rejects conflicts, states doubt and never promotes a failed vision check',()=>{
 const match=(name:string,title:string,vision?:any)=>classifyProduct(interpretInput({name,marketplace:'amazon.com'}).profile,title,vision).class;
 const same={verdict:'same',note:''} as const;
 assert.equal(match('جزامة ٩ دور بغطاء','6-Tier Shoe Rack with Cover',same),'rejected');assert.equal(match('مكواة محمولة','Portable Hair Dryer',same),'rejected');assert.equal(match('مكواة محمولة','Flat Iron Hair Straightener'),'rejected');
 assert.equal(match('ستاند ملابس','9 Tier Shoe Rack'),'rejected');assert.equal(match('Water Flosser','Replacement Tips for Water Flosser'),'rejected');assert.equal(match('فرشة تنظيف','Hair Brush'),'rejected');
 assert.equal(match('جزامة ٩ دور بغطاء','9 Tier Shoe Rack'),'unverified');assert.equal(match('جزامة ٩ دور بغطاء','9 Tier Shoe Rack with Cover'),'close');assert.equal(match('جزامة ٩ دور بغطاء','9 Tier Shoe Rack with Cover',same),'close','a shared listing photo is not proof of the same SKU');assert.equal(match('Portable Iron XK-250','Portable Iron XK-250 Travel',same),'exact');
 assert.equal(match('جزامة ٩ دور بغطاء','9 Tier Shoe Rack with Cover',visionFailed('x')),'unverified');assert.equal(match('Black Water Flosser','White Water Flosser'),'related');
});
test('image signatures accept the same photo re-encoded and refuse a different one',async()=>{
 const draw=(shapes:string)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#fff"/>${shapes}</svg>`)).png().toBuffer();
 const a=await draw('<rect x="120" y="60" width="300" height="480" fill="#246"/><rect x="150" y="120" width="240" height="40" fill="#fc3"/><circle cx="230" cy="400" r="70" fill="#d33"/>');
 const b=await draw('<circle cx="300" cy="300" r="200" fill="#2a7"/><rect x="280" y="60" width="40" height="300" fill="#222"/>');const sa=await imageSignature(a);
 assert.equal(compareSignatures(sa,await imageSignature(await sharp(a).resize(280).jpeg({quality:60}).toBuffer())).verdict,'same');assert.equal(compareSignatures(sa,await imageSignature(b)).verdict,'inconclusive');
 assert.equal(compareSignatures(sa,await imageSignature(await draw(''))).verdict,'failed');await assert.rejects(imageSignature(Buffer.from('<html>')));
});
test('media probe tells video from an HTML page and doubt from failure',async()=>{
 const open=(status:number,body:string|Buffer)=>async()=>({response:new Response(body as any,{status}),close:async()=>{}});const signal=new AbortController().signal;const go=(k:'video'|'image',o:any)=>probeMedia(mediaUrl('x'),k,signal,o).then(r=>r.status);
 assert.equal(await go('video',open(206,Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypmp42')]))),'playable');assert.equal(await go('video',open(200,'<!doctype html><title>Sorry!</title>')),'invalid');
 assert.equal(await go('image',open(200,Buffer.from([0xff,0xd8,0xff,0xe0]))),'playable');assert.equal(await go('video',open(404,'')),'invalid');assert.equal(await go('video',open(503,'')),'unverified');assert.equal(await go('video',async()=>{throw Error('down');}),'unverified');
});
test('gateway maps refusals to their real cause and requires proof of customer origin',async()=>{
 const make=(status:number,body:any,type='application/json')=>new GatewayAdapter({url:'https://provider.test/',key:'k',fetcher:(async()=>new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'content-type':type}})) as any});
 const signal=new AbortController().signal;const code=(a:GatewayAdapter)=>a.reviews(asinOf(1),'amazon.com',null,signal).then(()=>'ok',e=>e.code);
 assert.equal(await code(make(429,{})),'RATE_LIMITED');assert.equal(await code(make(402,{})),'CONFIG');assert.equal(await code(make(403,{})),'BLOCKED');assert.equal(await code(make(500,{})),'PROVIDER_ERROR');assert.equal(await code(make(200,'<html>','text/html')),'BLOCKED');assert.equal(await code(make(200,{})),'PARSE_EMPTY');
 const page=await make(200,{reviews:[{customerReview:true,id:'R1',videos:[{url:mediaUrl('a')}]},{id:'R2',videos:[{url:mediaUrl('b')}],images:['x']}]}).reviews(asinOf(1),'amazon.com',null,signal);assert.equal(page.reviews.length,1);assert.equal(page.unattributed,2);
 assert.equal(new GatewayAdapter({}).status('amazon.com').state,'blocked');
});
test('review mining separates praise, complaints and negated complaints in both languages',()=>{
 const row=(id:string,rating:number,body:string)=>({asin:asinOf(1),review_id:id,rating,title:null,body,source_url:'https://www.amazon.com/x'});
 const out=mineReviews([row('1',5,'It never wobbles, very sturdy.'),row('2',1,'It wobbles a lot'),row('3',2,'صغير جدا ومش زي الصورة'),row('4',5,'سهل التركيب')]);const get=(k:string,t:string)=>out.find(i=>i.kind===k&&i.theme===t);
 assert.equal(get('pain','stability')?.mentions,1);assert.equal(get('benefit','stability')?.mentions,1);assert.equal(get('objection','stability')?.evidence[0].reviewId,'2');assert(get('pain','size'));assert(get('pain','looks'));assert(get('benefit','assembly'));
 assert.equal(get('desire','stability')?.basis,'inference');assert.equal(mineReviews([]).length,0);
});
test('"loud" in a night guard review is the grinding, and stays the product sound for anything else',()=>{
 const rows=[{asin:asinOf(1),review_id:'1',rating:5,title:null,body:'My grinding was so loud it woke my husband.',source_url:'https://www.amazon.com/x'}];
 const label=(family?:string)=>mineReviews(rows,[],family).find(i=>i.kind==='pain'&&i.theme==='noise')?.label;
 assert.equal(label('night_guard'),'صوت الجز أثناء النوم');assert.equal(label(),'الصوت');
 const profile={name:'واقي',searchQuery:'night guard',family:'night_guard'} as Parameters<typeof buildAngles>[0];
 const [angle]=buildAngles(profile,mineReviews(rows,[],'night_guard'));assert.match(angle.title,/الجز/);assert.doesNotMatch(JSON.stringify(angle),/صوته هيبقى عالي|البيبي/);
});
test('import validates rows and rights, and spreadsheet export cannot carry formulas',()=>{
 const ok=parseImport([{reviewId:'R1',body:'Great',rating:5}],'amazon.com',asinOf(1));assert.equal(ok.items.length,1);assert.equal(ok.items[0].rights,'reference_only');
 for(const bad of [{asin:'x',body:'a'},{asin:asinOf(1)},{asin:asinOf(1),videos:['http://a.test/a.mp4']},{asin:asinOf(1),videos:['https://a.test/page']},{asin:asinOf(1),body:'a',rights:'owned'},{asin:asinOf(1),body:'a',rating:9}])assert.equal(parseImport([bad],'amazon.com').errors.length,1,JSON.stringify(bad));
 assert.match(toCsv([{title:'=HYPERLINK("x")'}]),/"'=HYPERLINK/);
});

test('HTTP: import to briefs works end to end, users cannot see each other, and stale or old sessions are refused',async()=>{
 const auth=createAuth();const app=await buildApp({auth,logging:false,studio:{db,adapter:new DirectAmazonAdapter()}});
 const [ua,ub]=[await newUser(),await newUser()];const token=auth.issue('session',ua),other=auth.issue('session',ub);
 const call=async(method:any,url:string,payload?:any,t=token,headers:any={})=>{const r=await app.inject({method,url:'/api/studio'+url,payload,headers:{authorization:`Bearer ${t}`,...headers}});return {code:r.statusCode,body:r.headers['content-type']?.includes('json')?r.json():r.body,raw:r};};
 try{
  assert.equal((await app.inject({url:'/api/studio/dashboard'})).statusCode,401);assert.equal((await call('GET','/dashboard',undefined,auth.issue('session','authorized'))).code,401);
  const project=(await call('POST','/projects',{name:'جزامة'})).body;const product={name:'جزامة ٩ دور بغطاء',reference:asinOf(1),marketplace:'amazon.com'};
  const png=await sharp({create:{width:60,height:60,channels:3,background:'#fff'}}).composite([{input:{create:{width:30,height:20,channels:3,background:'#135'}}}]).png().toBuffer();
  const image=await call('POST',`/projects/${project.id}/image`,png,token,{'content-type':'image/png'});assert.equal(image.code,200);assert.equal((await call('POST',`/projects/${project.id}/image`,Buffer.from('<html>'),token,{'content-type':'image/png'})).code,400);
  assert.equal((await call('GET',`/images/${image.body.imageId}`)).code,200);assert.equal((await call('GET',`/images/${image.body.imageId}`,undefined,other)).code,404);
  assert.equal((await call('PUT',`/projects/${project.id}/product`,{name:'شيء غريب',marketplace:'amazon.com'})).code,422);assert.equal((await call('PUT',`/projects/${project.id}/product`,{name:'مكواة محمولة',reference:'https://www.amazon.com/9-Tier-Shoe-Rack/dp/B0B6ZSSWRL',marketplace:'amazon.com'})).code,409);
  assert.equal((await call('PUT',`/projects/${project.id}/product`,{...product,imageId:image.body.imageId})).code,200);
  assert.equal((await call('POST',`/projects/${project.id}/briefs`,{})).code,409,'no briefs without evidence');
  assert.equal((await call('POST',`/projects/${project.id}/jobs`,{mode:'exact',videos:101})).code,400);
  const items=[1,2,3,4].map(n=>({...review(asinOf(1),n),reviewId:'R'+n,videos:[mediaUrl('imp'+n)],images:[],...(n===4?{rights:'owned',rightsNote:'تصويرنا'}:{})}));
  assert.equal((await call('POST',`/projects/${project.id}/import`,{items})).code,400,'rights must be confirmed');
  const made=await call('POST',`/projects/${project.id}/import`,{items,confirmRights:true});assert.equal(made.code,202);assert(!('lease_token' in made.body)&&!('input' in made.body));
  await run(quick(new DirectAmazonAdapter()),async()=>{assert.equal((await until(ua,made.body.id,done)).status,'completed');});
  const results=(await call('GET',`/jobs/${made.body.id}/results`)).body;assert.equal(results.media.length,4);const own=results.media.find((m:any)=>m.rights==='owned'),ref=results.media.find((m:any)=>m.rights==='reference_only');
  assert.equal((await call('POST',`/media/${ref.id}/ticket`)).body.download,null);assert.match((await call('POST',`/media/${own.id}/ticket`)).body.download,/download=1/);
  const preview=(await call('POST',`/media/${ref.id}/ticket`)).body.path;assert.equal((await app.inject({url:preview+'&download=1'})).statusCode,403,'a preview ticket cannot download');
  assert.equal((await call('PATCH',`/media/${ref.id}`,{selected:true,tags:{format:'UGC',camera:'سيلفي'}})).code,200);
  const w=(await call('POST',`/projects/${project.id}/briefs`,{hooks:10})).body;const kinds=(k:string)=>w.briefs.filter((b:any)=>b.kind===k).length;
  assert.equal(kinds('hook'),10);assert.equal(new Set(w.briefs.filter((b:any)=>b.kind==='hook').map((b:any)=>b.payload.text)).size,10);assert.equal(kinds('concept'),5);assert.equal(kinds('script'),3);assert(kinds('image_prompt')>=2);assert(w.angles.every((a:any)=>a.evidence.length&&a.hypothesis&&a.inference));
  for(const quote of w.insights.flatMap((i:any)=>i.evidence.map((e:any)=>e.quote)).filter((q:string)=>q.length>25))assert(!w.briefs.some((b:any)=>JSON.stringify(b.payload).includes(quote)),'customer wording never reaches a brief');
  const exp=await call('POST',`/projects/${project.id}/experiments`,{name:'تجربة 1',hypothesis:w.angles[0].hypothesis,angleId:w.angles[0].id});assert.equal(exp.code,200);assert.equal((await call('PATCH',`/experiments/${exp.body.id}`,{status:'won',metrics:{spend:100}})).body.metrics.spend,100);
  for(const f of ['md','csv','json'])assert.equal((await call('GET',`/projects/${project.id}/export?format=${f}`)).code,200);assert.match((await call('GET',`/projects/${project.id}/export?format=md`)).body,/سكريبت/);
  for(const [m,u,b]of [['GET',`/projects/${project.id}`],['GET',`/projects/${project.id}/workspace`],['GET',`/projects/${project.id}/export`],['GET',`/jobs/${made.body.id}`],['GET',`/jobs/${made.body.id}/results`],['POST',`/jobs/${made.body.id}/cancel`],['POST',`/jobs/${made.body.id}/resume`],['PATCH',`/media/${ref.id}`,{selected:false}],['POST',`/media/${ref.id}/ticket`],['PATCH',`/projects/${project.id}`,{name:'مخترق'}],['PATCH',`/experiments/${exp.body.id}`,{status:'lost'}],['POST',`/projects/${project.id}/briefs`,{}]] as any)assert.equal((await call(m,u,b,other)).code,404,u);
  assert.deepEqual((await call('GET','/dashboard',undefined,other)).body,{projects:[],jobs:[]});
  await app.inject({method:'POST',url:'/api/auth/logout',headers:{authorization:`Bearer ${token}`}});assert.equal((await db.query('select 1 from revoked_sessions')).length>0,true);
 }finally{await app.close();}
});
test('access codes map to stable separate users and embedded data survives a reopen',async()=>{
 assert.equal(userForCode('wrong'),undefined);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-'));let first=await openDb({dir});await new Store(first).ensureUser('u_keep');await first.close();first=await openDb({dir});assert.equal((await first.query('select id from users'))[0].id,'u_keep');await first.close();fs.rmSync(dir,{recursive:true});
});
