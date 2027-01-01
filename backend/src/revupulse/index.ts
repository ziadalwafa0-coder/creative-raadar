import {markets,type Marketplace} from '../types.ts';
import {importReviews} from './services/reviewImport.ts';
import {formatReviewsForScripts} from './services/scriptExport.ts';
import {ReviewSourceError,type ReviewTarget} from './services/reviewTypes.ts';
import {AmazonUrlResolutionError,isShortenerHost,resolveAmazonUrl} from './utils/amazonUrlResolver.ts';

export class ReviewInputError extends Error {constructor(message:string,readonly code:string){super(message);}}

/** The product a link names. Short links are refused, because finding their product means opening them. */
async function target(url:string):Promise<ReviewTarget>{
 let host='';try{host=new URL(/^https?:\/\//i.test(url)?url:'https://'+url).hostname;}catch{/* the reader below says what is wrong */}
 if(isShortenerHost(host))throw new ReviewInputError('الرابط ده مختصر ومش باين منه المنتج. افتح المنتج في Safari وانسخ الرابط من فوق.','SHORT_LINK');
 try{return await resolveAmazonUrl(url);}
 catch(e){if(e instanceof AmazonUrlResolutionError)throw new ReviewInputError('الرابط مش رابط منتج على أمازون. لازم يكون فيه ‎/dp/‎ وبعدها رقم المنتج.',e.code);throw e;}
}

/** Copied text, or a CSV, JSON or saved page, turned into the same rows as RevuPulse's script file. */
export async function readReviews(text:string,url:string|ReviewTarget|null):Promise<{rows:any[];market:Marketplace;notes:string[]}>{
 try{
  const read=importReviews(text,typeof url==='string'?await target(url):url);
  if(!Object.hasOwn(markets,read.marketplace))throw new ReviewInputError(`متجر ${read.marketplace} مش مدعوم هنا.`,'MARKET');
  const createdAt=new Date();
  return {rows:JSON.parse(formatReviewsForScripts(read,read.reviews.map(r=>({...r,createdAt})))),market:read.marketplace as Marketplace,notes:read.notes};
 }catch(e){if(e instanceof ReviewSourceError)throw new ReviewInputError(e.message,e.code);throw e;}
}
