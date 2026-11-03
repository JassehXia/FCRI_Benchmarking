import { useState } from 'react'
import { X, Bookmark, RotateCcw, Save, Trash2 } from 'lucide-react'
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

/** A saved set of global filters; `win` optionally opens a window when the preset is applied. */
type FilterPreset = { id: string; title: string; make: string; year: string; win?: WindowId }

// Saved presets live in this browser only (a per-viewer convenience). The starters are written on first use
// and can be deleted like any other.
const PRESETS_KEY = 'fcri.filterPresets.v1'
const STARTER_PRESETS: FilterPreset[] = [
  { id: 'starter-toyota', title: 'Compact SUV Heat & Vent', make: 'Toyota', year: '', win: 'insights' },
  { id: 'starter-honda', title: 'Honda vs Competitor Lumbar', make: 'Honda', year: '', win: 'raw' },
  { id: 'starter-all', title: 'Full Catalog Raw Table', make: '', year: '', win: 'raw' },
]

function readPresets(): FilterPreset[] {
  try {
    const saved = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? 'null')
    return Array.isArray(saved) ? saved : STARTER_PRESETS
  } catch {
    return STARTER_PRESETS
  }
}

function writePresets(presets: FilterPreset[]) {
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)) } catch { /* private window: kept for this visit only */ }
}

const describe = (make: string, year: string) => [make || 'All makes', year || 'All years'].join(' · ')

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
  const [presets, setPresets] = useState<FilterPreset[]>(readPresets)
  // Name being typed for a new preset; null when the save form is closed.
  const [saveName, setSaveName] = useState<string | null>(null)
  const filtersOn = Boolean(globalMaker || globalYear)

  function updatePresets(next: FilterPreset[]) {
    setPresets(next)
    writePresets(next)
  }

  function savePreset() {
    const title = (saveName ?? '').trim() || describe(globalMaker, globalYear)
    updatePresets([{ id: `preset-${Date.now()}`, title, make: globalMaker, year: globalYear }, ...presets])
    setSaveName(null)
  }

  function applyPreset(preset: FilterPreset) {
    setGlobalMaker(preset.make)
    setGlobalYear(preset.year)
    if (preset.win) onOpenWindow(preset.win)
  }

  function resetFilters() {
    setGlobalMaker('')
    setGlobalYear('')
  }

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

      {/* Active filters, with Save */}
      <div className="px-3 py-2.5 border-b border-slate-800 bg-slate-900/60 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] uppercase font-mono text-slate-400">Active filters</span>
          <button
            onClick={() => setSaveName(saveName === null ? '' : null)}
            disabled={!filtersOn}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 text-slate-200 hover:border-blue-500 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            title={filtersOn ? 'Save these filters as a preset' : 'Set a filter to save it'}
          >
            <Save className="w-3 h-3" />
            <span>Save</span>
          </button>
        </div>
        {filtersOn ? (
          <div className="flex flex-wrap gap-1.5">
            {globalMaker && (
              <button onClick={() => setGlobalMaker('')} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600/20 border border-blue-500/40 text-blue-200 cursor-pointer" title="Remove this filter">
                Make: {globalMaker} <X className="w-3 h-3" />
              </button>
            )}
            {globalYear && (
              <button onClick={() => setGlobalYear('')} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600/20 border border-blue-500/40 text-blue-200 cursor-pointer" title="Remove this filter">
                Year: {globalYear} <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ) : (
          <p className="text-slate-500">None. Every window shows all data.</p>
        )}
        {saveName !== null && (
          <form
            onSubmit={e => { e.preventDefault(); savePreset() }}
            className="flex gap-1.5"
          >
            <input
              autoFocus
              value={saveName}
              onChange={e => setSaveName(e.target.value)}
              placeholder={describe(globalMaker, globalYear)}
              aria-label="Preset name"
              className="min-w-0 flex-1 select-text bg-slate-900 text-white border border-slate-700 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500"
            />
            <button type="submit" className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white cursor-pointer">Save</button>
            <button type="button" onClick={() => setSaveName(null)} className="px-2 py-1 rounded-lg text-slate-400 hover:text-white cursor-pointer">Cancel</button>
          </form>
        )}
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

        <button
          onClick={resetFilters}
          disabled={!filtersOn}
          className="w-full flex items-center justify-center gap-1.5 p-2 rounded-lg border border-slate-800 text-slate-200 hover:border-slate-600 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset filters</span>
        </button>

        <div className="pt-2 border-t border-slate-800">
          <p className="text-[10px] text-slate-400 uppercase font-mono mb-2 flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5 text-blue-400" />
            <span>Saved View Presets</span>
          </p>
          {presets.length === 0 && <p className="text-slate-500">No saved presets. Set filters and click Save.</p>}
          <div className="space-y-1.5">
            {presets.map(preset => (
              <div
                key={preset.id}
                className="group flex items-stretch rounded-lg bg-slate-900 border border-slate-800/80 hover:border-slate-700 transition-colors"
              >
                <button
                  onClick={() => applyPreset(preset)}
                  className="min-w-0 flex-1 text-left p-2.5 text-white text-xs cursor-pointer"
                >
                  <div className="font-semibold text-slate-200 truncate">{preset.title}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5 font-mono">{describe(preset.make, preset.year)}</div>
                </button>
                <button
                  onClick={() => updatePresets(presets.filter(p => p.id !== preset.id))}
                  className="px-2.5 text-slate-500 hover:text-rose-400 cursor-pointer transition-colors"
                  title={`Delete "${preset.title}"`}
                  aria-label={`Delete preset ${preset.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
