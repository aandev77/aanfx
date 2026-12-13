import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AIAnalysisResult,
  Candle,
  FundamentalAnalysisResult,
  LiquidationHeatmapData,
  NewsItem,
  SymbolCode,
  TickerQuote,
  Timeframe,
} from '../src/types/trading.js';
import {
  computeIndicatorSeries,
  computeTechnicalSnapshot,
} from '../src/utils/indicators.js';
import { computeLiquidationHeatmapModel3 } from '../src/utils/liquidationHeatmap.js';
import {
  SYMBOL_SPECS,
  roundPrice,
} from '../src/utils/marketFormat.js';
import { parseRssFeed } from '../src/utils/newsParser.js';
import {
  buildQuantConsistentPrediction,
  computeQuantProbabilityMetrics,
  shouldInvalidateOrReverseThesis,
} from '../src/utils/quantModel.js';
import {
  aggregateFundamentalEnsemble,
  aggregateTechnicalEnsemble,
  type FundamentalDecisionCandidate,
  type FundamentalLlmCandidate,
  type TechnicalDecisionCandidate,
  type TechnicalLlmCandidate,
} from '../src/utils/aiEnsemble.js';

const BINANCE_INTERVALS: Record<Timeframe, string> = {
  M1: '1m',
  M5: '5m',
  M15: '15m',
  H1: '1h',
  H4: '4h',
  D1: '1d',
};

const BINANCE_REST_BASES = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
];

interface LiveSymbolStore {
  candlesByTf: Partial<Record<Timeframe, Candle[]>>;
  lastFetchByTf: Partial<Record<Timeframe, number>>;
  quote: TickerQuote | null;
  quoteFetchedAt: number;
  referenceFuturesPrice: number | null;
  referenceFetchedAt: number;
}

const liveMarket: Record<SymbolCode, LiveSymbolStore> = {
  XAUUSD: {
    candlesByTf: {},
    lastFetchByTf: {},
    quote: null,
    quoteFetchedAt: 0,
    referenceFuturesPrice: null,
    referenceFetchedAt: 0,
  },
  BTCUSD: {
    candlesByTf: {},
    lastFetchByTf: {},
    quote: null,
    quoteFetchedAt: 0,
    referenceFuturesPrice: null,
    referenceFetchedAt: 0,
  },
};

const aiAnalysisHistory: AIAnalysisResult[] = [];
let heatmapCache: Record<string, { data: LiquidationHeatmapData; fetchedAt: number }> = {};
let newsCache: { items: NewsItem[]; fetchedAt: number } | null = null;

function getGeminiClients(): { ai: GoogleGenAI; decisionsAi: GoogleGenAI } {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi di Environment Variables.');
  }
  return {
    ai: new GoogleGenAI({ apiKey }),
    decisionsAi: new GoogleGenAI({ apiKey, apiVersion: 'v1beta' }),
  };
}

async function fetchFromBinanceMirrors(pathWithQuery: string, signal: AbortSignal): Promise<Response> {
  let lastError: unknown = null;
  for (const base of BINANCE_REST_BASES) {
    try {
      const res = await fetch(`${base}${pathWithQuery}`, { signal });
      if (res.ok) return res;
      lastError = new Error(`Exchange HTTP ${res.status} dari ${base}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gagal menghubungi feed exchange');
}

async function syncComexGoldReference(): Promise<void> {
  const store = liveMarket.XAUUSD;
  if (Date.now() - store.referenceFetchedAt < 45000) return;
  store.referenceFetchedAt = Date.now();

  try {
    const res = await fetch(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1h&range=1d',
      {
        signal: AbortSignal.timeout(3000),
        headers: { 'User-Agent': 'Mozilla/5.0' },
      }
    );
    if (!res.ok) return;
    const data = (await res.json()) as {
      chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
    };
    const price = data.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (typeof price === 'number' && Number.isFinite(price)) {
      store.referenceFuturesPrice = roundPrice('XAUUSD', price);
      if (store.quote) {
        store.quote.referenceFuturesPrice = store.referenceFuturesPrice;
      }
    }
  } catch {
    // Optional reference price only
  }
}

async function fetchLiveCandles(symbol: SymbolCode, tf: Timeframe, force = false): Promise<Candle[]> {
  const store = liveMarket[symbol];
  const cached = store.candlesByTf[tf];
  const lastAt = store.lastFetchByTf[tf] ?? 0;
  if (!force && cached && cached.length > 0 && Date.now() - lastAt < 3500) {
    return cached;
  }

  const exchangeSym = SYMBOL_SPECS[symbol].feedSymbol;
  const interval = BINANCE_INTERVALS[tf];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);

  try {
    const klinePath = `/api/v3/klines?symbol=${exchangeSym}&interval=${interval}&limit=300`;
    const needQuote = force || !store.quote || Date.now() - store.quoteFetchedAt > 3500;
    const tickerPath = `/api/v3/ticker/24hr?symbol=${exchangeSym}`;

    const [kRes, tRes] = await Promise.all([
      fetchFromBinanceMirrors(klinePath, controller.signal),
      needQuote
        ? fetchFromBinanceMirrors(tickerPath, controller.signal).catch(() => null)
        : Promise.resolve(null),
      symbol === 'XAUUSD' ? syncComexGoldReference() : Promise.resolve(),
    ]);

    const rows = (await kRes.json()) as unknown[][];
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error(`Data candle kosong dari exchange untuk ${exchangeSym}`);
    }

    const candles: Candle[] = rows.map((r) => ({
      time: Math.floor(Number(r[0]) / 1000),
      open: roundPrice(symbol, Number(r[1])),
      high: roundPrice(symbol, Number(r[2])),
      low: roundPrice(symbol, Number(r[3])),
      close: roundPrice(symbol, Number(r[4])),
      volume: Number(Number(r[5]).toFixed(2)),
    }));

    store.candlesByTf[tf] = candles;
    store.lastFetchByTf[tf] = Date.now();

    if (tRes && tRes.ok) {
      const t = (await tRes.json()) as {
        bidPrice?: string;
        askPrice?: string;
        lastPrice?: string;
        priceChangePercent?: string;
        highPrice?: string;
        lowPrice?: string;
        quoteVolume?: string;
      };
      const lastClose = candles[candles.length - 1].close;
      const bid = roundPrice(symbol, Number(t.bidPrice || lastClose));
      const ask = roundPrice(symbol, Number(t.askPrice || bid));
      store.quote = {
        symbol,
        bid,
        ask,
        last: roundPrice(symbol, Number(t.lastPrice || bid)),
        spreadPoints: Math.max(0, Math.round((ask - bid) / SYMBOL_SPECS[symbol].pipStep)),
        change24hPct: Number(Number(t.priceChangePercent || 0).toFixed(2)),
        high24h: roundPrice(symbol, Number(t.highPrice || bid)),
        low24h: roundPrice(symbol, Number(t.lowPrice || bid)),
        volume24h: Number(t.quoteVolume || 0),
        updatedAt: Date.now(),
        source: SYMBOL_SPECS[symbol].feedLabel,
        referenceFuturesPrice: store.referenceFuturesPrice,
      };
      store.quoteFetchedAt = Date.now();
    } else if (!store.quote) {
      const lastClose = candles[candles.length - 1].close;
      store.quote = {
        symbol,
        bid: lastClose,
        ask: lastClose,
        last: lastClose,
        spreadPoints: 0,
        change24hPct: 0,
        high24h: candles[candles.length - 1].high,
        low24h: candles[candles.length - 1].low,
        volume24h: 0,
        updatedAt: Date.now(),
        source: SYMBOL_SPECS[symbol].feedLabel,
        referenceFuturesPrice: store.referenceFuturesPrice,
      };
    }

    return candles;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBinanceFuturesHeatmap(interval: '15m' | '1h' | '4h'): Promise<LiquidationHeatmapData> {
  const signal = AbortSignal.timeout(5000);
  const [klineRes, premRes, oiRes, lsRes, depthRes] = await Promise.all([
    fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${interval}&limit=96`, { signal }),
    fetch('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT', { signal }),
    fetch('https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT', { signal }),
    fetch(
      `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=${interval}&limit=5`,
      { signal }
    ),
    fetch('https://fapi.binance.com/fapi/v1/depth?symbol=BTCUSDT&limit=500', { signal }),
  ]);

  if (!klineRes.ok || !premRes.ok || !oiRes.ok) {
    throw new Error(`Binance Futures HTTP ${klineRes.status}/${premRes.status}/${oiRes.status}`);
  }

  const rawKlines = (await klineRes.json()) as unknown[][];
  const prem = (await premRes.json()) as {
    markPrice: string;
    indexPrice: string;
    lastFundingRate: string;
  };
  const oi = (await oiRes.json()) as { openInterest: string };
  const lsArr = lsRes.ok
    ? ((await lsRes.json()) as Array<{ longAccount: string; shortAccount: string }>)
    : [];
  const depth = depthRes.ok
    ? ((await depthRes.json()) as { bids?: [string, string][]; asks?: [string, string][] })
    : { bids: [], asks: [] };

  const candles: Candle[] = rawKlines.map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));

  const latestLs = lsArr[lsArr.length - 1];
  const longRatioPct = latestLs ? Number((Number(latestLs.longAccount) * 100).toFixed(1)) : 50;
  const shortRatioPct = latestLs ? Number((Number(latestLs.shortAccount) * 100).toFixed(1)) : 50;

  return computeLiquidationHeatmapModel3({
    candles,
    markPrice: Number(prem.markPrice),
    indexPrice: Number(prem.indexPrice),
    fundingRatePct: Number((Number(prem.lastFundingRate) * 100).toFixed(4)),
    openInterestBtc: Number(oi.openInterest),
    longRatioPct,
    shortRatioPct,
    interval,
    orderbookBids: depth.bids || [],
    orderbookAsks: depth.asks || [],
    bins: 64,
  });
}

async function fetchGateFuturesHeatmap(interval: '15m' | '1h' | '4h'): Promise<LiquidationHeatmapData> {
  const signal = AbortSignal.timeout(5500);
  const [klineRes, tickerRes, statsRes, depthRes] = await Promise.all([
    fetch(`https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=BTC_USDT&interval=${interval}&limit=96`, { signal }),
    fetch('https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=BTC_USDT', { signal }),
    fetch(`https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=BTC_USDT&interval=${interval}&limit=5`, { signal }),
    fetch('https://api.gateio.ws/api/v4/futures/usdt/order_book?contract=BTC_USDT&limit=100', { signal }),
  ]);

  if (!klineRes.ok || !tickerRes.ok) {
    throw new Error(`Gate Futures HTTP ${klineRes.status}/${tickerRes.status}`);
  }

  const rawKlines = (await klineRes.json()) as Array<{
    t: number;
    o: string;
    h: string;
    l: string;
    c: string;
    v: number;
  }>;
  const tickers = (await tickerRes.json()) as Array<{
    mark_price: string;
    index_price: string;
    funding_rate: string;
    total_size: string;
  }>;
  const stats = statsRes.ok
    ? ((await statsRes.json()) as Array<{ lsr_account?: number; open_interest?: number }>)
    : [];
  const depth = depthRes.ok
    ? ((await depthRes.json()) as {
        bids?: Array<{ p: string; s: number }>;
        asks?: Array<{ p: string; s: number }>;
      })
    : { bids: [], asks: [] };

  const t = tickers[0];
  if (!t || !Array.isArray(rawKlines) || rawKlines.length === 0) {
    throw new Error('Data derivatif Gate.io kosong');
  }

  const markPrice = Number(t.mark_price);
  const indexPrice = Number(t.index_price || markPrice);
  const fundingRatePct = Number((Number(t.funding_rate || 0) * 100).toFixed(4));
  const latestStat = stats[stats.length - 1];
  const lsr = latestStat?.lsr_account && latestStat.lsr_account > 0 ? latestStat.lsr_account : 1;
  const longRatioPct = Number(((lsr / (1 + lsr)) * 100).toFixed(1));
  const shortRatioPct = Number((100 - longRatioPct).toFixed(1));
  const openInterestBtc =
    latestStat?.open_interest && markPrice > 0
      ? latestStat.open_interest / markPrice
      : Number(t.total_size || 0) * 0.0001;

  const candles: Candle[] = rawKlines.map((r) => ({
    time: Math.floor(Number(r.t)),
    open: Number(r.o),
    high: Number(r.h),
    low: Number(r.l),
    close: Number(r.c),
    volume: Number(r.v || 0),
  }));

  const bids: [string, string][] = (depth.bids || []).map((b) => [b.p, String(Math.abs(b.s) * 0.0001)]);
  const asks: [string, string][] = (depth.asks || []).map((a) => [a.p, String(Math.abs(a.s) * 0.0001)]);

  const heatmap = computeLiquidationHeatmapModel3({
    candles,
    markPrice,
    indexPrice,
    fundingRatePct,
    openInterestBtc: Math.max(1000, openInterestBtc),
    longRatioPct,
    shortRatioPct,
    interval,
    orderbookBids: bids,
    orderbookAsks: asks,
    bins: 64,
  });

  return {
    ...heatmap,
    source: 'Futures Open Interest & Orderbook (Global Feed · Model-3)',
  };
}

async function fetchBtcLiquidationHeatmap(
  interval: '15m' | '1h' | '4h' = '15m',
  force = false
): Promise<LiquidationHeatmapData> {
  const cached = heatmapCache[interval];
  if (!force && cached && Date.now() - cached.fetchedAt < 5000) {
    return cached.data;
  }

  let heatmap: LiquidationHeatmapData;
  try {
    heatmap = await fetchBinanceFuturesHeatmap(interval);
  } catch {
    heatmap = await fetchGateFuturesHeatmap(interval);
  }

  heatmapCache[interval] = { data: heatmap, fetchedAt: Date.now() };
  return heatmap;
}

async function fetchLiveNews(force = false): Promise<NewsItem[]> {
  if (!force && newsCache && Date.now() - newsCache.fetchedAt < 30000) {
    return newsCache.items;
  }

  const sources: Array<{
    url: string;
    label: string;
    defaultCategory?: 'BTC' | 'USD';
  }> = [
    {
      url: 'https://news.google.com/rss/search?q=Bitcoin+BTC+crypto+market&hl=en-US&gl=US&ceid=US:en',
      label: 'Google News BTC',
      defaultCategory: 'BTC',
    },
    {
      url: 'https://news.google.com/rss/search?q=US+Dollar+Federal+Reserve+CPI+NFP+Gold+XAUUSD&hl=en-US&gl=US&ceid=US:en',
      label: 'Google News USD/Macro',
      defaultCategory: 'USD',
    },
    {
      url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=GC=F,DX-Y.NYB,BTC-USD&region=US&lang=en-US',
      label: 'Yahoo Finance',
    },
    {
      url: 'https://cointelegraph.com/rss',
      label: 'Cointelegraph',
      defaultCategory: 'BTC',
    },
  ];

  const results = await Promise.allSettled(
    sources.map(async (src) => {
      const res = await fetch(src.url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return [];
      const xml = await res.text();
      return parseRssFeed(xml, src.label, src.defaultCategory).slice(0, 15);
    })
  );

  const combined: NewsItem[] = [];
  const seenTitles = new Set<string>();
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      const norm = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
      if (seenTitles.has(norm)) continue;
      seenTitles.add(norm);
      combined.push(item);
    }
  }

  combined.sort((a, b) => b.publishedAt - a.publishedAt);
  const sliced = combined.slice(0, 45);
  if (sliced.length > 0) {
    newsCache = { items: sliced, fetchedAt: Date.now() };
  }
  return sliced;
}

function extractShortErrorNote(err: unknown): string {
  let message = err instanceof Error ? err.message : String(err);
  try {
    const parsedErr = JSON.parse(message) as { error?: { message?: string } };
    if (parsedErr.error?.message) message = parsedErr.error.message;
  } catch {
    // Plain message
  }
  if (message.includes('aborted') || message.includes('TimeoutError')) return 'Timeout';
  if (message.includes('503') || message.includes('UNAVAILABLE')) return 'Beban tinggi (503)';
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED') || message.toLowerCase().includes('quota')) {
    return 'Kuota penuh';
  }
  return message.slice(0, 60);
}

async function callJsonModelWithRetry<T>(params: {
  ai: GoogleGenAI;
  model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  prompt: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<T> {
  const timeoutMs = params.timeoutMs ?? 12000;
  let lastErr: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await params.ai.models.generateContent({
        model: params.model,
        contents: params.prompt,
        config: {
          abortSignal: AbortSignal.timeout(timeoutMs),
          ...(params.model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
        },
      });
      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error(`Model ${params.model} tidak mengembalikan JSON.`);
      }
      return JSON.parse(rawText) as T;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('TimeoutError') ||
        msg.includes('aborted');
      if (isRetryable && attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function callDecisionWithTimeout<T>(fn: () => Promise<T>, timeoutMs = 12000): Promise<T> {
  return await Promise.race([
    fn(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('TimeoutError: Model kalibrasi melebihi batas waktu')), timeoutMs)
    ),
  ]);
}

async function callDecisionTechnical(
  decisionsAi: GoogleGenAI,
  contextText: string
): Promise<TechnicalDecisionCandidate> {
  const result = await callDecisionWithTimeout(() =>
    decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: [{ type: 'text', text: contextText }],
      questions: {
        trade_signal: {
          type: 'choice',
          instructions:
            'Based strictly on the structural trend, Bayesian probabilities, Fibonacci zone, and multi-indicator telemetry, what is the consistent institutional trade signal?',
          criteria: {
            buy: 'Clear bullish structure, positive composite/Bayesian edge, favorable long R:R.',
            hold: 'Balanced or consolidating market awaiting breakout confirmation.',
            sell: 'Clear bearish structure, negative composite/Bayesian edge, favorable short R:R.',
          },
        },
        trend_direction: {
          type: 'choice',
          instructions: 'What is the dominant structural trend direction?',
          criteria: {
            bullish: 'Higher highs and higher lows or sustained positive EMA alignment.',
            bearish: 'Lower highs and lower lows or sustained negative EMA alignment.',
            sideways: 'Range-bound consolidation without directional edge.',
          },
        },
        conviction_score: {
          type: 'score',
          instructions: 'Rate institutional conviction in the directional edge from lowest to highest.',
          criteria: [
            'Very low conviction / noisy chop',
            'Low conviction / weak edge',
            'Moderate conviction / partial confluence',
            'High conviction / strong confluence',
            'Very high conviction / multi-factor alignment',
          ],
        },
      },
    })
  );

  const sigAns = result.answers?.trade_signal;
  const dirAns = result.answers?.trend_direction;
  const convAns = result.answers?.conviction_score;

  if (!sigAns || sigAns.type !== 'choice' || !dirAns || dirAns.type !== 'choice') {
    throw new Error('Model kalibrasi tidak mengembalikan jawaban klasifikasi.');
  }

  const signal: TechnicalDecisionCandidate['signal'] =
    sigAns.choice === 'buy' ? 'BUY' : sigAns.choice === 'sell' ? 'SELL' : 'HOLD';
  const trendDirection: TechnicalDecisionCandidate['trendDirection'] =
    dirAns.choice === 'bullish' ? 'BULLISH' : dirAns.choice === 'bearish' ? 'BEARISH' : 'SIDEWAYS';

  const baseConf = sigAns.confidence * 100;
  const rubricBoost = convAns?.type === 'score' ? (convAns.score / 4) * 14 - 5 : 0;
  const confidence = Math.min(95, Math.max(50, Math.round(baseConf + rubricBoost)));

  return {
    modelId: 'gemini-decision-1',
    modelLabel: 'Kalibrasi Probabilitas',
    role: 'Klasifikasi Rejim Statistik',
    weight: 1.15,
    signal,
    trendDirection,
    confidence,
    note: `P(${sigAns.choice})=${Math.round(sigAns.confidence * 100)}%`,
  };
}

async function callDecisionFundamental(
  decisionsAi: GoogleGenAI,
  contextText: string
): Promise<FundamentalDecisionCandidate> {
  const result = await callDecisionWithTimeout(() =>
    decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: [{ type: 'text', text: contextText }],
      questions: {
        macro_regime: {
          type: 'choice',
          instructions: 'Classify the dominant global macro sentiment from these BTC and USD news headlines.',
          criteria: {
            risk_on: 'Supportive liquidity/dovish Fed/risk asset inflows.',
            risk_off: 'Hawkish Fed/geopolitical shock/flight to cash or safety.',
            mixed: 'Conflicting macro signals across USD, Gold, and Crypto.',
          },
        },
        usd_outlook: {
          type: 'choice',
          instructions: 'What is the fundamental outlook for the US Dollar (DXY / Fed yields)?',
          criteria: {
            bullish_usd: 'Strong US data or hawkish Federal Reserve tone lifting USD.',
            bearish_usd: 'Soft US data or dovish policy expectations weighing on USD.',
            neutral: 'Balanced or inconclusive USD macro catalysts.',
          },
        },
        xauusd_impact: {
          type: 'choice',
          instructions: 'What is the fundamental impact on Gold (XAUUSD)?',
          criteria: {
            bullish: 'Supportive for Gold prices via lower yields, USD weakness, or safe-haven demand.',
            bearish: 'Headwinds for Gold from rising real yields or strong USD.',
            neutral: 'Neutral or mixed net fundamental impact on Gold.',
          },
        },
        btcusd_impact: {
          type: 'choice',
          instructions: 'What is the fundamental impact on Bitcoin (BTCUSD)?',
          criteria: {
            bullish: 'Supportive for Bitcoin via ETF inflows, liquidity easing, or positive adoption.',
            bearish: 'Negative pressure on Bitcoin from regulation, outflows, or risk-off liquidity.',
            neutral: 'Neutral or balanced net fundamental impact on Bitcoin.',
          },
        },
      },
    })
  );

  const regAns = result.answers?.macro_regime;
  const usdAns = result.answers?.usd_outlook;
  const xauAns = result.answers?.xauusd_impact;
  const btcAns = result.answers?.btcusd_impact;

  if (
    regAns?.type !== 'choice' ||
    usdAns?.type !== 'choice' ||
    xauAns?.type !== 'choice' ||
    btcAns?.type !== 'choice'
  ) {
    throw new Error('Model kalibrasi makro tidak mengembalikan klasifikasi.');
  }

  const avgConf =
    ((regAns.confidence + usdAns.confidence + xauAns.confidence + btcAns.confidence) / 4) * 100;

  return {
    modelId: 'gemini-decision-1',
    modelLabel: 'Klasifikasi Rejim Makro',
    role: 'Skoring DXY, Emas & BTC',
    weight: 1.15,
    macroRegime:
      regAns.choice === 'risk_on'
        ? 'RISK_ON'
        : regAns.choice === 'risk_off'
          ? 'RISK_OFF'
          : 'MIXED',
    usdOutlook:
      usdAns.choice === 'bullish_usd'
        ? 'BULLISH_USD'
        : usdAns.choice === 'bearish_usd'
          ? 'BEARISH_USD'
          : 'NEUTRAL',
    xauusdImpact:
      xauAns.choice === 'bullish'
        ? 'BULLISH'
        : xauAns.choice === 'bearish'
          ? 'BEARISH'
          : 'NEUTRAL',
    btcusdImpact:
      btcAns.choice === 'bullish'
        ? 'BULLISH'
        : btcAns.choice === 'bearish'
          ? 'BEARISH'
          : 'NEUTRAL',
    confidence: Math.min(96, Math.max(50, Math.round(avgConf))),
  };
}

function formatApiError(err: unknown): string {
  let message = err instanceof Error ? err.message : 'Gagal memproses riset pasar.';
  try {
    const parsedErr = JSON.parse(message) as { error?: { message?: string } };
    if (parsedErr.error?.message) message = parsedErr.error.message;
  } catch {
    // Plain message
  }
  if (message.includes('aborted') || message.includes('TimeoutError')) {
    return 'Permintaan ke layanan riset melebihi batas waktu. Silakan coba lagi.';
  }
  return message;
}

function writeSseEvent(res: express.Response, event: string, data: unknown): void {
  if (!res.writableEnded) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}

function parseSymbol(val: unknown): SymbolCode {
  return val === 'BTCUSD' ? 'BTCUSD' : 'XAUUSD';
}

function parseTimeframe(val: unknown): Timeframe {
  if (val === 'M1' || val === 'M5' || val === 'M15' || val === 'H1' || val === 'H4' || val === 'D1') {
    return val;
  }
  return 'H1';
}

export function createApp(): express.Express {
  const app = express();

  // Vercel @vercel/node may pre-parse req.body before Express sees the request
  app.use((req, res, next) => {
    if (req.body !== undefined && typeof req.body === 'object') {
      next();
      return;
    }
    express.json({ limit: '1mb' })(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      runtime: process.env.VERCEL ? 'vercel' : 'node',
    });
  });

  app.get('/api/market/snapshot', async (req, res) => {
    const symbol = parseSymbol(req.query.symbol);
    const timeframe = parseTimeframe(req.query.timeframe);
    const force = req.query.refresh === '1';

    try {
      const candles = await fetchLiveCandles(symbol, timeframe, force);
      const quote = liveMarket[symbol].quote;
      if (!quote) {
        res.status(503).json({ error: `Ticker real-time untuk ${symbol} belum siap.` });
        return;
      }
      const series = computeIndicatorSeries(candles);
      const snapshot = computeTechnicalSnapshot(symbol, timeframe, candles, series);
      res.setHeader('Cache-Control', 's-maxage=2, stale-while-revalidate=5');
      res.json({ quote, candles, series, snapshot });
    } catch (err) {
      res.status(502).json({
        error: `Gagal mengambil data real-time ${symbol}: ${err instanceof Error ? err.message : 'Upstream error'}`,
      });
    }
  });

  app.get('/api/market/matrix', async (_req, res) => {
    try {
      const symbols: SymbolCode[] = ['XAUUSD', 'BTCUSD'];
      const matrix = await Promise.all(
        symbols.map(async (symbol) => {
          const candles = await fetchLiveCandles(symbol, 'H1', false);
          const quote = liveMarket[symbol].quote;
          const series = computeIndicatorSeries(candles);
          const snapshot = computeTechnicalSnapshot(symbol, 'H1', candles, series);
          return { quote, snapshot };
        })
      );
      res.setHeader('Cache-Control', 's-maxage=2, stale-while-revalidate=5');
      res.json({ matrix });
    } catch (err) {
      res.status(502).json({
        error: `Gagal memuat matriks indikator real-time: ${err instanceof Error ? err.message : 'Upstream error'}`,
      });
    }
  });

  app.get('/api/derivatives/liquidation-heatmap', async (req, res) => {
    const rawInt = req.query.interval;
    const interval: '15m' | '1h' | '4h' =
      rawInt === '1h' || rawInt === '4h' ? rawInt : '15m';
    const force = req.query.refresh === '1';
    try {
      const heatmap = await fetchBtcLiquidationHeatmap(interval, force);
      res.setHeader('Cache-Control', 's-maxage=4, stale-while-revalidate=10');
      res.json({ heatmap });
    } catch (err) {
      res.status(502).json({
        error: `Gagal memuat BTC Liquidation Heatmap: ${err instanceof Error ? err.message : 'Upstream error'}`,
      });
    }
  });

  app.get('/api/news/feed', async (req, res) => {
    const topic = req.query.topic === 'BTC' || req.query.topic === 'USD' ? req.query.topic : 'ALL';
    const force = req.query.refresh === '1';
    try {
      const allItems = await fetchLiveNews(force);
      const items =
        topic === 'ALL'
          ? allItems
          : allItems.filter((item) => item.category === topic || item.category === 'BOTH');
      res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=30');
      res.json({ items, updatedAt: newsCache?.fetchedAt ?? Date.now() });
    } catch (err) {
      res.status(502).json({
        error: `Gagal mengambil feed berita real-time: ${err instanceof Error ? err.message : 'Upstream error'}`,
      });
    }
  });

  app.post('/api/news/analyze', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    if (!process.env.GEMINI_API_KEY) {
      writeSseEvent(res, 'error', {
        code: 'MISSING_API_KEY',
        error: 'GEMINI_API_KEY belum dikonfigurasi di Environment Variables server (Vercel Project Settings > Environment Variables).',
      });
      res.end();
      return;
    }

    const heartbeat = setInterval(() => {
      writeSseEvent(res, 'ping', { ts: Date.now() });
    }, 2000);

    try {
      const { ai, decisionsAi } = getGeminiClients();
      writeSseEvent(res, 'status', { message: 'Mengambil headline makro BTC & USD terkini...' });
      const focusHeadline = typeof req.body?.focusHeadline === 'string' ? req.body.focusHeadline.trim() : '';
      const [newsItems] = await Promise.all([
        fetchLiveNews(false),
        liveMarket.BTCUSD.quote ? Promise.resolve(null) : fetchLiveCandles('BTCUSD', 'H1', false).catch(() => null),
        liveMarket.XAUUSD.quote ? Promise.resolve(null) : fetchLiveCandles('XAUUSD', 'H1', false).catch(() => null),
      ]);

      const selectedNews = newsItems.slice(0, 18).map((n) => ({
        category: n.category,
        highImpact: n.isHighImpact,
        source: n.source,
        title: n.title,
        time: new Date(n.publishedAt).toISOString(),
      }));

      const btcQ = liveMarket.BTCUSD.quote;
      const xauQ = liveMarket.XAUUSD.quote;

      const prompt = `Kamu adalah Analis Fundamental Makroekonomi & Kripto Institusional.
Analisa dampak berita fundamental terkini terkait USD (Federal Reserve, FOMC, CPI, NFP, Treasury Yields, DXY, Emas/XAUUSD) dan Bitcoin (BTCUSD, ETF, Regulasi, Likuiditas Global) dalam Bahasa Indonesia.

${focusHeadline ? `BERITA FOKUS UTAMA:\n"${focusHeadline}"\n` : ''}
Harga Pasar Real-Time:
- XAUUSD: ${xauQ ? `${xauQ.last} (${xauQ.change24hPct}% 24j)` : 'N/A'}
- BTCUSD: ${btcQ ? `${btcQ.last} (${btcQ.change24hPct}% 24j)` : 'N/A'}

Headline Berita Real-Time Terkini:
${JSON.stringify(selectedNews)}

Instruksi wajib:
1. Tentukan macroRegime ("RISK_ON", "RISK_OFF", "MIXED"), usdOutlook ("BULLISH_USD", "BEARISH_USD", "NEUTRAL"), xauusdImpact ("BULLISH", "BEARISH", "NEUTRAL"), btcusdImpact ("BULLISH", "BEARISH", "NEUTRAL"), dan confidence (50-95).
2. Berikan executiveSummary (2-3 kalimat Bahasa Indonesia) yang merangkum bagaimana berita USD & BTC saat ini saling memengaruhi.
3. Berikan 3 poin usdDrivers (penggerak fundamental USD & Emas) dan 3 poin btcDrivers (penggerak fundamental Bitcoin).
4. Berikan 4-6 keyCatalysts dari headline nyata di atas beserta aset terdampak, sentimen, dan catatan singkat.`;

      type RawFundamentalShape = Omit<
        FundamentalAnalysisResult,
        'id' | 'createdAt' | 'modelUsed' | 'ensembleAgreement' | 'ensembleVotes'
      >;
      const fundamentalSchema: Record<string, unknown> = {
        type: Type.OBJECT,
        properties: {
          macroRegime: { type: Type.STRING, enum: ['RISK_ON', 'RISK_OFF', 'MIXED'] },
          usdOutlook: { type: Type.STRING, enum: ['BULLISH_USD', 'BEARISH_USD', 'NEUTRAL'] },
          xauusdImpact: { type: Type.STRING, enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
          btcusdImpact: { type: Type.STRING, enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
          confidence: { type: Type.NUMBER },
          executiveSummary: { type: Type.STRING },
          usdDrivers: { type: Type.ARRAY, items: { type: Type.STRING } },
          btcDrivers: { type: Type.ARRAY, items: { type: Type.STRING } },
          keyCatalysts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                affectedAsset: { type: Type.STRING },
                sentiment: { type: Type.STRING, enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
                note: { type: Type.STRING },
              },
              required: ['headline', 'affectedAsset', 'sentiment', 'note'],
            },
          },
        },
        required: [
          'macroRegime',
          'usdOutlook',
          'xauusdImpact',
          'btcusdImpact',
          'confidence',
          'executiveSummary',
          'usdDrivers',
          'btcDrivers',
          'keyCatalysts',
        ],
      };

      const sysInstruction =
        'Anda adalah analis fundamental makro dan aset digital. Kembalikan hanya JSON valid sesuai schema. Gunakan Bahasa Indonesia yang lugas dan faktual.';

      writeSseEvent(res, 'status', {
        message: 'Mengevaluasi konsensus rejim makro & sentimen berita...',
      });

      const [hydrogenRes, flashLiteRes, decisionRes] = await Promise.allSettled([
        callJsonModelWithRetry<RawFundamentalShape>({
          ai,
          model: 'gemini-4-hydrogen',
          prompt,
          systemInstruction: sysInstruction,
          responseSchema: fundamentalSchema,
        }),
        callJsonModelWithRetry<RawFundamentalShape>({
          ai,
          model: 'gemini-3.5-flash-lite',
          prompt,
          systemInstruction: sysInstruction,
          responseSchema: fundamentalSchema,
        }),
        callDecisionFundamental(
          decisionsAi,
          `Focus: ${focusHeadline || 'None'}\nXAUUSD: ${xauQ?.last ?? 'N/A'}\nBTCUSD: ${btcQ?.last ?? 'N/A'}\nHeadlines:\n${JSON.stringify(selectedNews)}`
        ),
      ]);

      const llmCandidates: FundamentalLlmCandidate[] = [];
      const unavailableModels: Array<{ modelId: string; modelLabel: string; role: string; note?: string }> = [];
      let firstError: unknown = null;

      if (hydrogenRes.status === 'fulfilled') {
        llmCandidates.push({
          modelId: 'gemini-4-hydrogen',
          modelLabel: 'Desk Makro & Geopolitik',
          role: 'Kebijakan Moneter & Yield',
          weight: 1.35,
          ...hydrogenRes.value,
        });
      } else {
        firstError ??= hydrogenRes.reason;
        unavailableModels.push({
          modelId: 'gemini-4-hydrogen',
          modelLabel: 'Desk Makro & Geopolitik',
          role: 'Kebijakan Moneter & Yield',
          note: extractShortErrorNote(hydrogenRes.reason),
        });
      }

      if (flashLiteRes.status === 'fulfilled') {
        llmCandidates.push({
          modelId: 'gemini-3.5-flash-lite',
          modelLabel: 'Sentimen Berita Live',
          role: 'Pemindaian Katalis Real-Time',
          weight: 1.05,
          ...flashLiteRes.value,
        });
      } else {
        firstError ??= flashLiteRes.reason;
        unavailableModels.push({
          modelId: 'gemini-3.5-flash-lite',
          modelLabel: 'Sentimen Berita Live',
          role: 'Pemindaian Katalis Real-Time',
          note: extractShortErrorNote(flashLiteRes.reason),
        });
      }

      let decisionCandidate: FundamentalDecisionCandidate | null = null;
      if (decisionRes.status === 'fulfilled') {
        decisionCandidate = decisionRes.value;
      } else {
        firstError ??= decisionRes.reason;
        unavailableModels.push({
          modelId: 'gemini-decision-1',
          modelLabel: 'Klasifikasi Rejim Makro',
          role: 'Skoring DXY, Emas & BTC',
          note: extractShortErrorNote(decisionRes.reason),
        });
      }

      if (llmCandidates.length === 0) {
        throw firstError || new Error('Seluruh modul riset fundamental sedang tidak merespons.');
      }

      const result = aggregateFundamentalEnsemble({
        llmCandidates,
        decisionCandidate,
        unavailableModels,
      });

      writeSseEvent(res, 'result', { fundamental: result });
    } catch (err) {
      writeSseEvent(res, 'error', { error: formatApiError(err) });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });

  app.get('/api/ai/history', (_req, res) => {
    res.json({ history: aiAnalysisHistory });
  });

  app.post('/api/ai/analyze', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    if (!process.env.GEMINI_API_KEY) {
      writeSseEvent(res, 'error', {
        code: 'MISSING_API_KEY',
        error:
          'GEMINI_API_KEY belum tersedia di Environment Variables server. Mesin kuantitatif lokal tetap aktif.',
      });
      res.end();
      return;
    }

    const symbol = parseSymbol(req.body?.symbol);
    const timeframe = parseTimeframe(req.body?.timeframe);
    const heartbeat = setInterval(() => {
      writeSseEvent(res, 'ping', { ts: Date.now() });
    }, 2000);

    try {
      const { ai, decisionsAi } = getGeminiClients();
      writeSseEvent(res, 'status', { message: `Memuat data pasar ${symbol} ${timeframe}...` });
      const [candles, newsResult, heatmapResult] = await Promise.all([
        fetchLiveCandles(symbol, timeframe, false),
        fetchLiveNews(false).catch(() => [] as NewsItem[]),
        symbol === 'BTCUSD'
          ? fetchBtcLiquidationHeatmap('15m', false).catch(() => null)
          : Promise.resolve(null),
      ]);

      const quote = liveMarket[symbol].quote;
      if (!quote || candles.length < 30) {
        writeSseEvent(res, 'error', {
          error: `Data pasar real-time ${symbol} belum mencukupi untuk analisa.`,
        });
        clearInterval(heartbeat);
        res.end();
        return;
      }

      const series = computeIndicatorSeries(candles);
      const snapshot = computeTechnicalSnapshot(symbol, timeframe, candles, series);
      const quantMetrics = computeQuantProbabilityMetrics(candles, series, snapshot);

      const forceRefresh = req.body?.forceRefresh === true;
      const prevThesis = req.body?.previousThesis as AIAnalysisResult | undefined;
      if (!forceRefresh && prevThesis && prevThesis.symbol === symbol && prevThesis.timeframe === timeframe) {
        const lockCheck = shouldInvalidateOrReverseThesis(prevThesis, snapshot.lastPrice, quantMetrics);
        if (lockCheck.keepLocked) {
          const refreshedLocked: AIAnalysisResult = {
            ...prevThesis,
            quant: {
              ...quantMetrics,
              thesisStatus: 'LOCKED_ACTIVE',
            },
          };
          writeSseEvent(res, 'result', {
            analysis: refreshedLocked,
            history: aiAnalysisHistory,
          });
          clearInterval(heartbeat);
          res.end();
          return;
        }
      }

      const recentCandles = candles.slice(-24).map((c) => ({
        t: new Date(c.time * 1000).toISOString().slice(11, 16),
        o: c.open,
        h: c.high,
        l: c.low,
        c: c.close,
      }));

      const relevantNews = newsResult
        .filter((n) =>
          symbol === 'BTCUSD'
            ? n.category === 'BTC' || n.category === 'BOTH' || n.isHighImpact
            : n.category === 'USD' || n.category === 'BOTH' || n.isHighImpact
        )
        .slice(0, 6)
        .map((n) => n.title);

      const liquidationContext =
        heatmapResult && symbol === 'BTCUSD'
          ? `\nData Derivatif & Liquidation Heatmap (Model 3):
- Open Interest: ${heatmapResult.openInterestBtc.toFixed(0)} BTC ($${(heatmapResult.openInterestUsd / 1e9).toFixed(2)}B), Funding Rate: ${heatmapResult.fundingRatePct}%
- Rasio Long/Short Akun: ${heatmapResult.longRatioPct}% Long / ${heatmapResult.shortRatioPct}% Short
- Cluster Likuidasi Short Terbesar (atas): ${heatmapResult.topShortCluster ? `$${heatmapResult.topShortCluster.price} (~$${(heatmapResult.topShortCluster.estimatedUsd / 1e6).toFixed(1)}M)` : 'N/A'}
- Cluster Likuidasi Long Terbesar (bawah): ${heatmapResult.topLongCluster ? `$${heatmapResult.topLongCluster.price} (~$${(heatmapResult.topLongCluster.estimatedUsd / 1e6).toFixed(1)}M)` : 'N/A'}`
          : '';

      const fib = snapshot.fibonacci;
      const prompt = `Kamu adalah Quant Strategist & Trader Institusional untuk ${symbol} (${SYMBOL_SPECS[symbol].displayName}) timeframe ${timeframe}.
Analisa market secara profesional menggunakan probabilitas statistik, struktur pasar (HH/HL vs LH/LL), Fibonacci Retracement, dan konfluensi multi-indikator.
ATURAN KONSISTENSI KETAT: JANGAN mengubah arah prediksi hanya karena 1–3 candle terakhir naik atau turun! Pegang 1 tesis struktural yang konsisten hingga level invalidasi atau struktur pasar benar-benar patah.

Harga Real-Time (${quote.source}): Last=${quote.last}, Bid=${quote.bid}, Ask=${quote.ask}, 24j=${quote.change24hPct}%

Metrik Probabilitas Kuantitatif & Statistik:
- Skor Komposit Institusional: ${quantMetrics.compositeScore}/100
- Distribusi Probabilitas Bayesian: Bullish=${quantMetrics.bullishProb}%, Sideways=${quantMetrics.sidewaysProb}%, Bearish=${quantMetrics.bearishProb}%
- Struktur Pasar: ${quantMetrics.marketStructure}
- Z-Score (20): ${quantMetrics.zScore20} | Expected Value: +${quantMetrics.expectedValueR}R | Quarter-Kelly Risk: ${quantMetrics.kellyRiskPct}%

Auto-Fibonacci (${fib.direction}, Swing High=${roundPrice(symbol, fib.swingHigh)}, Swing Low=${roundPrice(symbol, fib.swingLow)}):
- Fib 0.382: ${roundPrice(symbol, fib.level382)} | Fib 0.500: ${roundPrice(symbol, fib.level500)} | Fib 0.618 (Golden Pocket): ${roundPrice(symbol, fib.level618)} | Fib 0.786: ${roundPrice(symbol, fib.level786)}
- Posisi Retracement Saat Ini: ${fib.currentRetracementPct}% (${quantMetrics.fibZoneLabel})

Indikator Teknikal (${timeframe}):
- EMA 20: ${snapshot.ema20.toFixed(2)} | EMA 50: ${snapshot.ema50.toFixed(2)} | EMA 200: ${snapshot.ema200.toFixed(2)}
- Bollinger Bands (20,2): Upper=${snapshot.bbUpper.toFixed(2)}, Middle=${snapshot.bbMiddle.toFixed(2)}, Lower=${snapshot.bbLower.toFixed(2)}
- RSI (14): ${snapshot.rsi14.toFixed(2)} | Stochastic: %K=${snapshot.stochK.toFixed(1)} %D=${snapshot.stochD.toFixed(1)}
- MACD (12,26,9): Line=${snapshot.macdLine.toFixed(3)}, Signal=${snapshot.macdSignal.toFixed(3)}, Hist=${snapshot.macdHistogram.toFixed(3)}
- ATR (14): ${snapshot.atr14.toFixed(2)} | Pivot PP=${snapshot.pivots.pp.toFixed(2)}, R1=${snapshot.pivots.r1.toFixed(2)}, S1=${snapshot.pivots.s1.toFixed(2)}
${liquidationContext}

Berita Terkini Terkait: ${JSON.stringify(relevantNews)}
24 Candle Terakhir: ${JSON.stringify(recentCandles)}

Instruksi wajib:
1. Tentukan 1 sinyal konsisten ("BUY", "SELL", atau "HOLD") yang selaras dengan Probabilitas Bayesian (${quantMetrics.bullishProb}% Bull vs ${quantMetrics.bearishProb}% Bear), Struktur Pasar (${quantMetrics.marketStructure}), dan Fibonacci 0.618. Jangan overreact terhadap 1 candle noise.
2. Confidence harus realistis (52–92) sesuai probabilitas dominan.
3. Berikan summary ringkas (2-3 kalimat Bahasa Indonesia) yang menjelaskan tesis institusional, zona Fibonacci, dan kondisi invalidasi strukturalnya, serta 3-4 poin technicalReasoning mengutip angka nyata (Probabilitas, Struktur, Fibonacci, Z-Score/ATR).
4. Hitung entryPrice, stopLoss berbasis struktur + ATR (di balik Fib 0.618/0.786 atau Pivot), takeProfit1, takeProfit2 (menuju Fib ext/Pivot), riskRewardRatio, dan invalidationLevel yang jelas sebagai batas pembatalan tesis.
5. Buat predictedTrajectory berisi 6 titik proyeksi harga (+1 s/d +6 candle) mengikuti drift probabilistik utama.`;

      type RawAiShape = Omit<
        AIAnalysisResult,
        'id' | 'symbol' | 'timeframe' | 'createdAt' | 'modelUsed' | 'quant' | 'ensembleAgreement' | 'ensembleVotes'
      >;

      const technicalSchema: Record<string, unknown> = {
        type: Type.OBJECT,
        properties: {
          signal: { type: Type.STRING, enum: ['BUY', 'SELL', 'HOLD'] },
          confidence: { type: Type.NUMBER },
          trendDirection: { type: Type.STRING, enum: ['BULLISH', 'BEARISH', 'SIDEWAYS'] },
          summary: { type: Type.STRING },
          technicalReasoning: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          entryPrice: { type: Type.NUMBER },
          stopLoss: { type: Type.NUMBER },
          takeProfit1: { type: Type.NUMBER },
          takeProfit2: { type: Type.NUMBER },
          riskRewardRatio: { type: Type.STRING },
          invalidationLevel: { type: Type.NUMBER },
          predictedTrajectory: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                step: { type: Type.INTEGER },
                label: { type: Type.STRING },
                price: { type: Type.NUMBER },
                upperBound: { type: Type.NUMBER },
                lowerBound: { type: Type.NUMBER },
              },
              required: ['step', 'label', 'price', 'upperBound', 'lowerBound'],
            },
          },
        },
        required: [
          'signal',
          'confidence',
          'trendDirection',
          'summary',
          'technicalReasoning',
          'entryPrice',
          'stopLoss',
          'takeProfit1',
          'takeProfit2',
          'riskRewardRatio',
          'invalidationLevel',
          'predictedTrajectory',
        ],
      };

      const sysInstruction =
        'Anda adalah analis market kuantitatif & trader institusional profesional. Kembalikan hanya JSON valid sesuai schema. Jangan pernah membalik sinyal hanya karena fluktuasi 1 candle.';

      writeSseEvent(res, 'status', {
        message: 'Menyelaraskan konsensus model struktur, momentum & Bayesian...',
      });

      const decisionInput = JSON.stringify({
        symbol,
        timeframe,
        price: snapshot.lastPrice,
        quantMetrics,
        fibZone: quantMetrics.fibZoneLabel,
        fibRetracementPct: fib.currentRetracementPct,
        indicators: {
          ema20: snapshot.ema20,
          ema50: snapshot.ema50,
          ema200: snapshot.ema200,
          rsi14: snapshot.rsi14,
          macdLine: snapshot.macdLine,
          macdSignal: snapshot.macdSignal,
          atr14: snapshot.atr14,
        },
        relevantNews,
      });

      const [hydrogenRes, flashLiteRes, decisionRes] = await Promise.allSettled([
        callJsonModelWithRetry<RawAiShape>({
          ai,
          model: 'gemini-4-hydrogen',
          prompt,
          systemInstruction: sysInstruction,
          responseSchema: technicalSchema,
        }),
        callJsonModelWithRetry<RawAiShape>({
          ai,
          model: 'gemini-3.5-flash-lite',
          prompt,
          systemInstruction: sysInstruction,
          responseSchema: technicalSchema,
        }),
        callDecisionTechnical(decisionsAi, decisionInput),
      ]);

      const llmCandidates: TechnicalLlmCandidate[] = [];
      const unavailableModels: Array<{ modelId: string; modelLabel: string; role: string; note?: string }> = [];
      let firstError: unknown = null;

      if (hydrogenRes.status === 'fulfilled') {
        llmCandidates.push({
          modelId: 'gemini-4-hydrogen',
          modelLabel: 'Struktur & Price Action',
          role: 'Analis Tren & S/R Multi-TF',
          weight: 1.35,
          ...hydrogenRes.value,
        });
      } else {
        firstError ??= hydrogenRes.reason;
        unavailableModels.push({
          modelId: 'gemini-4-hydrogen',
          modelLabel: 'Struktur & Price Action',
          role: 'Analis Tren & S/R Multi-TF',
          note: extractShortErrorNote(hydrogenRes.reason),
        });
      }

      if (flashLiteRes.status === 'fulfilled') {
        llmCandidates.push({
          modelId: 'gemini-3.5-flash-lite',
          modelLabel: 'Momentum & Volatilitas',
          role: 'Deteksi Osilator & ATR',
          weight: 1.05,
          ...flashLiteRes.value,
        });
      } else {
        firstError ??= flashLiteRes.reason;
        unavailableModels.push({
          modelId: 'gemini-3.5-flash-lite',
          modelLabel: 'Momentum & Volatilitas',
          role: 'Deteksi Osilator & ATR',
          note: extractShortErrorNote(flashLiteRes.reason),
        });
      }

      let decisionCandidate: TechnicalDecisionCandidate | null = null;
      if (decisionRes.status === 'fulfilled') {
        decisionCandidate = decisionRes.value;
      } else {
        firstError ??= decisionRes.reason;
        unavailableModels.push({
          modelId: 'gemini-decision-1',
          modelLabel: 'Kalibrasi Probabilitas',
          role: 'Klasifikasi Rejim Statistik',
          note: extractShortErrorNote(decisionRes.reason),
        });
      }

      if (llmCandidates.length === 0 && !decisionCandidate) {
        throw firstError || new Error('Seluruh modul riset gagal merespons.');
      }

      const quantCandidate = buildQuantConsistentPrediction({
        symbol,
        timeframe,
        candles,
        series,
        snapshot,
      });

      const lockEval = shouldInvalidateOrReverseThesis(prevThesis, snapshot.lastPrice, quantMetrics);
      const analysis = aggregateTechnicalEnsemble({
        symbol,
        timeframe,
        snapshot,
        quantMetrics,
        quantAnalysis: quantCandidate,
        llmCandidates,
        decisionCandidate,
        unavailableModels,
        thesisStatus: prevThesis ? lockEval.reason : 'NEW_SIGNAL',
      });

      aiAnalysisHistory.unshift(analysis);
      if (aiAnalysisHistory.length > 30) aiAnalysisHistory.pop();

      writeSseEvent(res, 'result', {
        analysis,
        history: aiAnalysisHistory,
      });
    } catch (err) {
      writeSseEvent(res, 'error', { error: formatApiError(err) });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });

  return app;
}
