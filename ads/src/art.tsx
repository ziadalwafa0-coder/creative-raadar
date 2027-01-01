import type {ReactNode} from 'react';
import {Easing,Img,interpolate,random,spring,staticFile,useCurrentFrame,useVideoConfig} from 'remotion';
import type {Art} from './schema.ts';

export const ink='#141742',ivory='#FFF4DF',amber='#FFBF4A',mint='#8FF0E4',gum='#EE6C84';
export const ground:Record<Art,string>={bedroom:ink,grind:'#3A1236',pressure:'#3A1236',guard:'#0B4A5A',split:ink,comment:'#25306F',steps:mint,checklist:'#25306F',product:amber,cta:amber};
export const light=(a:Art)=>a==='steps'||a==='product'||a==='cta';
const clamp={extrapolateLeft:'clamp',extrapolateRight:'clamp'} as const;
const Frame=({children}:{children:ReactNode})=><svg viewBox="0 0 1080 1920" style={{position:'absolute',inset:0}}>{children}</svg>;
const usePop=(delay=0)=>{const f=useCurrentFrame();const {fps}=useVideoConfig();return spring({frame:f-delay,fps,config:{damping:14,stiffness:150}});};

function Bedroom(){
 const f=useCurrentFrame();const breath=Math.sin(f/14)*7;const blink=f%30<18;
 return <Frame>
  <rect x="90" y="520" width="300" height="330" rx="24" fill="#2B3A8C"/><circle cx="290" cy="625" r="52" fill={ivory}/><circle cx="268" cy="610" r="46" fill="#2B3A8C"/>
  {[[140,590],[180,760],[330,780],[150,690]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="5" fill={ivory} opacity={.4+.6*Math.abs(Math.sin(f/20+i))}/>)}
  <path d="M240 520V850M90 685H390" stroke={ink} strokeWidth="12"/>
  <rect x="610" y="760" width="520" height="420" rx="60" fill="#3C2A6B"/>
  <rect x="640" y="850" width="330" height="170" rx="80" fill={ivory}/>
  <g transform={`translate(0 ${breath*.4})`}><circle cx="770" cy="880" r="92" fill="#C98A62"/><path d="M682 862c0-130 190-130 180-10-60-50-120-30-180 10z" fill="#2A1830"/><path d="M712 888q16 14 32 0" stroke="#2A1830" strokeWidth="8" fill="none" strokeLinecap="round"/>
   <rect x="716" y="920" width="50" height={16+6*Math.sin(f*1.6)} rx="8" fill="#5B1F33"/></g>
  <path d={`M0 1060C260 ${1000-breath} 560 ${950-breath} 860 980C960 990 1040 1010 1080 1030V1920H0Z`} fill="#5663C9"/>
  <path d="M0 1310C300 1240 700 1260 1080 1330V1920H0Z" fill="#4450AE"/>
  {[0,1,2].map(i=>{const t=((f+i*10)%30)/30;return <path key={i} d={`M${672-t*190} ${905-60-t*70}q${-40-t*30} ${60+t*70} 0 ${120+t*140}`} stroke={amber} strokeWidth="14" strokeLinecap="round" fill="none" opacity={1-t}/>;})}
  <g transform="translate(60 900)"><rect width="250" height="118" rx="26" fill="#0B0D2B"/><text x="125" y="86" textAnchor="middle" fontFamily="Baloo" fontWeight="800" fontSize="78" fill={amber} direction="ltr">{blink?'3:07':'3 07'}</text></g>
 </Frame>;
}

const widths=[150,172,190,190,172,150];
function Row({y,up}:{y:number;up?:boolean}){
 let x=(1080-widths.reduce((a,b)=>a+b,0)-50)/2;
 return <g>{widths.map((w,i)=>{const h=230-Math.abs(i-2.5)*14;const at=x;x+=w+10;const top=up?y:y-h;
  return <g key={i}><path d={up?`M${at} ${top}H${at+w}V${top+h-58}q0 58 -${w*.3} 58H${at+w*.3}q-${w*.3} 0 -${w*.3} -58Z`:`M${at} ${top+h}H${at+w}V${top+58}q0 -58 -${w*.3} -58H${at+w*.3}q-${w*.3} 0 -${w*.3} 58Z`} fill={ivory}/><rect x={at+w*.18} y={up?top+40:top+70} width={w*.14} height="90" rx="12" fill="#fff"/></g>;})}</g>;
}
function Jaw({mode}:{mode:'grind'|'pressure'|'guard'}){
 const f=useCurrentFrame();const guard=mode==='guard';
 const enter=usePop(14);const calm=guard?interpolate(f,[14,40],[1,.16],clamp):1;
 const shift=Math.sin(f*.55)*26*calm*(mode==='pressure'?.35:1);const squeeze=mode==='pressure'?Math.abs(Math.sin(f*.16))*10:0;
 const gap=guard?enter*44:0;const mid=800;
 return <Frame>
  <g transform={`translate(${-shift*.25} ${squeeze-gap})`}><path d={`M0 505H1080V${mid-180}Q1000 ${mid-235} 900 ${mid-195}T700 ${mid-200}T540 ${mid-205}T360 ${mid-200}T170 ${mid-195}T0 ${mid-180}Z`} fill={gum}/><Row y={mid-228} up/></g>
  <g transform={`translate(${shift} ${-squeeze+gap})`}><path d={`M-60 1920V${mid+185}Q80 ${mid+235} 180 ${mid+195}T380 ${mid+200}T540 ${mid+205}T720 ${mid+200}T910 ${mid+195}T1140 ${mid+185}V1920Z`} fill={gum}/><Row y={mid+230}/></g>
  {!guard&&Array.from({length:10},(_,i)=>{const s=Math.floor(f/5)+i*7;const t=(f%5)/5;const x=120+random('x'+s)*840;const d=random('d'+s)>.5?1:-1;return <path key={i} d={`M${x} ${mid}l${(20+t*40)*(random('k'+s)-.5)*2} ${d*(24+t*60)}`} stroke={amber} strokeWidth="9" strokeLinecap="round" opacity={1-t*.7}/>;})}
  {mode==='pressure'&&[250,540,830].map((x,i)=>{const p=Math.abs(Math.sin(f*.16))*26;return <g key={i} fill={amber}><path d={`M${x-44} ${500+p}h88l-44 62z`}/><path d={`M${x-44} ${1106-p}h88l-44 -62z`}/></g>;})}
  {guard&&<g transform={`translate(${interpolate(enter,[0,1],[1100,0])} 0)`}>
   <path d={`M24 ${mid-104}q0 -26 26 -26H1030q26 0 26 26V${mid+22}q0 26 -26 26H50q-26 0 -26 -26Z`} fill={mint} opacity=".62"/>
   <path d={`M50 ${mid-112}H1030`} stroke="#fff" strokeWidth="10" strokeLinecap="round" opacity=".85"/>
   <path d={`M${interpolate(f%70,[0,70],[-100,1100])} ${mid-120}l-60 160`} stroke="#fff" strokeWidth="26" opacity=".4"/></g>}
 </Frame>;
}

/** Stand-in for the owner's product photo: a clear arch drawn here, never a real seller's picture. */
function Guard({scale=1,tilt=0}:{scale?:number;tilt?:number}){
 const d='M250 640C210 350 330 130 540 130S870 350 830 640';
 return <g transform={`translate(540 770) rotate(${tilt}) scale(${scale} ${scale*.86}) translate(-540 -390)`}>
  <path d={d} transform="translate(0 34)" fill="none" stroke="#0A5563" strokeOpacity=".28" strokeWidth="176" strokeLinecap="round"/>
  <path d={d} fill="none" stroke="#2BB7B4" strokeWidth="170" strokeLinecap="round"/>
  <path d={d} fill="none" stroke={mint} strokeWidth="146" strokeLinecap="round"/>
  <path d={d} fill="none" stroke="#3DBFBB" strokeWidth="84" strokeLinecap="round"/>
  <path d={d} fill="none" stroke="#63D6CF" strokeWidth="66" strokeLinecap="round" transform="translate(0 8)"/>
  <path d="M196 560C186 330 300 92 500 70" fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" opacity=".95"/>
  <path d="M884 560c6 -90 -4 -170 -32 -240" fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" opacity=".7"/></g>;
}
function ProductShot({image,cta}:{image?:string;cta?:boolean}){
 const f=useCurrentFrame();const pop=usePop(2);const sway=Math.sin(f/22)*5;
 return <><Frame>
  <circle cx="540" cy="770" r={interpolate(pop,[0,1],[0,340])} fill="#FFD98A"/><path d="M0 1070H1080V1920H0Z" fill="#F2A52B"/>
  {!image&&<Guard scale={interpolate(pop,[0,1],[.3,cta?.6:.68])} tilt={sway}/>}
  </Frame>
  {image&&<Img src={staticFile(image)} style={{position:'absolute',left:190,top:475,width:700,height:560,objectFit:'contain',transform:`scale(${pop}) rotate(${sway*.4}deg)`}}/>}
  </>;
}

function Split(){
 const f=useCurrentFrame();const w=interpolate(f,[0,14],[0,1],{...clamp,easing:Easing.out(Easing.cubic)});
 const half=(x:number,label:string,mode:'grind'|'guard')=><div style={{position:'absolute',top:0,bottom:0,left:x,width:540,overflow:'hidden',background:ground[mode]}}>
  <div style={{position:'absolute',left:-270,top:0,width:1080,height:1920}}><Jaw mode={mode}/></div>
  <div style={{position:'absolute',top:1010,left:0,right:0,textAlign:'center'}}><span style={{background:mode==='guard'?mint:amber,color:ink,fontWeight:800,fontSize:52,padding:'4px 34px 10px',borderRadius:40}}>{label}</span></div></div>;
 return <div style={{position:'absolute',inset:0,clipPath:`inset(0 ${(1-w)*50}%)`}}>{half(540,'من غير واقي','grind')}{half(0,'بالواقي','guard')}<div style={{position:'absolute',left:534,top:430,bottom:0,width:12,background:ivory}}/></div>;
}

function Comment({text}:{text:string}){
 const pop=usePop(3);
 return <><Frame><circle cx="900" cy="1180" r="520" fill="#303D8A"/></Frame><div style={{position:'absolute',top:600,left:90,right:90,transform:`scale(${pop}) rotate(-2deg)`,background:ivory,color:ink,borderRadius:'56px 56px 12px 56px',padding:'44px 56px 60px'}}>
  <div style={{display:'flex',alignItems:'center',gap:24,fontSize:40,fontWeight:600,opacity:.65}}><span style={{width:76,height:76,borderRadius:99,background:gum}}/>سؤال قبل الشراء</div>
  <div style={{fontSize:92,fontWeight:800,lineHeight:1.25,marginTop:14}}>{text}</div></div></>;
}

function List({items,numbered}:{items:string[];numbered?:boolean}){
 const f=useCurrentFrame();const {fps}=useVideoConfig();
 return <><Frame><path d="M0 1130H1080V1920H0Z" fill={numbered?'#5FD3C8':'#1C2558'}/></Frame><div style={{position:'absolute',top:items.length>3?500:560,left:80,right:80,display:'flex',flexDirection:'column',gap:22}}>{items.map((raw,i)=>{
  const open=raw.startsWith('؟ ');const text=open?raw.slice(2):raw;const pop=spring({frame:f-6-i*22,fps,config:{damping:15,stiffness:160}});const tick=spring({frame:f-16-i*22,fps,config:{damping:10}});
  return <div key={i} style={{display:'flex',alignItems:'center',gap:30,background:numbered?ink:open?amber:ivory,color:numbered?ivory:ink,borderRadius:34,padding:items.length>3?'8px 34px 14px':'20px 34px 26px',fontSize:62,fontWeight:700,transform:`translateX(${(1-pop)*900}px)`}}>
   <span style={{flex:'none',width:80,height:80,borderRadius:22,background:numbered?amber:open?'transparent':'#2BB7B4',border:open?`7px dashed ${ink}`:undefined,boxSizing:'border-box',color:numbered?ink:'#fff',display:'flex',alignItems:'center',justifyContent:'center',fontWeight:800,transform:`scale(${tick})`}}>{numbered?['١','٢','٣','٤'][i]:open?'':<svg width="50" height="50" viewBox="0 0 50 50"><path d="M8 26l12 12 22-26" stroke="#fff" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}</span>{text}</div>;})}</div></>;
}

export function Drawing({art,items=[],image}:{art:Art;items?:string[];image?:string}){
 if(art==='bedroom')return <Bedroom/>;
 if(art==='grind'||art==='pressure'||art==='guard')return <Jaw mode={art}/>;
 if(art==='split')return <Split/>;
 if(art==='comment')return <Comment text={items[0]||''}/>;
 if(art==='steps'||art==='checklist')return <List items={items} numbered={art==='steps'}/>;
 return <ProductShot image={image} cta={art==='cta'}/>;
}
