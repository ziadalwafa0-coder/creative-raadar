export type Marketplace='amazon.com'|'amazon.eg'|'amazon.sa'|'amazon.ae'|'amazon.co.uk'|'amazon.ca'|'amazon.de'|'amazon.fr'|'amazon.it'|'amazon.es'|'amazon.co.jp'|'amazon.com.au';
export type MatchLevel='exact'|'near'|'similar';
export const marketNames:Record<Marketplace,string>={'amazon.eg':'مصر','amazon.com':'أمريكا','amazon.sa':'السعودية','amazon.ae':'الإمارات','amazon.co.uk':'بريطانيا','amazon.ca':'كندا','amazon.de':'ألمانيا','amazon.fr':'فرنسا','amazon.it':'إيطاليا','amazon.es':'إسبانيا','amazon.co.jp':'اليابان','amazon.com.au':'أستراليا'};
export type JobStatus='queued'|'searching'|'matching'|'collecting'|'validating'|'analyzing'|'completed'|'partial'|'failed'|'blocked'|'cancelled'|'paused';
export interface Job {id:string;project_id:string;project_name?:string;generation:number;marketplace:Marketplace;markets:Marketplace[];match_level:MatchLevel;skip_seen:boolean;mode:'exact'|'discovery'|'import';source:string;asin:string|null;status:JobStatus;reason:string|null;reason_code:string|null;want_videos:number;want_images:number;progress:any;source_requests:number;cancelling:boolean;created_at:string;updated_at:string;finished_at:string|null}
export interface Product {id:string;marketplace:Marketplace;asin:string;title:string;url:string;image_url:string|null;rating:number|null;ratings_count:number;match_class:MatchClass;match_score:number;match_reasons:{ok:boolean|null;text:string}[];user_confirmed:boolean;inspect_status:string;inspect_note:string|null;inspected_at:string|null}
export type MatchClass='exact'|'close'|'related'|'rejected'|'unverified';
export interface Media {id:string;kind:'video'|'image';url:string;format:string;poster:string|null;source_url:string;title:string|null;rating:number|null;review_date:string|null;review_id:string|null;asin:string;marketplace:Marketplace;match_class:MatchClass;match_score:number;playback_status:string;playback_note:string|null;rights:string;selected:boolean;tags:Record<string,string>}
export const isActive=(s:JobStatus)=>['queued','searching','matching','collecting','validating','analyzing'].includes(s);
export class ApiFailure extends Error{constructor(message:string,public code:string,public status:number){super(message);}}

const key='cr_studio_token';
export class Client {
 constructor(readonly base:string,public onExpired:()=>void=()=>{}){}
 get token(){return localStorage.getItem(key)||'';}
 set token(v:string){if(v){localStorage.setItem(key,v);sessionStorage.setItem('cr_reviews_token',v);}else{localStorage.removeItem(key);sessionStorage.removeItem('cr_reviews_token');}}
 private async raw(path:string,init:RequestInit={}):Promise<Response>{
  let response:Response;
  try{response=await fetch(this.base+path,{...init,headers:{...(init.headers||{}),...(this.token?{Authorization:`Bearer ${this.token}`}:{})}});}
  catch(e){if(init.signal?.aborted)throw e;throw new ApiFailure('السيرفر غير متاح الآن. المهام الجارية محفوظة عليه وتكمل عند عودته.','OFFLINE',0);}
  if(response.ok)return response;
  const data=await response.json().catch(()=>({}));if(response.status===401&&this.token)this.onExpired();
  throw new ApiFailure(data.error||'تعذر تنفيذ الطلب',data.code||'ERROR',response.status);
 }
 async call<T=any>(method:string,path:string,body?:unknown,signal?:AbortSignal):Promise<T>{
  return(await this.raw('/api/studio'+path,{method,signal,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})).json();
 }
 get=<T=any>(path:string,signal?:AbortSignal)=>this.call<T>('GET',path,undefined,signal);
 post=<T=any>(path:string,body:unknown={})=>this.call<T>('POST',path,body);
 async login(code:string){this.token='';const r=await this.raw('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});this.token=(await r.json()).token;}
 async logout(){await this.raw('/api/auth/logout',{method:'POST'}).catch(()=>{});this.token='';}
 async uploadImage(project:string,image:Blob):Promise<string>{return(await(await this.raw(`/api/studio/projects/${project}/image`,{method:'POST',headers:{'Content-Type':image.type},body:image})).json()).imageId;}
 async readPage(file:Blob){return(await this.raw('/api/studio/read-page',{method:'POST',headers:{'Content-Type':'text/html'},body:file})).json();}
 blob=async(path:string,signal?:AbortSignal)=>(await this.raw(path,{signal})).blob();
}
/** Phone photos are several megabytes; the comparison only needs a small one. */
export async function shrinkImage(file:Blob):Promise<Blob>{
 const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
 const g=canvas.getContext('2d')!;g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 return new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('تعذر تجهيز الصورة')),'image/jpeg',0.88));
}
/** Amazon's image host serves a smaller rendition when the size is part of the file name. */
export const thumb=(url:string)=>/^https:\/\/m\.media-amazon\.com\/images\/I\//.test(url)?url.replace(/(?:\._[^/]*_)?(\.\w+)$/,'._SL320_$1'):url;
export function save(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
