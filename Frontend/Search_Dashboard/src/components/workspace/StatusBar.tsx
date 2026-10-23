import type { SplitMode } from '../../types/workspace'

interface StatusBarProps {
  totalRows: number
  splitMode: SplitMode
  globalMaker: string
  bottomPanelOpen: boolean
  setBottomPanelOpen: (open: boolean | ((prev: boolean) => boolean)) => void
}

export default function StatusBar({
  totalRows,
  splitMode,
  globalMaker,
  bottomPanelOpen,
  setBottomPanelOpen,
}: StatusBarProps) {
  return (
    <footer className="h-6 bg-slate-950 text-slate-400 px-3 flex items-center justify-between text-[11px] font-mono shrink-0 select-none border-t border-slate-800">
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1.5 font-semibold text-slate-200">
          <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block shadow-xs" />
          <span>fcri_features ({totalRows} trims)</span>
        </span>
        <span className="opacity-40 hidden sm:inline">|</span>
        <span className="text-slate-400 hidden sm:inline">
          Panes: {splitMode === 'none' ? 'Single' : 'Split 2-Way'}
        </span>
        <span className="opacity-40 hidden md:inline">|</span>
        <span className="text-slate-400 hidden md:inline">
          {globalMaker ? `Filter: ${globalMaker}` : 'All Makes'}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={() => setBottomPanelOpen(prev => !prev)}
          className="hover:text-white cursor-pointer flex items-center gap-1 transition-colors"
        >
          <span>Inspector: {bottomPanelOpen ? 'Open' : 'Hidden'}</span>
        </button>
        <span className="opacity-40">|</span>
        <span className="text-slate-400">React 19</span>
        <span className="opacity-40 hidden sm:inline">|</span>
        <span className="hidden sm:inline text-emerald-400">AI Copilot Ready</span>
      </div>
    </footer>
  )
}

