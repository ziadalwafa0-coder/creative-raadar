import {randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {Marketplace} from '../types.ts';
import type {ImageSignature} from '../matching/vision.ts';
import type {Interpreted,ProductInput,ProductProfile} from '../product/profile.ts';
import {fingerprintOf} from '../product/profile.ts';

export const activeStatuses=['queued','searching','matching','collecting','validating','analyzing'] as const;
export type JobStatus=typeof activeStatuses[number]|'completed'|'partial'|'failed'|'blocked'|'cancelled';
export interface Checkpoint {page?:number;searchDone?:boolean;prepared?:boolean;markets?:Partial<Record<Marketplace,{page:number;done:boolean}>>}
export interface Job {
 id:string;user_id:string;project_id:string;profile_id:string;generation:number;fingerprint:string;marketplace:Marketplace;mode:'exact'|'discovery'|'import';
 asin:string|null;source:string;want_videos:number;want_images:number;input:any;status:JobStatus;reason_code:string|null;reason:string|null;
 checkpoint:Checkpoint;progress:any;attempts:number;crashes:number;source_requests:number;active_ms:number;cancel_requested:string|null;lease_token:string|null;created_at:Date;finished_at:Date|null;
}
export class ApiError extends Error{constructor(public status:number,message:string,public code='BAD_REQUEST'){super(message);}}
export class LeaseLost extends Error{constructor(){super('lease lost');}}
const active=`('${activeStatuses.join("','")}')`;

/** Every read and write here takes the user id: there is no way to reach a row without proving whose it is. */
export class Store {
 constructor(readonly db:Db){}
 async ensureUser(id:string){await this.db.query('insert into users(id) values($1) on conflict do nothing',[id]);}

 async createProject(user:string,name:string){
  const id=randomUUID();const [row]=await this.db.query('insert into projects(id,user_id,name) values($1,$2,$3) returning id,name,generation,created_at,updated_at',[id,user,name]);return row;
 }
 async project(user:string,id:string,q:Queryable=this.db,lock=false){
  const [row]=await q.query(`select id,name,generation,created_at,updated_at,archived_at from projects where id=$1 and user_id=$2${lock?' for update':''}`,[id,user]);
  if(!row)throw new ApiError(404,'المشروع غير موجود','NOT_FOUND');return row;
 }
 async projects(user:string){
  return this.db.query(`select p.id,p.name,p.generation,p.updated_at,p.archived_at,f.profile,f.image_id,
   (select count(*)::int from jobs j where j.project_id=p.id) as jobs,
   (select count(*)::int from media_references m where m.project_id=p.id and m.selected) as selected
   from projects p left join product_profiles f on f.project_id=p.id and f.generation=p.generation
   where p.user_id=$1 order by p.updated_at desc limit 200`,[user]);
 }
 async updateProject(user:string,id:string,patch:{name?:string;archived?:boolean}){
  await this.project(user,id);
  await this.db.query(`update projects set name=coalesce($3,name),archived_at=case when $4::boolean is null then archived_at when $4 then now() else null end,updated_at=now() where id=$1 and user_id=$2`,[id,user,patch.name??null,patch.archived??null]);
 }

 async saveImage(user:string,project:string,mime:string,bytes:Buffer,signature:ImageSignature){
  await this.project(user,project);const id=randomUUID();
  await this.db.query('insert into product_images(id,user_id,project_id,mime,bytes,signature) values($1,$2,$3,$4,$5,$6)',[id,user,project,mime,bytes,JSON.stringify(signature)]);return id;
 }
 async image(user:string,id:string):Promise<{mime:string;bytes:Uint8Array;signature:ImageSignature}>{
  const [row]=await this.db.query('select mime,bytes,signature from product_images where id=$1 and user_id=$2',[id,user]);
  if(!row)throw new ApiError(404,'الصورة غير موجودة','NOT_FOUND');return row;
 }

 /**
  * Sets the project's product. A changed product starts a new generation: running jobs of the old one are stopped,
  * and their results stay readable in the archive without ever mixing into the new one.
  */
 async setProduct(user:string,projectId:string,input:ProductInput,interpreted:Interpreted,imageId?:string){
  return this.db.tx(async q=>{
   const project=await this.project(user,projectId,q,true);let imageHash:string|undefined;
   if(imageId){
    const [image]=await q.query('select signature from product_images where id=$1 and user_id=$2 and project_id=$3',[imageId,user,projectId]);
    if(!image)throw new ApiError(404,'الصورة غير موجودة في هذا المشروع','NOT_FOUND');imageHash=image.signature.hash+image.signature.colors.join();
   }
   const fingerprint=fingerprintOf({profile:interpreted.profile,asin:interpreted.asin,marketplace:interpreted.marketplace,imageHash});
   const [current]=await q.query('select * from product_profiles where project_id=$1 and generation=$2',[projectId,project.generation]);
   if(current?.fingerprint===fingerprint)return {profile:current,changed:false};
   const generation=project.generation+1;
   await q.query('update projects set generation=$2,updated_at=now() where id=$1',[projectId,generation]);
   await this.stop(q,'project_id=$1',projectId,'superseded');
   const [profile]=await q.query('insert into product_profiles(id,user_id,project_id,generation,fingerprint,input,profile,image_id) values($1,$2,$3,$4,$5,$6,$7,$8) returning *',
    [randomUUID(),user,projectId,generation,fingerprint,JSON.stringify({...input,asin:interpreted.asin,marketplace:interpreted.marketplace}),JSON.stringify(interpreted.profile),imageId??null]);
   return {profile,changed:true};
  });
 }
 async currentProfile(user:string,projectId:string,q:Queryable=this.db){
  const project=await this.project(user,projectId,q);
  const [profile]=await q.query('select * from product_profiles where project_id=$1 and generation=$2 and user_id=$3',[projectId,project.generation,user]);
  return profile as undefined|{id:string;generation:number;fingerprint:string;input:any;profile:ProductProfile;image_id:string|null};
 }

 async createJob(user:string,projectId:string,options:{mode:Job['mode'];source:string;videos:number;images:number;input?:unknown;idempotencyKey?:string;marketplace?:Marketplace}){
  return this.db.tx(async q=>{
   await this.project(user,projectId,q,true);const profile=await this.currentProfile(user,projectId,q);
   if(!profile)throw new ApiError(409,'أدخل المنتج أولًا');
   if(options.mode==='exact'&&!profile.input.asin)throw new ApiError(409,'وضع المنتج المحدد يحتاج رابط أمازون أو ASIN');
   if(options.mode==='discovery'&&profile.profile.searchQuery.length<3)throw new ApiError(409,'اكتب عبارة البحث الإنجليزية أولًا');
   // The client chooses the job id, so a double click or a retried request returns the same job.
   const id=options.idempotencyKey||randomUUID();
   const [known]=await q.query('select * from jobs where id=$1',[id]);
   if(known){if(known.user_id!==user||known.project_id!==projectId)throw new ApiError(409,'معرّف المهمة مستخدم');return known as Job;}
   const [{n}]=await q.query(`select count(*)::int as n from jobs where user_id=$1 and status in ${active}`,[user]);
   if(n>=5)throw new ApiError(429,'لديك 5 مهام نشطة. انتظر انتهاء إحداها أو ألغها','TOO_MANY_JOBS');
   const [job]=await q.query(`insert into jobs(id,user_id,project_id,profile_id,generation,fingerprint,marketplace,mode,asin,source,want_videos,want_images,input)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`,
    [id,user,projectId,profile.id,profile.generation,profile.fingerprint,options.marketplace||profile.input.marketplace,options.mode,options.mode==='exact'?profile.input.asin:null,options.source,options.videos,options.images,JSON.stringify(options.input||{})]);
   await q.query('update projects set updated_at=now() where id=$1',[projectId]);return job as Job;
  });
 }
 async job(user:string,id:string,q:Queryable=this.db):Promise<Job>{
  const [row]=await q.query('select * from jobs where id=$1 and user_id=$2',[id,user]);if(!row)throw new ApiError(404,'المهمة غير موجودة','NOT_FOUND');return row;
 }
 /** A job nobody holds is closed now; a running one is told to stop and closes itself. */
 private async stop(q:Queryable,where:string,value:string,why:string){
  await q.query(`update jobs set cancel_requested=$2,updated_at=now(),
   status=case when lease_expires_at is null or lease_expires_at<now() then 'cancelled' else status end,
   finished_at=case when lease_expires_at is null or lease_expires_at<now() then now() else finished_at end,
   lease_token=case when lease_expires_at is null or lease_expires_at<now() then null else lease_token end,
   reason_code=case when $2='superseded' then 'SUPERSEDED' else 'CANCELLED' end,
   reason=case when $2='superseded' then 'توقفت لأن المنتج تغيّر. نتائجها محفوظة في الأرشيف.' else 'ألغيت المهمة. ما جُمع قبل الإلغاء محفوظ.' end
   where ${where} and status in ${active}`,[value,why]);
 }
 async cancel(user:string,id:string){await this.job(user,id);await this.db.tx(q=>this.stop(q,'id=$1',id,'user'));return this.job(user,id);}
 /** Continues from the saved checkpoint: finished products are skipped and stored media is not duplicated. */
 async resume(user:string,id:string){
  return this.db.tx(async q=>{
   const job=await this.job(user,id,q);const project=await this.project(user,job.project_id,q,true);
   if((activeStatuses as readonly string[]).includes(job.status))return job;
   if(job.generation!==project.generation)throw new ApiError(409,'المنتج تغيّر بعد هذه المهمة؛ ابدأ بحثًا جديدًا');
   await q.query(`update discovered_products set inspect_status='pending' where job_id=$1 and inspect_status='error'`,[id]);
   const [row]=await q.query(`update jobs set status='queued',reason=null,reason_code=null,cancel_requested=null,attempts=0,crashes=0,active_ms=0,run_after=now(),finished_at=null,lease_token=null,lease_expires_at=null,updated_at=now() where id=$1 returning *`,[id]);
   return row as Job;
  });
 }
}
