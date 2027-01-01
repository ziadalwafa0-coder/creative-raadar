import {createHash,randomBytes} from 'node:crypto';
import type {Db,Queryable} from './db/index.ts';
import {userForCode} from './auth.ts';

export interface Limits {activeJobs:number;dailySearches:number;projects:number;storageMb:number}
export const defaultLimits:Limits={activeJobs:5,dailySearches:50,projects:200,storageMb:200};
export const limitCeilings:Limits={activeJobs:50,dailySearches:5000,projects:200,storageMb:20000};
export const limitsOf=(stored:unknown):Limits=>({...defaultLimits,...(stored as Partial<Limits>|null||{})});
export const isAdminId='u_admin';
export interface Session {user:string;role:'member'|'admin'}

const hash=(code:string)=>createHash('sha256').update('creative-radaar-access:'+code.trim().toLowerCase()).digest('hex');
/** 130 random bits: unlike the old short codes, a leaked hash of one of these cannot be guessed back. */
export const newCode=()=>{const letters='abcdefghjkmnpqrstuvwxyz234567890';const text=[...randomBytes(26)].map(b=>letters[b%32]).join('');return 'cr-'+text.match(/.{1,5}/g)!.join('-');};
export const newUserId=()=>'u_'+randomBytes(12).toString('hex');

export async function addCode(q:Queryable,user:string,code:string){await q.query('insert into access_codes(code_hash,user_id) values($1,$2) on conflict do nothing',[hash(code),user]);}

/** The account behind a code, or nothing. Codes built into the code base keep working until LEGACY_CODES=off or the account gets its own code. */
export async function signIn(db:Db|undefined,raw:unknown,builtIn=userForCode):Promise<string|undefined>{
 if(typeof raw!=='string'||!raw.trim()||raw.length>100)return;
 if(!db)return builtIn(raw);
 const [own]=await db.query(`update access_codes c set last_used_at=now() from users u where c.code_hash=$1 and c.revoked_at is null and u.id=c.user_id and u.status='active' returning u.id`,[hash(raw)]);
 if(own)return own.id;
 if(process.env.LEGACY_CODES==='off')return;
 const legacy=builtIn(raw);if(!legacy)return;
 const [row]=await db.query(`insert into users(id) values($1) on conflict(id) do update set id=excluded.id returning status,legacy_code`,[legacy]);
 return row.status==='active'&&row.legacy_code?legacy:undefined;
}

/** Asked on every request, so a disabled account or an ended session stops working at once on every server. */
export async function openSession(db:Db,user:string,tokenHash:string,issued:number):Promise<Session|undefined>{
 const read=()=>db.query(`select status,role,sessions_after,exists(select 1 from revoked_sessions where token_hash=$2) as revoked from users where id=$1`,[user,tokenHash]);
 let [row]=await read();
 if(!row){await db.query('insert into users(id) values($1) on conflict do nothing',[user]);[row]=await read();}
 if(row.revoked||row.status!=='active'||(row.sessions_after&&issued<=new Date(row.sessions_after).getTime()))return;
 return {user,role:row.role};
}

/** ADMIN_CODE creates the first administrator. Changing it retires the previous one. */
export async function bootstrapAdmin(db:Db,code:string|undefined){
 if(!code)return;if(code.trim().length<12||code.length>100)throw Error('ADMIN_CODE must be 12 to 100 characters');
 await db.tx(async q=>{
  await q.query(`insert into users(id,name,role) values($1,'الإدارة','admin') on conflict do nothing`,[isAdminId]);
  const [fresh]=await q.query('insert into access_codes(code_hash,user_id) values($1,$2) on conflict do nothing returning code_hash',[hash(code),isAdminId]);
  if(fresh){await q.query('update access_codes set revoked_at=now() where user_id=$1 and code_hash<>$2 and revoked_at is null',[isAdminId,hash(code)]);await q.query('update users set sessions_after=now() where id=$1',[isAdminId]);}
 });
}

export async function usage(q:Queryable,user:string){
 const [row]=await q.query(`select u.limits,
  (select count(*)::int from projects where user_id=u.id) as projects,
  (select count(*)::int from jobs where user_id=u.id and finished_at is null) as active,
  coalesce((select sum(octet_length(bytes)) from product_images where user_id=u.id),0)::float8 as bytes,
  coalesce((select searches from usage_daily where user_id=u.id and day=(now() at time zone 'utc')::date),0)::int as searches
  from users u where u.id=$1`,[user]);
 return {limits:limitsOf(row?.limits),usage:{projects:row?.projects||0,activeJobs:row?.active||0,dailySearches:row?.searches||0,storageMb:Math.round((row?.bytes||0)/1048576*10)/10}};
}
export const count=(q:Queryable,user:string,searches:number,requests:number)=>q.query(`insert into usage_daily(user_id,day,searches,source_requests) values($1,(now() at time zone 'utc')::date,$2,$3)
 on conflict(user_id,day) do update set searches=usage_daily.searches+excluded.searches,source_requests=usage_daily.source_requests+excluded.source_requests`,[user,searches,requests]);
export const audit=(q:Queryable,actor:string,action:string,target:string,details:object={})=>q.query('insert into audit_log(actor,action,target,details) values($1,$2,$3,$4)',[actor,action,target,JSON.stringify(details)]);
/** A worker counts as alive only if it reported in the last 30 seconds. */
export const workersAlive=async(q:Queryable)=>(await q.query(`select count(*)::int as n from workers where seen_at>now()-interval '30 seconds'`))[0].n as number;
