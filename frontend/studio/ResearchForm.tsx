import React,{useEffect,useRef,useState} from 'react';
import {ImagePlus,Search,X} from 'lucide-react';
import {marketNames,shrinkImage,type ApiFailure,type Client,type Marketplace,type MatchLevel} from './api';
import {card,Field,field,Notice,primary,PrivateImage,secondary} from './ui';
import {translateProductName,hasArabic} from '../translateProduct';
import {suggestNames} from '../productVision';
import {canonicalScores,visualLabels} from '../productIdentity';
import {amazonProductName} from '../amazonProductName';
import {familyOf} from '../../backend/src/matching/families';

type Target={projectId?:string;initial?:any};
export function ResearchForm({client,status,projectId,initial}:{client:Client;status:any}&Target){
 const [name,setName]=useState(initial?.name||'');const [reference,setReference]=useState(initial?.reference||'');const [query,setQuery]=useState(initial?.searchQuery||'');const [market,setMarket]=useState<Marketplace>(initial?.marketplace||'amazon.com');
 const [kind,setKind]=useState('both');const [videos,setVideos]=useState(20);const [images,setImages]=useState(20);const [mode,setMode]=useState<'discovery'|'exact'>('discovery');
 const [extra,setExtra]=useState<Marketplace[]>([]);const [level,setLevel]=useState<MatchLevel>('near');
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
  const want={videos:kind==='images'?0:videos,images:kind==='videos'?0:images};if(Object.values(want).some(n=>!Number.isInteger(n)||n<0||n>50)||!want.videos&&!want.images){setError('العدد من 1 إلى 50 لكل نوع');return;}
  setBusy('نجهز المنتج');
  const product:any={name,reference,searchQuery:query,marketplace:market,attributes:details,confirmConflicts};
  try{
   const read=await client.post('/interpret',product);
   if(read.needsSearchQuery){
    if(hasArabic(name)){try{setBusy('نترجم الاسم');const text=await translateProductName(name,AbortSignal.timeout(15000));setQuery(text);setError(`ترجمنا الاسم إلى «${text}». راجعها في خانة عبارة البحث ثم اضغط ابدأ.`);}catch{setError('لم نتعرف على الاسم. اكتب عبارة البحث بالإنجليزية ثم اضغط ابدأ.');}}
    else setError('اكتب عبارة بحث أوضح.');return;
   }
   if(read.conflicts.length&&!confirmConflicts){setConflict(read.conflicts.join(' '));return;}
   if(!made.current)made.current=(await client.post('/projects',{name:(name||reference).trim().slice(0,120)})).id;
   if(strict&&(photo||kept))product.imageId=photo?await client.uploadImage(made.current,photo):kept;
   setBusy('نبدأ المهمة على السيرفر');
   await client.call('PUT',`/projects/${made.current}/product`,product);
   await client.post(`/projects/${made.current}/jobs`,{mode:read.asin?mode:'discovery',...want,matchLevel:level,...(read.asin&&mode==='exact'?{}:{markets:[read.marketplace,...extra.filter(m=>m!==read.marketplace)]}),requestId:request.current});
   location.hash=`#/project/${made.current}/results`;if(projectId)location.reload();
  }catch(e){const f=e as ApiFailure;if(f.code==='CONFLICT')setConflict(f.message);else setError(f.message);}
  finally{setBusy('');}
 };
 const source=status?.source?.markets?.[market];const hasReference=Boolean(reference.trim())||/^[A-Z0-9]{10}$/i.test(name.trim())||/^https:/.test(name.trim());
 return <form className="max-w-3xl mx-auto space-y-5" onSubmit={e=>{e.preventDefault();void submit();}}>
  <h1 className="text-xl font-bold">{projectId?'تعديل المنتج':'بحث منتج جديد'}</h1>
  {projectId&&<Notice kind="warn">تغيير المنتج يوقف البحث الجاري وينقل نتائجه للأرشيف.</Notice>}
  {source?.state==='blocked'&&<Notice kind="warn"><strong>الجمع التلقائي من {marketNames[market]} غير متاح الآن.</strong> {source.reason} لو بدأت البحث ستُحفظ المهمة بحالة «المصدر محجوب»، وتقدر تستورد المراجعات من صفحة المشروع.</Notice>}
  <section className={`${card} p-4 sm:p-5 space-y-5`}>
   <div onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void pick(e.dataTransfer.files[0]);}} className="border-2 border-dashed border-[#b9c9c2] rounded-xl p-4">
    {photo?<div className="flex gap-4 items-start"><img src={preview} alt="صورة المنتج التي رفعتها" className="size-28 object-contain rounded-lg bg-white border border-[#dfe7e3]"/><div className="space-y-2 flex-1 min-w-0">
      {guess.state==='busy'&&<p role="status" className="text-[#52635c]">{guess.text}</p>}
      {guess.state==='failed'&&<p className="text-[#52635c]">لم نتمكن من قراءة الصورة على هذا الجهاز. اكتب اسم المنتج بالأسفل.</p>}
      {guess.state==='done'&&<div className="space-y-2"><p className="font-medium">المنتج الأقرب للصورة؟ اختر أو اكتب الاسم بنفسك.</p><div className="flex flex-wrap gap-2">{guess.options!.map(o=><button type="button" key={o} className={`${secondary} ${query===o?'border-[#1f6f66] bg-[#e7f1ee]':''}`} onClick={()=>{setName(o);setQuery(o);}}>{familyOf(o)?.ar||''} <span dir="ltr" className="text-sm">{o}</span></button>)}</div><p className="text-sm text-[#52635c]">اقتراح تقريبي من نموذج يعمل على جهازك، وقد يخطئ.</p></div>}
      {guess.state==='idle'&&<button type="button" className={secondary} onClick={()=>void analyse(photo)}>اقترح الاسم من الصورة</button>}
      <button type="button" className="inline-flex items-center gap-1 min-h-11 text-red-800" onClick={()=>{vision.current?.abort();setPhoto(null);setGuess({state:'idle'});}}><X aria-hidden className="size-4"/>حذف الصورة</button></div></div>
    :kept?<div className="flex gap-4 items-center"><PrivateImage client={client} id={kept} alt="صورة المنتج الحالية" className="size-28 object-contain rounded-lg bg-white border border-[#dfe7e3]"/><button type="button" className={secondary} onClick={()=>setKept('')}>تغيير الصورة</button></div>
    :<label className="flex flex-col items-center gap-2 py-5 cursor-pointer text-center"><ImagePlus aria-hidden className="size-8 text-[#1f6f66]"/><span className="font-semibold">ارفع صورة المنتج</span><span className="text-sm text-[#52635c]">نقترح اسمه، ثم نقارنها بصور نتائج أمازون</span><input type="file" accept="image/*" className="sr-only" onChange={e=>void pick(e.target.files?.[0])}/></label>}
   </div>
   <Field label="اسم المنتج" hint="عربي أو إنجليزي. مثال: جزامة ٩ دور بغطاء"><input className={field} value={name} maxLength={300} onChange={e=>{setName(e.target.value);setQuery('');}}/></Field>
   <Field label="رابط أمازون أو ASIN (اختياري)" hint="لو تعرف المنتج بالضبط"><input dir="ltr" className={field} value={reference} maxLength={2000} onChange={e=>{setReference(e.target.value);if(e.target.value.trim())setMode('exact');}}/></Field>
   {(query||hasArabic(name))&&<Field label="عبارة البحث بالإنجليزية" hint="تُستخدم على أمازون. اتركها فارغة لنكتبها من الاسم."><input dir="ltr" className={field} value={query} placeholder={amazonProductName(name)||''} maxLength={200} onChange={e=>setQuery(e.target.value)}/></Field>}
   {hasReference&&<fieldset className="space-y-2"><legend className="font-medium mb-1">نطاق البحث</legend>{([['exact','هذا المنتج فقط','مراجعات نفس رقم ASIN، بدون ألوان أو مقاسات أخرى'],['discovery','منتجات مشابهة','بحث بالاسم، وكل نتيجة مكتوب عليها درجة تطابقها']] as const).map(([v,t,h])=><label key={v} className={`flex gap-3 p-3 rounded-lg border cursor-pointer ${mode===v?'border-[#1f6f66] bg-[#f0f7f4]':'border-[#dfe7e3]'}`}><input type="radio" name="mode" checked={mode===v} onChange={()=>setMode(v)} className="mt-1.5"/><span><span className="font-medium block">{t}</span><span className="text-sm text-[#52635c]">{h}</span></span></label>)}</fieldset>}
   <div className="grid sm:grid-cols-2 gap-4"><Field label="المتجر"><select className={field} value={market} onChange={e=>setMarket(e.target.value as Marketplace)}>{Object.entries(marketNames).map(([v,t])=><option key={v} value={v}>{t} ({v})</option>)}</select></Field>
    <Field label="المطلوب"><select className={field} value={kind} onChange={e=>setKind(e.target.value)}><option value="both">فيديوهات وصور العملاء</option><option value="videos">فيديوهات العملاء فقط</option><option value="images">صور العملاء فقط</option></select></Field>
    {kind!=='images'&&<Field label="عدد الفيديوهات (1-50)"><input className={field} type="number" inputMode="numeric" min={1} max={50} value={videos||''} onChange={e=>setVideos(Number(e.target.value))}/></Field>}
    {kind!=='videos'&&<Field label="عدد الصور (1-50)"><input className={field} type="number" inputMode="numeric" min={1} max={50} value={images||''} onChange={e=>setImages(Number(e.target.value))}/></Field>}</div>
   {!(hasReference&&mode==='exact')&&<><fieldset><legend className="font-medium mb-2">متاجر إضافية (اختياري)</legend><div className="flex flex-wrap gap-2">{(Object.keys(marketNames) as Marketplace[]).filter(m=>m!==market).map(m=><label key={m} className={`inline-flex items-center gap-2 min-h-11 px-3 rounded-lg border cursor-pointer ${extra.includes(m)?'border-[#1f6f66] bg-[#f0f7f4]':'border-[#dfe7e3]'}`}><input type="checkbox" className="size-4" checked={extra.includes(m)} onChange={e=>setExtra(e.target.checked?[...extra,m]:extra.filter(x=>x!==m))}/>{marketNames[m]}</label>)}</div></fieldset>
    <Field label="درجة التطابق المقبولة" hint="كل نتيجة تظهر بدرجتها الحقيقية مهما كان اختيارك"><select className={field} value={level} onChange={e=>setLevel(e.target.value as MatchLevel)}><option value="exact">نفس الموديل بدليل صريح فقط</option><option value="near">نفس الموديل والقريب جدًا</option><option value="similar">أضف المنتجات المشابهة أيضًا</option></select></Field></>}
   <details className="border-t border-[#e8eeeb] pt-4"><summary className="cursor-pointer font-medium min-h-11 flex items-center">مواصفات تزيد دقة المطابقة</summary><div className="grid sm:grid-cols-2 gap-4 pt-2">{[['brand','البراند'],['model','الموديل'],['color','اللون (بالإنجليزية)'],['material','الخامة (بالإنجليزية)'],['dimensions','الأبعاد'],['pieces','عدد القطع']].map(([k,l])=><Field key={k} label={l}><input className={field} inputMode={k==='pieces'?'numeric':undefined} value={details[k]||''} onChange={e=>setDetails({...details,[k]:e.target.value})}/></Field>)}</div></details>
   {(photo||kept)&&<label className="flex gap-3 items-start"><input type="checkbox" checked={strict} onChange={e=>setStrict(e.target.checked)} className="mt-1.5 size-4"/><span>لا تجمع إلا لو الصورة متطابقة أو أكدت المنتج بنفسي<span className="block text-sm text-[#52635c]">لو ألغيتها، يعتمد البحث على الاسم والمواصفات فقط ولا تُحفظ الصورة.</span></span></label>}
  </section>
  {conflict&&<Notice kind="warn"><p>{conflict}</p><button type="button" className={`${secondary} mt-2`} onClick={()=>void submit(true)}>متأكد، أكمل</button></Notice>}
  {error&&<Notice kind="error">{error}</Notice>}
  <button className={`${primary} w-full`} disabled={Boolean(busy)}><Search aria-hidden className="size-5"/>{busy||'ابدأ البحث'}</button>
  <p className="text-sm text-center text-[#52635c]">بعد البدء تقدر تقفل الموقع. العدد المطلوب سقف وليس ضمانًا.</p>
 </form>;
}
