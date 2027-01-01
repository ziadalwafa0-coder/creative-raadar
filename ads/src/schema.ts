/** A scene keeps the fields of the studio's script briefs (shot, visual, voice, text), plus the drawing to show. */
export type Art='bedroom'|'grind'|'pressure'|'guard'|'split'|'comment'|'steps'|'checklist'|'product'|'cta';
export interface Scene {shot:string;visual:string;voice:string;text:string;art?:Art;items?:string[]}
export interface Script {
 id:string;angle:string;persona:string;title:string;
 /** What to compare this ad against, and what result would prove the angle weak. */
 hypothesis:string;
 /** What the owner must confirm or film before this ad may run. */
 confirm:string[];
 scenes:Scene[];
}
/** "reference" is anything collected from buyers or other sellers: it informs the writing and never enters an ad. */
export type Rights='owned'|'licensed'|'placeholder'|'reference';
export interface ProductImage {file?:string;rights:Rights;proof?:string}
export interface Product {
 id:string;name:string;
 /** Facts the owner has confirmed. Prices, warranties and discounts are refused unless they appear here. */
 facts:string[];
 disclaimer?:string;
 image:ProductImage;
 /** Where the angles come from: buyer reviews, or category knowledge that still needs evidence. */
 basis:{kind:'reviews'|'assumption';note:string};
 scripts:Script[];
}

const sensitive=/[\d٠-٩]+\s*(?:جنيه|ج\.م|%|٪)|ضمان|خصم|مجان|توصيل سريع/g;
const medical=/(?:^|\s|و)(?:ب?يعالج|علاج|ب?يشفي|شفاء|مضمون|نهائي(?:ا|ًا)?|أفضل دكتور|دكاترة بينصحوا)(?=\s|[.،؟!]|$)/;

export function problems(p:Product):string[] {
 const out:string[]=[];
 if(p.image.rights==='reference')out.push('صورة المنتج مرجع فقط ولا يجوز استخدامها في إعلان');
 if(p.image.rights==='licensed'&&!p.image.proof)out.push('صورة مرخصة من غير إثبات الترخيص');
 if(p.image.rights!=='placeholder'&&!p.image.file)out.push('ملف صورة المنتج ناقص');
 if(new Set(p.scripts.map(s=>s.id)).size!==p.scripts.length)out.push('رقم سكريبت مكرر');
 for(const s of p.scripts){
  if(!s.scenes.length){out.push(`${s.id}: من غير مشاهد`);continue;}
  for(const scene of s.scenes){
   const copy=[scene.voice,scene.text,...(scene.items||[])].join(' ');
   for(const m of copy.match(sensitive)||[])if(!p.facts.some(f=>f.includes(m)))out.push(`${s.id}: «${m}» غير موجودة في الحقائق المؤكدة`);
   if(medical.test(copy))out.push(`${s.id}: ادعاء علاجي أو مطلق: ${copy.match(medical)![0].trim()}`);
  }
 }
 return out;
}
