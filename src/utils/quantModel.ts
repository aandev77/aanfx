import type {
  AIAnalysisResult,
  Candle,
  FibonacciLevels,
  ForecastPoint,
  IndicatorSeries,
  QuantProbabilityMetrics,
  SymbolCode,
  TechnicalSnapshot,
  Timeframe,
} from '../types/trading.js';
import { roundPrice } from './marketFormat.js';

export function calculateFibonacci(candles: Candle[], lookback = 96): FibonacciLevels {
  const slice = candles.slice(-lookback);
  if (slice.length === 0) {
    return {
      direction: 'UPSWING',
      swingHigh: 0,
      swingLow: 0,
      level236: 0,
      level382: 0,
      level500: 0,
      level618: 0,
      level650: 0,
      level786: 0,
      ext1272: 0,
      ext1618: 0,
      currentRetracementPct: 0,
      inGoldenPocket: false,
    };
  }

  let swingHigh = -Infinity;
  let swingLow = Infinity;
  let highIdx = 0;
  let lowIdx = 0;

  for (let i = 0; i < slice.length; i++) {
    if (slice[i].high >= swingHigh) {
      swingHigh = slice[i].high;
      highIdx = i;
    }
    if (slice[i].low <= swingLow) {
      swingLow = slice[i].low;
      lowIdx = i;
    }
  }

  const range = Math.max(0, swingHigh - swingLow);
  const lastClose = slice[slice.length - 1].close;
  const direction: FibonacciLevels['direction'] = highIdx >= lowIdx ? 'UPSWING' : 'DOWNSWING';

  if (direction === 'UPSWING') {
    const currentRetracementPct = range > 0 ? ((swingHigh - lastClose) / range) * 100 : 0;
    return {
      direction,
      swingHigh,
      swingLow,
      level236: swingHigh - range * 0.236,
      level382: swingHigh - range * 0.382,
      level500: swingHigh - range * 0.5,
      level618: swingHigh - range * 0.618,
      level650: swingHigh - range * 0.65,
      level786: swingHigh - range * 0.786,
      ext1272: swingLow + range * 1.272,
      ext1618: swingLow + range * 1.618,
      currentRetracementPct: Number(currentRetracementPct.toFixed(1)),
      inGoldenPocket: currentRetracementPct >= 58 && currentRetracementPct <= 68,
    };
  }

  const currentRetracementPct = range > 0 ? ((lastClose - swingLow) / range) * 100 : 0;
  return {
    direction,
    swingHigh,
    swingLow,
    level236: swingLow + range * 0.236,
    level382: swingLow + range * 0.382,
    level500: swingLow + range * 0.5,
    level618: swingLow + range * 0.618,
    level650: swingLow + range * 0.65,
    level786: swingLow + range * 0.786,
    ext1272: swingHigh - range * 1.272,
    ext1618: swingHigh - range * 1.618,
    currentRetracementPct: Number(currentRetracementPct.toFixed(1)),
    inGoldenPocket: currentRetracementPct >= 58 && currentRetracementPct <= 68,
  };
}

export function detectMarketStructure(
  candles: Candle[],
  ema20: number,
  ema50: number
): QuantProbabilityMetrics['marketStructure'] {
  const slice = candles.slice(-72);
  if (slice.length < 10) return 'RANGE_CONSOLIDATION';

  const swingHighs: number[] = [];
  const swingLows: number[] = [];

  for (let i = 2; i < slice.length - 2; i++) {
    const h = slice[i].high;
    const l = slice[i].low;
    if (h >= slice[i - 1].high && h >= slice[i - 2].high && h >= slice[i + 1].high && h >= slice[i + 2].high) {
      swingHighs.push(h);
    }
    if (l <= slice[i - 1].low && l <= slice[i - 2].low && l <= slice[i + 1].low && l <= slice[i + 2].low) {
      swingLows.push(l);
    }
  }

  if (swingHighs.length >= 2 && swingLows.length >= 2) {
    const hPrev = swingHighs[swingHighs.length - 2];
    const hLast = swingHighs[swingHighs.length - 1];
    const lPrev = swingLows[swingLows.length - 2];
    const lLast = swingLows[swingLows.length - 1];

    if (hLast > hPrev && lLast > lPrev) return 'UPTREND_HH_HL';
    if (hLast < hPrev && lLast < lPrev) return 'DOWNTREND_LH_LL';
  }

  // Fallback on clear EMA separation + last vs midpoint slope
  const mid = slice[Math.floor(slice.length / 2)].close;
  const last = slice[slice.length - 1].close;
  if (ema20 > ema50 * 1.0015 && last > mid) return 'UPTREND_HH_HL';
  if (ema20 < ema50 * 0.9985 && last < mid) return 'DOWNTREND_LH_LL';

  return 'RANGE_CONSOLIDATION';
}

function getLastValidSlope(arr: (number | null)[], lookback = 8): number {
  const valid = arr.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length <= lookback) return 0;
  const recent = valid[valid.length - 1];
  const past = valid[valid.length - 1 - lookback];
  return past > 0 ? ((recent - past) / past) * 100 : 0;
}

export function describeFibZone(fib: FibonacciLevels): string {
  if (fib.inGoldenPocket) {
    return fib.direction === 'UPSWING'
      ? 'Golden Pocket Support (0.618–0.65)'
      : 'Golden Pocket Resistance (0.618–0.65)';
  }
  const r = fib.currentRetracementPct;
  if (r < 23.6) return 'Zona Ekstensi / Dekat Extremum (0–0.236)';
  if (r < 38.2) return 'Retracement Dangkal (0.236–0.382)';
  if (r < 50.0) return 'Zona Pullback Moderat (0.382–0.500)';
  if (r < 78.6) return 'Zona Diskon Dalam (0.500–0.786)';
  return 'Mendekati Invalidasi Swing (>0.786)';
}

export function computeQuantProbabilityMetrics(
  candles: Candle[],
  series: IndicatorSeries,
  snapshot: TechnicalSnapshot
): QuantProbabilityMetrics {
  const last = snapshot.lastPrice;
  const fib = snapshot.fibonacci;
  const structure = detectMarketStructure(candles, snapshot.ema20, snapshot.ema50);

  // Statistical Z-score around SMA 20
  const std20 = Math.max(1e-6, (snapshot.bbUpper - snapshot.bbMiddle) / 2);
  const zScore20 = Number(((last - snapshot.sma20) / std20).toFixed(2));

  // Multi-factor Institutional Score [-100, +100] (ignores single-bar color flips!)
  let score = 0;

  // 1. HTF Trend & EMA Stack + EMA50 Slope (max ±35)
  if (snapshot.ema20 > snapshot.ema50 && snapshot.ema50 > snapshot.ema200) score += 22;
  else if (snapshot.ema20 < snapshot.ema50 && snapshot.ema50 < snapshot.ema200) score -= 22;
  else if (snapshot.ema20 > snapshot.ema50) score += 10;
  else if (snapshot.ema20 < snapshot.ema50) score -= 10;

  const ema50SlopePct = getLastValidSlope(series.ema50, 8);
  score += Math.max(-13, Math.min(13, ema50SlopePct * 18));

  // 2. Market Structure HH/HL vs LH/LL (max ±25)
  if (structure === 'UPTREND_HH_HL') score += 25;
  else if (structure === 'DOWNTREND_LH_LL') score -= 25;

  // 3. Fibonacci Retracement & Golden Pocket Confluence (max ±18)
  if (fib.direction === 'UPSWING') {
    if (fib.inGoldenPocket || (fib.currentRetracementPct >= 38 && fib.currentRetracementPct <= 68)) {
      score += fib.inGoldenPocket ? 18 : 10;
    } else if (fib.currentRetracementPct > 82) {
      score -= 10; // Breakdown warning near swing low
    }
  } else {
    if (fib.inGoldenPocket || (fib.currentRetracementPct >= 38 && fib.currentRetracementPct <= 68)) {
      score -= fib.inGoldenPocket ? 18 : 10;
    } else if (fib.currentRetracementPct > 82) {
      score += 10; // Breakout warning near swing high
    }
  }

  // 4. Momentum Regime without noisy 50-line flipping (max ±12)
  if (snapshot.macdLine > snapshot.macdSignal && snapshot.macdLine > 0) score += 6;
  else if (snapshot.macdLine < snapshot.macdSignal && snapshot.macdLine < 0) score -= 6;
  if (snapshot.rsi14 >= 55 && snapshot.rsi14 <= 74) score += 6;
  else if (snapshot.rsi14 <= 45 && snapshot.rsi14 >= 26) score -= 6;

  // 5. Z-score Mean-Reversion Guard (prevents buying parabolic top or selling bottom, max ±10)
  if (zScore20 > 2.1) score -= 8;
  else if (zScore20 < -2.1) score += 8;

  const compositeScore = Math.round(Math.max(-100, Math.min(100, score)));

  // Calibrated Bayesian / Logistic Probability Distribution
  const pBullGivenDirectional = 1 / (1 + Math.exp(-compositeScore / 22));
  const sidewaysProb = Math.max(
    10,
    Math.min(48, Math.round(40 * Math.exp(-(compositeScore * compositeScore) / 950)))
  );
  const directionalBudget = 100 - sidewaysProb;
  const bullishProb = Math.round(directionalBudget * pBullGivenDirectional);
  const bearishProb = Math.max(0, 100 - sidewaysProb - bullishProb);

  // Expected Value & Quarter-Kelly sizing (assuming baseline 1:1.8 institutional R:R)
  const rr = 1.8;
  const winProb = Math.max(bullishProb, bearishProb) / 100;
  const expectedValueR = Number((winProb * rr - (1 - winProb) * 1).toFixed(2));
  const rawKelly = winProb - (1 - winProb) / rr;
  const kellyRiskPct = Number(
    Math.max(0.25, Math.min(2.0, rawKelly * 0.25 * 100)).toFixed(2)
  );

  return {
    compositeScore,
    bullishProb,
    bearishProb,
    sidewaysProb,
    marketStructure: structure,
    zScore20,
    expectedValueR,
    kellyRiskPct,
    fibZoneLabel: describeFibZone(fib),
    thesisStatus: 'NEW_SIGNAL',
  };
}

export function shouldInvalidateOrReverseThesis(
  previous: AIAnalysisResult | null | undefined,
  lastPrice: number,
  quant: QuantProbabilityMetrics
): { keepLocked: boolean; reason: 'LOCKED_ACTIVE' | 'NEW_SIGNAL' | 'REVERSED_ON_INVALIDATION' } {
  if (!previous) {
    return { keepLocked: false, reason: 'NEW_SIGNAL' };
  }

  if (previous.signal === 'HOLD') {
    // Unlock HOLD once institutional score establishes clear directional edge
    if (Math.abs(quant.compositeScore) >= 24) {
      return { keepLocked: false, reason: 'NEW_SIGNAL' };
    }
    return { keepLocked: true, reason: 'LOCKED_ACTIVE' };
  }

  if (previous.signal === 'BUY') {
    // 1. Structural Invalidation breached or full TP2 completed
    if (lastPrice <= previous.invalidationLevel || lastPrice >= previous.takeProfit2) {
      return { keepLocked: false, reason: 'REVERSED_ON_INVALIDATION' };
    }
    // 2. Strict hysteresis regime reversal (only if BOTH score & structure flip decisively)
    if (quant.compositeScore <= -38 && quant.marketStructure === 'DOWNTREND_LH_LL') {
      return { keepLocked: false, reason: 'REVERSED_ON_INVALIDATION' };
    }
    return { keepLocked: true, reason: 'LOCKED_ACTIVE' };
  }

  // previous.signal === 'SELL'
  if (lastPrice >= previous.invalidationLevel || lastPrice <= previous.takeProfit2) {
    return { keepLocked: false, reason: 'REVERSED_ON_INVALIDATION' };
  }
  if (quant.compositeScore >= 38 && quant.marketStructure === 'UPTREND_HH_HL') {
    return { keepLocked: false, reason: 'REVERSED_ON_INVALIDATION' };
  }
  return { keepLocked: true, reason: 'LOCKED_ACTIVE' };
}

export function buildQuantConsistentPrediction(params: {
  symbol: SymbolCode;
  timeframe: Timeframe;
  candles: Candle[];
  series: IndicatorSeries;
  snapshot: TechnicalSnapshot;
  previousThesis?: AIAnalysisResult | null;
}): AIAnalysisResult {
  const { symbol, timeframe, candles, series, snapshot, previousThesis } = params;
  const quant = computeQuantProbabilityMetrics(candles, series, snapshot);
  const lockCheck = shouldInvalidateOrReverseThesis(previousThesis, snapshot.lastPrice, quant);

  if (lockCheck.keepLocked && previousThesis) {
    return {
      ...previousThesis,
      quant: {
        ...quant,
        thesisStatus: 'LOCKED_ACTIVE',
      },
    };
  }

  const last = snapshot.lastPrice;
  const atr = Math.max(snapshot.atr14, last * 0.0015);
  const fib = snapshot.fibonacci;

  const signal: AIAnalysisResult['signal'] =
    quant.compositeScore >= 18 ? 'BUY' : quant.compositeScore <= -18 ? 'SELL' : 'HOLD';
  const trendDirection: AIAnalysisResult['trendDirection'] =
    signal === 'BUY' ? 'BULLISH' : signal === 'SELL' ? 'BEARISH' : 'SIDEWAYS';

  const confidence = Math.min(
    94,
    Math.max(52, signal === 'BUY' ? quant.bullishProb : signal === 'SELL' ? quant.bearishProb : 55)
  );

  let entryPrice = last;
  let stopLoss = last - 1.5 * atr;
  let invalidationLevel = last - 1.85 * atr;
  let takeProfit1 = last + 2.2 * atr;
  let takeProfit2 = last + 3.6 * atr;

  if (signal === 'BUY') {
    const structSupport = Math.min(fib.level786, snapshot.pivots.s1);
    const atrStop = last - 1.6 * atr;
    stopLoss =
      structSupport < last && last - structSupport <= 2.4 * atr && last - structSupport >= 1.0 * atr
        ? structSupport
        : atrStop;
    const risk = Math.max(atr * 0.9, last - stopLoss);
    invalidationLevel = stopLoss - 0.35 * atr;
    takeProfit1 = last + risk * 1.6;
    takeProfit2 = Math.max(last + risk * 2.6, fib.ext1272 > last ? fib.ext1272 : last + risk * 2.6);
  } else if (signal === 'SELL') {
    const structResist = Math.max(fib.level786, snapshot.pivots.r1);
    const atrStop = last + 1.6 * atr;
    stopLoss =
      structResist > last && structResist - last <= 2.4 * atr && structResist - last >= 1.0 * atr
        ? structResist
        : atrStop;
    const risk = Math.max(atr * 0.9, stopLoss - last);
    invalidationLevel = stopLoss + 0.35 * atr;
    takeProfit1 = last - risk * 1.6;
    takeProfit2 = Math.min(last - risk * 2.6, fib.ext1272 < last ? fib.ext1272 : last - risk * 2.6);
  } else {
    stopLoss = last - 1.3 * atr;
    invalidationLevel = last - 1.6 * atr;
    takeProfit1 = snapshot.pivots.r1;
    takeProfit2 = snapshot.pivots.s1;
  }

  const riskDist = Math.abs(entryPrice - stopLoss);
  const rewardDist = Math.abs(takeProfit1 - entryPrice);
  const rrRatio = riskDist > 0 ? (rewardDist / riskDist).toFixed(1) : '1.5';

  // 6-candle statistical drift trajectory scaled by ATR
  const driftPerBar =
    signal === 'BUY' ? 0.32 * atr : signal === 'SELL' ? -0.32 * atr : 0;
  const predictedTrajectory: ForecastPoint[] = Array.from({ length: 6 }, (_, i) => {
    const step = i + 1;
    const mid = last + driftPerBar * step;
    const cone = atr * Math.sqrt(step) * 0.55;
    return {
      step,
      label: `+${step} Candle`,
      price: roundPrice(symbol, mid),
      upperBound: roundPrice(symbol, mid + cone),
      lowerBound: roundPrice(symbol, mid - cone),
    };
  });

  const structLabel =
    quant.marketStructure === 'UPTREND_HH_HL'
      ? 'Uptrend Struktural (HH/HL)'
      : quant.marketStructure === 'DOWNTREND_LH_LL'
        ? 'Downtrend Struktural (LH/LL)'
        : 'Konsolidasi Range';

  const summary =
    signal === 'HOLD'
      ? `${symbol} berada dalam ${structLabel} dengan skor probabilitas berimbang (Bull ${quant.bullishProb}% vs Bear ${quant.bearishProb}%). Model menunggu breakout terkonfirmasi sebelum mengunci arah posisi baru.`
      : `Model probabilitas institusional mengunci bias ${signal} (${confidence}% probabilitas terarah, EV +${quant.expectedValueR}R) berbasis ${structLabel} dan ${quant.fibZoneLabel}. Sinyal ini tetap konsisten dan tidak berubah oleh noise candle tunggal selama harga tidak menembus level invalidasi ${roundPrice(symbol, invalidationLevel)}.`;

  return {
    id: `quant-${symbol}-${timeframe}-${Date.now()}`,
    symbol,
    timeframe,
    createdAt: Date.now(),
    signal,
    confidence,
    trendDirection,
    summary,
    technicalReasoning: [
      `Distribusi Probabilitas: Bullish ${quant.bullishProb}% · Sideways ${quant.sidewaysProb}% · Bearish ${quant.bearishProb}% (Skor Komposit ${quant.compositeScore}/100).`,
      `Struktur & Fibonacci: ${structLabel}, posisi retracement ${fib.currentRetracementPct}% (${quant.fibZoneLabel}, Fib 0.618 di ${roundPrice(symbol, fib.level618)}).`,
      `Statistik & Risk: Z-Score(20) = ${quant.zScore20}, ATR(14) = ${atr.toFixed(2)}, Expected Value +${quant.expectedValueR}R, saran risiko Quarter-Kelly ${quant.kellyRiskPct}%.`,
    ],
    entryPrice: roundPrice(symbol, entryPrice),
    stopLoss: roundPrice(symbol, stopLoss),
    takeProfit1: roundPrice(symbol, takeProfit1),
    takeProfit2: roundPrice(symbol, takeProfit2),
    riskRewardRatio: `1:${rrRatio}`,
    invalidationLevel: roundPrice(symbol, invalidationLevel),
    predictedTrajectory,
    modelUsed: 'Quant-Bayesian Engine',
    quant: {
      ...quant,
      thesisStatus: lockCheck.reason,
    },
  };
}
