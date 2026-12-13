import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateFundamentalEnsemble,
  aggregateTechnicalEnsemble,
  enforceRiskGeometry,
  weightedMedian,
  type FundamentalLlmCandidate,
  type TechnicalLlmCandidate,
} from './aiEnsemble.js';
import type { AIAnalysisResult, QuantProbabilityMetrics, TechnicalSnapshot } from '../types/trading.js';

const MOCK_SNAPSHOT: TechnicalSnapshot = {
  symbol: 'XAUUSD',
  timeframe: 'H1',
  lastPrice: 2650,
  ema20: 2645,
  ema50: 2635,
  ema200: 2610,
  sma20: 2642,
  bbUpper: 2665,
  bbMiddle: 2642,
  bbLower: 2619,
  bbWidthPct: 1.74,
  rsi14: 61,
  macdLine: 4.5,
  macdSignal: 3.1,
  macdHistogram: 1.4,
  stochK: 70,
  stochD: 65,
  atr14: 10,
  pivots: { pp: 2645, r1: 2665, r2: 2680, s1: 2630, s2: 2610 },
  fibonacci: {
    direction: 'UPSWING',
    swingHigh: 2670,
    swingLow: 2610,
    level236: 2655.84,
    level382: 2647.08,
    level500: 2640,
    level618: 2632.92,
    level650: 2631,
    level786: 2622.84,
    ext1272: 2686.32,
    ext1618: 2707.08,
    currentRetracementPct: 33.3,
    inGoldenPocket: false,
  },
  bias: 'BUY',
  buySignals: 6,
  sellSignals: 1,
  neutralSignals: 2,
};

const MOCK_QUANT_METRICS: QuantProbabilityMetrics = {
  compositeScore: 42,
  bullishProb: 68,
  bearishProb: 18,
  sidewaysProb: 14,
  marketStructure: 'UPTREND_HH_HL',
  zScore20: 0.7,
  expectedValueR: 0.9,
  kellyRiskPct: 1.25,
  fibZoneLabel: 'Retracement Dangkal (0.236–0.382)',
  thesisStatus: 'NEW_SIGNAL',
};

const MOCK_QUANT_ANALYSIS: AIAnalysisResult = {
  id: 'quant-1',
  symbol: 'XAUUSD',
  timeframe: 'H1',
  createdAt: Date.now(),
  signal: 'BUY',
  confidence: 68,
  trendDirection: 'BULLISH',
  summary: 'Quant engine bullish.',
  technicalReasoning: ['Probabilitas Bullish 68%.'],
  entryPrice: 2650,
  stopLoss: 2634,
  takeProfit1: 2676,
  takeProfit2: 2692,
  riskRewardRatio: '1:1.6',
  invalidationLevel: 2630.5,
  predictedTrajectory: [1, 2, 3, 4, 5, 6].map((step) => ({
    step,
    label: `+${step} Candle`,
    price: 2650 + step * 3,
    upperBound: 2655 + step * 4,
    lowerBound: 2645 + step * 2,
  })),
  modelUsed: 'Quant-Bayesian Engine',
  quant: MOCK_QUANT_METRICS,
};

test('weightedMedian resists extreme price outliers', () => {
  const result = weightedMedian([
    { value: 2650, weight: 1.35 },
    { value: 2652, weight: 1.0 },
    { value: 99999, weight: 0.5 }, // extreme bad outlier
  ]);
  assert.equal(result, 2652);
});

test('enforceRiskGeometry orders BUY SL/TP/invalidation monotonically', () => {
  const g = enforceRiskGeometry({
    symbol: 'XAUUSD',
    signal: 'BUY',
    lastPrice: 2650,
    atr: 10,
    entryPrice: 2650,
    stopLoss: 2660, // inverted stop should be fixed
    takeProfit1: 2640, // inverted tp1 should be fixed
    takeProfit2: 2645,
    invalidationLevel: 2655,
  });
  assert.ok(g.invalidationLevel <= g.stopLoss);
  assert.ok(g.stopLoss < g.entryPrice);
  assert.ok(g.entryPrice < g.takeProfit1);
  assert.ok(g.takeProfit1 < g.takeProfit2);
});

test('aggregateTechnicalEnsemble combines Gemini Hydrogen, Flash Lite, Decision 1, and Quant into unified BUY verdict', () => {
  const llmCandidates: TechnicalLlmCandidate[] = [
    {
      modelId: 'gemini-4-hydrogen',
      modelLabel: 'Gemini 4 Hydrogen',
      role: 'Deep Reasoning Strategist',
      weight: 1.35,
      signal: 'BUY',
      confidence: 78,
      trendDirection: 'BULLISH',
      summary: 'Struktur HH/HL menopang kelanjutan bullish XAUUSD menuju area ekstensi.',
      technicalReasoning: ['Struktur HH/HL valid di atas EMA50.'],
      entryPrice: 2649.5,
      stopLoss: 2633.0,
      takeProfit1: 2678.0,
      takeProfit2: 2696.0,
      riskRewardRatio: '1:1.7',
      invalidationLevel: 2628.0,
      predictedTrajectory: [1, 2, 3, 4, 5, 6].map((step) => ({
        step,
        label: `+${step} Candle`,
        price: 2650 + step * 4,
        upperBound: 2656 + step * 5,
        lowerBound: 2644 + step * 3,
      })),
    },
    {
      modelId: 'gemini-3.5-flash-lite',
      modelLabel: 'Gemini 3.5 Flash Lite',
      role: 'Momentum & Eksekusi Cepat',
      weight: 1.0,
      signal: 'BUY',
      confidence: 74,
      trendDirection: 'BULLISH',
      summary: 'Momentum MACD positif mendukung pullback sehat.',
      technicalReasoning: ['MACD di atas signal line.'],
      entryPrice: 2650.5,
      stopLoss: 2635.0,
      takeProfit1: 2674.0,
      takeProfit2: 2690.0,
      riskRewardRatio: '1:1.5',
      invalidationLevel: 2631.0,
      predictedTrajectory: [1, 2, 3, 4, 5, 6].map((step) => ({
        step,
        label: `+${step} Candle`,
        price: 2650 + step * 3.5,
        upperBound: 2655 + step * 4,
        lowerBound: 2645 + step * 2.5,
      })),
    },
  ];

  const unified = aggregateTechnicalEnsemble({
    symbol: 'XAUUSD',
    timeframe: 'H1',
    snapshot: MOCK_SNAPSHOT,
    quantMetrics: MOCK_QUANT_METRICS,
    quantAnalysis: MOCK_QUANT_ANALYSIS,
    llmCandidates,
    decisionCandidate: {
      modelId: 'gemini-decision-1',
      modelLabel: 'Gemini Decision 1',
      role: 'Klasifikasi Probabilitas',
      weight: 1.15,
      signal: 'BUY',
      trendDirection: 'BULLISH',
      confidence: 81,
    },
    thesisStatus: 'NEW_SIGNAL',
  });

  assert.equal(unified.signal, 'BUY');
  assert.equal(unified.trendDirection, 'BULLISH');
  assert.equal(unified.ensembleAgreement, '4/4 Model Sepakat BUY');
  assert.equal(unified.ensembleVotes?.length, 4);
  assert.ok(unified.confidence >= 74 && unified.confidence <= 95);
  assert.equal(unified.predictedTrajectory.length, 6);
  assert.ok(unified.stopLoss < unified.entryPrice && unified.entryPrice < unified.takeProfit1);
});

test('aggregateFundamentalEnsemble computes weighted consensus across LLM + Decision 1', () => {
  const candidates: FundamentalLlmCandidate[] = [
    {
      modelId: 'gemini-4-hydrogen',
      modelLabel: 'Gemini 4 Hydrogen',
      role: 'Makro & Geopolitik',
      weight: 1.35,
      macroRegime: 'RISK_ON',
      usdOutlook: 'BEARISH_USD',
      xauusdImpact: 'BULLISH',
      btcusdImpact: 'BULLISH',
      confidence: 80,
      executiveSummary: 'Ekspektasi pemangkasan suku bunga melemahkan DXY dan menopang BTC serta Emas.',
      usdDrivers: ['DXY melemah pasca data inflasi melandai.'],
      btcDrivers: ['Arus masuk ETF spot BTC meningkat.'],
      keyCatalysts: [
        {
          headline: 'CPI AS lebih rendah dari proyeksi',
          affectedAsset: 'USD / XAUUSD / BTCUSD',
          sentiment: 'BULLISH',
          note: 'Memperkuat peluang pelonggaran The Fed.',
        },
      ],
    },
    {
      modelId: 'gemini-3.5-flash-lite',
      modelLabel: 'Gemini 3.5 Flash Lite',
      role: 'Sentimen Berita Cepat',
      weight: 1.0,
      macroRegime: 'RISK_ON',
      usdOutlook: 'BEARISH_USD',
      xauusdImpact: 'BULLISH',
      btcusdImpact: 'BULLISH',
      confidence: 75,
      executiveSummary: 'Sentimen pasar condong risk-on dengan arus beli pada aset lindung nilai dan kripto.',
      usdDrivers: ['Yield US10Y terkoreksi.'],
      btcDrivers: ['Likuiditas institusional menguat.'],
      keyCatalysts: [
        {
          headline: 'CPI AS lebih rendah dari proyeksi',
          affectedAsset: 'USD / XAUUSD',
          sentiment: 'BULLISH',
          note: 'Katalis utama pelemahan USD.',
        },
      ],
    },
  ];

  const unified = aggregateFundamentalEnsemble({
    llmCandidates: candidates,
    decisionCandidate: {
      modelId: 'gemini-decision-1',
      modelLabel: 'Gemini Decision 1',
      role: 'Klasifikasi Rejim Makro',
      weight: 1.15,
      macroRegime: 'RISK_ON',
      usdOutlook: 'BEARISH_USD',
      xauusdImpact: 'BULLISH',
      btcusdImpact: 'BULLISH',
      confidence: 82,
    },
  });

  assert.equal(unified.macroRegime, 'RISK_ON');
  assert.equal(unified.usdOutlook, 'BEARISH_USD');
  assert.equal(unified.xauusdImpact, 'BULLISH');
  assert.equal(unified.btcusdImpact, 'BULLISH');
  assert.equal(unified.ensembleVotes?.length, 3);
  assert.equal(unified.keyCatalysts.length, 1); // deduplicated headline
  assert.ok(unified.ensembleAgreement?.includes('3/3 Model Sepakat RISK_ON'));
});
