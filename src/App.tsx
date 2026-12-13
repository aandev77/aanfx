import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { TopNav, type NavTab } from './components/TopNav';
import { TradingViewChart, type ChartOverlays } from './components/TradingViewChart';
import { AIAnalystPanel } from './components/AIAnalystPanel';
import { TechnicalSignalsCard } from './components/TechnicalSignalsCard';
import { IndicatorMatrixView } from './components/IndicatorMatrixView';
import { AIHistoryView } from './components/AIHistoryView';
import { LiquidationHeatmapView } from './components/LiquidationHeatmapView';
import { FundamentalNewsView } from './components/FundamentalNewsView';
import type {
  AIAnalysisResult,
  Candle,
  IndicatorSeries,
  SymbolCode,
  TechnicalSnapshot,
  TickerQuote,
  Timeframe,
} from './types/trading';
import { computeIndicatorSeries, computeTechnicalSnapshot } from './utils/indicators';
import {
  SYMBOL_SPECS,
  TIMEFRAME_SECONDS,
  formatPrice,
  roundPrice,
} from './utils/marketFormat';
import {
  buildQuantConsistentPrediction,
  computeQuantProbabilityMetrics,
  shouldInvalidateOrReverseThesis,
} from './utils/quantModel';
import { readSsePost } from './utils/sseClient';

const TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
const HISTORY_STORAGE_KEY = 'aanfx_signal_history_v1';
const WS_ENDPOINTS = [
  'wss://data-stream.binance.vision/stream?streams=btcusdt@bookTicker/btcusdt@ticker/btcusdt@trade/paxgusdt@bookTicker/paxgusdt@ticker/paxgusdt@trade',
  'wss://stream.binance.com:9443/stream?streams=btcusdt@bookTicker/btcusdt@ticker/btcusdt@trade/paxgusdt@bookTicker/paxgusdt@ticker/paxgusdt@trade',
];

function loadSavedHistory(): AIAnalysisResult[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AIAnalysisResult[];
    return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('terminal');
  const [symbol, setSymbol] = useState<SymbolCode>('XAUUSD');
  const [timeframe, setTimeframe] = useState<Timeframe>('H1');
  const [overlays, setOverlays] = useState<ChartOverlays>({
    ema: true,
    bollinger: true,
    fib: true,
    pivots: true,
    rsi: true,
    macd: true,
    aiForecast: true,
  });

  const [quotes, setQuotes] = useState<Record<SymbolCode, TickerQuote | null>>({
    XAUUSD: null,
    BTCUSD: null,
  });
  const [candleData, setCandleData] = useState<{
    symbol: SymbolCode;
    timeframe: Timeframe;
    items: Candle[];
  }>({ symbol: 'XAUUSD', timeframe: 'H1', items: [] });
  const candles =
    candleData.symbol === symbol && candleData.timeframe === timeframe
      ? candleData.items
      : [];

  const [marketLoading, setMarketLoading] = useState(true);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [feedStatus, setFeedStatus] = useState<'live' | 'polling' | 'offline'>('polling');

  const [thesesByKey, setThesesByKey] = useState<Record<string, AIAnalysisResult>>({});
  const [aiHistory, setAiHistory] = useState<AIAnalysisResult[]>(() => loadSavedHistory());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStatusText, setAiStatusText] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const activeKey = `${symbol}:${timeframe}`;
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const autoAnalyzedKeysRef = useRef<Set<string>>(new Set());
  const lastCandleCountRef = useRef<Record<string, number>>({});
  const symbolRef = useRef<SymbolCode>(symbol);
  symbolRef.current = symbol;
  const timeframeRef = useRef<Timeframe>(timeframe);
  timeframeRef.current = timeframe;
  const wsConnectedRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(aiHistory.slice(0, 30)));
    } catch {
      // Ignore storage quota errors
    }
  }, [aiHistory]);

  const fetchSnapshot = useCallback(async (sym: SymbolCode, tf: Timeframe, silent = false) => {
    if (!silent) {
      setMarketLoading(true);
      setMarketError(null);
    }
    try {
      const res = await fetch(`/api/market/snapshot?symbol=${sym}&timeframe=${tf}`);
      const data = (await res.json()) as {
        quote?: TickerQuote;
        candles?: Candle[];
        error?: string;
      };
      if (!res.ok || !data.quote || !data.candles) {
        if (!silent) {
          setMarketError(data.error || `Gagal memuat feed real-time untuk ${sym}.`);
          setFeedStatus('offline');
        }
        return;
      }
      setQuotes((prev) => ({ ...prev, [sym]: data.quote! }));
      setCandleData({ symbol: sym, timeframe: tf, items: data.candles });
      if (!wsConnectedRef.current) setFeedStatus('polling');
    } catch {
      if (!silent) {
        setMarketError(`Tidak dapat terhubung ke server feed real-time untuk ${sym}.`);
        setFeedStatus('offline');
      }
    } finally {
      if (!silent) setMarketLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot(symbol, timeframe);
    const other: SymbolCode = symbol === 'XAUUSD' ? 'BTCUSD' : 'XAUUSD';
    fetch(`/api/market/snapshot?symbol=${other}&timeframe=H1`)
      .then((r) => r.json())
      .then((d: { quote?: TickerQuote }) => {
        if (d.quote) setQuotes((prev) => ({ ...prev, [other]: d.quote! }));
      })
      .catch(() => {});
  }, [symbol, timeframe, fetchSnapshot]);

  // Merge optional local server history on initial mount
  useEffect(() => {
    fetch('/api/ai/history')
      .then((r) => r.json())
      .then((d: { history?: AIAnalysisResult[] }) => {
        if (Array.isArray(d.history) && d.history.length > 0) {
          setAiHistory((prev) => {
            const seen = new Set(prev.map((x) => x.id));
            const merged = [...prev];
            for (const item of d.history!) {
              if (!seen.has(item.id)) merged.push(item);
            }
            return merged.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
          });
        }
      })
      .catch(() => {});
  }, []);

  // Direct browser WebSocket stream (Vercel-compatible) + REST polling fallback
  useEffect(() => {
    let ws: WebSocket | null = null;
    let endpointIdx = 0;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const url = WS_ENDPOINTS[endpointIdx % WS_ENDPOINTS.length];
      try {
        ws = new WebSocket(url);
      } catch {
        endpointIdx += 1;
        reconnectTimer = window.setTimeout(connect, 3000);
        return;
      }

      ws.onopen = () => {
        if (unmounted) return;
        wsConnectedRef.current = true;
        setFeedStatus('live');
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as {
            stream?: string;
            data?: Record<string, string | number>;
          };
          const stream = msg.stream || '';
          const d = msg.data;
          if (!d) return;

          const targetSym: SymbolCode = stream.startsWith('paxgusdt') ? 'XAUUSD' : 'BTCUSD';

          if (stream.endsWith('@bookTicker')) {
            const bid = roundPrice(targetSym, Number(d.b));
            const ask = roundPrice(targetSym, Number(d.a));
            if (Number.isFinite(bid) && Number.isFinite(ask)) {
              setQuotes((prev) => {
                const cur = prev[targetSym];
                if (!cur) return prev;
                return {
                  ...prev,
                  [targetSym]: {
                    ...cur,
                    bid,
                    ask,
                    spreadPoints: Math.max(
                      0,
                      Math.round((ask - bid) / SYMBOL_SPECS[targetSym].pipStep)
                    ),
                    updatedAt: Date.now(),
                  },
                };
              });
            }
          } else if (stream.endsWith('@ticker')) {
            const last = roundPrice(targetSym, Number(d.c));
            const changePct = Number(Number(d.P).toFixed(2));
            const high24h = roundPrice(targetSym, Number(d.h));
            const low24h = roundPrice(targetSym, Number(d.l));
            const vol24h = Number(d.q);
            if (Number.isFinite(last)) {
              setQuotes((prev) => {
                const cur = prev[targetSym];
                if (!cur) return prev;
                return {
                  ...prev,
                  [targetSym]: {
                    ...cur,
                    last,
                    change24hPct: changePct,
                    high24h,
                    low24h,
                    volume24h: vol24h,
                    updatedAt: Date.now(),
                  },
                };
              });
            }
          } else if (stream.endsWith('@trade')) {
            const price = roundPrice(targetSym, Number(d.p));
            const qty = Number(d.q || 0);
            const eventMs = Number(d.T || d.E || Date.now());
            if (!Number.isFinite(price)) return;

            setQuotes((prev) => {
              const cur = prev[targetSym];
              if (!cur) return prev;
              return {
                ...prev,
                [targetSym]: {
                  ...cur,
                  last: price,
                  updatedAt: Date.now(),
                },
              };
            });

            if (targetSym === symbolRef.current) {
              const activeTf = timeframeRef.current;
              const tfSec = TIMEFRAME_SECONDS[activeTf];
              const barTime = Math.floor(eventMs / 1000 / tfSec) * tfSec;
              setCandleData((prev) => {
                if (prev.symbol !== targetSym || prev.timeframe !== activeTf || prev.items.length === 0) {
                  return prev;
                }
                const lastBar = prev.items[prev.items.length - 1];
                if (barTime > lastBar.time) {
                  const nextBar: Candle = {
                    time: barTime,
                    open: lastBar.close,
                    high: Math.max(lastBar.close, price),
                    low: Math.min(lastBar.close, price),
                    close: price,
                    volume: Number(qty.toFixed(2)),
                  };
                  const nextItems = [...prev.items, nextBar];
                  if (nextItems.length > 320) nextItems.shift();
                  return { ...prev, items: nextItems };
                }
                if (barTime === lastBar.time) {
                  const updatedBar: Candle = {
                    ...lastBar,
                    close: price,
                    high: Math.max(lastBar.high, price),
                    low: Math.min(lastBar.low, price),
                    volume: Number((lastBar.volume + qty).toFixed(2)),
                  };
                  const nextItems = [...prev.items];
                  nextItems[nextItems.length - 1] = updatedBar;
                  return { ...prev, items: nextItems };
                }
                return prev;
              });
            }
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        wsConnectedRef.current = false;
        if (unmounted) return;
        setFeedStatus('polling');
        endpointIdx += 1;
        reconnectTimer = window.setTimeout(connect, 3000);
      };

      ws.onerror = () => {
        try {
          ws?.close();
        } catch {
          // Ignore
        }
      };
    };

    connect();

    // Silent REST fallback poll if WebSocket is unavailable
    const pollTimer = window.setInterval(() => {
      if (!wsConnectedRef.current) {
        void fetchSnapshot(symbolRef.current, timeframeRef.current, true);
      }
    }, 6000);

    return () => {
      unmounted = true;
      wsConnectedRef.current = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(pollTimer);
      try {
        ws?.close();
      } catch {
        // Ignore
      }
    };
  }, [fetchSnapshot]);

  const { series, snapshot } = useMemo<{
    series: IndicatorSeries;
    snapshot: TechnicalSnapshot;
  }>(() => {
    const s = computeIndicatorSeries(candles);
    const snap = computeTechnicalSnapshot(symbol, timeframe, candles, s);
    return { series: s, snapshot: snap };
  }, [candles, symbol, timeframe]);

  // Live Quantitative & Probabilistic Thesis (instant + stays locked until invalidation or severe structural flip)
  const storedThesis = thesesByKey[activeKey] ?? null;
  const activeThesis = useMemo<AIAnalysisResult | null>(() => {
    if (candles.length < 30) return storedThesis;
    return buildQuantConsistentPrediction({
      symbol,
      timeframe,
      candles,
      series,
      snapshot,
      previousThesis: storedThesis,
    });
  }, [candles, symbol, timeframe, series, snapshot, storedThesis]);

  const runAnalysis = useCallback(
    async (forceRefresh = false, isUserTriggered = false) => {
      const targetSym = symbol;
      const targetTf = timeframe;
      const targetKey = `${targetSym}:${targetTf}`;

      if (inFlightKeysRef.current.has(targetKey)) return;
      inFlightKeysRef.current.add(targetKey);

      setAiLoading(true);
      setAiError(null);
      setAiStatusText(`Menyelaraskan probabilitas & struktur ${targetSym} ${targetTf}...`);
      try {
        const data = await readSsePost<{
          analysis?: AIAnalysisResult;
          history?: AIAnalysisResult[];
        }>({
          url: '/api/ai/analyze',
          body: {
            symbol: targetSym,
            timeframe: targetTf,
            forceRefresh,
            previousThesis: thesesByKey[targetKey] ?? null,
          },
          onStatus: (msg) => setAiStatusText(msg),
        });

        if (!data.analysis) {
          if (isUserTriggered) setAiError('Sinkronisasi riset selesai tanpa payload hasil.');
          return;
        }

        const completedAnalysis = data.analysis;
        setThesesByKey((prev) => ({
          ...prev,
          [targetKey]: completedAnalysis,
        }));
        setAiHistory((prev) => {
          const filtered = prev.filter((item) => item.id !== completedAnalysis.id);
          return [completedAnalysis, ...filtered].slice(0, 30);
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Koneksi ke layanan riset pasar terputus.';
        const isMissingKey = msg.includes('GEMINI_API_KEY');
        if (isUserTriggered || !isMissingKey) {
          setAiError(msg);
        }
      } finally {
        inFlightKeysRef.current.delete(targetKey);
        setAiLoading(false);
        setAiStatusText(null);
      }
    },
    [symbol, timeframe, thesesByKey]
  );

  // Automatic self-updating thesis across symbol/timeframe changes & structural reversals
  useEffect(() => {
    if (candles.length < 30 || marketLoading) return;
    const key = `${symbol}:${timeframe}`;

    const currentStored = thesesByKey[key];
    const quantMetrics = computeQuantProbabilityMetrics(candles, series, snapshot);
    const lockCheck = shouldInvalidateOrReverseThesis(
      currentStored,
      snapshot.lastPrice,
      quantMetrics
    );

    const prevCount = lastCandleCountRef.current[key] ?? candles.length;
    const candleClosed = candles.length > prevCount;
    lastCandleCountRef.current[key] = candles.length;

    const needsInitial = !autoAnalyzedKeysRef.current.has(key) && !currentStored;
    const needsAutoReversal =
      Boolean(currentStored) &&
      !lockCheck.keepLocked &&
      lockCheck.reason === 'REVERSED_ON_INVALIDATION';

    if (needsInitial || (candleClosed && needsAutoReversal) || needsAutoReversal) {
      autoAnalyzedKeysRef.current.add(key);
      void runAnalysis(true, false);
    }
  }, [
    candles,
    marketLoading,
    symbol,
    timeframe,
    series,
    snapshot,
    thesesByKey,
    runAnalysis,
  ]);

  const activeQuote = quotes[symbol];

  return (
    <div className="min-h-screen bg-[#080A0F] text-[#E6EDF3] flex flex-col">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onRunAiAnalysis={() => void runAnalysis(true, true)}
        aiLoading={aiLoading}
        feedStatus={feedStatus}
      />

      <main className="flex-1">
        {activeTab === 'terminal' && (
          <div className="max-w-[1640px] mx-auto px-3 md:px-5 py-2.5 space-y-2.5">
            {/* Compact Instrument & Control Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
              {/* Symbol Switcher */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(['XAUUSD', 'BTCUSD'] as SymbolCode[]).map((sym) => {
                  const q = quotes[sym];
                  const isActive = symbol === sym;
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setSymbol(sym)}
                      className={`px-3 py-1.5 rounded-[3px] border text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#161B22] border-sky-500/50 text-[#E6EDF3]'
                          : 'bg-[#0B0E14] border-[#1E2430] text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#2D3543]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-bold tracking-wide">{sym}</span>
                        {q ? (
                          <>
                            <span className="font-mono text-xs font-semibold text-[#E6EDF3]">
                              {formatPrice(sym, q.last)}
                            </span>
                            <span
                              className={`font-mono text-[11px] ${
                                q.change24hPct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                              }`}
                            >
                              {q.change24hPct >= 0 ? '+' : ''}
                              {q.change24hPct.toFixed(2)}%
                            </span>
                          </>
                        ) : (
                          <span className="font-mono text-xs text-[#5C6573]">Memuat...</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Timeframe Selector */}
              <div
                className="flex items-center gap-0.5 p-0.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430]"
                role="group"
                aria-label="Pilih Timeframe"
              >
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`px-2.5 py-1 text-[11px] font-mono font-medium rounded-[2px] transition-colors cursor-pointer ${
                      timeframe === tf
                        ? 'bg-[#1F2733] text-sky-400'
                        : 'text-[#8B949E] hover:text-[#E6EDF3]'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              {/* Technical Indicator Toggles */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { key: 'ema', label: 'EMA' },
                    { key: 'bollinger', label: 'BB' },
                    { key: 'fib', label: 'Fib' },
                    { key: 'pivots', label: 'Pivot' },
                    { key: 'rsi', label: 'RSI' },
                    { key: 'macd', label: 'MACD' },
                    { key: 'aiForecast', label: 'Proyeksi' },
                  ] as const
                ).map((item) => {
                  const active = overlays[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setOverlays((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                      }
                      className={`px-2 py-1 text-[11px] font-mono font-medium rounded-[3px] border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#161B22] border-[#2D3543] text-[#E6EDF3]'
                          : 'bg-transparent border-[#1E2430] text-[#5C6573] hover:text-[#8B949E]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {marketError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 p-3 rounded-[4px] bg-red-950/30 border border-[#F6465D]/40 text-xs text-red-200"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#F6465D] shrink-0" />
                  <span>{marketError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchSnapshot(symbol, timeframe)}
                  className="px-2.5 py-1 rounded-[3px] bg-red-900/40 hover:bg-red-800/50 text-red-100 font-medium cursor-pointer"
                >
                  Muat Ulang
                </button>
              </div>
            )}

            {/* Main 12-Column TradingView + Quant Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
              {/* TradingView Chart (8 cols) */}
              <div className="lg:col-span-8 space-y-2.5">
                {marketLoading && candles.length === 0 ? (
                  <div className="h-[680px] rounded-[4px] bg-[#0E1117] border border-[#1E2430] animate-pulse" />
                ) : (
                  <TradingViewChart
                    symbol={symbol}
                    timeframe={timeframe}
                    candles={candles}
                    series={series}
                    snapshot={snapshot}
                    overlays={overlays}
                    aiAnalysis={activeThesis}
                  />
                )}
              </div>

              {/* Quant Model & Market Telemetry Sidebar (4 cols) */}
              <div className="lg:col-span-4 space-y-2.5">
                <AIAnalystPanel
                  symbol={symbol}
                  timeframe={timeframe}
                  snapshot={snapshot}
                  analysis={activeThesis}
                  loading={aiLoading}
                  statusText={aiStatusText}
                  error={aiError}
                  onRunAnalysis={() => void runAnalysis(true, true)}
                />

                {activeQuote && (
                  <TechnicalSignalsCard
                    symbol={symbol}
                    timeframe={timeframe}
                    quote={activeQuote}
                    snapshot={snapshot}
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'heatmap' && <LiquidationHeatmapView />}

        {activeTab === 'fundamental' && <FundamentalNewsView />}

        {activeTab === 'indicators' && (
          <IndicatorMatrixView
            onSelectSymbolForChart={(sym) => {
              setSymbol(sym);
              setActiveTab('terminal');
            }}
          />
        )}

        {activeTab === 'ai-history' && (
          <AIHistoryView
            history={aiHistory}
            onInspectInChart={(item) => {
              setSymbol(item.symbol);
              setTimeframe(item.timeframe);
              setThesesByKey((prev) => ({
                ...prev,
                [`${item.symbol}:${item.timeframe}`]: item,
              }));
              setActiveTab('terminal');
            }}
            onGoToTerminal={() => setActiveTab('terminal')}
          />
        )}
      </main>
    </div>
  );
}
