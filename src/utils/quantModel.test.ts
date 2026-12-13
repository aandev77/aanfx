import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../types/trading.js';
import { computeIndicatorSeries, computeTechnicalSnapshot } from './indicators.js';
import {
  buildQuantConsistentPrediction,
  calculateFibonacci,
  computeQuantProbabilityMetrics,
  detectMarketStructure,
} from './quantModel.js';

function buildStructuredUptrend(count = 120): Candle[] {
  const out: Candle[] = [];
  const baseTime = 1760000000;
  let price = 3500;
  for (let i = 0; i < count; i++) {
    // Smooth macro uptrend with periodic pullbacks (creates clear HH/HL structure)
    const swing = Math.sin(i * 0.35) * 6;
    const open = price;
    const close = 3500 + i * 2.2 + swing;
    const high = Math.max(open, close) + 3.5;
    const low = Math.min(open, close) - 3.0;
    out.push({
      time: baseTime + i * 3600,
      open,
      high,
      low,
      close,
      volume: 1200 + i * 8,
    });
    price = close;
  }
  return out;
}

test('calculateFibonacci computes exact upswing retracements and Golden Pocket detection', () => {
  const candles: Candle[] = [
    { time: 1, open: 100, high: 102, low: 100, close: 101, volume: 10 },
    { time: 2, open: 101, high: 200, low: 101, close: 198, volume: 20 },
    // Pullback to ~61.8% retracement from 200 -> 100 => 138.2
    { time: 3, open: 198, high: 198, low: 137, close: 138.2, volume: 15 },
  ];
  const fib = calculateFibonacci(candles, 50);
  assert.equal(fib.direction, 'UPSWING');
  assert.equal(fib.swingHigh, 200);
  assert.equal(fib.swingLow, 100);
  assert.ok(Math.abs(fib.level382 - 161.8) < 0.01);
  assert.ok(Math.abs(fib.level500 - 150) < 0.01);
  assert.ok(Math.abs(fib.level618 - 138.2) < 0.01);
  assert.equal(fib.inGoldenPocket, true);
});

test('detectMarketStructure identifies UPTREND_HH_HL on higher highs and higher lows', () => {
  const candles = buildStructuredUptrend(100);
  const structure = detectMarketStructure(candles, 3700, 3660);
  assert.equal(structure, 'UPTREND_HH_HL');
});

test('computeQuantProbabilityMetrics produces calibrated probabilities summing to 100', () => {
  const candles = buildStructuredUptrend(220);
  const series = computeIndicatorSeries(candles);
  const snap = computeTechnicalSnapshot('XAUUSD', 'H1', candles, series);
  const quant = computeQuantProbabilityMetrics(candles, series, snap);

  assert.equal(quant.bullishProb + quant.bearishProb + quant.sidewaysProb, 100);
  assert.ok(quant.bullishProb > quant.bearishProb);
  assert.ok(quant.kellyRiskPct >= 0.25 && quant.kellyRiskPct <= 2.0);
});

test('buildQuantConsistentPrediction keeps thesis locked across single pullback candle until invalidation', () => {
  const candles = buildStructuredUptrend(220);
  const series1 = computeIndicatorSeries(candles);
  const snap1 = computeTechnicalSnapshot('XAUUSD', 'H1', candles, series1);
  const initialThesis = buildQuantConsistentPrediction({
    symbol: 'XAUUSD',
    timeframe: 'H1',
    candles,
    series: series1,
    snapshot: snap1,
  });

  assert.equal(initialThesis.signal, 'BUY');
  assert.ok(initialThesis.invalidationLevel < initialThesis.entryPrice);

  // Append one sharp red candle that stays ABOVE invalidationLevel -> MUST stay locked BUY
  const last = candles[candles.length - 1];
  const pullbackCandles = [
    ...candles,
    {
      time: last.time + 3600,
      open: last.close,
      high: last.close,
      low: initialThesis.invalidationLevel + 1.5,
      close: Math.max(initialThesis.invalidationLevel + 2.0, last.close - 4.0),
      volume: 1500,
    },
  ];
  const series2 = computeIndicatorSeries(pullbackCandles);
  const snap2 = computeTechnicalSnapshot('XAUUSD', 'H1', pullbackCandles, series2);
  const afterPullback = buildQuantConsistentPrediction({
    symbol: 'XAUUSD',
    timeframe: 'H1',
    candles: pullbackCandles,
    series: series2,
    snapshot: snap2,
    previousThesis: initialThesis,
  });

  assert.equal(afterPullback.signal, 'BUY');
  assert.equal(afterPullback.quant?.thesisStatus, 'LOCKED_ACTIVE');
  assert.equal(afterPullback.entryPrice, initialThesis.entryPrice);

  // Drop price BELOW invalidationLevel -> thesis MUST automatically unlock & re-evaluate
  const breakdownCandles = [
    ...candles,
    {
      time: last.time + 3600,
      open: last.close,
      high: last.close,
      low: initialThesis.invalidationLevel - 8,
      close: initialThesis.invalidationLevel - 5,
      volume: 3000,
    },
  ];
  const series3 = computeIndicatorSeries(breakdownCandles);
  const snap3 = computeTechnicalSnapshot('XAUUSD', 'H1', breakdownCandles, series3);
  const afterBreakdown = buildQuantConsistentPrediction({
    symbol: 'XAUUSD',
    timeframe: 'H1',
    candles: breakdownCandles,
    series: series3,
    snapshot: snap3,
    previousThesis: initialThesis,
  });

  assert.equal(afterBreakdown.quant?.thesisStatus, 'REVERSED_ON_INVALIDATION');
});
