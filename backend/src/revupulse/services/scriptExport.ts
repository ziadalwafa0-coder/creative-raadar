import type { ReviewOrigin, ReviewTextKind } from './reviewTypes.ts';
import type { ReviewTopic } from '../db/schema.ts';

interface ScriptSourceReview {
  reviewId: string;
  reviewerKey: string | null;
  createdAt: Date | string;
  rating: number | null;
  title: string | null;
  body: string;
  reviewDate: string | null;
  verifiedPurchase: boolean | null;
  reviewedAsin: string | null;
  parentAsin: string | null;
  sourceHash: string | null;
  sourceUrl: string | null;
  textKind: ReviewTextKind | null;
  origin: ReviewOrigin | null;
  topics: ReviewTopic[];
  country: string | null;
}

/**
 * Why an ad may not quote the review word for word yet. `no_permission_to_quote` is always there: no source we read
 * gives the right to use a buyer's words in an ad, and nothing here records one. The wording can still show which
 * problem buyers have.
 */
export function quoteGaps(review: Pick<ScriptSourceReview, 'sourceUrl' | 'reviewedAsin' | 'reviewerKey'>): string[] {
  const gaps = ['no_permission_to_quote'];
  if (!review.sourceUrl) gaps.push('no_review_link');
  // Two people can share a shown name, so a name alone does not tell buyers apart.
  if (!review.reviewerKey?.startsWith('buyer-')) gaps.push('buyer_not_identified');
  if (!review.reviewedAsin) gaps.push('variant_not_stated');
  return gaps;
}

/**
 * The file the script step reads: a plain list whose field names Creative Radaar's import also accepts.
 * Unknown facts are null, and buyer names are left out because a script has no use for them.
 */
export function formatReviewsForScripts(
  product: { asin: string; marketplace: string; title: string | null },
  reviews: ScriptSourceReview[]
): string {
  return JSON.stringify(
    reviews.map((r) => ({
      asin: product.asin,
      marketplace: product.marketplace,
      productTitle: product.title,
      reviewId: r.reviewId,
      reviewerKey: r.reviewerKey,
      title: r.title,
      body: r.body,
      // The import on the other side treats an absent rating as "not stated" but rejects null.
      ...(r.rating === null ? {} : { rating: r.rating }),
      date: r.reviewDate,
      country: r.country,
      verifiedPurchase: r.verifiedPurchase,
      sourceUrl: r.sourceUrl,
      reviewedAsin: r.reviewedAsin,
      parentAsin: r.parentAsin,
      textKind: r.textKind,
      origin: r.origin,
      savedAt: r.createdAt,
      sourceHash: r.sourceHash,
      topics: r.topics,
      quoteGaps: quoteGaps(r),
    })),
    null,
    2
  );
}
