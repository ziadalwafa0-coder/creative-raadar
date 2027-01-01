import {markets,SourceError,type Marketplace} from '../types.ts';
import {signalSleep} from '../utils.ts';
import type {ReviewPage,SourceAdapter,SourceProduct,SourceStatus} from './adapter.ts';
import {parseRobots,robotsAllow,type Robots} from './robots.ts';
import {openPage,readProductPage,readSearchPage,type PageRead} from './product-page.ts';

const agent='CreativeRadaar';const maxBytes=8*1024*1024;
/**
 * Reads public product and search pages the way a well-behaved bot does: under its own name, one request at a time,
 * only where robots.txt lets it, and with no cookies, proxy or browser disguise. The first refusal ends the job.
 * Off by default: Amazon's conditions of use restrict automated tools, so switching it on is the owner's decision.
 */
export class AmazonPagesAdapter implements SourceAdapter {
 readonly id='amazon-pages';readonly label='صفحات أمازون العامة';
 private robots=new Map<Marketplace,{at:number;value:Robots}>();private pages=new Map<string,{at:number;read:PageRead}>();private queue:Promise<unknown>=Promise.resolve();private next=0;
 constructor(private options:{fetcher?:typeof fetch;gapMs?:number;about?:string}={}){}
 status():SourceStatus{return {state:'ready'};}

 /** Asked once per marketplace before a job starts, so a disallowed one is skipped without opening any page. */
 async prepare(market:Marketplace,mode:'exact'|'discovery',signal:AbortSignal):Promise<SourceStatus>{
  const robots=await this.rules(market,signal);const need=mode==='exact'?['/dp/B000000000']:['/s?k=x','/dp/B000000000'];const denied=need.find(p=>!robotsAllow(robots,p));
  return denied?{state:'blocked',code:'ROBOTS',reason:`ملف robots.txt في ${market} يمنع البرامج من ${denied.startsWith('/s')?'صفحات البحث':'صفحات المنتجات'}`}:{state:'ready'};
 }
 private async rules(market:Marketplace,signal:AbortSignal):Promise<Robots>{
  const known=this.robots.get(market);if(known&&Date.now()-known.at<12*3600000)return known.value;
  const response=await this.send(`https://${markets[market].host}/robots.txt`,0,signal);
  // Only "there is no such file" means no rules. Any other failure means we do not know, so we do not enter.
  if(response.status!==200&&response.status!==404&&response.status!==410)throw refusal(response.status)||new SourceError('ROBOTS',`تعذر قراءة robots.txt في ${market} (${response.status})، فلم نفتح أي صفحة`);
  const value=parseRobots(response.status===200?response.body:'',agent);this.robots.set(market,{at:Date.now(),value});return value;
 }
 /** All marketplaces share one queue: the gap applies to the source as a whole. */
 private send(url:string,delayMs:number,signal:AbortSignal):Promise<{status:number;location:string|null;type:string;body:string}>{
  const run=this.queue.then(async()=>{
   await signalSleep(Math.max(0,this.next-Date.now()),signal);
   try{
    const response=await(this.options.fetcher||fetch)(url,{redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(25000)]),headers:{'User-Agent':`${agent}/1.0${this.options.about?` (+${this.options.about})`:''}`,Accept:'text/html,text/plain','Accept-Language':'en'}});
    const body=await response.text();if(body.length>maxBytes)throw new SourceError('PARSE_EMPTY','الصفحة أكبر من المسموح');
    return {status:response.status,location:response.headers.get('location'),type:response.headers.get('content-type')||'',body};
   }catch(error){signal.throwIfAborted();if(error instanceof SourceError)throw error;throw new SourceError('NETWORK','تعذر الاتصال بأمازون');}
   finally{this.next=Date.now()+Math.max(this.options.gapMs??5000,delayMs);}
  });
  this.queue=run.catch(()=>{});return run;
 }
 private async open(path:string,market:Marketplace,signal:AbortSignal){
  const robots=await this.rules(market,signal);const home=`https://${markets[market].host}`;let url=new URL(path,home);
  for(let hop=0;hop<4;hop++){
   if(!robotsAllow(robots,url.pathname+url.search))throw new SourceError('ROBOTS',`robots.txt في ${market} يمنع هذه الصفحة`);
   const response=await this.send(url.href,robots.delayMs,signal);
   if(response.status>=300&&response.status<400){
    url=new URL(response.location||'/',url);
    if(/^\/(?:ap|errors)\//.test(url.pathname))throw new SourceError(url.pathname.startsWith('/ap/')?'LOGIN_WALL':'CAPTCHA','أمازون حوّلنا لصفحة دخول أو تحقق؛ توقفنا');
    if(url.origin!==home)throw new SourceError('BLOCKED','أمازون حوّلنا خارج المتجر؛ توقفنا');continue;
   }
   if(response.status===404||response.status===410)throw new SourceError('NOT_FOUND',`الصفحة غير موجودة في ${market}`);
   const refused=refusal(response.status);if(refused)throw refused;
   if(response.status!==200)throw new SourceError('NETWORK',`أمازون رد بالكود ${response.status}`);
   if(!/html/i.test(response.type))throw new SourceError('PARSE_EMPTY','الرد ليس صفحة');
   return openPage(response.body);
  }
  throw new SourceError('BLOCKED','تحويلات متكررة؛ توقفنا');
 }
 private async read(asin:string,market:Marketplace,signal:AbortSignal):Promise<PageRead>{
  const key=market+asin,known=this.pages.get(key);if(known&&Date.now()-known.at<120000)return known.read;
  const read=readProductPage(await this.open(`/dp/${asin}`,market,signal),asin,market);
  this.pages.delete(key);this.pages.set(key,{at:Date.now(),read});if(this.pages.size>10)this.pages.delete(this.pages.keys().next().value!);return read;
 }
 async search(query:string,market:Marketplace,page:number,signal:AbortSignal){
  const products=readSearchPage(await this.open(`/s?${new URLSearchParams({k:query,...(page>1?{page:String(page)}:{})})}`,market,signal),market);return {products,hasMore:products.length>0};
 }
 async product(asin:string,market:Marketplace,signal:AbortSignal):Promise<SourceProduct|null>{
  try{const p=await this.read(asin,market,signal);return {asin,title:p.title,url:`https://${markets[market].host}/dp/${asin}`,imageUrl:p.imageUrl,ratingsCount:0};}
  catch(error){if(error instanceof SourceError&&error.code==='NOT_FOUND')return null;throw error;}
 }
 /** Everything comes from the product page itself. The "all reviews" page needs a sign-in, so it is never opened. */
 async reviews(asin:string,market:Marketplace,_cursor:string|null,signal:AbortSignal):Promise<ReviewPage>{
  const {reviews,excluded}=await this.read(asin,market,signal);return {reviews,excluded,unattributed:excluded.seller+excluded.unclassified};
 }
}
function refusal(status:number):SourceError|undefined{
 if(status===401)return new SourceError('LOGIN_WALL','أمازون طلب تسجيل الدخول (401)؛ توقفنا');
 if(status===429)return new SourceError('RATE_LIMITED','أمازون طلب تقليل الطلبات (429)؛ توقفنا');
 if(status===403||status===503)return new SourceError('BLOCKED',`أمازون رفض الطلب (${status})؛ توقفنا`);
}
