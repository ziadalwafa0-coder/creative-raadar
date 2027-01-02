import type {Product,Scene,Script} from './schema.ts';
export const FPS=30;
export interface Word {text:string;from:number;to:number}
export interface Timed extends Scene {from:number;frames:number;words:Word[];voiceFile?:string;cuts:Cut[]}
export interface Cut {file:string;at:number;frames:number;startFrom:number;zoom:[number,number]}
export interface AdProps {style:'drawn'|'footage';[key:string]:unknown;name:string;disclaimer?:string;image?:string;placeholder:boolean;scenes:Timed[];total:number}

/** Spoken Egyptian Arabic in ads runs near 2.5 words a second; a recorded voice replaces this estimate. */
const WORDS_PER_SECOND=2.5;
const LEAD=6,TAIL=14,MIN=66;

/** The bed plays at 100 beats a minute, so a beat is exactly 18 frames and every cut can land on one. */
export const BEAT=18;
export interface Ready {file:string;seconds:number}
/** ready[scene][shot] are the prepared vertical clips, already trimmed to start at the shot's own start. */
export function cutScene(frames:number,ready:Ready[],opening:boolean):Cut[] {
 if(!ready.length)return [];
 const cuts:Cut[]=[];const used=ready.map(()=>0);let at=0,n=0;
 // Every shot is seen at least once; the opening changes picture faster to hold the first seconds.
 const step=Math.max(BEAT,Math.min(BEAT*(opening?1.5:2),Math.floor(frames/ready.length/(BEAT/2))*(BEAT/2)));
 while(at<frames){
  let length=Math.min(step,frames-at);if(frames-at-length<BEAT)length=frames-at;
  const i=n%ready.length,total=Math.floor(ready[i].seconds*FPS);
  if(length>total)length=Math.max(BEAT,total);
  if(used[i]+length>total)used[i]=0;
  // Returning to a shot punches in closer, so it never reads as the same picture twice.
  const close=Math.floor(n/ready.length)%2?1.28:1;const push=n%2?[1.1,1.02]:[1.02,1.12];
  cuts.push({file:ready[i].file,at,frames:length,startFrom:used[i],zoom:[push[0]*close,push[1]*close]});
  used[i]+=length;at+=length;n++;
 }
 return cuts;
}

/** voices[i] is the recording of scene i, when there is one. */
export function timeline(product:Product,script:Script,voices:(Ready|undefined)[]=[],ready:Ready[][]=[]):AdProps {
 let from=0;const footage=script.style==='footage';
 const scenes=script.scenes.map((scene,i):Timed=>{
  const texts=scene.voice.split(/\s+/).filter(Boolean);
  const voice=voices[i];
  const spoken=Math.round((voice?.seconds??texts.length/WORDS_PER_SECOND)*FPS);
  const last=i===script.scenes.length-1;
  let frames=Math.max(MIN,LEAD+spoken+TAIL,(scene.items?.length||0)*24+30)+(last?30:0);
  // On footage the pauses are tighter and every scene ends on a beat.
  if(footage)frames=Math.ceil(Math.max(BEAT*3,LEAD+spoken+4+(last?40:0))/BEAT)*BEAT;
  // Longer words take longer to say, so the highlight is spread by letters and not evenly.
  const weight=texts.reduce((n,w)=>n+w.length+2,0);let at=LEAD;
  const words=texts.map(text=>{const size=(text.length+2)/weight*spoken;const w={text,from:Math.round(at),to:Math.round(at+size)};at+=size;return w;});
  const timed={...scene,from,frames,words,voiceFile:voice?.file,cuts:footage?cutScene(frames,ready[i]||[],i===0):[]};from+=frames;return timed;
 });
 return {style:script.style||'drawn',name:product.name,disclaimer:product.disclaimer,image:product.image.file,placeholder:product.image.rights==='placeholder',scenes,total:from};
}
/** Short caption lines, broken early at punctuation. */
export function lines(words:Word[],most=4):Word[][] {
 const out:Word[][]=[];let line:Word[]=[];
 for(const w of words){line.push(w);if(line.length===most||/[.،؟!]$/.test(w.text)){out.push(line);line=[];}}
 if(line.length)out.push(line);
 return out;
}
