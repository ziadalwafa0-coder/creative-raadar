import React,{useRef,useState} from 'react';
import type {Client} from './api';
import {card,Field,field,Notice,primary,secondary} from './ui';

/** Minimal CSV reader: quoted fields, doubled quotes and line breaks inside quotes. */
export function readCsv(text:string):Record<string,string>[]{
 const rows:string[][]=[[]];let cell='',quoted=false;const src=text.replace(/^\ufeff/,'');
 for(let i=0;i<src.length;i++){const c=src[i];
  if(quoted){if(c==='"'){if(src[i+1]==='"'){cell+='"';i++;}else quoted=false;}else cell+=c;}
  else if(c==='"')quoted=true;else if(c===','){rows.at(-1)!.push(cell);cell='';}
  else if(c==='\n'){rows.at(-1)!.push(cell.replace(/\r$/,''));cell='';rows.push([]);}else cell+=c;}
 rows.at(-1)!.push(cell);const [head,...body]=rows.filter(r=>r.some(v=>v.trim()));
 return (body||[]).map(r=>Object.fromEntries(head.map((h,i)=>[h.trim(),(r[i]||'').trim()])));
}
/** One review per paragraph; a leading "5 -" is its rating. */
export function readPasted(text:string){return text.split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean).map(p=>{const m=p.match(/^([1-5])\s*(?:[-:|/]|نجوم|stars?)\s*([\s\S]+)$/i);return m?{rating:Number(m[1]),body:m[2].trim()}:{body:p};});}
const links=(v?:string)=>(v||'').split(/[\s|;]+/).filter(Boolean);

export function ImportPanel({client,projectId,onDone,open=false}:{client:Client;projectId:string;onDone:()=>void;open?:boolean}){
 const [text,setText]=useState('');const [asin,setAsin]=useState('');const [rights,setRights]=useState('reference_only');const [note,setNote]=useState('');const [agree,setAgree]=useState(false);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [file,setFile]=useState<{name:string;items:any[];market?:string}|null>(null);const request=useRef(crypto.randomUUID());
 const load=async(f?:File)=>{setError('');if(!f)return;try{const raw=await f.text();const rows=f.name.endsWith('.json')?JSON.parse(raw):readCsv(raw).map(r=>({...r,videos:links(r.videos),images:links(r.images)}));if(!Array.isArray(rows)||!rows.length)throw Error();setFile({name:f.name,items:rows});}catch{setFile(null);setError('الملف غير مقروء. استخدم CSV أو JSON بالأعمدة الموضحة.');}};
 /** Pages the user saved from Amazon in their own browser: the server reads them, nobody has to open Amazon for them. */
 const loadPages=async(list:FileList|null)=>{setError('');if(!list?.length)return;setBusy(true);
  try{const pages:any[]=[];if(list.length>40)throw Error('ارفع 40 صفحة بحد أقصى في المرة');for(const f of [...list]){if(f.size>8*1024*1024)throw Error(`${f.name}: الملف أكبر من 8 ميجابايت`);try{pages.push(await client.readPage(f));}catch(e){throw Error(`${f.name}: ${(e as Error).message}`);}}
   if(new Set(pages.map(p=>p.market)).size>1)throw Error('ارفع صفحات متجر واحد في كل مرة');const seen=new Set<string>();const all=pages.flatMap(p=>p.items);const items=all.filter(i=>!i.reviewId||!seen.has(i.reviewId)&&Boolean(seen.add(i.reviewId)));if(!items.length)throw Error('الصفحات لا تحتوي مراجعات عملاء مثبتة');
   const left=pages.reduce((n,p)=>n+p.excluded.seller+p.excluded.otherProduct+p.excluded.unclassified+p.excluded.unsafe,0);const videos=items.filter(i=>i.videos.length).length;
   setFile({name:`${pages.length} صفحة، ${videos} فيديو عميل${left?`، واستبعدنا ${left} فيديو غير مثبت`:''}${all.length>items.length?`، و${all.length-items.length} مكرر`:''}`,items,market:pages[0].market});}
  catch(e){setFile(null);setError((e as Error).message);}finally{setBusy(false);}};
 const submit=async()=>{
  setError('');const items=(file?file.items:readPasted(text)).map((i:any)=>({...i,asin:i.asin||asin.trim().toUpperCase()||undefined,rights:i.rights||rights,rightsNote:i.rightsNote||note||undefined}));
  if(!items.length){setError('الصق المراجعات أو اختر ملفًا');return;}setBusy(true);
  try{await client.post(`/projects/${projectId}/import`,{items,marketplace:file?.market,confirmRights:agree,requestId:request.current});request.current=crypto.randomUUID();setText('');setFile(null);onDone();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <details open={open} className={`${card} p-4`}><summary className="cursor-pointer font-bold min-h-11 flex items-center">استيراد مراجعات أو روابط لديك حق استخدامها</summary>
  <div className="space-y-4 pt-3"><p className="text-[#52635c] leading-7">يعمل بدون أي مصدر خارجي: تُحلَّل المراجعات على السيرفر وتُبنى منها الزوايا والسكريبتات.</p>
   {file?<div className="flex items-center gap-3"><span className="font-medium">{file.name}: {file.items.length} عنصر</span><button className={secondary} onClick={()=>setFile(null)}>إزالة</button></div>:<>
    <Field label="الصق المراجعات" hint="اترك سطرًا فارغًا بين كل مراجعة والأخرى. ابدأ بالتقييم إن وُجد، مثل: 2 - المقاس أصغر من المتوقع"><textarea dir="auto" className={`${field} min-h-36`} value={text} onChange={e=>setText(e.target.value)}/></Field>
    <Field label="أو ارفع ملف CSV / JSON" hint="الأعمدة: asin, reviewId, rating, title, body, date, sourceUrl, videos, images"><input type="file" accept=".csv,.json,text/csv,application/json" className="block w-full min-h-11 py-2" onChange={e=>void load(e.target.files?.[0])}/></Field>
    <Field label="أو ارفع صفحات منتجات أمازون محفوظة" hint="من الكمبيوتر: افتح صفحة المنتج، انزل حتى تظهر المراجعات، ثم Ctrl+S واختر HTML. نقرأ فيديوهات العملاء المثبتة فقط."><input type="file" multiple accept=".html,.htm,text/html" className="block w-full min-h-11 py-2" onChange={e=>void loadPages(e.target.files)}/></Field></>}
   <div className="grid sm:grid-cols-2 gap-4"><Field label="رقم المنتج ASIN" hint="يُستخدم للعناصر التي لا تذكر رقمها"><input dir="ltr" className={field} value={asin} maxLength={10} onChange={e=>setAsin(e.target.value)}/></Field>
    <Field label="حقوق الميديا"><select className={field} value={rights} onChange={e=>setRights(e.target.value)}><option value="reference_only">للاطلاع كمرجع فقط</option><option value="owned">ملكي</option><option value="licensed">مرخّصة لي</option></select></Field></div>
   {rights!=='reference_only'&&<Field label="مصدر الملكية أو الترخيص"><input className={field} value={note} maxLength={300} onChange={e=>setNote(e.target.value)}/></Field>}
   <label className="flex gap-3 items-start"><input type="checkbox" className="mt-1.5 size-4" checked={agree} onChange={e=>setAgree(e.target.checked)}/>لدي حق استخدام هذه البيانات للتحليل</label>
   {error&&<Notice kind="error">{error}</Notice>}<button className={primary} disabled={busy||!agree} onClick={()=>void submit()}>{busy?'جارٍ الإرسال':'استيراد وتحليل'}</button></div></details>;
}
