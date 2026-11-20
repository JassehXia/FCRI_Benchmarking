import {
  Search,
  X,
  Columns2,
  PanelLeft,
  Terminal,
  Check,
  CircleHelp,
} from 'lucide-react'
import type { RefObject } from 'react'
import type { WindowId, SplitMode, ActivityId } from '../../types/workspace'
import { ALL_WINDOWS, MENUS, type MenuName } from './windowRegistry'
import SlidesPanel from '../../SlidesPanel'
import ThemeToggle from '../../ThemeToggle'
import ProfileMenu from '../../ProfileMenu'
import { goToHomeScreen } from '../../profile'

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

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
  onShowTutorial: () => void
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
  onShowTutorial,
}: TitleBarProps) {
  return (
    <header className="theme-titlebar h-9 bg-slate-950 text-slate-300 flex items-center justify-between px-3 text-xs select-none border-b border-slate-800 shrink-0 z-30">
      {/* App Branding & Menu Bar */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1">
          {/* Honda logo: back to the start screen (the accounts), with the app and its tabs kept underneath */}
          <button type="button" onClick={goToHomeScreen} aria-label="Go to the start screen" title="Start screen"
            className="flex items-center px-1.5 py-1 rounded hover:bg-slate-900 cursor-pointer">
            {/* Honda wordmark: the official logo file when it is added as public/honda-logo.svg, otherwise typed in a
                close match (heavy, upright, extra-wide letters) */}
            <img src="/honda-logo.svg" alt="Honda" className="honda-logo-img" onError={event => { event.currentTarget.hidden = true; (event.currentTarget.nextElementSibling as HTMLElement | null)?.removeAttribute('hidden') }} />
            <span hidden className="honda-wordmark theme-brand">HONDA</span>
          </button>
          <span className="h-4 w-px bg-slate-700" aria-hidden="true" />
          {/* The name: the app's Home tab, without closing any tabs */}
          <button type="button" onClick={onHome} aria-label="Go to FCRI Benchmarking Studio home" title="Home"
            className="px-1.5 py-0.5 rounded hover:bg-slate-900 cursor-pointer font-bold text-white tracking-wide text-xs">
            FCRI Benchmarking Studio
          </button>
        </div>
      </div>

      {/* Search bar: opens the search panel (windows, makes and models) */}
      <button
        type="button"
        onClick={() => setCommandPaletteOpen(true)}
        data-tour="command-bar"
        aria-label={`Search (${IS_MAC ? "⌘" : "Ctrl"}+P)`}
        className="hidden md:flex items-center gap-2 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg px-3 py-1.5 w-80 max-w-sm text-slate-500 hover:text-slate-300 cursor-text transition-colors shadow-2xs"
      >
        <Search className="w-3.5 h-3.5 shrink-0" />
        <span className="flex-1 text-left text-xs font-sans">Search</span>
        <kbd className="shrink-0 rounded border border-slate-700 px-1.5 text-[10px] font-mono text-slate-500">{IS_MAC ? "⌘ P" : "Ctrl P"}</kbd>
      </button>

      {/* Right Controls */}
      <div className="flex items-center gap-2 text-slate-400">
        <button
          onClick={onShowTutorial}
          data-tour="tutorial-button"
          className="p-1.5 hover:text-white hover:bg-slate-900 rounded-lg cursor-pointer transition-colors"
          title="Show Tutorial"
          aria-label="Show tutorial"
        >
          <CircleHelp className="w-4 h-4" />
        </button>
        <ThemeToggle />
        <SlidesPanel />
        {/* Profile circle: the very top-right corner */}
        <ProfileMenu />
      </div>
    </header>
  )
}
