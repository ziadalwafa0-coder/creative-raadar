import type {FastifyInstance} from 'fastify';
import {ApiError} from '../jobs/store.ts';
import type {Db} from '../db/index.ts';
import {addCode,audit,limitCeilings,limitsOf,newCode,newUserId,type Limits} from '../accounts.ts';

const bad=(m:string)=>new ApiError(400,m);
const userId=(v:unknown)=>{if(typeof v!=='string'||!/^u_[\w-]{1,40}$/.test(v))throw bad('معرّف غير صالح');return v;};
const nameOf=(v:unknown)=>{const s=typeof v==='string'?v.trim():'';if(s.length<2||s.length>80)throw bad('اسم الحساب: من 2 إلى 80 حرفًا');return s;};
const readLimits=(v:any):Partial<Limits>=>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw bad('الحدود غير صالحة');
 return Object.fromEntries((Object.keys(limitCeilings) as (keyof Limits)[]).filter(k=>v[k]!==undefined).map(k=>{const n=v[k];if(!Number.isInteger(n)||n<0||n>limitCeilings[k])throw bad(`الحد الأقصى المسموح: ${limitCeilings[k]}`);return [k,n];}));
};

/** Account management and service health. Shows usage totals only, never what is inside a customer's projects. */
export async function adminRoutes(app:FastifyInstance,{db,switchable}:{db:Db;switchable:boolean}){
 app.addHook('preHandler',async req=>{if((req as any).role!=='admin')throw new ApiError(403,'هذه الصفحة للإدارة فقط','FORBIDDEN');});
 const me=(req:any)=>req.user as string;
 app.get('/overview',async()=>{
  const users=await db.query(`select u.id,u.name,u.role,u.status,u.limits,u.created_at,
   (select count(*)::int from projects p where p.user_id=u.id) as projects,
   (select count(*)::int from jobs j where j.user_id=u.id and j.finished_at is null) as active,
   coalesce((select searches from usage_daily d where d.user_id=u.id and d.day=(now() at time zone 'utc')::date),0)::int as searches_today,
   coalesce((select sum(source_requests) from usage_daily d where d.user_id=u.id and d.day>(now() at time zone 'utc')::date-30),0)::int as requests_30d,
   (select max(last_used_at) from access_codes c where c.user_id=u.id) as last_sign_in
   from users u order by u.created_at limit 500`);
  const [queue]=await db.query(`select count(*) filter(where status='queued')::int as waiting,count(*) filter(where lease_expires_at>now())::int as running,
   count(*) filter(where status<>'queued' and lease_expires_at<now())::int as stuck,
   coalesce(extract(epoch from now()-min(run_after) filter(where status='queued' and run_after<=now())),0)::int as oldest_seconds from jobs where finished_at is null`);
  const outcomes=await db.query(`select status,coalesce(reason_code,'') as code,count(*)::int as n from jobs where finished_at>now()-interval '24 hours' group by 1,2 order by 3 desc`);
  const workers=await db.query(`select id,started_at,seen_at,running,capacity from workers where seen_at>now()-interval '30 seconds' order by started_at`);
  const log=await db.query('select at,action,target,details from audit_log order by id desc limit 20');
  const [setting]=await db.query(`select value from settings where key='collection'`);
  return {collection:{switchable,on:setting?.value?.on===true},users:users.map(u=>({...u,limits:limitsOf(u.limits)})),queue,outcomes,workers,log};
 });
 /** The owner's own decision: Amazon's conditions restrict automated tools, so switching on needs an explicit acceptance. */
 app.post('/collection',async req=>{
  const b=(req.body||{}) as any;if(!switchable)throw new ApiError(409,'المصدر محدد من إعدادات السيرفر');if(typeof b.on!=='boolean')throw bad('حالة غير معروفة');
  if(b.on&&b.accept!==true)throw bad('وافق على المسؤولية أولًا');
  await db.tx(async q=>{await q.query(`insert into settings(key,value) values('collection',$1) on conflict(key) do update set value=excluded.value,updated_at=now()`,[JSON.stringify({on:b.on})]);await audit(q,me(req),b.on?'collection.on':'collection.off','collection');});
  return {on:b.on};
 });
 app.post('/users',async(req,reply)=>{
  const b=(req.body||{}) as any,name=nameOf(b.name),limits=b.limits===undefined?{}:readLimits(b.limits),id=newUserId(),code=newCode();
  await db.tx(async q=>{await q.query('insert into users(id,name,limits,legacy_code) values($1,$2,$3,false)',[id,name,JSON.stringify(limits)]);await addCode(q,id,code);await audit(q,me(req),'account.created',id,{name});});
  return reply.code(201).send({id,code});
 });
 app.patch('/users/:id',async req=>{
  const id=userId((req.params as any).id),b=(req.body||{}) as any;
  if(b.status!==undefined&&!['active','disabled'].includes(b.status))throw bad('حالة غير معروفة');
  if(b.status==='disabled'&&id===me(req))throw new ApiError(409,'لا يمكنك إيقاف حسابك');
  const name=b.name===undefined?null:nameOf(b.name),limits=b.limits===undefined?null:JSON.stringify(readLimits(b.limits));
  await db.tx(async q=>{
   const [row]=await q.query(`update users set name=coalesce($2,name),limits=limits||coalesce($3::jsonb,'{}'::jsonb),status=coalesce($4,status),sessions_after=case when $4='disabled' then now() else sessions_after end where id=$1 returning id`,[id,name,limits,b.status??null]);
   if(!row)throw new ApiError(404,'الحساب غير موجود','NOT_FOUND');
   // A disabled account must not keep using the source. Its data stays, and a running job stops at its next heartbeat.
   if(b.status==='disabled')await q.query(`update jobs set cancel_requested='disabled',updated_at=now() where user_id=$1 and finished_at is null`,[id]);
   await audit(q,me(req),b.status?`account.${b.status}`:'account.updated',id,{...(name?{name}:{}),...(limits?{limits:JSON.parse(limits)}:{})});
  });
  return {ok:true};
 });
 /** A new code ends every older code and open session of the account, including a code that was built into the code base. */
 app.post('/users/:id/code',async req=>{
  const id=userId((req.params as any).id),code=newCode();
  await db.tx(async q=>{
   const [row]=await q.query('update users set legacy_code=false,sessions_after=now() where id=$1 returning id',[id]);if(!row)throw new ApiError(404,'الحساب غير موجود','NOT_FOUND');
   await q.query('update access_codes set revoked_at=now() where user_id=$1 and revoked_at is null',[id]);await addCode(q,id,code);await audit(q,me(req),'account.code_replaced',id);
  });
  return {id,code};
 });
}
