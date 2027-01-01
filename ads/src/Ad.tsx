import {AbsoluteFill,Audio,Easing,interpolate,Sequence,spring,staticFile,useCurrentFrame,useVideoConfig} from 'remotion';
import type {Art} from './schema.ts';
import {lines,type AdProps,type Timed} from './timeline.ts';
import {amber,Drawing,ground,ink,ivory,light} from './art.tsx';

const clamp={extrapolateLeft:'clamp',extrapolateRight:'clamp'} as const;
const artOf=(s:Timed,last:boolean):Art=>s.art||(last?'cta':'product');

/** Everything readable stays between 14% and 65% of the height, clear of the Reels and Stories interface. */
function Scene({scene,art,props,first}:{scene:Timed;art:Art;props:AdProps;first:boolean}){
 const f=useCurrentFrame();const {fps}=useVideoConfig();
 const wipe=first?100:interpolate(f,[0,9],[0,100],{...clamp,easing:Easing.out(Easing.cubic)});
 const pop=first?1:spring({frame:f-3,fps,config:{damping:13,stiffness:170}});
 const line=lines(scene.words).find(l=>f<l[l.length-1].to+3)||lines(scene.words).at(-1)||[];
 const zoom=interpolate(f,[0,scene.frames],[1,1.05]);
 return <AbsoluteFill style={{background:ground[art],clipPath:`inset(${100-wipe}% 0 0 0)`}}>
  <AbsoluteFill style={{transform:`scale(${zoom})`}}><Drawing art={art} items={scene.items} image={props.image}/></AbsoluteFill>
  <div style={{position:'absolute',top:280,left:65,right:65,textAlign:'center',fontSize:scene.text.length>20?84:scene.text.length>14?96:118,fontWeight:800,lineHeight:1.12,color:light(art)?ink:ivory,transform:`scale(${pop*(art==='cta'?1+.025*Math.sin(f/5):1)})`}}>{art==='cta'?<span style={{display:'inline-block',background:ink,color:ivory,borderRadius:70,padding:'20px 60px 16px',lineHeight:1}}>{scene.text}</span>:scene.text}</div>
  {line.length>0&&<div style={{position:'absolute',top:art==='cta'?1085:1130,left:60,right:60,display:'flex',justifyContent:'center'}}><div style={{background:'rgba(10,11,38,.9)',borderRadius:28,padding:'6px 36px 16px',fontSize:62,fontWeight:700,color:'#fff',textAlign:'center',lineHeight:1.35}}>
   {line.map((w,i)=><span key={i} style={{color:f>=w.from?amber:'#fff'}}>{i?' ':''}{w.text}</span>)}</div></div>}
  {art==='cta'&&props.disclaimer&&<div style={{position:'absolute',top:1198,left:60,right:60,textAlign:'center',fontSize:36,fontWeight:600,color:ink}}>{props.disclaimer}</div>}
  {props.placeholder&&(art==='product'||art==='cta')&&<div style={{position:'absolute',top:1000,left:60,background:ink,color:ivory,fontSize:34,fontWeight:600,padding:'2px 24px 8px',borderRadius:20}}>{props.image?"مسودة: صورة المنتج في انتظار التأكيد":"رسم مؤقت مكان صورة المنتج"}</div>}
 </AbsoluteFill>;
}
export const fontCss=()=>(['arabic','latin'] as const).flatMap(set=>[600,700,800].map(w=>`@font-face{font-family:Baloo;font-weight:${w};src:url(${staticFile(`baloo-${set}-${w}.woff2`)}) format('woff2');${set==='latin'?'unicode-range:U+0000-00FF,U+2000-206F;':'unicode-range:U+0600-06FF,U+FB50-FDFF,U+FE70-FEFC;'}}`)).join('');
const effects:Partial<Record<Art,string>>={bedroom:'grind',grind:'grind',pressure:'grind',guard:'settle',split:'grind',comment:'pop',product:'pop',cta:'chime'};

export function Ad(props:AdProps){
 return <AbsoluteFill style={{fontFamily:'Baloo',direction:'rtl',background:ink}}><style>{fontCss()}</style>
  <Audio src={staticFile('sfx/bed.wav')} volume={f=>interpolate(f,[0,15,props.total-25,props.total],[0,.5,.5,0],clamp)*(props.scenes.some(s=>s.voiceFile)?.5:1)}/>
  {props.scenes.map((s,i)=>{const art=artOf(s,i===props.scenes.length-1);const effect=effects[art];
   return <Sequence key={i} from={s.from} durationInFrames={s.frames+(i<props.scenes.length-1?10:0)}>
    <Scene scene={s} art={art} props={props} first={i===0}/>
    {i>0&&<Audio src={staticFile('sfx/whoosh.wav')} volume={.5}/>}
    {effect&&<Audio src={staticFile(`sfx/${effect}.wav`)} volume={effect==='grind'?f=>interpolate(f,[0,4,s.frames-8,s.frames],[0,.8,.8,0],clamp)*(s.voiceFile?.35:1):.8}/>}
    {(art==='steps'||art==='checklist')&&(s.items||[]).map((_,n)=><Sequence key={n} from={14+n*22}><Audio src={staticFile('sfx/pop.wav')} volume={.7}/></Sequence>)}
    {s.voiceFile&&<Sequence from={6}><Audio src={staticFile(s.voiceFile)}/></Sequence>}
   </Sequence>;})}
 </AbsoluteFill>;
}
