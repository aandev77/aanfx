import type { SymbolCode, Timeframe } from '../types/trading.js';

export const SYMBOL_SPECS: Record<
  SymbolCode,
  {
    digits: number;
    pipStep: number;
    displayName: string;
    feedSymbol: string;
    feedLabel: string;
  }
> = {
  XAUUSD: {
    digits: 2,
    pipStep: 0.01,
    displayName: 'Gold Spot / USD (XAUUSD)',
    feedSymbol: 'PAXGUSDT',
    feedLabel: 'Spot Gold Real-Time (PAXG/USD)',
  },
  BTCUSD: {
    digits: 2,
    pipStep: 0.01,
    displayName: 'Bitcoin / USD (BTCUSD)',
    feedSymbol: 'BTCUSDT',
    feedLabel: 'Binance Real-Time (BTC/USD)',
  },
};

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  H1: 3600,
  H4: 14400,
  D1: 86400,
};

export function roundPrice(symbol: SymbolCode, price: number): number {
  const factor = Math.pow(10, SYMBOL_SPECS[symbol].digits);
  return Math.round(price * factor) / factor;
}

export function formatPrice(symbol: SymbolCode, price: number): string {
  if (!Number.isFinite(price)) return '—';
  const digits = SYMBOL_SPECS[symbol].digits;
  return price.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol)) return '0';
  if (vol >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)}B`;
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(2)}K`;
  return vol.toFixed(0);
}

export interface CandleCloseInfo {
  openTimeSec: number;
  closeTimeSec: number;
  remainingSec: number;
  countdownLabel: string;
}

export function formatCountdown(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatLocalClock(epochSec: number): string {
  if (!Number.isFinite(epochSec)) return '—';
  return new Date(epochSec * 1000).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function getCandleCloseInfo(
  timeframe: Timeframe,
  nowMs: number,
  candleOpenTimeSec?: number
): CandleCloseInfo {
  const tfSec = TIMEFRAME_SECONDS[timeframe];
  const nowSec = Math.floor(nowMs / 1000);
  const currentBarStart = Math.floor(nowSec / tfSec) * tfSec;
  const openTimeSec =
    typeof candleOpenTimeSec === 'number' && Number.isFinite(candleOpenTimeSec)
      ? candleOpenTimeSec
      : currentBarStart;
  const closeTimeSec = openTimeSec + tfSec;
  const remainingSec = Math.max(0, closeTimeSec - nowSec);
  return {
    openTimeSec,
    closeTimeSec,
    remainingSec,
    countdownLabel: formatCountdown(remainingSec),
  };
}
