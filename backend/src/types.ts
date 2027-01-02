export const markets = {
 'amazon.com': {host:'www.amazon.com',country:'us',locale:'en-US'},
 'amazon.eg': {host:'www.amazon.eg',country:'eg',locale:'ar-EG'},
 'amazon.sa': {host:'www.amazon.sa',country:'sa',locale:'ar-SA'},
 'amazon.ae': {host:'www.amazon.ae',country:'ae',locale:'en-AE'},
 'amazon.co.uk': {host:'www.amazon.co.uk',country:'gb',locale:'en-GB'},
 'amazon.ca': {host:'www.amazon.ca',country:'ca',locale:'en-CA'},
 'amazon.de': {host:'www.amazon.de',country:'de',locale:'de-DE'},
 'amazon.fr': {host:'www.amazon.fr',country:'fr',locale:'fr-FR'},
 'amazon.it': {host:'www.amazon.it',country:'it',locale:'it-IT'},
 'amazon.es': {host:'www.amazon.es',country:'es',locale:'es-ES'},
 'amazon.co.jp': {host:'www.amazon.co.jp',country:'jp',locale:'ja-JP'},
 'amazon.com.au': {host:'www.amazon.com.au',country:'au',locale:'en-AU'},
} as const;
export type Marketplace=keyof typeof markets;
export interface ProductHit {asin:string;title:string;ratingsCount:number;rating?:number;url:string}
export interface ReviewVideo {url:string;type:'mp4'|'hls';poster?:string;title?:string;sentiment?:'positive'|'negative'|'mixed';sourceAsin:string;sourceUrl:string;customerReview:true}
export interface VideoSource {
 readonly name:string;
 search(query:string,marketplace:Marketplace,signal?:AbortSignal):Promise<ProductHit[]>;
 getCustomerVideos(asin:string,marketplace:Marketplace,signal?:AbortSignal):Promise<ReviewVideo[]>;
 close?():Promise<void>;
}
export type ErrorCode='LOGIN_WALL'|'CAPTCHA'|'NOT_FOUND'|'BLOCKED'|'PARSE_EMPTY'|'CONFIG'|'SWITCHED_OFF'|'PROVIDER_ERROR'|'NETWORK'|'RATE_LIMITED'|'ROBOTS';
export class SourceError extends Error {
 constructor(public code:ErrorCode,message:string,public snapshot?:string){super(message);}
}
export type SearchEvent = ({type:'video';video:ReviewVideo}|{type:'progress';index:number;total:number;asin?:string;cached?:boolean}|{type:'warn';reason:string;code?:string}|{done:true;count:number}) & {id:string};
