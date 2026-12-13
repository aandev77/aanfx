import type {
  Candle,
  LiquidationCluster,
  LiquidationHeatmapData,
} from '../types/trading.js';

const LEVERAGE_TIERS = [
  { leverage: 100, weight: 0.22 },
  { leverage: 50, weight: 0.30 },
  { leverage: 25, weight: 0.28 },
  { leverage: 10, weight: 0.20 },
];

export function computeLiquidationHeatmapModel3(params: {
  candles: Candle[];
  markPrice: number;
  indexPrice: number;
  fundingRatePct: number;
  openInterestBtc: number;
  longRatioPct: number;
  shortRatioPct: number;
  interval: '15m' | '1h' | '4h';
  orderbookBids?: [string, string][];
  orderbookAsks?: [string, string][];
  bins?: number;
}): LiquidationHeatmapData {
  const {
    candles,
    markPrice,
    indexPrice,
    fundingRatePct,
    openInterestBtc,
    longRatioPct,
    shortRatioPct,
    interval,
    orderbookBids = [],
    orderbookAsks = [],
    bins = 64,
  } = params;

  const sliced = candles.slice(-96);
  let low = markPrice * 0.94;
  let high = markPrice * 1.06;

  if (sliced.length > 0) {
    low = Infinity;
    high = -Infinity;
    for (const c of sliced) {
      if (c.low < low) low = c.low;
      if (c.high > high) high = c.high;
    }
    // Expand range to accommodate 10x-100x liquidation projections around current price
    const span = Math.max(markPrice * 0.04, high - low);
    low = Math.min(low, markPrice - span * 0.65);
    high = Math.max(high, markPrice + span * 0.65);
  }

  const priceStep = Math.max(10, (high - low) / bins);
  const priceLevels: number[] = Array.from({ length: bins }, (_, i) =>
    Math.round(low + (i + 0.5) * priceStep)
  );

  // Accumulate liquidation leverage across time like CoinGlass Model 3:
  // Longs liquidate below entry: entry * (1 - 1/lev + 0.004)
  // Shorts liquidate above entry: entry * (1 + 1/lev - 0.004)
  // Liquidation pools persist until price sweeps through them!
  const activePoolUsd = new Array<number>(bins).fill(0);
  const rawGrid: number[][] = [];
  const openInterestUsd = openInterestBtc * markPrice;
  const longShare = Math.max(0.2, Math.min(0.8, longRatioPct / 100));
  const shortShare = Math.max(0.2, Math.min(0.8, shortRatioPct / 100));

  let totalVol = 0;
  for (const c of sliced) totalVol += c.volume;
  const avgVol = sliced.length > 0 ? totalVol / sliced.length : 1;

  for (let t = 0; t < sliced.length; t++) {
    const c = sliced[t];
    const typical = (c.high + c.low + c.close) / 3;
    const volWeight = avgVol > 0 ? Math.min(3.5, c.volume / avgVol) : 1;
    const baseNotional = (openInterestUsd * 0.028 * volWeight) / Math.max(1, sliced.length * 0.35);

    // 1. Decay/sweep any price bins hit by this candle's high/low wick
    for (let b = 0; b < bins; b++) {
      const lvl = priceLevels[b];
      if (lvl >= c.low && lvl <= c.high) {
        activePoolUsd[b] *= 0.12; // Swept/liquidated!
      } else {
        activePoolUsd[b] *= 0.988; // Slight natural position close decay
      }
    }

    // 2. Project new leveraged positions opened on this candle
    for (const tier of LEVERAGE_TIERS) {
      const maintMargin = 0.004;
      const longLiqPrice = typical * (1 - 1 / tier.leverage + maintMargin);
      const shortLiqPrice = typical * (1 + 1 / tier.leverage - maintMargin);

      const longBin = Math.floor((longLiqPrice - low) / priceStep);
      const shortBin = Math.floor((shortLiqPrice - low) / priceStep);

      const longUsd = baseNotional * tier.weight * longShare;
      const shortUsd = baseNotional * tier.weight * shortShare;

      if (longBin >= 0 && longBin < bins) {
        activePoolUsd[longBin] += longUsd;
        if (longBin - 1 >= 0) activePoolUsd[longBin - 1] += longUsd * 0.35;
        if (longBin + 1 < bins) activePoolUsd[longBin + 1] += longUsd * 0.35;
      }
      if (shortBin >= 0 && shortBin < bins) {
        activePoolUsd[shortBin] += shortUsd;
        if (shortBin - 1 >= 0) activePoolUsd[shortBin - 1] += shortUsd * 0.35;
        if (shortBin + 1 < bins) activePoolUsd[shortBin + 1] += shortUsd * 0.35;
      }
    }

    rawGrid.push([...activePoolUsd]);
  }

  // Blend real live futures orderbook resting liquidity walls into latest snapshot
  const latestPool = [...activePoolUsd];
  for (const [pStr, qStr] of orderbookBids) {
    const p = Number(pStr);
    const q = Number(qStr);
    const bin = Math.floor((p - low) / priceStep);
    if (bin >= 0 && bin < bins && Number.isFinite(q)) {
      latestPool[bin] += p * q * 0.4;
    }
  }
  for (const [pStr, qStr] of orderbookAsks) {
    const p = Number(pStr);
    const q = Number(qStr);
    const bin = Math.floor((p - low) / priceStep);
    if (bin >= 0 && bin < bins && Number.isFinite(q)) {
      latestPool[bin] += p * q * 0.4;
    }
  }

  let maxCellUsd = 1;
  for (const col of rawGrid) {
    for (const val of col) {
      if (val > maxCellUsd) maxCellUsd = val;
    }
  }

  const grid = rawGrid.map((col) =>
    col.map((val) => Number(Math.min(1, Math.pow(val / maxCellUsd, 0.72)).toFixed(3)))
  );

  let maxCum = 1;
  for (const val of latestPool) {
    if (val > maxCum) maxCum = val;
  }

  let topShortCluster: LiquidationCluster | null = null;
  let topLongCluster: LiquidationCluster | null = null;

  for (let b = 0; b < bins; b++) {
    const lvl = priceLevels[b];
    const usd = latestPool[b];
    if (lvl > markPrice * 1.001) {
      if (!topShortCluster || usd > topShortCluster.estimatedUsd) {
        topShortCluster = {
          price: lvl,
          side: 'SHORT_LIQ',
          estimatedUsd: Math.round(usd),
          intensity: Number((usd / maxCum).toFixed(2)),
        };
      }
    } else if (lvl < markPrice * 0.999) {
      if (!topLongCluster || usd > topLongCluster.estimatedUsd) {
        topLongCluster = {
          price: lvl,
          side: 'LONG_LIQ',
          estimatedUsd: Math.round(usd),
          intensity: Number((usd / maxCum).toFixed(2)),
        };
      }
    }
  }

  return {
    symbol: 'BTCUSDT',
    interval,
    updatedAt: Date.now(),
    markPrice,
    indexPrice,
    fundingRatePct,
    openInterestBtc,
    openInterestUsd,
    longRatioPct,
    shortRatioPct,
    minPrice: low,
    maxPrice: high,
    priceStep,
    candles: sliced,
    priceLevels,
    grid,
    cumulativeUsdByLevel: latestPool.map((v) => Math.round(v)),
    topShortCluster,
    topLongCluster,
    source: 'Binance Futures Open Interest & Orderbook (Model-3 Calibration)',
  };
}
