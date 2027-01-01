import 'dotenv/config';
import pino from 'pino';
import {openDb} from './db/index.ts';
import {Worker} from './jobs/worker.ts';
import {loadEmbedder} from './matching/embed.ts';
import {adapterFromEnv} from './sources/adapter.ts';

/** Stand-alone worker process: serves no HTTP and needs no browser, only the shared database. */
if(!process.env.DATABASE_URL)throw Error('A separate worker needs DATABASE_URL; the embedded database belongs to one process only');
const log=pino();const db=await openDb({url:process.env.DATABASE_URL});
const worker=new Worker({db,adapter:adapterFromEnv(),embedder:process.env.STUDIO_VISION==='mobilenet'?loadEmbedder:undefined,concurrency:Number(process.env.WORKER_CONCURRENCY)||2,log:(level,event,data)=>log[level](data,event)});
worker.start();log.info({worker:worker.id},'worker started');
const stop=async()=>{await worker.stop();await db.close();process.exit(0);};process.once('SIGTERM',stop);process.once('SIGINT',stop);
