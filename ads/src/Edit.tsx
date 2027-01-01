import {AbsoluteFill,Audio,Easing,Img,interpolate,OffthreadVideo,Sequence,spring,staticFile,useCurrentFrame,useVideoConfig} from 'remotion';
import {BEAT,lines,type AdProps,type Cut,type Timed} from './timeline.ts';
import {fontCss} from './Ad.tsx';
import {amber,ink,ivory} from './art.tsx';

const clamp={extrapolateLeft:'clamp',extrapolateRight:'clamp'} as const;
const shadow='0 4px 0 rgba(0,0,0,.55), 0 0 26px rgba(0,0,0,.65)';

/** A cut lands as a small punch that settles, then the frame keeps creeping so nothing ever stands still. */
function Picture({cut,entry}:{cut:Cut;entry:boolean}){
 const f=useCurrentFrame();
 const punch=interpolate(f,[0,7],[entry?.16:.07,0],{...clamp,easing:Easing.out(Easing.cubic)});
 const whip=entry?interpolate(f,[0,6],[1,0],{...clamp,easing:Easing.out(Easing.quad)}):0;
 const zoom=interpolate(f,[0,cut.frames],cut.zoom)+punch;
 return <AbsoluteFill style={{transform:`translateX(${whip*260}px) scale(${zoom+whip*.25})`,filter:whip?`blur(${whip*22}px)`:undefined}}>
  <OffthreadVideo muted src={staticFile(cut.file)} startFrom={cut.startFrom} style={{width:'100%',height:'100%',objectFit:'cover'}}/></AbsoluteFill>;
}
function Missing({scene}:{scene:Timed}){
 return <AbsoluteFill style={{background:'#1b1c22',alignItems:'center',justifyContent:'center'}}><div style={{width:800,border:`8px dashed ${amber}`,borderRadius:40,padding:'50px 50px 60px',textAlign:'center',color:ivory,fontSize:60,fontWeight:700,lineHeight:1.4}}><div style={{fontSize:42,color:amber}}>لقطة ناقصة</div>{scene.film||scene.visual}</div></AbsoluteFill>;
}
/** Three words at most on screen; the one being said jumps and takes the colour. */
function Captions({scene,low}:{scene:Timed;low?:boolean}){
 const f=useCurrentFrame();const {fps}=useVideoConfig();
 const all=lines(scene.words,3);const line=all.find(l=>f<l[l.length-1].to+2)||all.at(-1);if(!line)return null;
 const enter=spring({frame:f-line[0].from+3,fps,config:{damping:12,stiffness:260,mass:.6}});
 return <div style={{position:'absolute',top:low?1060:1010,left:50,right:50,display:'flex',flexWrap:'wrap',justifyContent:'center',alignItems:'center',columnGap:26,rowGap:6,transform:`scale(${.8+.2*enter})`}}>{line.map((w,i)=>{
  const on=f>=w.from&&f<w.to+(i===line.length-1?4:0);const said=f>=w.from;const loud=scene.loud?.some(x=>w.text.includes(x));
  const hit=spring({frame:f-w.from,fps,config:{damping:9,stiffness:280,mass:.5}});
  return <span key={i} style={{fontSize:loud?132:100,lineHeight:1.2,fontWeight:800,color:on?ink:loud&&said?amber:'#fff',background:on?amber:'transparent',borderRadius:22,padding:'0 18px 14px',textShadow:on?'none':shadow,WebkitTextStroke:on?undefined:'2px rgba(0,0,0,.55)',paintOrder:'stroke fill',transform:`scale(${on?.86+.18*hit:1}) rotate(${on?-1.5*hit:0}deg)`}}>{w.text}</span>;})}</div>;
}
function Headline({text,button}:{text:string;button?:boolean}){
 const f=useCurrentFrame();const {fps}=useVideoConfig();const pop=button?spring({frame:f-4,fps,config:{damping:10,stiffness:200}}):1;
 return <div style={{position:'absolute',top:285,left:50,right:50,display:'flex',justifyContent:'center',transform:`scale(${pop*(button?1+.03*Math.sin(f/4.5):1)}) rotate(${button?0:-2}deg)`}}>
  <span style={{background:button?amber:'#fff',color:ink,fontSize:text.length>18?78:94,fontWeight:800,lineHeight:1.1,padding:'20px 46px 26px',borderRadius:button?70:20,boxShadow:'0 14px 40px rgba(0,0,0,.4)'}}>{text}</span></div>;
}
function Scene({scene,props,first,last}:{scene:Timed;props:AdProps;first:boolean;last:boolean}){
 const f=useCurrentFrame();const flash=scene.reveal?interpolate(f,[0,2,10],[.95,.8,0],clamp):0;
 const {fps}=useVideoConfig();const packshot=(scene.reveal||last)&&props.image;const pop=spring({frame:f-(last?3:0),fps,config:{damping:12,stiffness:170}});
 return <AbsoluteFill style={{background:'#000',overflow:'hidden'}}>
  {scene.cuts.length?scene.cuts.map((c,i)=><Sequence key={i} from={c.at} durationInFrames={c.frames}><Picture cut={c} entry={i===0&&!first}/></Sequence>):<Missing scene={scene}/>}
  <AbsoluteFill style={{background:'linear-gradient(180deg,rgba(8,8,24,.55) 0%,rgba(8,8,24,0) 30%,rgba(8,8,24,0) 44%,rgba(8,8,24,.6) 60%,rgba(8,8,24,.35) 100%)'}}/>
  {last&&<AbsoluteFill style={{background:'rgba(10,11,38,.45)'}}/>}
  {packshot&&<Img src={staticFile(props.image!)} style={{position:'absolute',left:220,top:460,width:640,height:520,objectFit:'contain',transform:`scale(${pop})`}}/>}
  {(first||last)&&<Headline text={scene.text} button={last}/>}
  <Captions scene={scene} low={last}/>
  {last&&props.disclaimer&&<div style={{position:'absolute',top:1210,left:60,right:60,textAlign:'center',fontSize:34,fontWeight:600,color:'#fff',textShadow:shadow}}>{props.disclaimer}</div>}
  {flash>0&&<AbsoluteFill style={{background:'#fff',opacity:flash}}/>}
 </AbsoluteFill>;
}

export function Edit(props:AdProps){
 const reveal=props.scenes.find(s=>s.reveal)?.from??0;const spoken=props.scenes.some(s=>s.voiceFile)?.45:1;
 const S=({src,volume,from=0,frames}:{src:string;volume:number|((f:number)=>number);from?:number;frames?:number})=><Sequence from={from} durationInFrames={frames}><Audio src={staticFile(`sfx/${src}.wav`)} volume={volume}/></Sequence>;
 return <AbsoluteFill style={{fontFamily:'Baloo',direction:'rtl',background:'#000'}}><style>{fontCss()}</style>
  {/* Muffled before the product appears, half a beat of silence, then the full beat. */}
  {reveal>0&&<S src="beat-low" volume={.5*spoken} frames={reveal-BEAT/2}/>}
  {reveal>BEAT*2&&<S src="riser" volume={.55} from={reveal-BEAT*2} frames={BEAT*2}/>}
  <S src="beat" from={reveal} volume={f=>interpolate(f,[0,props.total-reveal-20,props.total-reveal],[.62,.62,0],clamp)*spoken}/>
  {props.scenes.map((s,i)=><Sequence key={i} from={s.from} durationInFrames={s.frames}>
   <Scene scene={s} props={props} first={i===0} last={i===props.scenes.length-1}/>
   {i>0&&<S src={s.reveal?'impact':'whoosh'} volume={s.reveal?.95:.6}/>}
   {s.cuts.slice(1).map((c,n)=><S key={n} src="tick" from={c.at} volume={.45}/>)}
   {s.words.filter(w=>s.loud?.some(x=>w.text.includes(x))).map((w,n)=><S key={'l'+n} src="thud" from={w.from} volume={.6}/>)}
   {s.effect&&s.effect!=='none'&&<S src={s.effect} frames={s.frames} volume={f=>interpolate(f,[0,3,s.frames-6,s.frames],[0,.9,.9,0],clamp)*spoken}/>}
   {i===props.scenes.length-1&&<S src="chime" volume={.6} from={4}/>}
   {s.voiceFile&&<Sequence from={6}><Audio src={staticFile(s.voiceFile)}/></Sequence>}
  </Sequence>)}
 </AbsoluteFill>;
}
