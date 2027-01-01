import {createElement as h} from 'react';
import {Composition,registerRoot} from 'remotion';
import {Ad} from './Ad.tsx';
import {FPS,type AdProps} from './timeline.ts';
const empty:AdProps={name:'',placeholder:true,scenes:[],total:30};
registerRoot(()=>h(Composition,{id:'Ad',component:Ad,width:1080,height:1920,fps:FPS,durationInFrames:30,defaultProps:empty,calculateMetadata:({props}:{props:any})=>({durationInFrames:props.total})} as any));
