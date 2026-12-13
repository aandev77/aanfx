export type SymbolCode = 'XAUUSD' | 'BTCUSD';
export type Timeframe = 'M1' | 'M5' | 'M15' | 'H1' | 'H4' | 'D1';

export interface Candle {
  time: number; // Unix timestamp in seconds (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TickerQuote {
  symbol: SymbolCode;
  bid: number;
  ask: number;
  last: number;
  spreadPoints: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  updatedAt: number;
  source: string;
  referenceFuturesPrice?: number | null;
}

export interface IndicatorSeries {
  ema20: (number | null)[];
  ema50: (number | null)[];
  ema200: (number | null)[];
  sma20: (number | null)[];
  bbUpper: (number | null)[];
  bbMiddle: (number | null)[];
  bbLower: (number | null)[];
  rsi14: (number | null)[];
  macdLine: (number | null)[];
  macdSignal: (number | null)[];
  macdHistogram: (number | null)[];
  stochK: (number | null)[];
  stochD: (number | null)[];
  atr14: (number | null)[];
}

export type TechnicalBias = 'STRONG_BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL';

export interface FibonacciLevels {
  direction: 'UPSWING' | 'DOWNSWING';
  swingHigh: number;
  swingLow: number;
  level236: number;
  level382: number;
  level500: number;
  level618: number;
  level650: number;
  level786: number;
  ext1272: number;
  ext1618: number;
  currentRetracementPct: number;
  inGoldenPocket: boolean;
}

export interface QuantProbabilityMetrics {
  compositeScore: number;
  bullishProb: number;
  bearishProb: number;
  sidewaysProb: number;
  marketStructure: 'UPTREND_HH_HL' | 'DOWNTREND_LH_LL' | 'RANGE_CONSOLIDATION';
  zScore20: number;
  expectedValueR: number;
  kellyRiskPct: number;
  fibZoneLabel: string;
  thesisStatus: 'LOCKED_ACTIVE' | 'NEW_SIGNAL' | 'REVERSED_ON_INVALIDATION';
}

export interface TechnicalSnapshot {
  symbol: SymbolCode;
  timeframe: Timeframe;
  lastPrice: number;
  ema20: number;
  ema50: number;
  ema200: number;
  sma20: number;
  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  bbWidthPct: number;
  rsi14: number;
  macdLine: number;
  macdSignal: number;
  macdHistogram: number;
  stochK: number;
  stochD: number;
  atr14: number;
  pivots: {
    pp: number;
    r1: number;
    r2: number;
    s1: number;
    s2: number;
  };
  fibonacci: FibonacciLevels;
  bias: TechnicalBias;
  buySignals: number;
  sellSignals: number;
  neutralSignals: number;
}

export interface ForecastPoint {
  step: number;
  label: string;
  price: number;
  upperBound: number;
  lowerBound: number;
}

export interface EnsembleModelVote {
  modelId: string;
  modelLabel: string;
  role: string;
  status: 'OK' | 'UNAVAILABLE';
  signal: 'BUY' | 'SELL' | 'HOLD';
  trendDirection: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  confidence: number;
  weight: number;
  note?: string;
}

export interface FundamentalEnsembleVote {
  modelId: string;
  modelLabel: string;
  role: string;
  status: 'OK' | 'UNAVAILABLE';
  macroRegime: 'RISK_ON' | 'RISK_OFF' | 'MIXED';
  usdOutlook: 'BULLISH_USD' | 'BEARISH_USD' | 'NEUTRAL';
  xauusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  btcusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number;
  weight: number;
  note?: string;
}

export interface AIAnalysisResult {
  id: string;
  symbol: SymbolCode;
  timeframe: Timeframe;
  createdAt: number;
  signal: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  trendDirection: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  summary: string;
  technicalReasoning: string[];
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  riskRewardRatio: string;
  invalidationLevel: number;
  predictedTrajectory: ForecastPoint[];
  modelUsed: string;
  ensembleAgreement?: string;
  ensembleVotes?: EnsembleModelVote[];
  quant?: QuantProbabilityMetrics;
}

export interface LiquidationCluster {
  price: number;
  side: 'SHORT_LIQ' | 'LONG_LIQ';
  estimatedUsd: number;
  intensity: number; // 0 to 1
}

export interface LiquidationHeatmapData {
  symbol: 'BTCUSDT';
  interval: '15m' | '1h' | '4h';
  updatedAt: number;
  markPrice: number;
  indexPrice: number;
  fundingRatePct: number;
  openInterestBtc: number;
  openInterestUsd: number;
  longRatioPct: number;
  shortRatioPct: number;
  minPrice: number;
  maxPrice: number;
  priceStep: number;
  candles: Candle[];
  priceLevels: number[];
  /** matrix[timeIdx][priceIdx] intensity 0..1 */
  grid: number[][];
  /** Cumulative estimated liquidation USD per price level */
  cumulativeUsdByLevel: number[];
  topShortCluster: LiquidationCluster | null;
  topLongCluster: LiquidationCluster | null;
  source: string;
}

export type NewsCategory = 'BTC' | 'USD' | 'BOTH';

export interface NewsItem {
  id: string;
  title: string;
  link: string;
  source: string;
  publishedAt: number;
  category: NewsCategory;
  isHighImpact: boolean;
  matchedKeywords: string[];
}

export interface FundamentalAnalysisResult {
  id: string;
  createdAt: number;
  modelUsed: string;
  ensembleAgreement?: string;
  ensembleVotes?: FundamentalEnsembleVote[];
  macroRegime: 'RISK_ON' | 'RISK_OFF' | 'MIXED';
  usdOutlook: 'BULLISH_USD' | 'BEARISH_USD' | 'NEUTRAL';
  xauusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  btcusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number;
  executiveSummary: string;
  usdDrivers: string[];
  btcDrivers: string[];
  keyCatalysts: {
    headline: string;
    affectedAsset: string;
    sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    note: string;
  }[];
}
