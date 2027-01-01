import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Check,Download,ExternalLink,HelpCircle,Pencil,RotateCw,Square,X} from 'lucide-react';
import {isActive,marketNames,save,thumb,type ApiFailure,type Client,type Job,type Media,type Product} from './api';
import {card,date,Empty,field,Loading,MatchBadge,Notice,primary,PrivateImage,secondary,StatusBadge} from './ui';
import {ReviewPlayer} from '../ReviewPlayer';
import {ResearchForm} from './ResearchForm';
import {ImportPanel} from './ImportPanel';
import {Insights,Factory,Experiments} from './Workspace';

const tabs=[['results','النتائج'],['insights','تحليل المراجعات'],['factory','Creative Factory'],['experiments','التجارب'],['archive','الأرشيف']] as const;
export function ProjectPage({client,id,tab,status}:{client:Client;id:string;tab:string;status:any}){
 const [data,setData]=useState<any>(null);const [error,setError]=useState('');const [editing,setEditing]=useState(false);const [jobId,setJobId]=useState('');
 const load=useCallback(()=>client.get(`/projects/${id}`).then(d=>{setData(d);setError('');}).catch(e=>setError(e.message)),[client,id]);
 useEffect(()=>{void load();},[load]);
 if(!data)return error?<Notice kind="error">{error}</Notice>:<Loading/>;
 const {project,profile}=data;const jobs=data.jobs as Job[];const current=jobs.filter(j=>j.generation===project.generation),old=jobs.filter(j=>j.generation!==project.generation);
 const shown=jobs.find(j=>j.id===jobId)||current[0];
 if(editing)return <><button className={secondary} onClick={()=>setEditing(false)}>رجوع بدون تغيير</button><ResearchForm client={client} status={status} projectId={id} initial={profile&&{...profile.input,searchQuery:profile.profile.searchQuery,imageId:profile.image_id}}/></>;
 return <div className="space-y-5">
  <section className="flex flex-wrap gap-4 items-start">
   {profile?.image_id&&<PrivateImage client={client} id={profile.image_id} alt="صورتك المرجعية" className="size-24 rounded-xl object-contain bg-white border border-[#dfe7e3]"/>}
   <div className="flex-1 min-w-52 space-y-1.5"><h1 className="text-xl font-bold leading-8">{project.name}</h1>
    {profile&&<><p dir="ltr" className="text-[#52635c] text-right">{profile.profile.searchQuery||profile.input.asin}</p>
     <p className="text-sm text-[#52635c]">{[marketNames[profile.input.marketplace as keyof typeof marketNames],profile.input.asin&&`ASIN ${profile.input.asin}`,profile.profile.familyLabel,...profile.profile.keyFeatures].filter(Boolean).join('، ')}</p></>}</div>
   <div className="flex gap-2"><button className={secondary} onClick={()=>setEditing(true)}><Pencil aria-hidden className="size-4"/>تعديل المنتج</button>
    <button className={secondary} onClick={async()=>{await client.call('PATCH',`/projects/${id}`,{archived:!project.archived_at});location.hash='#/';}}>{project.archived_at?'إرجاع':'أرشفة'}</button></div></section>
  {error&&<Notice kind="error">{error}</Notice>}
  <nav aria-label="أقسام المشروع" className="flex gap-1 overflow-x-auto border-b border-[#d3ddd8]">{tabs.map(([k,t])=><a key={k} href={`#/project/${id}/${k}`} aria-current={tab===k?'page':undefined} onClick={()=>setJobId('')} className={`px-3 min-h-11 inline-flex items-center whitespace-nowrap border-b-2 -mb-px ${tab===k?'border-[#1f6f66] text-[#1f6f66] font-bold':'border-transparent text-[#52635c]'}`}>{t}</a>)}</nav>
  {tab==='results'&&(shown?<JobView key={shown.id} client={client} first={shown} jobs={current} onSelect={setJobId} onChange={load} readOnly={shown.generation!==project.generation} projectId={id}/>
   :<div className={card}><Empty title="لا توجد مهمة لهذا المنتج بعد"><button className={`${primary} mt-3`} onClick={()=>setEditing(true)}>راجع المنتج وابدأ</button></Empty><ImportPanel client={client} projectId={id} onDone={load}/></div>)}
  {tab==='insights'&&<Insights client={client} id={id}/>}{tab==='factory'&&<Factory client={client} id={id}/>}{tab==='experiments'&&<Experiments client={client} id={id}/>}
  {tab==='archive'&&<section className="space-y-3"><p className="text-[#52635c]">بحثات نسخ سابقة من المنتج. محفوظة للاطلاع ولا تدخل في التحليل الحالي.</p>{old.length?<ul className={`${card} divide-y divide-[#e8eeeb]`}>{old.map(j=><li key={j.id}><button className="w-full text-right flex flex-wrap items-center gap-3 p-4 hover:bg-[#f7faf8]" onClick={()=>{setJobId(j.id);location.hash=`#/project/${id}/results`;}}><span className="flex-1 font-medium">{data.history.find((h:any)=>h.generation===j.generation)?.profile.name||'منتج سابق'}</span><span className="text-sm text-[#52635c]">{date(j.created_at)}</span><StatusBadge status={j.status}/></button></li>)}</ul>:<div className={card}><Empty title="لا يوجد أرشيف"/></div>}</section>}
 </div>;
}

function JobView({client,first,jobs,onSelect,onChange,readOnly,projectId}:{client:Client;first:Job;jobs:Job[];onSelect:(id:string)=>void;onChange:()=>void;readOnly:boolean;projectId:string}){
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
 const [filters,setFilters]=useState({kind:'all',rating:'all',match:'all',market:'all',selected:false});const [limit,setLimit]=useState(12);
 const visible=useMemo(()=>media.filter(m=>m.playback_status!=='invalid'&&(filters.kind==='all'||m.kind===filters.kind)&&(filters.rating==='all'||(filters.rating==='low'?(m.rating??5)<=3:(m.rating??0)>=4))&&(filters.match==='all'||m.match_class===filters.match||(filters.match==='similar'&&['related','unverified'].includes(m.match_class)))&&(filters.market==='all'||m.marketplace===filters.market)&&(!filters.selected||m.selected)),[media,filters]);
 const update=async(m:Media,patch:any)=>{setMedia(l=>l.map(x=>x.id===m.id?{...x,...patch}:x));try{await client.call('PATCH',`/media/${m.id}`,patch);}catch(e){setError((e as Error).message);await refresh();}};
 const more=async()=>{setBusy(true);setError('');try{const j=await client.post(`/projects/${projectId}/jobs`,{mode:job.mode,videos:job.want_videos,images:job.want_images,matchLevel:job.match_level,...(job.mode==='discovery'?{markets:job.markets}:{}),skipSeen:true,requestId:crypto.randomUUID()});onChange();onSelect(j.id);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const download=async(format:'csv'|'html')=>{try{save(await client.blob(`/api/studio/jobs/${job.id}/export?format=${format}`),`creative-radaar-results.${format}`);}catch(e){setError((e as Error).message);}};
 const titles=useMemo(()=>new Map(products.map(p=>[p.marketplace+p.asin,p.title])),[products]);const found=[...new Set(media.map(m=>m.marketplace))];
 const waiting=products.filter(p=>['unverified','related'].includes(p.match_class)&&!p.user_confirmed&&p.inspect_status==='pending');const p=job.progress;const imported=job.mode==='import';
 return <div className="space-y-6">
  <section className={`${card} p-4 sm:p-5 space-y-4`} aria-live="polite">
   <div className="flex flex-wrap items-center gap-3"><StatusBadge status={job.status} cancelling={job.cancelling}/><span className="text-sm text-[#52635c]">{imported?'استيراد':job.mode==='exact'?'هذا المنتج فقط':`بحث في ${job.markets.map(m=>marketNames[m]).join('، ')}`}، بدأت {date(job.created_at)}</span>
    <div className="mr-auto flex gap-2">{active&&!job.cancelling&&<button className={secondary} disabled={busy} onClick={()=>act(`/jobs/${job.id}/cancel`)}><Square aria-hidden className="size-4"/>إلغاء</button>}
     {!active&&!readOnly&&job.status!=='completed'&&<button className={secondary} disabled={busy} onClick={()=>act(`/jobs/${job.id}/resume`)}><RotateCw aria-hidden className="size-4"/>استكمال</button>}
     {!active&&!readOnly&&job.mode==='discovery'&&media.length>0&&<button className={secondary} disabled={busy} onClick={()=>void more()}>ابحث عن نتائج جديدة</button>}</div></div>
   <dl className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#dfe7e3] border border-[#dfe7e3] rounded-lg overflow-hidden">{[['فيديوهات عملاء مثبتة',imported?p.videos||0:job.want_videos?`${p.videos||0} من ${job.want_videos}`:'غير مطلوبة'],['صور',imported?p.images||0:job.want_images?`${p.images||0} من ${job.want_images}`:'غير مطلوبة'],[imported?'مراجعات محفوظة':'منتجات فُحصت',imported?p.reviews||0:`${p.inspected||0} من ${p.products||0} وجدناها`],['ملفات تأكدنا أنها تعمل',p.playable||0]].map(([l,v])=><div key={l as string} className="bg-white p-3"><dt className="text-sm text-[#52635c]">{l}</dt><dd className="font-bold text-lg tabular-nums">{v}</dd></div>)}</dl>
   {active&&<p className="text-[#52635c]">{p.current?<>يفحص الآن: <span dir="auto">{p.current}</span>. </>:null}المهمة تعمل على السيرفر، وتقدر تقفل الصفحة.</p>}
   {job.reason&&<Notice kind={['failed','blocked'].includes(job.status)?'error':'warn'}>{job.reason}{(p.invalid||p.rejectedProducts||p.unclassified||p.duplicates)?<span className="block text-sm mt-1">استبعدنا {p.rejectedProducts||0} منتج غير مطابق، و{p.unclassified||0} فيديو غير مثبت أنه من عميل، و{p.duplicates||0} مكرر، و{p.invalid||0} ملف لا يعمل.</span>:null}</Notice>}
   {error&&<Notice kind="error">{error}</Notice>}
   {events.length>0&&<details><summary className="cursor-pointer min-h-11 flex items-center text-[#52635c]">سجل المهمة ({events.length})</summary><ul className="space-y-1.5 text-sm">{events.map(e=><li key={e.id}><span className="text-[#52635c]">{date(e.at)}</span> {e.message}</li>)}</ul></details>}
   {jobs.length>1&&<label className="flex items-center gap-2 text-sm">مهمة أخرى لنفس المنتج<select className={`${field} max-w-64`} value={first.id} onChange={e=>onSelect(e.target.value)}>{jobs.map(j=><option key={j.id} value={j.id}>{date(j.created_at)}، {j.mode==='import'?'استيراد':'بحث'}</option>)}</select></label>}
  </section>
  {!readOnly&&!active&&(job.status==='blocked'||imported)&&<ImportPanel client={client} projectId={projectId} open={job.status==='blocked'} onDone={()=>{onSelect('');onChange();}}/>}
  {waiting.length>0&&<section className="space-y-3"><h2 className="text-lg font-bold">منتجات تحتاج تأكيدك</h2><p className="text-[#52635c]">لم نجمع منها شيئًا. أكد المنتج الصحيح لنجمع مراجعاته.</p><ul className="space-y-3">{waiting.slice(0,12).map(x=><ProductRow key={x.id} p={x} action={!readOnly&&<button className={primary} disabled={busy} onClick={()=>act(`/jobs/${job.id}/products/${x.id}/confirm`)}>هذا هو المنتج</button>}/>)}</ul></section>}
  {media.length>0&&<section className="space-y-4"><div className="flex flex-wrap items-center gap-3"><h2 className="text-lg font-bold ml-auto">ميديا العملاء <span className="font-normal text-[#52635c]">({visible.length})</span></h2>
    <select aria-label="نوع الميديا" className={`${field} !w-auto`} value={filters.kind} onChange={e=>setFilters({...filters,kind:e.target.value})}><option value="all">الكل</option><option value="video">فيديوهات</option><option value="image">صور</option></select>
    <select aria-label="التقييم" className={`${field} !w-auto`} value={filters.rating} onChange={e=>setFilters({...filters,rating:e.target.value})}><option value="all">كل التقييمات</option><option value="low">3 نجوم أو أقل</option><option value="high">4 نجوم أو أكثر</option></select>
    {!imported&&<select aria-label="درجة التطابق" className={`${field} !w-auto`} value={filters.match} onChange={e=>setFilters({...filters,match:e.target.value})}><option value="all">كل درجات التطابق</option><option value="exact">تطابق تام</option><option value="close">تطابق قريب</option><option value="similar">مشابه</option></select>}
    {found.length>1&&<select aria-label="المتجر" className={`${field} !w-auto`} value={filters.market} onChange={e=>setFilters({...filters,market:e.target.value})}><option value="all">كل المتاجر</option>{found.map(m=><option key={m} value={m}>{marketNames[m]}</option>)}</select>}
    <label className="flex items-center gap-2 min-h-11"><input type="checkbox" className="size-4" checked={filters.selected} onChange={e=>setFilters({...filters,selected:e.target.checked})}/>المختارة فقط</label>
    <button className={secondary} onClick={()=>void download('csv')}><Download aria-hidden className="size-4"/>CSV</button><button className={secondary} onClick={()=>void download('html')}><Download aria-hidden className="size-4"/>HTML</button></div>
   {visible.length?<ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{visible.slice(0,limit).map(m=><MediaCard key={m.id} client={client} m={m} product={titles.get(m.marketplace+m.asin)} onUpdate={x=>update(m,x)}/>)}</ul>:<div className={card}><Empty title="لا توجد نتائج بهذه الفلاتر"/></div>}{visible.length>limit&&<button className={`${secondary} w-full`} onClick={()=>setLimit(limit+12)}>عرض المزيد ({visible.length-limit})</button>}</section>}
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
function MediaCard({client,m,product,onUpdate}:{client:Client;m:Media;product?:string;onUpdate:(patch:any)=>void}){
 const [failed,setFailed]=useState(false);const [tags,setTags]=useState(m.tags);const [saved,setSaved]=useState(true);const previewable=m.playback_status!=='external';
 return <li className={`${card} overflow-hidden flex flex-col ${m.selected?'ring-2 ring-[#1f6f66]':''}`}>
  <div className="bg-[#e9efec] aspect-[4/3] grid place-items-center overflow-hidden">
   {failed||!previewable?<p className="p-4 text-center text-[#52635c]">{previewable?'تعذرت المعاينة الآن. افتحه من المصدر.':m.playback_note}</p>
    :m.kind==='image'?<img src={thumb(m.url)} alt={m.title||'صورة عميل'} loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-contain" onError={()=>setFailed(true)}/>
    :<div className="w-full h-full [&>div]:h-full [&_video]:w-full [&_video]:h-full [&_video]:object-contain"><ReviewPlayer api={client.base} token={client.token} video={{url:m.url,type:m.format as 'mp4'|'hls',poster:m.poster||undefined,title:m.title||undefined,sourceAsin:m.asin,sourceUrl:m.source_url,customerReview:true}} onAuthExpired={client.onExpired} onFailed={()=>setFailed(true)}/></div>}
  </div>
  <div className="p-3 space-y-2.5 flex-1 flex flex-col"><p dir="auto" className="font-medium line-clamp-2 text-right">{m.title||(m.kind==='video'?'فيديو عميل':'صورة عميل')}</p>
   <p className="text-sm text-[#52635c]">{[m.rating&&`تقييم ${m.rating} من 5`,m.review_date,marketNames[m.marketplace]].filter(Boolean).join('، ')}</p>
   {product&&<p dir="auto" className="text-sm text-[#52635c] line-clamp-1 text-right">{product}</p>}<p dir="ltr" className="text-sm text-[#52635c] text-right break-all">{[m.asin,m.review_id&&!m.review_id.startsWith('local-')&&m.review_id].filter(Boolean).join(' / ')}</p>
   <div className="flex flex-wrap gap-2 text-sm"><MatchBadge value={m.match_class}/><span className="rounded-md px-2 py-0.5 bg-slate-100 text-slate-700">{m.rights==='reference_only'?'مرجع فقط':m.rights==='owned'?'ملكك':'مرخّص لك'}</span>{m.playback_status==='unverified'&&<span className="rounded-md px-2 py-0.5 bg-amber-50 text-amber-900" title={m.playback_note||''}>لم نتأكد أنه يعمل</span>}</div>
   {m.kind==='video'&&<details className="text-sm"><summary className="cursor-pointer min-h-9 flex items-center text-[#1f6f66]">سجّل ملاحظات المشاهدة</summary><div className="space-y-2 pt-1">{tagFields.map(([k,l,h])=><label key={k} className="block">{l}<input className={`${field} text-base`} placeholder={h} value={tags[k]||''} maxLength={200} onChange={e=>{setTags({...tags,[k]:e.target.value});setSaved(false);}}/></label>)}<button className={secondary} disabled={saved} onClick={()=>{onUpdate({tags});setSaved(true);}}>{saved?'محفوظة':'حفظ الملاحظات'}</button></div></details>}
   <div className="flex items-center gap-2 mt-auto pt-1"><button aria-pressed={m.selected} className={`${m.selected?primary:secondary} flex-1`} onClick={()=>onUpdate({selected:!m.selected})}>{m.selected?<><Check aria-hidden className="size-4"/>في المراجع</>:'أضف للمراجع'}</button><a className={secondary} href={m.source_url} target="_blank" rel="noreferrer">المصدر<ExternalLink aria-hidden className="size-4"/></a></div></div></li>;
}
