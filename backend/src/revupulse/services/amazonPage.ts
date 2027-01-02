import {readSavedPage} from '../../sources/product-page.ts';
import {SourceError} from '../../types.ts';
import {isReviewId,localReviewId,readDate} from './reviewFields.ts';
import {ReviewSourceError,type ExtractedProductPayload,type ReviewOrigin,type ReviewTarget} from './reviewTypes.ts';

const open=(html:string)=>{try{return readSavedPage(html);}catch(e){if(e instanceof SourceError)throw new ReviewSourceError('UNREADABLE',e.message);throw e;}};
export function productOfSavedPage(html:string):ReviewTarget|null{
 const p=open(html);return {asin:p.asin,marketplace:p.market,canonicalUrl:`https://www.${p.market}/dp/${p.asin}`};
}
export function readProductPage(html:string,target:ReviewTarget,origin:ReviewOrigin):ExtractedProductPayload{
 const p=open(html);
 return {...target,title:p.title||null,brand:null,imageUrl:null,price:null,averageRating:null,ratingBreakdown:null,notes:[],
  reviews:p.reviews.flatMap(r=>r.body?[{reviewId:isReviewId(r.id)?r.id:localReviewId([target.asin,r.body,r.title??null]),reviewerName:null,reviewerKey:null,rating:r.rating??null,title:r.title??null,body:r.body,
   reviewDate:readDate(r.date),verifiedPurchase:null,helpfulVotes:null,variant:null,mediaUrls:[],vineVoice:null,country:null,reviewedAsin:r.asin??null,parentAsin:null,sourceHash:null,sourceUrl:r.sourceUrl??null,textKind:'unknown' as const,origin,topics:[]}]:[])};
}
