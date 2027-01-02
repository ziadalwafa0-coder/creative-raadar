import type {Clip,Script} from './schema.ts';
/** A video Creative Radaar found, as its export names the fields. cues are its captions, when the source has them. */
export interface Found {url:string;source_url:string;review_id?:string;title?:string;body?:string;rating?:number|null;match_class?:string;playback_status?:string;cues?:{at:number;text:string}[]}
export interface Pick {id:string;scene:number;score:number;why:string[];moment?:{at:number;text:string};title:string;source:string;url:string;approved:boolean}

const fold=(t:string)=>t.toLowerCase().replace(/[\u064b-\u0652ـ]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي');
const closeness:Record<string,number>={exact:3,close:2,unverified:0,related:0};

/**
 * Ranks found videos by what is known without opening them: the review's words, its captions and how sure the product match is.
 * Each scene gets its best video, a video serves one scene, and nothing is approved here.
 */
export function shortlist(script:Script,found:Found[],most=8):Pick[] {
 const options:Pick[]=[];
 for(const [scene,s] of script.scenes.entries())for(const v of found){
  if(!s.want?.length||v.playback_status==='invalid')continue;
  const text=fold([v.title,v.body].join(' '));const words=s.want.filter(w=>text.includes(fold(w)));
  const cue=v.cues?.find(c=>s.want!.some(w=>fold(c.text).includes(fold(w))));
  if(!words.length&&!cue)continue;
  const near=closeness[v.match_class||'']||0;const why=[];
  if(words.length)why.push(`المراجعة بتتكلم عن: ${words.join('، ')}`);
  if(cue)why.push(`بيقولها بصوته عند الثانية ${Math.round(cue.at)}`);
  if(near===3)why.push('نفس المنتج');else if(near===2)why.push('منتج قريب');
  options.push({id:v.review_id||v.source_url,scene,score:words.length*3+(cue?4:0)+near,why,moment:cue,title:v.title||'',source:v.source_url,url:v.url,approved:false});
 }
 options.sort((a,b)=>b.score-a.score);
 const taken=new Set<string>(),filled=new Map<number,number>(),out:Pick[]=[];
 for(const round of [1,2])for(const o of options){
  if(out.length>=most)break;if(taken.has(o.id)||(filled.get(o.scene)||0)>=round)continue;
  taken.add(o.id);filled.set(o.scene,(filled.get(o.scene)||0)+1);out.push(o);
 }
 return out.sort((a,b)=>a.scene-b.scene||b.score-a.score);
}
/** Only approved picks become clips, each with the name of whoever recorded the permission. */
export function approvedClips(picks:Pick[],confirmedBy:string,date:string):Clip[] {
 return picks.filter(p=>p.approved===true).map(p=>({id:p.id,url:p.url,source:p.source,rights:'permitted',permission:{from:`صاحب المراجعة ${p.id}`,confirmedBy,date}}));
}
/** Puts each approved video in the scene it was suggested for, from the moment its captions point to. */
export function place(script:Script,picks:Pick[]):void {
 for(const p of picks)if(p.approved===true){const s=script.scenes[p.scene];if(!s)continue;s.shots=[...(s.shots||[]).filter(x=>x.clip!==p.id),{clip:p.id,start:Math.max(0,Math.floor((p.moment?.at??0)-.5))}];}
}
/**
 * Fills the script from permitted videos only: each goes where it fits best, and a scene nothing fits reuses one of them
 * from a later second instead of leaving a hole. extra names those scenes, so the owner knows to look at them.
 */
export function cast(script:Script,permitted:Found[]):{script:Script;used:string[];extra:number[]} {
 const out=structuredClone(script);const picks=shortlist(out,permitted,20).map(p=>({...p,approved:true}));place(out,picks);
 const ids=[...new Set([...picks.map(p=>p.id),...permitted.map(v=>v.review_id||v.source_url)])];const extra:number[]=[];
 if(ids.length)for(const [i,s] of out.scenes.entries())if(!s.shots?.length){s.shots=[{clip:ids[extra.length%ids.length],start:2+3*Math.floor(extra.length/ids.length)}];extra.push(i);}
 return {script:out,used:[...new Set(out.scenes.flatMap(s=>(s.shots||[]).map(x=>x.clip)))],extra};
}
