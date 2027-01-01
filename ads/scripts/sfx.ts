import {mkdirSync,writeFileSync} from 'node:fs';import {join} from 'node:path';
/** Every sound is computed here, so no ad carries a track that belongs to someone else. */
const RATE=44100;
function wav(file:string,seconds:number,sample:(t:number)=>number){
 const n=Math.round(seconds*RATE),b=Buffer.alloc(44+n*2);
 b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(RATE,24);b.writeUInt32LE(RATE*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,sample(i/RATE)))*32000),44+i*2);
 writeFileSync(file,b);
}
export function makeSounds(dir:string){
 mkdirSync(dir,{recursive:true});
 let seed=7;const noise=()=>{seed=seed*16807%2147483647;return seed/1073741823.5-1;};
 const band=()=>{let lo=0,mid=0;return(x:number,hz:number,q:number)=>{const k=2*Math.sin(Math.PI*hz/RATE);lo+=k*mid;const hi=x-lo-q*mid;mid+=k*hi;return mid;};};
 const tone=(t:number,hz:number)=>Math.sin(2*Math.PI*hz*t);
 {const b=band();wav(join(dir,'whoosh.wav'),.35,t=>b(noise(),500+5000*Math.sin(Math.PI*t/.35),.5)*Math.sin(Math.PI*t/.35)**2*.5);}
 // Teeth rubbing: dry clicks inside narrow noise, in strokes that match the drawing (0.55 rad a frame).
 {const a=band(),c=band();let click=0;wav(join(dir,'grind.wav'),8,t=>{const stroke=Math.abs(Math.cos(.55*30*t));if(noise()>.992)click=1;click*=.985;const x=noise()*(.25+click);return (a(x,1150,.18)*.5+c(x,2700,.25)*.35)*stroke**1.5;});}
 {const b=band();wav(join(dir,'settle.wav'),.7,t=>tone(t,190-120*t)*Math.exp(-9*t)*.7+b(noise(),900,.4)*Math.exp(-22*t)*.4);}
 wav(join(dir,'pop.wav'),.16,t=>tone(t,520+1800*t)*Math.exp(-28*t)*.7);
 wav(join(dir,'chime.wav'),1.5,t=>[[784,0],[1047,.11],[1319,.22]].reduce((s,[hz,at])=>t<at?s:s+(tone(t-at,hz)+.3*tone(t-at,hz*2))*Math.exp(-4.5*(t-at))*.25,0));
 // A soft pulse at 100 beats a minute under everything: bass, a plucked pattern and a light hat.
 {const bass=[110,110,87.31,98],notes=[[440,523.25,659.25],[440,523.25,659.25],[349.23,440,523.25],[392,493.88,587.33]];const beat=.6;const h=band();
  wav(join(dir,'bed.wav'),45,t=>{const bar=Math.floor(t/(beat*4))%4,inBeat=t%beat,half=t%(beat/2),step=Math.floor(t/(beat/2));
   const kick=tone(inBeat,55+60*Math.exp(-30*inBeat))*Math.exp(-11*inBeat)*.5,low=tone(t,bass[bar])*Math.exp(-2.5*inBeat)*.22;
   const pluck=(tone(half,notes[bar][step%3])+.4*tone(half,notes[bar][step%3]*2))*Math.exp(-9*half)*Math.min(1,half*300)*.13;
   return kick+low+pluck+h(noise(),7500,.6)*(step%2?Math.exp(-60*half)*.14:0);});}
 // The edit's own sounds.
 {const b=band();wav(join(dir,'riser.wav'),1.2,t=>{const k=t/1.2;return b(noise(),300+6500*k*k,.35)*k*k*.5+tone(t,220+330*k*k)*k*k*.12;});}
 {const b=band();wav(join(dir,'impact.wav'),1.1,t=>tone(t,70-25*t)*Math.exp(-4.5*t)*.85+b(noise(),1600,.7)*Math.exp(-14*t)*.5);}
 {const b=band();wav(join(dir,'tick.wav'),.09,t=>b(noise(),3800,.5)*Math.exp(-60*t)*.8);}
 wav(join(dir,'thud.wav'),.3,t=>tone(t,120-160*t)*Math.exp(-13*t)*.8);
 {const a=band(),b=band();let bubble=0;wav(join(dir,'water.wav'),6,t=>{if(noise()>.9985)bubble=1;bubble*=.999;return (a(noise(),1900,.9)*.16+b(noise(),620+300*Math.sin(t*9),.35)*.12)*(1+bubble*.5);});}
 // Four chords in a minor key, 808-style bass, clap on two and four, hats in eighths with a skip.
 const roots=[55,55,43.65,49],chords=[[220,261.63,329.63],[220,261.63,329.63],[174.61,220,261.63],[196,246.94,293.66]],beat=.6;
 for(const low of [true,false]){const hat=band(),clap=band();let held=0;
  wav(join(dir,low?'beat-low.wav':'beat.wav'),40,t=>{
   const bar=Math.floor(t/(beat*4))%4,n=Math.floor(t/beat)%4,inBeat=t%beat,eighth=Math.floor(t/(beat/2))%8,inEighth=t%(beat/2);
   const kickAt=n===0?inBeat:eighth===5?inEighth:n===2?inBeat:9;
   const kick=kickAt<beat?Math.sin(2*Math.PI*(48*kickAt+9*(1-Math.exp(-28*kickAt))/2.2))*Math.exp(-7*kickAt)*.75:0;
   const sub=Math.tanh(2*tone(t,roots[bar]))*Math.exp(-1.6*(t%(beat*2)))*.3;
   const pad=chords[bar].reduce((a,hz)=>a+tone(t,hz)+.5*tone(t,hz*1.004),0)*.035;
   const pluck=(tone(inEighth,chords[bar][[0,2,1,2,0,1,2,1][eighth]]*2)+.3*tone(inEighth,chords[bar][0]*4))*Math.exp(-11*inEighth)*Math.min(1,inEighth*400)*.13;
   if(low){held+=.03*((kick*.7+sub+pad*1.6)-held);return held*1.1;}
   const claps=clap(noise(),1700,.45)*(n%2===1?Math.exp(-17*inBeat)*(inBeat<.025?.6+.4*Math.sin(inBeat*700):1):0)*.75;
   return Math.tanh(kick+sub+pad+pluck+claps+hat(noise(),8500,.6)*Math.exp(-(eighth===7?22:70)*inEighth)*.2);});}
}
