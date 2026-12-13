import type { Candle, SymbolCode } from '../types/trading.js';

export type DrawingToolId =
  | 'cursor'
  | 'trendline'
  | 'ray'
  | 'hline'
  | 'fib'
  | 'rect'
  | 'brush'
  | 'long_pos'
  | 'short_pos'
  | 'eraser';

export interface AnchorPoint {
  time: number; // Unix timestamp in seconds
  price: number;
}

export interface ChartDrawing {
  id: string;
  symbol: SymbolCode;
  tool: Exclude<DrawingToolId, 'cursor' | 'eraser'>;
  color: string;
  points: AnchorPoint[];
  createdAt: number;
}

export const DRAWING_COLORS = [
  { id: 'amber', hex: '#F59E0B', label: 'Emas' },
  { id: 'emerald', hex: '#10B981', label: 'Hijau' },
  { id: 'red', hex: '#EF4444', label: 'Merah' },
  { id: 'sky', hex: '#38BDF8', label: 'Biru' },
  { id: 'violet', hex: '#A78BFA', label: 'Ungu' },
  { id: 'slate', hex: '#E2E8F0', label: 'Putih' },
] as const;

export const MANUAL_FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

/**
 * Maps a chart logical bar index (even in future right-offset space) to Unix seconds.
 */
export function logicalToTime(
  logical: number,
  candles: Candle[],
  tfSec: number
): number | null {
  if (candles.length === 0 || !Number.isFinite(logical)) return null;
  const rounded = Math.round(logical);
  if (rounded >= 0 && rounded < candles.length) {
    return candles[rounded].time;
  }
  if (rounded < 0) {
    return candles[0].time + rounded * tfSec;
  }
  const lastIdx = candles.length - 1;
  return candles[lastIdx].time + (rounded - lastIdx) * tfSec;
}

/**
 * Maps a stored timestamp (seconds) back to a fractional/exact logical index on the current timeframe.
 */
export function timeToLogical(
  timeSec: number,
  candles: Candle[],
  tfSec: number
): number | null {
  if (candles.length === 0 || !Number.isFinite(timeSec)) return null;
  const first = candles[0].time;
  const lastIdx = candles.length - 1;
  const last = candles[lastIdx].time;

  if (timeSec <= first) {
    return (timeSec - first) / tfSec;
  }
  if (timeSec >= last) {
    return lastIdx + (timeSec - last) / tfSec;
  }

  // Binary search enclosing candle interval
  let lo = 0;
  let hi = lastIdx;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = candles[mid].time;
    if (t === timeSec) return mid;
    if (t < timeSec) lo = mid + 1;
    else hi = mid - 1;
  }

  const idxLeft = Math.max(0, hi);
  const idxRight = Math.min(lastIdx, lo);
  const tLeft = candles[idxLeft].time;
  const tRight = candles[idxRight].time;
  if (tRight === tLeft) return idxLeft;
  return idxLeft + (timeSec - tLeft) / (tRight - tLeft);
}

export function computeManualFibLevels(
  p1: AnchorPoint,
  p2: AnchorPoint
): Array<{ ratio: number; label: string; price: number }> {
  const diff = p2.price - p1.price;
  return MANUAL_FIB_RATIOS.map((ratio) => ({
    ratio,
    label: ratio.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''),
    price: p2.price - diff * ratio,
  }));
}

export function computePositionBox(
  tool: 'long_pos' | 'short_pos',
  p1: AnchorPoint,
  p2: AnchorPoint
): {
  entry: number;
  takeProfit: number;
  stopLoss: number;
  riskReward: string;
} {
  const entry = p1.price;
  if (tool === 'long_pos') {
    const tp = p2.price > entry ? p2.price : entry + Math.abs(entry - p2.price);
    const reward = Math.max(entry * 0.0005, tp - entry);
    const sl = entry - reward * 0.5;
    return {
      entry,
      takeProfit: tp,
      stopLoss: sl,
      riskReward: '1:2.0',
    };
  }
  const tp = p2.price < entry ? p2.price : entry - Math.abs(entry - p2.price);
  const reward = Math.max(entry * 0.0005, entry - tp);
  const sl = entry + reward * 0.5;
  return {
    entry,
    takeProfit: tp,
    stopLoss: sl,
    riskReward: '1:2.0',
  };
}

export function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTestDrawing(
  drawing: ChartDrawing,
  px: number,
  py: number,
  toPixel: (pt: AnchorPoint) => { x: number; y: number } | null,
  plotWidth: number,
  tolerance = 10
): boolean {
  if (drawing.points.length === 0) return false;

  if (drawing.tool === 'hline') {
    const p = toPixel(drawing.points[0]);
    if (!p) return false;
    return Math.abs(py - p.y) <= tolerance;
  }

  if (drawing.tool === 'brush') {
    for (let i = 1; i < drawing.points.length; i++) {
      const a = toPixel(drawing.points[i - 1]);
      const b = toPixel(drawing.points[i]);
      if (a && b && distanceToSegment(px, py, a.x, a.y, b.x, b.y) <= tolerance) {
        return true;
      }
    }
    return false;
  }

  if (drawing.points.length < 2) return false;
  const a = toPixel(drawing.points[0]);
  const b = toPixel(drawing.points[1]);
  if (!a || !b) return false;

  if (drawing.tool === 'trendline') {
    return distanceToSegment(px, py, a.x, a.y, b.x, b.y) <= tolerance;
  }

  if (drawing.tool === 'ray') {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const scale = Math.abs(dx) > 0.5 ? Math.max(1, (plotWidth - a.x) / dx) : 1;
    const endX = dx >= 0 ? a.x + dx * scale : a.x + dx * Math.max(1, a.x / Math.abs(dx));
    const endY = dx >= 0 ? a.y + dy * scale : a.y + dy * Math.max(1, a.x / Math.abs(dx));
    return distanceToSegment(px, py, a.x, a.y, endX, endY) <= tolerance;
  }

  // rect, fib, long_pos, short_pos: check bounding box with tolerance
  const minX = Math.min(a.x, b.x) - tolerance;
  const maxX = Math.max(a.x, b.x) + tolerance;
  if (drawing.tool === 'long_pos' || drawing.tool === 'short_pos') {
    const box = computePositionBox(drawing.tool, drawing.points[0], drawing.points[1]);
    const yTp = toPixel({ time: drawing.points[0].time, price: box.takeProfit })?.y ?? b.y;
    const ySl = toPixel({ time: drawing.points[0].time, price: box.stopLoss })?.y ?? a.y;
    const minY = Math.min(yTp, ySl, a.y) - tolerance;
    const maxY = Math.max(yTp, ySl, a.y) + tolerance;
    return px >= minX && px <= maxX && py >= minY && py <= maxY;
  }

  const minY = Math.min(a.y, b.y) - tolerance;
  const maxY = Math.max(a.y, b.y) + tolerance;
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}
