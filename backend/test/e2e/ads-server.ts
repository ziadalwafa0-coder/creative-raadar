/** The real site and API with invented reviews and generated test pictures marked TEST. No request leaves this machine. */
import fs from 'node:fs';
import path from 'node:path';
import {Readable} from 'node:stream';
import {buildApp} from '../../src/index.ts';
import {createAuth} from '../../src/auth.ts';
import {openDb} from '../../src/db/index.ts';
import {Store} from '../../src/jobs/store.ts';
import {Worker} from '../../src/jobs/worker.ts';
import {FixtureAdapter,asinOf,product,review} from '../fixture.ts';
const clips=process.env.CLIPS!;const texts=[
 ['TEST: So loud','My husband grinding noise was so loud I could not sleep. It is quiet now.',5],['TEST: Comfortable','I was scared it would be bulky and make me gag, but it is thin and comfortable after two nights.',5],['TEST: Uncomfortable at first','Very uncomfortable and it hurts on the first night.',2],['TEST: Too big','It was too big for my mouth and does not fit without the trim step.',3],
 ['TEST: Perfect fit','Perfect size after the boil and mold step, fits great.',5],['TEST: Chewed through','I chewed through one and it broke after a month.',2],['TEST: Easy','Easy to use and easy to clean in the morning, comes with a case.',4],['TEST: Noise','The grinding is loud and wakes me up, this stopped grinding sounds.',4]] as const;
const url=(i:number)=>`https://m.media-amazon.com/images/T/test-${i}.${i===1?'m3u8':'mp4'}`;
const adapter=new FixtureAdapter([product(1,'TEST Dental Night Guard for Teeth Grinding')],{[asinOf(1)]:[{unattributed:0,reviews:texts.map(([title,body,rating],i)=>review(asinOf(1),i,{title,body,rating,images:[],videos:[{url:url(i)}]}))}]});
const open=(async(u:string)=>{const f=path.join(clips,path.basename(new URL(u).pathname));const type=f.endsWith('.m3u8')?'application/vnd.apple.mpegurl':f.endsWith('.ts')?'video/mp2t':'video/mp4';return {response:new Response(Readable.toWeb(fs.createReadStream(f)) as any,{headers:{'content-type':type,'content-length':String(fs.statSync(f).size)}}),close:async()=>{}};}) as any;
const db=await openDb({memory:true}),auth=createAuth(),store=new Store(db);await store.ensureUser('u_ads');fs.mkdirSync(process.env.ADS_DIR!,{recursive:true});
const worker=new Worker({db,adapter,probe:async()=>({status:'playable',note:'اختبار'})});
const app=await buildApp({auth,logging:false,siteDir:process.env.SITE_DIR,studio:{db,adapter},ads:{storage:{kind:'disk',dir:process.env.ADS_DIR!},token:process.env.RENDER_TOKEN,open}});
await app.listen({host:'127.0.0.1',port:Number(process.env.PORT)});worker.start();console.log('TOKEN '+auth.issue('session','u_ads'));
