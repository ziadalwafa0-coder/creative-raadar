import fs from 'node:fs';
import {migrations} from './schema.ts';

/** One SQL dialect, two engines: a Postgres server (DATABASE_URL) or embedded Postgres on a local directory. */
export interface Queryable {query<T=any>(sql:string,params?:unknown[]):Promise<T[]>}
export interface Db extends Queryable {
 readonly kind:'postgres'|'embedded';
 /** False when the data would vanish with the container. */
 readonly durable:boolean;
 tx<T>(run:(q:Queryable)=>Promise<T>):Promise<T>;
 close():Promise<void>;
}

async function openPostgres(url:string):Promise<Db>{
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({connectionString:url,max:Number(process.env.DATABASE_POOL)||8,connectionTimeoutMillis:10000,query_timeout:30000,keepAlive:true});
 // An idle connection dropped by the server must not crash the worker; the next query reconnects.
 pool.on('error',()=>{});
 return {
  kind:'postgres',durable:true,
  query:async(sql,params)=>(await pool.query(sql,params as any[])).rows,
  async tx(run){
   const client=await pool.connect();let broken=false;
   try{
    await client.query('begin');
    const result=await run({query:async(sql,params)=>(await client.query(sql,params as any[])).rows});
    await client.query('commit');return result;
   }catch(error){await client.query('rollback').catch(()=>{broken=true;});throw error;}
   finally{client.release(broken);}
  },
  close:()=>pool.end(),
 };
}

async function openEmbedded(dir:string|undefined,durable:boolean):Promise<Db>{
 const {PGlite}=await import('@electric-sql/pglite');
 if(dir)fs.mkdirSync(dir,{recursive:true});
 const lite=await PGlite.create(dir);
 return {
  kind:'embedded',durable,
  query:async(sql,params)=>(await lite.query(sql,params as any[])).rows as any[],
  tx:run=>lite.transaction(tx=>run({query:async(sql,params)=>(await tx.query(sql,params as any[])).rows as any[]})) as any,
  close:()=>lite.close(),
 };
}

export async function openDb(options:{url?:string;dir?:string;memory?:boolean;durable?:boolean}={}):Promise<Db>{
 const db=options.url?await openPostgres(options.url):await openEmbedded(options.memory?undefined:options.dir,options.durable??false);
 await migrate(db);return db;
}

export async function migrate(db:Db){
 await db.tx(async q=>{
  // API and worker may start together; only one of them applies the schema.
  await q.query('select pg_advisory_xact_lock(727001)');
  await q.query('create table if not exists schema_migrations(id int primary key, name text not null, applied_at timestamptz not null default now())');
  const done=new Set((await q.query('select id from schema_migrations')).map(r=>r.id));
  if(!done.size)await q.query('alter table schema_migrations enable row level security');
  for(const m of migrations.filter(m=>!done.has(m.id))){for(const statement of m.statements)await q.query(statement);await q.query('insert into schema_migrations(id,name) values($1,$2)',[m.id,m.name]);}
 });
}

export function dbOptionsFromEnv(env=process.env){
 if(env.DATABASE_URL)return {url:env.DATABASE_URL};
 // Without an explicit directory nothing promises that the disk survives a redeploy, so it is reported as not durable.
 return {dir:env.CREATIVE_RADAAR_DB_DIR||'.studio-db',durable:Boolean(env.CREATIVE_RADAAR_DB_DIR)};
}
