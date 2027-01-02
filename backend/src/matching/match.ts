import {readAttributes,type Attributes,type ProductProfile} from '../product/profile.ts';
import {familyOf,isAccessory} from './families.ts';
import type {VisionResult} from './vision.ts';

export type MatchClass='exact'|'close'|'related'|'rejected'|'unverified';
/** ok: true = confirmed, false = contradicts, null = could not be checked. */
export interface MatchReason {ok:boolean|null;text:string}
export interface MatchResult {class:MatchClass;score:number;reasons:MatchReason[]}
export type MatchLevel='exact'|'near'|'similar';
const alike:MatchClass[]=['exact','close','unverified','related'];
/** What each level opens, best first. Nothing waits for the user: a similar product is enough, and each result shows its class. Older jobs say "near". */
export const collected:Record<MatchLevel,MatchClass[]>={exact:['exact'],near:alike,similar:alike};

const stop=new Set('the and with for new mini micro portable electric rechargeable wireless cordless inch black white pack pcs of in to a'.split(' '));
const words=(text:string)=>new Set((text.toLowerCase().match(/[a-z]{3,}/g)||[]).filter(w=>!stop.has(w)).map(w=>w.replace(/(?<=[a-z]{3})s$/,'')));
const same=(a:unknown,b:unknown)=>String(a).toLowerCase()===String(b).toLowerCase();

/** A contradiction here means a different product, not a variation of it. */
const hard:[keyof Attributes,string][]=[['tiers','عدد الأدوار'],['model','الموديل'],['doubleRod','العمود المزدوج']];
/** A contradiction here means another variation: shown as related, never merged. */
const soft:[keyof Attributes,string][]=[['pieces','عدد القطع'],['watts','القدرة بالوات'],['volts','الفولت'],['capacity','السعة'],['color','اللون'],['material','الخامة'],['dimensions','المقاس']];
const flags:[keyof Attributes,string][]=[['cover','الغطاء'],['wheels','العجل'],['cordless','لاسلكي'],['foldable','قابل للطي'],['steam','البخار']];

export function classifyProduct(profile:ProductProfile,title:string,vision?:VisionResult):MatchResult {
 const reasons:MatchReason[]=[];const wanted=profile.attributes,found=readAttributes(title);
 let rejected=false,variation=false,unknown=0,confirmed=0,sku=false;
 const wantedFamily=profile.family,titleFamily=familyOf(title);
 if(isAccessory(title)&&!isAccessory(profile.searchQuery)){rejected=true;reasons.push({ok:false,text:'قطعة غيار أو ملحق وليس المنتج نفسه'});}
 if(wantedFamily){
  if(titleFamily?.id===wantedFamily)reasons.push({ok:true,text:`نفس نوع المنتج: ${titleFamily.ar}`});
  else{rejected=true;reasons.push({ok:false,text:titleFamily?`نوع مختلف: ${titleFamily.ar} بدل ${profile.familyLabel}`:`العنوان لا يذكر أنه ${profile.familyLabel}`});}
 }else{
  const need=[...words(profile.searchQuery)],have=words(title);const cover=need.length?need.filter(w=>have.has(w)).length/need.length:0;
  if(!need.length)unknown++;
  if(cover>=0.7)reasons.push({ok:true,text:`العنوان يغطي ${Math.round(cover*100)}٪ من كلمات المنتج`});
  else if(cover>=0.4){variation=true;reasons.push({ok:null,text:`العنوان يغطي ${Math.round(cover*100)}٪ فقط من كلمات المنتج`});}
  else{rejected=true;reasons.push({ok:false,text:'العنوان لا يشترك مع المنتج في كلماته الأساسية'});}
 }
 for(const [key,label]of hard){
  if(wanted[key]===undefined)continue;
  if(key==='model'){
   if(title.toLowerCase().replace(/[^a-z0-9]/g,'').includes(String(wanted.model).toLowerCase().replace(/[^a-z0-9]/g,''))){confirmed++;sku=true;reasons.push({ok:true,text:`الموديل ${wanted.model} مذكور`});}
   else if(found.model){rejected=true;reasons.push({ok:false,text:`موديل مختلف: ${found.model} بدل ${wanted.model}`});}
   else{unknown++;reasons.push({ok:null,text:`الموديل ${wanted.model} غير مذكور في العنوان`});}
  }else if(found[key]===undefined){unknown++;reasons.push({ok:null,text:`${label} غير مذكور في العنوان`});}
  else if(same(found[key],wanted[key])){confirmed++;reasons.push({ok:true,text:wanted[key]===true?`${label} مؤكد`:`${label} مطابق: ${wanted[key]}`});}
  else{rejected=true;reasons.push({ok:false,text:`${label} مختلف: ${found[key]} بدل ${wanted[key]}`});}
 }
 if(wanted.brand){
  if(new RegExp(`\\b${wanted.brand.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b`,'i').test(title)){confirmed++;reasons.push({ok:true,text:`نفس البراند: ${wanted.brand}`});}
  else{variation=true;reasons.push({ok:false,text:`البراند ${wanted.brand} غير مذكور`});}
 }
 for(const [key,label]of soft){
  if(wanted[key]===undefined)continue;
  if(found[key]===undefined){unknown++;reasons.push({ok:null,text:`${label} غير مذكور في العنوان`});}
  else if(same(found[key],wanted[key])){confirmed++;reasons.push({ok:true,text:`${label} مطابق: ${wanted[key]}`});}
  else{variation=true;reasons.push({ok:false,text:`${label} مختلف: ${found[key]} بدل ${wanted[key]}`});}
 }
 for(const [key,label]of flags){
  if(!wanted[key])continue;
  if(found[key]){confirmed++;reasons.push({ok:true,text:`${label} مؤكد`});}else{unknown++;reasons.push({ok:null,text:`${label} غير مذكور في العنوان`});}
 }
 // A vision failure is reported as "not checked". It can never raise a product to a match.
 if(vision)reasons.push({ok:vision.verdict==='same'?true:null,text:vision.note});
 let result:MatchClass;
 if(rejected)result='rejected';
 else if(variation)result='related';
 else if(vision?.verdict==='same')result=sku&&!unknown?'exact':'close'; // A matching photo alone never proves the same SKU: listings share photos.
 else if(vision)result='unverified';
 else result=unknown?'unverified':'close';
 const checked=confirmed+unknown;
 let score=50+(checked?25*confirmed/checked:15)+(vision?.verdict==='same'?23:0);
 if(vision?.similarity!==undefined){
  // Orders candidates inside their class; it is not evidence, so it never moves one to a better class.
  score=score*0.5+vision.similarity*50;reasons.push({ok:null,text:`تشابه الشكل ${Math.round(vision.similarity*100)}٪ حسب نموذج صور محلي، للترتيب فقط`});
 }
 score=result==='rejected'?0:Math.round(Math.max(1,Math.min(result==='exact'?98:result==='close'?90:result==='related'?55:65,score)));
 return {class:result,score,reasons};
}
