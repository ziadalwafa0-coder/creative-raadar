import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openDb,type Db} from '../src/db/index.ts';
import {Store,type Job} from '../src/jobs/store.ts';
import {Worker,type WorkerOptions} from '../src/jobs/worker.ts';
import {AmazonPagesAdapter} from '../src/sources/amazon-pages.ts';
import {adapterFromEnv,DirectAmazonAdapter} from '../src/sources/adapter.ts';
import {openPage,readProductPage,readSavedPage,readVideoItems} from '../src/sources/product-page.ts';
import {parseRobots,robotsAllow} from '../src/sources/robots.ts';
import {interpretInput} from '../src/product/profile.ts';
import {classifyProduct} from '../src/matching/match.ts';
import {buildApp} from '../src/index.ts';
import {createAuth} from '../src/auth.ts';
import {markets,type Marketplace} from '../src/types.ts';
import {asinOf} from './fixture.ts';
import {carousel,clip,customer,productPage,rid,searchPage,writtenReview} from './amazon-html.ts';

let db:Db,store:Store;
before(async()=>{db=await openDb(process.env.TEST_DATABASE_URL?{url:process.env.TEST_DATABASE_URL}:{memory:true});store=new Store(db);});after(()=>db.close());
const A=asinOf(1),B=asinOf(2),uk='amazon.co.uk' as const;const items=(...list:unknown[])=>readVideoItems([JSON.stringify(list)],A,uk);

test('parser: only a proven customer review of this exact product counts, in HLS or MP4',()=>{
 const good=items(customer(A,1),customer(A,2,{videoURL:clip('m2','mp4.480.mp4')}),customer(A,3,{creatorType:undefined}));
 assert.deepEqual(good.videos.map(v=>v.id),[rid(1),rid(2),rid(3)]);assert.equal(good.videos[0].sourceUrl,`https://www.amazon.co.uk/gp/customer-reviews/${rid(1)}`);assert.equal(good.videos[0].title,'Review & video 1');
 for(const [why,extra]of [['seller',{creatorType:'Seller'}],['seller',{creatorType:'influencer'}],['seller',{creatorType:'brand'}],['seller',{creatorType:'Manufacturer'}],['seller',{segmentName:'From the Brand'}],
  ['otherProduct',{productAsin:B}],['otherProduct',{segmentName:'Related Products'}],['otherProduct',{segmentName:'Other products'}],['otherProduct',{segmentName:'related'}],['otherProduct',{segmentName:'Other'}],
  ['unclassified',{productAsin:''}],['unclassified',{fullReviewLink:''}],['unclassified',{fullReviewLink:'/gp/customer-reviews/'}],['unclassified',{fullReviewLink:`https://www.amazon.com/gp/customer-reviews/${rid(1)}`}],['unclassified',{creatorType:'',aciContentId:''}],['unclassified',{creatorType:'partner'}],
  ['unsafe',{videoURL:'https://evil.test/a.mp4'}],['unsafe',{videoURL:'http://m.media-amazon.com/a.mp4'}],['unsafe',{videoURL:'https://m.media-amazon.com/a.html'}],['unsafe',{videoURL:'https://m.media-amazon.com.evil.test/a.mp4'}]] as const){
  const r=items(customer(A,1,extra));assert.equal(r.videos.length,0,JSON.stringify(extra));assert.equal(r.excluded[why],1,why+JSON.stringify(extra));}
});
test('parser: broken JSON, double-encoded JSON, repeated carousels and code in the data are all handled as data',()=>{
 const one=JSON.stringify([customer(A,1)]);const r=readVideoItems(['{broken','"text"',one,one,one.replace(/"/g,'&quot;'),JSON.stringify([customer(A,1,{videoURL:clip('other')})]),'(()=>{globalThis.hacked=1})()'],A,uk);
 assert.equal(r.videos.length,1,'one review id is one result');assert.equal(r.excluded.malformed,3);assert.equal((globalThis as any).hacked,undefined);
});
test('page: entities, written reviews and photos are read, names are not, and a saved page identifies itself',()=>{
 const html=productPage(A,'Dental Night Guard',carousel([customer(A,1)])+writtenReview(1,'It leaks &amp; smells.')+writtenReview(2,'Too big for me.'));
 const p=readProductPage(openPage(html),A,uk);assert.equal(p.title,'Dental Night Guard');assert.equal(p.reviews.length,2);
 const [first]=p.reviews;assert.equal(first.videos.length,1);assert.equal(first.rating,2);assert.equal(first.title,'Leaks after a week');assert.equal(first.body,'It leaks & smells.');assert.equal(first.images[0],'https://m.media-amazon.com/images/I/photo1.jpg');
 assert(!JSON.stringify(p).includes('Private Name'));const saved=readSavedPage(html);assert.equal(saved.market,uk);assert.equal(saved.asin,A);
 assert.throws(()=>readSavedPage('<html><body>hello</body></html>'),/ليس صفحة منتج/);assert.throws(()=>readProductPage(openPage(html),B,uk),/موديلًا آخر/);
});
test('page: a video inside a written review needs that review to name this product (from Adapter V2)',()=>{
 const card=(n:number,attrs:string,media:string)=>`<div data-hook="review" id="${rid(n)}" ${attrs}>${media}</div>`;const mine=`data-reviewed-asin="${A}"`;
 const read=(body:string)=>{const p=readProductPage(openPage(productPage(A,'Dental Night Guard',body)),A,uk);return {urls:p.reviews.filter(r=>r.asin===A).flatMap(r=>r.videos.map(v=>v.url)),excluded:p.excluded};};
 for(const media of [`<div data-video-url="${clip('v','mp4')}"></div>`,`<video src="${clip('v','mp4')}"></video>`,`<video><source src="${clip('v')}"></video>`,`<input class="video-url" value="${clip('v','mp4')}">`])assert.equal(read(card(1,mine,media)).urls.length,1,media);
 const strip=`<a data-hook="format-strip" href="/x/product-reviews/${A}/ref=y">Colour</a>`;const video=`<video src="${clip('v','mp4')}"></video>`;assert.equal(read(card(1,'',strip+video)).urls.length,1);
 const unproven=read(card(1,'',video));assert.deepEqual(unproven.urls,[]);assert.equal(unproven.excluded.unclassified,1);
 assert.deepEqual(read(card(1,`data-reviewed-asin="${B}"`,video)).urls,[]);assert.deepEqual(read(card(1,mine,'')+video).urls,[],'a video outside the review is not its video');
 assert.deepEqual(read(card(1,mine,`<div data-reviewid="${rid(2)}">${video}</div>`)).urls,[]);assert.equal(read(card(1,mine,'<video src="https://evil.test/a.mp4"></video>')).excluded.unsafe,1);
 assert.deepEqual(read(carousel([customer(A,1)])+card(1,mine,video)).urls,[clip('c1')],'the same review in both places is one video');
});
test('page: review photos in the newer thumbnail buttons are read once each (from Adapter V2)',()=>{
 const tile=(n:number,photo:string)=>`<button data-mix-operations="SingleReviewMediaImageThumbnailClickHandler" data-reviewid="${rid(n)}"><img src="https://m.media-amazon.com/images/I/${photo}.jpg"></button>`;
 const p=readProductPage(openPage(productPage(A,'Night Guard',`<div data-hook="review" id="${rid(1)}">${tile(1,'a._SY50_')}${tile(1,'a._SY80_')}${tile(2,'b._SY50_')}</div>`)),A,uk);
 assert.deepEqual(p.reviews[0].images,['https://m.media-amazon.com/images/I/a.jpg']);
});
test('page: challenge, sign-in and error pages are blocks, never "no videos"',()=>{
 const code=(html:string)=>{try{openPage(html);return 'ok';}catch(e:any){return e.code;}};
 assert.equal(code('<body><form action="/errors/validateCaptcha"></form></body>'),'CAPTCHA');assert.equal(code('<body>Click the button below to continue shopping</body>'),'CAPTCHA');
 assert.equal(code('<body><form name="signIn"></form></body>'),'LOGIN_WALL');assert.equal(code('<title>Amazon Sign-In</title><form action="/ap/signin"></form>'),'LOGIN_WALL');assert.equal(code(productPage(A,'Fine','<form action="/ap/signin"></form>')),'ok','a sign-in link in a real page is not a wall');assert.equal(code('<title>Sorry! Something went wrong!</title><body></body>'),'BLOCKED');assert.equal(code(productPage(A,'Fine')),'ok');
});
test('robots.txt: own group first, longest rule wins, wildcards and crawl delay',()=>{
 const text='User-agent: *\nDisallow: /gp/\nAllow: /gp/product$\nDisallow: /*?secret=\nCrawl-delay: 7\n\nUser-agent: OtherBot\nUser-agent: CreativeRadaar\nDisallow: /s\nAllow: /shop # note\n';
 const any=parseRobots(text,'nobody');assert.equal(robotsAllow(any,'/dp/X'),true);assert.equal(robotsAllow(any,'/gp/video'),false);assert.equal(robotsAllow(any,'/gp/product'),true);assert.equal(robotsAllow(any,'/a?secret=1'),false);assert.equal(any.delayMs,7000);
 const mine=parseRobots(text,'CreativeRadaar');assert.equal(robotsAllow(mine,'/s?k=x'),false);assert.equal(robotsAllow(mine,'/shop'),true);assert.equal(robotsAllow(mine,'/gp/video'),true);
});

type Reply=string|{status:number;location?:string;body?:string};
class Web {
 seen:{url:string;headers:any}[]=[];constructor(public pages:Record<string,Reply>){}
 fetch=(async(url:string,init:any)=>{this.seen.push({url,headers:init.headers});const u=new URL(url);const r=this.pages[u.hostname.slice(4)+u.pathname+u.search]??this.pages[u.pathname+u.search]??(u.pathname==='/robots.txt'?'User-agent: *\nDisallow: /gp/':{status:404});
  const o=typeof r==='string'?{status:200,body:r}:r;return new Response(o.body??'',{status:o.status,headers:{'content-type':'text/html',...(o.location?{location:o.location}:{})}});}) as any;
 opened=()=>this.seen.map(s=>new URL(s.url)).filter(u=>u.pathname!=='/robots.txt').map(u=>u.hostname.slice(11)+u.pathname);
}
const quick=(web:Web,extra:Partial<WorkerOptions>={})=>new Worker({db,adapter:new AmazonPagesAdapter({fetcher:web.fetch,gapMs:0}),pollMs:15,leaseMs:400,retryMs:20,cooldownMs:1,probe:async()=>({status:'playable',note:'',http:200,type:'application/x-mpegURL'}),...extra});
async function setup(name:string,marketplace:Marketplace=uk,reference?:string){const user='u_'+randomUUID().slice(0,12);await store.ensureUser(user);const project=await store.createProject(user,name);const input={name,marketplace,reference};await store.setProduct(user,project.id,input,interpretInput(input));return {user,project};}
const begin=(s:any,mode:'exact'|'discovery',videos:number,input:object={})=>store.createJob(s.user,s.project.id,{mode,source:'amazon-pages',videos,images:0,input});
async function finish(s:any,job:Job,worker:Worker,ok=(j:Job)=>Boolean(j.finished_at)){worker.start();try{const end=Date.now()+8000;for(;;){const j=await store.job(s.user,job.id);if(ok(j))return j;if(Date.now()>end)throw Error(`timeout ${j.status} ${j.reason}`);await new Promise(r=>setTimeout(r,15));}}finally{await worker.stop();}}
const media=(id:string)=>db.query('select * from media_references where job_id=$1 order by created_at',[id]);const attempts=(id:string)=>db.query('select operation,outcome,marketplace from source_attempts where job_id=$1 order by id',[id]);

test('exact page: one plain request under its own name, verified reviews only, and no_media is not blocked',async()=>{
 const web=new Web({['/dp/'+A]:productPage(A,'Dental Night Guard',carousel([customer(A,1),customer(A,2),customer(A,3,{creatorType:'Seller'}),customer(A,4,{fullReviewLink:''})])),['/dp/'+B]:productPage(B,'Dental Night Guard')});
 const s=await setup('Night Guard',uk,A);const end=await finish(s,await begin(s,'exact',10),quick(web));assert.equal(end.status,'partial');assert.equal(end.progress.unclassified,1);
 const rows=await media(end.id);assert.deepEqual(rows.map(m=>[m.review_id,m.match_class,m.http_status]),[[rid(1),'exact',200],[rid(2),'exact',200]]);
 assert.deepEqual(web.opened(),['co.uk/dp/'+A]);assert.match(web.seen[0].headers['User-Agent'],/^CreativeRadaar\/1\.0$/);assert(web.seen.every(r=>!r.headers.Cookie));
 const t=await setup('Night Guard',uk,B);const none=await finish(t,await begin(t,'exact',10),quick(web));assert.equal(none.reason_code,'NO_MEDIA');assert.notEqual(none.status,'blocked');assert.equal((await attempts(none.id)).at(-1)!.outcome,'no_media');
});
test('every refusal stops at once, is stored as blocked and is not retried',async()=>{
 for(const [reply,code]of [[{status:403},'BLOCKED'],[{status:503},'BLOCKED'],[{status:429},'RATE_LIMITED'],[{status:401},'LOGIN_WALL'],[{status:302,location:'/ap/signin'},'LOGIN_WALL'],[{status:302,location:'https://evil.test/'},'BLOCKED'],['<body>Robot Check</body>','CAPTCHA']] as [Reply,string][]){
  const web=new Web({['/dp/'+A]:reply});const s=await setup('Night Guard',uk,A);const end=await finish(s,await begin(s,'exact',5),quick(web));
  assert.equal(end.status,'blocked',code);assert.equal(end.reason_code,code);assert.equal(web.opened().length,1,'never retried');assert.equal((await attempts(end.id)).at(-1)!.outcome,code.toLowerCase());
 }
});
test('robots.txt is obeyed: a disallowed marketplace is never opened, and an unreadable one is treated as closed',async()=>{
 const web=new Web({'amazon.co.uk/robots.txt':'User-agent: *\nDisallow: /dp/','amazon.fr/robots.txt':{status:500},'amazon.ca/s?k=Night+Guard':searchPage([[A,'Dental Night Guard']]),'amazon.ca/dp/B0TEST0001':productPage(A,'Dental Night Guard',carousel([customer(A,1)]))});
 const s=await setup('Night Guard',uk,A);const end=await finish(s,await begin(s,'exact',5),quick(web));assert.equal(end.status,'blocked');assert.equal(end.reason_code,'ROBOTS');assert.deepEqual(web.opened(),[]);
 const t=await setup('Night Guard',uk);const mixed=await finish(t,await begin(t,'discovery',1,{markets:[uk,'amazon.ca'],matchLevel:'similar'}),quick(web));assert.equal(mixed.status,'completed');assert(web.opened().every(u=>u.startsWith('ca/')));
 const f=await setup('Night Guard','amazon.fr',A);assert.equal((await finish(f,await begin(f,'exact',5),quick(web))).reason_code,'ROBOTS');assert(!web.opened().some(u=>u.startsWith('fr/')));
});
const shop=(host:string,asin:string,ids:number[],title='Dental Night Guard')=>({[`${host}/s?k=Night+Guard`]:searchPage([[asin,title]]),[`${host}/dp/${asin}`]:productPage(asin,title,carousel(ids.map(n=>customer(asin,n))),'www.'+host)});
test('several marketplaces: the same review or file is counted once, and a second search never repeats the first',async()=>{
 const web=new Web({...shop('amazon.co.uk',A,[1,2]),...shop('amazon.ca',B,[2,3]),['amazon.ca/dp/'+B]:productPage(B,'Dental Night Guard',carousel([customer(B,2),customer(B,3),customer(B,9,{videoURL:clip('c1')})]),'www.amazon.ca')});
 const s=await setup('Night Guard');const input={markets:[uk,'amazon.ca'],matchLevel:'similar'};const end=await finish(s,await begin(s,'discovery',30,input),quick(web));
 assert.equal(end.status,'partial');assert.match(end.reason!,/3 فيديو من 30/);const rows=await media(end.id);assert.deepEqual(rows.map(m=>m.review_id).sort(),[rid(1),rid(2),rid(3)]);assert.equal(end.progress.duplicates,2);assert.deepEqual([...new Set(rows.map(m=>m.marketplace))].sort(),['amazon.ca','amazon.co.uk']);
 web.pages['amazon.ca/s?k=Night+Guard']=searchPage([[B,'Dental Night Guard'],[asinOf(3),'Dental Night Guard Slim']]);web.pages['amazon.ca/dp/'+asinOf(3)]=productPage(asinOf(3),'Dental Night Guard Slim',carousel([customer(asinOf(3),1),customer(asinOf(3),5)]));
 const before=web.opened().length;const more=await finish(s,await begin(s,'discovery',30,{...input,skipSeen:true}),quick(web));assert.deepEqual((await media(more.id)).map(m=>m.review_id),[rid(5)]);assert(!web.opened().slice(before).some(u=>u.endsWith('/dp/'+A)||u.endsWith('/dp/'+B)),'known products are not opened again');
});
test('a store that refused is left alone when the search is continued, and the other chosen stores are searched',async()=>{
 const web=new Web({...shop('amazon.co.uk',A,[1,2]),'amazon.com/s?k=Night+Guard':{status:503}});const s=await setup('Night Guard','amazon.com');const logged:any[]=[];
 const make=()=>quick(web,{cooldownMs:60000,log:(level,event,data)=>logged.push({level,event,...data})});
 const first=await finish(s,await begin(s,'discovery',2,{markets:['amazon.com',uk],matchLevel:'similar'}),make());assert.equal(first.status,'blocked');assert.match(first.reason!,/503/);assert.deepEqual(web.opened(),['com/s']);
 assert(logged.some(l=>l.event==='source request failed'&&l.market==='amazon.com'&&l.operation==='search'&&/503/.test(l.reason)),'the log says who refused and how');
 await store.resume(s.user,first.id);const end=await finish(s,first,make());assert.equal(end.status,'completed');assert.equal(web.opened().filter(u=>u.startsWith('com/')).length,1,'not asked again');
 await db.query(`delete from source_state where source='amazon-pages'`);
});
test('once its rest is over, a store that refused before is asked after the others',async()=>{
 const web=new Web({...shop('amazon.co.uk',A,[1,2]),'amazon.com/s?k=Night+Guard':{status:503}});const s=await setup('Night Guard','amazon.com');
 await db.query(`insert into source_state(source,marketplace,blocked_until,code,reason) values('amazon-pages','amazon.com',now()-interval '1 minute','BLOCKED','503')`);
 const end=await finish(s,await begin(s,'discovery',9,{markets:['amazon.com',uk],matchLevel:'similar'}),quick(web,{cooldownMs:60000}));
 assert(web.opened().some(u=>u.startsWith('co.uk/s')));assert(web.opened().findIndex(u=>u.startsWith('co.uk/s'))<web.opened().findIndex(u=>u.startsWith('com/s')));assert.equal(end.status,'blocked');
 await store.resume(s.user,end.id);await finish(s,end,quick(web,{cooldownMs:60000}));assert.equal((await media(end.id)).length,2);
 await db.query(`delete from source_state where source='amazon-pages'`);
});
test('match levels: exact needs explicit proof, near excludes look-alikes, similar includes them with their real class',async()=>{
 const web=new Web({...shop('amazon.co.uk',A,[1]),'amazon.co.uk/s?k=Night+Guard':searchPage([[A,'White Night Guard'],[B,'Blue Night Guard'],[asinOf(3),'Boxing Mouth Guard'],[asinOf(4),'Shoe Rack']]),['amazon.co.uk/dp/'+A]:productPage(A,'White Night Guard',carousel([customer(A,1)])),['amazon.co.uk/dp/'+B]:productPage(B,'Blue Night Guard',carousel([customer(B,2)]))});
 const count=async(matchLevel:string,color='white')=>{const s=await setup('Night Guard');const input={name:'Night Guard',marketplace:uk,attributes:{color}};await store.setProduct(s.user,s.project.id,input,interpretInput(input));const e=await finish(s,await begin(s,'discovery',9,{matchLevel}),quick(web));return (await media(e.id)).map(m=>m.match_class).sort();};
 assert.deepEqual(await count('exact'),[]);assert.deepEqual(await count('near'),['close']);assert.deepEqual(await count('similar'),['close','related']);
 assert.equal(classifyProduct(interpretInput({name:'طلمبة نقل سوائل بالبطارية',marketplace:uk}).profile,'Battery Operated Liquid Transfer Pump').class,'close');
});
test('photo similarity orders candidates but never improves their class',()=>{
 const p=interpretInput({name:'Night Guard',marketplace:uk,attributes:{model:'NG-20'}},true).profile;const look=(similarity:number)=>classifyProduct(p,'Night Guard',{verdict:'inconclusive',note:'',similarity});
 assert(look(0.9).score>look(0.4).score);assert.equal(look(1).class,'unverified');
});
test('a killed worker resumes a page-based job from its checkpoint without repeats',async()=>{
 const asins=[1,2,3,4].map(asinOf);const web=new Web({'amazon.co.uk/s?k=Night+Guard':searchPage(asins.map(a=>[a,'Dental Night Guard'])),...Object.fromEntries(asins.map((a,i)=>['amazon.co.uk/dp/'+a,productPage(a,'Dental Night Guard',carousel([customer(a,i*2+1),customer(a,i*2+2)]))]))});
 const slow=(async(u:any,i:any)=>{await new Promise(r=>setTimeout(r,40));return web.fetch(u,i);}) as any;const make=()=>quick(web,{adapter:new AmazonPagesAdapter({fetcher:slow,gapMs:0})});
 const s=await setup('Night Guard');const job=await begin(s,'discovery',8);await finish(s,job,make(),j=>(j.progress.videos||0)>=4);
 await db.query(`update jobs set status='collecting',lease_token=$2,lease_expires_at=now()+interval '200 milliseconds' where id=$1`,[job.id,randomUUID()]);
 const end=await finish(s,job,make());assert.equal(end.status,'completed');assert.equal(end.crashes,1);const rows=await media(job.id);assert.equal(rows.length,8);assert.equal(new Set(rows.map(m=>m.review_id)).size,8);
 assert.equal(web.opened().filter(u=>u.endsWith('/s')).length,1);assert(web.opened().length<=6,'only the interrupted page may repeat');
});
test('HTTP: saved page to results to CSV and HTML, without names, and the default source stays closed',async()=>{
 const closed=adapterFromEnv({});await db.query(`delete from settings where key='collection'`);await closed.refresh!(db);assert.equal(closed.status('amazon.com').state,'blocked');assert(adapterFromEnv({STUDIO_SOURCE:'off'}) instanceof DirectAmazonAdapter);assert(adapterFromEnv({STUDIO_SOURCE:'amazon-pages'}) instanceof AmazonPagesAdapter);
 const auth=createAuth();const app=await buildApp({auth,logging:false,studio:{db,adapter:new DirectAmazonAdapter()}});const s=await setup('Night Guard');const h={authorization:`Bearer ${auth.issue('session',s.user)}`};
 try{
  const html=productPage(A,'Dental "Night" Guard <b>',carousel([customer(A,1),customer(A,2,{creatorType:'seller'})])+writtenReview(7,'=HYPERLINK bad'));
  const read=await app.inject({method:'POST',url:'/api/studio/read-page',headers:{...h,'content-type':'text/html'},payload:html});assert.equal(read.statusCode,200);const page=read.json();assert.equal(page.market,uk);assert.equal(page.items.length,2);assert.equal(page.excluded.seller,1);
  assert.equal((await app.inject({method:'POST',url:'/api/studio/read-page',headers:{...h,'content-type':'text/html'},payload:'<body>Robot Check</body>'})).statusCode,422);assert.equal((await app.inject({method:'POST',url:'/api/studio/read-page',headers:{'content-type':'text/html'},payload:html})).statusCode,401);
  const made=await app.inject({method:'POST',url:`/api/studio/projects/${s.project.id}/import`,headers:h,payload:{items:page.items,marketplace:page.market,confirmRights:true}});assert.equal(made.statusCode,202,made.body);
  const end=await finish(s,made.json(),quick(new Web({}),{adapter:new DirectAmazonAdapter()}));assert.equal(end.status,'completed');
  const get=(q:string)=>app.inject({url:`/api/studio/jobs/${end.id}/export?format=${q}`,headers:h});const csv=await get('csv'),out=await get('html');assert.equal(csv.statusCode,200);assert(csv.body.includes(rid(1)));assert(out.body.includes(`/gp/customer-reviews/${rid(1)}`)&&!out.body.includes('<b>'));for(const f of [csv.body,out.body,read.body])assert(!f.includes('Private Name'));
  for(const bad of [{markets:['amazon.xx']},{markets:[]},{matchLevel:'any'}])assert.equal((await app.inject({method:'POST',url:`/api/studio/projects/${s.project.id}/jobs`,headers:h,payload:{mode:'discovery',videos:3,...bad}})).statusCode,400);
 }finally{await app.close();}
});
test('every supported marketplace has a host, and its product links are understood',()=>{for(const m of Object.keys(markets) as Marketplace[])assert.equal(interpretInput({name:`https://www.${m}/x/dp/${A}`,marketplace:'amazon.com'}).marketplace,m);});
