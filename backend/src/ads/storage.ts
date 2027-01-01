import {createHash,createHmac} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Finished ads stay out of the database and off its disk. With a bucket, the renderer uploads and the phone plays directly
 * from short-lived signed links, so no video passes through this server. ADS_DIR is for a machine with its own disk.
 */
export type Storage={kind:'bucket';put(key:string):string;get(key:string,name?:string):string;remove(key:string):Promise<void>}|{kind:'disk';dir:string};
export interface Bucket {bucket:string;endpoint:string;region:string;accessKey:string;secretKey:string;pathStyle?:boolean}

const sha=(v:string)=>createHash('sha256').update(v).digest('hex');const mac=(k:string|Buffer,v:string)=>createHmac('sha256',k).update(v).digest();
const enc=(v:string)=>encodeURIComponent(v).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
/** AWS Signature Version 4 in the query string, which every S3-compatible store accepts. */
export function presign(b:Bucket,method:'GET'|'PUT'|'DELETE',key:string,seconds:number,extra:Record<string,string>={},now=new Date()):string {
 const url=new URL(b.endpoint);const host=b.pathStyle?url.host:`${b.bucket}.${url.host}`;const file=(b.pathStyle?`/${b.bucket}`:'')+'/'+key.split('/').map(enc).join('/');
 const time=now.toISOString().replace(/[-:]|\.\d+/g,''),day=time.slice(0,8),scope=`${day}/${b.region}/s3/aws4_request`;
 const query=Object.entries({...extra,'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':`${b.accessKey}/${scope}`,'X-Amz-Date':time,'X-Amz-Expires':String(seconds),'X-Amz-SignedHeaders':'host'}).map(([k,v])=>[enc(k),enc(v)]).sort(([x],[y])=>x<y?-1:1).map(p=>p.join('=')).join('&');
 const request=[method,file,query,`host:${host}\n`,'host','UNSIGNED-PAYLOAD'].join('\n');
 const signature=createHmac('sha256',mac(mac(mac(mac('AWS4'+b.secretKey,day),b.region),'s3'),'aws4_request')).update(['AWS4-HMAC-SHA256',time,scope,sha(request)].join('\n')).digest('hex');
 return `${url.protocol}//${host}${file}?${query}&X-Amz-Signature=${signature}`;
}
export function bucketStorage(b:Bucket):Storage {
 return {kind:'bucket',put:key=>presign(b,'PUT',key,1800),
  get:(key,name)=>presign(b,'GET',key,3600,{'response-content-type':'video/mp4',...(name?{'response-content-disposition':`attachment; filename="${name}"`}:{})}),
  remove:async key=>{await fetch(presign(b,'DELETE',key,60),{method:'DELETE',signal:AbortSignal.timeout(10000)});}};
}
export const diskFile=(dir:string,key:string)=>path.join(dir,path.basename(key));
export function storageFromEnv(env=process.env):Storage|undefined {
 if(env.ADS_BUCKET&&env.ADS_BUCKET_ENDPOINT&&env.ADS_BUCKET_KEY&&env.ADS_BUCKET_SECRET)return bucketStorage({bucket:env.ADS_BUCKET,endpoint:env.ADS_BUCKET_ENDPOINT,region:env.ADS_BUCKET_REGION||'auto',accessKey:env.ADS_BUCKET_KEY,secretKey:env.ADS_BUCKET_SECRET,pathStyle:env.ADS_BUCKET_PATH_STYLE==='true'});
 if(env.ADS_DIR){fs.mkdirSync(env.ADS_DIR,{recursive:true});return {kind:'disk',dir:env.ADS_DIR};}
 return undefined;
}
