import { useEffect, useState } from 'react';
import type { SymbolCode, TechnicalSnapshot, TickerQuote, Timeframe } from '../types/trading';
import {
  formatCompactVolume,
  formatLocalClock,
  formatPrice,
  getCandleCloseInfo,
} from '../utils/marketFormat';

interface TechnicalSignalsCardProps {
  symbol: SymbolCode;
  timeframe: Timeframe;
  quote: TickerQuote;
  snapshot: TechnicalSnapshot;
}

export function TechnicalSignalsCard({
  symbol,
  timeframe,
  quote,
  snapshot,
}: TechnicalSignalsCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const closeInfo = getCandleCloseInfo(timeframe, nowMs);
  const totalVotes = snapshot.buySignals + snapshot.neutralSignals + snapshot.sellSignals || 1;
  const buyPct = (snapshot.buySignals / totalVotes) * 100;
  const sellPct = (snapshot.sellSignals / totalVotes) * 100;

  return (
    <section
      aria-label="Ringkasan Pasar dan Indikator Real-Time"
      className="rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden"
    >
      <div className="px-3.5 py-2.5 bg-[#0B0E14] border-b border-[#1E2430] flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
            Telemetry &amp; Indikator
          </h2>
          <p className="text-[10px] font-mono text-[#5C6573] mt-0.5">{quote.source}</p>
        </div>
        <span
          className={`text-xs font-mono font-semibold ${
            quote.change24hPct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
          }`}
        >
          {quote.change24hPct >= 0 ? '+' : ''}
          {quote.change24hPct.toFixed(2)}% (24j)
        </span>
      </div>

      <div className="p-3.5 space-y-3">
        {/* Live 24h Market Stats */}
        <div className="grid grid-cols-2 gap-2.5 p-2.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430] text-xs">
          <div>
            <span className="text-[#5C6573] block text-[10px] uppercase tracking-wider">
              Bid / Ask Live
            </span>
            <span className="font-mono text-[#E6EDF3]">
              {formatPrice(symbol, quote.bid)} / {formatPrice(symbol, quote.ask)}
            </span>
          </div>
          <div>
            <span className="text-[#5C6573] block text-[10px] uppercase tracking-wider">
              Volume 24 Jam
            </span>
            <span className="font-mono text-[#E6EDF3]">${formatCompactVolume(quote.volume24h)}</span>
          </div>
          <div>
            <span className="text-[#5C6573] block text-[10px] uppercase tracking-wider">
              Tertinggi 24j
            </span>
            <span className="font-mono text-[#0ECB81]">{formatPrice(symbol, quote.high24h)}</span>
          </div>
          <div>
            <span className="text-[#5C6573] block text-[10px] uppercase tracking-wider">
              Terendah 24j
            </span>
            <span className="font-mono text-[#F6465D]">{formatPrice(symbol, quote.low24h)}</span>
          </div>
          <div className="col-span-2 pt-2 border-t border-[#1E2430] flex justify-between items-center">
            <span className="text-[#8B949E] text-[11px]">Close Candle ({timeframe})</span>
            <span className="font-mono text-[#D49B35] tabular-nums">
              {formatLocalClock(closeInfo.closeTimeSec)} · {closeInfo.countdownLabel}
            </span>
          </div>
          {symbol === 'XAUUSD' && quote.referenceFuturesPrice && (
            <div className="col-span-2 pt-2 border-t border-[#1E2430] flex justify-between">
              <span className="text-[#8B949E] text-[11px]">COMEX Gold (GC=F)</span>
              <span className="font-mono text-[#D49B35]">
                {formatPrice('XAUUSD', quote.referenceFuturesPrice)}
              </span>
            </div>
          )}
        </div>

        {/* Consensus Meter */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8B949E]">Konsensus 8 Indikator</span>
            <div className="flex items-center gap-2 font-mono">
              <span className="text-[#0ECB81]">Beli {snapshot.buySignals}</span>
              <span className="text-[#5C6573]">Netral {snapshot.neutralSignals}</span>
              <span className="text-[#F6465D]">Jual {snapshot.sellSignals}</span>
            </div>
          </div>
          <div className="h-1.5 rounded-[2px] bg-[#161B22] overflow-hidden flex">
            <div style={{ width: `${buyPct}%` }} className="bg-[#0ECB81] h-full" />
            <div
              style={{ width: `${100 - buyPct - sellPct}%` }}
              className="bg-[#384152] h-full"
            />
            <div style={{ width: `${sellPct}%` }} className="bg-[#F6465D] h-full" />
          </div>
        </div>

        {/* Key Indicator Readings */}
        <table className="w-full text-xs border-collapse">
          <tbody className="divide-y divide-[#1E2430]">
            <tr>
              <td className="py-1.5 text-[#8B949E]">EMA 20 / 50</td>
              <td className="py-1.5 font-mono text-right text-[#E6EDF3]">
                {formatPrice(symbol, snapshot.ema20)} / {formatPrice(symbol, snapshot.ema50)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 text-[#8B949E]">EMA 200</td>
              <td className="py-1.5 font-mono text-right text-[#E6EDF3]">
                {formatPrice(symbol, snapshot.ema200)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 text-[#8B949E]">Bollinger (20,2)</td>
              <td className="py-1.5 font-mono text-right text-[#C9D1D9]">
                {formatPrice(symbol, snapshot.bbLower)} — {formatPrice(symbol, snapshot.bbUpper)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 text-[#8B949E]">Stochastic (14,3,3)</td>
              <td className="py-1.5 font-mono text-right text-[#E6EDF3]">
                %K {snapshot.stochK.toFixed(1)} · %D {snapshot.stochD.toFixed(1)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 text-[#8B949E]">Pivot S1 / PP / R1</td>
              <td className="py-1.5 font-mono text-right text-[#C9D1D9]">
                {formatPrice(symbol, snapshot.pivots.s1)} / {formatPrice(symbol, snapshot.pivots.pp)} /{' '}
                {formatPrice(symbol, snapshot.pivots.r1)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 text-[#8B949E]">
                Fib 0.382 / 0.5 / 0.618
                <span className="block text-[10px] text-[#5C6573]">
                  {snapshot.fibonacci.direction === 'UPSWING' ? 'Upswing' : 'Downswing'} · Retrace{' '}
                  {snapshot.fibonacci.currentRetracementPct}%
                </span>
              </td>
              <td className="py-1.5 font-mono text-right text-[#D49B35]">
                {formatPrice(symbol, snapshot.fibonacci.level382)} /{' '}
                {formatPrice(symbol, snapshot.fibonacci.level500)} /{' '}
                {formatPrice(symbol, snapshot.fibonacci.level618)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
