import {motivations,situations,themesFor} from './themes.ts';

export type InsightKind='pain'|'benefit'|'objection'|'desire'|'motivation'|'situation'|'hook'|'format'|'camera'|'demo'|'gap';
/** source = quoted from a review; tag = noted by the user while watching; inference = our marketing reading. */
export type Basis='source'|'tag'|'inference';
export interface Evidence {reviewId?:string;mediaId?:string;asin:string;rating?:number|null;quote:string;url:string}
export interface Insight {kind:InsightKind;theme:string;label:string;basis:Basis;mentions:number;evidence:Evidence[]}
export interface ReviewRow {asin:string;review_id:string;rating:number|null;title:string|null;body:string|null;source_url:string}
export interface MediaRow {id:string;kind:string;title:string|null;asin:string;review_id:string|null;source_url:string;tags:{format?:string;camera?:string;demo?:string;hook?:string}}

const foldArabic=(t:string)=>t.replace(/[\u064b-\u065f\u0670ـ]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي');
const sentences=(text:string)=>text.replace(/<br\s*\/?>/gi,'. ').split(/(?<=[.!?؟\n])\s+|\n+|\bbut\b|\bhowever\b|\s(?:بس|لكن)\s/i).map(s=>s.trim().replace(/^[,،;\s]+/,'')).filter(s=>s.length>3);
const negation=/(?:\b(?:no|not|never|without|isn'?t|wasn'?t|aren'?t|doesn'?t|didn'?t|don'?t|won'?t|hasn'?t|nothing)\b|(?:^|\s)(?:مش|بدون|من غير|مفيش|لا|ما))(?:\s+\S+){0,2}\s*$/i;
/** "It never wobbled" is praise although it contains the complaint word. */
const denied=(sentence:string,re:RegExp)=>{const m=re.exec(sentence);return Boolean(m&&negation.test(sentence.slice(0,m.index)));};

export function mineReviews(reviews:ReviewRow[],media:MediaRow[]=[],family?:string|null):Insight[] {
 const themes=themesFor(family);
 const found=new Map<string,Insight&{seen:Set<string>}>();
 const add=(kind:InsightKind,theme:string,label:string,basis:Basis,e:Evidence)=>{
  const key=kind+':'+theme;let entry=found.get(key);if(!entry)found.set(key,entry={kind,theme,label,basis,mentions:0,evidence:[],seen:new Set()});
  // One reviewer counts once per topic, however often they repeat it.
  const who=e.asin+(e.reviewId||e.mediaId);if(entry.seen.has(who))return;entry.seen.add(who);entry.mentions++;if(entry.evidence.length<6)entry.evidence.push(e);
 };
 for(const r of reviews){
  for(const raw of [r.title||'',...sentences(r.body||'')].filter(Boolean)){
   const s=foldArabic(raw);const quote=raw.length>220?raw.slice(0,217)+'…':raw;
   const e={reviewId:r.review_id,asin:r.asin,rating:r.rating,quote,url:r.source_url};
   for(const t of themes){
    const neg=t.neg.test(s),pos=t.pos.test(s);let mood:'pos'|'neg'|undefined;
    if(neg)mood=denied(s,t.neg)?'pos':'neg';else if(pos)mood=denied(s,t.pos)?'neg':'pos';
    if(mood==='neg'){add('pain',t.id,t.label,'source',e);if((r.rating??3)<=3)add('objection',t.id,t.objection,'source',e);}
    if(mood==='pos')add('benefit',t.id,t.label,'source',e);
   }
   for(const [id,label,re]of situations)if(re.test(s))add('situation',id,label,'source',e);
   for(const [id,label,re]of motivations)if(re.test(s))add('motivation',id,label,'source',e);
  }
 }
 for(const m of media){
  const base={mediaId:m.id,reviewId:m.review_id||undefined,asin:m.asin,url:m.source_url};
  if(m.kind==='video'&&m.title&&m.title.length>=6)add('hook',m.title.toLowerCase().slice(0,80),m.title.slice(0,120),'source',{...base,quote:m.title});
  for(const [kind,value]of [['format',m.tags?.format],['camera',m.tags?.camera],['demo',m.tags?.demo],['hook',m.tags?.hook]] as const)if(value)add(kind,'tag:'+value,value,'tag',{...base,quote:value});
 }
 const mentions=(kind:string,id:string)=>found.get(kind+':'+id)?.mentions||0;
 for(const t of themes){
  const pain=mentions('pain',t.id),benefit=mentions('benefit',t.id),evidence=[...(found.get('pain:'+t.id)?.evidence||[]),...(found.get('benefit:'+t.id)?.evidence||[])].slice(0,4);
  if(pain+benefit)found.set('desire:'+t.id,{kind:'desire',theme:t.id,label:t.desire,basis:'inference',mentions:pain+benefit,evidence,seen:new Set()});
  // A gap needs two reviewers raising the topic and no collected video title or note touching it.
  const covered=media.some(m=>{const text=foldArabic([m.title,m.tags?.demo,m.tags?.hook].filter(Boolean).join(' '));return t.pos.test(text)||t.neg.test(text);});
  if(!t.operational&&pain+benefit>=2&&media.some(m=>m.kind==='video')&&!covered)found.set('gap:'+t.id,{kind:'gap',theme:t.id,label:`المشترون يتكلمون عن «${t.label}» ولا يظهر ذلك في عناوين الفيديوهات المجمعة`,basis:'inference',mentions:pain+benefit,evidence,seen:new Set()});
 }
 return [...found.values()].map(({seen,...i})=>i).sort((a,b)=>b.mentions-a.mentions||a.theme.localeCompare(b.theme));
}
