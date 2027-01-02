import type { AiReviewSummary, RatingBreakdown, ReviewTopic } from '../db/schema.ts';
import type { ResolvedAmazonUrl } from '../utils/amazonUrlResolver.ts';

/** How a review reached us. Rows saved before this field existed have none, and their numbers cannot be trusted. */
export type ReviewOrigin = 'live' | 'html' | 'paste' | 'csv' | 'json';
/** `full` is the whole review, `excerpt` is a part of it that Amazon or the copied text cut short, `unknown` means the file does not say. */
export type ReviewTextKind = 'full' | 'excerpt' | 'unknown';

/** Every field the source did not state is null. Nothing here is ever estimated. */
export interface ExtractedReviewItem {
  /** Amazon's own id (R...), or `local-...` when the source shows none. */
  reviewId: string;
  reviewerName: string | null;
  /** Same key, same buyer. `buyer-` comes from an account id; `name-` only from a shown name, which two people can share. */
  reviewerKey: string | null;
  rating: number | null;
  title: string | null;
  body: string;
  reviewDate: string | null;
  verifiedPurchase: boolean | null;
  helpfulVotes: number | null;
  variant: string | null;
  mediaUrls: string[];
  vineVoice: boolean | null;
  country: string | null;
  /** The ASIN the source ties this review to; null when it only appears on the product's page. */
  reviewedAsin: string | null;
  /** The listing that groups this variant with its other sizes and colours, when the source names it. */
  parentAsin: string | null;
  /** SHA-256 of the exact text or file this came from, so a quote can be traced to it. Null for live reading. */
  sourceHash: string | null;
  sourceUrl: string | null;
  textKind: ReviewTextKind;
  origin: ReviewOrigin;
  /** Amazon's own topic labels for the review, never ours. */
  topics: ReviewTopic[];
}

export interface ExtractedProductPayload {
  asin: string;
  marketplace: string;
  canonicalUrl: string;
  title: string | null;
  brand: string | null;
  imageUrl: string | null;
  price: string | null;
  averageRating: string | null;
  ratingBreakdown: RatingBreakdown | null;
  reviews: ExtractedReviewItem[];
  /** What was left out and why, in the user's language. */
  notes: string[];
}

export type ReviewTarget = Pick<ResolvedAmazonUrl, 'asin' | 'marketplace' | 'canonicalUrl'>;
export type { AiReviewSummary, RatingBreakdown, ReviewTopic };

export type ReviewSourceCode =
  | 'LIVE_OFF'
  | 'ROBOTS'
  | 'CAPTCHA'
  | 'LOGIN_WALL'
  | 'RATE_LIMITED'
  | 'BLOCKED'
  | 'NOT_FOUND'
  | 'NETWORK'
  | 'UNREADABLE'
  | 'NO_REVIEWS'
  | 'WRONG_PRODUCT'
  | 'OLD_EXPORT';

export class ReviewSourceError extends Error {
  public readonly code: ReviewSourceCode;
  constructor(code: ReviewSourceCode, message: string) {
    super(message);
    this.name = 'ReviewSourceError';
    this.code = code;
  }
}
