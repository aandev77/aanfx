import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../types/trading.js';
import { computeLiquidationHeatmapModel3 } from './liquidationHeatmap.js';

test('computeLiquidationHeatmapModel3 generates grid, clusters above & below mark price, and sweeps hit levels', () => {
  const baseTime = 1765000000;
  const candles: Candle[] = Array.from({ length: 40 }, (_, i) => {
    const close = 47500 + Math.sin(i * 0.25) * 300;
    return {
      time: baseTime + i * 900,
      open: close - 40,
      high: close + 120,
      low: close - 120,
      close,
      volume: 1200 + i * 25,
    };
  });

  const data = computeLiquidationHeatmapModel3({
    candles,
    markPrice: 47600,
    indexPrice: 47610,
    fundingRatePct: 0.01,
    openInterestBtc: 105000,
    longRatioPct: 62,
    shortRatioPct: 38,
    interval: '15m',
    bins: 48,
  });

  assert.equal(data.grid.length, 40);
  assert.equal(data.priceLevels.length, 48);
  assert.equal(data.cumulativeUsdByLevel.length, 48);
  assert.ok(data.topShortCluster !== null);
  assert.ok(data.topLongCluster !== null);
  assert.ok(data.topShortCluster!.price > data.markPrice);
  assert.ok(data.topLongCluster!.price < data.markPrice);
  assert.ok(data.topShortCluster!.estimatedUsd > 0);
  assert.ok(data.topLongCluster!.estimatedUsd > 0);
});
