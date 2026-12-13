import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Flame, RefreshCw } from 'lucide-react';
import type { LiquidationHeatmapData } from '../types/trading';

const INTERVALS: Array<{ id: '15m' | '1h' | '4h'; label: string }> = [
  { id: '15m', label: '15 Menit (24 Jam)' },
  { id: '1h', label: '1 Jam (4 Hari)' },
  { id: '4h', label: '4 Jam (16 Hari)' },
];

/**
 * Maps Model-3 intensity [0..1] to CoinGlass-style Viridis thermal ramp
 */
function intensityToColor(val: number): string {
  const v = Math.max(0, Math.min(1, val));
  if (v < 0.04) return '#100C24';
  if (v < 0.22) {
    const t = (v - 0.04) / 0.18;
    const r = Math.round(18 + t * 14);
    const g = Math.round(14 + t * 65);
    const b = Math.round(46 + t * 72);
    return `rgb(${r},${g},${b})`;
  }
  if (v < 0.5) {
    const t = (v - 0.22) / 0.28;
    const r = Math.round(32 + t * 18);
    const g = Math.round(79 + t * 92);
    const b = Math.round(118 + t * 12);
    return `rgb(${r},${g},${b})`;
  }
  if (v < 0.78) {
    const t = (v - 0.5) / 0.28;
    const r = Math.round(50 + t * 125);
    const g = Math.round(171 + t * 50);
    const b = Math.round(130 - t * 70);
    return `rgb(${r},${g},${b})`;
  }
  const t = (v - 0.78) / 0.22;
  const r = Math.round(175 + t * 78);
  const g = Math.round(221 + t * 14);
  const b = Math.round(60 - t * 23);
  return `rgb(${r},${g},${b})`;
}

interface HoverInfo {
  x: number;
  y: number;
  price: number;
  distPct: number;
  estUsd: number;
  side: 'Short Liquidation' | 'Long Liquidation';
  intensity: number;
}

export function LiquidationHeatmapView() {
  const [interval, setIntervalState] = useState<'15m' | '1h' | '4h'>('15m');
  const [data, setData] = useState<LiquidationHeatmapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hasDataRef = useRef(false);

  const loadHeatmap = useCallback(async (tf: '15m' | '1h' | '4h', force = false) => {
    if (!hasDataRef.current) setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/derivatives/liquidation-heatmap?interval=${tf}${force ? '&refresh=1' : ''}`
      );
      const json = (await res.json()) as {
        heatmap?: LiquidationHeatmapData;
        error?: string;
      };
      if (!res.ok || !json.heatmap) {
        setError(json.error || 'Gagal memuat BTC Liquidation Heatmap.');
        return;
      }
      hasDataRef.current = true;
      setData(json.heatmap);
    } catch {
      setError('Koneksi ke server derivatif terputus.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHeatmap(interval, false);
    const timer = window.setInterval(() => {
      void loadHeatmap(interval, false);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [interval, loadHeatmap]);

  const drawHeatmap = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || !data) return;

    const width = Math.max(320, wrap.clientWidth);
    const height = 520;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padTop = 14;
    const padLeft = 10;
    const padBottom = 28;
    const rightAxisW = 74;
    const cumBarW = 68;
    const plotW = Math.max(120, width - padLeft - rightAxisW - cumBarW);
    const plotH = height - padTop - padBottom;

    ctx.fillStyle = '#0B0E14';
    ctx.fillRect(0, 0, width, height);

    const rows = data.priceLevels.length;
    const cols = data.grid.length;
    if (rows === 0 || cols === 0) return;

    const cellW = plotW / cols;
    const cellH = plotH / rows;

    // 1. Draw heatmap thermal cells (row 0 = minPrice at bottom, row rows-1 = maxPrice at top)
    for (let t = 0; t < cols; t++) {
      const colData = data.grid[t];
      const x = padLeft + t * cellW;
      for (let p = 0; p < rows; p++) {
        const y = padTop + (rows - 1 - p) * cellH;
        ctx.fillStyle = intensityToColor(colData[p] ?? 0);
        ctx.fillRect(x, y, Math.ceil(cellW + 0.5), Math.ceil(cellH + 0.5));
      }
    }

    // Helper: map price -> canvas Y
    const priceSpan = Math.max(1, data.maxPrice - data.minPrice);
    const priceToY = (price: number) =>
      padTop + ((data.maxPrice - price) / priceSpan) * plotH;

    // 2. Draw right-side cumulative liquidation depth bars
    const maxCum = Math.max(1, ...data.cumulativeUsdByLevel);
    const barStartX = padLeft + plotW + 4;
    for (let p = 0; p < rows; p++) {
      const y = padTop + (rows - 1 - p) * cellH;
      const lvlPrice = data.priceLevels[p];
      const norm = (data.cumulativeUsdByLevel[p] ?? 0) / maxCum;
      const bw = norm * (cumBarW - 8);
      ctx.fillStyle =
        lvlPrice >= data.markPrice
          ? 'rgba(244, 63, 94, 0.72)'
          : 'rgba(16, 185, 129, 0.72)';
      ctx.fillRect(barStartX, y + 0.5, bw, Math.max(1.5, cellH - 1));
    }

    // 3. Draw BTC Futures candlestick overlay
    const candleW = Math.max(2, Math.min(8, cellW * 0.65));
    for (let i = 0; i < data.candles.length; i++) {
      const c = data.candles[i];
      const cx = padLeft + (i + 0.5) * cellW;
      const yH = priceToY(c.high);
      const yL = priceToY(c.low);
      const yO = priceToY(c.open);
      const yC = priceToY(c.close);
      const up = c.close >= c.open;

      ctx.strokeStyle = up ? 'rgba(226, 232, 240, 0.85)' : 'rgba(248, 113, 113, 0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, yH);
      ctx.lineTo(cx, yL);
      ctx.stroke();

      ctx.fillStyle = up ? '#E2E8F0' : '#EF4444';
      const top = Math.min(yO, yC);
      const bodyH = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillRect(cx - candleW / 2, top, candleW, bodyH);
    }

    // 4. Draw Mark Price horizontal dashed line
    const markY = priceToY(data.markPrice);
    ctx.save();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, markY);
    ctx.lineTo(padLeft + plotW, markY);
    ctx.stroke();
    ctx.restore();

    // 5. Right price scale ticks
    ctx.fillStyle = '#94A3B8';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    const labelX = padLeft + plotW + cumBarW + 6;
    const tickCount = 7;
    for (let i = 0; i <= tickCount; i++) {
      const p = data.minPrice + (priceSpan * i) / tickCount;
      const y = priceToY(p);
      ctx.fillText(`$${Math.round(p).toLocaleString('en-US')}`, labelX, y + 3);
    }

    // Mark Price pill on axis
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(labelX - 3, markY - 9, rightAxisW - 4, 18);
    ctx.fillStyle = '#090D16';
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillText(
      `$${Math.round(data.markPrice).toLocaleString('en-US')}`,
      labelX,
      markY + 4
    );

    // 6. Bottom time ticks
    ctx.fillStyle = '#64748B';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const timeTicks = 6;
    for (let i = 0; i < timeTicks; i++) {
      const idx = Math.min(
        data.candles.length - 1,
        Math.round((i / (timeTicks - 1)) * (data.candles.length - 1))
      );
      const c = data.candles[idx];
      if (!c) continue;
      const d = new Date(c.time * 1000);
      const lbl = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      ctx.fillText(lbl, padLeft + (idx + 0.5) * cellW, height - 9);
    }
  }, [data]);

  useEffect(() => {
    drawHeatmap();
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => drawHeatmap());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [drawHeatmap]);

  function handleMouseMove(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!data || !canvasRef.current || !wrapRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const padTop = 14;
    const padLeft = 10;
    const padBottom = 28;
    const rightAxisW = 74;
    const cumBarW = 68;
    const plotW = Math.max(120, rect.width - padLeft - rightAxisW - cumBarW);
    const plotH = 520 - padTop - padBottom;

    if (x < padLeft || x > padLeft + plotW || y < padTop || y > padTop + plotH) {
      setHoverInfo(null);
      return;
    }

    const colIdx = Math.min(
      data.grid.length - 1,
      Math.max(0, Math.floor(((x - padLeft) / plotW) * data.grid.length))
    );
    const rowFromTop = Math.floor(((y - padTop) / plotH) * data.priceLevels.length);
    const rowIdx = Math.min(
      data.priceLevels.length - 1,
      Math.max(0, data.priceLevels.length - 1 - rowFromTop)
    );

    const price = data.priceLevels[rowIdx];
    const estUsd = data.cumulativeUsdByLevel[rowIdx] ?? 0;
    const intensity = data.grid[colIdx]?.[rowIdx] ?? 0;
    const distPct = ((price - data.markPrice) / data.markPrice) * 100;

    setHoverInfo({
      x,
      y,
      price,
      distPct,
      estUsd,
      side: price >= data.markPrice ? 'Short Liquidation' : 'Long Liquidation',
      intensity,
    });
  }

  return (
    <div className="max-w-[1640px] mx-auto px-3 md:px-5 py-3 space-y-3">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
        <div>
          <h1 className="text-sm font-semibold text-[#E6EDF3] flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#D49B35]" />
            BTC Liquidation Heatmap · Model 3
          </h1>
          <p className="text-[11px] text-[#8B949E] mt-0.5">
            Pemetaan klaster likuidasi leverage 10x–100x secara real-time dari Open Interest, Funding Rate, dan Orderbook Futures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 rounded-[3px] bg-[#0B0E14] border border-[#1E2430]">
            {INTERVALS.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => setIntervalState(tf.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-[2px] transition-colors cursor-pointer ${
                  interval === tf.id
                    ? 'bg-[#1F2733] text-sky-400'
                    : 'text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadHeatmap(interval, true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-[3px] bg-[#161B22] border border-[#2D3543] text-[#C9D1D9] hover:text-[#E6EDF3] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Perbarui
          </button>

          <a
            href="https://www.coinglass.com/LiquidationHeatMap/BTC?model=3"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-[3px] bg-[#161B22] border border-[#2D3543] text-[#D49B35] hover:border-[#D49B35]/50 transition-colors"
          >
            CoinGlass Model 3
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 p-3 rounded-[4px] bg-red-950/30 border border-[#F6465D]/40 text-xs text-red-200"
        >
          <AlertCircle className="w-4 h-4 text-[#F6465D] shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Telemetry Strip */}
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          <div className="p-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">BTC Mark Price</div>
            <div className="text-sm font-mono font-bold text-[#D49B35] mt-0.5 tabular-nums">
              ${data.markPrice.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
            </div>
          </div>

          <div className="p-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">Open Interest</div>
            <div className="text-sm font-mono font-bold text-[#E6EDF3] mt-0.5 tabular-nums">
              {Math.round(data.openInterestBtc).toLocaleString('en-US')} BTC · $
              {(data.openInterestUsd / 1e9).toFixed(2)}B
            </div>
          </div>

          <div className="p-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">Funding Rate</div>
            <div
              className={`text-sm font-mono font-bold mt-0.5 tabular-nums ${
                data.fundingRatePct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
              }`}
            >
              {data.fundingRatePct >= 0 ? '+' : ''}
              {data.fundingRatePct.toFixed(4)}%
            </div>
          </div>

          <div className="p-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">Rasio Long / Short</div>
            <div className="text-sm font-mono font-bold text-[#E6EDF3] mt-0.5 tabular-nums">
              <span className="text-[#0ECB81]">{data.longRatioPct.toFixed(1)}%</span> /{' '}
              <span className="text-[#F6465D]">{data.shortRatioPct.toFixed(1)}%</span>
            </div>
          </div>

          <div className="p-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">Magnet Short Liq (Atas)</div>
            <div className="text-sm font-mono font-bold text-[#F6465D] mt-0.5 tabular-nums">
              {data.topShortCluster
                ? `$${Math.round(data.topShortCluster.price).toLocaleString('en-US')} ($${(data.topShortCluster.estimatedUsd / 1e6).toFixed(1)}M)`
                : '—'}
            </div>
          </div>

          <div className="p-2.5 rounded-[4px] bg-[#0E1117] border border-[#1E2430]">
            <div className="text-[10px] uppercase tracking-wider text-[#5C6573]">Magnet Long Liq (Bawah)</div>
            <div className="text-sm font-mono font-bold text-[#0ECB81] mt-0.5 tabular-nums">
              {data.topLongCluster
                ? `$${Math.round(data.topLongCluster.price).toLocaleString('en-US')} ($${(data.topLongCluster.estimatedUsd / 1e6).toFixed(1)}M)`
                : '—'}
            </div>
          </div>
        </div>
      )}

      {/* Canvas Heatmap Container */}
      <div className="rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 border-b border-[#1E2430] bg-[#0B0E14] text-xs">
          <div className="flex items-center gap-3 text-[#C9D1D9]">
            <span className="font-semibold text-[#E6EDF3]">Likuiditas Konsentrasi Leverage</span>
            <span className="text-[#5C6573]">·</span>
            <span className="text-[11px] text-[#8B949E]">
              Rendah <span className="inline-block w-16 h-2 align-middle mx-1 rounded-sm bg-gradient-to-r from-[#120E2E] via-[#36B37E] to-[#FDE725]" /> Tinggi
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#5C6573]">
            {data?.source || 'Model-3 Live · Derivasi Open Interest, Funding Rate & Orderbook'}
          </span>
        </div>

        <div ref={wrapRef} className="relative w-full min-h-[520px]">
          {loading && !data ? (
            <div className="h-[520px] animate-pulse bg-slate-900/60" />
          ) : (
            <canvas
              ref={canvasRef}
              data-testid="liquidation-heatmap-canvas"
              onMouseMove={handleMouseMove}
              onMouseLeave={() => setHoverInfo(null)}
              className="block w-full cursor-crosshair"
            />
          )}

          {hoverInfo && (
            <div
              className="pointer-events-none absolute z-10 px-2.5 py-1.5 rounded-[3px] bg-[#0B0E14]/95 border border-[#2D3543] text-[11px] font-mono shadow-lg space-y-0.5"
              style={{
                left: Math.min(hoverInfo.x + 14, (wrapRef.current?.clientWidth ?? 500) - 210),
                top: Math.max(12, hoverInfo.y - 48),
              }}
            >
              <div className="font-semibold text-[#E6EDF3]">
                Harga: ${Math.round(hoverInfo.price).toLocaleString('en-US')} (
                {hoverInfo.distPct >= 0 ? '+' : ''}
                {hoverInfo.distPct.toFixed(2)}%)
              </div>
              <div className="text-[#8B949E]">{hoverInfo.side}</div>
              <div className="text-[#D49B35]">
                Est. Likuidasi: ${(hoverInfo.estUsd / 1e6).toFixed(2)}M
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
