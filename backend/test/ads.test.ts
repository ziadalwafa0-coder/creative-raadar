import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDb,type Db} from '../src/db/index.ts';
import {Store} from '../src/jobs/store.ts';
import {Worker} from '../src/jobs/worker.ts';
import {interpretInput} from '../src/product/profile.ts';
import {buildApp} from '../src/index.ts';
import {createAuth} from '../src/auth.ts';
import {presign} from '../src/ads/storage.ts';
import {writeScripts} from '../src/ads/scripts.ts';
import {familyLines,lines} from '../src/ads/copy.ts';
import {problems} from '../src/ads/schema.ts';
import {themes} from '../src/insights/themes.ts';
import {parseImport} from '../src/sources/adapter.ts';
import {FixtureAdapter,asinOf,product,review} from './fixture.ts';

const token='render-secret-for-tests-0123456789abcdef';
let db:Db,store:Store,app:Awaited<ReturnType<typeof buildApp>>,auth:ReturnType<typeof createAuth>,dir:string;const opened:string[]=[];let woke=0;
const open=(async(url:string)=>{opened.push(url);const hls=url.endsWith('.m3u8');return {response:new Response(hls?'#EXTM3U\n#EXTINF:2,\nseg1.ts\n':Buffer.from('....ftypisom'),{status:200,headers:{'content-type':hls?'application/vnd.apple.mpegurl':'video/mp4'}}),close:async()=>{}};}) as any;
before(async()=>{db=await openDb(process.env.TEST_DATABASE_URL?{url:process.env.TEST_DATABASE_URL}:{memory:true});store=new Store(db);auth=createAuth();dir=fs.mkdtempSync(path.join(os.tmpdir(),'ads-'));
 app=await buildApp({logging:false,auth,studio:{db,adapter:new FixtureAdapter()},ads:{storage:{kind:'disk',dir},token,open,wake:()=>{woke++;}}});});
after(async()=>{await app.close();await db.close();fs.rmSync(dir,{recursive:true,force:true});});

const body=(n:number)=>['Loud teeth grinding noise kept my wife awake, now it is quiet and we both sleep.','It is comfortable and soft after two nights.','Easy to use and easy to clean in the morning.','Perfect size, fits great after the boil step.','Still works, durable and thick.'][n%5];
/** A video search, then the reviews RevuPulse exported, the way the owner brings them in. */
async function searched(reviews=true){
 const user='u_'+randomUUID().slice(0,12);await store.ensureUser(user);const project=await store.createProject(user,'واقي أسنان ليلي');const input={name:'واقي أسنان ليلي',marketplace:'amazon.com' as const};await store.setProduct(user,project.id,input,interpretInput(input));
 const a=new FixtureAdapter([product(1,'Dental Night Guard for Teeth Grinding')],{[asinOf(1)]:[{unattributed:0,reviews:[...Array.from({length:10},(_,i)=>review(asinOf(1),i,{rating:5,title:'Night guard',body:body(i),images:[],...(i===9?{videos:[{url:`https://m.media-amazon.com/images/T/${randomUUID()}.m3u8`}]}:{})})),review(asinOf(1),90,{rating:1,title:'Written only',body:'Loud noise all night',images:[],videos:[]})]}]});
 const job=await store.createJob(user,project.id,{mode:'discovery',source:'fixture',videos:10,images:0});const worker=new Worker({db,adapter:a,pollMs:15,leaseMs:400,retryMs:20,probe:async()=>({status:'playable',note:''})});worker.start();
 const finished=async(id:string)=>{const end=Date.now()+8000;while(!(await store.job(user,id)).finished_at){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,15));}};
 try{await finished(job.id);if(reviews){
  // Same row shape as RevuPulse's script file, including the facts it leaves null.
  const {items,errors}=parseImport(Array.from({length:10},(_,i)=>({asin:asinOf(1),marketplace:'amazon.com',productTitle:null,reviewId:'RWRITTEN'+String(i).padStart(5,'0'),reviewerKey:null,title:'Night guard',body:body(i),rating:5,date:null,country:null,verifiedPurchase:null,sourceUrl:null,textKind:'full',quoteGaps:[]})),'amazon.com');assert.deepEqual(errors,[]);
  await finished((await store.createJob(user,project.id,{mode:'import',source:'import',videos:0,images:0,marketplace:'amazon.com',input:{items}})).id);
 }}finally{await worker.stop();}
 const session=auth.issue('session',user);const call=async(method:string,url:string,payload?:any)=>{const r=await app.inject({method:method as any,url:'/api/studio'+url,headers:{authorization:'Bearer '+session},payload});return {status:r.statusCode,body:r.json()};};
 return {user,project,call};
}
const render=(method:string,url:string,payload?:any,lease?:string,extra:any={})=>app.inject({method:method as any,url:'/api/render'+url,headers:{authorization:'Bearer '+token,...(lease?{'x-lease':lease}:{}),...extra},payload});
const grant={givenBy:'صاحب الفيديو',proof:'رسالة موافقة'};

test('every topic has spoken lines, and the written scripts pass their own copy rules',()=>{
 for(const t of themes.filter(t=>!t.operational))assert(lines[t.id],t.id);
 const angle=(key:string,i:number):any=>({key,title:'ميزة: '+key,persona:'',hooks:['أ','ب','ج'].map(x=>x+i),hook:'أ',doubt:'تردد',check:'راجع'});const profile:any=interpretInput({name:'واقي أسنان ليلي',marketplace:'amazon.com'}).profile;
 for(const family of [undefined,...Object.keys(familyLines)])for(const t of Object.keys(lines)){const scripts=writeScripts({...profile,family},[angle(t,1)]);assert.equal(scripts.length,5);assert.equal(new Set(scripts.map(s=>s.id)).size,5);assert.deepEqual(problems({id:'x',name:'x',facts:[],image:{rights:'placeholder'},basis:{kind:'reviews',note:''},scripts}),[]);assert(scripts.every(s=>s.scenes.filter(x=>x.reveal).length===1&&!/[[\]{}]/.test(JSON.stringify(s.scenes.map(x=>x.voice+x.text)).slice(1,-1))));}
 const five=writeScripts(profile,['noise','comfort','size','ease','durability'].map(angle));assert.equal(new Set(five.map(s=>s.scenes[0].voice)).size,5);assert.equal(writeScripts(profile,[]).length,0);
});
test('a video search keeps no written reviews and writes no scripts; those wait for the imported reviews',async()=>{
 const s=await searched(false);const r=await s.call('POST',`/projects/${s.project.id}/ads`);assert.equal(r.status,409);assert.equal(r.body.code,'NO_ANGLES');assert.match(r.body.error,/ريفيوهات/);
 const kept=await db.query('select title from reviews where project_id=$1',[s.project.id]);assert.equal(kept.length,10);assert(kept.every(k=>k.title!=='Written only'));
});
test('from reviews to a finished ad: nothing is opened before permission, and only permitted videos after it',async()=>{
 const s=await searched();let r=await s.call('POST',`/projects/${s.project.id}/ads`);assert.equal(r.status,200);const set=r.body.set;assert.equal(set.scripts.length,5);assert.equal(r.body.videos,10);assert.equal(set.scripts[0].based.on,'pain');assert(set.scripts.every((x:any)=>x.based.buyers>0&&x.based.quotes.length&&x.based.quotes.every((q:any)=>[0,1,2,3,4].some(n=>q.quote==='Night guard. '+body(n))&&q.url)),'every script shows the real lines behind it');assert(r.body.clips.every((c:any)=>c.permission===null),'no video starts permitted');assert(r.body.clips[0].for.length);
 r=await s.call('POST',`/ads/${set.id}/renders`);assert.equal(r.status,409);assert.equal(r.body.code,'NO_PERMITTED_CLIP');
 const all=(await s.call('GET',`/projects/${s.project.id}/ads`)).body.clips;const hls=all.find((c:any)=>c.type==='hls'),chosen=[all.find((c:any)=>c.type==='mp4'),hls].map((c:any)=>c.id);
 assert.equal((await s.call('POST',`/projects/${s.project.id}/permissions`,{media:chosen,givenBy:'هو',proof:''})).status,400,'a tick alone is not a record');
 r=await s.call('POST',`/projects/${s.project.id}/permissions`,{media:chosen,...grant});assert.equal(r.body.clips.filter((c:any)=>c.permission).length,2);
 r=await s.call('POST',`/ads/${set.id}/renders`,{scripts:[set.scripts[0].id]});assert.equal(r.status,200);assert.equal(r.body.renders[0].status,'queued');assert.equal(woke,1);assert.equal(opened.length,0);
 await s.call('POST',`/ads/${set.id}/renders`,{scripts:[set.scripts[0].id]});assert.equal((await db.query('select 1 from ad_renders where set_id=$1',[set.id])).length,1,'a second tap adds nothing');

 const claim=(await render('POST','/claim')).json();assert.equal(claim.product.scripts.length,1);assert.deepEqual(problems(claim.product),[]);assert(claim.product.scripts[0].scenes.every((x:any)=>x.shots.length));
 const ids=claim.product.footage.map((c:any)=>c.id);assert(ids.every((i:string)=>chosen.includes(i)));assert(claim.product.footage.every((c:any)=>c.rights==='permitted'&&c.permission.from===grant.givenBy&&c.proof===grant.proof));
 assert.equal((await render('POST','/claim')).statusCode,204,'one renderer holds it');
 const mp4=ids.find((i:string)=>i!==hls.id)||ids[0];assert.equal((await render('GET',`/${claim.id}/clips/${mp4}`,undefined,claim.lease)).statusCode,200);assert.equal((await render('GET',`/${claim.id}/clips/${all.find((c:any)=>!chosen.includes(c.id)).id}`,undefined,claim.lease)).statusCode,404);
 if(ids.includes(hls.id)){const list=(await render('GET',`/${claim.id}/clips/${hls.id}`,undefined,claim.lease)).body;const piece=list.split('\n').find(l=>l.startsWith('/api/render/source'))!;assert.equal((await app.inject(piece)).statusCode,200);assert.equal((await app.inject(piece.replace('seg1','seg2'))).statusCode,403,'links cannot be altered');}
 assert.equal((await render('POST',`/${claim.id}/upload`,{},claim.lease)).json().own,true);assert.equal((await render('PUT',`/${claim.id}/file`,Buffer.from('0123456789'),claim.lease,{'content-type':'video/mp4'})).json().size,10);
 assert.equal((await render('POST',`/${claim.id}/finish`,{quality:{seconds:20,issues:[]}},claim.lease)).statusCode,200);
 const done=(await s.call('GET',`/projects/${s.project.id}/ads`)).body.renders[0];assert.equal(done.status,'done');assert.equal(done.revoked,false);
 const {url}=(await s.call('GET',`/renders/${done.id}/file`)).body;const part=await app.inject({url,headers:{range:'bytes=2-4'}});assert.equal(part.statusCode,206);assert.equal(part.body,'234');assert.equal(part.headers['content-range'],'bytes 2-4/10');assert.equal((await app.inject({url:url.replace(done.id,randomUUID())})).statusCode,403);
 // A new version replaces the stored file of the old one.
 await s.call('POST',`/ads/${set.id}/renders`,{scripts:[set.scripts[0].id]});const again=(await render('POST','/claim')).json();await render('PUT',`/${again.id}/file`,Buffer.from('new'),again.lease,{'content-type':'video/mp4'});await render('POST',`/${again.id}/finish`,{},again.lease);assert.equal(fs.readdirSync(dir).length,1);
 // Withdrawing permission withdraws the ad made with it.
 const perm=(await s.call('GET',`/projects/${s.project.id}/ads`)).body.clips.find((c:any)=>again.product.footage[0].id===c.id).permission.id;r=await s.call('DELETE',`/permissions/${perm}`);assert.equal(r.body.renders[0].revoked,true);assert.equal((await s.call('GET',`/renders/${again.id}/file`)).body.code,'PERMISSION_REVOKED');
 await store.updateProject(s.user,s.project.id,{archived:true});assert.equal((await s.call('DELETE',`/projects/${s.project.id}`)).status,200);assert.equal(fs.readdirSync(dir).length,0);assert.equal((await db.query('select 1 from ad_renders where project_id=$1',[s.project.id])).length,0);
});
test('reviews pasted on the ads page join those already there and become the scripts; the videos stay',async()=>{
 const s=await searched(false);const url=`/projects/${s.project.id}/reviews`;const link=`https://www.amazon.com/Night-Guard/dp/${asinOf(1)}?ref=x`;
 const pasted=(from:number,to:number)=>Array.from({length:to-from},(_,i)=>i+from).map(n=>`Buyer ${n}\n5.0 out of 5 stars Night guard ${n}\nReviewed in the United States on December ${n+1}, 2026\nVerified Purchase\n${body(n)}\nHelpful\nReport`).join('\n');
 const add=(payload:any)=>s.call('POST',url,{confirmRights:true,requestId:randomUUID(),...payload});
 assert.equal((await add({text:pasted(0,2),url:link,confirmRights:false})).status,400);assert.equal((await add({text:pasted(0,2)})).body.code,'WRONG_PRODUCT','no link and no known product');
 assert.equal((await add({text:pasted(0,2),url:'https://a.co/d/abc'})).body.code,'SHORT_LINK');assert.equal((await add({text:'كلام من غير تاريخ',url:link})).body.code,'NO_REVIEWS');assert.equal((await add({text:pasted(0,2),url:`https://www.amazon.in/dp/${asinOf(1)}`})).body.code,'MARKET');
 const first={text:pasted(0,6),url:link,requestId:randomUUID()};let r=await add(first);assert.deepEqual([r.status,r.body.added,r.body.total],[202,6,6]);assert.equal((await add(first)).body.jobId,r.body.jobId,'a second tap adds nothing');
 const worker=new Worker({db,adapter:new FixtureAdapter(),pollMs:15,leaseMs:400,retryMs:20});worker.start();
 const settled=async()=>{const end=Date.now()+8000;for(;;){const v=(await s.call('GET',`/projects/${s.project.id}/ads`)).body;if(!v.reviews.reading)return v;if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,15));}};
 try{assert.equal((await settled()).reviews.count,6);r=await add({text:pasted(4,10),url:link});assert.deepEqual([r.body.added,r.body.total],[4,10],'the two it already had are not added twice');const v=await settled();assert.equal(v.reviews.count,10);assert.equal(v.videos,10);
  assert.equal((await add({text:pasted(0,2),url:`https://www.amazon.eg/dp/${asinOf(1)}`})).body.code,'OTHER_MARKET');}finally{await worker.stop();}
 const set=(await s.call('POST',`/projects/${s.project.id}/ads`)).body.set;assert.equal(set.scripts.length,5);assert(set.scripts.every((x:any)=>x.based.quotes.every((q:any)=>/^Night guard \d\. /.test(q.quote))));
 const other=await searched(false);assert.equal((await other.call('POST',url,{text:pasted(0,2),url:link,confirmRights:true})).status,404);
});
test('permission withdrawn mid-render stops the source and the upload; a dead renderer is replaced, then given up on',async()=>{
 const s=await searched();const set=(await s.call('POST',`/projects/${s.project.id}/ads`)).body;const clip=set.clips[0].id;const p=(await s.call('POST',`/projects/${s.project.id}/permissions`,{media:[clip],...grant})).body.clips.find((c:any)=>c.permission).permission.id;
 await s.call('POST',`/ads/${set.set.id}/renders`,{scripts:[set.set.scripts[1].id]});const c=(await render('POST','/claim')).json();const before=opened.length;
 await s.call('DELETE',`/permissions/${p}`);assert.equal((await render('GET',`/${c.id}/clips/${clip}`,undefined,c.lease)).statusCode,409);assert.equal(opened.length,before);assert.equal((await render('POST',`/${c.id}/finish`,{},c.lease)).statusCode,409);
 await s.call('POST',`/projects/${s.project.id}/permissions`,{media:[clip],...grant});await s.call('POST',`/ads/${set.set.id}/renders`,{scripts:[set.set.scripts[1].id]});
 let old='';for(let i=0;i<3;i++){const x=(await render('POST','/claim')).json();assert.equal(x.attempt,i+1);if(old)assert.equal((await render('POST',`/${x.id}/heartbeat`,{},old)).statusCode,409);old=x.lease;await db.query(`update ad_renders set lease_expires_at=now()-interval '1 second' where id=$1`,[x.id]);}
 assert.equal((await render('POST','/claim')).statusCode,204);assert.match((await s.call('GET',`/projects/${s.project.id}/ads`)).body.renders[0].error,/3 مرات/);
});
test('accounts are separate, the renderer needs its secret, and unconfirmed claims are refused in edits',async()=>{
 const a=await searched(),b=await searched();const set=(await a.call('POST',`/projects/${a.project.id}/ads`)).body;
 for(const [m,u,p]of [['GET',`/projects/${a.project.id}/ads`],['POST',`/projects/${a.project.id}/permissions`,{media:[set.clips[0].id],...grant}],['PUT',`/ads/${set.set.id}`,{name:'منتج'}],['POST',`/ads/${set.set.id}/renders`]] as const)assert.equal((await b.call(m,u,p)).status,404,u);
 assert.equal((await b.call('POST',`/projects/${b.project.id}/permissions`,{media:[set.clips[0].id],...grant})).status,404);
 await assert.rejects(db.query('insert into clip_permissions(id,user_id,project_id,media_key,source_url,given_by,proof,recorded_by) values($1,$2,$3,$4,$4,$4,$4,$4)',[randomUUID(),b.user,a.project.id,'x']));
 for(const h of ['','Bearer wrong','Bearer '+auth.issue('session',a.user)])assert.equal((await app.inject({method:'POST',url:'/api/render/claim',headers:{authorization:h}})).statusCode,401);
 const script=set.set.scripts[0];const edit=(voice:string)=>({script:{id:script.id,scenes:script.scenes.map((x:any,i:number)=>({voice:i?x.voice:voice,text:x.text}))}});
 assert.equal((await a.call('PUT',`/ads/${set.set.id}`,edit('خصم 50% النهارده'))).status,422);assert.equal((await a.call('PUT',`/ads/${set.set.id}`,edit('بيعالج الجز'))).status,422);
 const ok=await a.call('PUT',`/ads/${set.set.id}`,{...edit('السعر 250 جنيه'),facts:['السعر 250 جنيه']});assert.equal(ok.status,200);assert.equal(ok.body.set.scripts[0].title,'السعر 250 جنيه');
});
test('bucket links match the published AWS signature example',()=>{
 const url=presign({bucket:'examplebucket',endpoint:'https://s3.amazonaws.com',region:'us-east-1',accessKey:'AKIAIOSFODNN7EXAMPLE',secretKey:'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'},'GET','test.txt',86400,{},new Date('2013-05-24T00:00:00Z'));
 assert(url.endsWith('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'),url);
});
