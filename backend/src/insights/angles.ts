import type {ProductProfile} from '../product/profile.ts';
import {themesFor,type Theme} from './themes.ts';
import type {Evidence,Insight} from './mine.ts';

export interface Angle {
 key:string;theme:string;type:'pain'|'benefit'|'objection';title:string;
 persona:string;awareness:string;problem:string;doubt:string;message:string;hook:string;hooks:string[];visual:string;check:string;
 /** Quoted from reviews. */
 evidence:Evidence[];mentions:{pain:number;benefit:number};
 /** Our reading of that evidence. */
 inference:string;
 /** What to test, and what would prove it wrong. */
 hypothesis:string;
}
export const fill=(text:string,name:string)=>text.replaceAll('{p}',name);

export function buildAngles(profile:ProductProfile,insights:Insight[]):Angle[] {
 const name=profile.name&&!/^[A-Z0-9]{10}$/.test(profile.name)?profile.name:profile.searchQuery||'المنتج';
 const get=(kind:string,id:string)=>insights.find(i=>i.kind===kind&&i.theme===id);
 const place=insights.find(i=>i.kind==='situation');
 const make=(t:Theme):Angle[]=>{
  const pain=get('pain',t.id),benefit=get('benefit',t.id),objection=get('objection',t.id);
  const p=pain?.mentions||0,b=benefit?.mentions||0;if(t.operational||!p&&!b)return [];
  // As many complaints as praise is a doubt to answer, not a benefit to promise.
  const type=b>p?'benefit':objection&&b?'objection':'pain';
  const evidence=[...(type==='benefit'?benefit!.evidence:pain!.evidence),...(type==='benefit'?pain?.evidence||[]:benefit?.evidence||[])].slice(0,5);
  const hooks=t.hooks.map(h=>fill(h,name));const thin=p+b<3?' العينة صغيرة، فاعتبرها إشارة مبدئية.':'';
  return [{key:t.id,theme:t.id,type,title:type==='pain'?`مشكلة: ${t.label}`:type==='objection'?`رد على اعتراض: ${t.label}`:`ميزة: ${t.label}`,
   persona:t.persona+(place?`، واستخدامه الأقرب: ${place.label}`:''),
   awareness:type==='pain'?'واعٍ بالمشكلة':type==='objection'?'واعٍ بالمنتج ومتردد':'واعٍ بالحل ويقارن',
   problem:t.problem,doubt:t.objection,message:fill(t.promise,name),hook:hooks[0],hooks,visual:t.visual,check:t.check,evidence,mentions:{pain:p,benefit:b},
   inference:(type==='benefit'?`${b} مشترٍ ذكروا «${t.label}» كميزة${p?` مقابل ${p} اشتكوا منها`:''}، فالأقرب أنها سبب شراء يستحق الإظهار.`:`${p} مشترٍ اشتكوا من «${t.label}»${b?` مقابل ${b} مدحوها`:''}، فالأقرب أن من يفكر في الشراء قلق منها.`)+thin,
   hypothesis:`إعلان يبدأ بـ«${hooks[0]}» ويعرض ${t.visual.split('،')[0]} سيحقق نسبة مشاهدة أول 3 ثوانٍ وCTR أعلى من إعلانك الحالي لنفس الجمهور. لو لم يتفوق بعد وصول النسختين لنفس عدد المشاهدات، فالزاوية ضعيفة.`}];
 };
 return themesFor(profile.family).flatMap(make).sort((a,b)=>b.mentions.pain+b.mentions.benefit-a.mentions.pain-a.mentions.benefit).slice(0,8);
}
