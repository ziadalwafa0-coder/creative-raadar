import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Download,ExternalLink,Film,RotateCw} from 'lucide-react';
import {type Client} from './api';
import {card,Field,field,Loading,MatchBadge,Notice,primary,secondary} from './ui';
import {ReviewsStep} from './ReviewsStep';
import {ReviewPlayer} from '../ReviewPlayer';

const statusText:Record<string,string>={queued:'في الانتظار',rendering:'شغال',done:'جاهز للمراجعة',failed:'فشل',cancelled:'اتلغى'};
const buyers=(n:number)=>n===1?'مشتري واحد':n===2?'اتنين مشترين':n<11?`${n} مشترين`:`${n} مشتري`;
const working=(r:any)=>r&&['queued','rendering'].includes(r.status);
const Step=({n,title,children}:{n:number;title:string;children:React.ReactNode})=><section className="space-y-3"><h2 className="text-lg font-bold">{n}. {title}</h2>{children}</section>;

/** Scripts from the reviews, the owner's permission for each video, then the finished ads: one page, in the order it is done. */
export function AdsTab({client,id}:{client:Client;id:string}){
 const [data,setData]=useState<any>(null);const [error,setError]=useState('');const [busy,setBusy]=useState('');const [picked,setPicked]=useState<string[]>([]);const [from,setFrom]=useState('');const [proof,setProof]=useState('');const [all,setAll]=useState(false);
 const act=useCallback(async(name:string,run:()=>Promise<any>)=>{setBusy(name);setError('');try{setData(await run());return true;}catch(e){setError((e as Error).message);return false;}finally{setBusy('');}},[]);
 useEffect(()=>{void act('load',()=>client.get(`/projects/${id}/ads`));},[act,client,id]);
 const waiting=data?.renders.some(working)||data?.reviews.reading;
 useEffect(()=>{if(!waiting)return;const t=setInterval(()=>{if(!document.hidden)client.get(`/projects/${id}/ads`).then(setData).catch(()=>{});},data?.reviews.reading?1500:5000);return()=>clearInterval(t);},[waiting,data?.reviews.reading,client,id]);
 if(!data)return error?<Notice kind="error">{error}</Notice>:<Loading/>;
 const write=()=>act('write',()=>client.post(`/projects/${id}/ads`));const alert=error&&<Notice kind="error">{error}</Notice>;
 const reviews=<Step n={1} title="الريفيوهات"><ReviewsStep client={client} id={id} state={data.reviews} hasSet={Boolean(data.set)} busy={Boolean(busy)} refresh={()=>act('load',()=>client.get(`/projects/${id}/ads`))} write={write}/></Step>;
 if(!data.set)return <div className="space-y-8">{alert}{reviews}<Step n={2} title="السكريبتات"><p className="leading-7 text-[#52635c]">هنكتب 5 سكريبتات من أقوى المشاكل اللي المشترين كتبوها.</p><button className={primary} disabled={Boolean(busy)||!data.reviews.count||data.reviews.reading} onClick={()=>void write()}>{busy==='write'?'بنكتب':'اكتب السكريبتات'}</button></Step></div>;
 const {set,clips}=data;const granted=clips.filter((c:any)=>c.permission);const open=clips.filter((c:any)=>!c.permission);const listed=all?open:open.filter((c:any)=>c.for.length).slice(0,8);const shown=listed.length||all?listed:open.slice(0,8);
 const toggle=(v:string)=>setPicked(p=>p.includes(v)?p.filter(x=>x!==v):[...p,v]);
 const renders=new Map<string,any>(data.renders.map((r:any)=>[r.script_id,r]));
 return <div className="space-y-8">{alert}{reviews}
  <Step n={2} title="السكريبتات"><ul className="space-y-3">{set.scripts.map((s:any,n:number)=><li key={s.id}><ScriptCard n={n+1} script={s} busy={Boolean(busy)} save={scenes=>act('save',()=>client.call('PUT',`/ads/${set.id}`,{script:{id:s.id,scenes}}))}/></li>)}</ul>
   <details className={`${card} p-4`}><summary className="cursor-pointer font-medium min-h-9 flex items-center">اسم المنتج والمعلومات المؤكدة</summary><Product key={set.id} set={set} hasImage={data.hasImage} busy={Boolean(busy)} save={body=>act('save',()=>client.call('PUT',`/ads/${set.id}`,body))}/></details>
   <button className={secondary} disabled={Boolean(busy)} onClick={()=>{if(confirm('هنكتب 5 سكريبتات جديدة من الريفيوهات الحالية. تعديلاتك على الحالية مش هتتنقل.'))void write();}}><RotateCw aria-hidden className="size-4"/>اكتبهم من جديد</button></Step>

  <Step n={3} title="الفيديوهات اللي معاك إذنها">
   <p className="leading-7 text-[#52635c]">{data.videos?`رتبنا ${data.videos} فيديو حسب السكريبتات. أي فيديو من غير إذن بيفضل مرجع، ومش بيتنزل ولا بيدخل إعلان.`:'لسه مفيش فيديوهات للمنتج نفسه. ابدأ بحث من تبويب النتائج.'}</p>
   {granted.length>0&&<ul className={`${card} divide-y divide-[#e8eeeb]`}>{granted.map((c:any)=><li key={c.id} className="p-3 flex items-center gap-3"><div className="flex-1 min-w-0"><p dir="auto" className="font-medium truncate">{c.title||'فيديو عميل'}</p><p className="text-sm text-[#52635c]">إذن من {c.permission.given_by}. الإثبات: {c.permission.proof}</p></div><button className={secondary} disabled={Boolean(busy)} onClick={()=>{if(confirm('هيتسحب الإذن، وأي إعلان فيه الفيديو ده هيقف.'))void act('revoke',()=>client.call('DELETE',`/permissions/${c.permission.id}`));}}>سحب الإذن</button></li>)}</ul>}
   {shown.length>0&&<ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{shown.map((c:any)=><li key={c.id} className={`${card} p-3 space-y-2 ${picked.includes(c.id)?'!border-[#1f6f66] ring-2 ring-[#1f6f66]/25':''}`}>
     <Clip client={client} clip={c}/><div className="flex flex-wrap items-center gap-2"><MatchBadge value={c.match_class}/><a href={c.source_url} target="_blank" rel="noreferrer" className="text-sm text-[#1f6f66] inline-flex items-center gap-1 min-h-9"><ExternalLink aria-hidden className="size-4"/>المصدر</a></div>
     {(c.title||c.body)&&<p dir="auto" className="text-sm leading-6 line-clamp-3">{[c.title,c.body].filter(Boolean).join('. ')}</p>}
     {c.for.slice(0,2).map((f:any,i:number)=><p key={i} className="text-sm text-[#52635c] leading-6">إعلان {f.script+1}، مشهد {f.scene+1}: {f.why.join('، ')}</p>)}
     <label className="flex items-center gap-2 min-h-11 font-medium cursor-pointer"><input type="checkbox" className="size-5" checked={picked.includes(c.id)} onChange={()=>toggle(c.id)}/>معايا إذن صاحبه</label></li>)}</ul>}
   {open.length>shown.length&&<button className={secondary} onClick={()=>setAll(true)}>اعرض كل الفيديوهات ({open.length})</button>}
   {picked.length>0&&<form className={`${card} p-4 space-y-4`} onSubmit={async e=>{e.preventDefault();if(await act('permit',()=>client.post(`/projects/${id}/permissions`,{media:picked,givenBy:from,proof})))setPicked([]);}}>
     <div className="grid sm:grid-cols-2 gap-4"><Field label="مين وافق؟"><input className={field} required minLength={2} maxLength={200} value={from} onChange={e=>setFrom(e.target.value)} placeholder="اسم صاحب الفيديو أو الجهة"/></Field><Field label="إيه اللي يثبت؟"><input className={field} required minLength={3} maxLength={500} value={proof} onChange={e=>setProof(e.target.value)} placeholder="رسالة بتاريخ كذا، إيميل، عقد"/></Field></div>
     <button className={primary} disabled={Boolean(busy)}>تأكيد الإذن لـ {picked.length} فيديو</button></form>}
  </Step>

  <Step n={4} title="الإعلانات">
   {!data.ready&&<Notice kind="warn">مكان حفظ الإعلانات لسه متظبطش على السيرفر، فالمونتاج متوقف.</Notice>}
   {data.ready&&!granted.length&&<Notice>أكد الإذن لفيديو واحد على الأقل، وبعدها المونتاج يشتغل.</Notice>}
   <button className={primary} disabled={Boolean(busy)||!data.ready||!granted.length} onClick={()=>void act('render',()=>client.post(`/ads/${set.id}/renders`))}><Film aria-hidden className="size-4"/>{data.renders.length?'اعمل مونتاج للخمسة من جديد':'اعمل مونتاج للخمسة'}</button>
   <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{set.scripts.filter((s:any)=>renders.has(s.id)).map((s:any)=>{const r=renders.get(s.id);return <li key={s.id}><Render client={client} n={set.scripts.indexOf(s)+1} script={s} render={r} busy={Boolean(busy)} again={()=>act('render',()=>client.post(`/ads/${set.id}/renders`,{scripts:[s.id]}))} stop={()=>act('stop',()=>client.call('DELETE',`/renders/${r.id}`))}/></li>;})}</ul>
  </Step></div>;
}

function ScriptCard({n,script,busy,save}:{n:number;script:any;busy:boolean;save:(scenes:{voice:string;text:string}[])=>Promise<boolean>}){
 const clean=()=>script.scenes.map((s:any)=>({voice:s.voice,text:s.text}));const [editing,setEditing]=useState(false);const [scenes,setScenes]=useState(clean);const b=script.based;
 const set=(i:number,key:string,value:string)=>setScenes((l:any[])=>l.map((x,k)=>k===i?{...x,[key]:value}:x));
 return <article className={`${card} p-4 space-y-3`}><div><p className="text-sm text-[#52635c]">إعلان {n}، {script.angle}</p><h3 className="font-bold text-lg leading-8">{script.title}</h3></div>
  {b&&<div className="rounded-lg bg-[#f3f6f4] p-3 space-y-2"><p className="font-medium leading-7">{b.on==='pain'?`مبني على مشكلة: ${b.topic}. ذكرها ${buyers(b.buyers)}.`:`مبني على ميزة: ${b.topic}. مدحها ${buyers(b.buyers)}، ومفيش شكوى منها في الريفيوهات.`}{b.buyers<3&&' العدد قليل، فاعتبرها إشارة مش دليل.'}</p>
   {b.quotes.map((q:any,i:number)=><blockquote key={i} className="text-sm leading-6 border-r-2 border-[#1f6f66] pr-3"><span dir="auto" className="block">{q.quote}</span><a href={q.url} target="_blank" rel="noreferrer" className="text-[#1f6f66]">{q.rating?`${q.rating} من 5، `:''}الريفيو الأصلي</a></blockquote>)}</div>}
  <details onToggle={e=>{if(!(e.target as HTMLDetailsElement).open)setEditing(false);}}><summary className="cursor-pointer font-medium min-h-9 flex items-center">السكريبت كامل</summary>
   <ol className="divide-y divide-[#e8eeeb]">{script.scenes.map((s:any,i:number)=><li key={i} className="py-3 space-y-1">{editing?<><label className="block"><span className="sr-only">كلام المشهد {i+1}</span><textarea className={field} rows={2} maxLength={160} value={scenes[i].voice} onChange={e=>set(i,'voice',e.target.value)}/></label>{(s.text||scenes[i].text||i===0)&&<label className="block"><span className="text-sm text-[#52635c]">على الشاشة</span><input className={field} maxLength={40} value={scenes[i].text} onChange={e=>set(i,'text',e.target.value)}/></label>}</>:<p className="font-medium leading-7">{s.voice}</p>}<p className="text-sm text-[#52635c]">الصورة: {s.film||s.visual}</p></li>)}</ol>
   <p className="text-sm leading-6 py-2"><strong>راجع قبل النشر:</strong> {script.confirm.join('. ')}.</p>
   <div className="flex gap-2">{editing?<><button className={primary} disabled={busy} onClick={async()=>{if(await save(scenes))setEditing(false);}}>حفظ</button><button className={secondary} onClick={()=>setEditing(false)}>إلغاء</button></>:<button className={secondary} onClick={()=>{setScenes(clean());setEditing(true);}}>عدّل الكلام</button>}</div></details></article>;
}
function Product({set,hasImage,busy,save}:{set:any;hasImage:boolean;busy:boolean;save:(body:any)=>Promise<boolean>}){
 const [name,setName]=useState(set.name);const [facts,setFacts]=useState(set.facts.join('\n'));const [mine,setMine]=useState(set.useImage);
 return <div className="space-y-4 pt-3"><Field label="اسم المنتج في الإعلان" hint="الاسم داخل السكريبتات يتغير لما تكتبهم من جديد."><input className={field} maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></Field>
  <Field label="معلومات مؤكدة، كل واحدة في سطر" hint="أي سعر أو خصم أو ضمان في السكريبت لازم يكون مكتوب هنا بنفس الصيغة."><textarea className={field} rows={3} value={facts} onChange={e=>setFacts(e.target.value)}/></Field>
  {hasImage&&<label className="flex items-center gap-2 min-h-11"><input type="checkbox" className="size-5" checked={mine} onChange={e=>setMine(e.target.checked)}/>صورة المنتج اللي رفعتها ليا، وتظهر في الإعلان</label>}
  <button className={secondary} disabled={busy} onClick={()=>void save({name,facts:facts.split('\n').map((x:string)=>x.trim()).filter(Boolean),useImage:mine})}>حفظ</button></div>;
}
function Clip({client,clip}:{client:Client;clip:any}){
 const [failed,setFailed]=useState(false);
 return failed?<div className="h-56 grid place-items-center rounded-xl bg-[#edf2ef] text-sm text-[#52635c]">الفيديو مش شغال من هنا. افتحه من المصدر.</div>:<ReviewPlayer video={{url:clip.url,type:clip.type,poster:clip.poster||undefined} as any} api={client.base} token={client.token} onFailed={()=>setFailed(true)} onAuthExpired={client.onExpired}/>;
}
function Render({client,n,script,render:r,busy,again,stop}:{client:Client;n:number;script:any;render:any;busy:boolean;again:()=>void;stop:()=>void}){
 const [url,setUrl]=useState('');const [error,setError]=useState('');const shown=useRef('');
 const link=async(download=false)=>{const {url}=await client.get(`/renders/${r.id}/file${download?'?download=1':''}`);return url.startsWith('/')?client.base+url:url;};
 const ready=r.status==='done'&&!r.revoked;
 useEffect(()=>{if(!ready||shown.current===r.id)return;shown.current=r.id;link().then(setUrl,e=>setError(e.message));},[ready,r.id]);
 return <article className={`${card} p-3 space-y-2`}><h3 className="font-bold leading-7">إعلان {n}: {script.title}</h3>
  <p role="status" className="text-[#52635c]">{r.revoked&&r.status==='done'?'اتوقف: إذن فيديو فيه اتسحب':statusText[r.status]}{working(r)&&r.step?`، ${r.step}`:''}</p>
  {ready&&url&&<video src={url+(url.includes('#')?'':'#t=0.6')} controls playsInline preload="metadata" className="w-full aspect-[9/16] rounded-lg bg-black"/>}
  {ready&&<><ul className="text-sm leading-6 text-[#52635c]">{r.outdated&&<li>الكلام اتعدل بعد المونتاج ده.</li>}{r.extra.length>0&&<li>مشهد {r.extra.map((i:number)=>i+1).join('، ')}: لقطة عامة، مفيش فيديو بيتكلم عنه.</li>}{r.quality?.voice!=='recorded'&&<li>من غير تعليق صوتي لسه.</li>}{(r.quality?.issues||[]).map((i:string)=><li key={i} className="text-red-800">{i}</li>)}</ul>
  </>}
  {(r.error||error)&&<Notice kind="error">{r.error||error}</Notice>}
  <div className="flex flex-wrap gap-2">{ready&&<button className={secondary} onClick={async()=>{try{location.href=await link(true);}catch(e){setError((e as Error).message);}}}><Download aria-hidden className="size-4"/>تنزيل</button>}{working(r)?<button className={secondary} disabled={busy} onClick={stop}>إلغاء</button>:<button className={secondary} disabled={busy} onClick={again}><RotateCw aria-hidden className="size-4"/>مونتاج جديد</button>}</div></article>;
}
