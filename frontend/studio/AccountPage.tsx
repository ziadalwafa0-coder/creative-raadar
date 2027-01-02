import React,{useCallback,useEffect,useRef,useState} from 'react';
import {type Client} from './api';
import {card,CopyButton,date,Field,field,Loading,Notice,primary,secondary} from './ui';

interface Limits {activeJobs:number;dailySearches:number;projects:number;storageMb:number}
interface Account {id:string;name:string;role:'member'|'admin';limits:Limits;usage:Limits}
const labels:Record<keyof Limits,string>={dailySearches:'بحث اليوم',activeJobs:'مهام تعمل الآن',projects:'مشاريع',storageMb:'مساحة الصور (ميجابايت)'};
const keys=Object.keys(labels) as (keyof Limits)[];

export function AccountPage({client}:{client:Client}){
 const [me,setMe]=useState<Account|null>(null);const [error,setError]=useState('');
 useEffect(()=>{client.get<Account>('/account').then(setMe).catch(e=>setError(e.message));},[client]);
 if(!me)return error?<Notice kind="error">{error}</Notice>:<Loading/>;
 return <><section className={`${card} p-4 sm:p-5 space-y-4`}><h1 className="text-xl font-bold">{me.name||'حسابك'}</h1>
   <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">{keys.map(k=><div key={k}><dt className="text-[#52635c]">{labels[k]}</dt><dd className="text-lg font-bold tabular-nums">{me.usage[k]} من {me.limits[k]}</dd><div className="h-1.5 mt-1 rounded-full bg-[#dfe7e3] overflow-hidden"><div className={`h-full ${me.usage[k]>=me.limits[k]?'bg-amber-500':'bg-[#1f6f66]'}`} style={{width:`${Math.min(100,me.limits[k]?me.usage[k]/me.limits[k]*100:100)}%`}}/></div></div>)}</dl></section>
  {me.role==='admin'&&<Admin client={client} me={me.id}/>}</>;
}

const actions:Record<string,string>={'account.created':'إنشاء حساب','account.updated':'تعديل حساب','account.disabled':'إيقاف حساب','account.active':'تشغيل حساب','account.code_replaced':'كود جديد','project.deleted':'حذف مشروع','collection.on':'تشغيل الجمع التلقائي','collection.off':'إيقاف الجمع التلقائي'};
const codes:Record<string,string>={completed:'اكتملت',partial:'نتيجة جزئية',failed:'فشلت',blocked:'المصدر محجوب',cancelled:'ملغاة',paused:'متوقفة مؤقتًا'};
function Admin({client,me}:{client:Client;me:string}){
 const [data,setData]=useState<any>(null);const [error,setError]=useState('');const [name,setName]=useState('');const [code,setCode]=useState<{name:string;code:string}|null>(null);const [busy,setBusy]=useState(false);const [editing,setEditing]=useState('');const [renew,setRenew]=useState('');
 const load=useCallback(()=>client.get('/admin/overview').then(d=>{setData(d);setError('');}).catch(e=>setError(e.message)),[client]);
 useEffect(()=>{void load();const t=setInterval(()=>{if(!document.hidden)void load();},15000);return()=>clearInterval(t);},[load]);
 const act=async(run:()=>Promise<void>)=>{setBusy(true);setError('');try{await run();await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 if(!data)return error?<Notice kind="error">{error}</Notice>:<Loading/>;
 const title=(u:any)=>u.name||`حساب بلا اسم ${u.id.slice(-5)}`;const q=data.queue;
 return <>
  {error&&<Notice kind="error">{error}</Notice>}
  <section className={`${card} p-4 sm:p-5 space-y-2`}><h2 className="text-lg font-bold">حالة الخدمة</h2>
   {data.workers.length?<p>{data.workers.length} Worker يعمل، ينفذ {q.running} مهمة و{q.waiting} في الانتظار.</p>:<Notice kind="error">لا يوجد Worker يعمل الآن. {q.waiting} مهمة في الانتظار.</Notice>}
   {q.oldest_seconds>120&&<Notice kind="warn">أقدم مهمة تنتظر منذ {Math.round(q.oldest_seconds/60)} دقيقة.</Notice>}{q.stuck>0&&<Notice kind="warn">{q.stuck} مهمة توقف Worker الخاص بها وتنتظر من يكملها.</Notice>}
   <p className="text-[#52635c]">{data.outcomes.length?`آخر 24 ساعة: ${Object.entries(data.outcomes.reduce((a:any,o:any)=>({...a,[o.status]:(a[o.status]||0)+o.n}),{})).map(([s,n])=>`${n} ${codes[s]||s}`).join('، ')}.`:'لم تنته أي مهمة خلال آخر 24 ساعة.'}</p></section>
  {data.collection.switchable&&<Collection on={data.collection.on} busy={busy} set={on=>act(async()=>{await client.post('/admin/collection',{on,accept:on});})}/>}
  {code&&<Notice><p className="font-semibold">كود {code.name}</p><p dir="ltr" className="font-mono break-all my-2 text-right">{code.code}</p><p>انسخه الآن وأرسله لصاحبه. لن يظهر مرة أخرى.</p><div className="flex gap-2 mt-2"><CopyButton text={code.code} label="نسخ الكود"/><button className={secondary} onClick={()=>setCode(null)}>تم</button></div></Notice>}
  <section className="space-y-3"><h2 className="text-lg font-bold">الحسابات</h2>
   <form className="flex flex-wrap items-end gap-3" onSubmit={e=>{e.preventDefault();void act(async()=>{const r=await client.post('/admin/users',{name});setCode({name,code:r.code});setName('');});}}><div className="flex-1 min-w-52 max-w-sm"><Field label="اسم العميل الجديد"><input className={field} value={name} minLength={2} maxLength={80} required onChange={e=>setName(e.target.value)}/></Field></div><button className={primary} disabled={busy}>أنشئ حسابًا</button></form>
   <ul className={`${card} divide-y divide-[#e8eeeb]`}>{data.users.map((u:any)=><li key={u.id} className="p-4 space-y-3"><div className="flex flex-wrap items-center gap-x-4 gap-y-2"><div className="flex-1 min-w-52"><p className="font-semibold">{title(u)}{u.role==='admin'&&' (إدارة)'}{u.status==='disabled'&&<span className="text-red-800"> متوقف</span>}</p>
     <p className="text-sm text-[#52635c]">{u.projects} مشروع، {u.searches_today} من {u.limits.dailySearches} بحث اليوم، {u.requests_30d} طلب للمصدر في 30 يومًا{u.last_sign_in?`، آخر دخول ${date(u.last_sign_in)}`:''}</p></div>
     <button className={secondary} aria-expanded={editing===u.id} onClick={()=>{setEditing(editing===u.id?'':u.id);setRenew('');}}>إدارة</button></div>
     {editing===u.id&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const n=String(f.get('name')).trim();void act(async()=>{await client.call('PATCH',`/admin/users/${u.id}`,{...(n?{name:n}:{}),limits:Object.fromEntries(keys.map(k=>[k,Number(f.get(k))]))});setEditing('');});}}>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3"><Field label="الاسم"><input className={field} name="name" defaultValue={u.name} maxLength={80}/></Field>{keys.map(k=><Field key={k} label={labels[k]}><input className={field} type="number" min={0} name={k} defaultValue={u.limits[k]} required/></Field>)}</div>
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy}>حفظ</button>{u.id!==me&&<button type="button" className={`${secondary} ${u.status==='active'?'!text-red-800':''}`} disabled={busy} onClick={()=>act(async()=>{await client.call('PATCH',`/admin/users/${u.id}`,{status:u.status==='active'?'disabled':'active'});})}>{u.status==='active'?'إيقاف الحساب':'تشغيل الحساب'}</button>}
       {u.id!==me&&(renew===u.id?<button type="button" className={`${secondary} !text-red-800`} disabled={busy} onClick={()=>act(async()=>{const r=await client.post(`/admin/users/${u.id}/code`);setCode({name:title(u),code:r.code});setRenew('');setEditing('');scrollTo({top:0});})}>تأكيد: الكود الحالي سيتوقف</button>:<button type="button" className={secondary} onClick={()=>setRenew(u.id)}>كود جديد</button>)}</div></form>}</li>)}</ul></section>
  {data.log.length>0&&<details className={`${card} p-4`}><summary className="cursor-pointer font-semibold">سجل الإدارة</summary><ul className="mt-3 space-y-1.5">{data.log.map((l:any,i:number)=><li key={i}><span className="text-[#52635c]">{date(l.at)}</span> {actions[l.action]||l.action} {l.target==='collection'?'':title(data.users.find((u:any)=>u.id===l.target)||{id:l.target,name:l.details?.name})}</li>)}</ul></details>}</>;
}

function Collection({on,busy,set}:{on:boolean;busy:boolean;set:(on:boolean)=>void}){
 const [agree,setAgree]=useState(false);const box=useRef<HTMLElement>(null);
 useEffect(()=>{if(location.hash.endsWith('/collection'))box.current?.scrollIntoView({block:'center'});},[]);
 return <section ref={box} className={`${card} p-4 sm:p-5 space-y-3`}><h2 className="text-lg font-bold">الجمع التلقائي من أمازون: {on?'يعمل':'متوقف'}</h2>
  {on?<><p>السيرفر يبحث ويقرأ صفحات المنتجات العامة وحده. لو رفض أمازون الطلب تتوقف المهمة ويظهر السبب.</p><button className={secondary} disabled={busy} onClick={()=>{setAgree(false);set(false);}}>أوقف الجمع التلقائي</button></>
  :<><p>عند التشغيل يقرأ السيرفر صفحات أمازون العامة ببطء وباسمه الحقيقي، ويلتزم بـrobots.txt، ويتوقف عند أول رفض.</p><label className="flex gap-3 items-start"><input type="checkbox" className="mt-1.5 size-4" checked={agree} onChange={e=>setAgree(e.target.checked)}/>أعرف أن شروط أمازون تقيّد الأدوات الآلية، وأتحمل مسؤولية التشغيل</label><button className={primary} disabled={busy||!agree} onClick={()=>set(true)}>شغّل الجمع التلقائي</button></>}</section>;
}
