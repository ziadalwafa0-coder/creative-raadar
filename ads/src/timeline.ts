import type {Product,Scene,Script} from './schema.ts';
export const FPS=30;
export interface Word {text:string;from:number;to:number}
export interface Timed extends Scene {from:number;frames:number;words:Word[];voiceFile?:string}
export interface AdProps {[key:string]:unknown;name:string;disclaimer?:string;image?:string;placeholder:boolean;scenes:Timed[];total:number}

/** Spoken Egyptian Arabic in ads runs near 2.5 words a second; a recorded voice replaces this estimate. */
const WORDS_PER_SECOND=2.5;
const LEAD=6,TAIL=14,MIN=66;

/** voices[i] is the recording of scene i, when there is one. */
export function timeline(product:Product,script:Script,voices:({file:string;seconds:number}|undefined)[]=[]):AdProps {
 let from=0;
 const scenes=script.scenes.map((scene,i):Timed=>{
  const texts=scene.voice.split(/\s+/).filter(Boolean);
  const voice=voices[i];
  const spoken=Math.round((voice?.seconds??texts.length/WORDS_PER_SECOND)*FPS);
  const frames=Math.max(MIN,LEAD+spoken+TAIL,(scene.items?.length||0)*24+30)+(i===script.scenes.length-1?30:0);
  // Longer words take longer to say, so the highlight is spread by letters and not evenly.
  const weight=texts.reduce((n,w)=>n+w.length+2,0);let at=LEAD;
  const words=texts.map(text=>{const size=(text.length+2)/weight*spoken;const w={text,from:Math.round(at),to:Math.round(at+size)};at+=size;return w;});
  const timed={...scene,from,frames,words,voiceFile:voice?.file};from+=frames;return timed;
 });
 return {name:product.name,disclaimer:product.disclaimer,image:product.image.file,placeholder:product.image.rights==='placeholder',scenes,total:from};
}
/** Short caption lines: at most four words, broken early at punctuation. */
export function lines(words:Word[]):Word[][] {
 const out:Word[][]=[];let line:Word[]=[];
 for(const w of words){line.push(w);if(line.length===4||/[.،؟!]$/.test(w.text)){out.push(line);line=[];}}
 if(line.length)out.push(line);
 return out;
}
