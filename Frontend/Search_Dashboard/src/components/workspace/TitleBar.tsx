import {
  BarChart3,
  FileCode,
  FolderCode,
  Search,
  Minus,
  Square,
  X,
  Printer,
  Globe,
  Sparkles,
  Columns2,
  Rows2,
  PanelLeft,
  Terminal,
  Check,
  RefreshCw,
  FileSearch,
  CheckCircle2,
  Bot,
} from 'lucide-react'
import type { RefObject } from 'react'
import type { WindowId, SplitMode, ActivityId } from '../../types/workspace'
import { ALL_WINDOWS, MENUS, type MenuName } from './windowRegistry'
import SlidesPanel from '../../SlidesPanel'

interface TitleBarProps {
  activeMenu: MenuName | null
  setActiveMenu: (menu: MenuName | null) => void
  menuBarRef: RefObject<HTMLDivElement | null>
  openWindow: (windowId: WindowId, pane?: 1 | 2, split?: boolean) => void
  openAllWindows: (pane?: 1 | 2) => void
  closeActiveWindow: (pane?: 1 | 2) => void
  closeAllWindows: (pane?: 1 | 2) => void
  splitMode: SplitMode
  setSplitMode: (mode: SplitMode) => void
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean | ((prev: boolean) => boolean)) => void
  bottomPanelOpen: boolean
  setBottomPanelOpen: (open: boolean | ((prev: boolean) => boolean)) => void
  setBottomPanelTab: (tab: 'evidence' | 'health' | 'terminal') => void
  setGlobalMaker: (maker: string) => void
  setGlobalYear: (year: string) => void
  setShowIngestModal: (show: boolean) => void
  handleRefreshDb: () => void
  setActiveActivity: (act: ActivityId) => void
  setCommandPaletteOpen: (open: boolean) => void
  totalRows?: number
  onHome: () => void
}

export default function TitleBar({
  activeMenu,
  setActiveMenu,
  menuBarRef,
  openWindow,
  openAllWindows,
  closeActiveWindow,
  closeAllWindows,
  splitMode,
  setSplitMode,
  sidebarOpen,
  setSidebarOpen,
  bottomPanelOpen,
  setBottomPanelOpen,
  setBottomPanelTab,
  setGlobalMaker,
  setGlobalYear,
  setShowIngestModal,
  handleRefreshDb,
  setActiveActivity,
  setCommandPaletteOpen,
  totalRows,
  onHome,
}: TitleBarProps) {
  return (
    <header className="h-9 bg-slate-950 text-slate-300 flex items-center justify-between px-3 text-xs select-none border-b border-slate-800 shrink-0 z-30">
      {/* App Branding & Menu Bar */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onHome}
          aria-label="Go to FCRI Benchmarking Studio home"
          className="flex items-center gap-2 px-1.5 py-0.5 rounded hover:bg-slate-900 cursor-pointer"
        >
          <div className="p-1 bg-blue-600/20 text-blue-400 rounded border border-blue-500/30">
            <BarChart3 className="w-3.5 h-3.5" />
          </div>
          <span className="font-bold text-white tracking-wide text-xs">FCRI Benchmarking Studio</span>
        </button>

        {/* Studio Menu Bar */}
        <div ref={menuBarRef} className="flex items-center space-x-0.5 relative">
          {MENUS.map(menu => {
            const isOpen = activeMenu === menu
            return (
              <div key={menu} className="relative">
                <button
                  onClick={e => {
                    e.stopPropagation()
                    setActiveMenu(isOpen ? null : menu)
                  }}
                  onMouseEnter={() => {
                    if (activeMenu) setActiveMenu(menu)
                  }}
                  className={`px-2.5 py-1 rounded text-xs cursor-pointer transition-colors ${
                    isOpen ? 'bg-slate-800 text-white font-medium' : 'hover:bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {menu}
                </button>

                {/* Dropdown Content */}
                {isOpen && (
                  <div
                    onClick={e => e.stopPropagation()}
                    className="absolute top-full left-0 mt-0.5 w-60 bg-[#252526] border border-[#454545] rounded-md shadow-2xl py-1 text-xs text-[#cccccc] z-50 animate-in fade-in select-none"
                  >
                    {menu === 'File' && (
                      <>
                        <div className="px-3 py-1 text-[10px] uppercase font-mono font-bold text-[#858585]">
                          Open Benchmark Window
                        </div>
                        {ALL_WINDOWS.map(win => {
                          const { Icon } = win
                          return (
                            <button
                              key={win.id}
                              onClick={() => openWindow(win.id, 1)}
                              className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer"
                            >
                              <span className="flex items-center gap-2">
                                <Icon className="w-3.5 h-3.5 text-[#007acc]" />
                                <span>{win.title}</span>
                              </span>
                              <span className="text-[10px] text-[#858585]">{win.shortcut}</span>
                            </button>
                          )
                        })}
                        <div className="my-1 border-t border-[#3c3c3c]" />
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            openAllWindows(1)
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center gap-2 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                          <span>Open All Windows</span>
                        </button>
                        <button
                          onClick={() => closeActiveWindow(1)}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer text-amber-300"
                        >
                          <span className="flex items-center gap-2">
                            <X className="w-3.5 h-3.5" />
                            <span>Close Active Window</span>
                          </span>
                          <span className="text-[10px] text-[#858585]">Ctrl+W</span>
                        </button>
                        <button
                          onClick={() => closeAllWindows()}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center gap-2 cursor-pointer text-rose-400"
                        >
                          <X className="w-3.5 h-3.5 text-rose-400" />
                          <span>Close All Windows</span>
                        </button>
                        <div className="my-1 border-t border-[#3c3c3c]" />
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            window.print()
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center gap-2 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print / Export View</span>
                        </button>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setShowIngestModal(true)
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center gap-2 cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Ingest Webpage URL...</span>
                        </button>
                      </>
                    )}

                    {menu === 'View' && (
                      <>
                        <div className="px-3 py-1 text-[10px] uppercase font-mono font-bold text-[#858585]">
                          Open Window in Pane
                        </div>
                        {ALL_WINDOWS.map(win => {
                          const { Icon } = win
                          return (
                            <button
                              key={win.id}
                              onClick={() => openWindow(win.id, 1)}
                              className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer"
                            >
                              <span className="flex items-center gap-2">
                                <Icon className="w-3.5 h-3.5 text-[#007acc]" />
                                <span>{win.title}</span>
                              </span>
                              <span className="text-[10px] text-[#858585]">{win.shortcut}</span>
                            </button>
                          )
                        })}
                        <div className="my-1 border-t border-[#3c3c3c]" />
                        <div className="px-3 py-1 text-[10px] uppercase font-mono font-bold text-[#858585]">
                          Editor Split Layout
                        </div>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setSplitMode('none')
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer"
                        >
                          <span>Single Window Layout</span>
                          {splitMode === 'none' && <Check className="w-3.5 h-3.5 text-[#007acc]" />}
                        </button>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setSplitMode('horizontal')
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Columns2 className="w-3.5 h-3.5" />
                            <span>Split Window Right</span>
                          </span>
                          {splitMode === 'horizontal' && <Check className="w-3.5 h-3.5 text-[#007acc]" />}
                        </button>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setSplitMode('vertical')
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Rows2 className="w-3.5 h-3.5" />
                            <span>Split Window Down</span>
                          </span>
                          {splitMode === 'vertical' && <Check className="w-3.5 h-3.5 text-[#007acc]" />}
                        </button>
                        <div className="my-1 border-t border-[#3c3c3c]" />
                        <div className="px-3 py-1 text-[10px] uppercase font-mono font-bold text-[#858585]">
                          Toggles
                        </div>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setSidebarOpen(prev => !prev)
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <PanelLeft className="w-3.5 h-3.5" />
                            <span>Primary Side Bar (Copilot)</span>
                          </span>
                          <span className="text-[10px] text-[#858585]">Ctrl+B</span>
                        </button>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setBottomPanelOpen(prev => !prev)
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center justify-between cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Terminal className="w-3.5 h-3.5" />
                            <span>Bottom Panel (Evidence / Metrics)</span>
                          </span>
                          <span className="text-[10px] text-[#858585]">Ctrl+J</span>
                        </button>
                        <div className="my-1 border-t border-[#3c3c3c]" />
                        <button
                          onClick={() => closeAllWindows()}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white text-rose-400 cursor-pointer flex items-center gap-2"
                        >
                          <X className="w-3.5 h-3.5 text-rose-400" />
                          <span>Close All Windows</span>
                        </button>
                      </>
                    )}



                    {menu === 'Terminal' && (
                      <>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setBottomPanelOpen(true)
                            setBottomPanelTab('evidence')
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center gap-2 cursor-pointer"
                        >
                          <FileSearch className="w-3.5 h-3.5 text-blue-400" />
                          <span>Open Evidence Inspector</span>
                        </button>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setBottomPanelOpen(true)
                            setBottomPanelTab('health')
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center gap-2 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Open Dataset Health ({totalRows ?? 710} Trims)</span>
                        </button>
                        <button
                          onClick={() => {
                            setActiveMenu(null)
                            setBottomPanelOpen(true)
                            setBottomPanelTab('terminal')
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[#04395e] hover:text-white flex items-center gap-2 cursor-pointer"
                        >
                          <Terminal className="w-3.5 h-3.5 text-amber-400" />
                          <span>Open Decision Log</span>
                        </button>
                      </>
                    )}

                    {menu === 'Help' && (
                      <>
                        <div className="px-3 py-1 text-[10px] uppercase font-mono font-bold text-[#858585]">
                          Documentation
                        </div>
                        <div className="px-3 py-1.5 text-slate-300">
                          Supabase fcri_features Benchmarking Workspace
                        </div>
                        <div className="px-3 py-1 text-[11px] text-[#858585]">
                          Automotive Seating Insights v2.0
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Center Search / Command Palette Bar */}
      <div
        onClick={() => setCommandPaletteOpen(true)}
        className="hidden md:flex items-center gap-2 bg-slate-900 hover:bg-slate-850 border border-slate-800 rounded-lg px-3 py-1.5 w-80 max-w-sm text-slate-400 hover:text-slate-200 cursor-pointer transition-colors shadow-2xs"
      >
        <Search className="w-3.5 h-3.5 text-slate-500" />
        <span className="text-xs font-sans">Quick Command / Switch Window (Ctrl+P)</span>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-2 text-slate-400">
        <SlidesPanel />
        <button
          onClick={() => setSidebarOpen(prev => !prev)}
          className={`p-1.5 hover:text-white hover:bg-slate-900 rounded-lg cursor-pointer transition-colors ${
            sidebarOpen ? 'text-blue-400 bg-blue-500/10' : ''
          }`}
          title="Toggle Side Bar (Ctrl+B)"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => setBottomPanelOpen(prev => !prev)}
          className={`p-1.5 hover:text-white hover:bg-slate-900 rounded-lg cursor-pointer transition-colors ${
            bottomPanelOpen ? 'text-blue-400 bg-blue-500/10' : ''
          }`}
          title="Toggle Bottom Panel (Ctrl+J)"
        >
          <Terminal className="w-4 h-4" />
        </button>
      </div>
    </header>
  )
}
