/** Controlled data for automated tests only. Nothing in src imports this file, and none of it is real Amazon data. */
import {SourceError} from '../src/types.ts';
import type {ReviewPage,SourceAdapter,SourceProduct,SourceReview} from '../src/sources/adapter.ts';
export const mediaUrl=(name:string,ext='mp4')=>`https://m.media-amazon.com/images/T/${name}.${ext}`;
export const asinOf=(n:number)=>'B0TEST'+String(n).padStart(4,'0');
export const review=(asin:string,n:number,extra:Partial<SourceReview>={}):SourceReview=>({id:`R${asin}${n}`,asin,rating:n%2?5:2,title:n%2?'Easy to assemble and sturdy':'Too small and wobbly',
 body:n%2?'It was easy to put together and holds a lot of shoes. Great for my small apartment.':'It is smaller than I expected and it wobbles when loaded. Missing screws too.',date:'2026-10-01',videos:[{url:mediaUrl(`${asin}-${n}`)}],images:[mediaUrl(`${asin}-${n}`,'jpg')],...extra});
export class FixtureAdapter implements SourceAdapter {
 id='fixture';label='بيانات اختبار';calls:string[]=[];delay=0;fail?:(op:string,key:string)=>SourceError|undefined;
 constructor(public products:SourceProduct[]=[],public pages:Record<string,ReviewPage[]>={}){}
 status(){return {state:'ready' as const};}
 private async step(op:string,key:string,signal:AbortSignal){
  this.calls.push(`${op}:${key}`);if(this.delay)await new Promise((r,j)=>{const t=setTimeout(r,this.delay);signal.addEventListener('abort',()=>{clearTimeout(t);j(signal.reason);},{once:true});});
  const error=this.fail?.(op,key);if(error)throw error;
 }
 async search(query:string,_m:any,page:number,signal:AbortSignal){await this.step('search',`${query}#${page}`,signal);return {products:this.products.slice((page-1)*10,page*10),hasMore:this.products.length>page*10};}
 async product(asin:string,_m:any,signal:AbortSignal){await this.step('product',asin,signal);return this.products.find(p=>p.asin===asin)||null;}
 async reviews(asin:string,_m:any,cursor:string|null,signal:AbortSignal){await this.step('reviews',`${asin}#${cursor||0}`,signal);const i=Number(cursor)||0,all=this.pages[asin]||[];return {...(all[i]||{reviews:[],unattributed:0}),nextCursor:i+1<all.length?String(i+1):undefined};}
}
export const product=(n:number,title:string,ratingsCount=100-n):SourceProduct=>({asin:asinOf(n),title,url:`https://www.amazon.com/dp/${asinOf(n)}`,ratingsCount});
export const pagesOf=(asin:string,pages:number,perPage:number):ReviewPage[]=>Array.from({length:pages},(_,p)=>({unattributed:0,reviews:Array.from({length:perPage},(_,i)=>review(asin,p*perPage+i))}));
