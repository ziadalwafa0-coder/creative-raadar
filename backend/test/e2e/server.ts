/** The real API, queue and worker with a controlled source, for acceptance tests. E2E_SOURCE=direct uses the production default (Blocked). */
import {buildApp} from '../../src/index.ts';
import {createAuth} from '../../src/auth.ts';
import {bootstrapAdmin} from '../../src/accounts.ts';
import {openDb} from '../../src/db/index.ts';
import {Worker} from '../../src/jobs/worker.ts';
import {DirectAmazonAdapter} from '../../src/sources/adapter.ts';
import {AmazonPagesAdapter} from '../../src/sources/amazon-pages.ts';
import {carousel,customer,productPage,searchPage} from '../amazon-html.ts';
import {FixtureAdapter,asinOf,pagesOf,product} from '../fixture.ts';
const titles=['9 Tier Shoe Rack with Dustproof Cover','9-Tier Shoe Rack with Zipper Cover','6 Tier Shoe Rack with Cover','9 Tier Tall Shoe Rack Organizer','Double Rod Clothes Rack'];
const fixture=new FixtureAdapter(titles.map((t,i)=>({...product(i+1,t),imageUrl:`https://m.media-amazon.com/images/T/p${i+1}.jpg`})),Object.fromEntries(titles.map((_,i)=>[asinOf(i+1),pagesOf(asinOf(i+1),3,4)])));fixture.delay=700;
// The real page adapter and parser over hand-written pages: UK has 16 reviews, Canada repeats 8 of them and adds 8 new ones.
const pages=new Map<string,string>();
for(const [host,base]of [['www.amazon.co.uk',20],['www.amazon.ca',40]] as const){
 const list=Array.from({length:8},(_,i)=>asinOf(base+i));pages.set(host+'/s',searchPage(list.map((a,i)=>[a,`Dental Night Guard for Teeth Grinding ${i<3?'':'Blue'}`])));
 list.forEach((a,i)=>pages.set(`${host}/dp/${a}`,productPage(a,`Dental Night Guard for Teeth Grinding ${i<3?'':'Blue'}`,carousel([customer(a,i*2+1),base===20?customer(a,i*2+2):customer(a,100+i),customer(a,900,{creatorType:'Seller'}),customer(a,901,{fullReviewLink:''})]),host)));
}
const web=(async(url:string)=>{const u=new URL(url);await new Promise(r=>setTimeout(r,150));const body=u.pathname==='/robots.txt'?'User-agent: *\nDisallow: /gp/':u.searchParams.get('page')?'<body>No results for this</body>':pages.get(u.hostname+u.pathname);return new Response(body||'',{status:body?200:404,headers:{'content-type':'text/html'}});}) as typeof fetch;
const adapter=process.env.E2E_SOURCE==='direct'?new DirectAmazonAdapter():process.env.E2E_SOURCE==='pages'?new AmazonPagesAdapter({fetcher:web,gapMs:0}):fixture;
const db=await openDb(process.env.DATABASE_URL?{url:process.env.DATABASE_URL}:{dir:process.env.CREATIVE_RADAAR_DB_DIR,durable:true});const auth=createAuth();await bootstrapAdmin(db,'e2e-admin-code-0123456789');
const worker=new Worker({db,adapter,leaseMs:3000,probe:async()=>({status:'playable',note:'اختبار'})});
const app=await buildApp({auth,logging:false,studio:{db,adapter}});
await app.listen({host:'127.0.0.1',port:Number(process.env.PORT)});worker.start();console.log('TOKEN '+auth.issue('session','u_e2e_owner')+' '+auth.issue('session','u_e2e_other')+' '+auth.issue('session','u_admin'));
