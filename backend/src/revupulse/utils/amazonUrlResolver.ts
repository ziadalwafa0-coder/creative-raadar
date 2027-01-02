export interface ResolvedAmazonUrl {
  asin: string;
  marketplace: string;
  marketplaceCode: string;
  marketplaceLabel: string;
  currencySymbol: string;
  canonicalUrl: string;
  reviewsUrl: string;
  wasShortened: boolean;
}

export interface MarketplaceMeta {
  domain: string;
  code: string;
  label: string;
  currency: string;
}

export const AMAZON_MARKETPLACES: Record<string, MarketplaceMeta> = {
  'amazon.com': { domain: 'amazon.com', code: 'US', label: 'United States', currency: '$' },
  'amazon.co.uk': { domain: 'amazon.co.uk', code: 'UK', label: 'United Kingdom', currency: '£' },
  'amazon.de': { domain: 'amazon.de', code: 'DE', label: 'Germany', currency: '€' },
  'amazon.ae': { domain: 'amazon.ae', code: 'AE', label: 'United Arab Emirates', currency: 'AED ' },
  'amazon.sa': { domain: 'amazon.sa', code: 'SA', label: 'Saudi Arabia', currency: 'SAR ' },
  'amazon.eg': { domain: 'amazon.eg', code: 'EG', label: 'Egypt', currency: 'EGP ' },
  'amazon.ca': { domain: 'amazon.ca', code: 'CA', label: 'Canada', currency: 'CA$' },
  'amazon.in': { domain: 'amazon.in', code: 'IN', label: 'India', currency: '₹' },
  'amazon.co.jp': { domain: 'amazon.co.jp', code: 'JP', label: 'Japan', currency: '¥' },
  'amazon.fr': { domain: 'amazon.fr', code: 'FR', label: 'France', currency: '€' },
  'amazon.it': { domain: 'amazon.it', code: 'IT', label: 'Italy', currency: '€' },
  'amazon.es': { domain: 'amazon.es', code: 'ES', label: 'Spain', currency: '€' },
  'amazon.com.au': { domain: 'amazon.com.au', code: 'AU', label: 'Australia', currency: 'A$' },
  'amazon.com.br': { domain: 'amazon.com.br', code: 'BR', label: 'Brazil', currency: 'R$' },
  'amazon.com.mx': { domain: 'amazon.com.mx', code: 'MX', label: 'Mexico', currency: 'MX$' },
  'amazon.nl': { domain: 'amazon.nl', code: 'NL', label: 'Netherlands', currency: '€' },
  'amazon.pl': { domain: 'amazon.pl', code: 'PL', label: 'Poland', currency: 'PLN ' },
  'amazon.se': { domain: 'amazon.se', code: 'SE', label: 'Sweden', currency: 'SEK ' },
  'amazon.sg': { domain: 'amazon.sg', code: 'SG', label: 'Singapore', currency: 'S$' },
  'amazon.com.tr': { domain: 'amazon.com.tr', code: 'TR', label: 'Turkey', currency: '₺' },
};

export const SHORTENER_HOSTS = new Set([
  'amzn.to',
  'www.amzn.to',
  'a.co',
  'www.a.co',
  'amzn.eu',
  'www.amzn.eu',
  'amzn.in',
  'www.amzn.in',
  'amzn.asia',
  'www.amzn.asia',
]);

const ASIN_PATH_PATTERNS: RegExp[] = [
  /\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/product-reviews\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/customer-reviews\/[A-Z0-9]+\/ref=[^/]*?([A-Z0-9]{10})/i,
  /\/exec\/obidos\/ASIN\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/o\/ASIN\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/d\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
];

export class AmazonUrlResolutionError extends Error {
  public readonly code:
    | 'EMPTY_URL'
    | 'INVALID_URL'
    | 'SSRF_BLOCKED'
    | 'UNSUPPORTED_DOMAIN'
    | 'ASIN_NOT_FOUND'
    | 'SHORTENER_TIMEOUT'
    | 'SHORTENER_FAILED';

  constructor(
    message: string,
    code:
      | 'EMPTY_URL'
      | 'INVALID_URL'
      | 'SSRF_BLOCKED'
      | 'UNSUPPORTED_DOMAIN'
      | 'ASIN_NOT_FOUND'
      | 'SHORTENER_TIMEOUT'
      | 'SHORTENER_FAILED'
  ) {
    super(message);
    this.name = 'AmazonUrlResolutionError';
    this.code = code;
  }
}

/**
 * Checks whether a hostname is a private, loopback, or metadata address (SSRF defense).
 */
export function isPrivateOrForbiddenHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (
    !lower ||
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '[::1]' ||
    lower === '::1' ||
    lower === '0.0.0.0'
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
    // Block all raw IP addresses since Amazon URLs always use domain names
    return true;
  }

  // Block IPv6 literal hosts
  if (lower.includes(':')) {
    return true;
  }

  return false;
}

/**
 * Normalizes an Amazon hostname (e.g. 'www.amazon.co.uk', 'm.amazon.de', 'smile.amazon.com')
 * to its canonical marketplace domain ('amazon.co.uk', 'amazon.de', 'amazon.com').
 * Returns null if the hostname is not an allowlisted Amazon marketplace.
 */
export function normalizeAmazonMarketplace(hostname: string): MarketplaceMeta | null {
  const lower = hostname.trim().toLowerCase();
  if (isPrivateOrForbiddenHost(lower)) {
    return null;
  }

  // Strip allowed subdomains: www., m., smile.,erea
  const stripped = lower.replace(/^(?:www\.|m\.|smile\.|gp\.)/, '');
  return AMAZON_MARKETPLACES[stripped] ?? null;
}

/**
 * Checks if a hostname is an allowlisted Amazon shortener domain.
 */
export function isShortenerHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (isPrivateOrForbiddenHost(lower)) {
    return false;
  }
  return SHORTENER_HOSTS.has(lower);
}

/**
 * Extracts a 10-character Amazon ASIN from a URL path or query parameters.
 */
export function extractAsinFromUrlObject(parsedUrl: URL): string | null {
  let decodedPath = parsedUrl.pathname;
  try {
    decodedPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    decodedPath = parsedUrl.pathname;
  }

  for (const pattern of ASIN_PATH_PATTERNS) {
    const match = decodedPath.match(pattern);
    if (match && match[1]) {
      return match[1].toUpperCase();
    }
  }

  // Also check query params like ?asin=B0... or ?pd_rd_i=B0...
  const queryKeys = ['asin', 'ASIN', 'pd_rd_i'];
  for (const key of queryKeys) {
    const val = parsedUrl.searchParams.get(key);
    if (val && /^[A-Z0-9]{10}$/i.test(val.trim())) {
      return val.trim().toUpperCase();
    }
  }

  return null;
}

export interface ResolveOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  customFetch?: typeof fetch;
}

/**
 * Resolves any Amazon product URL (standard, regional, mobile/tracking, or shortened amzn.to / a.co / amzn.eu)
 * with strict SSRF allowlist validation and redirect timeout protection.
 */
export async function resolveAmazonUrl(
  rawInput: string,
  options: ResolveOptions = {}
): Promise<ResolvedAmazonUrl> {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) {
    throw new AmazonUrlResolutionError(
      'Please paste an Amazon product URL to extract reviews.',
      'EMPTY_URL'
    );
  }

  // Prepend https:// if user pasted amazon.com/dp/... without scheme
  const normalizedInput = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(normalizedInput);
  } catch {
    throw new AmazonUrlResolutionError(
      'The provided text is not a valid URL. Paste a full Amazon product link (e.g. https://www.amazon.com/dp/B0CHWRXH8B).',
      'INVALID_URL'
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AmazonUrlResolutionError(
      'Only HTTP and HTTPS Amazon URLs are allowed.',
      'SSRF_BLOCKED'
    );
  }

  if (parsed.username || parsed.password) {
    throw new AmazonUrlResolutionError(
      'URLs containing embedded credentials are not allowed.',
      'SSRF_BLOCKED'
    );
  }

  if (isPrivateOrForbiddenHost(parsed.hostname)) {
    throw new AmazonUrlResolutionError(
      'Private, loopback, and internal network addresses are blocked.',
      'SSRF_BLOCKED'
    );
  }

  const timeoutMs = options.timeoutMs ?? 3500;
  const maxRedirects = options.maxRedirects ?? 5;
  const fetchFn = options.customFetch ?? fetch;

  let currentUrl = parsed;
  let wasShortened = false;

  // Handle shortened Amazon URLs (amzn.to, a.co, amzn.eu, amzn.in, amzn.asia)
  if (isShortenerHost(currentUrl.hostname)) {
    wasShortened = true;
    // Perform safe server-side hop-by-hop redirect resolution with SSRF validation on every hop
    for (let hop = 0; hop < maxRedirects; hop++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await fetchFn(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'RevuPulse-URLResolver/1.0',
            Accept: 'text/html,application/xhtml+xml',
          },
        });
      } catch (err: any) {
        clearTimeout(timer);
        if (err?.name === 'AbortError') {
          throw new AmazonUrlResolutionError(
            'Timed out while resolving shortened Amazon link.',
            'SHORTENER_TIMEOUT'
          );
        }
        // A link we cannot follow names no product. Guessing one would collect reviews of something else.
        throw new AmazonUrlResolutionError(
          'Could not open the shortened Amazon link. Paste the full product link instead.',
          'SHORTENER_FAILED'
        );
      } finally {
        clearTimeout(timer);
      }

      const locationHeader = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && locationHeader) {
        let nextUrl: URL;
        try {
          nextUrl = new URL(locationHeader, currentUrl);
        } catch {
          throw new AmazonUrlResolutionError(
            'Shortened link redirected to a malformed URL.',
            'SHORTENER_FAILED'
          );
        }

        if (nextUrl.protocol !== 'https:' && nextUrl.protocol !== 'http:') {
          throw new AmazonUrlResolutionError(
            'Redirect to non-HTTP/HTTPS protocol blocked.',
            'SSRF_BLOCKED'
          );
        }

        if (isPrivateOrForbiddenHost(nextUrl.hostname)) {
          throw new AmazonUrlResolutionError(
            'Redirect target is a forbidden private or internal host.',
            'SSRF_BLOCKED'
          );
        }

        if (
          !isShortenerHost(nextUrl.hostname) &&
          !normalizeAmazonMarketplace(nextUrl.hostname)
        ) {
          throw new AmazonUrlResolutionError(
            `Redirect target "${nextUrl.hostname}" is not an authorized Amazon marketplace.`,
            'SSRF_BLOCKED'
          );
        }

        currentUrl = nextUrl;
        if (normalizeAmazonMarketplace(currentUrl.hostname)) {
          break;
        }
      } else {
        throw new AmazonUrlResolutionError(
          'Shortened Amazon URL did not return a valid redirect location.',
          'SHORTENER_FAILED'
        );
      }
    }
  }

  const marketplaceMeta = normalizeAmazonMarketplace(currentUrl.hostname);
  if (!marketplaceMeta) {
    throw new AmazonUrlResolutionError(
      `Unsupported domain "${currentUrl.hostname}". Please use an official Amazon product URL (e.g. amazon.com, amazon.co.uk, amazon.de, amazon.ae, amazon.sa).`,
      'UNSUPPORTED_DOMAIN'
    );
  }

  const asin = extractAsinFromUrlObject(currentUrl);
  if (!asin) {
    throw new AmazonUrlResolutionError(
      'Could not locate a valid 10-character Amazon ASIN in that URL. Paste a product link containing /dp/ASIN or /gp/product/ASIN.',
      'ASIN_NOT_FOUND'
    );
  }

  return {
    asin,
    marketplace: marketplaceMeta.domain,
    marketplaceCode: marketplaceMeta.code,
    marketplaceLabel: marketplaceMeta.label,
    currencySymbol: marketplaceMeta.currency,
    canonicalUrl: `https://www.${marketplaceMeta.domain}/dp/${asin}`,
    reviewsUrl: `https://www.${marketplaceMeta.domain}/product-reviews/${asin}`,
    wasShortened,
  };
}
