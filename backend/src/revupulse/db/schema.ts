/** The types RevuPulse's copied files import from its database schema. */
export interface RatingBreakdown {fiveStar:number;fourStar:number;threeStar:number;twoStar:number;oneStar:number}
export interface ReviewTopic {name:string;polarity:'POSITIVE'|'NEGATIVE'|'MIXED'|null}
export type AiReviewSummary=Record<string,unknown>;
