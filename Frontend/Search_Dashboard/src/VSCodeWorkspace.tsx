import { useEffect, useState, useMemo, useRef } from 'react'
import type { WindowId, SplitMode, ActivityId, BottomPanelTab, WindowConfig } from './types/workspace'
import { ALL_WINDOWS, type MenuName } from './components/workspace/windowRegistry'

// Windows
import DataTable from './DataTable'
import GraphsPage from './GraphsPage'
import GraphDashboard from './GraphDashboard'
import GraphBuilderPage from './GraphBuilderPage'
import DatabaseView from './DatabaseView'
import SeatInsights from './SeatInsights'
import WinLossBenchmark from './WinLossBenchmark'
import PriceTierAnalysis from './PriceTierAnalysis'
import TrimSpecDeepDive from './TrimSpecDeepDive'
import VerbatimsPage from './VerbatimsPage'
import RawDataView from './components/windows/RawDataView'

// Shell UI Components
import TitleBar from './components/workspace/TitleBar'
import ActivityBar from './components/workspace/ActivityBar'
import StatusBar from './components/workspace/StatusBar'
import EditorPane from './components/workspace/EditorPane'
import BottomPanel from './components/workspace/BottomPanel'
import CommandPalette from './components/workspace/CommandPalette'
import IngestModal from './components/workspace/IngestModal'

// Sidebars
import ChatbotSidebar from './ChatbotSidebar'
import ExplorerSidebar from './components/sidebar/ExplorerSidebar'
import FiltersSidebar from './components/sidebar/FiltersSidebar'
import EvidenceSidebar from './components/sidebar/EvidenceSidebar'

import type { Row } from './features'

export default function VSCodeWorkspace() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)
  const [lastRefreshed, setLastRefreshed] = useState('Just now')

  // Top Menu Dropdowns
  const [activeMenu, setActiveMenu] = useState<MenuName | null>(null)
  const menuBarRef = useRef<HTMLDivElement>(null)

  // Layout & Windows State - Start with sidebar open and zero tabs
  const [activeActivity, setActiveActivity] = useState<ActivityId>('chat')
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // Editor Tabs & Split Panes - Zero windows open on startup / reload
  const [openTabsPane1, setOpenTabsPane1] = useState<WindowId[]>([])
  const [activeWindowPane1, setActiveWindowPane1] = useState<WindowId | null>(null)

  const [splitMode, setSplitMode] = useState<SplitMode>('none')
  const [openTabsPane2, setOpenTabsPane2] = useState<WindowId[]>([])
  const [activeWindowPane2, setActiveWindowPane2] = useState<WindowId | null>(null)

  const hasOpenTabs = openTabsPane1.length > 0 || openTabsPane2.length > 0

  // Preset Configurations for Windows
  const [windowConfigs, setWindowConfigs] = useState<Partial<Record<WindowId, WindowConfig>>>({})
  const [configVersions, setConfigVersions] = useState<Record<string, number>>({})

  // Pane Add Dropdown State
  const [addDropdownPane1, setAddDropdownPane1] = useState(false)
  const [addDropdownPane2, setAddDropdownPane2] = useState(false)

  // Bottom Panel (Terminal / Evidence Drawer)
  const [bottomPanelOpen, setBottomPanelOpen] = useState(false)
  const [bottomPanelTab, setBottomPanelTab] = useState<BottomPanelTab>('evidence')
  const [inspectedCell, setInspectedCell] = useState<{ row: Row; field: string } | null>(null)

  // Global Quick Modals
  const [showIngestModal, setShowIngestModal] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [commandSearch, setCommandSearch] = useState('')

  // Full-screen chat shown when no tabs are open; its X closes it to the home screen
  const [chatLandingOpen, setChatLandingOpen] = useState(true)

  // "Copilot is still here" popup next to the chat button, shown after the chat closes itself
  const [chatHint, setChatHint] = useState(false)
  useEffect(() => {
    if (!chatHint) return
    const timer = setTimeout(() => setChatHint(false), 8000)
    return () => clearTimeout(timer)
  }, [chatHint])

  // Global Filter State
  const [globalMaker, setGlobalMaker] = useState('')
  const [globalYear, setGlobalYear] = useState('')

  // Fetch dataset rows from /api/features with automated retry
  useEffect(() => {
    const controller = new AbortController()
    ;(async () => {
      setLoading(true)
      setError('')
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const all: Row[] = []
          for (;;) {
            const res = await fetch(`/api/features?offset=${all.length}&limit=500`, { signal: controller.signal })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const page = (await res.json()).rows as Row[]
            if (!Array.isArray(page) || !page.length) break
            all.push(...page)
          }
          if (!controller.signal.aborted) {
            setRows(all)
            setError('')
            setLoading(false)
            return
          }
        } catch (e: any) {
          if (controller.signal.aborted) return
          if (attempt === 2) {
            setError(String(e?.message || e))
          } else {
            await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
          }
        }
      }
      if (!controller.signal.aborted) setLoading(false)
    })()
    return () => controller.abort()
  }, [refreshCount])

  // Click outside to close menus and dropdowns
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setActiveMenu(null)
      }
      setAddDropdownPane1(false)
      setAddDropdownPane2(false)
    }
    window.addEventListener('click', handleOutsideClick)
    return () => window.removeEventListener('click', handleOutsideClick)
  }, [])

  // Keyboard shortcuts (Ctrl+B, Ctrl+P, Ctrl+W, Ctrl+J)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmd = e.ctrlKey || e.metaKey

      if (isCmd && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        setSidebarOpen(prev => !prev)
      }
      if (isCmd && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        setCommandPaletteOpen(prev => !prev)
      }
      if (isCmd && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        setBottomPanelOpen(prev => !prev)
      }
      if (isCmd && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        closeActiveWindow(1)
      }
      if (e.key === 'Escape') {
        setActiveMenu(null)
        setCommandPaletteOpen(false)
        setAddDropdownPane1(false)
        setAddDropdownPane2(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeWindowPane1, openTabsPane1])

  const makes = useMemo(() => [...new Set(rows.map(r => String(r.maker ?? '')).filter(Boolean))].sort(), [rows])
  const years = useMemo(() => [...new Set(rows.map(r => String(r.my ?? '')).filter(Boolean))].sort().reverse(), [rows])

  function handleRefreshDb() {
    setRefreshCount(c => c + 1)
    setLastRefreshed(new Date().toLocaleTimeString())
  }

  // Window Management Functions
  function openWindow(
    windowId: WindowId,
    pane: 1 | 2 = 1,
    split = false,
    config?: WindowConfig
  ) {
    setActiveMenu(null)
    setAddDropdownPane1(false)
    setAddDropdownPane2(false)

    // Store custom or default preset config for this window
    const resolvedConfig =
      config ??
      windowConfigs[windowId] ??
      ALL_WINDOWS.find(w => w.id === windowId)?.presetConfig
    if (resolvedConfig) {
      setWindowConfigs(prev => ({ ...prev, [windowId]: resolvedConfig }))
      setConfigVersions(prev => ({ ...prev, [windowId]: (prev[windowId] || 0) + 1 }))
    }

    // Leaving the full-screen chat (e.g. from a menu): it closes rather than docking, and a hint points
    // to where it lives. Leaving the home screen needs no hint, since the chat was not open.
    const hadNoTabs = openTabsPane1.length === 0 && openTabsPane2.length === 0
    if (hadNoTabs) {
      setActiveActivity('chat')
      if (chatLandingOpen) setChatHint(true)
    }

    if (split) {
      if (splitMode === 'none') setSplitMode('horizontal')
      if (!openTabsPane2.includes(windowId)) setOpenTabsPane2(prev => [...prev, windowId])
      setActiveWindowPane2(windowId)
      return
    }

    if (pane === 1) {
      if (!openTabsPane1.includes(windowId)) {
        setOpenTabsPane1(prev => [...prev, windowId])
      }
      setActiveWindowPane1(windowId)
    } else {
      if (!openTabsPane2.includes(windowId)) {
        setOpenTabsPane2(prev => [...prev, windowId])
      }
      setActiveWindowPane2(windowId)
    }
  }

  function closeTab(pane: 1 | 2, windowId: WindowId) {
    if (pane === 1) {
      const remaining = openTabsPane1.filter(id => id !== windowId)
      setOpenTabsPane1(remaining)
      if (activeWindowPane1 === windowId) {
        setActiveWindowPane1(remaining.length > 0 ? remaining[remaining.length - 1] : null)
      }
      if (remaining.length === 0 && openTabsPane2.length === 0) {
        setSidebarOpen(false)
      }
    } else {
      const remaining = openTabsPane2.filter(id => id !== windowId)
      setOpenTabsPane2(remaining)
      if (activeWindowPane2 === windowId) {
        setActiveWindowPane2(remaining.length > 0 ? remaining[remaining.length - 1] : null)
      }
      if (remaining.length === 0) {
        setSplitMode('none')
      }
      if (remaining.length === 0 && openTabsPane1.length === 0) {
        setSidebarOpen(false)
      }
    }
  }

  function closeActiveWindow(pane: 1 | 2 = 1) {
    setActiveMenu(null)
    if (pane === 1 && activeWindowPane1) {
      closeTab(1, activeWindowPane1)
    } else if (pane === 2 && activeWindowPane2) {
      closeTab(2, activeWindowPane2)
    }
  }

  function closeAllWindows(pane?: 1 | 2) {
    setActiveMenu(null)
    if (!pane || pane === 1) {
      setOpenTabsPane1([])
      setActiveWindowPane1(null)
    }

    if (!pane || pane === 2) {
      setOpenTabsPane2([])
      setActiveWindowPane2(null)
      if (splitMode !== 'none') setSplitMode('none')
    }
    setSidebarOpen(false)
  }

  function goHome() {
    closeAllWindows()
  }

  function closeChatLanding() {
    setChatLandingOpen(false)
    setChatHint(true)
  }

  // Picking an option in the chat opens it and closes the chat; the hint shows how to get back.
  function openFromChat(windowId: WindowId, split?: boolean, config?: WindowConfig) {
    openWindow(windowId, 1, split, config)
    setSidebarOpen(false)
    setChatHint(true)
  }

  function openAllWindows(pane: 1 | 2 = 1) {
    setActiveMenu(null)
    const allIds: WindowId[] = ALL_WINDOWS.map(w => w.id)
    const allPresets: Partial<Record<WindowId, WindowConfig>> = {}
    ALL_WINDOWS.forEach(w => {
      if (w.presetConfig) allPresets[w.id] = w.presetConfig
    })
    setWindowConfigs(prev => ({ ...prev, ...allPresets }))

    if (pane === 1) {
      setOpenTabsPane1(allIds)
      setActiveWindowPane1('insights')
    } else {
      setOpenTabsPane2(allIds)
      setActiveWindowPane2('insights')
    }
  }

  function handleOpenEvidence(r: Row, f: string) {
    setInspectedCell({ row: r, field: f })
    setBottomPanelOpen(true)
    setBottomPanelTab('evidence')
  }

  function renderWindowComponent(windowId: WindowId | null) {
    if (!windowId) return null
    const cfg = windowConfigs[windowId] ?? ALL_WINDOWS.find(w => w.id === windowId)?.presetConfig ?? {}
    const v = configVersions[windowId] || 0
    const compKey = `${windowId}_v${v}_${refreshCount}`

    switch (windowId) {
      case 'insights':
        return (
          <SeatInsights
            key={compKey}
            rows={rows}
            initialMaker={cfg.maker}
            initialYear={cfg.year ?? '2025'}
            initialSegment={cfg.segment}
          />
        )
      case 'graphdashboard':
        return <GraphDashboard key={compKey} onOpen={id => openWindow('builder', 1, false, { graphSessionId: id })} />
      case 'database':
        return <DatabaseView key={compKey} rows={rows} onCreateSections={() => openWindow('graphdashboard', 1, false)} />
      case 'winloss':
        return (
          <WinLossBenchmark
            key={compKey}
            rows={rows}
            onOpenEvidence={handleOpenEvidence}
            targetModelPattern={cfg.targetModelPattern ?? 'cr-v'}
            compModelPattern={cfg.compModelPattern ?? 'rav4'}
          />
        )
      case 'pricetier':
        return (
          <PriceTierAnalysis
            key={compKey}
            rows={rows}
            initialMake={cfg.maker}
          />
        )
      case 'specsheet':
        return (
          <TrimSpecDeepDive
            key={compKey}
            rows={rows}
            onOpenEvidence={handleOpenEvidence}
            initialMake={cfg.maker ?? 'Honda'}
            initialModel={cfg.model ?? 'CR-V'}
            initialSearch={cfg.searchTerm}
          />
        )
      case 'raw':
        return (
          <RawDataView
            key={compKey}
            rows={rows}
            onOpenEvidence={handleOpenEvidence}
            initialSearch={cfg.searchTerm}
            initialMaker={cfg.maker}
            initialModel={cfg.model}
          />
        )
      case 'builder':
        if (cfg.graphSessionId) {
          return (
            <GraphBuilderPage
              key={compKey}
              sessionId={cfg.graphSessionId}
              onDashboard={() => openWindow('graphdashboard', 1, false)}
            />
          )
        }
        return (
          <GraphsPage
            key={compKey}
            rows={rows}
            initialXAxis={cfg.graphX ?? (cfg.graphCars?.length ? 'model' : 'maker')}
            initialYAxis={cfg.graphY ?? 'msrp'}
            initialChartKind={cfg.graphKind ?? 'bar'}
            initialChartSort={cfg.graphSort ?? 'value-desc'}
            initialCars={cfg.graphCars}
          />
        )
      case 'table':
        return (
          <DataTable
            key={compKey}
            rows={rows}
            initialManufacturer={cfg.manufacturer ?? ''}
            initialFeature={cfg.feature ?? ''}
          />
        )
      case 'verbatims':
        return (
          <VerbatimsPage
            key={compKey}
            initialTopic={cfg.topic ?? 'cushion'}
            initialSentiment={cfg.sentiment ?? 'negative'}
          />
        )
      default:
        return null
    }
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-900 text-slate-200 font-sans antialiased select-none">
      {/* 1. Top Title Bar & Menu Dropdowns */}
      <TitleBar
        activeMenu={activeMenu}
        setActiveMenu={setActiveMenu}
        menuBarRef={menuBarRef}
        openWindow={openWindow}
        openAllWindows={openAllWindows}
        closeActiveWindow={closeActiveWindow}
        closeAllWindows={closeAllWindows}
        splitMode={splitMode}
        setSplitMode={setSplitMode}
        setSidebarOpen={setSidebarOpen}
        bottomPanelOpen={bottomPanelOpen}
        setBottomPanelOpen={setBottomPanelOpen}
        setBottomPanelTab={setBottomPanelTab}
        setGlobalMaker={setGlobalMaker}
        setGlobalYear={setGlobalYear}
        setShowIngestModal={setShowIngestModal}
        handleRefreshDb={handleRefreshDb}
        setActiveActivity={setActiveActivity}
        setCommandPaletteOpen={setCommandPaletteOpen}
        totalRows={rows.length}
        onHome={goHome}
      />

      {/* Main Workspace Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* 2. Left Activity Bar */}
        <ActivityBar
          activeActivity={activeActivity}
          setActiveActivity={setActiveActivity}
          sidebarOpen={sidebarOpen}
          setSidebarOpen={setSidebarOpen}
          totalRows={rows.length}
          hasOpenTabs={hasOpenTabs}
          chatLandingOpen={!hasOpenTabs && chatLandingOpen}
          onShowChatLanding={() => setChatLandingOpen(true)}
          showChatHint={chatHint}
          onDismissChatHint={() => setChatHint(false)}
        />

        {/* Primary Side Bar (Collapsible, 340px) */}
        {sidebarOpen && (hasOpenTabs || activeActivity !== 'chat') && (
          <aside className="w-80 sm:w-88 bg-slate-950 border-r border-slate-800 flex flex-col shrink-0 overflow-hidden z-10 animate-in fade-in duration-100">
            {activeActivity === 'chat' && (
              <ChatbotSidebar
                rows={rows}
                onOpenWindow={openFromChat}
                onApplyFilter={mk => {
                  if (mk) setGlobalMaker(mk)
                  openFromChat('table')
                }}
                onClose={() => setSidebarOpen(false)}
                workspaceContext={{
                  active_window: activeWindowPane1,
                  split_mode: splitMode,
                  focused_vehicle:
                    activeWindowPane1 && windowConfigs[activeWindowPane1]
                      ? {
                          maker: windowConfigs[activeWindowPane1]?.maker || globalMaker || undefined,
                          model: windowConfigs[activeWindowPane1]?.model || undefined,
                          my: windowConfigs[activeWindowPane1]?.year || globalYear || undefined,
                        }
                      : globalMaker || globalYear
                      ? {
                          maker: globalMaker || undefined,
                          my: globalYear || undefined,
                        }
                      : null,
                  global_filters: { maker: globalMaker, year: globalYear },
                }}
                onRefreshData={handleRefreshDb}
              />
            )}

            {activeActivity === 'explorer' && (
              <ExplorerSidebar
                openTabsPane1={openTabsPane1}
                openTabsPane2={openTabsPane2}
                splitMode={splitMode}
                onOpenWindow={openWindow}
                onOpenAllWindows={openAllWindows}
                onClose={() => setSidebarOpen(false)}
                totalRows={rows.length}
                totalMakes={makes.length}
              />
            )}

            {activeActivity === 'filters' && (
              <FiltersSidebar
                makes={makes}
                years={years}
                globalMaker={globalMaker}
                setGlobalMaker={setGlobalMaker}
                globalYear={globalYear}
                setGlobalYear={setGlobalYear}
                onOpenWindow={openWindow}
                onClose={() => setSidebarOpen(false)}
              />
            )}

            {activeActivity === 'evidence' && (
              <EvidenceSidebar
                inspectedCell={inspectedCell}
                onClearCell={() => setInspectedCell(null)}
                onClose={() => setSidebarOpen(false)}
              />
            )}
          </aside>
        )}

        {/* 3. Main Workbench (Editor Area + Split Panes) */}
        <main className="flex-1 flex flex-col overflow-hidden bg-slate-900">
          {error && (
            <div className="bg-rose-950/90 border-b border-rose-800 text-rose-200 px-3 py-1.5 flex items-center justify-between text-xs font-mono shrink-0">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-400 inline-block animate-pulse" />
                <span>Backend connection warning: {error}</span>
              </span>
              <button
                onClick={handleRefreshDb}
                className="px-2 py-0.5 bg-rose-700 hover:bg-rose-600 text-white rounded text-[11px] cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
          {/* Main Editor Panes Container */}
          <div className={`flex-1 flex ${splitMode === 'vertical' ? 'flex-col' : 'flex-row'} overflow-hidden`}>
              {/* Pane 1 (Primary Editor) */}
              <EditorPane
                paneNumber={1}
                openTabs={openTabsPane1}
                activeWindow={activeWindowPane1}
                setActiveWindow={setActiveWindowPane1}
                onCloseTab={closeTab}
                onCloseAll={closeAllWindows}
                onOpenWindow={openWindow}
                addDropdownOpen={addDropdownPane1}
                setAddDropdownOpen={setAddDropdownPane1}
                splitMode={splitMode}
                setSplitMode={setSplitMode}
                renderContent={renderWindowComponent}
                renderLanding={
                  !hasOpenTabs && chatLandingOpen
                    ? () => (
                        <ChatbotSidebar
                          rows={rows}
                          onOpenWindow={openFromChat}
                          onApplyFilter={mk => {
                            if (mk) setGlobalMaker(mk)
                            openFromChat('table')
                          }}
                          workspaceContext={{
                            active_window: activeWindowPane1,
                            split_mode: splitMode,
                            focused_vehicle:
                              activeWindowPane1 && windowConfigs[activeWindowPane1]
                                ? {
                                    maker: windowConfigs[activeWindowPane1]?.maker || globalMaker || undefined,
                                    model: windowConfigs[activeWindowPane1]?.model || undefined,
                                    my: windowConfigs[activeWindowPane1]?.year || globalYear || undefined,
                                  }
                                : globalMaker || globalYear
                                ? {
                                    maker: globalMaker || undefined,
                                    my: globalYear || undefined,
                                  }
                                : null,
                            global_filters: { maker: globalMaker, year: globalYear },
                          }}
                          onRefreshData={handleRefreshDb}
                          isLanding={true}
                          onClose={closeChatLanding}
                        />
                      )
                    : undefined
                }
              />

              {/* Pane 2 (Secondary Split Editor) */}
              {splitMode !== 'none' && (
                <EditorPane
                  paneNumber={2}
                  openTabs={openTabsPane2}
                  activeWindow={activeWindowPane2}
                  setActiveWindow={setActiveWindowPane2}
                  onCloseTab={closeTab}
                  onCloseAll={closeAllWindows}
                  onOpenWindow={openWindow}
                  addDropdownOpen={addDropdownPane2}
                  setAddDropdownOpen={setAddDropdownPane2}
                  splitMode={splitMode}
                  setSplitMode={setSplitMode}
                  renderContent={renderWindowComponent}
                />
              )}
            </div>

          {/* 4. Bottom Panel Drawer (VS Code Terminal / Evidence Dock) */}
          <BottomPanel
            isOpen={bottomPanelOpen}
            activeTab={bottomPanelTab}
            setActiveTab={setBottomPanelTab}
            onClose={() => setBottomPanelOpen(false)}
            inspectedCell={inspectedCell}
            onClearCell={() => setInspectedCell(null)}
            lastRefreshed={lastRefreshed}
            totalRows={rows.length}
            totalMakes={makes.length}
          />
        </main>
      </div>

      {/* 5. VS Code Bottom Status Bar (24px) */}
      <StatusBar
        totalRows={rows.length}
        splitMode={splitMode}
        globalMaker={globalMaker}
        bottomPanelOpen={bottomPanelOpen}
        setBottomPanelOpen={setBottomPanelOpen}
      />

      {/* Command Palette Window (Ctrl+P) */}
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        commandSearch={commandSearch}
        setCommandSearch={setCommandSearch}
        onOpenWindow={openWindow}
      />

      {/* URL Ingestion Window Modal */}
      <IngestModal isOpen={showIngestModal} onClose={() => setShowIngestModal(false)} />
    </div>
  )
}
