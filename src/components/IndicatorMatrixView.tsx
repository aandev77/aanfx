import { useEffect, useState } from 'react';
import type { SymbolCode, TechnicalSnapshot, TickerQuote } from '../types/trading';
import { formatPrice } from '../utils/marketFormat';

interface MatrixEntry {
  quote: TickerQuote;
  snapshot: TechnicalSnapshot;
}

interface IndicatorMatrixViewProps {
  onSelectSymbolForChart: (symbol: SymbolCode) => void;
}

export function IndicatorMatrixView({ onSelectSymbolForChart }: IndicatorMatrixViewProps) {
  const [matrix, setMatrix] = useState<MatrixEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch('/api/market/matrix');
        const data = (await res.json()) as { matrix?: MatrixEntry[]; error?: string };
        if (!res.ok) {
          if (active) setError(data.error || 'Gagal memuat data pasar real-time.');
          return;
        }
        if (active && Array.isArray(data.matrix)) {
          setError(null);
          setMatrix(data.matrix);
        }
      } catch {
        if (active) setError('Koneksi ke server data real-time terputus.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    const timer = setInterval(load, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  if (loading && matrix.length === 0) {
    return (
      <div className="max-w-[1640px] mx-auto px-3 md:px-5 py-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="h-96 rounded-[4px] bg-[#0E1117] border border-[#1E2430] animate-pulse" />
        <div className="h-96 rounded-[4px] bg-[#0E1117] border border-[#1E2430] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-[1640px] mx-auto px-3 md:px-5 py-3 space-y-3">
      <div className="px-3.5 py-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
        <h1 className="text-sm font-semibold text-[#E6EDF3]">
          Matriks Indikator Teknikal (H1)
        </h1>
        <p className="text-[11px] text-[#8B949E] mt-0.5">
          Pemantauan serentak XAUUSD dan BTCUSD mencakup Moving Averages, Oscillator, Volatilitas, dan Pivot Points.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-[4px] bg-red-950/30 border border-[#F6465D]/40 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {matrix.map(({ quote, snapshot }) => (
          <section
            key={quote.symbol}
            className="rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1E2430] bg-[#0B0E14]">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="font-mono text-sm font-bold text-[#E6EDF3]">{quote.symbol}</h2>
                  <span
                    className={`text-xs font-mono font-semibold ${
                      quote.change24hPct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                    }`}
                  >
                    {quote.change24hPct >= 0 ? '+' : ''}
                    {quote.change24hPct.toFixed(2)}%
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[#8B949E] mt-0.5">
                  Bid {formatPrice(quote.symbol, quote.bid)} · Ask{' '}
                  {formatPrice(quote.symbol, quote.ask)} · {quote.source}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onSelectSymbolForChart(quote.symbol)}
                className="px-3 py-1.5 text-[11px] font-medium rounded-[3px] bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 transition-colors cursor-pointer"
              >
                Buka Grafik
              </button>
            </div>

            <div className="p-4 space-y-3">
              {/* Consensus Bar */}
              <div className="flex items-center justify-between text-xs pb-2.5 border-b border-[#1E2430]">
                <span className="text-[#8B949E]">Konsensus 8 Indikator</span>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-[#0ECB81]">Beli: {snapshot.buySignals}</span>
                  <span className="text-[#5C6573]">Netral: {snapshot.neutralSignals}</span>
                  <span className="text-[#F6465D]">Jual: {snapshot.sellSignals}</span>
                </div>
              </div>

              {/* Technical Indicators Table */}
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-[#1E2430]">
                  <tr>
                    <td className="py-2 text-[#8B949E]">EMA 20 / EMA 50</td>
                    <td className="py-2 font-mono text-right text-[#E6EDF3]">
                      {formatPrice(quote.symbol, snapshot.ema20)} /{' '}
                      {formatPrice(quote.symbol, snapshot.ema50)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">EMA 200 (Tren Mayor)</td>
                    <td className="py-2 font-mono text-right text-[#E6EDF3]">
                      {formatPrice(quote.symbol, snapshot.ema200)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">Bollinger Bands (20, 2)</td>
                    <td className="py-2 font-mono text-right text-[#C9D1D9]">
                      {formatPrice(quote.symbol, snapshot.bbLower)} —{' '}
                      {formatPrice(quote.symbol, snapshot.bbUpper)} ({snapshot.bbWidthPct.toFixed(2)}%)
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">RSI (14)</td>
                    <td
                      className={`py-2 font-mono text-right font-semibold ${
                        snapshot.rsi14 > 70
                          ? 'text-[#F6465D]'
                          : snapshot.rsi14 < 30
                            ? 'text-[#0ECB81]'
                            : 'text-[#E6EDF3]'
                      }`}
                    >
                      {snapshot.rsi14.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">MACD (12, 26, 9)</td>
                    <td className="py-2 font-mono text-right text-[#E6EDF3]">
                      Line {snapshot.macdLine.toFixed(2)} / Signal {snapshot.macdSignal.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">Stochastic (14, 3, 3)</td>
                    <td className="py-2 font-mono text-right text-[#E6EDF3]">
                      %K {snapshot.stochK.toFixed(1)} · %D {snapshot.stochD.toFixed(1)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">ATR (14) Volatilitas</td>
                    <td className="py-2 font-mono text-right text-[#D49B35]">
                      {snapshot.atr14.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">Pivot S1 / PP / R1</td>
                    <td className="py-2 font-mono text-right text-[#C9D1D9]">
                      {formatPrice(quote.symbol, snapshot.pivots.s1)} /{' '}
                      {formatPrice(quote.symbol, snapshot.pivots.pp)} /{' '}
                      {formatPrice(quote.symbol, snapshot.pivots.r1)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-[#8B949E]">
                      Fibonacci (0.382 / 0.500 / 0.618)
                    </td>
                    <td className="py-2 font-mono text-right text-[#D49B35]">
                      {formatPrice(quote.symbol, snapshot.fibonacci.level382)} /{' '}
                      {formatPrice(quote.symbol, snapshot.fibonacci.level500)} /{' '}
                      {formatPrice(quote.symbol, snapshot.fibonacci.level618)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
