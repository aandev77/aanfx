import type { AIAnalysisResult, SymbolCode } from '../types/trading';
import { formatPrice } from '../utils/marketFormat';

interface AIHistoryViewProps {
  history: AIAnalysisResult[];
  onInspectInChart: (item: AIAnalysisResult) => void;
  onGoToTerminal: () => void;
}

function cleanLogSummary(text: string): string {
  return text.replace(/^\[Konsensus Multi-AI:\s*/i, '[Konsensus ');
}

export function AIHistoryView({
  history,
  onInspectInChart,
  onGoToTerminal,
}: AIHistoryViewProps) {
  return (
    <div className="max-w-[1640px] mx-auto px-3 md:px-5 py-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
        <div>
          <h1 className="text-sm font-semibold text-[#E6EDF3]">
            Log Sinyal &amp; Proyeksi Historis
          </h1>
          <p className="text-[11px] text-[#8B949E] mt-0.5">
            Catatan konsensus desk kuantitatif dan level risiko yang dijalankan pada terminal.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToTerminal}
          className="px-3 py-1.5 text-[11px] font-medium rounded-[3px] bg-[#161B22] hover:bg-[#1F2733] border border-[#2D3543] text-[#E6EDF3] cursor-pointer"
        >
          Kembali ke Terminal
        </button>
      </div>

      <div className="rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden">
        {history.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-3">
            <p className="text-xs text-[#8B949E]">
              Belum ada catatan riset yang tersimpan pada sesi ini.
            </p>
            <button
              type="button"
              onClick={onGoToTerminal}
              className="px-3.5 py-1.5 text-xs font-medium rounded-[3px] border border-[#2D3543] bg-[#161B22] hover:bg-[#1F2733] text-[#E6EDF3] cursor-pointer"
            >
              Buka Terminal
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E2430] text-[#8B949E] bg-[#0B0E14] text-[11px] uppercase tracking-wider">
                  <th className="py-2.5 px-3.5 font-medium">Waktu</th>
                  <th className="py-2.5 px-3 font-medium">Instrumen</th>
                  <th className="py-2.5 px-3 font-medium">Bias</th>
                  <th className="py-2.5 px-3 font-medium text-right">Prob.</th>
                  <th className="py-2.5 px-3 font-medium text-right">Entry</th>
                  <th className="py-2.5 px-3 font-medium text-right">Stop Loss</th>
                  <th className="py-2.5 px-3 font-medium text-right">Target TP1</th>
                  <th className="py-2.5 px-3 font-medium">Ringkasan</th>
                  <th className="py-2.5 px-3.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2430]">
                {history.map((item) => {
                  const sym: SymbolCode = item.symbol;
                  return (
                    <tr key={item.id} className="hover:bg-[#131722] transition-colors">
                      <td className="py-2.5 px-3.5 font-mono text-[#8B949E] whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleTimeString('id-ID')}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#E6EDF3] whitespace-nowrap">
                        {item.symbol}·{item.timeframe}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-mono font-bold ${
                            item.signal === 'BUY'
                              ? 'text-[#0ECB81]'
                              : item.signal === 'SELL'
                                ? 'text-[#F6465D]'
                                : 'text-[#D49B35]'
                          }`}
                        >
                          {item.signal}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right text-[#E6EDF3]">
                        {item.confidence}%
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right text-[#E6EDF3]">
                        {formatPrice(sym, item.entryPrice)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right text-[#F6465D]">
                        {formatPrice(sym, item.stopLoss)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right text-[#0ECB81]">
                        {formatPrice(sym, item.takeProfit1)}
                      </td>
                      <td className="py-2.5 px-3 text-[#8B949E] max-w-sm truncate">
                        {cleanLogSummary(item.summary)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectInChart(item)}
                          className="px-2.5 py-1 rounded-[3px] bg-[#161B22] hover:bg-[#1F2733] border border-[#2D3543] text-[#E6EDF3] text-[11px] font-medium cursor-pointer"
                        >
                          Tampilkan
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
