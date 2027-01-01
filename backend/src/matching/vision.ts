import sharp from 'sharp';

/** Compact description of a product photo: 64-bit gradient hash plus a 4x4 colour grid, after trimming the plain border. */
export interface ImageSignature {hash:string;colors:number[];contrast:number}
export interface VisionResult {verdict:'same'|'inconclusive'|'failed';structure?:number;color?:number;note:string;
 /** 0 to 1 from the optional local model: how alike two photos look, not whether they show the same product. */
 similarity?:number}

export async function imageSignature(bytes:Uint8Array):Promise<ImageSignature> {
 const base=sharp(bytes,{limitInputPixels:40_000_000}).rotate().flatten({background:'#fff'});
 let picture=await base.toColourspace('srgb').resize(512,512,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
 // trim() throws on a blank image; the contrast gate below rejects those anyway.
 picture=await sharp(picture).trim({threshold:12}).png().toBuffer().catch(()=>picture);
 const gray=await sharp(picture).resize(9,8,{fit:'fill'}).grayscale().raw().toBuffer();
 const rgb=await sharp(picture).resize(4,4,{fit:'fill'}).removeAlpha().raw().toBuffer();
 const mean=gray.reduce((a,b)=>a+b,0)/gray.length;
 let bits='';for(let y=0;y<8;y++)for(let x=0;x<8;x++)bits+=gray[y*9+x]>gray[y*9+x+1]?'1':'0';
 return {hash:bits,colors:[...rgb],contrast:Math.sqrt(gray.reduce((n,v)=>n+(v-mean)**2,0)/gray.length)/255};
}

/**
 * Says "same" only for the same photograph (resized, recompressed or re-padded). Another angle of the same product
 * is "inconclusive": this method cannot tell it from a different product, and says so instead of guessing.
 */
export function compareSignatures(a:ImageSignature,b:ImageSignature):VisionResult {
 const structure=[...a.hash].filter((bit,i)=>bit===b.hash[i]).length/64;
 const color=1-a.colors.reduce((sum,v,i)=>sum+Math.abs(v-b.colors[i]),0)/(a.colors.length*255);
 if(a.contrast<0.025||b.contrast<0.025)return {verdict:'failed',structure,color,note:'الصورة فارغة تقريبًا؛ لم تتم المقارنة البصرية'};
 if(structure>=0.875&&color>=0.92)return {verdict:'same',structure,color,note:`نفس صورة المنتج تقريبًا (تشابه ${Math.round(structure*100)}٪)`};
 return {verdict:'inconclusive',structure,color,note:'الصورة مختلفة عن صورتك؛ قد تكون زاوية أخرى أو منتجًا آخر، وتحتاج تأكيدك'};
}
export const visionFailed=(why:string):VisionResult=>({verdict:'failed',note:`تعذر فحص الصورة (${why})؛ لا يُحسب ذلك تطابقًا`});
