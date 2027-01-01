import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Archive,Check,Download,ExternalLink,HelpCircle,Pause,Pencil,RotateCw,Search,SlidersHorizontal,Square,Star,X} from 'lucide-react';
import {isActive,marketNames,save,thumb,type ApiFailure,type Client,type Job,type Media,type Product} from './api';
import {card,CollectionOff,date,Empty,field,Loading,MatchBadge,Notice,primary,PrivateImage,secondary,StatusBadge} from './ui';
import {ReviewPlayer} from '../ReviewPlayer';
import {ResearchForm} from './ResearchForm';
import {AdsTab} from './AdsTab';
import {ImportPanel} from './ImportPanel';
import {Insights,Factory,Experiments} from './Workspace';

const tabs=[['results','النتائج'],['insights','تحليل المراجعات'],['ads','الإعلانات'],['factory','Creative Factory'],['experiments','التجارب'],['archive','الأرشيف']] as const;
export function ProjectPage({client,id,tab,status}:{client:Client;id:string;tab:string;status:any}){
 const [data,setData]=useState<any>(null);const [error,setError]=useState('');const [editing,setEditing]=useState(false);const [jobId,setJobId]=useState('');
 const load=useCallback(()=>client.get(`/projects/${id}`).then(d=>{setData(d);setError('');}).catch(e=>setError(e.message)),[client,id]);
 useEffect(()=>{void load();},[load]);
 if(!data)return error?<Notice kind="error">{error}</Notice>:<Loading/>;
 const {project,profile}=data;const jobs=data.jobs as Job[];const current=jobs.filter(j=>j.generation===project.generation),old=jobs.filter(j=>j.generation!==project.generation);
 const shown=jobs.find(j=>j.id===jobId)||current.find(j=>j.source!=='revupulse');
 // Reviews added on the ads page have no media, so they never stand in front of a search here.
 if(editing)return <><button className={secondary} onClick={()=>setEditing(false)}>رجوع بدون تغيير</button><ResearchForm client={client} status={status} projectId={id} initial={profile&&{...profile.input,searchQuery:profile.profile.searchQuery,imageId:profile.image_id}}/></>;
 return <div className="space-y-5">
  <section className="flex gap-3 items-start">
   {profile?.image_id&&<PrivateImage client={client} id={profile.image_id} alt="صورتك المرجعية" className="size-16 sm:size-20 rounded-xl object-contain bg-white border border-[#dfe7e3] shrink-0"/>}
   <div className="flex-1 min-w-0"><h1 className="text-xl font-bold leading-8">{project.name}</h1>
    {profile&&<><p dir="ltr" className="text-[#52635c] text-right">{profile.profile.searchQuery||profile.input.asin}</p>{(profile.input.asin||profile.profile.keyFeatures.length>0)&&<p className="text-sm text-[#52635c]">{[profile.input.asin&&`ASIN ${profile.input.asin}`,...profile.profile.keyFeatures].filter(Boolean).join('، ')}</p>}</>}</div>
   <div className="flex gap-2 shrink-0"><button className={`${secondary} !px-3`} aria-label="تعديل المنتج" onClick={()=>setEditing(true)}><Pencil aria-hidden className="size-4"/><span className="hidden sm:inline">تعديل المنتج</span></button>
    <button className={`${secondary} !px-3`} aria-label={project.archived_at?'إرجاع من الأرشيف':'أرشفة'} onClick={async()=>{await client.call('PATCH',`/projects/${id}`,{archived:!project.archived_at});location.hash='#/';}}><Archive aria-hidden className="size-4"/><span className="hidden sm:inline">{project.archived_at?'إرجاع':'أرشفة'}</span></button></div></section>
  {error&&<Notice kind="error">{error}</Notice>}
  {project.archived_at&&<DeleteProject client={client} id={id} name={project.name}/>}
  <nav aria-label="أقسام المشروع" className="flex gap-1 overflow-x-auto border-b border-[#d3ddd8]">{tabs.map(([k,t])=><a key={k} href={`#/project/${id}/${k}`} aria-current={tab===k?'page':undefined} onClick={()=>setJobId('')} className={`px-3 min-h-11 inline-flex items-center whitespace-nowrap border-b-2 -mb-px ${tab===k?'border-[#1f6f66] text-[#1f6f66] font-bold':'border-transparent text-[#52635c]'}`}>{t}</a>)}</nav>
  {tab==='results'&&(shown?<JobView key={shown.id} status={status} client={client} first={shown} jobs={current} onSelect={setJobId} onChange={load} readOnly={shown.generation!==project.generation} projectId={id}/>
   :<div className={card}><Empty title="لا توجد مهمة لهذا المنتج بعد"><button className={`${primary} mt-3`} onClick={()=>setEditing(true)}>راجع المنتج وابدأ</button></Empty><ImportPanel client={client} projectId={id} onDone={load}/></div>)}
  {tab==='ads'&&<AdsTab client={client} id={id}/>}{tab==='insights'&&<Insights client={client} id={id}/>}{tab==='factory'&&<Factory client={client} id={id}/>}{tab==='experiments'&&<Experiments client={client} id={id}/>}
  {tab==='archive'&&<section className="space-y-3"><p className="text-[#52635c]">بحثات نسخ سابقة من المنتج. محفوظة للاطلاع ولا تدخل في التحليل الحالي.</p>{old.length?<ul className={`${card} divide-y divide-[#e8eeeb]`}>{old.map(j=><li key={j.id}><button className="w-full text-right flex flex-wrap items-center gap-3 p-4 hover:bg-[#f7faf8]" onClick={()=>{setJobId(j.id);location.hash=`#/project/${id}/results`;}}><span className="flex-1 font-medium">{data.history.find((h:any)=>h.generation===j.generation)?.profile.name||'منتج سابق'}</span><span className="text-sm text-[#52635c]">{date(j.created_at)}</span><StatusBadge status={j.status}/></button></li>)}</ul>:<div className={card}><Empty title="لا يوجد أرشيف"/></div>}</section>}
 </div>;
}

function JobView({status,client,first,jobs,onSelect,onChange,readOnly,projectId}:{status:any;client:Client;first:Job;jobs:Job[];onSelect:(id:string)=>void;onChange:()=>void;readOnly:boolean;projectId:string}){
 const [job,setJob]=useState(first);const [events,setEvents]=useState<any[]>([]);const [products,setProducts]=useState<Product[]>([]);const [media,setMedia]=useState<Media[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const after=useRef(0);const [ready,setReady]=useState(false);
 const refresh=useCallback(async()=>{
  const [state,results]=await Promise.all([client.get(`/jobs/${first.id}?after=${after.current}`),client.get(`/jobs/${first.id}/results`)]);
  setJob(state.job);if(state.events.length){const last=state.events.at(-1).id;if(last>after.current){after.current=last;setEvents(e=>[...e,...state.events]);}}
  setProducts(results.products);setMedia(results.media);setReady(true);setError('');
 },[client,first.id]);
 const active=isActive(job.status);
 useEffect(()=>{
  let stop=false,timer:ReturnType<typeof setTimeout>;
  const loop=async()=>{if(!document.hidden||!ready)try{await refresh();}catch(e){if(!stop)setError((e as Error).message);}if(!stop&&active)timer=setTimeout(loop,2500);};void loop();
  return()=>{stop=true;clearTimeout(timer);};
 },[refresh,active]);
 const act=async(path:string)=>{setBusy(true);setError('');try{setJob(await client.post(path));await refresh();onChange();}catch(e){setError((e as ApiFailure).message);}finally{setBusy(false);}};
 const [filters,setFilters]=useState({kind:'all',rating:'all',match:'all',market:'all',selected:false});const [limit,setLimit]=useState(12);const [open,setOpen]=useState(false);
 const visible=useMemo(()=>media.filter(m=>m.playback_status!=='invalid'&&(filters.kind==='all'||m.kind===filters.kind)&&(filters.rating==='all'||(filters.rating==='low'?(m.rating??5)<=3:(m.rating??0)>=4))&&(filters.match==='all'||m.match_class===filters.match||(filters.match==='similar'&&['related','unverified'].includes(m.match_class)))&&(filters.market==='all'||m.marketplace===filters.market)&&(!filters.selected||m.selected)),[media,filters]);
 const update=async(m:Media,patch:any)=>{setMedia(l=>l.map(x=>x.id===m.id?{...x,...patch}:x));try{await client.call('PATCH',`/media/${m.id}`,patch);}catch(e){setError((e as Error).message);await refresh();}};
 const more=async()=>{setBusy(true);setError('');try{const j=await client.post(`/projects/${projectId}/jobs`,{mode:job.mode,videos:job.want_videos,images:job.want_images,matchLevel:job.match_level,...(job.mode==='discovery'?{markets:job.markets}:{}),skipSeen:true,requestId:crypto.randomUUID()});onChange();onSelect(j.id);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const download=async(format:'csv'|'html')=>{try{save(await client.blob(`/api/studio/jobs/${job.id}/export?format=${format}`),`creative-radaar-results.${format}`);}catch(e){setError((e as Error).message);}};
 const titles=useMemo(()=>new Map(products.map(p=>[p.marketplace+p.asin,p])),[products]);const found=[...new Set(media.map(m=>m.marketplace))];
 const sameKind=products.filter(p=>p.match_class==='unverified'&&!p.user_confirmed&&p.inspect_status==='pending').length;const waiting=products.filter(p=>['unverified','related'].includes(p.match_class)&&!p.user_confirmed&&p.inspect_status==='pending');const p=job.progress;const imported=job.mode==='import';
 const usable=media.filter(m=>m.playback_status!=='invalid');const similar=(m:Media)=>m.match_class==='related'||m.match_class==='unverified';
 const levels=([['all','الكل',usable.length],['exact','تطابق تام',usable.filter(m=>m.match_class==='exact').length],['close','تطابق قريب',usable.filter(m=>m.match_class==='close').length],['similar','مشابه',usable.filter(similar).length]] as const).filter(([k,,n])=>k==='all'||n>0);
 const used=[filters.kind!=='all',filters.rating!=='all',filters.market!=='all',filters.selected].filter(Boolean).length;
 const goals=(imported?[['فيديو عميل',p.videos||0,0],['صورة عميل',p.images||0,0],['مراجعة',p.reviews||0,0]]:[['فيديو عميل مثبت',p.videos||0,job.want_videos],['صورة عميل',p.images||0,job.want_images]].filter(g=>g[2])) as [string,number,number][];
 // Resuming an exhausted search would only repeat it; the useful next step there is a fresh one that skips what was seen.
 const exhausted=['SOURCE_EXHAUSTED','NO_MEDIA','NO_RESULTS','NO_MATCH'].includes(job.reason_code||'');
 const dropped=[[p.unclassified,'فيديو غير مثبت أنه من عميل'],[p.duplicates,'مكرر'],[p.rejectedProducts,'منتج غير مطابق'],[p.invalid,'ملف لا يعمل']].filter(([n])=>n);
 const confirm=waiting.length>0&&<section id="confirm" className="space-y-3 scroll-mt-20"><h2 className="text-lg font-bold">منتجات تحتاج تأكيدك</h2><p className="text-[#52635c]">لم نجمع منها شيئًا. أكد المنتج الصحيح لنجمع فيديوهاته.</p>{!readOnly&&!active&&sameKind>1&&<div className={`${card} p-4 space-y-3`}><p>{sameKind} منتج من نفس نوع منتجك، لكن صورتها مختلفة عن صورتك. لو يكفيك نفس النوع، افحصها مرة واحدة.</p><button className={`${primary} w-full sm:w-auto`} disabled={busy} onClick={()=>act(`/jobs/${job.id}/confirm-same-kind`)}>افحص الـ{sameKind} كلهم</button></div>}<ul className="space-y-3">{waiting.slice(0,12).map(x=><ProductRow key={x.id} p={x} action={!readOnly&&<button className={primary} disabled={busy} onClick={()=>act(`/jobs/${job.id}/products/${x.id}/confirm`)}>هذا هو المنتج</button>}/>)}</ul></section>;
 // Searches stored before the switch had its own code said CONFIG; on a site with a switch that meant the same thing.
 const collection=Object.values(status?.source?.markets||{})[0] as {state:string;code?:string}|undefined;
 const off=job.status==='blocked'&&(job.reason_code==='SWITCHED_OFF'||(job.reason_code==='CONFIG'&&(collection?.code==='SWITCHED_OFF'||collection?.state==='ready')));
 const refused=job.status==='blocked'&&!off&&job.reason_code!=='CONFIG';
 return <div className="space-y-5">
  <section className={`${card} p-4 space-y-3`}>
   <div className="flex flex-wrap gap-x-8 gap-y-3" aria-live="polite">{goals.map(([label,have,want])=><div key={label} className="flex-1 min-w-40"><p><strong className="text-2xl tabular-nums">{have}{want?` من ${want}`:''}</strong> <span className="text-[#52635c]">{label}</span></p>{want>0&&<div role="progressbar" aria-label={label} aria-valuenow={have} aria-valuemin={0} aria-valuemax={want} className="h-2 mt-1.5 rounded-full bg-[#dfe7e3] overflow-hidden"><div className="h-full rounded-full bg-[#1f6f66] transition-[width] motion-reduce:transition-none" style={{width:`${Math.min(100,have/want*100)}%`}}/></div>}</div>)}</div>
   <div className="flex flex-wrap items-center gap-2"><StatusBadge status={job.status} cancelling={job.cancelling} label={off?'لم يبدأ':refused?'المصدر رفض':undefined}/>
    {active?<span className="text-[#52635c] flex-1 min-w-48">{p.current?<>يفحص <span dir="auto">{p.current}</span>. </>:null}تقدر تقفل الصفحة.</span>:<span className="text-sm text-[#52635c] flex-1 min-w-48">{imported?'استيراد':job.mode==='exact'?'هذا المنتج فقط':job.markets.map(m=>marketNames[m]).join('، ')}، {date(job.created_at)}</span>}
    {active&&!job.cancelling&&<button className={secondary} disabled={busy} onClick={()=>act(`/jobs/${job.id}/pause`)}><Pause aria-hidden className="size-4"/>إيقاف مؤقت</button>}
    {active&&!job.cancelling&&<button className={secondary} disabled={busy} onClick={()=>act(`/jobs/${job.id}/cancel`)}><Square aria-hidden className="size-4"/>إلغاء</button>}
    {!active&&!readOnly&&job.status!=='completed'&&!exhausted&&<button className={secondary} disabled={busy} onClick={()=>act(`/jobs/${job.id}/resume`)}><RotateCw aria-hidden className="size-4"/>استكمال</button>}
    {!active&&!readOnly&&job.mode==='discovery'&&media.length>0&&<button className={secondary} disabled={busy} onClick={()=>void more()}><Search aria-hidden className="size-4"/>ابحث عن نتائج جديدة</button>}</div>
   {off?collection?.state==='ready'?<Notice>الجمع التلقائي يعمل الآن. اضغط «استكمال» ليبدأ البحث.</Notice>:<CollectionOff admin={status?.admin}/>
   :refused?<Notice kind="error"><strong>أمازون لم يسمح بالقراءة، فتوقفنا.</strong> {(job.reason||'').replace(/[.]?$/,'.')} لن نتجاوز المنع. {job.mode==='discovery'&&job.markets.length>1?'اضغط «استكمال» ليكمل البحث في باقي المتاجر؛ المتجر الذي رفض يُترك نصف ساعة.':'تقدر تجرب «استكمال» بعد نصف ساعة، أو تختار متجرًا آخر.'}</Notice>
   :job.reason&&(['failed','blocked'].includes(job.status)||!usable.length?<Notice kind={['failed','blocked'].includes(job.status)?'error':'warn'}>{job.reason}</Notice>:!exhausted&&<p>{job.reason}</p>)}
   {exhausted&&usable.length>0&&<p className="text-[#52635c]">لم نجد ميديا مثبتة أكثر في المنتجات المقبولة، فتركنا الباقي فارغًا.</p>}
   {error&&<Notice kind="error">{error}</Notice>}
   {waiting.length>0&&usable.length>0&&<a href="#confirm" className="inline-flex items-center min-h-11 underline text-[#1f6f66]" onClick={e=>{e.preventDefault();document.getElementById('confirm')?.scrollIntoView({behavior:'smooth'});}}>{waiting.length} منتج يحتاج تأكيدك</a>}
   <details><summary className="cursor-pointer min-h-9 flex items-center text-sm text-[#52635c]">تفاصيل المهمة</summary><div className="space-y-3 pt-2 text-sm">
    <p>{imported?'':`فحصنا ${p.inspected||0} منتج من ${p.products||0} وجدناها. `}تأكدنا أن {p.playable||0} ملف يعمل.</p>{dropped.length>0&&<p>استبعدنا: {dropped.map(([n,t])=>`${n} ${t}`).join('، ')}.</p>}
    {jobs.length>1&&<label className="flex items-center gap-2">مهمة أخرى لنفس المنتج<select className={`${field} max-w-64`} value={first.id} onChange={e=>onSelect(e.target.value)}>{jobs.map(j=><option key={j.id} value={j.id}>{date(j.created_at)}، {j.mode==='import'?'استيراد':'بحث'}</option>)}</select></label>}
    {events.length>0&&<ul className="space-y-1.5">{events.map(e=><li key={e.id}><span className="text-[#52635c]">{date(e.at)}</span> {e.message}</li>)}</ul>}</div></details>
  </section>
  {!readOnly&&!active&&(job.status==='blocked'||imported)&&<ImportPanel client={client} projectId={projectId} open={job.status==='blocked'&&!off} onDone={()=>{onSelect('');onChange();}}/>}
  {!usable.length&&confirm}
  {media.length>0&&<section aria-label="ميديا العملاء" className="space-y-3">
   <div className="flex items-center gap-2"><div role="group" aria-label="درجة التطابق" className="flex gap-2 overflow-x-auto flex-1 min-w-0 py-0.5">{levels.map(([k,t,n])=><button key={k} aria-pressed={filters.match===k} className={`min-h-11 px-3.5 rounded-lg border whitespace-nowrap ${filters.match===k?'border-[#1f6f66] bg-[#1f6f66] text-white':'border-[#cfd9d4] bg-white'}`} onClick={()=>{setFilters({...filters,match:k});setLimit(12);}}>{t} <span className="tabular-nums">{n}</span></button>)}</div>
    <button className={`${secondary} !px-3 shrink-0`} aria-expanded={open} aria-label="فلاتر وتصدير" onClick={()=>setOpen(!open)}><SlidersHorizontal aria-hidden className="size-4"/><span className="hidden sm:inline">فلاتر وتصدير</span>{used>0&&<span className="tabular-nums">({used})</span>}</button></div>
   {open&&<div className={`${card} p-3 flex flex-wrap items-center gap-3`}>
    <select aria-label="نوع الميديا" className={`${field} !w-auto`} value={filters.kind} onChange={e=>setFilters({...filters,kind:e.target.value})}><option value="all">فيديوهات وصور</option><option value="video">فيديوهات</option><option value="image">صور</option></select>
    <select aria-label="التقييم" className={`${field} !w-auto`} value={filters.rating} onChange={e=>setFilters({...filters,rating:e.target.value})}><option value="all">كل التقييمات</option><option value="low">3 نجوم أو أقل</option><option value="high">4 نجوم أو أكثر</option></select>
    {found.length>1&&<select aria-label="المتجر" className={`${field} !w-auto`} value={filters.market} onChange={e=>setFilters({...filters,market:e.target.value})}><option value="all">كل المتاجر</option>{found.map(m=><option key={m} value={m}>{marketNames[m]}</option>)}</select>}
    <label className="flex items-center gap-2 min-h-11"><input type="checkbox" className="size-4" checked={filters.selected} onChange={e=>setFilters({...filters,selected:e.target.checked})}/>المختارة فقط</label>
    <div className="flex items-center gap-2 sm:mr-auto"><span className="text-sm text-[#52635c]">تصدير كل النتائج</span><button className={secondary} onClick={()=>void download('csv')}><Download aria-hidden className="size-4"/>CSV</button><button className={secondary} onClick={()=>void download('html')}><Download aria-hidden className="size-4"/>HTML</button></div></div>}
   {(used>0||filters.match!=='all')&&<p role="status" className="text-sm text-[#52635c]">{visible.length} نتيجة بهذه الفلاتر</p>}
   {visible.length?<ul className="grid grid-cols-2 lg:grid-cols-4 md:grid-cols-3 gap-3 sm:gap-4">{visible.slice(0,limit).map(m=><MediaCard key={m.id} client={client} m={m} product={titles.get(m.marketplace+m.asin)} onUpdate={x=>update(m,x)}/>)}</ul>:<div className={card}><Empty title="لا توجد نتائج بهذه الفلاتر"/></div>}{visible.length>limit&&<button className={`${secondary} w-full`} onClick={()=>setLimit(limit+12)}>عرض المزيد ({visible.length-limit})</button>}</section>}
  {usable.length>0&&confirm}
  {products.length>0&&!imported&&<details className={`${card} p-4`}><summary className="cursor-pointer font-bold min-h-11 flex items-center">كل المنتجات التي وجدناها ({products.length})</summary><ul className="space-y-3 pt-3">{products.map(x=><ProductRow key={x.id} p={x}/>)}</ul></details>}
  {ready&&!active&&!media.length&&!waiting.length&&job.status!=='blocked'&&<div className={card}><Empty title="لم نجمع ميديا في هذه المهمة">{job.reason}</Empty></div>}
 </div>;
}

const ReasonIcon=({ok}:{ok:boolean|null})=>ok===true?<Check aria-label="مؤكد" className="size-4 text-emerald-700 shrink-0 mt-1"/>:ok===false?<X aria-label="مختلف" className="size-4 text-red-700 shrink-0 mt-1"/>:<HelpCircle aria-label="غير مؤكد" className="size-4 text-amber-700 shrink-0 mt-1"/>;
function ProductRow({p,action}:{p:Product;action?:React.ReactNode}){
 return <li className="border border-[#dfe7e3] bg-white rounded-lg p-3 flex flex-wrap sm:flex-nowrap gap-4">
  {p.image_url?<img src={thumb(p.image_url)} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-24 object-contain shrink-0"/>:<div className="size-24 bg-[#eef3f0] rounded grid place-items-center text-sm text-[#52635c] shrink-0">بلا صورة</div>}
  <div className="flex-1 min-w-52 space-y-2"><p dir="auto" className="font-medium line-clamp-2 text-right">{p.title}</p><div className="flex flex-wrap gap-2 items-center text-sm"><MatchBadge value={p.match_class}/>{p.user_confirmed&&<span className="text-emerald-800">أكدته بنفسك</span>}<a className="inline-flex items-center gap-1 underline text-[#1f6f66]" href={p.url} target="_blank" rel="noreferrer"><span dir="ltr">{p.asin}</span><ExternalLink aria-hidden className="size-3.5"/></a><span className="text-[#52635c]">{marketNames[p.marketplace]}</span>{p.ratings_count>0&&<span className="text-[#52635c]">{p.ratings_count.toLocaleString('ar-EG')} تقييم</span>}</div>
   <ul className="text-sm space-y-1">{p.match_reasons.map((r,i)=><li key={i} className="flex gap-1.5"><ReasonIcon ok={r.ok}/><span>{r.text}</span></li>)}</ul>{p.inspect_note&&<p className="text-sm text-[#52635c]">{p.inspect_note}</p>}</div>
  {action&&<div className="self-center w-full sm:w-auto [&>button]:w-full">{action}</div>}</li>;
}

const tagFields=[['format','صيغة الفيديو','UGC، قبل وبعد، فتح كرتونة'],['camera','زاوية التصوير','سيلفي، من فوق، قريبة'],['demo','طريقة العرض','تركيب، اختبار تحميل'],['hook','أول 3 ثوانٍ','ماذا يحدث أو يُقال']] as const;
function MediaCard({client,m,product,onUpdate}:{client:Client;m:Media;product?:Product;onUpdate:(patch:any)=>void}){
 const [failed,setFailed]=useState(false);const [tags,setTags]=useState(m.tags);const [saved,setSaved]=useState(true);const previewable=m.playback_status!=='external';
 return <li className={`${card} overflow-hidden flex flex-col min-w-0 ${m.selected?'ring-2 ring-[#1f6f66]':''}`}>
  <div className="relative bg-[#e9efec] aspect-[4/5] grid place-items-center overflow-hidden">
   {failed||!previewable?<p className="p-3 text-center text-sm text-[#52635c]">{previewable?'تعذرت المعاينة الآن. افتحه من المصدر.':m.playback_note}</p>
    :m.kind==='image'?<img src={thumb(m.url)} alt={m.title||'صورة عميل'} loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-contain" onError={()=>setFailed(true)}/>
    :<div className="w-full h-full [&>div]:h-full [&>div]:rounded-none [&_video]:w-full [&_video]:h-full [&_video]:object-contain"><ReviewPlayer api={client.base} token={client.token} video={{url:m.url,type:m.format as 'mp4'|'hls',poster:m.poster||undefined,title:m.title||undefined,sourceAsin:m.asin,sourceUrl:m.source_url,customerReview:true}} onAuthExpired={client.onExpired} onFailed={()=>setFailed(true)}/></div>}
   <span className="absolute top-2 right-2 pointer-events-none"><MatchBadge value={m.match_class}/></span>
  </div>
  <div className="p-2.5 sm:p-3 gap-2 flex-1 flex flex-col"><p dir="auto" className="font-medium line-clamp-2 text-right leading-6">{m.title||(m.kind==='video'?'فيديو عميل':'صورة عميل')}</p>
   <p className="text-sm text-[#52635c] flex flex-wrap gap-x-2 items-center">{m.rating&&<span className="inline-flex items-center gap-0.5" aria-label={`تقييم ${m.rating} من 5`}>{m.rating}<Star aria-hidden className="size-3.5 fill-amber-400 text-amber-500"/></span>}<span>{marketNames[m.marketplace]}</span>{m.rights!=='reference_only'&&<span>{m.rights==='owned'?'ملكك':'مرخّص لك'}</span>}{m.playback_status==='unverified'&&<span className="text-amber-900" title={m.playback_note||''}>لم نتأكد أنه يعمل</span>}</p>
   <details className="text-sm mt-auto"><summary className="cursor-pointer min-h-9 flex items-center text-[#1f6f66]">{m.kind==='video'?'تفاصيل وملاحظات':'تفاصيل'}</summary><div className="space-y-2 pt-1">{product&&<div className="flex gap-2">{product.image_url&&<img src={thumb(product.image_url)} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-14 object-contain shrink-0"/>}<p dir="auto" className="text-right min-w-0 break-words">{product.title}</p></div>}<p>درجة التطابق {m.match_score} من 100</p><p dir="ltr" className="text-right break-all">{[m.asin,m.review_id&&!m.review_id.startsWith('local-')&&m.review_id].filter(Boolean).join(' / ')}</p>{m.review_date&&<p dir="auto">{m.review_date}</p>}{/^https:/.test(m.url)&&<a className="underline text-[#1f6f66] inline-flex min-h-9 items-center" href={m.url} target="_blank" rel="noreferrer">رابط ملف {m.kind==='video'?'الفيديو':'الصورة'}</a>}{m.rights==='reference_only'&&<p>للاطلاع كمرجع فقط</p>}
    {m.kind==='video'&&<>{tagFields.map(([k,l,h])=><label key={k} className="block">{l}<input className={`${field} text-base`} placeholder={h} value={tags[k]||''} maxLength={200} onChange={e=>{setTags({...tags,[k]:e.target.value});setSaved(false);}}/></label>)}<button className={secondary} disabled={saved} onClick={()=>{onUpdate({tags});setSaved(true);}}>{saved?'محفوظة':'حفظ الملاحظات'}</button></>}</div></details>
   <div className="flex items-center gap-2"><button aria-pressed={m.selected} className={`${m.selected?primary:secondary} flex-1 !px-2 text-sm sm:text-base`} onClick={()=>onUpdate({selected:!m.selected})}>{m.selected?<><Check aria-hidden className="size-4"/>في المراجع</>:'أضف للمراجع'}</button><a className={`${secondary} !px-3`} aria-label="افتح المراجعة على أمازون" title="المصدر" href={m.source_url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden className="size-4"/></a></div></div></li>;
}

function DeleteProject({client,id,name}:{client:Client;id:string;name:string}){
 const [asked,setAsked]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 return <div className={`${card} p-4 flex flex-wrap items-center gap-3`}>{asked?<><p className="flex-1 min-w-56">حذف «{name}» يمسح صوره ونتائجه وتحليله وتجاربه نهائيًا، ولا يمكن استرجاعها.</p>
  <button className={`${secondary} !text-red-800 !border-red-300`} disabled={busy} onClick={async()=>{setBusy(true);try{await client.call('DELETE',`/projects/${id}`);location.hash='#/';}catch(e){setError((e as Error).message);setBusy(false);}}}>احذف نهائيًا</button><button className={secondary} disabled={busy} onClick={()=>setAsked(false)}>تراجع</button></>
  :<><p className="flex-1 min-w-40 text-[#52635c]">هذا المشروع في الأرشيف.</p><button className={`${secondary} !text-red-800`} onClick={()=>setAsked(true)}>حذف المشروع</button></>}{error&&<Notice kind="error">{error}</Notice>}</div>;
}
