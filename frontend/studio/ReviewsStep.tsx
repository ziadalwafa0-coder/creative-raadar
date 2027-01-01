import React,{useEffect,useRef,useState} from 'react';
import type {Client} from './api';
import {Field,field,Notice,primary,secondary,card} from './ui';

const reviews=(n:number)=>n===1?'ريفيو واحد':n===2?'ريفيوهين':n<11?`${n} ريفيوهات`:`${n} ريفيو`;

/** Written reviews, pasted or from a file. RevuPulse's reader on the server takes them in; the first batch turns straight into scripts. */
export function ReviewsStep({client,id,state,hasSet,busy,refresh,write}:{client:Client;id:string;state:{count:number;reading:boolean};hasSet:boolean;busy:boolean;refresh:()=>Promise<unknown>;write:()=>Promise<unknown>}){
 const [url,setUrl]=useState('');const [text,setText]=useState('');const [file,setFile]=useState<File|null>(null);const [agree,setAgree]=useState(false);const [replace,setReplace]=useState(false);const [open,setOpen]=useState(!state.count&&!state.reading);
 const [sending,setSending]=useState(false);const [error,setError]=useState('');const [done,setDone]=useState<{added:number;notes:string[];rewrite:boolean}|null>(null);const request=useRef(crypto.randomUUID());const writeNext=useRef(false);
 useEffect(()=>{if(state.reading||!writeNext.current)return;writeNext.current=false;if(state.count)void write();},[state.reading,state.count]);
 // A changed form is a new request; an unchanged one sent twice is the same request.
 const change=<T,>(set:(v:T)=>void)=>(v:T)=>{request.current=crypto.randomUUID();set(v);};
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setSending(true);setError('');setDone(null);
  try{const r=await client.post(`/projects/${id}/reviews`,{text:file?await file.text():text,url,replace,confirmRights:agree,requestId:request.current});
   request.current=crypto.randomUUID();setDone({...r,rewrite:hasSet&&r.added>0});setText('');setFile(null);setReplace(false);setOpen(false);writeNext.current=!hasSet;await refresh();}
  catch(e){setError((e as Error).message);}finally{setSending(false);}};
 return <div className="space-y-3">
  {(state.count>0||state.reading)&&<div className={`${card} p-4 flex flex-wrap items-center gap-3`}><p role="status" className="flex-1 min-w-48 font-medium">{state.reading?'بنقرأ الريفيوهات':`عندك ${reviews(state.count)}`}</p>{!open&&!state.reading&&<button className={secondary} onClick={()=>setOpen(true)}>ضيف ريفيوهات</button>}</div>}
  {done&&<Notice>{done.added?`ضفنا ${reviews(done.added)}.`:'كل اللي ضفته كان عندك قبل كده.'} {done.notes.join(' ')}{done.rewrite?' اضغط «اكتبهم من جديد» تحت عشان السكريبتات تستخدمهم.':''}</Notice>}
  {open&&<form onSubmit={submit} className={`${card} p-4 space-y-4`}>
   <Field label="رابط المنتج على أمازون" hint="الرابط الكامل من المتصفح. لو سيبته فاضي، نستخدم المنتج اللي المشروع متسجل عليه."><input dir="ltr" inputMode="url" autoCapitalize="none" className={field} value={url} onChange={e=>change(setUrl)(e.target.value)} placeholder="https://www.amazon.com/dp/..."/></Field>
   {file?<div className="flex flex-wrap items-center gap-3"><span dir="auto" className="font-medium break-all">{file.name}</span><button type="button" className={secondary} onClick={()=>change(setFile)(null)}>إلغاء الملف</button></div>:<>
    <Field label="الصق الريفيوهات" hint="انسخ من اسم المشتري لحد آخر كلامه، وخد معاه النجوم وسطر التاريخ. ينفع كذا ريفيو مرة واحدة."><textarea dir="auto" className={`${field} min-h-40`} value={text} onChange={e=>change(setText)(e.target.value)}/></Field>
    <Field label="أو اختار ملف" hint="CSV أو JSON، أو صفحة منتج محفوظة HTML."><input type="file" accept=".csv,.tsv,.txt,.json,.jsonl,.html,.htm" className="block w-full min-h-11 py-2" onChange={e=>change(setFile)(e.target.files?.[0]||null)}/></Field></>}
   <label className="flex gap-3 items-start"><input type="checkbox" className="mt-1.5 size-4 shrink-0" checked={agree} onChange={e=>setAgree(e.target.checked)}/>ليا حق أستخدم الريفيوهات دي في التحليل</label>
   {state.count>0&&<label className="flex gap-3 items-start"><input type="checkbox" className="mt-1.5 size-4 shrink-0" checked={replace} onChange={e=>change(setReplace)(e.target.checked)}/>ابدأ من جديد، من غير الريفيوهات اللي عندي</label>}
   {error&&<Notice kind="error">{error}</Notice>}
   <div className="flex gap-2"><button className={primary} disabled={sending||busy||!agree||(!file&&!text.trim())}>{sending?'بنضيف':hasSet?'ضيف الريفيوهات':'ضيف واكتب السكريبتات'}</button>{state.count>0&&<button type="button" className={secondary} onClick={()=>{setOpen(false);setError('');}}>إلغاء</button>}</div></form>}
 </div>;
}
