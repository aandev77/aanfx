import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../types/trading.js';
import {
  calculateATR,
  calculateBollingerBands,
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  computeTechnicalSnapshot,
} from './indicators.js';

function generateUptrendCandles(count: number, start = 2600, step = 1.5): Candle[] {
  const candles: Candle[] = [];
  let price = start;
  const baseTime = 1760000000;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.4) * 2.0;
    const open = price;
    const close = price + step + wave * 0.25;
    const high = Math.max(open, close) + 2.0;
    const low = Math.min(open, close) - 1.5;
    candles.push({
      time: baseTime + i * 3600,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 10,
    });
    price = close;
  }
  return candles;
}

test('calculateSMA computes exact moving averages', () => {
  const sma = calculateSMA([10, 20, 30, 40, 50], 3);
  assert.deepEqual(sma, [null, null, 20, 30, 40]);
});

test('calculateEMA seeds with SMA and reacts smoothly to trends', () => {
  const ema = calculateEMA([10, 11, 12, 13, 14, 15], 3);
  assert.equal(ema[0], null);
  assert.equal(ema[1], null);
  assert.equal(ema[2], 11);
  assert.ok((ema[5] ?? 0) > (ema[4] ?? 0));
});

test('calculateBollingerBands keeps upper > middle > lower', () => {
  const closes = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i) * 4 + i * 0.5);
  const bb = calculateBollingerBands(closes, 20, 2);
  const lastUpper = bb.upper[29]!;
  const lastMiddle = bb.middle[29]!;
  const lastLower = bb.lower[29]!;
  assert.ok(lastUpper > lastMiddle);
  assert.ok(lastMiddle > lastLower);
});

test('calculateRSI stays bounded within [0, 100] and reflects strong uptrend', () => {
  const up = Array.from({ length: 40 }, (_, i) => 2500 + i * 3.5);
  const rsi = calculateRSI(up, 14);
  const lastRsi = rsi[39]!;
  assert.ok(lastRsi >= 70 && lastRsi <= 100);
});

test('calculateMACD produces non-null histogram after slow + signal warmup', () => {
  const candles = generateUptrendCandles(60);
  const closes = candles.map((c) => c.close);
  const macd = calculateMACD(closes, 12, 26, 9);
  assert.equal(macd.macdLine[24], null);
  assert.notEqual(macd.macdLine[25], null);
  assert.notEqual(macd.histogram[59], null);
});

test('calculateATR returns positive volatility measurement', () => {
  const candles = generateUptrendCandles(40);
  const atr = calculateATR(candles, 14);
  assert.ok((atr[39] ?? 0) > 0);
});

test('computeTechnicalSnapshot detects bullish bias on steady uptrend', () => {
  const candles = generateUptrendCandles(220, 2500, 0.8).map((c, idx) => ({
    ...c,
    close: 2500 + idx * 0.8 + (idx === 219 ? 2.5 : 0),
    high: 2500 + idx * 0.8 + (idx === 219 ? 3.2 : 1.5),
  }));
  const snap = computeTechnicalSnapshot('XAUUSD', 'H1', candles);
  assert.equal(snap.symbol, 'XAUUSD');
  assert.ok(snap.ema20 > snap.ema50);
  assert.ok(snap.ema50 > snap.ema200);
  assert.ok(snap.buySignals > snap.sellSignals);
  assert.ok(snap.bias === 'BUY' || snap.bias === 'STRONG_BUY');
  assert.ok(snap.pivots.r1 > snap.pivots.pp);
  assert.ok(snap.pivots.s1 < snap.pivots.pp);
});
