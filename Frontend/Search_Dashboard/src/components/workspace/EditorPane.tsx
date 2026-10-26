import { BarChart3, Columns2, Database, Rows2, Plus, Trophy, X, FileText, ArrowRight, Sparkles } from 'lucide-react'
import type { WindowId, SplitMode, WindowConfig } from '../../types/workspace'
import { ALL_WINDOWS, PRESET_LAUNCH_CARDS } from './windowRegistry'
import type { ReactNode } from 'react'

interface EditorPaneProps {
  paneNumber: 1 | 2
  openTabs: WindowId[]
  activeWindow: WindowId | null
  setActiveWindow: (id: WindowId | null) => void
  onCloseTab: (pane: 1 | 2, id: WindowId) => void
  onCloseAll: (pane: 1 | 2) => void
  onOpenWindow: (id: WindowId, pane?: 1 | 2, split?: boolean, config?: WindowConfig) => void
  addDropdownOpen: boolean
  setAddDropdownOpen: (open: boolean) => void
  splitMode: SplitMode
  setSplitMode: (mode: SplitMode) => void
  renderContent: (windowId: WindowId | null) => ReactNode
  renderLanding?: () => ReactNode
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
}: EditorPaneProps) {
  return (
    <div
      className={`flex-1 flex flex-col min-w-0 min-h-0 bg-slate-900 overflow-hidden ${
        paneNumber === 1 && splitMode !== 'none' ? 'border-r border-slate-800' : ''
      }`}
    >
      {/* Tab Header Bar (hidden on the chat landing, which is its own screen, not a tab, and when no tabs are open) */}
      {!renderLanding && openTabs.length > 0 && <div className="h-9 bg-slate-950 flex items-center justify-between border-b border-slate-800 overflow-x-auto shrink-0 select-none">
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
                    ? 'theme-active-tab bg-slate-900 text-white font-medium'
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
                setActiveWindow(null)
                setAddDropdownOpen(false)
              }}
              className="px-2.5 py-1 text-xs text-slate-400 hover:text-white hover:bg-slate-900 cursor-pointer transition-colors"
              title="Open the welcome screen"
              aria-label="Open the welcome screen"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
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
      </div>}

      {/* Pane Content Viewport */}
      <div className={`flex-1 overflow-y-auto ${activeWindow ? 'theme-view bg-[#f8fafc] text-slate-800' : 'bg-slate-950 text-slate-100'}`}>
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
                  Explore the FCRI benchmark data
                </h1>
                <p className="text-xs sm:text-sm text-slate-400">
                  Pick a view below, or ask the Copilot anything.
                </p>
              </div>

              {/* Main Workflow Cards (the same three options as the chat's quick actions) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(
                  [
                    { id: 'insights', title: 'Insights', label: 'Macro View', Icon: BarChart3, tone: 'home-card-insights', config: { maker: '', year: '2025' } },
                    { id: 'winloss', title: 'Wins and Losses', label: 'Comparisons', Icon: Trophy, tone: 'home-card-wins', config: { targetModelPattern: 'cr-v', compModelPattern: 'rav4' } },
                    { id: 'database', title: 'Database', label: 'All Records', Icon: Database, tone: 'home-card-database', config: undefined },
                  ] satisfies { id: WindowId; title: string; label: string; Icon: typeof BarChart3; tone: string; config?: WindowConfig }[]
                ).map(({ id, title, label, Icon, tone, config }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onOpenWindow(id, paneNumber, false, config)}
                    className={`home-card ${tone} group relative overflow-hidden rounded-2xl p-5 min-h-40 text-left flex flex-col justify-between cursor-pointer transition-all duration-200 hover:-translate-y-1`}
                  >
                    {/* Oversized faint icon for texture */}
                    <Icon
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-6 -bottom-6 w-36 h-36 text-white/10 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6"
                    />
                    <div className="relative flex items-center justify-between">
                      <span className="w-10 h-10 rounded-xl bg-white/15 ring-1 ring-white/25 flex items-center justify-center">
                        <Icon className="w-5 h-5 text-white" />
                      </span>
                      <span className="text-[10px] uppercase font-mono tracking-wider px-2 py-0.5 rounded-full bg-white/15 text-white/90">
                        {label}
                      </span>
                    </div>
                    <div className="relative flex items-end justify-between gap-2">
                      <h3 className="text-lg font-bold tracking-tight text-white">{title}</h3>
                      <span className="w-8 h-8 shrink-0 rounded-full bg-white/20 flex items-center justify-center transition-all group-hover:bg-white/30 group-hover:translate-x-0.5">
                        <ArrowRight className="w-4 h-4 text-white" />
                      </span>
                    </div>
                  </button>
                ))}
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
