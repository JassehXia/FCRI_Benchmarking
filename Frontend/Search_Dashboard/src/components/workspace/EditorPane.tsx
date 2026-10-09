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
        ) : (
          /* Empty Canvas State */
          <div className="h-full bg-slate-950 flex flex-col items-center justify-center text-center p-6 select-none">
            <div className="w-12 h-12 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500 mb-3 shadow-xs">
              <FileText className="w-6 h-6 text-slate-500" />
            </div>
            <p className="text-sm font-semibold text-slate-200">
              {paneNumber === 1 ? 'All Windows Closed' : 'No Window Open in Split Pane'}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">
              Open a workbench window from the top <b>View</b> menu, sidebar explorer, or choose below:
            </p>
            <div className="flex flex-wrap justify-center gap-2 mt-4 max-w-md">
              {ALL_WINDOWS.map(win => {
                const { Icon } = win
                return (
                  <button
                    key={win.id}
                    onClick={() => onOpenWindow(win.id, paneNumber, false, win.presetConfig)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg border border-slate-800 text-xs cursor-pointer shadow-2xs transition-colors"
                  >
                    <Icon className="w-3.5 h-3.5 text-blue-400" />
                    <span>Open {win.title}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
