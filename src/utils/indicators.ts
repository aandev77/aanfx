import type {
  Candle,
  IndicatorSeries,
  SymbolCode,
  TechnicalBias,
  TechnicalSnapshot,
  Timeframe,
} from '../types/trading.js';
import { calculateFibonacci } from './quantModel.js';

export function calculateSMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;

  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = sum / period;
    }
  }
  return result;
}

export function calculateEMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += values[i];
  }
  let prevEma = seedSum / period;
  result[period - 1] = prevEma;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prevEma = values[i] * k + prevEma * (1 - k);
    result[i] = prevEma;
  }
  return result;
}

export function calculateBollingerBands(
  closes: number[],
  period = 20,
  stdDevMultiplier = 2
): {
  upper: (number | null)[];
  middle: (number | null)[];
  lower: (number | null)[];
} {
  const middle = calculateSMA(closes, period);
  const upper: (number | null)[] = new Array(closes.length).fill(null);
  const lower: (number | null)[] = new Array(closes.length).fill(null);

  for (let i = period - 1; i < closes.length; i++) {
    const mean = middle[i];
    if (mean === null) continue;
    let sqSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = closes[j] - mean;
      sqSum += diff * diff;
    }
    const std = Math.sqrt(sqSum / period);
    upper[i] = mean + stdDevMultiplier * std;
    lower[i] = mean - stdDevMultiplier * std;
  }

  return { upper, middle, lower };
}

export function calculateRSI(closes: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const change = closes[i] - closes[i - 1];
    if (change >= 0) gainSum += change;
    else lossSum += Math.abs(change);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      result[i] = 100;
    } else {
      const rs = avgGain / avgLoss;
      result[i] = 100 - 100 / (1 + rs);
    }
  }
  return result;
}

export function calculateMACD(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): {
  macdLine: (number | null)[];
  signalLine: (number | null)[];
  histogram: (number | null)[];
} {
  const fastEma = calculateEMA(closes, fastPeriod);
  const slowEma = calculateEMA(closes, slowPeriod);
  const macdLine: (number | null)[] = new Array(closes.length).fill(null);

  const validMacdValues: number[] = [];
  const validIndices: number[] = [];

  for (let i = 0; i < closes.length; i++) {
    const f = fastEma[i];
    const s = slowEma[i];
    if (f !== null && s !== null) {
      const val = f - s;
      macdLine[i] = val;
      validMacdValues.push(val);
      validIndices.push(i);
    }
  }

  const signalOnValid = calculateEMA(validMacdValues, signalPeriod);
  const signalLine: (number | null)[] = new Array(closes.length).fill(null);
  const histogram: (number | null)[] = new Array(closes.length).fill(null);

  for (let idx = 0; idx < validIndices.length; idx++) {
    const origIndex = validIndices[idx];
    const sig = signalOnValid[idx];
    if (sig !== null && macdLine[origIndex] !== null) {
      signalLine[origIndex] = sig;
      histogram[origIndex] = (macdLine[origIndex] as number) - sig;
    }
  }

  return { macdLine, signalLine, histogram };
}

export function calculateStochastic(
  candles: Candle[],
  kPeriod = 14,
  smoothK = 3,
  dPeriod = 3
): {
  kLine: (number | null)[];
  dLine: (number | null)[];
} {
  const rawK: (number | null)[] = new Array(candles.length).fill(null);
  for (let i = kPeriod - 1; i < candles.length; i++) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (candles[j].high > highest) highest = candles[j].high;
      if (candles[j].low < lowest) lowest = candles[j].low;
    }
    const range = highest - lowest;
    rawK[i] = range === 0 ? 50 : ((candles[i].close - lowest) / range) * 100;
  }

  const kLine: (number | null)[] = new Array(candles.length).fill(null);
  for (let i = kPeriod - 1 + smoothK - 1; i < candles.length; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - smoothK + 1; j <= i; j++) {
      const val = rawK[j];
      if (val === null) {
        valid = false;
        break;
      }
      sum += val;
    }
    if (valid) kLine[i] = sum / smoothK;
  }

  const dLine: (number | null)[] = new Array(candles.length).fill(null);
  for (let i = 0; i < candles.length; i++) {
    if (i < dPeriod - 1) continue;
    let sum = 0;
    let valid = true;
    for (let j = i - dPeriod + 1; j <= i; j++) {
      const val = kLine[j];
      if (val === null) {
        valid = false;
        break;
      }
      sum += val;
    }
    if (valid) dLine[i] = sum / dPeriod;
  }

  return { kLine, dLine };
}

export function calculateATR(candles: Candle[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length <= period) return result;

  const tr: number[] = new Array(candles.length).fill(0);
  tr[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < candles.length; i++) {
    const hl = candles[i].high - candles[i].low;
    const hpc = Math.abs(candles[i].high - candles[i - 1].close);
    const lpc = Math.abs(candles[i].low - candles[i - 1].close);
    tr[i] = Math.max(hl, hpc, lpc);
  }

  let atrSum = 0;
  for (let i = 1; i <= period; i++) {
    atrSum += tr[i];
  }
  let prevAtr = atrSum / period;
  result[period] = prevAtr;

  for (let i = period + 1; i < candles.length; i++) {
    prevAtr = (prevAtr * (period - 1) + tr[i]) / period;
    result[i] = prevAtr;
  }

  return result;
}

export function calculatePivotPoints(candles: Candle[]): {
  pp: number;
  r1: number;
  r2: number;
  s1: number;
  s2: number;
} {
  const slice = candles.slice(-24, -1);
  const source = slice.length > 0 ? slice : candles;
  let high = -Infinity;
  let low = Infinity;
  for (const c of source) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
  }
  const close = source[source.length - 1]?.close ?? 0;
  const pp = (high + low + close) / 3;
  const r1 = 2 * pp - low;
  const s1 = 2 * pp - high;
  const r2 = pp + (high - low);
  const s2 = pp - (high - low);
  return { pp, r1, r2, s1, s2 };
}

export function computeIndicatorSeries(candles: Candle[]): IndicatorSeries {
  const closes = candles.map((c) => c.close);
  const bb = calculateBollingerBands(closes, 20, 2);
  const macd = calculateMACD(closes, 12, 26, 9);
  const stoch = calculateStochastic(candles, 14, 3, 3);

  return {
    ema20: calculateEMA(closes, 20),
    ema50: calculateEMA(closes, 50),
    ema200: calculateEMA(closes, 200),
    sma20: calculateSMA(closes, 20),
    bbUpper: bb.upper,
    bbMiddle: bb.middle,
    bbLower: bb.lower,
    rsi14: calculateRSI(closes, 14),
    macdLine: macd.macdLine,
    macdSignal: macd.signalLine,
    macdHistogram: macd.histogram,
    stochK: stoch.kLine,
    stochD: stoch.dLine,
    atr14: calculateATR(candles, 14),
  };
}

function lastValid(arr: (number | null)[], fallback: number): number {
  for (let i = arr.length - 1; i >= 0; i--) {
    const val = arr[i];
    if (val !== null && Number.isFinite(val)) return val;
  }
  return fallback;
}

export function computeTechnicalSnapshot(
  symbol: SymbolCode,
  timeframe: Timeframe,
  candles: Candle[],
  series?: IndicatorSeries
): TechnicalSnapshot {
  const s = series ?? computeIndicatorSeries(candles);
  const lastPrice = candles[candles.length - 1]?.close ?? 0;
  const ema20 = lastValid(s.ema20, lastPrice);
  const ema50 = lastValid(s.ema50, lastPrice);
  const ema200 = lastValid(s.ema200, ema50);
  const sma20 = lastValid(s.sma20, lastPrice);
  const bbUpper = lastValid(s.bbUpper, lastPrice * 1.01);
  const bbMiddle = lastValid(s.bbMiddle, lastPrice);
  const bbLower = lastValid(s.bbLower, lastPrice * 0.99);
  const bbWidthPct = bbMiddle > 0 ? ((bbUpper - bbLower) / bbMiddle) * 100 : 0;
  const rsi14 = lastValid(s.rsi14, 50);
  const macdLine = lastValid(s.macdLine, 0);
  const macdSignal = lastValid(s.macdSignal, 0);
  const macdHistogram = lastValid(s.macdHistogram, 0);
  const stochK = lastValid(s.stochK, 50);
  const stochD = lastValid(s.stochD, 50);
  const atr14 = lastValid(s.atr14, lastPrice * 0.005);
  const pivots = calculatePivotPoints(candles);
  const fibonacci = calculateFibonacci(candles, 96);

  let buySignals = 0;
  let sellSignals = 0;
  let neutralSignals = 0;

  const tally = (vote: 'BUY' | 'SELL' | 'NEUTRAL') => {
    if (vote === 'BUY') buySignals++;
    else if (vote === 'SELL') sellSignals++;
    else neutralSignals++;
  };

  // 1. Price vs EMA 20
  tally(lastPrice > ema20 ? 'BUY' : lastPrice < ema20 ? 'SELL' : 'NEUTRAL');
  // 2. Price vs EMA 50
  tally(lastPrice > ema50 ? 'BUY' : lastPrice < ema50 ? 'SELL' : 'NEUTRAL');
  // 3. Price vs EMA 200
  tally(lastPrice > ema200 ? 'BUY' : lastPrice < ema200 ? 'SELL' : 'NEUTRAL');
  // 4. EMA 20 vs EMA 50 crossover state
  tally(ema20 > ema50 ? 'BUY' : ema20 < ema50 ? 'SELL' : 'NEUTRAL');
  // 5. RSI (14): 50-72 bullish momentum, >75 overbought, 28-50 bearish, <25 oversold
  if (rsi14 < 25) tally('BUY');
  else if (rsi14 > 75) tally('SELL');
  else if (rsi14 > 52) tally('BUY');
  else if (rsi14 < 48) tally('SELL');
  else tally('NEUTRAL');
  // 6. MACD Line & Signal / Zero-line bias
  if (macdLine > macdSignal && macdHistogram > 0) tally('BUY');
  else if (macdLine < macdSignal && macdHistogram < 0) tally('SELL');
  else if (macdLine > 0) tally('BUY');
  else if (macdLine < 0) tally('SELL');
  else tally('NEUTRAL');
  // 7. Stochastic
  if (stochK < 25 && stochK > stochD) tally('BUY');
  else if (stochK > 75 && stochK < stochD) tally('SELL');
  else tally('NEUTRAL');
  // 8. Bollinger Band Position
  if (lastPrice <= bbLower) tally('BUY');
  else if (lastPrice >= bbUpper) tally('SELL');
  else tally('NEUTRAL');

  const net = buySignals - sellSignals;
  let bias: TechnicalBias = 'NEUTRAL';
  if (net >= 5) bias = 'STRONG_BUY';
  else if (net >= 2) bias = 'BUY';
  else if (net <= -5) bias = 'STRONG_SELL';
  else if (net <= -2) bias = 'SELL';

  return {
    symbol,
    timeframe,
    lastPrice,
    ema20,
    ema50,
    ema200,
    sma20,
    bbUpper,
    bbMiddle,
    bbLower,
    bbWidthPct,
    rsi14,
    macdLine,
    macdSignal,
    macdHistogram,
    stochK,
    stochD,
    atr14,
    pivots,
    fibonacci,
    bias,
    buySignals,
    sellSignals,
    neutralSignals,
  };
}
