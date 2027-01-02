import crypto from 'node:crypto';
import { productOfSavedPage, readProductPage } from './amazonPage.ts';
import {
  cleanText,
  exactText,
  isReviewId,
  localReviewId,
  readCount,
  readDate,
  readDateLine,
  readFlag,
  readHelpful,
  readRating,
  reviewerKey,
  reviewUrl,
} from './reviewFields.ts';
import {
  ExtractedProductPayload,
  ReviewOrigin,
  ReviewSourceError,
  ReviewTarget,
  ReviewTextKind,
} from './reviewTypes.ts';

export const MAX_IMPORT_BYTES = 12 * 1024 * 1024;

const empty = (target: ReviewTarget): ExtractedProductPayload => ({
  asin: target.asin,
  marketplace: target.marketplace,
  canonicalUrl: target.canonicalUrl,
  title: null,
  brand: null,
  imageUrl: null,
  price: null,
  averageRating: null,
  ratingBreakdown: null,
  reviews: [],
  notes: [],
});

/* ---------- Text copied from the page ---------- */

const STARS = /^(.*?)([1-5])(?:[.,]0)? ?(?:out of 5 stars?|من 5 نجوم|من أصل 5 نجوم)\.?\s*(.*)$/i;
const VERIFIED = /Verified Purchase|عملية شراء (?:معتمدة|موثقة|مؤكدة)|شراء مؤكد/i;
const VINE = /Vine Customer Review/i;
const CUT = /^(?:Read more|قراءة المزيد|اقرأ المزيد)$/i;
const FOOTER =
  /^(?:Helpful|Report|Share|Translate review to .*|Images in this review|See more reviews.*|See all reviews.*|مفيد|الإبلاغ.*|إبلاغ|ترجمة .*|صور في هذه المراجعة|عرض المزيد.*)$/i;
const ATTRIBUTE = /^(?:Size|Colou?r|Style|Pattern(?: Name)?|Flavou?r(?: Name)?|Item Package Quantity|المقاس|اللون|الحجم|النمط|الستايل)(?: Name)?\s*:/i;

/** Each review is anchored on its "Reviewed in ... on ..." line. Text without one is not accepted as a review. */
export function parsePastedReviews(text: string, target: ReviewTarget): ExtractedProductPayload {
  const payload = empty(target);
  const written = text.replace(/[\u200e\u200f]/g, '').split(/\r?\n/).filter((l) => l.trim());
  // Headers are matched on tidy lines; the body is taken from the lines as they were written.
  const lines = written.map((l) => l.replace(/\s+/g, ' ').trim());
  const anchors = lines.flatMap((line, i) => (readDateLine(line) ? [i] : []));

  /** Where the header above an anchor starts: buyer name, then stars and title, then the date line. */
  const headers = anchors.map((at, n) => {
    const floor = n ? anchors[n - 1] + 1 : 0;
    for (let i = at - 1; i >= Math.max(floor, at - 3); i--) {
      const m = westernStars(lines[i]);
      if (!m) continue;
      const inlineTitle = m[3].trim();
      const title = inlineTitle || lines.slice(i + 1, at).join(' ') || null;
      const name = m[1].trim() || (i - 1 >= floor ? lines[i - 1] : null);
      return { start: m[1].trim() || i - 1 < floor ? i : i - 1, rating: Number(m[2]), title, name };
    }
    const start = Math.max(floor, at - 2);
    return { start, rating: null, title: at - 1 >= floor ? lines[at - 1] : null, name: null };
  });

  let withoutText = 0;
  anchors.forEach((at, n) => {
    const { country, date } = readDateLine(lines[at])!;
    const limit = n + 1 < anchors.length ? headers[n + 1].start : lines.length;
    let i = at + 1;
    let verified: true | null = null;
    let vine: true | null = null;
    const variant: string[] = [];
    for (; i < limit; i++) {
      const isMeta = ATTRIBUTE.test(lines[i]) || (lines[i].length < 200 && (VERIFIED.test(lines[i]) && lines[i].replace(VERIFIED, '').replace(/[|·\s]/g, '') === '')) || VINE.test(lines[i]);
      if (!isMeta) break;
      if (VERIFIED.test(lines[i])) verified = true;
      if (VINE.test(lines[i])) vine = true;
      const rest = lines[i].replace(VERIFIED, '').replace(/[|·]\s*$/, '').trim();
      if (ATTRIBUTE.test(rest)) variant.push(rest);
    }
    const body: string[] = [];
    let helpful: number | null = null;
    let cut = false;
    for (; i < limit; i++) {
      if (CUT.test(lines[i])) cut = true;
      const votes = readHelpful(lines[i]);
      if (votes !== null) helpful = votes;
      if (CUT.test(lines[i]) || votes !== null || FOOTER.test(lines[i])) {
        for (i++; i < limit && helpful === null; i++) helpful = readHelpful(lines[i]);
        break;
      }
      body.push(written[i]);
    }
    const clean = exactText(body.join('\n'));
    if (!clean) {
      withoutText++;
      return;
    }
    const { rating, title, name } = headers[n];
    payload.reviews.push({
      reviewId: localReviewId([target.asin, clean, title, date, name]),
      reviewerName: name,
      reviewerKey: reviewerKey('name', name),
      rating,
      title,
      body: clean,
      reviewDate: date,
      verifiedPurchase: verified,
      helpfulVotes: helpful,
      variant: variant.join(' · ') || null,
      mediaUrls: [],
      vineVoice: vine,
      country,
      reviewedAsin: null,
      parentAsin: null,
      sourceHash: null,
      sourceUrl: null,
      textKind: cut ? 'excerpt' : 'full',
      origin: 'paste',
      topics: [],
    });
  });
  if (withoutText) payload.notes.push(`${withoutText} ريفيو من غير كلام مكتوب، فمتحسبوش.`);
  return payload;
}
const westernStars = (line: string) =>
  line.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.').match(STARS);

/* ---------- Files: CSV, TSV, JSON, JSONL ---------- */

/** Tab files are read raw, since review exports in that format do not quote; comma files follow RFC 4180. */
export function parseTable(text: string): Record<string, string>[] {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const rows: string[][] = [];
  if (firstLine.includes('\t')) {
    for (const line of text.split(/\r?\n/)) if (line.trim()) rows.push(line.split('\t'));
  } else {
    const comma = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && cell === '') quoted = true;
      else if (c === comma) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) rows.push([...row, cell.replace(/\r$/, '')]);
  }
  const headers = (rows.shift() ?? []).map((h) => h.trim());
  return rows
    .filter((r) => r.some((c) => c.trim()))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
}

/** Column names seen in our own exports, in the public Amazon review datasets, and in common spreadsheets. */
const ALIASES = {
  body: ['body', 'reviewbody', 'text', 'reviewtext', 'content', 'review', 'comment', 'نصالمراجعة', 'الريفيو', 'المراجعة'],
  title: ['title', 'reviewtitle', 'reviewheadline', 'headline', 'summary', 'العنوان'],
  rating: ['rating', 'starrating', 'stars', 'overall', 'reviewrating', 'reviewstarrating', 'التقييم'],
  asin: ['asin', 'productid', 'productasin', 'reviewedasin', 'variantasin'],
  parentAsin: ['parentasin'],
  id: ['reviewid', 'id'],
  buyer: ['customerid', 'userid', 'reviewerid'],
  name: ['reviewername', 'reviewer', 'author'],
  date: ['date', 'reviewdate', 'timestamp', 'unixreviewtime', 'التاريخ'],
  verified: ['verifiedpurchase', 'verified', 'isverifiedpurchase'],
  helpful: ['helpfulvotes', 'helpfulvote', 'helpful', 'vote'],
  variant: ['variant', 'style'],
  country: ['country', 'reviewcountry'],
  vine: ['vinevoice', 'vine'],
  sourceUrl: ['sourceurl', 'reviewlink', 'reviewurl', 'link', 'url'],
  productTitle: ['producttitle', 'productname'],
  textKind: ['textkind'],
  marketplace: ['marketplace'],
} as const;

function readRecord(row: Record<string, unknown>) {
  const byName = new Map(Object.entries(row).map(([k, v]) => [k.replace(/^\uFEFF/, '').toLowerCase().replace(/[\s_\-.]/g, ''), v]));
  const pick = (field: keyof typeof ALIASES) => {
    for (const name of ALIASES[field]) {
      const v = byName.get(name);
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  };
  return pick;
}

const isHttps = (v: unknown): v is string => {
  try {
    return new URL(String(v)).protocol === 'https:';
  } catch {
    return false;
  }
};
/** Spreadsheet-safe exports put a quote before a leading =, +, - or @. Take it off again. */
const unguard = (v: unknown) => (typeof v === 'string' ? v.replace(/^'(?=[=+\-@])/, '') : v);

export function parseRecords(
  rows: Record<string, unknown>[],
  target: ReviewTarget,
  origin: ReviewOrigin
): ExtractedProductPayload {
  const payload = empty(target);
  let otherProduct = 0;
  const variants = new Map<string, number>();
  let noAsin = 0;
  let noText = 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object') { noText++; continue; }
    const pick = readRecord(row);
    const body = exactText(unguard(pick('body')));
    const asin = String(pick('asin') ?? '').trim().toUpperCase();
    const parent = String(pick('parentAsin') ?? '').trim().toUpperCase() || null;
    if (asin && asin !== target.asin) {
      if (parent === target.asin) variants.set(asin, (variants.get(asin) ?? 0) + 1);
      else otherProduct++;
      continue;
    }
    if (!body) { noText++; continue; }
    if (!asin) noAsin++;
    const title = cleanText(unguard(pick('title')), 300);
    const date = readDate(pick('date'));
    const rating = readRating(pick('rating'));
    const buyer = reviewerKey('buyer', pick('buyer')) ?? reviewerKey('name', pick('name'));
    const id = pick('id');
    const link = pick('sourceUrl');
    const kind = pick('textKind');
    payload.title ??= cleanText(pick('productTitle'), 500);
    payload.reviews.push({
      reviewId: isReviewId(id) ? id : localReviewId([target.asin, body, title, date, rating, buyer]),
      reviewerName: null,
      reviewerKey: buyer,
      rating,
      title,
      body,
      reviewDate: date,
      verifiedPurchase: readFlag(pick('verified')),
      helpfulVotes: readCount(pick('helpful')),
      variant: typeof pick('variant') === 'string' ? cleanText(pick('variant'), 200) : null,
      mediaUrls: [],
      vineVoice: readFlag(pick('vine')),
      country: cleanText(pick('country'), 80),
      reviewedAsin: asin || null,
      parentAsin: parent,
      sourceHash: null,
      sourceUrl: isHttps(link) ? link : isReviewId(id) ? reviewUrl(target.marketplace, id) : null,
      textKind: (['full', 'excerpt'] as unknown[]).includes(kind) ? (kind as ReviewTextKind) : 'unknown',
      origin,
      topics: [],
    });
  }
  if (variants.size) {
    const top = [...variants].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([a, n]) => `${a} (${n})`).join('، ');
    payload.notes.push(`الرابط ده للمنتج الرئيسي، وفيه ريفيوهات على ${variants.size} مقاس أو لون منه. استورد كل واحد برابطه: ${top}.`);
  }
  if (otherProduct) payload.notes.push(`استبعدنا ${otherProduct} صف لمنتجات تانية.`);
  if (noText) payload.notes.push(`${noText} صف من غير نص ريفيو، فمتحسبوش.`);
  if (noAsin) payload.notes.push(`${noAsin} ريفيو الملف مش مكتوب فيه رقم منتجه، فاعتمدنا على الرابط اللي كتبته.`);
  return payload;
}

const OLD_EXPORT = new ReviewSourceError(
  'OLD_EXPORT',
  'الملف ده متصدّر من نسخة RevuPulse القديمة، وفيه نجوم وتواريخ متخمنة، فمينفعش نعتمد عليه.'
);
const has = (row: unknown, ...keys: string[]) => Boolean(row && typeof row === 'object' && keys.every((k) => k in row));

/** Reads whatever the user supplied. `target` may be missing only for a saved page, which names its own product. */
export function importReviews(text: string, target: ReviewTarget | null): ExtractedProductPayload {
  const input = text.replace(/^\uFEFF/, '').trim();
  const needTarget = () => {
    if (!target) throw new ReviewSourceError('WRONG_PRODUCT', 'اكتب رابط المنتج على أمازون عشان نعرف الريفيوهات دي لأنهي منتج.');
    return target;
  };
  let payload: ExtractedProductPayload;
  let broken = 0;

  if (/^<|^MIME-Version:|^From: <Saved by/i.test(input)) {
    if (!input.startsWith('<')) throw new ReviewSourceError('UNREADABLE', 'احفظ الصفحة HTML، صيغة MHTML مش مدعومة.');
    const own = productOfSavedPage(input);
    if (own && target && (own.asin !== target.asin || own.marketplace !== target.marketplace)) {
      throw new ReviewSourceError('WRONG_PRODUCT', `الصفحة المحفوظة لمنتج ${own.asin} في ${own.marketplace}، مش للرابط اللي كتبته.`);
    }
    payload = readProductPage(input, own ?? needTarget(), 'html');
  } else if (/^[[{]/.test(input)) {
    const file = readJson(input);
    broken = file.broken;
    payload = parseRecords(file.rows, needTarget(), 'json');
  } else {
    const firstLine = input.slice(0, input.search(/\r?\n|$/));
    const headers = new Set(firstLine.split(/[,;\t]/).map((h) => h.replace(/["\s_\-.]/g, '').toLowerCase()));
    if (firstLine.length < 2000 && headers.size > 1 && ALIASES.body.some((n) => headers.has(n))) {
      const rows = parseTable(input);
      if (has(rows[0], 'Helpful Votes', 'Media Count') && !has(rows[0], 'Text Kind')) throw OLD_EXPORT;
      payload = parseRecords(rows, needTarget(), 'csv');
    } else {
      payload = parsePastedReviews(input, needTarget());
    }
  }

  if (broken) payload.notes.push(`${broken} سطر في الملف مش سليم، فاتخطيناه.`);
  const sourceHash = crypto.createHash('sha256').update(text).digest('hex');
  for (const r of payload.reviews) r.sourceHash = sourceHash;

  const seen = new Set<string>();
  const total = payload.reviews.length;
  payload.reviews = payload.reviews.filter((r) => !seen.has(r.reviewId) && seen.add(r.reviewId));
  if (total > payload.reviews.length) payload.notes.push(`${total - payload.reviews.length} ريفيو مكرر اتحسب مرة واحدة.`);
  if (!payload.reviews.length) {
    throw new ReviewSourceError(
      'NO_REVIEWS',
      ['ملقيناش ريفيوهات للمنتج ده في اللي ضفته.', ...payload.notes, 'لو ناسخ من الصفحة، خد معاه سطر التاريخ اللي فوق كل ريفيو.'].join(' ')
    );
  }
  return payload;
}

function readJson(input: string): { rows: Record<string, unknown>[]; broken: number } {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    // One review per line. A line cut short loses that review only.
    const rows: Record<string, unknown>[] = [];
    let broken = 0;
    for (const line of input.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        broken++;
      }
    }
    if (!rows.some((r) => r && typeof r === 'object')) throw new ReviewSourceError('UNREADABLE', 'ملف JSON مش سليم.');
    return { rows, broken };
  }
  if (Array.isArray(data)) return { rows: data as Record<string, unknown>[], broken: 0 };
  const rows = (data as { reviews?: unknown }).reviews;
  if (!Array.isArray(rows)) return { rows: [data as Record<string, unknown>], broken: 0 };
  if (has(data, 'exportedAt', 'product') && !has(rows[0], 'textKind')) throw OLD_EXPORT;
  return { rows, broken: 0 };
}
