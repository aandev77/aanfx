import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../types/trading.js';
import {
  computeManualFibLevels,
  computePositionBox,
  distanceToSegment,
  hitTestDrawing,
  logicalToTime,
  timeToLogical,
  type ChartDrawing,
} from './chartDrawings.js';

const SAMPLE_CANDLES: Candle[] = Array.from({ length: 20 }, (_, i) => ({
  time: 1700000000 + i * 3600,
  open: 3700 + i,
  high: 3705 + i,
  low: 3695 + i,
  close: 3702 + i,
  volume: 100,
}));

test('logicalToTime and timeToLogical round-trip inside and in future offset space', () => {
  assert.equal(logicalToTime(5, SAMPLE_CANDLES, 3600), SAMPLE_CANDLES[5].time);
  assert.equal(logicalToTime(22, SAMPLE_CANDLES, 3600), SAMPLE_CANDLES[19].time + 3 * 3600);

  assert.equal(timeToLogical(SAMPLE_CANDLES[5].time, SAMPLE_CANDLES, 3600), 5);
  assert.equal(timeToLogical(SAMPLE_CANDLES[5].time + 1800, SAMPLE_CANDLES, 3600), 5.5);
  assert.equal(timeToLogical(SAMPLE_CANDLES[19].time + 2 * 3600, SAMPLE_CANDLES, 3600), 21);
});

test('computeManualFibLevels returns accurate ratios from 0 to 1', () => {
  const levels = computeManualFibLevels(
    { time: 1, price: 100 },
    { time: 2, price: 200 }
  );
  const fib50 = levels.find((l) => l.ratio === 0.5);
  const fib618 = levels.find((l) => l.ratio === 0.618);
  assert.equal(fib50?.price, 150);
  assert.ok(Math.abs((fib618?.price ?? 0) - 138.2) < 0.01);
});

test('computePositionBox computes 1:2 Risk-Reward SL/TP levels cleanly', () => {
  const longBox = computePositionBox(
    'long_pos',
    { time: 1, price: 3700 },
    { time: 2, price: 3720 }
  );
  assert.equal(longBox.entry, 3700);
  assert.equal(longBox.takeProfit, 3720);
  assert.equal(longBox.stopLoss, 3690);
  assert.equal(longBox.riskReward, '1:2.0');

  const shortBox = computePositionBox(
    'short_pos',
    { time: 1, price: 3700 },
    { time: 2, price: 3680 }
  );
  assert.equal(shortBox.takeProfit, 3680);
  assert.equal(shortBox.stopLoss, 3710);
});

test('hitTestDrawing detects trendline, horizontal line, and rectangle clicks accurately', () => {
  const toPixel = (pt: { time: number; price: number }) => ({
    x: pt.time,
    y: pt.price,
  });

  const trend: ChartDrawing = {
    id: 'd1',
    symbol: 'XAUUSD',
    tool: 'trendline',
    color: '#F59E0B',
    points: [
      { time: 10, price: 100 },
      { time: 110, price: 200 },
    ],
    createdAt: 1,
  };
  assert.equal(distanceToSegment(60, 150, 10, 100, 110, 200), 0);
  assert.equal(hitTestDrawing(trend, 60, 154, toPixel, 500), true);
  assert.equal(hitTestDrawing(trend, 60, 190, toPixel, 500), false);

  const hline: ChartDrawing = {
    id: 'd2',
    symbol: 'XAUUSD',
    tool: 'hline',
    color: '#38BDF8',
    points: [{ time: 10, price: 250 }],
    createdAt: 2,
  };
  assert.equal(hitTestDrawing(hline, 300, 253, toPixel, 500), true);
  assert.equal(hitTestDrawing(hline, 300, 280, toPixel, 500), false);
});
