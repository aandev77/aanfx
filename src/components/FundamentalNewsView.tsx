import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  ExternalLink,
  Newspaper,
  RefreshCw,
} from 'lucide-react';
import type {
  FundamentalAnalysisResult,
  NewsItem,
} from '../types/trading';
import { readSsePost, sanitizeExternalUrl } from '../utils/sseClient';

type NewsFilter = 'ALL' | 'BTC' | 'USD';

const FILTER_TABS: Array<{ id: NewsFilter; label: string }> = [
  { id: 'ALL', label: 'Semua' },
  { id: 'BTC', label: 'Bitcoin (BTC)' },
  { id: 'USD', label: 'USD · Fed · Gold' },
];

const FUNDAMENTAL_MODEL_NAMES: Record<string, string> = {
  'gemini-4-hydrogen': 'Desk Makro & Geopolitik',
  'gemini-3.5-flash-lite': 'Sentimen Berita Live',
  'gemini-decision-1': 'Klasifikasi Rejim Makro',
};

function cleanMacroSummary(text: string): string {
  return text.replace(/^\[Konsensus Multi-AI:\s*/i, '[Konsensus ');
}

function formatRelativeTime(ts: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m lalu`;
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) return `${diffHour}j lalu`;
  return `${Math.round(diffHour / 24)}h lalu`;
}

export function FundamentalNewsView() {
  const [topic, setTopic] = useState<NewsFilter>('ALL');
  const [items, setItems] = useState<NewsItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<FundamentalAnalysisResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const loadNews = useCallback(async (filter: NewsFilter, force = false) => {
    setFeedLoading(true);
    setFeedError(null);
    try {
      const res = await fetch(
        `/api/news/feed?topic=${filter}${force ? '&refresh=1' : ''}`
      );
      const data = (await res.json()) as { items?: NewsItem[]; error?: string };
      if (!res.ok || !Array.isArray(data.items)) {
        setFeedError(data.error || 'Gagal memuat berita pasar BTC & USD.');
        return;
      }
      setItems(data.items);
    } catch {
      setFeedError('Tidak dapat terhubung ke server feed berita.');
    } finally {
      setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNews(topic, false);
  }, [topic, loadNews]);

  async function runFundamentalAnalysis(focusHeadline?: string) {
    setAiLoading(true);
    setAiError(null);
    setAiStatus('Mengumpulkan headline makro USD & BTC terkini...');
    try {
      const res = await readSsePost<{ fundamental: FundamentalAnalysisResult }>({
        url: '/api/news/analyze',
        body: focusHeadline ? { focusHeadline } : {},
        onStatus: (msg) => setAiStatus(msg),
      });
      setAnalysis(res.fundamental);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Gagal menjalankan evaluasi sentimen makro.'
      );
    } finally {
      setAiLoading(false);
      setAiStatus(null);
    }
  }

  return (
    <div className="max-w-[1640px] mx-auto px-3 md:px-5 py-3 space-y-3">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
        <div>
          <h1 className="text-sm font-semibold text-[#E6EDF3] flex items-center gap-2">
            <Newspaper className="w-4 h-4 text-sky-400" />
            Riset Makro &amp; Feed Berita Real-Time (BTC · USD · XAU)
          </h1>
          <p className="text-[11px] text-[#8B949E] mt-0.5">
            Agregasi berita Fed, CPI, NFP, Treasury, dan Bitcoin beserta pemetaan dampak lintas aset.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430]">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTopic(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-[2px] transition-colors cursor-pointer ${
                  topic === tab.id
                    ? 'bg-[#1F2733] text-sky-400'
                    : 'text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadNews(topic, true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-[3px] bg-[#161B22] border border-[#2D3543] text-[#C9D1D9] hover:text-[#E6EDF3] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Segarkan
          </button>

          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void runFundamentalAnalysis()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-[3px] bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 disabled:opacity-50 text-sky-300 transition-colors cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            {aiLoading ? 'Mengevaluasi...' : 'Analisa Dampak Makro'}
          </button>
        </div>
      </div>

      {/* Main 12-col grid: Macro Brief (5 cols) + Breaking News Feed (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Macro Evaluation Panel */}
        <section
          aria-label="Ringkasan Dampak Fundamental"
          className="lg:col-span-5 rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-[#0B0E14] border-b border-[#1E2430] flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
              Ringkasan Dampak Makro
            </h2>
            {analysis && (
              <span className="text-[10px] font-mono text-[#5C6573]">
                {analysis.modelUsed}
              </span>
            )}
          </div>

          <div className="p-3.5 space-y-3">
            {aiError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-2.5 rounded-[3px] bg-red-950/30 border border-[#F6465D]/40 text-xs text-red-200"
              >
                <AlertCircle className="w-3.5 h-3.5 text-[#F6465D] shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            {aiLoading && (
              <div className="space-y-2.5" aria-live="polite">
                <div className="px-3 py-2 rounded-[3px] bg-[#0B0E14] border border-sky-500/30 text-[11px] font-mono text-sky-300">
                  {aiStatus || 'Mengevaluasi sentimen makro lintas aset...'}
                </div>
                <div className="h-24 rounded-[3px] bg-[#161B22] animate-pulse" />
                <div className="h-32 rounded-[3px] bg-[#161B22]/70 animate-pulse" />
              </div>
            )}

            {!aiLoading && !analysis && !aiError && (
              <div className="py-8 px-4 rounded-[3px] border border-dashed border-[#1E2430] text-center space-y-2">
                <p className="text-xs text-[#8B949E] leading-relaxed">
                  Klik <span className="text-[#E6EDF3] font-medium">Analisa Dampak Makro</span> atau pilih{' '}
                  <span className="text-[#E6EDF3] font-medium">Cek Dampak</span> pada headline di samping untuk memetakan bias USD, XAUUSD, dan Bitcoin.
                </p>
              </div>
            )}

            {!aiLoading && analysis && (
              <div className="space-y-3">
                {/* Macro & Asset Impact Matrix */}
                <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#1E2430] rounded-[3px] bg-[#0B0E14] divide-x divide-y sm:divide-y-0 divide-[#1E2430] text-center">
                  <div className="p-2">
                    <div className="text-[10px] text-[#5C6573] uppercase">Rejim</div>
                    <div className="text-xs font-mono font-bold text-[#D49B35] mt-0.5">
                      {analysis.macroRegime}
                    </div>
                  </div>
                  <div className="p-2">
                    <div className="text-[10px] text-[#5C6573] uppercase">USD</div>
                    <div
                      className={`text-xs font-mono font-bold mt-0.5 ${
                        analysis.usdOutlook === 'BULLISH_USD'
                          ? 'text-[#0ECB81]'
                          : analysis.usdOutlook === 'BEARISH_USD'
                            ? 'text-[#F6465D]'
                            : 'text-[#C9D1D9]'
                      }`}
                    >
                      {analysis.usdOutlook.replace('_USD', '')}
                    </div>
                  </div>
                  <div className="p-2">
                    <div className="text-[10px] text-[#5C6573] uppercase">XAUUSD</div>
                    <div
                      className={`text-xs font-mono font-bold mt-0.5 ${
                        analysis.xauusdImpact === 'BULLISH'
                          ? 'text-[#0ECB81]'
                          : analysis.xauusdImpact === 'BEARISH'
                            ? 'text-[#F6465D]'
                            : 'text-[#C9D1D9]'
                      }`}
                    >
                      {analysis.xauusdImpact}
                    </div>
                  </div>
                  <div className="p-2">
                    <div className="text-[10px] text-[#5C6573] uppercase">BTCUSD</div>
                    <div
                      className={`text-xs font-mono font-bold mt-0.5 ${
                        analysis.btcusdImpact === 'BULLISH'
                          ? 'text-[#0ECB81]'
                          : analysis.btcusdImpact === 'BEARISH'
                            ? 'text-[#F6465D]'
                            : 'text-[#C9D1D9]'
                      }`}
                    >
                      {analysis.btcusdImpact}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[#C9D1D9] leading-relaxed">
                  {cleanMacroSummary(analysis.executiveSummary)}
                </p>

                {analysis.ensembleVotes && analysis.ensembleVotes.length > 0 && (
                  <div
                    data-testid="fundamental-ensemble-votes"
                    className="p-2.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430] space-y-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium uppercase tracking-wider text-[10px] text-[#8B949E]">
                        Konsensus Desk Makro
                      </span>
                      <span className="font-mono text-sky-400">
                        {analysis.ensembleAgreement || analysis.modelUsed}
                      </span>
                    </div>
                    <div className="divide-y divide-[#1E2430]">
                      {analysis.ensembleVotes.map((v) => {
                        const label = FUNDAMENTAL_MODEL_NAMES[v.modelId] || v.modelLabel;
                        return (
                          <div
                            key={v.modelId}
                            className="py-1 flex items-center justify-between gap-2"
                          >
                            <span className="text-[#C9D1D9] truncate">{label}</span>
                            {v.status === 'OK' ? (
                              <span className="font-mono tabular-nums text-[#8B949E] shrink-0">
                                {v.macroRegime} · USD {v.usdOutlook.replace('_USD', '')} ·{' '}
                                <span className="text-[#E6EDF3]">{v.confidence}%</span>
                              </span>
                            ) : (
                              <span className="font-mono text-[#5C6573]">N/A</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 pt-2 border-t border-[#1E2430]">
                  <div>
                    <h3 className="text-[10px] font-semibold text-[#D49B35] uppercase tracking-wider mb-1.5">
                      Penggerak USD &amp; Emas (XAUUSD)
                    </h3>
                    <ul className="space-y-1 text-xs text-[#C9D1D9]">
                      {analysis.usdDrivers.map((d, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="text-[#D49B35] font-mono">›</span>
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-[10px] font-semibold text-sky-400 uppercase tracking-wider mb-1.5">
                      Penggerak Bitcoin (BTCUSD)
                    </h3>
                    <ul className="space-y-1 text-xs text-[#C9D1D9]">
                      {analysis.btcDrivers.map((d, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="text-sky-400 font-mono">›</span>
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {analysis.keyCatalysts.length > 0 && (
                  <div className="pt-2.5 border-t border-[#1E2430] space-y-2">
                    <h3 className="text-[10px] font-semibold text-[#8B949E] uppercase tracking-wider">
                      Katalis Utama ({analysis.confidence}% Keyakinan)
                    </h3>
                    <div className="space-y-1.5">
                      {analysis.keyCatalysts.map((c, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430] text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-[#8B949E]">
                              {c.affectedAsset}
                            </span>
                            <span
                              className={`font-mono text-[10px] font-semibold ${
                                c.sentiment === 'BULLISH'
                                  ? 'text-[#0ECB81]'
                                  : c.sentiment === 'BEARISH'
                                    ? 'text-[#F6465D]'
                                    : 'text-[#8B949E]'
                              }`}
                            >
                              {c.sentiment}
                            </span>
                          </div>
                          <div className="font-medium text-[#E6EDF3]">{c.headline}</div>
                          <div className="text-[#8B949E] text-[11px]">{c.note}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Live News Headlines Feed */}
        <section
          aria-label="Daftar Berita Real-Time"
          className="lg:col-span-7 rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden"
        >
          <div className="px-3.5 py-2.5 border-b border-[#1E2430] bg-[#0B0E14] flex items-center justify-between text-xs">
            <span className="font-semibold uppercase tracking-wider text-[#E6EDF3]">
              Headline Terkini ({items.length})
            </span>
            <span className="text-[11px] font-mono text-[#5C6573]">
              Google News · Yahoo Finance · Cointelegraph
            </span>
          </div>

          {feedError && (
            <div
              role="alert"
              className="m-3.5 flex items-center gap-2 p-3 rounded-[3px] bg-red-950/30 border border-[#F6465D]/40 text-xs text-red-200"
            >
              <AlertCircle className="w-4 h-4 text-[#F6465D] shrink-0" />
              <span>{feedError}</span>
            </div>
          )}

          {feedLoading ? (
            <div className="p-3.5 space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 rounded-[3px] bg-[#161B22] animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[#1E2430]">
              {items.map((item) => {
                const safeHref = sanitizeExternalUrl(item.link);
                return (
                  <article
                    key={item.id}
                    className="px-3.5 py-2.5 hover:bg-[#131722] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                        <span
                          className={
                            item.category === 'BTC'
                              ? 'text-sky-400 font-semibold'
                              : item.category === 'USD'
                                ? 'text-[#D49B35] font-semibold'
                                : 'text-[#0ECB81] font-semibold'
                          }
                        >
                          {item.category === 'BOTH' ? 'BTC·USD' : item.category}
                        </span>
                        <span className="text-[#5C6573]">·</span>
                        <span className="text-[#8B949E]">{item.source}</span>
                        <span className="text-[#5C6573]">·</span>
                        <span className="text-[#5C6573]">
                          {formatRelativeTime(item.publishedAt)}
                        </span>
                        {item.isHighImpact && (
                          <>
                            <span className="text-[#5C6573]">·</span>
                            <span className="text-[#F6465D] font-semibold uppercase">
                              High Impact
                            </span>
                          </>
                        )}
                      </div>

                      <h3 className="text-xs font-medium text-[#E6EDF3] leading-snug">
                        {safeHref !== '#' ? (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-sky-400 transition-colors inline-flex items-baseline gap-1.5"
                          >
                            <span>{item.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0 text-[#5C6573]" />
                          </a>
                        ) : (
                          item.title
                        )}
                      </h3>
                    </div>

                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void runFundamentalAnalysis(item.title)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-[3px] bg-[#161B22] border border-[#2D3543] hover:border-sky-500/50 hover:text-sky-300 text-[#C9D1D9] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Cek Dampak
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
