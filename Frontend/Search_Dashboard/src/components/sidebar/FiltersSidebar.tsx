import { X, Bookmark } from 'lucide-react'
import type { WindowId } from '../../types/workspace'

interface FiltersSidebarProps {
  makes: string[]
  years: string[]
  globalMaker: string
  setGlobalMaker: (m: string) => void
  globalYear: string
  setGlobalYear: (y: string) => void
  onOpenWindow: (windowId: WindowId, pane?: 1 | 2) => void
  onClose: () => void
}

export default function FiltersSidebar({
  makes,
  years,
  globalMaker,
  setGlobalMaker,
  globalYear,
  setGlobalYear,
  onOpenWindow,
  onClose,
}: FiltersSidebarProps) {
  return (
    <div className="h-full flex flex-col text-xs select-none bg-slate-950 text-slate-300">
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 font-semibold text-slate-200 uppercase tracking-wider text-[11px] font-mono flex items-center justify-between">
        <span>Global Filters & Presets</span>
        <button
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
          title="Close Side Bar (Ctrl+B)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="p-3 space-y-4 overflow-y-auto">
        <div>
          <label className="block text-slate-400 text-[10px] uppercase font-mono mb-1">
            Make / Manufacturer
          </label>
          <select
            value={globalMaker}
            onChange={e => setGlobalMaker(e.target.value)}
            className="w-full bg-slate-900 text-white border border-slate-800 rounded-lg p-2 text-xs focus:outline-none focus:border-blue-500"
          >
            <option value="">All Makes ({makes.length})</option>
            {makes.map(m => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-slate-400 text-[10px] uppercase font-mono mb-1">
            Model Year
          </label>
          <select
            value={globalYear}
            onChange={e => setGlobalYear(e.target.value)}
            className="w-full bg-slate-900 text-white border border-slate-800 rounded-lg p-2 text-xs focus:outline-none focus:border-blue-500"
          >
            <option value="">All Years</option>
            {years.map(y => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="pt-2 border-t border-slate-800">
          <p className="text-[10px] text-slate-400 uppercase font-mono mb-2 flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5 text-blue-400" />
            <span>Saved View Presets</span>
          </p>
          <div className="space-y-1.5">
            {[
              { title: 'Compact SUV Heat & Vent', make: 'Toyota', win: 'insights' },
              { title: 'Honda vs Competitor Lumbar', make: 'Honda', win: 'table' },
              { title: 'Full Catalog Raw Table', make: '', win: 'raw' },
              { title: 'Subaru & Mazda Ergonomics', make: 'Subaru', win: 'specsheet' },
            ].map((preset, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setGlobalMaker(preset.make)
                  onOpenWindow(preset.win as WindowId, 1)
                }}
                className="w-full text-left p-2.5 rounded-lg bg-slate-900 hover:bg-slate-850 border border-slate-800/80 hover:border-slate-700 text-white text-xs cursor-pointer transition-colors"
              >
                <div className="font-semibold text-slate-200">{preset.title}</div>
                <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                  {preset.make ? `Make: ${preset.make}` : 'All Trims'}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

