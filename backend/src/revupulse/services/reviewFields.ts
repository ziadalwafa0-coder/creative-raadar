import crypto from 'node:crypto';

const MONTHS: Record<string, number> = {};
[
  ['january', 'jan', 'يناير'],
  ['february', 'feb', 'فبراير'],
  ['march', 'mar', 'مارس'],
  ['april', 'apr', 'ابريل', 'أبريل', 'إبريل'],
  ['may', 'مايو'],
  ['june', 'jun', 'يونيو', 'يونيه'],
  ['july', 'jul', 'يوليو', 'يوليه'],
  ['august', 'aug', 'اغسطس', 'أغسطس'],
  ['september', 'sep', 'sept', 'سبتمبر'],
  ['october', 'oct', 'اكتوبر', 'أكتوبر'],
  ['november', 'nov', 'نوفمبر'],
  ['december', 'dec', 'ديسمبر'],
].forEach((names, i) => names.forEach((n) => (MONTHS[n] = i + 1)));

export const westernDigits = (text: string) =>
  text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.');

const iso = (year: number, month: number, day: number): string | null => {
  const d = new Date(Date.UTC(year, month - 1, day));
  const real = d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return real && year >= 1995 && d.getTime() <= Date.now() + 2 * 86400_000
    ? d.toISOString().slice(0, 10)
    : null;
};

/** YYYY-MM-DD, or null. A date such as 03/04/2026 can be read two ways, so it stays null. */
export function readDate(raw: unknown): string | null {
  if (typeof raw === 'number' || (typeof raw === 'string' && /^\d{10}(?:\d{3})?$/.test(raw.trim()))) {
    const n = Number(raw);
    const d = new Date(n < 1e11 ? n * 1000 : n);
    return Number.isNaN(d.getTime()) ? null : iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  if (typeof raw !== 'string') return null;
  const text = westernDigits(raw).replace(/[\u200e\u200f]/g, '').trim().toLowerCase();
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[t ])/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = text.match(/^(\p{L}+)\.? (\d{1,2}),? (\d{4})$/u);
  if (m && MONTHS[m[1]]) return iso(+m[3], MONTHS[m[1]], +m[2]);
  m = text.match(/^(\d{1,2})\.? (\p{L}+)\.?,? (\d{4})$/u);
  if (m && MONTHS[m[2]]) return iso(+m[3], MONTHS[m[2]], +m[1]);
  return null;
}

/** Splits "Reviewed in the United States on January 1, 2026" into its two facts. */
export function readDateLine(raw: string): { country: string | null; date: string | null } | null {
  const text = raw.replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
  const m =
    text.match(/^Reviewed in (?:the )?(.+?) on (.+)$/i) ||
    text.match(/^تمت? ?(?:ال)?مراجع\S* في (.+?) (?:في|بتاريخ) (.+)$/);
  if (!m) return null;
  const country = m[1].replace(/\p{Regional_Indicator}/gu, '').trim();
  return { country: country || null, date: readDate(m[2]) };
}

/** A whole star rating from 1 to 5, or null. */
export function readRating(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const text = westernDigits(String(raw)).trim();
  const m =
    text.match(/^([1-5])(?:[.,]0+)?$/) ||
    text.match(/(?:^|\s)([1-5])(?:[.,]0)? ?(?:out of 5|von 5|sur 5|من 5|من أصل 5)/i);
  return m ? Number(m[1]) : null;
}

/** Yes, no, or null when the source does not say. */
export function readFlag(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  const text = String(raw ?? '').trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'نعم'].includes(text)) return true;
  if (['no', 'n', 'false', '0', 'لا'].includes(text)) return false;
  return null;
}

export function readCount(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const text = westernDigits(String(raw)).replace(/,/g, '').trim();
  return /^\d{1,9}$/.test(text) ? Number(text) : null;
}

/** "12 people found this helpful" in either language, or null. */
export function readHelpful(raw: string): number | null {
  const text = westernDigits(raw).trim();
  if (/^one person found this helpful/i.test(text) || /^وجد شخص واحد.*مفيد/.test(text)) return 1;
  const m = text.match(/^([\d,]+) people found this helpful/i) || text.match(/^وجد ([\d,]+) .*مفيد/);
  return m ? readCount(m[1]) : null;
}

/** The buyer's words with their own spacing. Only the page's line-break tags are turned back into line breaks. */
export const exactText = (raw: unknown): string | null =>
  typeof raw === 'string' ? raw.replace(/<br\s*\/?>/gi, '\n').replace(/\r\n/g, '\n').trim() || null : null;

/** For short labels, and for page HTML, where runs of spaces are layout and not the buyer's. */
export const cleanText = (raw: unknown, max = Infinity): string | null => {
  if (typeof raw !== 'string') return null;
  const text = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? text.slice(0, max) : null;
};

export const isReviewId = (raw: unknown): raw is string =>
  typeof raw === 'string' && /^R[A-Z0-9]{9,20}$/.test(raw);

export const reviewUrl = (marketplace: string, reviewId: string) =>
  `https://www.${marketplace}/gp/customer-reviews/${reviewId}`;

/** Lets one buyer's several reviews count as one person without keeping their account id. */
export const reviewerKey = (kind: 'buyer' | 'name', value: unknown): string | null => {
  const text = String(value ?? '').trim();
  return text ? `${kind}-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)}` : null;
};

/** Used when the source shows no Amazon id. The prefix makes sure it is never mistaken for one. */
export const localReviewId = (parts: (string | number | null)[]) =>
  'local-' + crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
