import dns from 'node:dns/promises';
import {isIP} from 'node:net';
import {Agent,fetch as mediaFetch} from 'undici';
import {safeMediaUrl} from './utils.ts';
export function publicAddress(address:string):boolean {
 if(isIP(address)===4){const p=address.split('.').map(Number);return !(p[0]===0||p[0]===10||p[0]===127||p[0]>=224||(p[0]===169&&p[1]===254)||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168)||(p[0]===100&&p[1]>=64&&p[1]<=127));}
 if(isIP(address)===6)return /^2[0-9a-f]{3}:/i.test(address); // Accept global unicast only; reject local/mapped addresses.
 return false;
}
export async function openMedia(url:string,headers:Record<string,string>,signal:AbortSignal){
 if(!safeMediaUrl(url))throw Error('MEDIA_DENIED');
 const hostname=new URL(url).hostname;const records=await dns.lookup(hostname,{all:true});
 if(!records.length||records.some(r=>!publicAddress(r.address)))throw Error('MEDIA_DENIED');
 const record=records[0];
 const dispatcher=new Agent({connect:{lookup:((_host:unknown,options:any,callback:any)=>{callback(null,options?.all?[record]:record.address,record.family);}) as any}});
 try{
  const response=await mediaFetch(url,{headers,signal,redirect:'manual',dispatcher});
  return {response,close:()=>dispatcher.close()};
 }catch(error){await dispatcher.close();throw error;}
}
export function rewriteManifest(text:string,base:string,proxy:(url:string)=>string){
 const rewrite=(value:string)=>{const url=new URL(value,base).href;if(!safeMediaUrl(url))throw Error('MEDIA_DENIED');return proxy(url);};
 return text.split(/\r?\n/).map(line=>!line.trim()?line:line.startsWith('#')?line.replace(/URI="([^"]+)"/g,(_all,url)=>`URI="${rewrite(url)}"`):rewrite(line.trim())).join('\n');
}

export interface ProbeResult {status:'playable'|'invalid'|'unverified';note:string;http?:number;type?:string}
type Opener=(url:string,headers:Record<string,string>,signal:AbortSignal)=>Promise<{response:{status:number;headers:{get(name:string):string|null};body:any};close:()=>Promise<void>}>;
async function readUpTo(body:any,limit:number,strict:boolean):Promise<Buffer>{
 const reader=body.getReader();const parts:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;parts.push(value);size+=value.length;if(size>limit){if(strict)throw Error('too large');break;}}}
 finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(parts);
}
const looksLike={
 image:(b:Buffer)=>b.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))||b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||(b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,12)==='WEBP')||b.toString('latin1',4,12)==='ftypavif'||b.toString('latin1',0,4)==='GIF8',
 video:(b:Buffer)=>b.toString('latin1',4,8)==='ftyp'||b.toString('utf8',0,7)==='#EXTM3U',
};
/** Reads the first bytes only and judges them, because a blocked source often answers HTTP 200 with an HTML page. */
export async function probeMedia(url:string,kind:'video'|'image',signal:AbortSignal,open:Opener=openMedia as Opener):Promise<ProbeResult>{
 let opened:Awaited<ReturnType<Opener>>|undefined;
 try{
  opened=await open(url,{Range:'bytes=0-1023'},AbortSignal.any([signal,AbortSignal.timeout(12000)]));const {status,body}=opened.response;const seen={http:status,type:(opened.response.headers.get('content-type')||'').slice(0,80)||undefined};
  if([404,410].includes(status))return {status:'invalid',note:'الملف لم يعد موجودًا عند المصدر',...seen};
  if(status!==200&&status!==206)return {status:'unverified',note:`المصدر رد بالكود ${status}`,...seen};
  const head=await readUpTo(body,1024,false);
  return looksLike[kind](head)?{status:'playable',note:'تم التحقق من نوع الملف',...seen}:{status:'invalid',note:'الرابط لا يرجع ملف ميديا (صفحة أو خطأ)',...seen};
 }catch{signal.throwIfAborted();return {status:'unverified',note:'تعذر الاتصال بالملف وقت الفحص'};}
 finally{await opened?.response.body?.cancel?.().catch(()=>{});await opened?.close().catch(()=>{});}
}
export async function fetchImage(url:string,signal:AbortSignal):Promise<Uint8Array>{
 const {response,close}=await openMedia(url,{},AbortSignal.any([signal,AbortSignal.timeout(8000)]));
 try{if(response.status!==200)throw Error('image status');const bytes=await readUpTo(response.body,4*1024*1024,true);if(!looksLike.image(bytes))throw Error('not an image');return bytes;}
 finally{await close().catch(()=>{});}
}
