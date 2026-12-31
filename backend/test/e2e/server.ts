/** The real API, queue and worker with a controlled source, for acceptance tests. E2E_SOURCE=direct uses the production default (Blocked). */
import {buildApp} from '../../src/index.ts';
import {createAuth} from '../../src/auth.ts';
import {openDb} from '../../src/db/index.ts';
import {Worker} from '../../src/jobs/worker.ts';
import {DirectAmazonAdapter} from '../../src/sources/adapter.ts';
import {FixtureAdapter,asinOf,pagesOf,product} from '../fixture.ts';
const titles=['9 Tier Shoe Rack with Dustproof Cover','9-Tier Shoe Rack with Zipper Cover','6 Tier Shoe Rack with Cover','9 Tier Tall Shoe Rack Organizer','Double Rod Clothes Rack'];
const fixture=new FixtureAdapter(titles.map((t,i)=>({...product(i+1,t),imageUrl:`https://m.media-amazon.com/images/T/p${i+1}.jpg`})),Object.fromEntries(titles.map((_,i)=>[asinOf(i+1),pagesOf(asinOf(i+1),3,4)])));fixture.delay=700;
const adapter=process.env.E2E_SOURCE==='direct'?new DirectAmazonAdapter():fixture;
const db=await openDb(process.env.DATABASE_URL?{url:process.env.DATABASE_URL}:{dir:process.env.CREATIVE_RADAAR_DB_DIR,durable:true});const auth=createAuth();
const worker=new Worker({db,adapter,leaseMs:3000,probe:async()=>({status:'playable',note:'اختبار'})});
const app=await buildApp({auth,logging:false,studio:{db,adapter,workerActive:true}});
await app.listen({host:'127.0.0.1',port:Number(process.env.PORT)});worker.start();console.log('TOKEN '+auth.issue('session','u_e2e_owner')+' '+auth.issue('session','u_e2e_other'));
