import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openDb,migrate,type Db} from '../src/db/index.ts';
import {migrations} from '../src/db/schema.ts';
import {Store} from '../src/jobs/store.ts';
import {Worker} from '../src/jobs/worker.ts';
import {bootstrapAdmin,newCode,signIn,workersAlive} from '../src/accounts.ts';
import {createAuth} from '../src/auth.ts';
import {buildApp} from '../src/index.ts';
import {familyOf,searchPhrases} from '../src/matching/families.ts';
import {parseRatingsCount} from '../src/utils.ts';
import {interpretInput} from '../src/product/profile.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DirectAmazonAdapter,SwitchedAdapter} from '../src/sources/adapter.ts';
import {FixtureAdapter,asinOf,pagesOf,product} from './fixture.ts';

let db:Db,store:Store;
before(async()=>{db=await openDb(process.env.TEST_DATABASE_URL?{url:process.env.TEST_DATABASE_URL}:{memory:true});store=new Store(db);});
after(()=>db.close());
const newUser=async(limits={})=>{const id='u_'+randomUUID().slice(0,12);await db.query('insert into users(id,limits) values($1,$2)',[id,JSON.stringify(limits)]);return id;};
const project=async(user:string)=>{const p=await store.createProject(user,'منتج');const input={name:'9 Tier Shoe Rack with Cover',marketplace:'amazon.com' as const};await store.setProduct(user,p.id,input,interpretInput(input));return p.id as string;};
const start=(user:string,pid:string,mode:'discovery'|'import'='discovery')=>store.createJob(user,pid,{mode,source:'fixture',videos:mode==='import'?0:3,images:0,input:mode==='import'?{items:[]}:{}});
const code=(want:string)=>(e:any)=>e.code===want;
const wipeQueue=()=>db.query(`update jobs set status='cancelled',finished_at=now(),lease_expires_at=null where finished_at is null`);
const worker=(extra={})=>new Worker({db,adapter:new DirectAmazonAdapter(),pollMs:15,leaseMs:5000,...extra});

test('migrations run once, and a database made before versioning is upgraded with its rows kept',async()=>{
 const old=await openDb({memory:true});
 try{
  await old.query(`drop schema public cascade`);await old.query('create schema public');for(const s of migrations[0].statements)await old.query(s);
  await old.query(`insert into users(id) values('u_old')`);const pid=randomUUID();await old.query(`insert into projects(id,user_id,name) values($1,'u_old','قديم')`,[pid]);
  await migrate(old);await migrate(old);
  assert.deepEqual((await old.query('select id from schema_migrations order by id')).map(r=>r.id),migrations.map(m=>m.id));
  assert.deepEqual((await old.query('select p.name,u.status,u.role from projects p join users u on u.id=p.user_id')),[{name:'قديم',status:'active',role:'member'}]);
 }finally{await old.close();}
});
test('the database itself refuses a row that belongs to someone else’s project or job',async()=>{
 const [a,b]=[await newUser(),await newUser()];const pa=await project(a),job=await start(a,pa);
 await assert.rejects(db.query(`insert into product_images(id,user_id,project_id,mime,bytes,signature) values($1,$2,$3,'image/png','x','{}')`,[randomUUID(),b,pa]),/product_images_owner_fk/);
 await assert.rejects(db.query(`insert into reviews(id,job_id,user_id,project_id,marketplace,asin,review_id,source_url) values($1,$2,$3,$4,'amazon.com','B0TEST0001','R1','x')`,[randomUUID(),job.id,b,pa]),/reviews_owner_fk/);
 await assert.rejects(db.query('update projects set user_id=$2 where id=$1',[pa,b]),/owner_fk/);await wipeQueue();
});
test('one busy customer cannot hold the queue: the next slot goes to whoever has nothing running',async()=>{
 await wipeQueue();const [busy,calm]=[await newUser(),await newUser()];const pb=await project(busy);
 for(let i=0;i<4;i++)await start(busy,pb);const late=await start(calm,await project(calm));
 const [w1,w2]=[worker({perUser:2}),worker({perUser:2})];
 assert.equal((await w1.claim())!.user_id,busy);assert.equal((await w2.claim())!.id,late.id,'the newcomer passes three older jobs');
 assert.equal((await w1.claim())!.user_id,busy);assert.equal(await w2.claim(),undefined,'the per-account cap leaves the slot free');
 for(let round=0;round<15;round++){await wipeQueue();await db.query(`update jobs set status='queued',finished_at=null,lease_expires_at=null where id in (select id from jobs where user_id=$1 order by created_at limit 4)`,[busy]);
  const taken=(await Promise.all([1,2,3,4].map(()=>worker({perUser:1}).claim()))).filter(Boolean);assert.equal(taken.length,1,'workers racing for one account still respect the cap');}await wipeQueue();
});
test('account limits hold under parallel requests, and deleting a project does not give searches back',async()=>{
 const u=await newUser({activeJobs:2,dailySearches:3,projects:2,storageMb:1});const ps=[await project(u),await project(u)];
 await assert.rejects(store.createProject(u,'ثالث'),code('PROJECT_LIMIT'));
 const tries=await Promise.allSettled([0,1,0,1,0].map(i=>start(u,ps[i])));assert.equal(tries.filter(t=>t.status==='fulfilled').length,2);assert(tries.filter(t=>t.status==='rejected').every(t=>code('TOO_MANY_JOBS')((t as any).reason)));
 const ids=(tries.filter(t=>t.status==='fulfilled') as any[]).map(t=>t.value.id);for(const id of ids)await store.cancel(u,id);
 const third=await start(u,ps[0]);await store.resume(u,ids[0]);await assert.rejects(store.resume(u,ids[1]),code('TOO_MANY_JOBS'),'resuming counts as an active job');
 await store.cancel(u,third.id);await store.cancel(u,ids[0]);await assert.rejects(start(u,ps[0]),code('DAILY_LIMIT'));
 await assert.rejects(store.deleteProject(u,ps[0]),/للأرشيف/);await store.updateProject(u,ps[0],{archived:true});await store.deleteProject(u,ps[0]);await store.createProject(u,'بديل');
 await assert.rejects(start(u,ps[1]),code('DAILY_LIMIT'));const half=Buffer.alloc(600*1024);
 const saves=await Promise.allSettled([1,2,3].map(()=>store.saveImage(u,ps[1],'image/png',half,{hash:'',colors:[]} as any)));assert.equal(saves.filter(s=>s.status==='fulfilled').length,1);
});
test('deleting a project removes everything in it, only for its owner, and leaves other projects whole',async()=>{
 await wipeQueue();const u=await newUser(),other=await newUser();const pid=await project(u),kept=await project(other);
 const a=new FixtureAdapter([product(1,'9 Tier Shoe Rack with Cover')],{[asinOf(1)]:pagesOf(asinOf(1),1,4)});const job=await start(u,pid),keep=await start(other,kept);
 const w=new Worker({db,adapter:a,pollMs:15,leaseMs:400,probe:async()=>({status:'playable',note:''})});w.start();
 for(let i=0;i<400&&!((await store.job(u,job.id)).finished_at&&(await store.job(other,keep.id)).finished_at);i++)await new Promise(r=>setTimeout(r,20));await w.stop();
 assert((await db.query('select source_requests from usage_daily where user_id=$1',[u]))[0].source_requests>=2,'source use is metered per account');
 await store.updateProject(u,pid,{archived:true});await assert.rejects(store.deleteProject(other,pid),code('NOT_FOUND'));await store.deleteProject(u,pid);
 for(const t of ['jobs','product_profiles','discovered_products','media_references','reviews','review_insights','angles'])assert.equal((await db.query(`select 1 from ${t} where project_id=$1`,[pid])).length,0,t);
 assert((await db.query('select 1 from media_references where project_id=$1',[kept])).length>0);
});
test('worker status is real: reported while running, gone after it stops or goes silent',async()=>{
 await db.query('delete from workers');const auth=createAuth(),u=await newUser();const app=await buildApp({auth,logging:false,studio:{db,adapter:new DirectAmazonAdapter()}});
 const seen=async()=>(await app.inject({url:'/api/studio/status',headers:{authorization:'Bearer '+auth.issue('session',u)}})).json().worker;
 try{
  assert.equal(await seen(),false);assert.deepEqual((await app.inject({url:'/ready'})).json(),{ready:true,worker:false});
  const w=worker();w.start();for(let i=0;i<100&&!await workersAlive(db);i++)await new Promise(r=>setTimeout(r,15));assert.equal(await seen(),true);await w.stop();assert.equal(await seen(),false);
  await db.query(`insert into workers(id,capacity,seen_at) values('dead',2,now()-interval '2 minutes')`);assert.equal(await seen(),false);
 }finally{await app.close();}
});
test('readiness fails when the database is gone, while plain health still answers',async()=>{
 const gone=await openDb({memory:true});const app=await buildApp({logging:false,studio:{db:gone,adapter:new DirectAmazonAdapter()}});
 try{await gone.close();assert.equal((await app.inject({url:'/ready'})).statusCode,503);const h=await app.inject({url:'/health'});assert.equal(h.statusCode,200);assert.equal(h.json().studio.worker,false);}finally{await app.close();}
});
test('an administrator manages accounts; disabling or replacing a code ends access at once; members cannot',async()=>{
 const first='first-admin-code-123456',second='second-admin-code-12345';await assert.rejects(bootstrapAdmin(db,'short'));await bootstrapAdmin(db,first);await bootstrapAdmin(db,first);
 const auth=createAuth();const app=await buildApp({auth,logging:false,studio:{db,adapter:new DirectAmazonAdapter()}});
 const call=async(method:any,url:string,token:string,payload?:any)=>{const r=await app.inject({method,url:'/api/studio'+url,payload,headers:{authorization:'Bearer '+token}});return {code:r.statusCode,body:r.json()};};
 let ip=1;const login=async(c:string)=>{const r=await app.inject({method:'POST',url:'/api/auth/login',payload:{code:c},remoteAddress:'10.0.0.'+ip++});return r.statusCode===200?r.json().token as string:'';};
 try{
  const admin=await login(first);assert(admin);const made=await call('POST','/admin/users',admin,{name:'عميل أول',limits:{dailySearches:7}});assert.equal(made.code,201);
  assert.equal((await db.query('select 1 from access_codes where code_hash=$1',[made.body.code])).length,0,'the code itself is never stored');
  const member=await login(' '+made.body.code.toUpperCase()+' ');assert(member);const mine=(await call('GET','/account',member)).body;assert.equal(mine.limits.dailySearches,7);assert.equal(mine.role,'member');
  for(const [m,u,b]of [['GET','/admin/overview'],['POST','/admin/users',{name:'دخيل'}],['PATCH',`/admin/users/${mine.id}`,{limits:{dailySearches:999}}],['POST',`/admin/users/u_admin/code`]] as any)assert.equal((await call(m,u,member,b)).code,403,u);
  const pid=await project(mine.id);const job=await start(mine.id,pid);
  assert.equal((await call('PATCH','/admin/users/u_admin',admin,{status:'disabled'})).code,409);assert.equal((await call('PATCH',`/admin/users/${mine.id}`,admin,{limits:{storageMb:-1}})).code,400);
  assert.equal((await call('PATCH',`/admin/users/${mine.id}`,admin,{status:'disabled'})).code,200);
  assert.equal((await call('GET','/dashboard',member)).code,401);assert.equal((await app.inject({method:'POST',url:'/api/media-ticket',payload:{url:'https://m.media-amazon.com/a.mp4'},headers:{authorization:'Bearer '+member}})).statusCode,401,'routes outside the studio close too');
  assert.equal(await login(made.body.code),'');assert.equal((await db.query('select cancel_requested from jobs where id=$1',[job.id]))[0].cancel_requested,'disabled');
  await call('PATCH',`/admin/users/${mine.id}`,admin,{status:'active'});assert.equal((await call('GET','/dashboard',member)).code,401,'old sessions do not come back');
  await new Promise(r=>setTimeout(r,5));const again=await login(made.body.code);assert.equal((await call('GET','/dashboard',again)).body.projects.length,1,'data was kept');
  const fresh=(await call('POST',`/admin/users/${mine.id}/code`,admin)).body.code;assert.equal(await login(made.body.code),'');assert.equal((await call('GET','/dashboard',again)).code,401);assert(await login(fresh));
  const view=(await call('GET','/admin/overview',admin)).body;assert.equal(view.users.find((x:any)=>x.id===mine.id).projects,1);assert(view.log.some((l:any)=>l.action==='account.disabled'));assert(!JSON.stringify(view).includes(fresh));
  await new Promise(r=>setTimeout(r,5));await bootstrapAdmin(db,second);assert.equal((await call('GET','/admin/overview',admin)).code,401);assert.equal(await login(first),'');assert(await login(second));
 }finally{await app.close();await wipeQueue();}
});
test('a session ended on one server is refused by another, on every route',async()=>{
 const auth=createAuth(),u=await newUser(),token=auth.issue('session',u);const headers={authorization:'Bearer '+token};const make=()=>buildApp({auth:createAuthLike(auth),logging:false,studio:{db,adapter:new DirectAmazonAdapter()}});
 const [one,two]=[await make(),await make()];
 try{assert.equal((await two.inject({url:'/api/auth/session',headers})).statusCode,200);await one.inject({method:'POST',url:'/api/auth/logout',headers});assert.equal((await two.inject({url:'/api/auth/session',headers})).statusCode,401);}
 finally{await one.close();await two.close();}
});
/** Same signing key, separate in-memory state, like two server processes. */
const createAuthLike=(a:ReturnType<typeof createAuth>)=>({...a,revoke:()=>{}});
test('codes are long and random, and built-in codes can be switched off',async()=>{
 const made=new Set(Array.from({length:200},newCode));assert.equal(made.size,200);for(const c of made)assert.match(c,/^cr-([a-z2-90]{5}-){5}[a-z2-90]$/);
 const id='u_'+randomUUID().slice(0,12),builtIn=(c:unknown)=>c==='old-code'?id:undefined;assert.equal(await signIn(db,'old-code',builtIn),id);
 process.env.LEGACY_CODES='off';try{assert.equal(await signIn(db,'old-code',builtIn),undefined);}finally{delete process.env.LEGACY_CODES;}
 await db.query('update users set legacy_code=false where id=$1',[id]);assert.equal(await signIn(db,'old-code',builtIn),undefined,'an account with its own code no longer accepts the old one');
 assert.equal(await signIn(db,'not-a-code'),undefined);assert.equal(await signIn(db,{} as any),undefined);
});
test('automatic collection is off until an administrator accepts and turns it on, and off again stops the source',async()=>{
 const live=new FixtureAdapter([product(1,'9 Tier Shoe Rack with Cover')],{[asinOf(1)]:pagesOf(asinOf(1),1,4)});const make=()=>new SwitchedAdapter(live);
 const auth=createAuth(),u=await newUser(),app=await buildApp({auth,logging:false,studio:{db,adapter:make()}});await db.query(`insert into users(id,role) values('u_boss','admin') on conflict do nothing`);
 const call=async(method:any,url:string,who:string,payload?:any)=>{const r=await app.inject({method,url:'/api/studio'+url,payload,headers:{authorization:'Bearer '+auth.issue('session',who)}});return {code:r.statusCode,body:r.json()};};
 const go=async()=>{const pid=await project(u);const made=await call('POST',`/projects/${pid}/jobs`,u,{mode:'discovery',videos:3});const w=new Worker({db,adapter:make(),pollMs:15,probe:async()=>({status:'playable',note:''})});w.start();let j;for(let i=0;i<300&&!(j=await store.job(u,made.body.id)).finished_at;i++)await new Promise(r=>setTimeout(r,20));await w.stop();return j!;};
 try{
  await db.query('delete from settings');const off=await go();assert.equal(off.status,'blocked');assert.equal(off.reason_code,'SWITCHED_OFF');assert.match(off.reason!,/حسابك/);assert.equal((await db.query(`select 1 from source_state where code='SWITCHED_OFF'`)).length,0,'the switch is not a refusal, so nothing has to cool down');
  assert.equal((await call('GET','/status',u)).body.admin,false);assert.equal((await call('GET','/status','u_boss')).body.admin,true);assert.equal(live.calls.length,0);
  assert.equal((await call('POST','/admin/collection',u,{on:true,accept:true})).code,403);assert.equal((await call('POST','/admin/collection','u_boss',{on:true})).code,400);
  assert.equal((await call('POST','/admin/collection','u_boss',{on:true,accept:true})).code,200);assert.equal((await call('GET','/status',u)).body.source.markets['amazon.com'].state,'ready');assert.equal((await go()).status,'completed');await call('POST',`/jobs/${off.id}/resume`,u);{const w=new Worker({db,adapter:make(),pollMs:15,probe:async()=>({status:'playable',note:''})});w.start();let j;for(let i=0;i<300&&!(j=await store.job(u,off.id)).finished_at;i++)await new Promise(r=>setTimeout(r,20));await w.stop();assert.equal(j!.status,'completed','the same search continues once collection is on');}
  const n=live.calls.length;await call('POST','/admin/collection','u_boss',{on:false});assert.equal((await go()).status,'blocked');assert.equal(live.calls.length,n);
 }finally{await app.close();}
});
test('the service can hand out the built pages without opening the API or other files',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'site-'));fs.writeFileSync(path.join(dir,'index.html'),'<h1>ok</h1>');const app=await buildApp({logging:false,siteDir:dir,studio:{db,adapter:new DirectAmazonAdapter()}});
 try{const r=await app.inject({url:'/'});assert.equal(r.statusCode,200);assert.match(r.body,/ok/);for(const url of ['/api/studio/dashboard','/api/auth/session','/api//x','/%61pi/search?q=night+guard&id=x','/%61pi/media?u=https://m.media-amazon.com/a.mp4'])assert.equal((await app.inject({url})).statusCode,401,url);assert.notEqual((await app.inject({url:'/..%2f..%2fetc/passwd'})).statusCode,200);assert.equal((await app.inject({url:'/.env'})).statusCode,404);}
 finally{await app.close();fs.rmSync(dir,{recursive:true});}
});
test('pause keeps the checkpoint and resume goes on without repeating pages; resuming at once undoes the pause',async()=>{
 await wipeQueue();const u=await newUser(),pid=await project(u);const a=new FixtureAdapter([product(1,'9 Tier Shoe Rack with Cover')],{[asinOf(1)]:pagesOf(asinOf(1),4,2)});a.delay=60;
 const job=await store.createJob(u,pid,{mode:'discovery',source:'fixture',videos:8,images:0});const w=new Worker({db,adapter:a,pollMs:15,leaseMs:400,probe:async()=>({status:'playable',note:''})});
 const until=async(ok:(j:any)=>boolean)=>{for(let i=0;i<400;i++){const j=await store.job(u,job.id);if(ok(j))return j;await new Promise(r=>setTimeout(r,15));}throw Error('timeout');};
 w.start();try{
  await until(j=>j.progress.videos>=2);await store.pause(u,job.id);const p=await until(j=>j.finished_at);assert.equal(p.status,'paused');const calls=a.calls.length;await new Promise(r=>setTimeout(r,150));assert.equal(a.calls.length,calls);
  await store.resume(u,job.id);await store.pause(u,job.id);await store.resume(u,job.id);const e=await until(j=>j.finished_at);assert.equal(e.status,'completed');
  const reads=a.calls.filter(c=>c.startsWith('reviews'));assert(reads.length<=6,'only the interrupted page may be read again');assert.equal((await db.query('select 1 from media_references where job_id=$1',[job.id])).length,8);
  const other=await store.createJob(u,pid,{mode:'discovery',source:'fixture',videos:1,images:0});await store.cancel(u,other.id);assert.equal((await store.pause(u,other.id)).status,'cancelled');
 }finally{await w.stop();}
});
test('a shortfall widens the search with other wordings, in the language of each market, and never repeats one',async()=>{
 assert.deepEqual(searchPhrases('Night Guard for Teeth Grinding','night_guard','amazon.it').slice(0,3),['bite dentale notturno bruxismo','bite per digrignamento denti','Night Guard for Teeth Grinding']);
 for(const m of ['amazon.co.jp','amazon.es','amazon.de','amazon.fr','amazon.it'])for(const f of ['night_guard','transfer_pump','shoe_rack'] as const)for(const p of searchPhrases('x y',f,m).slice(0,2))assert.equal(familyOf(p)?.id,f,`${m}: ${p}`);
 await wipeQueue();const u=await newUser(),pid=await project(u);
 class Wide extends FixtureAdapter{async search(q:string,m:any,p:number,s:AbortSignal){await super.search(q,m,p,s);const n=q==='9 Tier Shoe Rack with Cover'?1:q==='tall shoe rack with dustproof cover'?2:0;return {products:n?[product(n,'9 Tier Shoe Rack with Cover')]:[],hasMore:false};}}
 const a=new Wide([],{[asinOf(1)]:pagesOf(asinOf(1),1,3),[asinOf(2)]:pagesOf(asinOf(2),1,3)});const w=new Worker({db,adapter:a,pollMs:15,probe:async()=>({status:'playable',note:''})});w.start();
 try{
  const run=async(videos:number)=>{const job=await store.createJob(u,pid,{mode:'discovery',source:'fixture',videos,images:0});for(let i=0;i<400;i++){const j=await store.job(u,job.id);if(j.finished_at)return j;await new Promise(r=>setTimeout(r,15));}throw Error('timeout');};
  assert.equal((await run(5)).status,'completed');const searches=a.calls.filter(c=>c.startsWith('search'));assert(searches.length>1);assert.equal(new Set(searches).size,searches.length);
  a.calls.length=0;assert.equal((await run(3)).status,'completed');assert.equal(a.calls.filter(c=>c.startsWith('search')).length,1,'a reached target asks nothing more');
 }finally{await w.stop();}
});
test('European thousands and the new marketplaces are read correctly',()=>{assert.equal(parseRatingsCount('1.234'),1234);assert.equal(parseRatingsCount('12.345.678'),12345678);assert.equal(parseRatingsCount('1.2K'),1200);for(const m of ['amazon.it','amazon.es','amazon.co.jp'] as const)assert.equal(interpretInput({name:`https://www.${m}/dp/B0TEST0001`,marketplace:'amazon.com'}).marketplace,m);});
