import React,{useEffect,useState} from 'react';
import {AlertTriangle,Ban,CheckCircle2,CircleDashed,CircleSlash,Clock,Loader2,PauseCircle,XCircle} from 'lucide-react';
import {isActive,type Client,type JobStatus,type MatchClass} from './api';

export const field='w-full min-h-11 px-3 py-2 rounded-lg bg-white border border-[#cfd9d4] focus:border-[#1f6f66] focus:outline-none focus:ring-2 focus:ring-[#1f6f66]/25';
export const primary='inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-lg bg-[#1f6f66] text-white font-semibold hover:bg-[#185850] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f6f66]';
export const secondary='inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-lg bg-white border border-[#cfd9d4] text-[#1d2b27] font-medium hover:bg-[#f0f5f3] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#1f6f66]';
export const card='bg-white border border-[#dfe7e3] rounded-xl';

export const statusText:Record<JobStatus,string>={queued:'في الانتظار',searching:'يبحث عن المنتج',matching:'يطابق النتائج',collecting:'يجمع الميديا',validating:'يتحقق من الملفات',analyzing:'يحلل المراجعات',completed:'اكتملت',partial:'نتيجة جزئية',failed:'فشلت',blocked:'المصدر محجوب',cancelled:'ملغاة',paused:'متوقفة مؤقتًا'};
const tone:Record<string,[string,any]>={completed:['bg-emerald-50 text-emerald-800',CheckCircle2],partial:['bg-amber-50 text-amber-900',AlertTriangle],failed:['bg-red-50 text-red-800',XCircle],blocked:['bg-red-50 text-red-800',Ban],cancelled:['bg-slate-100 text-slate-700',CircleSlash],paused:['bg-slate-100 text-slate-700',PauseCircle],queued:['bg-sky-50 text-sky-900',Clock]};
export function StatusBadge({status,cancelling,label}:{status:JobStatus;cancelling?:boolean;label?:string}){
 const [color,Icon]=tone[status]||['bg-sky-50 text-sky-900',Loader2];
 return <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium whitespace-nowrap ${color}`}><Icon aria-hidden className={`size-4 ${isActive(status)&&status!=='queued'?'animate-spin motion-reduce:animate-none':''}`}/>{cancelling?'جارٍ الإيقاف':label||statusText[status]}</span>;
}
export const matchText:Record<MatchClass,string>={exact:'تطابق تام',close:'تطابق قريب',unverified:'لم نتأكد',related:'مشابه وليس نفسه',rejected:'مرفوض'};
const matchTone:Record<MatchClass,string>={exact:'bg-emerald-50 text-emerald-800',close:'bg-teal-50 text-teal-800',unverified:'bg-amber-50 text-amber-900',related:'bg-slate-100 text-slate-700',rejected:'bg-red-50 text-red-800'};
export const MatchBadge=({value}:{value:MatchClass})=><span className={`inline-block rounded-md px-2 py-0.5 text-sm font-medium ${matchTone[value]}`}>{matchText[value]}</span>;

export function Notice({kind='info',children}:{kind?:'info'|'warn'|'error';children:React.ReactNode}){
 const style={info:'bg-sky-50 text-sky-950 border-sky-200',warn:'bg-amber-50 text-amber-950 border-amber-200',error:'bg-red-50 text-red-900 border-red-200'}[kind];
 return <div role={kind==='error'?'alert':'status'} className={`border rounded-lg p-3 leading-7 ${style}`}>{children}</div>;
}
/** Says that automatic collection is off, and takes an administrator straight to the switch. */
export function CollectionOff({admin}:{admin?:boolean}){
 return <Notice kind="warn"><strong>الجمع التلقائي مطفأ، فالبحث لا يجمع شيئًا.</strong> <span>لم نرسل أي طلب لأمازون.</span> {admin?<a href="#/account/collection" className={`${primary} mt-3 w-full sm:w-auto`}>افتح مكان التشغيل</a>:'اطلب من مدير الموقع تشغيله.'}</Notice>;
}
export const Empty=({title,children}:{title:string;children?:React.ReactNode})=><div className="text-center py-12 px-4 text-[#52635c]"><CircleDashed aria-hidden className="size-7 mx-auto mb-3"/><p className="font-semibold text-[#1d2b27]">{title}</p>{children&&<div className="mt-2 leading-7">{children}</div>}</div>;
export const Loading=()=><p role="status" className="flex items-center gap-2 justify-center py-12 text-[#52635c]"><Loader2 aria-hidden className="size-5 animate-spin"/>جارٍ التحميل</p>;
export const Field=({label,hint,children}:{label:string;hint?:string;children:React.ReactNode})=><label className="block space-y-1.5"><span className="font-medium">{label}</span>{children}{hint&&<span className="block text-sm text-[#52635c]">{hint}</span>}</label>;
export const date=(v:string)=>new Date(v).toLocaleString('ar-EG',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});

/** Private pictures need the session header, so they cannot be a plain image address. */
export function PrivateImage({client,id,alt,className}:{client:Client;id:string;alt:string;className?:string}){
 const [url,setUrl]=useState('');
 useEffect(()=>{const abort=new AbortController();let made='';client.blob('/api/studio/images/'+id,abort.signal).then(b=>{made=URL.createObjectURL(b);setUrl(made);}).catch(()=>{});return()=>{abort.abort();if(made)URL.revokeObjectURL(made);};},[client,id]);
 return url?<img src={url} alt={alt} className={className}/>:<div className={`${className} bg-[#eef3f0]`}/>;
}
export function CopyButton({text,label='نسخ'}:{text:string;label?:string}){
 const [state,setState]=useState('');
 return <button type="button" className={secondary} onClick={async()=>{try{await navigator.clipboard.writeText(text);setState('تم النسخ');}catch{setState('تعذر النسخ');}setTimeout(()=>setState(''),1800);}}>{state||label}</button>;
}
