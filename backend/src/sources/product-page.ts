import {parse,type HTMLElement} from 'node-html-parser';
import {markets,SourceError,type Marketplace} from '../types.ts';
import {decodeHtml,isAmazonErrorPage,parseRatingsCount,safeMediaUrl,videoType} from '../utils.ts';
import type {SourceProduct,SourceReview} from './adapter.ts';

/** Why carousel videos were left out. Every one is counted, so a shortfall can be explained. */
export interface Excluded {seller:number;otherProduct:number;unclassified:number;unsafe:number;malformed:number}
export interface PageRead {asin:string;title:string;imageUrl?:string;reviews:SourceReview[];excluded:Excluded}

const reviewIdIn=/\/gp\/customer-reviews\/(R[A-Z0-9]{9,20})(?:[/?#]|$)/;
const notCustomers=new Set(['seller','influencer','brand','manufacturer','vendor','merchant','amazon']);
const text=(v:unknown,max:number)=>{const s=typeof v==='string'?decodeHtml(v).replace(/\s+/g,' ').trim():'';return s?s.slice(0,max):undefined;};

/**
 * The carousel mixes customers, sellers and influencers. A video is a customer review only when all of these hold:
 * the creator is a customer, the link carries a review id on the same marketplace, and it names this exact ASIN.
 * Anything short of that is counted as unclassified and never fills the requested number.
 */
export function readVideoItems(blocks:string[],asin:string,market:Marketplace):{videos:SourceReview[];excluded:Excluded} {
 const videos=new Map<string,SourceReview>();const excluded:Excluded={seller:0,otherProduct:0,unclassified:0,unsafe:0,malformed:0};const seen=new Set<string>();
 for(const block of blocks){
  let items:unknown;try{items=JSON.parse(block);}catch{try{items=JSON.parse(decodeHtml(block));}catch{excluded.malformed++;continue;}}
  if(!Array.isArray(items)){excluded.malformed++;continue;}
  for(const item of items){
   if(!item||typeof item!=='object'){excluded.malformed++;continue;}
   const url=String(item.videoURL||'');if(url&&seen.has(url))continue;if(url)seen.add(url); // The same carousel is often printed twice.
   const creator=String(item.creatorType||'').trim().toLowerCase(),segment=String(item.segmentName||'');
   if(notCustomers.has(creator)||/from the (?:brand|manufacturer|seller)/i.test(segment)){excluded.seller++;continue;}
   const productAsin=String(item.productAsin||'').trim().toUpperCase();
   if(/\brelated\b|^\s*(?:other|similar)\s*$|\b(?:other|similar) (?:products?|videos?|items?)\b/i.test(segment)||(productAsin&&productAsin!==asin)){excluded.otherProduct++;continue;}
   const id=reviewOn(item.fullReviewLink,market);
   const customer=creator==='customer'||(!creator&&String(item.aciContentId||'').startsWith('amzn1.productreview.'));
   if(!productAsin||!customer||!id){excluded.unclassified++;continue;}
   if(!safeMediaUrl(url)||!videoType(url)){excluded.unsafe++;continue;}
   if(videos.has(id))continue;
   const poster=[item.videoImageUrlUnchanged,item.hiResVideoImageUrl,item.videoImageUrl].find(v=>typeof v==='string'&&safeMediaUrl(v));
   videos.set(id,{id,asin,title:text(item.title,300),sourceUrl:reviewUrl(id,market),videos:[{url,poster}],images:[]});
  }
 }
 return {videos:[...videos.values()],excluded};
}
const reviewUrl=(id:string,market:Marketplace)=>`https://${markets[market].host}/gp/customer-reviews/${id}`;
function reviewOn(link:unknown,market:Marketplace):string|undefined{
 if(typeof link!=='string'||!link)return;
 try{const u=new URL(link,`https://${markets[market].host}/`);return u.protocol==='https:'&&u.hostname===markets[market].host?u.pathname.match(reviewIdIn)?.[1]:undefined;}catch{return;}
}

const words=(node:HTMLElement|null|undefined)=>(node?.text||'').replace(/\s+/g,' ').trim();
/** Challenge, sign-in and error pages arrive with HTTP 200; reading them as "no videos" would hide a block. */
export function openPage(html:string):HTMLElement {
 const doc=parse(html);for(const node of doc.querySelectorAll('script,style,noscript'))node.remove();
 const title=words(doc.querySelector('title')),body=words(doc.querySelector('body')||doc).slice(0,20000);
 if(doc.querySelector('form[action*="validateCaptcha"],#captchacharacters')||/Robot Check|Enter the characters you see|Type the characters|verify.{0,20}human|Click the button below to continue shopping/i.test(body))throw new SourceError('CAPTCHA','أمازون طلب تحققًا بشريًا؛ توقفنا');
 if(doc.querySelector('form[name="signIn"],input[type="password"]')||(!doc.querySelector('#productTitle,[data-component-type="s-search-result"]')&&doc.querySelector('form[action*="/ap/signin"]')))throw new SourceError('LOGIN_WALL','أمازون طلب تسجيل الدخول؛ توقفنا');
 if(isAmazonErrorPage(title,body)||/Service Unavailable|Sorry! Something went wrong/i.test(title))throw new SourceError('BLOCKED','أمازون أرجع صفحة خطأ بدل المنتج؛ توقفنا');
 return doc;
}

export function readProductPage(doc:HTMLElement,asin:string,market:Marketplace):PageRead {
 const title=words(doc.querySelector('#productTitle'));
 if(!title)throw new SourceError('PARSE_EMPTY','صفحة المنتج لم تكتمل أو تغير شكلها، فلم نقرأ منها شيئًا');
 const shown=(doc.querySelector('input#ASIN')?.getAttribute('value')||'').toUpperCase();
 if(shown&&shown!==asin)throw new SourceError('PARSE_EMPTY',`الصفحة تعرض موديلًا آخر (${shown}) بدل ${asin}`);
 const {videos,excluded}=readVideoItems(doc.querySelectorAll('[data-video-items]').map(n=>n.getAttribute('data-video-items')||''),asin,market);
 const reviews=new Map(videos.map(v=>[v.id!,v]));
 for(const node of doc.querySelectorAll('[data-hook="review"]')){
  const id=(node.getAttribute('id')||'').match(/(?:^|-)(R[A-Z0-9]{9,20})$/)?.[1];if(!id)continue;
  const named=(node.getAttribute('data-reviewed-asin')||node.getAttribute('data-review-asin')||node.querySelector('[data-reviewed-asin]')?.getAttribute('data-reviewed-asin')||'').toUpperCase();
  const variant=/^[A-Z0-9]{10}$/.test(named)?named:node.querySelector('a[data-hook="format-strip"]')?.getAttribute('href')?.match(/\/(?:dp|product-reviews)\/([A-Z0-9]{10})/i)?.[1]?.toUpperCase();
  const stars=words(node.querySelector('[data-hook="review-star-rating"],[data-hook="cmps-review-star-rating"]')).replace(',','.').match(/\d(?:\.\d)?/)?.[0];
  const heading=node.querySelector('[data-hook="review-title"]');
  const images=node.querySelectorAll('img[data-hook="review-image-tile"],img.review-image-tile,img.review-image,[data-mix-operations*="SingleReviewMediaImageThumbnail"] img').filter(n=>ownedBy(n,id)).map(i=>i.getAttribute('data-src')||i.getAttribute('src')||'').filter(safeMediaUrl).map(fullSize);
  // Deliberately no reviewer name, profile link or avatar: nothing here needs them.
  const read:SourceReview={id,asin:variant||asin,title:text(words(heading?.querySelectorAll('span').filter(s=>!s.getAttribute('class')).at(-1))||words(heading),300),body:text(words(node.querySelector('[data-hook="review-body"]')),8000),
   rating:stars?Number(stars):undefined,date:text(words(node.querySelector('[data-hook="review-date"]')),60),sourceUrl:reviewUrl(id,market),videos:[],images:[...new Set(images)]};
  // A video can sit inside the written review instead of the carousel. It counts only when the review names this exact ASIN.
  if(!reviews.has(id)&&(!variant||variant===asin)){
   const urls=node.querySelectorAll(inlineVideo).filter(n=>ownedBy(n,id)).map(n=>n.getAttribute('data-video-url')||n.getAttribute('data-video-src')||n.getAttribute('src')||n.getAttribute('value')||'').filter(Boolean);
   const url=urls.find(u=>safeMediaUrl(u)&&videoType(u));
   if(url&&variant)read.videos=[{url}];else if(url)excluded.unclassified++;else if(urls.length)excluded.unsafe++;
  }
  const video=reviews.get(id);reviews.set(id,video?{...read,asin:video.asin,title:read.title||video.title,videos:video.videos}:read);
 }
 const image=doc.querySelector('#landingImage,#imgBlkFront');const src=image?.getAttribute('data-old-hires')||image?.getAttribute('src')||'';
 return {asin,title:title.slice(0,500),imageUrl:safeMediaUrl(src)?src:undefined,reviews:[...reviews.values()],excluded};
}
const inlineVideo='[data-video-url],[data-video-src],video[src],video source[src],input.video-url';
/** Media that carries another review's id belongs to that review, wherever it sits on the page. */
const ownedBy=(node:HTMLElement,id:string)=>{const owner=node.closest('[data-reviewid]')?.getAttribute('data-reviewid');return !owner||owner===id;};
/** Review tiles are cropped thumbnails; the same file without the size suffix is the full photo. */
const fullSize=(url:string)=>url.replace(/\._[^/]*(?=\.\w+$)/,'');

export function readSearchPage(doc:HTMLElement,market:Marketplace):SourceProduct[] {
 const hits=new Map<string,SourceProduct>();
 for(const row of doc.querySelectorAll('[data-component-type="s-search-result"][data-asin]')){
  const asin=row.getAttribute('data-asin')||'';if(!/^[A-Z0-9]{10}$/.test(asin)||hits.has(asin))continue;
  const heading=row.querySelector('h2[aria-label],a.a-text-normal h2,a[href*="/dp/"] h2')||row.querySelector('h2');const img=row.querySelector('img.s-image');
  const title=(heading?.getAttribute('aria-label')||words(heading)||img?.getAttribute('alt')||'').replace(/^Sponsored Ad\s*[–-]\s*/i,'').trim();if(!title)continue;
  const image=img?.getAttribute('src')||'';const rated=row.querySelector('[aria-label*="out of 5"]')?.getAttribute('aria-label')?.match(/[\d.]+/)?.[0];
  hits.set(asin,{asin,title:title.slice(0,500),url:`https://${markets[market].host}/dp/${asin}`,imageUrl:safeMediaUrl(image)?image:undefined,rating:Number(rated)||undefined,
   ratingsCount:parseRatingsCount(row.querySelector('a[aria-label*="ratings"]')?.getAttribute('aria-label')||words(row.querySelector('.s-underline-text')))});
 }
 if(!hits.size&&!/No results for|did not match any products|لم نعثر|لا توجد نتائج|Keine Ergebnisse|Aucun résultat|Nessun risultato|No hay resultados|ningún resultado|検索に一致する商品はありませんでした/i.test(words(doc)))throw new SourceError('PARSE_EMPTY','صفحة البحث لم تعرض نتائج يمكن قراءتها');
 return [...hits.values()];
}

/** A product page the user saved from their own browser. Its marketplace and ASIN come from the page itself. */
export function readSavedPage(html:string):PageRead&{market:Marketplace} {
 const doc=openPage(html);
 for(const link of [doc.querySelector('link[rel="canonical"]')?.getAttribute('href'),doc.querySelector('meta[property="og:url"]')?.getAttribute('content'),html.slice(0,2000).match(/saved from url=\(\d+\)(\S+)/)?.[1]]){
  let url:URL;try{url=new URL(link||'');}catch{continue;}
  const market=url.hostname.replace(/^www\./,'') as Marketplace;const inLink=url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase();
  if(!Object.hasOwn(markets,market))continue;const asin=(doc.querySelector('input#ASIN')?.getAttribute('value')||inLink||'').toUpperCase();if(!/^[A-Z0-9]{10}$/.test(asin))continue;
  return {market,...readProductPage(doc,asin,market)};
 }
 throw new SourceError('PARSE_EMPTY','الملف ليس صفحة منتج أمازون محفوظة من متجر مدعوم');
}
