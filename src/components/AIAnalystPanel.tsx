import {
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  AlertCircle,
  Lock,
  RefreshCw,
} from 'lucide-react';
import type {
  AIAnalysisResult,
  SymbolCode,
  TechnicalSnapshot,
  Timeframe,
} from '../types/trading';
import { formatPrice } from '../utils/marketFormat';

interface AIAnalystPanelProps {
  symbol: SymbolCode;
  timeframe: Timeframe;
  snapshot: TechnicalSnapshot;
  analysis: AIAnalysisResult | null;
  loading: boolean;
  statusText?: string | null;
  error: string | null;
  onRunAnalysis: () => void;
}

const STRUCTURE_LABEL: Record<
  NonNullable<AIAnalysisResult['quant']>['marketStructure'],
  string
> = {
  UPTREND_HH_HL: 'Uptrend (HH/HL)',
  DOWNTREND_LH_LL: 'Downtrend (LH/LL)',
  RANGE_CONSOLIDATION: 'Konsolidasi',
};

const MODEL_DESK_NAMES: Record<string, { label: string; role: string }> = {
  'gemini-4-hydrogen': {
    label: 'Struktur & Price Action',
    role: 'Analis Tren & S/R Multi-TF',
  },
  'gemini-3.5-flash-lite': {
    label: 'Momentum & Volatilitas',
    role: 'Deteksi Osilator & ATR',
  },
  'gemini-decision-1': {
    label: 'Kalibrasi Probabilitas',
    role: 'Klasifikasi Rejim Statistik',
  },
  'quant-bayesian-v1': {
    label: 'Mesin Bayesian & Fib',
    role: 'Probabilitas Statistik & Fib',
  },
};

function cleanSummaryPrefix(text: string): string {
  return text.replace(/^\[Konsensus Multi-AI:\s*/i, '[Konsensus ');
}

export function AIAnalystPanel({
  symbol,
  timeframe,
  snapshot,
  analysis,
  loading,
  statusText,
  error,
  onRunAnalysis,
}: AIAnalystPanelProps) {
  const activeAnalysis =
    analysis && analysis.symbol === symbol && analysis.timeframe === timeframe
      ? analysis
      : null;

  const quant = activeAnalysis?.quant;

  return (
    <section
      aria-label="Model Kuantitatif dan Proyeksi Harga"
      className="rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden"
    >
      {/* Crisp Terminal Panel Header */}
      <div className="px-3.5 py-2.5 bg-[#0B0E14] border-b border-[#1E2430] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
              Model Kuantitatif
            </h2>
            <span className="text-[11px] font-mono text-[#5C6573]">
              {symbol}·{timeframe}
            </span>
          </div>
          <div className="text-[11px] font-mono mt-0.5 flex items-center gap-1.5">
            {quant?.thesisStatus === 'LOCKED_ACTIVE' ? (
              <span className="inline-flex items-center gap-1 text-[#0ECB81]">
                <Lock className="w-3 h-3" />
                TESIS TERKUNCI
              </span>
            ) : (
              <span className="text-[#8B949E]">SINKRON OTOMATIS</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onRunAnalysis}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-[3px] bg-[#161B22] hover:bg-[#1F2733] border border-[#2D3543] disabled:opacity-50 text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 text-sky-400 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Proses...' : 'Perbarui'}
        </button>
      </div>

      <div className="p-3.5 space-y-3">
        {/* Live Telemetry Strip */}
        <div className="grid grid-cols-3 divide-x divide-[#1E2430] rounded-[3px] bg-[#0B0E14] border border-[#1E2430] text-center py-2">
          <div className="px-2">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">RSI (14)</div>
            <div
              className={`text-xs font-mono font-semibold mt-0.5 ${
                snapshot.rsi14 > 70
                  ? 'text-[#F6465D]'
                  : snapshot.rsi14 < 30
                    ? 'text-[#0ECB81]'
                    : 'text-[#E6EDF3]'
              }`}
            >
              {snapshot.rsi14.toFixed(1)}
            </div>
          </div>
          <div className="px-2">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">Fib Retrace</div>
            <div className="text-xs font-mono font-semibold text-[#D49B35] mt-0.5">
              {snapshot.fibonacci.currentRetracementPct}%
            </div>
          </div>
          <div className="px-2">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">ATR (14)</div>
            <div className="text-xs font-mono font-semibold text-[#E6EDF3] mt-0.5">
              {snapshot.atr14.toFixed(2)}
            </div>
          </div>
        </div>

        {loading && (
          <div
            aria-live="polite"
            className="px-3 py-1.5 rounded-[3px] bg-[#0B0E14] border border-sky-500/30 text-[11px] font-mono text-sky-300"
          >
            {statusText || 'Menyelaraskan tesis probabilitas & struktur pasar...'}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 p-2.5 rounded-[3px] bg-red-950/30 border border-[#F6465D]/40 text-xs text-red-200"
          >
            <AlertCircle className="w-3.5 h-3.5 text-[#F6465D] shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {!activeAnalysis && loading && (
          <div className="space-y-2 py-1">
            <div className="h-12 rounded-[3px] bg-[#161B22] animate-pulse" />
            <div className="h-20 rounded-[3px] bg-[#161B22]/70 animate-pulse" />
          </div>
        )}

        {activeAnalysis && (
          <div className="space-y-3">
            {/* Signal & Confidence Header */}
            <div className="flex items-center justify-between px-3 py-2.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430]">
              <div className="flex items-center gap-2.5">
                {activeAnalysis.signal === 'BUY' ? (
                  <ArrowUpRight className="w-4 h-4 text-[#0ECB81]" />
                ) : activeAnalysis.signal === 'SELL' ? (
                  <ArrowDownRight className="w-4 h-4 text-[#F6465D]" />
                ) : (
                  <Minus className="w-4 h-4 text-[#D49B35]" />
                )}
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">
                    Bias Struktural · {activeAnalysis.trendDirection}
                  </div>
                  <div
                    data-testid="ai-active-signal"
                    className={`text-base font-mono font-bold tracking-tight ${
                      activeAnalysis.signal === 'BUY'
                        ? 'text-[#0ECB81]'
                        : activeAnalysis.signal === 'SELL'
                          ? 'text-[#F6465D]'
                          : 'text-[#D49B35]'
                    }`}
                  >
                    {activeAnalysis.signal}
                  </div>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">
                  Probabilitas Edge
                </div>
                <div className="text-base font-mono font-bold text-[#E6EDF3]">
                  {activeAnalysis.confidence}%
                </div>
              </div>
            </div>

            {/* Bayesian Probability Distribution */}
            {quant && (
              <div
                data-testid="quant-probability-panel"
                className="p-2.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430] space-y-2 text-xs"
              >
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-[#0ECB81]">Bull {quant.bullishProb}%</span>
                  <span className="text-[#8B949E]">Range {quant.sidewaysProb}%</span>
                  <span className="text-[#F6465D]">Bear {quant.bearishProb}%</span>
                </div>
                <div className="h-1.5 rounded-[2px] bg-[#161B22] overflow-hidden flex">
                  <div
                    style={{ width: `${quant.bullishProb}%` }}
                    className="bg-[#0ECB81] h-full transition-all duration-300"
                  />
                  <div
                    style={{ width: `${quant.sidewaysProb}%` }}
                    className="bg-[#384152] h-full transition-all duration-300"
                  />
                  <div
                    style={{ width: `${quant.bearishProb}%` }}
                    className="bg-[#F6465D] h-full transition-all duration-300"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                  <div>
                    <span className="text-[#5C6573] text-[10px] block">Struktur</span>
                    <span className="text-[#E6EDF3]">{STRUCTURE_LABEL[quant.marketStructure]}</span>
                  </div>
                  <div>
                    <span className="text-[#5C6573] text-[10px] block">EV / Risk</span>
                    <span
                      className={
                        quant.expectedValueR >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }
                    >
                      {quant.expectedValueR >= 0 ? '+' : ''}
                      {quant.expectedValueR}R · {quant.kellyRiskPct}%
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[#5C6573] text-[10px] block">Z-Score(20)</span>
                    <span className="text-[#E6EDF3]">{quant.zScore20}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Sub-Model Consensus Matrix */}
            {activeAnalysis.ensembleVotes && activeAnalysis.ensembleVotes.length > 0 && (
              <div
                data-testid="ensemble-votes-panel"
                className="p-2.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430] space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[#8B949E] uppercase tracking-wider text-[10px]">
                    Konsensus Sub-Model
                  </span>
                  <span className="font-mono text-sky-400">
                    {activeAnalysis.ensembleAgreement || activeAnalysis.modelUsed}
                  </span>
                </div>
                <div className="divide-y divide-[#1E2430]">
                  {activeAnalysis.ensembleVotes.map((v) => {
                    const mapped = MODEL_DESK_NAMES[v.modelId];
                    const displayLabel = mapped ? mapped.label : v.modelLabel;
                    const displayRole = mapped ? mapped.role : v.role;
                    return (
                      <div
                        key={v.modelId}
                        className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#E6EDF3] truncate">{displayLabel}</div>
                          <div className="text-[10px] text-[#5C6573] truncate">{displayRole}</div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                          {v.status === 'OK' ? (
                            <>
                              <span
                                className={`font-semibold ${
                                  v.signal === 'BUY'
                                    ? 'text-[#0ECB81]'
                                    : v.signal === 'SELL'
                                      ? 'text-[#F6465D]'
                                      : 'text-[#D49B35]'
                                }`}
                              >
                                {v.signal}
                              </span>
                              <span className="text-[#8B949E] w-8 text-right">{v.confidence}%</span>
                            </>
                          ) : (
                            <span className="text-[#5C6573]" title={v.note || 'Tidak aktif'}>
                              N/A
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Executive Summary */}
            <p className="text-xs text-[#C9D1D9] leading-relaxed">
              {cleanSummaryPrefix(activeAnalysis.summary)}
            </p>

            {/* Reasoning list */}
            <ul className="space-y-1 text-xs text-[#8B949E]">
              {activeAnalysis.technicalReasoning.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-sky-400 font-mono mt-0.5">›</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            {/* Order / Risk Levels Ledger */}
            <div className="grid grid-cols-2 border border-[#1E2430] rounded-[3px] bg-[#0B0E14] divide-x divide-y divide-[#1E2430] text-xs">
              <div className="px-2.5 py-2 flex justify-between items-center">
                <span className="text-[#8B949E] text-[11px]">Entry</span>
                <span className="font-mono text-[#E6EDF3] font-medium">
                  {formatPrice(symbol, activeAnalysis.entryPrice)}
                </span>
              </div>
              <div className="px-2.5 py-2 flex justify-between items-center">
                <span className="text-[#8B949E] text-[11px]">R:R Ratio</span>
                <span className="font-mono text-sky-400 font-medium">
                  {activeAnalysis.riskRewardRatio}
                </span>
              </div>
              <div className="px-2.5 py-2 flex justify-between items-center">
                <span className="text-[#8B949E] text-[11px]">Stop Loss</span>
                <span className="font-mono text-[#F6465D] font-medium">
                  {formatPrice(symbol, activeAnalysis.stopLoss)}
                </span>
              </div>
              <div className="px-2.5 py-2 flex justify-between items-center">
                <span className="text-[#8B949E] text-[11px]">Target TP1</span>
                <span className="font-mono text-[#0ECB81] font-medium">
                  {formatPrice(symbol, activeAnalysis.takeProfit1)}
                </span>
              </div>
              <div className="px-2.5 py-2 flex justify-between items-center">
                <span className="text-[#8B949E] text-[11px]">Invalidasi</span>
                <span className="font-mono text-[#8B949E]">
                  {formatPrice(symbol, activeAnalysis.invalidationLevel)}
                </span>
              </div>
              <div className="px-2.5 py-2 flex justify-between items-center">
                <span className="text-[#8B949E] text-[11px]">Target TP2</span>
                <span className="font-mono text-[#0ECB81] font-medium">
                  {formatPrice(symbol, activeAnalysis.takeProfit2)}
                </span>
              </div>
            </div>

            {/* 6-Step Forecast Trajectory Table */}
            {activeAnalysis.predictedTrajectory.length > 0 && (
              <div className="pt-2 border-t border-[#1E2430] space-y-2">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-mono text-[#5C6573]">
                  <span>Proyeksi 6 Candle ({timeframe})</span>
                  <span className="truncate max-w-[170px]">{activeAnalysis.modelUsed}</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono">
                  {activeAnalysis.predictedTrajectory.map((pt) => (
                    <div
                      key={pt.step}
                      className="px-2 py-1.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430]"
                    >
                      <div className="text-[10px] text-[#5C6573]">{pt.label}</div>
                      <div className="text-[#E6EDF3] font-semibold mt-0.5">
                        {formatPrice(symbol, pt.price)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
