import { BarChart3, Columns2, Database, Plus, Trophy, X, FileText, ArrowRight, Sparkles } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'
import { useState } from 'react'
import type { WindowId, WindowConfig } from '../../types/workspace'
import { ALL_WINDOWS, PRESET_LAUNCH_CARDS } from './windowRegistry'

/** What the tab strip needs to draw one tab. */
export interface PaneTab {
  key: string
  title: string
  Icon?: ComponentType<{ className?: string }>
}

interface EditorPaneProps {
  /** 1-based position of this pane among the open panes. */
  paneNumber: number
  paneCount: number
  /** Relative width; panes share the row in proportion to their sizes. */
  size: number
  isFocused: boolean
  onFocus: () => void
  tabs: PaneTab[]
  activeKey: string | null
  onSelectTab: (key: string | null) => void
  onCloseTab: (key: string) => void
  onCloseAll: () => void
  onSplit: () => void
  onClosePane: () => void
  /** A tab is being dragged somewhere in the workspace (it can be dropped on any pane's strip). */
  isDragging: boolean
  onTabDragStart: (index: number) => void
  /** Drop at `index` in this pane, or at the end when null. */
  onTabDrop: (index: number | null) => void
  onTabDragEnd: () => void
  onOpenWindow: (id: WindowId, pane?: number, split?: boolean, config?: WindowConfig) => void
  /** The active tab's window, or null for the welcome screen. */
  content: ReactNode
  renderLanding?: () => ReactNode
}

export default function EditorPane({
  paneNumber,
  paneCount,
  size,
  isFocused,
  onFocus,
  tabs,
  activeKey,
  onSelectTab,
  onCloseTab,
  onCloseAll,
  onSplit,
  onClosePane,
  isDragging,
  onTabDragStart,
  onTabDrop,
  onTabDragEnd,
  onOpenWindow,
  content,
  renderLanding,
}: EditorPaneProps) {
  // Where a dragged tab would land in this pane's strip (a tab index, 'end', or nothing).
  const [dropAt, setDropAt] = useState<number | 'end' | null>(null)
  const isSplit = paneCount > 1
  const showContent = activeKey !== null

  return (
    <div
      onMouseDownCapture={onFocus}
      style={{ flexGrow: size, flexBasis: 0 }}
      className={`flex flex-col min-w-0 min-h-0 bg-slate-900 overflow-hidden${isSplit && isFocused ? ' theme-focused-pane' : ''}`}
    >
      {/* Tab strip segment. Every pane's segment is the same height, so side by side they read as one
          strip with a divider line between panes. Hidden on the chat landing (its own screen, not a tab)
          and on an unsplit screen with no tabs. */}
      {!renderLanding && (tabs.length > 0 || isSplit) && <div
        className={`h-9 bg-slate-950 flex items-stretch justify-between border-b border-slate-800 shrink-0 select-none${isDragging && dropAt === 'end' ? ' theme-drop-zone' : ''}`}
        onDragOver={e => {
          if (!isDragging) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.dropEnd) setDropAt('end')
        }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null) }}
        onDrop={e => {
          e.preventDefault()
          onTabDrop(typeof dropAt === 'number' ? dropAt : null)
          setDropAt(null)
        }}
      >
        <div className="flex items-stretch min-w-0 overflow-x-auto">
          {tabs.map((tab, index) => {
            const active = activeKey === tab.key
            const Icon = tab.Icon ?? FileText
            return (
              <div
                key={tab.key}
                draggable
                onDragStart={e => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', tab.key)
                  onTabDragStart(index)
                }}
                onDragOver={e => {
                  if (!isDragging) return
                  e.preventDefault()
                  e.stopPropagation()
                  setDropAt(index)
                }}
                onDragEnd={() => { setDropAt(null); onTabDragEnd() }}
                onClick={() => onSelectTab(tab.key)}
                title={`${tab.title} (drag to reorder or move to another pane)`}
                className={`shrink-0 px-3 flex items-center gap-2 border-r border-slate-800 cursor-pointer text-xs relative group transition-colors ${
                  active
                    ? 'theme-active-tab bg-slate-900 text-white font-medium'
                    : 'bg-slate-950 text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                {/* Drop marker: the dragged tab lands before this one */}
                {isDragging && dropAt === index && <span aria-hidden="true" className="absolute top-1 bottom-1 left-0 w-0.5 bg-blue-500" />}
                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-blue-400' : 'text-slate-500'}`} />
                <span className="whitespace-nowrap">{tab.title}</span>
                <button
                  onClick={e => {
                    e.stopPropagation()
                    onCloseTab(tab.key)
                  }}
                  className="w-4 h-4 rounded flex items-center justify-center text-[10px] text-slate-500 hover:text-white hover:bg-slate-800 cursor-pointer opacity-60 group-hover:opacity-100 transition-opacity"
                  title={`Close ${tab.title} (Ctrl+W)`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )
          })}

          {/* '+' Button: open the welcome screen in this pane to pick another window */}
          <button
            onClick={e => {
              e.stopPropagation()
              onSelectTab(null)
            }}
            className="shrink-0 px-2.5 text-xs text-slate-400 hover:text-white hover:bg-slate-900 cursor-pointer transition-colors"
            title="Open the welcome screen"
            aria-label="Open the welcome screen"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {/* Empty strip space: dropping a tab here moves it to the end of this pane */}
          <div data-drop-end="true" className="flex-1 min-w-6" />
        </div>

        {/* Pane controls: icons only, so narrow panes keep the strip on one line */}
        <div className="flex shrink-0 items-center gap-0.5 px-1.5 text-slate-400">
          {tabs.length > 0 && !isSplit && (
            <button
              onClick={onCloseAll}
              className="px-2 py-0.5 hover:text-rose-400 hover:bg-slate-900 rounded cursor-pointer text-[11px] font-mono transition-colors"
              title="Close all windows"
            >
              Close All
            </button>
          )}
          <button
            onClick={onSplit}
            className="p-1 hover:text-white hover:bg-slate-900 rounded cursor-pointer transition-colors"
            title="Split screen: open another pane next to this one (click again for more)"
            aria-label="Split screen"
          >
            <Columns2 className="w-3.5 h-3.5" />
          </button>
          {isSplit && (
            <button
              onClick={onClosePane}
              className="p-1 hover:text-white hover:bg-slate-900 rounded cursor-pointer transition-colors"
              title="Close this pane"
              aria-label="Close this pane"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>}

      {/* Pane Content Viewport */}
      <div className={`flex-1 overflow-y-auto ${showContent ? 'theme-view bg-[#f8fafc] text-slate-800' : 'bg-slate-950 text-slate-100'}`}>
        {showContent ? (
          content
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
