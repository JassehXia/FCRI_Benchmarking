import { Columns2, Rows2, Plus, X, Check, FileText, ArrowRight, Sparkles } from 'lucide-react'
import type { WindowId, SplitMode, WindowConfig } from '../../types/workspace'
import { ALL_WINDOWS, PRESET_LAUNCH_CARDS } from './windowRegistry'
import type { ReactNode } from 'react'

interface EditorPaneProps {
  paneNumber: 1 | 2
  openTabs: WindowId[]
  activeWindow: WindowId | null
  setActiveWindow: (id: WindowId) => void
  onCloseTab: (pane: 1 | 2, id: WindowId) => void
  onCloseAll: (pane: 1 | 2) => void
  onOpenWindow: (id: WindowId, pane?: 1 | 2, split?: boolean, config?: WindowConfig) => void
  addDropdownOpen: boolean
  setAddDropdownOpen: (open: boolean) => void
  splitMode: SplitMode
  setSplitMode: (mode: SplitMode) => void
  renderContent: (windowId: WindowId | null) => ReactNode
  renderLanding?: () => ReactNode
  onOpenGraphDashboard: () => void
}

export default function EditorPane({
  paneNumber,
  openTabs,
  activeWindow,
  setActiveWindow,
  onCloseTab,
  onCloseAll,
  onOpenWindow,
  addDropdownOpen,
  setAddDropdownOpen,
  splitMode,
  setSplitMode,
  renderContent,
  renderLanding,
  onOpenGraphDashboard,
}: EditorPaneProps) {
  return (
    <div
      className={`flex-1 flex flex-col min-w-0 min-h-0 bg-slate-900 overflow-hidden ${
        paneNumber === 1 && splitMode !== 'none' ? 'border-r border-slate-800' : ''
      }`}
    >
      {/* Tab Header Bar */}
      <div className="h-9 bg-slate-950 flex items-center justify-between border-b border-slate-800 overflow-x-auto shrink-0 select-none">
        <div className="flex items-center h-full">
          {openTabs.map(tabId => {
            const win = ALL_WINDOWS.find(w => w.id === tabId)
            const active = activeWindow === tabId
            const Icon = win?.Icon ?? FileText
            return (
              <div
                key={tabId}
                onClick={() => setActiveWindow(tabId)}
                className={`h-full px-3 flex items-center gap-2 border-r border-slate-800 cursor-pointer text-xs relative group transition-colors ${
                  active
                    ? 'bg-slate-900 text-white font-medium'
                    : 'bg-slate-950 text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-blue-400' : 'text-slate-500'}`} />
                <span className="whitespace-nowrap">{win?.title}</span>
                <button
                  onClick={e => {
                    e.stopPropagation()
                    onCloseTab(paneNumber, tabId)
                  }}
                  className="w-4 h-4 rounded flex items-center justify-center text-[10px] text-slate-500 hover:text-white hover:bg-slate-800 cursor-pointer opacity-60 group-hover:opacity-100 transition-opacity"
                  title={`Close ${win?.title} (Ctrl+W)`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )
          })}

          {/* '+' Dropdown Button to Open a Window in this Pane */}
          <div className="relative">
            <button
              onClick={e => {
                e.stopPropagation()
                setAddDropdownOpen(!addDropdownOpen)
              }}
              className="px-2.5 py-1 text-xs text-slate-400 hover:text-white hover:bg-slate-900 cursor-pointer transition-colors"
              title={`Open a Window in Pane ${paneNumber}`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            {addDropdownOpen && (
              <div
                onClick={e => e.stopPropagation()}
                className="absolute top-full left-0 mt-1 w-56 bg-slate-950 border border-slate-800 rounded-lg shadow-2xl py-1 text-xs text-slate-200 z-50 animate-in fade-in select-none"
              >
                <div className="px-3 py-1.5 text-[10px] uppercase font-mono font-bold text-slate-500">
                  Open Window in Pane {paneNumber}
                </div>
                {ALL_WINDOWS.map(win => {
                  const { Icon } = win
                  return (
                    <button
                      key={win.id}
                      onClick={() => onOpenWindow(win.id, paneNumber, false, win.presetConfig)}
                      className="w-full text-left px-3 py-1.5 hover:bg-slate-800 hover:text-white flex items-center justify-between cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5 text-blue-400" />
                        <span>{win.title}</span>
                      </span>
                      {openTabs.includes(win.id) && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Pane Action Controls */}
        <div className="flex items-center gap-1 px-2 text-slate-400">
          {paneNumber === 1 ? (
            <>
              <button
                onClick={() => onCloseAll(1)}
                className="px-2 py-0.5 hover:text-rose-400 hover:bg-slate-900 rounded cursor-pointer text-[11px] font-mono transition-colors"
                title="Close All Windows in Pane 1"
              >
                Close All
              </button>
              <button
                onClick={() => setSplitMode(splitMode === 'horizontal' ? 'none' : 'horizontal')}
                className="p-1 hover:text-white hover:bg-slate-900 rounded cursor-pointer transition-colors"
                title="Split Window Right"
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setSplitMode(splitMode === 'vertical' ? 'none' : 'vertical')}
                className="p-1 hover:text-white hover:bg-slate-900 rounded cursor-pointer transition-colors"
                title="Split Window Down"
              >
                <Rows2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <button
              onClick={() => setSplitMode('none')}
              className="p-1 hover:text-white hover:bg-slate-900 rounded cursor-pointer transition-colors"
              title="Close Split Window"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Pane Content Viewport */}
      <div className={`flex-1 overflow-y-auto ${activeWindow ? 'bg-[#f8fafc] text-slate-800' : 'bg-slate-950 text-slate-100'}`}>
        {activeWindow ? (
          renderContent(activeWindow)
        ) : renderLanding ? (
          renderLanding()
        ) : (
          /* Guided Story & Steps Workflow Canvas */
          <div className="h-full bg-slate-950 flex flex-col items-center justify-start overflow-y-auto p-6 sm:p-10 select-none text-slate-200">
            <div className="max-w-3xl w-full my-auto space-y-8 py-4">
              {/* Header / Intro */}
              <div className="text-center space-y-2">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Welcome! Follow the 3-Step Analysis Journey
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 max-w-xl mx-auto">
                  New to the studio? The UI is structured into three continuous stages—from high-level macro adoption to head-to-head competitive engineering, right down to PowerPoint reporting.
                </p>
              </div>

              {/* 3 Step Interactive Workflow Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Step 1 */}
                <div
                  onClick={() => onOpenWindow('insights', paneNumber)}
                  className="bg-slate-900/90 border border-slate-800 hover:border-blue-500/50 rounded-xl p-4.5 cursor-pointer transition-all hover:shadow-xl hover:shadow-blue-500/5 group flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="w-7 h-7 rounded-lg bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center font-bold text-xs font-mono">
                        01
                      </span>
                      <span className="text-[10px] uppercase font-mono tracking-wider text-slate-500 group-hover:text-blue-400 transition-colors">
                        Step 1 · Macro View
                      </span>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white group-hover:text-blue-300 transition-colors">
                        Explore Macro Adoption
                      </h3>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        Identify market-wide penetration trends (e.g., lumbar, ventilation, 2nd-row ottoman) across 700+ trims.
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs font-medium text-blue-400 group-hover:text-blue-300">
                    <span>Open Executive Overview</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>

                {/* Step 2 */}
                <div
                  onClick={() =>
                    onOpenWindow('winloss', paneNumber, false, {
                      targetModelPattern: 'cr-v',
                      compModelPattern: 'rav4',
                    })
                  }
                  className="bg-slate-900/90 border border-slate-800 hover:border-amber-500/50 rounded-xl p-4.5 cursor-pointer transition-all hover:shadow-xl hover:shadow-amber-500/5 group flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="w-7 h-7 rounded-lg bg-amber-600/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-bold text-xs font-mono">
                        02
                      </span>
                      <span className="text-[10px] uppercase font-mono tracking-wider text-slate-500 group-hover:text-amber-400 transition-colors">
                        Step 2 · Compare Trims
                      </span>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white group-hover:text-amber-300 transition-colors">
                        Head-to-Head Benchmark
                      </h3>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        Score CR-V Sport Touring directly against RAV4 Limited across 22 seating features and price tiers.
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs font-medium text-amber-400 group-hover:text-amber-300">
                    <span>Run CR-V vs RAV4 Audit</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>

                {/* Step 3 */}
                <div
                  onClick={onOpenGraphDashboard}
                  className="bg-slate-900/90 border border-slate-800 hover:border-rose-500/50 rounded-xl p-4.5 cursor-pointer transition-all hover:shadow-xl hover:shadow-rose-500/5 group flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="w-7 h-7 rounded-lg bg-rose-600/20 text-rose-400 border border-rose-500/30 flex items-center justify-center font-bold text-xs font-mono">
                        03
                      </span>
                      <span className="text-[10px] uppercase font-mono tracking-wider text-slate-500 group-hover:text-rose-400 transition-colors">
                        Step 3 · Export Deck
                      </span>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white group-hover:text-rose-300 transition-colors">
                        Build Charts & Export Slides
                      </h3>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        Build custom bar/line charts, click <span className="text-rose-400 font-semibold">+ Save to slides</span>, and export a native PowerPoint deck.
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs font-medium text-rose-400 group-hover:text-rose-300">
                    <span>Open Graph Studio</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              </div>

              {/* Direct Window Jump Grid */}
              <div className="pt-2">
                <div className="text-[11px] uppercase tracking-wider font-mono text-slate-500 text-center mb-3">
                  Or Jump Directly to Any Analytic Window
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {ALL_WINDOWS.map(win => {
                    const { Icon } = win
                    return (
                      <button
                        key={win.id}
                        onClick={() => onOpenWindow(win.id, paneNumber, false, win.presetConfig)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900/80 hover:bg-slate-850 hover:text-white text-slate-300 rounded-lg border border-slate-800 text-xs cursor-pointer transition-colors shadow-2xs"
                      >
                        <Icon className="w-3.5 h-3.5 text-blue-400" />
                        <span>{win.title}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
