import {createHash} from 'node:crypto';
import type {Marketplace} from '../types.ts';
import {normalizeQuery} from '../utils.ts';
import {amazonProductName} from './names.ts';
import {productReference} from './reference.ts';
import {familyOf,type FamilyId} from '../matching/families.ts';

/** Attributes read literally from a name or listing title. An absent attribute is unknown, never "no". */
export interface Attributes {
 tiers?:number;pieces?:number;watts?:number;volts?:number;capacity?:string;model?:string;brand?:string;color?:string;material?:string;dimensions?:string;
 cover?:true;wheels?:true;doubleRod?:true;cordless?:true;foldable?:true;steam?:true;
}
export interface ProductProfile {
 name:string;searchQuery:string;family?:FamilyId;familyLabel?:string;attributes:Attributes;keyFeatures:string[];hasImage:boolean;
}
export interface ProductInput {
 name:string;reference?:string;marketplace:Marketplace;searchQuery?:string;notes?:string;
 attributes?:Partial<Record<'brand'|'model'|'color'|'material'|'dimensions',string>>&{pieces?:number};
}

const colors=['black','white','red','blue','green','gray','grey','silver','gold','pink','brown','beige','purple','orange','yellow'];
const materials=['wood','wooden','bamboo','metal','steel','stainless steel','plastic','fabric','silicone','aluminum','ceramic','glass'];
const pick=(text:string,list:string[])=>[...list].sort((a,b)=>b.length-a.length).find(word=>new RegExp(`\\b${word}\\b`,'i').test(text));

export function readAttributes(title:string):Attributes {
 const text=title.replace(/[×*]/g,'x');const number=(re:RegExp)=>{const m=text.match(re);return m?Number(m[1]):undefined;};
 const words:Record<string,number>={two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
 const wordTier=text.match(/\b(two|three|four|five|six|seven|eight|nine|ten)[- ]?(?:tiers?|shelf|shelves|layers?)\b/i)?.[1];
 const dims=text.match(/\b(\d+(?:\.\d+)?)\s*(?:"|in(?:ch(?:es)?)?|cm)?\s*[a-z]?\s*x\s*(\d+(?:\.\d+)?)(?:[^x\d]{0,8}x\s*(\d+(?:\.\d+)?))?/i);
 const material=pick(text,materials);
 const out:Attributes={
  tiers:number(/\b(\d+)\s*[- ]?(?:tiers?|layers?|shelf|shelves)\b/i)??(wordTier?words[wordTier.toLowerCase()]:undefined),
  pieces:number(/\b(\d+)\s*[- ]?(?:pieces?|pcs|pc|pack|count)\b/i)??number(/\b(?:pack|set) of (\d+)\b/i),
  watts:number(/\b(\d+)\s*(?:w|watts?)\b/i),volts:number(/\b(\d+)\s*(?:v|volts?)\b/i),
  capacity:text.match(/\b(\d+(?:\.\d+)?\s*(?:ml|l|liters?|oz|gal))\b/i)?.[1].toLowerCase().replace(/\s+/g,''),
  model:text.match(/\b[A-Z]{1,6}-?\d{2,6}[A-Z]?\b/g)?.find(m=>!/^(?:UV|USB|LED|IPX?)\d*$/.test(m)),
  color:pick(text,colors)?.replace('grey','gray'),material:material==='wooden'?'wood':material,
  dimensions:dims?[dims[1],dims[2],dims[3]].filter(Boolean).join('x'):undefined,
  cover:/\b(?:cover(?:ed)?|enclosed|zipper|closet|dustproof)\b/i.test(text)&&!/\b(?:no|without) cover\b/i.test(text)||undefined,
  wheels:/\b(?:wheels?|wheeled|rolling|casters?)\b/i.test(text)||undefined,
  doubleRod:/\b(?:double|dual|two|2)[ -]?(?:rods?|rails?|bars?)\b/i.test(text)||undefined,
  cordless:/\b(?:cordless|wireless|rechargeable|battery[- ]powered)\b/i.test(text)||undefined,
  foldable:/\b(?:fold(?:able|ing)|collapsible)\b/i.test(text)||undefined,
  steam:/\bsteam(?:er)?\b/i.test(text)||undefined,
 } as Attributes;
 return Object.fromEntries(Object.entries(out).filter(([,v])=>v!==undefined&&v!==false)) as Attributes;
}

export const isArabic=(text:string)=>/[\u0621-\u064a]/.test(text);

export interface Interpreted {
 profile:ProductProfile;asin?:string;marketplace:Marketplace;
 /** The name is Arabic and outside the local catalogue: the user must supply or confirm the English phrase. */
 needsSearchQuery:boolean;conflicts:string[];
}

/** Pure interpretation of what the user typed. It never invents a brand, model or ASIN. */
export function interpretInput(input:ProductInput,hasImage=false):Interpreted {
 const rawName=input.name.normalize('NFKC').trim().replace(/\s+/g,' ');
 const reference=productReference(input.reference?.trim()||rawName,input.marketplace);
 const name=reference&&!input.reference?.trim()?'':rawName;
 const supplied=input.searchQuery?.trim();
 const searchQuery=supplied||(isArabic(name)?amazonProductName(name)||'':name);
 const family=familyOf(searchQuery);const conflicts:string[]=[];
 const slug=(()=>{try{const path=decodeURIComponent(new URL(input.reference||rawName).pathname);const part=path.split('/').find(p=>p.includes('-')&&!/^B0/i.test(p));return part?.replace(/-/g,' ');}catch{return undefined;}})();
 if(slug&&searchQuery){
  const linkFamily=familyOf(slug);
  if(family&&linkFamily&&family.id!==linkFamily.id)conflicts.push(`الاسم يشير إلى «${family.ar}» لكن الرابط يشير إلى «${linkFamily.ar}». راجع الرابط أو الاسم قبل البدء.`);
 }
 const extra=Object.fromEntries(Object.entries(input.attributes||{}).filter(([,v])=>v!==undefined&&v!==''));
 const attributes={...readAttributes(searchQuery),...extra} as Attributes;
 return {
  profile:{name:name||reference?.asin||'',searchQuery,family:family?.id,familyLabel:family?.ar,attributes,keyFeatures:featureLabels(attributes),hasImage},
  asin:reference?.asin,marketplace:reference?.market||input.marketplace,
  needsSearchQuery:!reference&&searchQuery.length<3,conflicts,
 };
}

export function featureLabels(a:Attributes):string[] {
 return [a.tiers&&`${a.tiers} أدوار`,a.pieces&&`${a.pieces} قطعة`,a.watts&&`${a.watts} وات`,a.volts&&`${a.volts} فولت`,a.capacity&&`سعة ${a.capacity}`,a.model&&`موديل ${a.model}`,a.brand&&`براند ${a.brand}`,a.color&&`لون ${a.color}`,a.material&&`خامة ${a.material}`,a.dimensions&&`مقاس ${a.dimensions}`,
  a.cover&&'بغطاء',a.wheels&&'بعجل',a.doubleRod&&'عمود مزدوج',a.cordless&&'لاسلكي',a.foldable&&'قابل للطي',a.steam&&'بخار'].filter(Boolean) as string[];
}

/** Changes whenever anything that defines the product changes, so results of an earlier product can never be reused. */
export function fingerprintOf(value:{profile:ProductProfile;asin?:string;marketplace:string;imageHash?:string}):string {
 const {name,searchQuery,attributes}=value.profile;
 return createHash('sha256').update(JSON.stringify([normalizeQuery(name),normalizeQuery(searchQuery),Object.entries(attributes).sort(([a],[b])=>a<b?-1:1),value.asin||'',value.marketplace,value.imageHash||''])).digest('hex');
}
