import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {LogOut,Plus,UserRound} from 'lucide-react';
import {Client,isActive,type Job} from './api';
import {card,date,Empty,Field,field,Loading,Notice,primary,PrivateImage,secondary,StatusBadge} from './ui';
import {ResearchForm} from './ResearchForm';
import {ProjectPage} from './ProjectPage';
import {AccountPage} from './AccountPage';
import {CustomerReviewsApp} from '../CustomerReviewsApp';
import type {ReviewVideo} from '../../backend/src/types';
import type {ReviewImage} from '../browserCollector';

const readRoute=()=>location.hash.replace(/^#\/?/,'').split('/').filter(Boolean);
export const go=(path:string)=>{location.hash='#/'+path;};

export function StudioApp({api}:{api:string}){
 const [authorized,setAuthorized]=useState(()=>Boolean(localStorage.getItem('cr_studio_token')));const [route,setRoute]=useState(readRoute);const [status,setStatus]=useState<any>(null);
 const client=useMemo(()=>new Client(api),[api]);client.onExpired=()=>{client.token='';setAuthorized(false);};
 useEffect(()=>{const change=()=>{setRoute(readRoute());window.scrollTo(0,0);};window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[]);
 useEffect(()=>{if(!authorized)return;const load=()=>{if(!document.hidden)client.get('/status').then(setStatus).catch(()=>{});};load();const t=setInterval(load,30000);return()=>clearInterval(t);},[client,authorized]);
 if(!authorized)return <Login client={client} onDone={()=>setAuthorized(true)}/>;
 if(route[0]==='extension')return <div dir="rtl"><nav className="bg-white border-b border-[#dfe7e3] p-3"><a className={secondary} href="#/">رجوع للمشاريع</a></nav><CustomerReviewsApp api={api} onSave={saveFromExtension(client)}/></div>;
 const [page,id,tab]=route;
 return <div dir="rtl" className="min-h-screen bg-[#f3f6f4] text-[#1d2b27] text-base">
  <header className="bg-white border-b border-[#dfe7e3] sticky top-0 z-20"><div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-1 sm:gap-3">
   <a href="#/" className="font-bold text-lg text-[#1f6f66] ml-auto whitespace-nowrap">Creative Radaar</a>
   {page!=='new'&&<a href="#/new" className={`${primary} whitespace-nowrap !px-3 sm:!px-5`}><Plus aria-hidden className="size-4"/>بحث جديد</a>}
   <a href="#/account" className="size-11 grid place-items-center rounded-lg hover:bg-[#f0f5f3]" aria-label="حسابك"><UserRound aria-hidden className="size-5"/></a>
   <button className="size-11 grid place-items-center rounded-lg hover:bg-[#f0f5f3]" aria-label="تسجيل الخروج" onClick={async()=>{await client.logout();setAuthorized(false);}}><LogOut aria-hidden className="size-5"/></button>
  </div></header>
  <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
   {status&&!status.durable&&<Notice kind="warn">قاعدة البيانات الحالية مؤقتة وقد تُمسح عند إعادة نشر السيرفر. اربط قاعدة دائمة قبل الاستخدام الفعلي.</Notice>}
   {status&&!status.worker&&<Notice kind="warn">الـWorker متوقف؛ المهام الجديدة ستنتظر حتى يعمل.</Notice>}
   {page==='account'?<AccountPage client={client}/>:page==='new'?<ResearchForm client={client} status={status}/>:page==='project'&&id?<ProjectPage key={id} client={client} id={id} tab={tab||'results'} status={status}/>:<Dashboard client={client}/>}
  </main></div>;
}

function Login({client,onDone}:{client:Client;onDone:()=>void}){
 const [code,setCode]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 return <main dir="rtl" className="min-h-screen bg-[#f3f6f4] text-[#1d2b27] grid place-items-center p-4"><form className={`${card} p-6 w-full max-w-sm space-y-5`} onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await client.login(code);onDone();}catch(x){setError((x as Error).message);}finally{setBusy(false);}}}>
  <div><h1 className="text-2xl font-bold text-[#1f6f66]">Creative Radaar</h1><p className="mt-1 text-[#52635c]">ادخل بكودك لتجد مشاريعك ومهامك من أي جهاز.</p></div>
  <Field label="كود الدخول"><input className={field} type="password" autoComplete="current-password" value={code} onChange={e=>setCode(e.target.value)} required/></Field>
  {error&&<Notice kind="error">{error}</Notice>}<button className={`${primary} w-full`} disabled={busy}>{busy?'جارٍ الدخول':'دخول'}</button></form></main>;
}

function Dashboard({client}:{client:Client}){
 const [data,setData]=useState<{projects:any[];jobs:Job[]}|null>(null);const [error,setError]=useState('');const [archived,setArchived]=useState(false);
 const load=useCallback(()=>client.get('/dashboard').then(d=>{setData(d);setError('');}).catch(e=>setError(e.message)),[client]);
 const busy=data?.jobs.some(j=>isActive(j.status));
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{if(!busy)return;const t=setInterval(()=>{if(!document.hidden)void load();},4000);return()=>clearInterval(t);},[busy,load]);
 if(!data)return error?<Notice kind="error">{error}</Notice>:<Loading/>;
 const running=data.jobs.filter(j=>isActive(j.status)),finished=data.jobs.filter(j=>!isActive(j.status)).slice(0,8);const projects=data.projects.filter(p=>Boolean(p.archived_at)===archived);
 const JobRow=({j}:{j:Job})=><li><a href={`#/project/${j.project_id}/results`} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 hover:bg-[#f7faf8]"><span className="font-semibold min-w-0 truncate flex-1 basis-40">{j.project_name}</span><span className="text-sm text-[#52635c] tabular-nums">{j.progress.videos||0} فيديو، {j.progress.images||0} صورة</span><span className="text-sm text-[#52635c]">{date(j.updated_at)}</span><StatusBadge status={j.status} cancelling={j.cancelling}/></a></li>;
 return <>{error&&<Notice kind="error">{error}</Notice>}
  {running.length>0&&<section className="space-y-3"><h2 className="text-lg font-bold">مهام تعمل الآن</h2><ul className={`${card} divide-y divide-[#e8eeeb]`}>{running.map(j=><JobRow key={j.id} j={j}/>)}</ul><p className="text-sm text-[#52635c]">تعمل على السيرفر. تقدر تقفل الموقع وترجع لها من أي جهاز.</p></section>}
  <section className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{archived?'مشاريع مؤرشفة':'مشاريعك'}</h2>{data.projects.some(p=>p.archived_at)&&<button className={secondary} onClick={()=>setArchived(!archived)}>{archived?'المشاريع الحالية':'الأرشيف'}</button>}</div>
   {projects.length?<ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{projects.map(p=><li key={p.id}><a href={`#/project/${p.id}/results`} className={`${card} flex gap-3 p-3 h-full hover:border-[#1f6f66]`}>
    {p.image_id?<PrivateImage client={client} id={p.image_id} alt="" className="size-20 rounded-lg object-contain bg-white shrink-0"/>:<div aria-hidden className="size-20 rounded-lg bg-[#e4eeea] text-[#1f6f66] grid place-items-center text-2xl font-bold shrink-0">{(p.name||'؟').trim()[0]}</div>}
    <div className="min-w-0 space-y-1"><p className="font-semibold truncate">{p.name}</p><p dir="ltr" className="text-sm text-[#52635c] truncate text-right">{p.profile?.searchQuery||''}</p><p className="text-sm text-[#52635c]">{p.jobs} مهمة، {p.selected} مرجع مختار</p></div></a></li>)}</ul>
   :<div className={card}><Empty title={archived?'لا يوجد أرشيف':'ابدأ بأول منتج'}>{!archived&&<><p>ارفع صورة المنتج أو اكتب اسمه، والبحث يكمل على السيرفر.</p><a href="#/new" className={`${primary} mt-4`}>بحث جديد</a></>}</Empty></div>}</section>
  {finished.length>0&&<section className="space-y-3"><h2 className="text-lg font-bold">آخر المهام المنتهية</h2><ul className={`${card} divide-y divide-[#e8eeeb]`}>{finished.map(j=><JobRow key={j.id} j={j}/>)}</ul></section>}
  <p className="text-sm text-[#52635c]">تفضّل الجمع اليدوي من متصفحك؟ <a className="underline text-[#1f6f66]" href="#/extension">استخدم إضافة Chrome الاختيارية</a>.</p></>;
}

/** Turns the optional extension's temporary results into a stored project through the same import path. */
const saveFromExtension=(client:Client)=>async(data:{name:string;searchQuery:string;market:string;videos:ReviewVideo[];photos:ReviewImage[]})=>{
 const items=[...data.videos.map(v=>({asin:v.sourceAsin,title:v.title,sourceUrl:v.sourceUrl,reviewId:v.sourceUrl.match(/customer-reviews\/(R[A-Z0-9]+)/)?.[1],videos:[{url:v.url,poster:v.poster}]})),...data.photos.map(p=>({asin:p.sourceAsin,title:p.title,sourceUrl:p.sourceUrl,images:[p.url]}))];
 const project=await client.post('/projects',{name:(data.name.startsWith('http')?data.searchQuery:data.name).slice(0,120)||'بحث بالإضافة'});
 await client.call('PUT',`/projects/${project.id}/product`,{name:data.name.startsWith('http')?'':data.name,reference:data.name.startsWith('http')?data.name:'',searchQuery:data.searchQuery.replace(/^ASIN: /,''),marketplace:data.market});
 await client.post(`/projects/${project.id}/import`,{items,confirmRights:true,requestId:crypto.randomUUID()});go(`project/${project.id}/results`);
};
