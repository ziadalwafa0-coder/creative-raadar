/** A scene keeps the fields of the studio's script briefs (shot, visual, voice, text), plus the drawing to show. */
/** One cut: which clip, from which second, and which part of a wide frame to keep (0 left/top, 1 right/bottom). */
export interface Shot {clip:string;start?:number;focus?:[number,number];speed?:number}
export type Art='bedroom'|'grind'|'pressure'|'guard'|'split'|'comment'|'steps'|'checklist'|'product'|'cta';
export interface Scene {shot:string;visual:string;voice:string;text:string;art?:Art;items?:string[];shots?:Shot[];
 /** What to film when there is no clip yet. */
 film?:string;
 /** The moment the product first appears: the beat drops in here. */
 reveal?:boolean;
 /** What a found video should talk about to suit this scene. */
 want?:string[];
 /** Words of the voice line to enlarge. */
 loud?:string[];effect?:'grind'|'water'|'none'}
export interface Script {
 id:string;angle:string;persona:string;title:string;
 /** What to compare this ad against, and what result would prove the angle weak. */
 hypothesis:string;
 /** What the owner must confirm or film before this ad may run. */
 confirm:string[];
 scenes:Scene[];
 /** What buyers said that this script is built on, word for word. For the owner to read, never to be shown in the ad. */
 based?:{on:'pain'|'praise';topic:string;buyers:number;quotes:{quote:string;rating?:number|null;url:string}[]};
 /** footage = real clips cut to the beat; drawn = the motion graphics version. */
 style?:'drawn'|'footage';
}
/** "reference" is anything collected from buyers or other sellers: it informs the writing and never enters an ad. */
export type Rights='owned'|'licensed'|'placeholder'|'reference';
/** A clip without a mark is a reference. Creative Radaar never sets a mark: only the owner does, clip by clip. */
export interface Clip {
 id:string;file?:string;url?:string;source?:string;note?:string;
 rights?:'owned'|'licensed'|'permitted'|'reference';
 /** Licence page, for licensed clips. */
 proof?:string;
 /** For permitted clips: who in the video or behind it agreed, and who on our side recorded that. */
 permission?:{from:string;confirmedBy:string;date?:string};
}
export interface ProductImage {file?:string;rights:Rights;proof?:string}
export interface Product {
 id:string;name:string;
 /** Facts the owner has confirmed. Prices, warranties and discounts are refused unless they appear here. */
 facts:string[];
 disclaimer?:string;
 image:ProductImage;
 /** Where the angles come from: buyer reviews, or category knowledge that still needs evidence. */
 basis:{kind:'reviews'|'assumption';note:string};
 footage?:Clip[];
 scripts:Script[];
}

const sensitive=/[\d٠-٩]+\s*(?:جنيه|ج\.م|%|٪)|ضمان|خصم|مجان|توصيل سريع/g;
const medical=/(?:^|\s|و)(?:ب?يعالج|علاج|ب?يشفي|شفاء|مضمون|نهائي(?:ا|ًا)?|أفضل دكتور|دكاترة بينصحوا)(?=\s|[.،؟!]|$)/;

/** Why a clip may not be used, or nothing when it may. */
export function clipProblem(c:Clip):string|undefined {
 if(!c.file&&!c.url)return 'من غير ملف';
 if(c.rights==='owned')return;
 if(c.rights==='licensed')return c.proof?.trim()?undefined:'مرخص من غير رابط الترخيص';
 if(c.rights==='permitted')return c.permission?.from?.trim()&&c.permission.confirmedBy?.trim()?undefined:'الإذن ناقص: مين وافق، ومين سجّل الموافقة';
 return 'مرجع فقط، ومفيش إذن متسجل لاستخدامه';
}

export function problems(p:Product):string[] {
 const out:string[]=[];
 if(p.image.rights==='reference')out.push('صورة المنتج مرجع فقط ولا يجوز استخدامها في إعلان');
 if(p.image.rights==='licensed'&&!p.image.proof)out.push('صورة مرخصة من غير إثبات الترخيص');
 if(p.image.rights!=='placeholder'&&!p.image.file)out.push('ملف صورة المنتج ناقص');
 if(new Set(p.scripts.map(s=>s.id)).size!==p.scripts.length)out.push('رقم سكريبت مكرر');
 for(const s of p.scripts){
  if(!s.scenes.length){out.push(`${s.id}: من غير مشاهد`);continue;}
  for(const shot of s.scenes.flatMap(x=>x.shots||[])){
   const clip=p.footage?.find(c=>c.id===shot.clip);const why=clip?clipProblem(clip):'غير موجود في footage';
   if(why)out.push(`${s.id}: فيديو ${shot.clip}: ${why}`);
  }
  for(const scene of s.scenes){
   const copy=[scene.voice,scene.text,...(scene.items||[])].join(' ');
   for(const m of copy.match(sensitive)||[])if(!p.facts.some(f=>f.includes(m)))out.push(`${s.id}: «${m}» غير موجودة في الحقائق المؤكدة`);
   if(medical.test(copy))out.push(`${s.id}: ادعاء علاجي أو مطلق: ${copy.match(medical)![0].trim()}`);
  }
 }
 return out;
}
