import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Logical,
  type UTCTimestamp,
} from 'lightweight-charts';
import type {
  AIAnalysisResult,
  Candle,
  IndicatorSeries,
  SymbolCode,
  TechnicalSnapshot,
  Timeframe,
} from '../types/trading';
import {
  TIMEFRAME_SECONDS,
  formatLocalClock,
  formatPrice,
  getCandleCloseInfo,
} from '../utils/marketFormat';
import {
  computeManualFibLevels,
  computePositionBox,
  hitTestDrawing,
  logicalToTime,
  timeToLogical,
  type AnchorPoint,
  type ChartDrawing,
  type DrawingToolId,
} from '../utils/chartDrawings';
import { DrawingToolbar } from './DrawingToolbar';

export interface ChartOverlays {
  ema: boolean;
  bollinger: boolean;
  fib: boolean;
  pivots: boolean;
  rsi: boolean;
  macd: boolean;
  aiForecast: boolean;
}

interface TradingViewChartProps {
  symbol: SymbolCode;
  timeframe: Timeframe;
  candles: Candle[];
  series: IndicatorSeries;
  snapshot: TechnicalSnapshot;
  overlays: ChartOverlays;
  aiAnalysis: AIAnalysisResult | null;
}

const DRAWINGS_STORAGE_KEY = 'aanfx_drawings_v1';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const TOOL_HINT: Partial<Record<DrawingToolId, string>> = {
  trendline: 'Garis Tren: klik & tarik atau klik 2 titik (Esc untuk kursor)',
  ray: 'Sinar Tren: klik titik awal & arah (Esc untuk kursor)',
  hline: 'Garis Horizontal: klik pada level harga (Esc untuk kursor)',
  fib: 'Fib Retracement: tarik dari Swing A ke Swing B (Esc untuk kursor)',
  rect: 'Zona Kotak: klik & tarik area S&D (Esc untuk kursor)',
  brush: 'Pena: tahan & gambar bebas di grafik (Esc untuk kursor)',
  long_pos: 'Proyeksi Long: klik Entry & tarik ke Target TP (Esc untuk kursor)',
  short_pos: 'Proyeksi Short: klik Entry & tarik ke Target TP (Esc untuk kursor)',
  eraser: 'Penghapus: klik garis atau objek untuk menghapus (Esc untuk kursor)',
};

export function TradingViewChart({
  symbol,
  timeframe,
  candles,
  series,
  snapshot,
  overlays,
  aiAnalysis,
}: TradingViewChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerRef = useRef<ISeriesApi<'Line'> | null>(null);
  const forecastMidRef = useRef<ISeriesApi<'Line'> | null>(null);
  const forecastUpRef = useRef<ISeriesApi<'Line'> | null>(null);
  const forecastLowRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHistRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const macdLineRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdSignalRef = useRef<ISeriesApi<'Line'> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastDatasetKeyRef = useRef<string>('');

  const candlesRef = useRef<Candle[]>(candles);
  candlesRef.current = candles;
  const symbolRef = useRef<SymbolCode>(symbol);
  symbolRef.current = symbol;
  const timeframeRef = useRef<Timeframe>(timeframe);
  timeframeRef.current = timeframe;

  const [hoveredBar, setHoveredBar] = useState<Candle | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Interactive Drawing State
  const [activeTool, setActiveTool] = useState<DrawingToolId>('cursor');
  const [activeColor, setActiveColor] = useState<string>('#F59E0B');
  const [drawings, setDrawings] = useState<ChartDrawing[]>(() => {
    try {
      const raw = window.localStorage.getItem(DRAWINGS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as ChartDrawing[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [draftDrawing, setDraftDrawing] = useState<ChartDrawing | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    dragged: boolean;
  }>({ active: false, startX: 0, startY: 0, dragged: false });

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAWINGS_STORAGE_KEY, JSON.stringify(drawings));
    } catch {
      // Ignore storage quota errors
    }
  }, [drawings]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // ESC cancels draft or resets active drawing tool back to cursor
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (draftDrawing) {
          setDraftDrawing(null);
          dragStateRef.current.active = false;
        } else if (activeTool !== 'cursor') {
          setActiveTool('cursor');
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTool, draftDrawing]);

  const chartHeight =
    450 + (overlays.rsi ? 115 : 0) + (overlays.macd ? 115 : 0);

  const toPixel = useCallback((pt: AnchorPoint): { x: number; y: number } | null => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const list = candlesRef.current;
    if (!chart || !candleSeries || list.length === 0) return null;
    const logical = timeToLogical(
      pt.time,
      list,
      TIMEFRAME_SECONDS[timeframeRef.current]
    );
    if (logical === null) return null;
    const x = chart.timeScale().logicalToCoordinate(logical as Logical);
    const y = candleSeries.priceToCoordinate(pt.price);
    if (x === null || y === null) return null;
    return { x: Number(x), y: Number(y) };
  }, []);

  const fromPixel = useCallback((x: number, y: number): AnchorPoint | null => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const list = candlesRef.current;
    if (!chart || !candleSeries || list.length === 0) return null;
    const logical = chart.timeScale().coordinateToLogical(x);
    const price = candleSeries.coordinateToPrice(y);
    if (logical === null || price === null) return null;
    const time = logicalToTime(
      Number(logical),
      list,
      TIMEFRAME_SECONDS[timeframeRef.current]
    );
    if (time === null) return null;
    return { time, price: Number(price) };
  }, []);

  const renderDrawings = useCallback(() => {
    const canvas = drawCanvasRef.current;
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    if (!canvas || !chart || !candleSeries) return;

    const paneSize = chart.paneSize(0);
    const plotW = Math.max(0, Math.floor(paneSize.width));
    const plotH = Math.max(0, Math.floor(paneSize.height));
    if (plotW === 0 || plotH === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.floor(plotW * dpr);
    const targetH = Math.floor(plotH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.style.width = `${plotW}px`;
    canvas.style.height = `${plotH}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, plotW, plotH);

    const activeList = drawings.filter((d) => d.symbol === symbolRef.current);
    const allToRender = draftDrawing ? [...activeList, draftDrawing] : activeList;
    if (allToRender.length === 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, plotH);
    ctx.clip();

    for (const d of allToRender) {
      if (d.points.length === 0) continue;

      if (d.tool === 'hline') {
        const p = toPixel(d.points[0]);
        if (!p) continue;
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(0, p.y);
        ctx.lineTo(plotW, p.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const lbl = formatPrice(symbolRef.current, d.points[0].price);
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(lbl).width + 10;
        ctx.fillStyle = d.color;
        ctx.fillRect(plotW - tw - 4, p.y - 9, tw, 17);
        ctx.fillStyle = '#090D16';
        ctx.fillText(lbl, plotW - tw + 1, p.y + 3);
        continue;
      }

      if (d.tool === 'brush') {
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let started = false;
        for (const pt of d.points) {
          const px = toPixel(pt);
          if (!px) continue;
          if (!started) {
            ctx.moveTo(px.x, px.y);
            started = true;
          } else {
            ctx.lineTo(px.x, px.y);
          }
        }
        ctx.stroke();
        continue;
      }

      if (d.points.length < 2) continue;
      const a = toPixel(d.points[0]);
      const b = toPixel(d.points[1]);
      if (!a || !b) continue;

      if (d.tool === 'trendline') {
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        for (const pt of [a, b]) {
          ctx.fillStyle = '#0D131F';
          ctx.strokeStyle = d.color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (d.tool === 'ray') {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        let endX = b.x;
        let endY = b.y;
        if (Math.hypot(dx, dy) > 2) {
          const scale = Math.max(plotW, plotH) * 2 / Math.hypot(dx, dy);
          endX = a.x + dx * scale;
          endY = a.y + dy * scale;
        }
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        for (const pt of [a, b]) {
          ctx.fillStyle = d.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (d.tool === 'rect') {
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        ctx.fillStyle = hexToRgba(d.color, 0.14);
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 1.5;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      } else if (d.tool === 'fib') {
        const minX = Math.min(a.x, b.x);
        const maxX = Math.max(a.x, b.x, minX + 120);
        const levels = computeManualFibLevels(d.points[0], d.points[1]);

        // Diagonal anchor line
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();

        // Shade Golden Pocket 0.618 - 0.5
        const l5 = levels.find((l) => l.ratio === 0.5);
        const l6 = levels.find((l) => l.ratio === 0.618);
        if (l5 && l6) {
          const y5 = candleSeries.priceToCoordinate(l5.price);
          const y6 = candleSeries.priceToCoordinate(l6.price);
          if (y5 !== null && y6 !== null) {
            ctx.fillStyle = hexToRgba(d.color, 0.11);
            ctx.fillRect(
              minX,
              Math.min(Number(y5), Number(y6)),
              maxX - minX,
              Math.abs(Number(y6) - Number(y5))
            );
          }
        }

        ctx.font = '10px "JetBrains Mono", monospace';
        for (const lv of levels) {
          const ly = candleSeries.priceToCoordinate(lv.price);
          if (ly === null) continue;
          const yNum = Number(ly);
          const isGolden = lv.ratio === 0.618 || lv.ratio === 0.5;
          ctx.strokeStyle = isGolden ? d.color : hexToRgba(d.color, 0.55);
          ctx.lineWidth = isGolden ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(minX, yNum);
          ctx.lineTo(maxX, yNum);
          ctx.stroke();

          ctx.fillStyle = isGolden ? d.color : '#CBD5E1';
          ctx.fillText(
            `${lv.label} (${formatPrice(symbolRef.current, lv.price)})`,
            minX + 4,
            yNum - 3
          );
        }
      } else if (d.tool === 'long_pos' || d.tool === 'short_pos') {
        const box = computePositionBox(d.tool, d.points[0], d.points[1]);
        const yEntry = candleSeries.priceToCoordinate(box.entry);
        const yTp = candleSeries.priceToCoordinate(box.takeProfit);
        const ySl = candleSeries.priceToCoordinate(box.stopLoss);
        if (yEntry === null || yTp === null || ySl === null) continue;

        const minX = Math.min(a.x, b.x);
        const boxW = Math.max(96, Math.abs(b.x - a.x));
        const ye = Number(yEntry);
        const ytp = Number(yTp);
        const ysl = Number(ySl);

        // Reward zone (emerald)
        ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 1;
        ctx.fillRect(minX, Math.min(ye, ytp), boxW, Math.abs(ytp - ye));
        ctx.strokeRect(minX, Math.min(ye, ytp), boxW, Math.abs(ytp - ye));

        // Risk zone (red)
        ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
        ctx.strokeStyle = '#EF4444';
        ctx.fillRect(minX, Math.min(ye, ysl), boxW, Math.abs(ysl - ye));
        ctx.strokeRect(minX, Math.min(ye, ysl), boxW, Math.abs(ysl - ye));

        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#10B981';
        ctx.fillText(
          `TP ${formatPrice(symbolRef.current, box.takeProfit)} (${box.riskReward})`,
          minX + 5,
          ytp + (ytp < ye ? 12 : -4)
        );
        ctx.fillStyle = '#EF4444';
        ctx.fillText(
          `SL ${formatPrice(symbolRef.current, box.stopLoss)}`,
          minX + 5,
          ysl + (ysl > ye ? -4 : 12)
        );
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(
          `Entry ${formatPrice(symbolRef.current, box.entry)}`,
          minX + 5,
          ye - 4
        );
      }
    }

    ctx.restore();
  }, [drawings, draftDrawing, toPixel]);

  const drawingsRef = useRef<() => void>(() => {});
  drawingsRef.current = renderDrawings;

  // Mount & configure TradingView Lightweight Chart when pane layout changes
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#0E1117' },
        textColor: '#8B949E',
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 11,
        panes: {
          separatorColor: 'rgba(139, 148, 158, 0.14)',
          separatorHoverColor: 'rgba(56, 189, 248, 0.45)',
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.035)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.035)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(230, 237, 243, 0.3)',
          labelBackgroundColor: '#1E2430',
        },
        horzLine: {
          color: 'rgba(230, 237, 243, 0.3)',
          labelBackgroundColor: '#1E2430',
        },
      },
      rightPriceScale: {
        borderColor: 'rgba(139, 148, 158, 0.16)',
        scaleMargins: { top: 0.08, bottom: 0.16 },
      },
      timeScale: {
        borderColor: 'rgba(139, 148, 158, 0.16)',
        timeVisible: true,
        secondsVisible: timeframe === 'M1',
        rightOffset: 8,
      },
      localization: {
        priceFormatter: (p: number) => formatPrice(symbol, p),
      },
    });

    // Pane 0: Main Candlesticks + Volume + Overlays
    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: '#0ECB81',
        downColor: '#F6465D',
        borderUpColor: '#0ECB81',
        borderDownColor: '#F6465D',
        wickUpColor: '#0ECB81',
        wickDownColor: '#F6465D',
      },
      0
    );

    const volumeSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
        lastValueVisible: false,
        priceLineVisible: false,
      },
      0
    );
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.84, bottom: 0 },
    });

    const ema20 = chart.addSeries(
      LineSeries,
      { color: '#F59E0B', lineWidth: 1, priceLineVisible: false, lastValueVisible: false },
      0
    );
    const ema50 = chart.addSeries(
      LineSeries,
      { color: '#38BDF8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false },
      0
    );
    const ema200 = chart.addSeries(
      LineSeries,
      { color: '#A78BFA', lineWidth: 1, priceLineVisible: false, lastValueVisible: false },
      0
    );

    const bbUpper = chart.addSeries(
      LineSeries,
      {
        color: 'rgba(56, 189, 248, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      },
      0
    );
    const bbLower = chart.addSeries(
      LineSeries,
      {
        color: 'rgba(56, 189, 248, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      },
      0
    );

    const forecastMid = chart.addSeries(
      LineSeries,
      {
        color: '#38BDF8',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: true,
        title: 'Proyeksi',
      },
      0
    );
    const forecastUp = chart.addSeries(
      LineSeries,
      {
        color: 'rgba(16, 185, 129, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        priceLineVisible: false,
        lastValueVisible: false,
      },
      0
    );
    const forecastLow = chart.addSeries(
      LineSeries,
      {
        color: 'rgba(239, 68, 68, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        priceLineVisible: false,
        lastValueVisible: false,
      },
      0
    );

    let nextPane = 1;
    let rsiSeries: ISeriesApi<'Line'> | null = null;
    if (overlays.rsi) {
      const rsiPaneIdx = nextPane++;
      rsiSeries = chart.addSeries(
        LineSeries,
        { color: '#A78BFA', lineWidth: 2, title: 'RSI(14)' },
        rsiPaneIdx
      );
      rsiSeries.createPriceLine({
        price: 70,
        color: 'rgba(239, 68, 68, 0.4)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '',
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: 'rgba(16, 185, 129, 0.4)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '',
      });
    }

    let macdHist: ISeriesApi<'Histogram'> | null = null;
    let macdLine: ISeriesApi<'Line'> | null = null;
    let macdSignal: ISeriesApi<'Line'> | null = null;
    if (overlays.macd) {
      const macdPaneIdx = nextPane++;
      macdHist = chart.addSeries(
        HistogramSeries,
        { priceLineVisible: false, lastValueVisible: false },
        macdPaneIdx
      );
      macdLine = chart.addSeries(
        LineSeries,
        { color: '#38BDF8', lineWidth: 1, title: 'MACD' },
        macdPaneIdx
      );
      macdSignal = chart.addSeries(
        LineSeries,
        { color: '#F59E0B', lineWidth: 1, title: 'Signal' },
        macdPaneIdx
      );
    }

    const panes = chart.panes();
    if (panes.length === 1) {
      panes[0].setStretchFactor(1);
    } else if (panes.length === 2) {
      panes[0].setStretchFactor(0.75);
      panes[1].setStretchFactor(0.25);
    } else if (panes.length === 3) {
      panes[0].setStretchFactor(0.64);
      panes[1].setStretchFactor(0.18);
      panes[2].setStretchFactor(0.18);
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoveredBar(null);
        return;
      }
      const barData = param.seriesData.get(candleSeries) as
        | { open?: number; high?: number; low?: number; close?: number }
        | undefined;
      if (barData && typeof barData.open === 'number') {
        setHoveredBar({
          time: Number(param.time),
          open: barData.open,
          high: barData.high ?? barData.open,
          low: barData.low ?? barData.open,
          close: barData.close ?? barData.open,
          volume: 0,
        });
      }
    });

    const onRangeChange = () => {
      requestAnimationFrame(() => drawingsRef.current());
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    ema20Ref.current = ema20;
    ema50Ref.current = ema50;
    ema200Ref.current = ema200;
    bbUpperRef.current = bbUpper;
    bbLowerRef.current = bbLower;
    forecastMidRef.current = forecastMid;
    forecastUpRef.current = forecastUp;
    forecastLowRef.current = forecastLow;
    rsiSeriesRef.current = rsiSeries;
    macdHistRef.current = macdHist;
    macdLineRef.current = macdLine;
    macdSignalRef.current = macdSignal;
    lastDatasetKeyRef.current = '';
    priceLinesRef.current = [];

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      chart.applyOptions({
        width: Math.max(260, Math.floor(rect.width)),
        height: chartHeight,
      });
      requestAnimationFrame(() => drawingsRef.current());
    });
    ro.observe(container);

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [symbol, timeframe, overlays.rsi, overlays.macd, chartHeight]);

  // Synchronize live candles, indicators, price lines, and AI forecast
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!chart || !candleSeries || !volumeSeries || candles.length === 0) return;

    const datasetKey = `${symbol}:${timeframe}:${candles[0].time}:${candles.length}`;
    const isFullReload = lastDatasetKeyRef.current !== datasetKey;

    if (isFullReload) {
      candleSeries.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
      volumeSeries.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
        }))
      );

      const mapLine = (arr: (number | null)[]) =>
        candles
          .map((c, i) =>
            arr[i] !== null ? { time: c.time as UTCTimestamp, value: arr[i]! } : null
          )
          .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);

      ema20Ref.current?.setData(overlays.ema ? mapLine(series.ema20) : []);
      ema50Ref.current?.setData(overlays.ema ? mapLine(series.ema50) : []);
      ema200Ref.current?.setData(overlays.ema ? mapLine(series.ema200) : []);
      bbUpperRef.current?.setData(overlays.bollinger ? mapLine(series.bbUpper) : []);
      bbLowerRef.current?.setData(overlays.bollinger ? mapLine(series.bbLower) : []);
      rsiSeriesRef.current?.setData(overlays.rsi ? mapLine(series.rsi14) : []);
      macdLineRef.current?.setData(overlays.macd ? mapLine(series.macdLine) : []);
      macdSignalRef.current?.setData(overlays.macd ? mapLine(series.macdSignal) : []);
      macdHistRef.current?.setData(
        overlays.macd
          ? candles
              .map((c, i) => {
                const v = series.macdHistogram[i];
                if (v === null) return null;
                return {
                  time: c.time as UTCTimestamp,
                  value: v,
                  color: v >= 0 ? 'rgba(16, 185, 129, 0.55)' : 'rgba(239, 68, 68, 0.55)',
                };
              })
              .filter(
                (x): x is { time: UTCTimestamp; value: number; color: string } => x !== null
              )
          : []
      );

      const visibleBars = 95;
      if (candles.length > 20) {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, candles.length - visibleBars),
          to: candles.length + 7,
        });
      }
      lastDatasetKeyRef.current = datasetKey;
    } else {
      const last = candles[candles.length - 1];
      const idx = candles.length - 1;
      candleSeries.update({
        time: last.time as UTCTimestamp,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
      });
      volumeSeries.update({
        time: last.time as UTCTimestamp,
        value: last.volume,
        color: last.close >= last.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
      });
      if (overlays.ema) {
        if (series.ema20[idx] !== null) {
          ema20Ref.current?.update({ time: last.time as UTCTimestamp, value: series.ema20[idx]! });
        }
        if (series.ema50[idx] !== null) {
          ema50Ref.current?.update({ time: last.time as UTCTimestamp, value: series.ema50[idx]! });
        }
        if (series.ema200[idx] !== null) {
          ema200Ref.current?.update({
            time: last.time as UTCTimestamp,
            value: series.ema200[idx]!,
          });
        }
      }
      if (overlays.rsi && series.rsi14[idx] !== null) {
        rsiSeriesRef.current?.update({
          time: last.time as UTCTimestamp,
          value: series.rsi14[idx]!,
        });
      }
      if (overlays.macd && series.macdHistogram[idx] !== null) {
        const hv = series.macdHistogram[idx]!;
        macdHistRef.current?.update({
          time: last.time as UTCTimestamp,
          value: hv,
          color: hv >= 0 ? 'rgba(16, 185, 129, 0.55)' : 'rgba(239, 68, 68, 0.55)',
        });
        if (series.macdLine[idx] !== null) {
          macdLineRef.current?.update({
            time: last.time as UTCTimestamp,
            value: series.macdLine[idx]!,
          });
        }
        if (series.macdSignal[idx] !== null) {
          macdSignalRef.current?.update({
            time: last.time as UTCTimestamp,
            value: series.macdSignal[idx]!,
          });
        }
      }
    }

    requestAnimationFrame(() => drawingsRef.current());
  }, [candles, series, symbol, timeframe, overlays.ema, overlays.bollinger, overlays.rsi, overlays.macd]);

  // Toggle overlay visibility cleanly when user clicks EMA / BB buttons
  useEffect(() => {
    if (candles.length === 0) return;
    const mapLine = (arr: (number | null)[]) =>
      candles
        .map((c, i) =>
          arr[i] !== null ? { time: c.time as UTCTimestamp, value: arr[i]! } : null
        )
        .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);

    ema20Ref.current?.setData(overlays.ema ? mapLine(series.ema20) : []);
    ema50Ref.current?.setData(overlays.ema ? mapLine(series.ema50) : []);
    ema200Ref.current?.setData(overlays.ema ? mapLine(series.ema200) : []);
    bbUpperRef.current?.setData(overlays.bollinger ? mapLine(series.bbUpper) : []);
    bbLowerRef.current?.setData(overlays.bollinger ? mapLine(series.bbLower) : []);
  }, [overlays.ema, overlays.bollinger, candles, series]);

  // Update Pivot, Auto-Fib & AI PriceLines + AI Forecast Trajectory
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    if (!candleSeries) return;

    for (const pl of priceLinesRef.current) {
      candleSeries.removePriceLine(pl);
    }
    priceLinesRef.current = [];

    if (overlays.pivots && candles.length > 0) {
      const pivots = [
        { price: snapshot.pivots.r1, color: 'rgba(239, 68, 68, 0.55)', title: 'R1' },
        { price: snapshot.pivots.pp, color: 'rgba(148, 163, 184, 0.45)', title: 'PP' },
        { price: snapshot.pivots.s1, color: 'rgba(16, 185, 129, 0.55)', title: 'S1' },
      ];
      for (const p of pivots) {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: p.price,
            color: p.color,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: p.title,
          })
        );
      }
    }

    if (overlays.fib && candles.length > 0 && snapshot.fibonacci.swingHigh > snapshot.fibonacci.swingLow) {
      const fibLines = [
        { price: snapshot.fibonacci.level382, color: 'rgba(56, 189, 248, 0.55)', title: 'Fib 0.382' },
        { price: snapshot.fibonacci.level500, color: 'rgba(148, 163, 184, 0.55)', title: 'Fib 0.500' },
        { price: snapshot.fibonacci.level618, color: 'rgba(245, 158, 11, 0.85)', title: 'Fib 0.618' },
        { price: snapshot.fibonacci.level786, color: 'rgba(167, 139, 250, 0.55)', title: 'Fib 0.786' },
      ];
      for (const fl of fibLines) {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: fl.price,
            color: fl.color,
            lineWidth: 1,
            lineStyle: LineStyle.LargeDashed,
            axisLabelVisible: true,
            title: fl.title,
          })
        );
      }
    }

    const activeAi =
      overlays.aiForecast &&
      aiAnalysis &&
      aiAnalysis.symbol === symbol &&
      aiAnalysis.timeframe === timeframe
        ? aiAnalysis
        : null;

    if (activeAi && candles.length > 0) {
      const last = candles[candles.length - 1];
      const stepSec = TIMEFRAME_SECONDS[timeframe];

      const midData = [
        { time: last.time as UTCTimestamp, value: last.close },
        ...activeAi.predictedTrajectory.map((pt, i) => ({
          time: (last.time + (i + 1) * stepSec) as UTCTimestamp,
          value: pt.price,
        })),
      ];
      const upData = [
        { time: last.time as UTCTimestamp, value: last.close },
        ...activeAi.predictedTrajectory.map((pt, i) => ({
          time: (last.time + (i + 1) * stepSec) as UTCTimestamp,
          value: pt.upperBound,
        })),
      ];
      const lowData = [
        { time: last.time as UTCTimestamp, value: last.close },
        ...activeAi.predictedTrajectory.map((pt, i) => ({
          time: (last.time + (i + 1) * stepSec) as UTCTimestamp,
          value: pt.lowerBound,
        })),
      ];

      forecastMidRef.current?.applyOptions({
        color:
          activeAi.signal === 'BUY'
            ? '#0ECB81'
            : activeAi.signal === 'SELL'
              ? '#F6465D'
              : '#D49B35',
      });
      forecastMidRef.current?.setData(midData);
      forecastUpRef.current?.setData(upData);
      forecastLowRef.current?.setData(lowData);

      if (activeAi.signal !== 'HOLD') {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: activeAi.takeProfit1,
            color: '#0ECB81',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'TP1',
          }),
          candleSeries.createPriceLine({
            price: activeAi.stopLoss,
            color: '#F6465D',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'SL',
          })
        );
      }
    } else {
      forecastMidRef.current?.setData([]);
      forecastUpRef.current?.setData([]);
      forecastLowRef.current?.setData([]);
    }
  }, [overlays.pivots, overlays.fib, overlays.aiForecast, aiAnalysis, snapshot.pivots, snapshot.fibonacci, symbol, timeframe, candles.length]);

  useEffect(() => {
    renderDrawings();
  }, [renderDrawings]);

  // Canvas Pointer Events for Drawing
  function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (activeTool === 'cursor') return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (activeTool === 'eraser') {
      const plotW = rect.width;
      const symbolDrawings = drawings.filter((d) => d.symbol === symbol);
      for (let i = symbolDrawings.length - 1; i >= 0; i--) {
        if (hitTestDrawing(symbolDrawings[i], x, y, toPixel, plotW, 12)) {
          const hitId = symbolDrawings[i].id;
          setDrawings((prev) => prev.filter((item) => item.id !== hitId));
          return;
        }
      }
      return;
    }

    const pt = fromPixel(x, y);
    if (!pt) return;

    if (activeTool === 'hline') {
      setDrawings((prev) => [
        ...prev,
        {
          id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          tool: 'hline',
          color: activeColor,
          points: [pt],
          createdAt: Date.now(),
        },
      ]);
      return;
    }

    if (activeTool === 'brush') {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointerId is not capturable
      }
      dragStateRef.current = { active: true, startX: x, startY: y, dragged: true };
      setDraftDrawing({
        id: `draft-${Date.now()}`,
        symbol,
        tool: 'brush',
        color: activeColor,
        points: [pt],
        createdAt: Date.now(),
      });
      return;
    }

    // 2-Point tools: support both click-move-click and drag-release
    if (draftDrawing && draftDrawing.tool === activeTool) {
      const committed: ChartDrawing = {
        ...draftDrawing,
        id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        points: [draftDrawing.points[0], pt],
      };
      setDrawings((prev) => [...prev, committed]);
      setDraftDrawing(null);
      dragStateRef.current.active = false;
      return;
    }

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointerId is not capturable
    }
    dragStateRef.current = { active: true, startX: x, startY: y, dragged: false };
    setDraftDrawing({
      id: `draft-${Date.now()}`,
      symbol,
      tool: activeTool,
      color: activeColor,
      points: [pt, pt],
      createdAt: Date.now(),
    });
  }

  function handleCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!draftDrawing) return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const pt = fromPixel(x, y);
    if (!pt) return;

    if (
      dragStateRef.current.active &&
      Math.hypot(x - dragStateRef.current.startX, y - dragStateRef.current.startY) > 6
    ) {
      dragStateRef.current.dragged = true;
    }

    if (draftDrawing.tool === 'brush') {
      setDraftDrawing((prev) =>
        prev ? { ...prev, points: [...prev.points, pt] } : null
      );
      return;
    }

    setDraftDrawing((prev) =>
      prev ? { ...prev, points: [prev.points[0], pt] } : null
    );
  }

  function handleCanvasPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!draftDrawing || !dragStateRef.current.active) return;
    const canvas = drawCanvasRef.current;
    try {
      if (canvas?.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (draftDrawing.tool === 'brush') {
      if (draftDrawing.points.length >= 2) {
        setDrawings((prev) => [
          ...prev,
          {
            ...draftDrawing,
            id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          },
        ]);
      }
      setDraftDrawing(null);
      dragStateRef.current.active = false;
      return;
    }

    if (dragStateRef.current.dragged) {
      setDrawings((prev) => [
        ...prev,
        {
          ...draftDrawing,
          id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        },
      ]);
      setDraftDrawing(null);
    }
    dragStateRef.current.active = false;
  }

  const symbolDrawings = drawings.filter((d) => d.symbol === symbol);
  const activeBar = hoveredBar ?? candles[candles.length - 1];
  const lastIdx = candles.length - 1;
  const liveClose = getCandleCloseInfo(timeframe, nowMs);
  const activeBarCloseSec = activeBar
    ? activeBar.time + TIMEFRAME_SECONDS[timeframe]
    : liveClose.closeTimeSec;

  return (
    <div className="relative w-full rounded-[4px] bg-[#0E1117] border border-[#1E2430] overflow-hidden">
      {/* TradingView-Style Top OHLCV & Active Indicators Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 border-b border-[#1E2430] bg-[#0B0E14] text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="font-semibold text-[#E6EDF3]">
            {symbol} · {timeframe}
          </span>
          {activeBar && (
            <>
              <span className="text-[#8B949E]">
                O <span className="text-[#E6EDF3]">{formatPrice(symbol, activeBar.open)}</span>
              </span>
              <span className="text-[#8B949E]">
                H <span className="text-[#0ECB81]">{formatPrice(symbol, activeBar.high)}</span>
              </span>
              <span className="text-[#8B949E]">
                L <span className="text-[#F6465D]">{formatPrice(symbol, activeBar.low)}</span>
              </span>
              <span className="text-[#8B949E]">
                C <span className="text-[#E6EDF3]">{formatPrice(symbol, activeBar.close)}</span>
              </span>
              <span className="text-[#5C6573]">·</span>
              <span
                data-testid="candle-close-clock"
                className="text-[#8B949E]"
                title="Jam penutupan candle yang sedang disorot/aktif"
              >
                Close <span className="text-[#E6EDF3]">{formatLocalClock(activeBarCloseSec)}</span>
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums">
          {overlays.ema && lastIdx >= 0 && (
            <div className="hidden sm:flex items-center gap-2.5">
              <span className="text-[#D49B35]">
                EMA20{' '}
                {series.ema20[lastIdx] ? formatPrice(symbol, series.ema20[lastIdx]!) : '—'}
              </span>
              <span className="text-sky-400">
                EMA50{' '}
                {series.ema50[lastIdx] ? formatPrice(symbol, series.ema50[lastIdx]!) : '—'}
              </span>
              <span className="text-violet-400">
                EMA200{' '}
                {series.ema200[lastIdx] ? formatPrice(symbol, series.ema200[lastIdx]!) : '—'}
              </span>
            </div>
          )}
          <span
            data-testid="candle-close-countdown"
            title={`Candle ${timeframe} tutup pukul ${formatLocalClock(liveClose.closeTimeSec)}`}
            className="px-2 py-0.5 rounded-[3px] bg-[#131722] border border-[#1E2430] text-[#D49B35] font-semibold whitespace-nowrap"
          >
            {liveClose.countdownLabel}
          </span>
          <button
            type="button"
            onClick={() => {
              const chart = chartRef.current;
              if (!chart || candles.length === 0) return;
              chart.timeScale().setVisibleLogicalRange({
                from: Math.max(0, candles.length - 95),
                to: candles.length + 7,
              });
            }}
            className="px-2 py-0.5 rounded-[3px] bg-[#161B22] hover:bg-[#1F2733] border border-[#2D3543] text-[#C9D1D9] cursor-pointer"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Active Drawing Hint Bar (only shown while drawing tool is active) */}
      {TOOL_HINT[activeTool] && (
        <div className="px-3.5 py-1.5 bg-sky-500/10 border-b border-sky-500/25 flex items-center justify-between gap-2 text-[11px] text-sky-300">
          <span>{TOOL_HINT[activeTool]}</span>
          <button
            type="button"
            onClick={() => {
              setDraftDrawing(null);
              setActiveTool('cursor');
            }}
            className="px-2 py-0.5 rounded-[3px] bg-[#161B22] text-[#E6EDF3] hover:bg-[#1F2733] cursor-pointer shrink-0"
          >
            Selesai (Esc)
          </button>
        </div>
      )}

      {/* TradingView Body: Left Drawing Toolbar + Chart Canvas Host */}
      <div className="flex flex-col sm:flex-row">
        <DrawingToolbar
          activeTool={activeTool}
          activeColor={activeColor}
          drawingCount={symbolDrawings.length}
          onSelectTool={(tool) => {
            setDraftDrawing(null);
            setActiveTool(tool);
          }}
          onSelectColor={setActiveColor}
          onUndo={() => {
            if (symbolDrawings.length === 0) return;
            const lastId = symbolDrawings[symbolDrawings.length - 1].id;
            setDrawings((prev) => prev.filter((d) => d.id !== lastId));
          }}
          onClearAll={() => {
            setDraftDrawing(null);
            setDrawings((prev) => prev.filter((d) => d.symbol !== symbol));
          }}
        />

        <div className="relative flex-1 min-w-0">
          <div
            ref={hostRef}
            data-testid="tradingview-chart-container"
            style={{ height: chartHeight }}
            className="w-full"
          />
          <canvas
            ref={drawCanvasRef}
            data-testid="chart-drawing-canvas"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            className={`absolute top-0 left-0 z-10 touch-none ${
              activeTool === 'cursor'
                ? 'pointer-events-none'
                : activeTool === 'eraser'
                  ? 'pointer-events-auto cursor-pointer'
                  : 'pointer-events-auto cursor-crosshair'
            }`}
          />
        </div>
      </div>
    </div>
  );
}
