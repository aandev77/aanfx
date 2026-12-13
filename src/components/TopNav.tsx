import { RefreshCw } from 'lucide-react';
import logo from '../images/logo.svg';
export type NavTab = 'terminal' | 'heatmap' | 'fundamental' | 'indicators' | 'ai-history';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onRunAiAnalysis: () => void;
  aiLoading: boolean;
  feedStatus?: 'live' | 'polling' | 'offline';
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'terminal', label: 'Terminal' },
  { id: 'heatmap', label: 'Likuidasi BTC' },
  { id: 'fundamental', label: 'Riset Makro' },
  { id: 'indicators', label: 'Matriks Teknikal' },
  { id: 'ai-history', label: 'Log Sinyal' },
];

export function TopNav({
  activeTab,
  onSelectTab,
  onRunAiAnalysis,
  aiLoading,
  feedStatus = 'live',
}: TopNavProps) {
  return (
    <header className="border-b border-[#1E2430] bg-[#0B0E14] sticky top-0 z-30">
      <div className="max-w-[1640px] mx-auto px-3 md:px-5 h-11 flex items-center justify-between gap-6">
        {/* Brand + Feed Status */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab('terminal')}
            className="flex items-center gap-2 text-left cursor-pointer group"
          >
            <img src={logo} alt="" className="w-8 h-8" />
            <span className="font-mono text-sm font-bold tracking-wider text-[#E6EDF3] group-hover:text-sky-400 transition-colors">
              AANFX
            </span>
            <span className="hidden sm:inline-block text-[10px] font-mono uppercase tracking-widest text-[#5C6573] border-l border-[#1E2430] pl-2">
              MARKET DESK
            </span>
          </button>

          <span
            className="hidden lg:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] bg-[#131722] border border-[#1E2430] text-[10px] font-mono text-[#8B949E]"
            title="Status koneksi data real-time"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                feedStatus === 'live'
                  ? 'bg-[#0ECB81]'
                  : feedStatus === 'polling'
                    ? 'bg-amber-400'
                    : 'bg-[#F6465D]'
              }`}
            />
            {feedStatus === 'live' ? 'WS LIVE' : feedStatus === 'polling' ? 'SYNC' : 'OFFLINE'}
          </span>
        </div>

        {/* Desktop Nav Tabs */}
        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-5 h-full"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`h-full flex items-center text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-sky-400 text-[#E6EDF3]'
                    : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Primary Desk Action */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => {
              if (activeTab !== 'terminal') onSelectTab('terminal');
              onRunAiAnalysis();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] bg-[#161B22] hover:bg-[#1F2733] border border-[#2D3543] disabled:opacity-50 text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${aiLoading ? 'animate-spin' : ''}`} />
            {aiLoading ? 'Menyelaraskan...' : 'Sinkron Riset'}
          </button>
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav
        aria-label="Navigasi seluler"
        className="md:hidden flex items-center gap-4 px-3 overflow-x-auto border-t border-[#1E2430] h-9"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`h-full flex items-center text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                active
                  ? 'border-sky-400 text-[#E6EDF3]'
                  : 'border-transparent text-[#8B949E]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
