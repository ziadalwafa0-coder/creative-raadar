import {createElement as h} from 'react';
import {Composition,registerRoot} from 'remotion';
import {Ad} from './Ad.tsx';
import {Edit} from './Edit.tsx';
import {FPS,type AdProps} from './timeline.ts';
const empty:AdProps={style:'drawn',name:'',placeholder:true,scenes:[],total:30};
const Root=(p:AdProps)=>h(p.style==='footage'?Edit:Ad,p);
registerRoot(()=>h(Composition,{id:'Ad',component:Root,width:1080,height:1920,fps:FPS,durationInFrames:30,defaultProps:empty,calculateMetadata:({props}:{props:any})=>({durationInFrames:props.total})} as any));
