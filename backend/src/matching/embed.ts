import path from 'node:path';
import {createRequire} from 'node:module';
import sharp from 'sharp';

/**
 * Optional local photo similarity (MobileNetV2 features on the CPU). STUDIO_VISION=mobilenet turns it on.
 * It costs about 250 MB of memory and downloads a 14 MB model once per start; no picture leaves the server.
 */
export type Embed=(bytes:Uint8Array)=>Promise<number[]>;
const model='https://storage.googleapis.com/tfjs-models/savedmodel/mobilenet_v2_1.0_224/model.json';
const features='module_apply_default/MobilenetV2/Logits/AvgPool';
let ready:Promise<Embed>|undefined;
export const loadEmbedder=()=>ready??=build().catch(error=>{ready=undefined;throw error;});
async function build():Promise<Embed>{
 const tf=await import('@tensorflow/tfjs-core');const {loadGraphModel}=await import('@tensorflow/tfjs-converter');const {setWasmPaths}=await import('@tensorflow/tfjs-backend-wasm');
 setWasmPaths(path.dirname(createRequire(import.meta.url).resolve('@tensorflow/tfjs-backend-wasm'))+'/');await tf.setBackend('wasm');
 const net=await loadGraphModel(model);
 return async bytes=>{
  let picture=await sharp(bytes,{limitInputPixels:40_000_000}).rotate().flatten({background:'#fff'}).resize(512,512,{fit:'inside'}).png().toBuffer();
  picture=await sharp(picture).trim({threshold:12}).png().toBuffer().catch(()=>picture);
  const raw=await sharp(picture).resize(224,224,{fit:'contain',background:'#fff'}).toColourspace('srgb').removeAlpha().raw().toBuffer();
  const out=tf.tidy(()=>net.execute(tf.tensor(Float32Array.from(raw,v=>v/255),[1,224,224,3]),features)) as import('@tensorflow/tfjs-core').Tensor;
  const values=await out.data();out.dispose();const length=Math.hypot(...values)||1;return Array.from(values,v=>v/length);
 };
}
export const similarity=(a:number[],b:number[])=>Math.max(0,Math.min(1,a.reduce((sum,v,i)=>sum+v*b[i],0)));
