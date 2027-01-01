import React,{useEffect,useRef,useState} from 'react';
import {Check,ImagePlus,Search,X} from 'lucide-react';
import {marketNames,shrinkImage,type ApiFailure,type Client,type Marketplace,type MatchLevel} from './api';
import {card,CollectionOff,Field,field,Notice,primary,PrivateImage,secondary} from './ui';
import {translateProductName,hasArabic} from '../translateProduct';
import {suggestNames} from '../productVision';
import {canonicalScores,visualLabels} from '../productIdentity';
import {amazonProductName} from '../amazonProductName';
import {familyOf} from '../../backend/src/matching/families';

type Target={projectId?:string;initial?:any};
export function ResearchForm({client,status,projectId,initial}:{client:Client;status:any}&Target){
 const [name,setName]=useState(initial?.name||'');const [reference,setReference]=useState(initial?.reference||'');const [query,setQuery]=useState(initial?.searchQuery||'');const [markets,setMarkets]=useState<Marketplace[]>([initial?.marketplace||'amazon.com']);const market=markets[0];
 const [kind,setKind]=useState<'videos'|'images'|'both'>('videos');const [videos,setVideos]=useState(20);const [images,setImages]=useState(20);const [mode,setMode]=useState<'discovery'|'exact'>('discovery');
 const [editQuery,setEditQuery]=useState(false);const [level,setLevel]=useState<MatchLevel>('near');
 const [details,setDetails]=useState<Record<string,string>>(initial?.attributes||{});const [photo,setPhoto]=useState<Blob|null>(null);const [preview,setPreview]=useState('');const [strict,setStrict]=useState(true);const [kept,setKept]=useState<string>(initial?.imageId||'');
 const [guess,setGuess]=useState<{state:'idle'|'busy'|'done'|'failed';text?:string;options?:string[]}>({state:'idle'});
 const [busy,setBusy]=useState('');const [error,setError]=useState('');const [conflict,setConflict]=useState('');
 // Created once per form, so pressing the button twice cannot start two jobs or two projects.
 const request=useRef(crypto.randomUUID());const made=useRef(projectId||'');const vision=useRef<AbortController|null>(null);
 useEffect(()=>()=>{vision.current?.abort();},[]);
 useEffect(()=>{if(!photo){setPreview('');return;}const url=URL.createObjectURL(photo);setPreview(url);return()=>URL.revokeObjectURL(url);},[photo]);
 const analyse=async(image:Blob)=>{
  vision.current?.abort();const abort=new AbortController();vision.current=abort;setGuess({state:'busy',text:'نقرأ الصورة على جهازك'});
  try{const scores=canonicalScores(await suggestNames(image,visualLabels,abort.signal,text=>{if(!abort.signal.aborted)setGuess({state:'busy',text});}));if(abort.signal.aborted)return;
   const options=scores.sort((a,b)=>b.score-a.score).map(s=>s.label).filter(l=>!l.startsWith('A different object')).slice(0,4);setGuess({state:'done',options});}
  catch{if(!abort.signal.aborted)setGuess({state:'failed'});}
 };
 const pick=async(file?:File)=>{setError('');if(!file)return;if(!file.type.startsWith('image/')||file.size>15*1024*1024){setError('اختر صورة أقل من 15 ميجابايت');return;}
  try{const small=await shrinkImage(file);setPhoto(small);if(!name.trim()&&!reference.trim())void analyse(small);}catch{setError('تعذر قراءة الصورة. جرّب JPG أو PNG.');}};
 const submit=async(confirmConflicts=false)=>{
  setError('');setConflict('');
  if(!name.trim()&&!reference.trim()){setError(photo?'اختر اسمًا من اقتراحات الصورة أو اكتبه. الصورة وحدها لا تكفي للبحث الدقيق.':'ارفع صورة أو اكتب اسم المنتج أو رابطه.');return;}
  const want={videos:kind==='images'?0:videos,images:kind==='videos'?0:images};if(Object.values(want).some(n=>!Number.isInteger(n)||n<0||n>100)||!want.videos&&!want.images){setError('العدد من 1 إلى 100 لكل نوع');return;}
  setBusy('نجهز المنتج');
  const product:any={name,reference,searchQuery:query,marketplace:market,attributes:details,confirmConflicts};
  try{
   const read=await client.post('/interpret',product);
   if(read.needsSearchQuery){
    if(hasArabic(name)){try{setBusy('نترجم الاسم');const text=await translateProductName(name,AbortSignal.timeout(15000));setQuery(text);setEditQuery(true);setError(`ترجمنا الاسم إلى «${text}». راجعها في خانة عبارة البحث ثم اضغط ابدأ.`);}catch{setError('لم نتعرف على الاسم. اكتب عبارة البحث بالإنجليزية ثم اضغط ابدأ.');}}
    else setError('اكتب عبارة بحث أوضح.');return;
   }
   if(read.conflicts.length&&!confirmConflicts){setConflict(read.conflicts.join(' '));return;}
   if(!made.current)made.current=(await client.post('/projects',{name:(name||reference).trim().slice(0,120)})).id;
   if((strict||level==='similar')&&(photo||kept))product.imageId=photo?await client.uploadImage(made.current,photo):kept;
   setBusy('نبدأ المهمة على السيرفر');
   await client.call('PUT',`/projects/${made.current}/product`,product);
   await client.post(`/projects/${made.current}/jobs`,{mode:read.asin?mode:'discovery',...want,matchLevel:level,...(read.asin&&mode==='exact'?{}:{markets:[...new Set([read.marketplace,...markets])]}),requestId:request.current});
   location.hash=`#/project/${made.current}/results`;if(projectId)location.reload();
  }catch(e){const f=e as ApiFailure;if(f.code==='CONFLICT')setConflict(f.message);else setError(f.message);}
  finally{setBusy('');}
 };
 const source=status?.source?.markets?.[market];const hasReference=Boolean(reference.trim())||/^[A-Z0-9]{10}$/i.test(name.trim())||/^https:/.test(name.trim());const exact=hasReference&&mode==='exact';
 /** A pasted link already says which marketplace it belongs to. */
 const follow=(text:string)=>{const host=text.match(/^https:\/\/(?:www\.)?(amazon\.[a-z.]+)\//i)?.[1].toLowerCase() as Marketplace|undefined;if(host&&marketNames[host])setMarkets([host]);};
 const toggle=(m:Marketplace)=>setMarkets(exact?[m]:markets.includes(m)?markets.length>1?markets.filter(x=>x!==m):markets:[...markets,m]);
 useEffect(()=>{const paste=(e:ClipboardEvent)=>{const file=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'));if(file){e.preventDefault();void pick(file);}};addEventListener('paste',paste);return()=>removeEventListener('paste',paste);});
 const phrase=query||amazonProductName(name)||(hasArabic(name)?'':name.trim());
 const wanted=[kind!=='images'&&`${videos||0} فيديو`,kind!=='videos'&&`${images||0} صورة`].filter(Boolean).join(' و');const places=(exact?markets.slice(0,1):markets).map(m=>marketNames[m]).join(' و');
 const chip=(on:boolean)=>`inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-lg border cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#1f6f66] ${on?'border-[#1f6f66] bg-[#e7f1ee] text-[#174f49] font-semibold':'border-[#cfd9d4] bg-white'}`;
 const count=(label:string,value:number,set:(n:number)=>void)=><div className="space-y-1.5"><Field label={label}><input className={field} type="number" inputMode="numeric" min={1} max={100} value={value||''} onChange={e=>set(Number(e.target.value))}/></Field><div className="flex gap-2">{[20,50,100].map(n=><button type="button" key={n} aria-pressed={value===n} className={`${chip(value===n)} flex-1 !px-0`} onClick={()=>set(n)}>{n}</button>)}</div></div>;
 const heading='font-bold mb-3';
 return <form className="max-w-3xl mx-auto space-y-5" onSubmit={e=>{e.preventDefault();void submit();}}>
  <h1 className="text-xl font-bold">{projectId?'تعديل المنتج':'بحث منتج جديد'}</h1>
  {projectId&&<Notice kind="warn">تغيير المنتج يوقف البحث الجاري وينقل نتائجه للأرشيف.</Notice>}
  {source?.code==='SWITCHED_OFF'?<CollectionOff admin={status?.admin}/>:source?.state==='blocked'&&<Notice kind="warn"><strong>الجمع التلقائي من {marketNames[market]} غير متاح الآن.</strong> تقدر تنشئ المشروع وترفع صفحات أو مراجعات بنفسك.<details className="text-sm"><summary className="cursor-pointer min-h-9 flex items-center">لماذا؟</summary>{source.reason}</details></Notice>}
  <section className={`${card} p-4 sm:p-5 space-y-4`}>
   <h2 className={heading}>المنتج</h2>
   <div className="grid sm:grid-cols-[minmax(0,13rem)_1fr] gap-4">
    <div onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void pick(e.dataTransfer.files[0]);}} className="border-2 border-dashed border-[#b9c9c2] rounded-xl p-3 grid place-items-center">
     {photo||kept?<div className="text-center">{photo?<img src={preview} alt="صورة المنتج التي رفعتها" className="h-32 sm:h-40 w-full object-contain"/>:<PrivateImage client={client} id={kept} alt="صورة المنتج الحالية" className="h-32 sm:h-40 w-full object-contain"/>}
       <button type="button" className="inline-flex items-center gap-1 min-h-11 text-red-800" onClick={()=>{vision.current?.abort();setPhoto(null);setKept('');setGuess({state:'idle'});}}><X aria-hidden className="size-4"/>حذف الصورة</button></div>
      :<label className="flex flex-col items-center justify-center gap-1.5 w-full py-4 cursor-pointer text-center"><ImagePlus aria-hidden className="size-8 text-[#1f6f66]"/><span className="font-semibold">ارفع صورة المنتج</span><span className="text-sm text-[#52635c]">أو اسحبها أو الصقها هنا</span><input type="file" accept="image/*" className="sr-only" onChange={e=>void pick(e.target.files?.[0])}/></label>}
    </div>
    <div className="space-y-4">
     <Field label="اسم المنتج" hint="عربي أو إنجليزي. مثال: جزامة ٩ دور بغطاء"><input className={field} value={name} maxLength={300} onChange={e=>{setName(e.target.value);setQuery('');follow(e.target.value);}}/></Field>
     <Field label="رابط أمازون أو ASIN (اختياري)"><input dir="ltr" className={field} value={reference} maxLength={2000} onChange={e=>{setReference(e.target.value);follow(e.target.value.trim());if(e.target.value.trim())setMode('exact');}}/></Field>
    </div>
   </div>
   {photo&&<div className="space-y-2">{guess.state==='busy'&&<p role="status" className="text-[#52635c]">{guess.text}</p>}
    {guess.state==='failed'&&<p className="text-[#52635c]">لم نتمكن من قراءة الصورة على هذا الجهاز. اكتب اسم المنتج.</p>}
    {guess.state==='idle'&&<button type="button" className={secondary} onClick={()=>void analyse(photo)}>اقترح الاسم من الصورة</button>}
    {guess.state==='done'&&<><p className="font-medium">الأقرب للصورة حسب نموذج على جهازك. اختر أو اكتب الاسم بنفسك.</p><div className="flex flex-wrap gap-2">{guess.options!.map(o=><button type="button" key={o} aria-pressed={query===o} className={chip(query===o)} onClick={()=>{setName(o);setQuery(o);}}>{familyOf(o)?.ar||''} <span dir="ltr" className="text-sm">{o}</span></button>)}</div></>}</div>}
   {!exact&&(editQuery||(hasArabic(name)&&!phrase)?<Field label="عبارة البحث بالإنجليزية" hint="تُستخدم على أمازون"><input dir="ltr" className={field} value={query} placeholder={phrase} maxLength={200} onChange={e=>setQuery(e.target.value)}/></Field>
    :phrase&&!hasReference&&<p className="flex flex-wrap items-center gap-x-2">سنبحث عن <strong dir="ltr">{phrase}</strong><button type="button" className="min-h-11 px-1 underline text-[#1f6f66]" onClick={()=>{setQuery(phrase);setEditQuery(true);}}>تعديل</button></p>)}
   {hasReference&&<fieldset><legend className="font-medium mb-2">نطاق البحث</legend><div className="grid sm:grid-cols-2 gap-2">{([['exact','هذا المنتج فقط','مراجعات نفس رقم ASIN'],['discovery','ومنتجات مشابهة','بحث بالاسم في المتاجر المختارة']] as const).map(([v,t,h])=><label key={v} className={`flex gap-3 p-3 rounded-lg border cursor-pointer ${mode===v?'border-[#1f6f66] bg-[#f0f7f4]':'border-[#dfe7e3]'}`}><input type="radio" name="mode" checked={mode===v} onChange={()=>{setMode(v);if(v==='exact')setMarkets(markets.slice(0,1));}} className="mt-1.5"/><span><span className="font-medium block">{t}</span><span className="text-sm text-[#52635c]">{h}</span></span></label>)}</div></fieldset>}
   <details><summary className="cursor-pointer font-medium min-h-11 flex items-center">مواصفات تزيد دقة المطابقة</summary><div className="grid grid-cols-2 gap-4 pt-2">{[['brand','البراند'],['model','الموديل'],['color','اللون (بالإنجليزية)'],['material','الخامة (بالإنجليزية)'],['dimensions','الأبعاد'],['pieces','عدد القطع']].map(([k,l])=><Field key={k} label={l}><input className={field} inputMode={k==='pieces'?'numeric':undefined} value={details[k]||''} onChange={e=>setDetails({...details,[k]:e.target.value})}/></Field>)}</div></details>
  </section>
  <section className={`${card} p-4 sm:p-5 space-y-5`}>
   <fieldset><legend className={heading}>{exact?'المتجر':'المتاجر'}</legend><div className="flex flex-wrap gap-2">{(Object.keys(marketNames) as Marketplace[]).map(m=>{const on=exact?m===market:markets.includes(m);return <label key={m} className={chip(on)}><input type="checkbox" className="sr-only" checked={on} onChange={()=>toggle(m)}/>{on&&<Check aria-hidden className="size-4"/>}{marketNames[m]}</label>;})}</div></fieldset>
   <fieldset><legend className={heading}>المطلوب من العملاء</legend><div className="grid grid-cols-3 gap-2 mb-4">{([['videos','فيديوهات'],['images','صور'],['both','الاثنان']] as const).map(([v,t])=><label key={v} className={chip(kind===v)}><input type="radio" name="kind" className="sr-only" checked={kind===v} onChange={()=>setKind(v)}/>{t}</label>)}</div>
    <div className="grid sm:grid-cols-2 gap-4">{kind!=='images'&&count('عدد الفيديوهات (1-100)',videos,setVideos)}{kind!=='videos'&&count('عدد الصور (1-100)',images,setImages)}</div></fieldset>
   {!exact&&<fieldset><legend className={heading}>درجة التطابق المقبولة</legend><div className="grid sm:grid-cols-3 gap-2">{([['exact','نفس الموديل','بدليل صريح فقط. الأدق والأقل عددًا'],['near','القريب جدًا','نفس النوع والمواصفات'],['similar','والمشابه أيضًا','نتائج أكثر، وكل نتيجة بدرجتها']] as const).map(([v,t,h])=><label key={v} className={`flex gap-3 p-3 rounded-lg border cursor-pointer ${level===v?'border-[#1f6f66] bg-[#f0f7f4]':'border-[#dfe7e3]'}`}><input type="radio" name="level" checked={level===v} onChange={()=>setLevel(v)} className="mt-1.5"/><span><span className="font-medium block">{t}</span><span className="text-sm text-[#52635c]">{h}</span></span></label>)}</div></fieldset>}
   {(photo||kept)&&!exact&&level!=='similar'&&<label className="flex gap-3 items-start"><input type="checkbox" checked={strict} onChange={e=>setStrict(e.target.checked)} className="mt-1.5 size-4"/><span>لا تجمع إلا لو الصورة متطابقة أو أكدت المنتج بنفسي</span></label>}
  </section>
  {conflict&&<Notice kind="warn"><p>{conflict}</p><button type="button" className={`${secondary} mt-2`} onClick={()=>void submit(true)}>متأكد، أكمل</button></Notice>}
  {error&&<Notice kind="error">{error}</Notice>}
  <div className="sticky bottom-0 -mx-4 px-4 py-3 bg-[#f4f6f5]/95 border-t border-[#dfe7e3] sm:static sm:mx-0 sm:p-0 sm:border-0 space-y-1.5"><button className={`${primary} w-full`} disabled={Boolean(busy)}><Search aria-hidden className="size-5"/>{busy||'ابدأ البحث'}</button>
   <p className="text-sm text-center text-[#52635c]">حتى {wanted} من {places}. بعد البدء تقدر تقفل الموقع.</p></div>
 </form>;
}
