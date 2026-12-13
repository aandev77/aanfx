import { useState } from 'react';
import {
  ArrowBigDown,
  ArrowBigUp,
  ArrowUpRight,
  Crosshair,
  Eraser,
  Layers,
  Minus,
  Pencil,
  Square,
  Trash2,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import { DRAWING_COLORS, type DrawingToolId } from '../utils/chartDrawings';

interface DrawingToolbarProps {
  activeTool: DrawingToolId;
  activeColor: string;
  drawingCount: number;
  onSelectTool: (tool: DrawingToolId) => void;
  onSelectColor: (hex: string) => void;
  onUndo: () => void;
  onClearAll: () => void;
}

const TOOL_BUTTONS: Array<{
  id: DrawingToolId;
  label: string;
  icon: typeof Crosshair;
}> = [
  { id: 'cursor', label: 'Kursor & Geser Grafik', icon: Crosshair },
  { id: 'trendline', label: 'Garis Tren (Trend Line)', icon: TrendingUp },
  { id: 'ray', label: 'Sinar Tren (Ray)', icon: ArrowUpRight },
  { id: 'hline', label: 'Garis Horizontal (S&R)', icon: Minus },
  { id: 'fib', label: 'Fibonacci Retracement Manual', icon: Layers },
  { id: 'rect', label: 'Zona Kotak (Supply / Demand)', icon: Square },
  { id: 'brush', label: 'Pena / Coret Bebas', icon: Pencil },
  { id: 'long_pos', label: 'Proyeksi Long (R:R 1:2)', icon: ArrowBigUp },
  { id: 'short_pos', label: 'Proyeksi Short (R:R 1:2)', icon: ArrowBigDown },
  { id: 'eraser', label: 'Penghapus Gambar (Klik Garis)', icon: Eraser },
];

export function DrawingToolbar({
  activeTool,
  activeColor,
  drawingCount,
  onSelectTool,
  onSelectColor,
  onUndo,
  onClearAll,
}: DrawingToolbarProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);

  return (
    <aside
      aria-label="Alat Gambar TradingView"
      className="relative flex sm:flex-col items-center gap-1 p-1.5 sm:py-2 bg-[#0B0E14] border-b sm:border-b-0 sm:border-r border-[#1E2430] overflow-x-auto sm:overflow-visible shrink-0 select-none"
    >
      {TOOL_BUTTONS.map((item) => {
        const Icon = item.icon;
        const isActive = activeTool === item.id;
        return (
          <button
            key={item.id}
            type="button"
            data-testid={`draw-tool-${item.id}`}
            aria-label={item.label}
            aria-pressed={isActive}
            title={item.label}
            onClick={() => onSelectTool(item.id)}
            className={`w-7 h-7 flex items-center justify-center rounded-[3px] transition-colors shrink-0 cursor-pointer ${
              isActive
                ? 'bg-sky-500/15 text-sky-400 border border-sky-500/40'
                : 'text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#161B22] border border-transparent'
            }`}
          >
            <Icon className="w-4 h-4" />
          </button>
        );
      })}

      <div className="w-px h-5 sm:w-5 sm:h-px bg-[#1E2430] mx-0.5 sm:my-1 shrink-0" />

      {/* Color Swatch Selector */}
      <div className="relative shrink-0">
        <button
          type="button"
          data-testid="draw-color-toggle"
          title="Pilih Warna Gambar"
          aria-label="Pilih Warna Gambar"
          onClick={() => setPaletteOpen((o) => !o)}
          className="w-7 h-7 flex items-center justify-center rounded-[3px] hover:bg-[#161B22] cursor-pointer"
        >
          <span
            className="w-3.5 h-3.5 rounded-[2px] border border-[#2D3543]"
            style={{ backgroundColor: activeColor }}
          />
        </button>

        {paletteOpen && (
          <div className="absolute left-0 sm:left-10 top-10 sm:top-0 z-30 p-2 rounded-[4px] bg-[#0B0E14] border border-[#2D3543] shadow-xl flex sm:grid sm:grid-cols-3 gap-1.5">
            {DRAWING_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                aria-label={`Warna ${c.label}`}
                onClick={() => {
                  onSelectColor(c.hex);
                  setPaletteOpen(false);
                }}
                className={`w-5 h-5 rounded-[2px] border cursor-pointer ${
                  activeColor === c.hex ? 'border-white scale-110' : 'border-[#2D3543]'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Undo */}
      <button
        type="button"
        data-testid="draw-undo"
        disabled={drawingCount === 0}
        title="Urungkan Gambar Terakhir"
        aria-label="Urungkan Gambar Terakhir"
        onClick={onUndo}
        className="w-7 h-7 flex items-center justify-center rounded-[3px] text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#161B22] disabled:opacity-30 disabled:pointer-events-none shrink-0 cursor-pointer"
      >
        <Undo2 className="w-3.5 h-3.5" />
      </button>

      {/* Clear All */}
      <button
        type="button"
        data-testid="draw-clear-all"
        disabled={drawingCount === 0}
        title="Hapus Semua Gambar"
        aria-label="Hapus Semua Gambar"
        onClick={onClearAll}
        className="w-7 h-7 flex items-center justify-center rounded-[3px] text-[#8B949E] hover:text-[#F6465D] hover:bg-red-950/30 disabled:opacity-30 disabled:pointer-events-none shrink-0 cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </aside>
  );
}
