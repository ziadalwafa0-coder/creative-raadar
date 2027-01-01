import {AmazonPagesAdapter} from './amazon-pages.ts';
import {markets,SourceError,type Marketplace} from '../types.ts';
import type {Queryable} from '../db/index.ts';
import type {Excluded} from './product-page.ts';
import {parseRatingsCount,safeMediaUrl,videoType} from '../utils.ts';

/** What the background worker needs from any source of product and review data. Swapping the source changes nothing else. */
export interface SourceProduct {asin:string;title:string;url:string;imageUrl?:string;rating?:number;ratingsCount:number}
export interface SourceReview {
 id?:string;
 /** The exact variant the reviewer bought, when the source says so. */
 asin?:string;
 title?:string;body?:string;rating?:number;date?:string;sourceUrl?:string;
 videos:{url:string;poster?:string}[];images:string[];
 rights?:'reference_only'|'owned'|'licensed';rightsNote?:string;
}
export interface ReviewPage {reviews:SourceReview[];nextCursor?:string;
 /** Media the source returned without proving a customer uploaded it: counted, never stored. */
 unattributed:number;
 /** The same, broken down by reason, when the source can tell. */
 excluded?:Excluded}
export interface SourceStatus {state:'ready'|'blocked';code?:string;reason?:string}
export interface SourceAdapter {
 readonly id:string;readonly label:string;
 /** Re-reads a setting that the administrator can change while the service runs. */
 refresh?(db:Queryable):Promise<void>;
 status(market:Marketplace):SourceStatus;
 /** Rules that can only be learned by asking the source, such as robots.txt. Called once per marketplace per run. */
 prepare?(market:Marketplace,mode:'exact'|'discovery',signal:AbortSignal):Promise<SourceStatus>;
 search(query:string,market:Marketplace,page:number,signal:AbortSignal):Promise<{products:SourceProduct[];hasMore:boolean}>;
 product(asin:string,market:Marketplace,signal:AbortSignal):Promise<SourceProduct|null>;
 reviews(asin:string,market:Marketplace,cursor:string|null,signal:AbortSignal):Promise<ReviewPage>;
}
export const isAsin=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z0-9]{10}$/.test(v);
export const productUrl=(asin:string,market:Marketplace)=>`https://${markets[market].host}/dp/${asin}`;
/** Codes that mean "stop, do not try again on your own". */
export const refusalCodes=new Set(['BLOCKED','CAPTCHA','LOGIN_WALL','RATE_LIMITED','CONFIG','SWITCHED_OFF','ROBOTS']);

/**
 * Direct Amazon access. Amazon offers no official API for customer review photos or videos, and its robots.txt
 * disallows automated readers, so this adapter never sends a request: it states the block and the alternatives.
 */
export class DirectAmazonAdapter implements SourceAdapter {
 readonly id='amazon-direct';readonly label='Amazon مباشر';
 /** With switchedOff, an administrator can turn collection on, so the message says that instead. */
 constructor(private readonly switchedOff=false){}
 status():SourceStatus{if(this.switchedOff)return {state:'blocked',code:'SWITCHED_OFF',reason:'الجمع التلقائي من أمازون مطفأ على هذا الموقع، فلم نرسل أي طلب لأمازون. يشغّله مدير الموقع من صفحة «حسابك».'};
  return {state:'blocked',code:'CONFIG',reason:'لا يوجد مصدر مصرح به متصل. أمازون لا توفر API رسميًا لصور وفيديوهات العملاء، وتمنع القراءة الآلية لصفحاتها. البديل المتاح الآن: استيراد مراجعات أو روابط لديك حق استخدامها.'};}
 private refuse():never{const s=this.status();throw new SourceError(s.code as 'CONFIG',s.reason!);}
 async search():Promise<never>{return this.refuse();}
 async product():Promise<never>{return this.refuse();}
 async reviews():Promise<never>{return this.refuse();}
}

/** A licensed provider behind one normalized HTTPS contract, described in backend/README.ar.md. */
export class GatewayAdapter implements SourceAdapter {
 readonly id='gateway';readonly label:string;
 constructor(private options:{url?:string;key?:string;label?:string;markets?:Marketplace[];fetcher?:typeof fetch}){this.label=options.label||'مزود بيانات خارجي';}
 status(market:Marketplace):SourceStatus{
  if(!this.options.url||!this.options.key)return {state:'blocked',code:'CONFIG',reason:'مزود البيانات غير مُعدّ: عنوان الخدمة أو المفتاح غير موجود على السيرفر.'};
  if(!/^https:\/\//.test(this.options.url))return {state:'blocked',code:'CONFIG',reason:'عنوان المزود يجب أن يكون HTTPS.'};
  if(this.options.markets&&!this.options.markets.includes(market))return {state:'blocked',code:'CONFIG',reason:`المزود الحالي لا يدعم ${market}.`};
  return {state:'ready'};
 }
 private async call(operation:string,market:Marketplace,payload:Record<string,unknown>,signal:AbortSignal):Promise<any>{
  const status=this.status(market);if(status.state==='blocked')throw new SourceError('CONFIG',status.reason!);
  let response:Response;
  try{response=await(this.options.fetcher||fetch)(this.options.url!,{method:'POST',redirect:'error',headers:{Authorization:`Bearer ${this.options.key}`,'Content-Type':'application/json'},body:JSON.stringify({operation,marketplace:market,...payload}),signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});}
  catch{signal.throwIfAborted();throw new SourceError('NETWORK','انقطع الاتصال بمزود البيانات');}
  if(response.status===401||response.status===402)throw new SourceError('CONFIG',`المزود رفض المفتاح أو انتهى الرصيد (${response.status})`);
  if(response.status===429)throw new SourceError('RATE_LIMITED','وصلنا لحد الطلبات عند المزود');
  if(response.status===403||response.status===451)throw new SourceError('BLOCKED',`المزود منع هذا الطلب (${response.status})`);
  if(response.status===404)throw new SourceError('NOT_FOUND','المنتج غير موجود عند المزود');
  if(!response.ok)throw new SourceError('PROVIDER_ERROR',`خطأ مؤقت عند المزود (${response.status})`);
  // A provider that relays an Amazon challenge page answers HTML: that is a block, not an empty result.
  if(!/json/i.test(response.headers.get('content-type')||''))throw new SourceError('BLOCKED','المزود أرجع صفحة بدل البيانات؛ غالبًا حجب من المصدر');
  const text=await response.text();if(text.length>8*1024*1024)throw new SourceError('PROVIDER_ERROR','استجابة المزود أكبر من المسموح');
  let data:any;try{data=JSON.parse(text);}catch{throw new SourceError('PROVIDER_ERROR','استجابة المزود غير صالحة');}
  if(data?.error?.code&&['CAPTCHA','LOGIN_WALL','BLOCKED','RATE_LIMITED'].includes(data.error.code))throw new SourceError(data.error.code,String(data.error.message||'المصدر أوقف الوصول').slice(0,300));
  return data;
 }
 private readProduct(row:any,market:Marketplace):SourceProduct|null{
  if(!isAsin(row?.asin)||typeof row.title!=='string'||!row.title.trim())return null;
  return {asin:row.asin,title:row.title.trim().slice(0,500),url:productUrl(row.asin,market),imageUrl:safeMediaUrl(row.imageUrl||'')?row.imageUrl:undefined,rating:Number(row.rating)||undefined,ratingsCount:parseRatingsCount(row.ratingsCount)};
 }
 async search(query:string,market:Marketplace,page:number,signal:AbortSignal){
  const data=await this.call('search',market,{query,page},signal);
  if(!Array.isArray(data?.products))throw new SourceError('PARSE_EMPTY','استجابة المزود لا تحتوي قائمة منتجات');
  return {products:data.products.map((row:any)=>this.readProduct(row,market)).filter(Boolean) as SourceProduct[],hasMore:data.hasMore===true};
 }
 async product(asin:string,market:Marketplace,signal:AbortSignal){
  const data=await this.call('product',market,{asin},signal);const product=this.readProduct(data?.product,market);
  return product?.asin===asin?product:null;
 }
 async reviews(asin:string,market:Marketplace,cursor:string|null,signal:AbortSignal):Promise<ReviewPage>{
  const data=await this.call('reviews',market,{asin,cursor},signal);
  if(!Array.isArray(data?.reviews))throw new SourceError('PARSE_EMPTY','استجابة المزود لا تحتوي قائمة مراجعات');
  let unattributed=0;const reviews:SourceReview[]=[];
  for(const row of data.reviews){
   const videos=(Array.isArray(row.videos)?row.videos:[]).filter((v:any)=>typeof v?.url==='string'),images=(Array.isArray(row.images)?row.images:[]).filter((v:any)=>typeof v==='string');
   // The provider must attest customer origin; seller videos and listing photos are never inferred to be reviews.
   if(row.customerReview!==true){unattributed+=videos.length+images.length;continue;}
   reviews.push({id:typeof row.id==='string'?row.id.slice(0,80):undefined,asin:isAsin(row.asin)?row.asin:undefined,title:text(row.title,300),body:text(row.body,8000),rating:Number(row.rating)||undefined,date:text(row.date,60),
    sourceUrl:typeof row.sourceUrl==='string'?row.sourceUrl:undefined,videos:videos.map((v:any)=>({url:v.url,poster:v.poster})),images});
  }
  return {reviews,unattributed,nextCursor:typeof data.nextCursor==='string'&&data.nextCursor?data.nextCursor:undefined};
 }
}
const text=(v:unknown,max:number)=>typeof v==='string'&&v.trim()?v.trim().slice(0,max):undefined;

export interface ImportItem extends SourceReview {productAsin:string;productTitle?:string}
/** Reviews and links the user supplied and declared their rights for. Needs no network and no provider. */
export class ImportAdapter implements SourceAdapter {
 readonly id='import';readonly label='استيراد من المستخدم';
 constructor(private items:ImportItem[],private pageSize=25){}
 status():SourceStatus{return {state:'ready'};}
 products(){return [...new Map(this.items.map(i=>[i.productAsin,i.productTitle||`منتج ${i.productAsin}`]))].map(([asin,title])=>({asin,title}));}
 async search(){return {products:[],hasMore:false};}
 async product(asin:string,market:Marketplace):Promise<SourceProduct>{return {asin,title:'',url:productUrl(asin,market),ratingsCount:0};}
 async reviews(asin:string,_market:Marketplace,cursor:string|null):Promise<ReviewPage>{
  const mine=this.items.filter(i=>i.productAsin===asin),start=Number(cursor)||0,end=start+this.pageSize;
  return {reviews:mine.slice(start,end),unattributed:0,nextCursor:end<mine.length?String(end):undefined};
 }
}

/** Accepts the JSON a user pastes or uploads. Returns row-level errors instead of silently dropping rows. */
export function parseImport(raw:unknown,market:Marketplace,defaultAsin?:string):{items:ImportItem[];errors:string[]}{
 const items:ImportItem[]=[],errors:string[]=[];
 if(!Array.isArray(raw)||!raw.length)return {items,errors:['لا توجد عناصر للاستيراد']};
 if(raw.length>500)return {items,errors:['الحد الأقصى 500 عنصر في المرة الواحدة']};
 raw.forEach((row:any,index)=>{
  const fail=(why:string)=>{errors.push(`العنصر ${index+1}: ${why}`);};
  const asin=String(row?.asin||defaultAsin||'').toUpperCase();
  if(!isAsin(asin))return fail('رقم المنتج ASIN ناقص أو غير صحيح');
  const list=(v:unknown)=>(Array.isArray(v)?v:typeof v==='string'&&v?[v]:[]).map(x=>typeof x==='string'?{url:x}:x);
  const videos=list(row.videos),images=list(row.images).map((v:any)=>v.url);
  for(const url of [...videos.map((v:any)=>v.url),...images])if(!isHttps(url))return fail('رابط الميديا يجب أن يبدأ بـ https');
  if(videos.some((v:any)=>!videoType(v.url)))return fail('رابط الفيديو يجب أن يكون ملف MP4 أو HLS مباشر');
  const body=text(row.body,8000),title=text(row.title,300);
  if(!videos.length&&!images.length&&!body)return fail('لا يحتوي نص مراجعة ولا ميديا');
  const rights=row.rights||'reference_only';
  if(!['reference_only','owned','licensed'].includes(rights))return fail('نوع الحقوق غير معروف');
  const rightsNote=text(row.rightsNote,300);
  if(rights!=='reference_only'&&!rightsNote)return fail('اكتب مصدر الملكية أو الترخيص');
  const rating=row.rating===undefined||row.rating===''?undefined:Number(row.rating);
  if(rating!==undefined&&!(rating>=1&&rating<=5))return fail('التقييم يجب أن يكون من 1 إلى 5');
  items.push({productAsin:asin,productTitle:text(row.productTitle,500),asin,id:text(row.reviewId,80),title,body,rating,date:text(row.date,60),sourceUrl:isHttps(row.sourceUrl)?row.sourceUrl:productUrl(asin,market),videos,images,rights,rightsNote});
 });
 return {items,errors};
}
const isHttps=(v:unknown)=>{try{const u=new URL(String(v));return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};

/** Automatic reading of public Amazon pages, off until an administrator turns it on. Turning it off also stops jobs at their next request. */
export class SwitchedAdapter implements SourceAdapter {
 private on=false;private readonly off=new DirectAmazonAdapter(true);
 constructor(private readonly live:SourceAdapter){}
 private get now():SourceAdapter{return this.on?this.live:this.off;}
 get id(){return this.now.id;}get label(){return this.now.label;}
 async refresh(db:Queryable){const [row]=await db.query(`select value from settings where key='collection'`);this.on=row?.value?.on===true;}
 status(market:Marketplace){return this.now.status(market);}
 async prepare(market:Marketplace,mode:'exact'|'discovery',signal:AbortSignal){const a=this.now;return a.prepare?a.prepare(market,mode,signal):a.status(market);}
 search(query:string,market:Marketplace,page:number,signal:AbortSignal){return this.now.search(query,market,page,signal);}
 product(asin:string,market:Marketplace,signal:AbortSignal){return this.now.product(asin,market,signal);}
 reviews(asin:string,market:Marketplace,cursor:string|null,signal:AbortSignal){return this.now.reviews(asin,market,cursor,signal);}
}
/** STUDIO_SOURCE selects the source; nothing is contacted unless a provider is configured on purpose. */
export function adapterFromEnv(env=process.env):SourceAdapter{
 if(env.STUDIO_SOURCE==='amazon-pages')return new AmazonPagesAdapter({about:env.STUDIO_BOT_URL||undefined});
 if(env.STUDIO_SOURCE==='off'||env.STUDIO_SOURCE==='direct')return new DirectAmazonAdapter();
 if(env.STUDIO_SOURCE!=='gateway')return new SwitchedAdapter(new AmazonPagesAdapter({about:env.STUDIO_BOT_URL||undefined}));
 const list=(env.STUDIO_PROVIDER_MARKETS||'').split(',').map(v=>v.trim()).filter(v=>Object.hasOwn(markets,v)) as Marketplace[];
 return new GatewayAdapter({url:env.STUDIO_PROVIDER_URL,key:env.STUDIO_PROVIDER_KEY,label:env.STUDIO_PROVIDER_LABEL,markets:list.length?list:undefined});
}
