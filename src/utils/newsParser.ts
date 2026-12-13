import type { NewsCategory, NewsItem } from '../types/trading.js';

const BTC_KEYWORDS = [
  'bitcoin',
  'btc',
  'crypto',
  'etf',
  'halving',
  'satoshi',
  'binance',
  'coinbase',
  'blackrock',
  'microstrategy',
  'sec',
];

const USD_KEYWORDS = [
  'usd',
  'dollar',
  'fed',
  'fomc',
  'powell',
  'cpi',
  'inflation',
  'nfp',
  'payroll',
  'interest rate',
  'rate cut',
  'rate hike',
  'treasury',
  'yield',
  'gold',
  'xau',
  'gdp',
  'tariff',
  'recession',
];

const HIGH_IMPACT_KEYWORDS = [
  'fomc',
  'fed',
  'powell',
  'cpi',
  'nfp',
  'payroll',
  'interest rate',
  'rate cut',
  'rate hike',
  'inflation',
  'etf',
  'sec',
  'tariff',
  'gdp',
  'crash',
  'surge',
  'all-time',
  'record',
];

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, '')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(re);
  return match ? decodeXmlEntities(match[1]) : '';
}

export function classifyNewsTitle(title: string): {
  category: NewsCategory;
  isHighImpact: boolean;
  matchedKeywords: string[];
} {
  const lower = title.toLowerCase();
  const btcHits = BTC_KEYWORDS.filter((kw) => lower.includes(kw));
  const usdHits = USD_KEYWORDS.filter((kw) => lower.includes(kw));
  const impactHits = HIGH_IMPACT_KEYWORDS.filter((kw) => lower.includes(kw));

  let category: NewsCategory = 'USD';
  if (btcHits.length > 0 && usdHits.length > 0) category = 'BOTH';
  else if (btcHits.length > 0) category = 'BTC';
  else if (usdHits.length > 0) category = 'USD';

  const matchedKeywords = Array.from(new Set([...btcHits, ...usdHits])).slice(0, 4);
  return {
    category,
    isHighImpact: impactHits.length > 0,
    matchedKeywords,
  };
}

function hashNewsId(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(36)}-${h2.toString(36)}`;
}

export function parseRssFeed(xml: string, fallbackSource: string, defaultCategory?: NewsCategory): NewsItem[] {
  const items: NewsItem[] = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];

  for (const rawItem of itemMatches) {
    const rawTitle = extractTag(rawItem, 'title');
    const link = extractTag(rawItem, 'link');
    const pubDateStr = extractTag(rawItem, 'pubDate');
    const sourceTag = extractTag(rawItem, 'source');

    if (!rawTitle || !link) continue;

    // Clean Google News trailing " - Publisher"
    let title = rawTitle;
    let source = sourceTag || fallbackSource;
    const dashIdx = rawTitle.lastIndexOf(' - ');
    if (dashIdx > 20 && !sourceTag) {
      title = rawTitle.slice(0, dashIdx).trim();
      source = rawTitle.slice(dashIdx + 3).trim() || fallbackSource;
    }

    const parsedTime = pubDateStr ? Date.parse(pubDateStr) : NaN;
    const publishedAt = Number.isFinite(parsedTime) ? parsedTime : Date.now();
    const classified = classifyNewsTitle(title);

    const category: NewsCategory =
      classified.matchedKeywords.length === 0 && defaultCategory
        ? defaultCategory
        : classified.category;

    items.push({
      id: `${hashNewsId(`${link}|${title}`)}-${publishedAt}`,
      title,
      link,
      source,
      publishedAt,
      category,
      isHighImpact: classified.isHighImpact,
      matchedKeywords: classified.matchedKeywords,
    });
  }

  return items;
}
