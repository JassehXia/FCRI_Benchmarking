import { Fragment, memo, useEffect, useState, useMemo, useRef, type ReactNode } from 'react'
import { Database, Home } from 'lucide-react'
import type { WindowId, SplitMode, ActivityId, BottomPanelTab, WindowConfig } from './types/workspace'
import { ALL_WINDOWS, type MenuName } from './components/workspace/windowRegistry'

// Windows
import GraphDashboard, { GRAPH_SESSIONS_EVENT, getGraphSession } from './GraphDashboard'
import GraphBuilderPage from './GraphBuilderPage'
import SeatInsights from './SeatInsights'
import WinLossBenchmark from './WinLossBenchmark'
import VerbatimsPage from './VerbatimsPage'
import FeaturePictures from './FeaturePictures'

// Shell UI Components
import TitleBar from './components/workspace/TitleBar'
import ActivityBar from './components/workspace/ActivityBar'
import StatusBar from './components/workspace/StatusBar'
import EditorPane, { HomeScreen, type PaneTab } from './components/workspace/EditorPane'
import BottomPanel from './components/workspace/BottomPanel'
import CommandPalette from './components/workspace/CommandPalette'
import IngestModal from './components/workspace/IngestModal'
import Tutorial, { tutorialSeen } from './Tutorial'

// Sidebars
import ChatbotSidebar, { type ScrapeRequest } from './ChatbotSidebar'
import TabErrorBoundary from './components/workspace/TabErrorBoundary'
import { SCRAPE_FINISHED } from './components/chat/chatStore'
import { EditHost, ROW_SAVED, START_SCRAPE, type RowSaved } from './editing'
import type { ScrapeForm } from './components/chat/StartScrapeModal'
import ExplorerSidebar from './components/sidebar/ExplorerSidebar'
import FiltersSidebar from './components/sidebar/FiltersSidebar'

import type { Row } from './features'

const GLOBAL_FILTERS_KEY = 'fcri.globalFilters'
function readGlobalFilters(): { maker: string; year: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(GLOBAL_FILTERS_KEY) ?? 'null')
    return { maker: typeof saved?.maker === 'string' ? saved.maker : '', year: typeof saved?.year === 'string' ? saved.year : '' }
  } catch {
    return { maker: '', year: '' }
  }
}

/** One open tab. SubSets get one tab each (keyed by session); other windows have one tab per pane. */
type Tab = {
  key: string
  windowId: WindowId
  config?: WindowConfig
  /** Bumped when the tab is reopened with new settings, which remounts its window. */
  version: number
  /** It took another tab's place (Home turned into the picked window): it appears at full size, without growing in. */
  replaced?: boolean
}

/** One editor pane: its tabs, the visible one, and its share of the row's width. */
type Pane = {
  id: number
  tabs: Tab[]
  active: string | null
  size: number
}

const tabKey = (windowId: WindowId, config?: WindowConfig) =>
  windowId === 'builder' && config?.graphSessionId ? `builder:${config.graphSessionId}` : windowId

/** Panes are never narrower than this share of the row while resizing. */
const MIN_PANE_SHARE = 0.12
/** How narrow and how wide the side panel can be dragged (px; also never past 60% of the window). */
const SIDEBAR_MIN = 320
const SIDEBAR_MAX = 900

export default function VSCodeWorkspace() {
  const [rows, setRows] = useState<Row[]>([])
  // When data was last scraped or added: the newest created / updated time on any record (ISO text sorts by time)
  const lastAdded = useMemo(() => rows.reduce<string>((latest, row) => {
    const r = row as Record<string, unknown>
    for (const value of [r.updated_at, r.created_at]) if (typeof value === 'string' && value > latest) latest = value
    return latest
  }, ''), [rows])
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
  // The side panel (Adam, Global Filters, Workbench) opens at its usual width and can be dragged wider or narrower;
  // closing it forgets the drag (the panel is removed and comes back fresh), so it always reopens at the usual width.
  const sidebarRef = useRef<HTMLElement>(null)
  // The dragged width is set on the panel itself (once per frame), not kept in React state, so the rest of the
  // workspace never re-renders while dragging or on release. A see-through cover over the page keeps the
  // cursor from selecting text or lighting up rows and buttons it passes over.
  function startSidebarResize(e: { preventDefault: () => void; clientX: number }) {
    const panel = sidebarRef.current
    if (!panel) return
    e.preventDefault()
    const startX = e.clientX
    const startWidth = panel.getBoundingClientRect().width
    const max = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, window.innerWidth * 0.6))
    let width = startWidth
    let frame = 0
    const cover = document.createElement('div')
    cover.className = 'side-panel-drag-cover'
    document.body.appendChild(cover)
    panel.classList.add('is-resizing')
    const move = (ev: MouseEvent) => {
      width = Math.round(Math.min(Math.max(startWidth + ev.clientX - startX, SIDEBAR_MIN), max))
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; panel.style.width = `${width}px` })
    }
    const stop = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stop)
      window.removeEventListener('blur', stop)
      cancelAnimationFrame(frame)
      cover.remove()
      panel.classList.remove('is-resizing')
      panel.style.width = `${width}px`
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
    window.addEventListener('blur', stop)
  }

  // Editor panes: any number, side by side with draggable dividers. Each keeps its own tabs, so two
  // panes can show different SubSets or the same window with different settings.
  // Zero windows open on startup / reload.
  const nextPaneId = useRef(1)
  const newPane = (size = 1): Pane => ({ id: nextPaneId.current++, tabs: [], active: null, size })
  // The home screen is a tab like the others: the app opens on it, and it stays open beside the windows opened from it
  const homePane = (): Pane => ({ ...newPane(), tabs: [{ key: 'home', windowId: 'home', version: 0 }], active: 'home' })
  const [panes, setPanes] = useState<Pane[]>(() => [homePane()])
  const [focusedPane, setFocusedPane] = useState(0)
  const splitMode: SplitMode = panes.length > 1 ? 'horizontal' : 'none'
  const focused = panes[Math.min(focusedPane, panes.length - 1)]
  const focusedTab = focused.tabs.find(t => t.key === focused.active)

  // Windows other than Home (the Home tab alone counts as nothing open yet)
  const hasOpenTabs = panes.some(p => p.tabs.some(t => t.windowId !== 'home'))

  // A tab being dragged (from which pane and position), for reordering and moving between panes
  const [draggedTab, setDraggedTab] = useState<{ pane: number; index: number } | null>(null)
  const panesRowRef = useRef<HTMLDivElement>(null)

  // SubSet tab titles come from saved sessions; re-render when one is renamed
  const [, setSessionsVersion] = useState(0)
  useEffect(() => {
    const refresh = () => setSessionsVersion(v => v + 1)
    window.addEventListener(GRAPH_SESSIONS_EVENT, refresh)
    return () => window.removeEventListener(GRAPH_SESSIONS_EVENT, refresh)
  }, [])

  // Bottom Panel (Terminal / Evidence Drawer)
  const [bottomPanelOpen, setBottomPanelOpen] = useState(false)
  const [bottomPanelTab, setBottomPanelTab] = useState<BottomPanelTab>('evidence')
  const [inspectedCell, setInspectedCell] = useState<{ row: Row; field: string } | null>(null)

  // Global Quick Modals
  const [showIngestModal, setShowIngestModal] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [commandSearch, setCommandSearch] = useState('')

  // Walkthrough: opens by itself on this browser's first visit; the title bar's ? button replays it
  const [tutorialOpen, setTutorialOpen] = useState(() => !tutorialSeen())
  function showTutorial() {
    setActiveMenu(null)
    setCommandPaletteOpen(false)
    setTutorialOpen(true)
  }

  // Full-screen chat, shown when no tabs are open and Adam is opened from the side bar button; the app
  // starts on the home screen instead. Its X closes it back to the home screen.
  const [chatLandingOpen, setChatLandingOpen] = useState(false)

  // "Adam is still here" popup next to the chat button: shown when the app opens (or, on a first visit,
  // once the tutorial closes, so it is not hidden behind it) and after the chat closes itself
  const [chatHint, setChatHint] = useState(() => tutorialSeen())
  useEffect(() => {
    if (!chatHint) return
    const timer = setTimeout(() => setChatHint(false), 8000)
    return () => clearTimeout(timer)
  }, [chatHint])

  // Global Filter State
  // Global filters: kept per browser so they survive a reload
  const [globalMaker, setGlobalMaker] = useState(() => readGlobalFilters().maker)
  const [globalYear, setGlobalYear] = useState(() => readGlobalFilters().year)
  useEffect(() => {
    try { localStorage.setItem(GLOBAL_FILTERS_KEY, JSON.stringify({ maker: globalMaker, year: globalYear })) } catch { /* private window: kept for this visit only */ }
  }, [globalMaker, globalYear])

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

  // A manual edit or new trim replaces / joins the shared rows in place, so open windows keep their state.
  useEffect(() => {
    const onSaved = (e: Event) => {
      const { row } = (e as CustomEvent<RowSaved>).detail
      setRows(prev => prev.some(r => r.id === row.id) ? prev.map(r => (r.id === row.id ? row : r)) : [...prev, row])
    }
    window.addEventListener(ROW_SAVED, onSaved)
    return () => window.removeEventListener(ROW_SAVED, onSaved)
  }, [])

  // "Save & scrape the rest" in the trim form: open the chat, which runs the scrape and shows its progress.
  const [scrapeRequest, setScrapeRequest] = useState<ScrapeRequest | null>(null)
  useEffect(() => {
    const onScrape = (e: Event) => {
      setActiveActivity('chat')
      setSidebarOpen(true)
      setScrapeRequest({ id: Date.now(), form: (e as CustomEvent<ScrapeForm>).detail })
    }
    window.addEventListener(START_SCRAPE, onScrape)
    return () => window.removeEventListener(START_SCRAPE, onScrape)
  }, [])

  // A scrape saved data (it may have run with the chat closed): reload the records.
  useEffect(() => {
    const onFinished = () => setRefreshCount(c => c + 1)
    window.addEventListener(SCRAPE_FINISHED, onFinished)
    return () => window.removeEventListener(SCRAPE_FINISHED, onFinished)
  }, [])

  // Click outside to close menus and dropdowns
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setActiveMenu(null)
      }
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
        closeActiveWindow()
      }
      if (e.key === 'Escape') {
        setActiveMenu(null)
        setCommandPaletteOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [panes, focusedPane])

  const makes = useMemo(() => [...new Set(rows.map(r => String(r.maker ?? '')).filter(Boolean))].sort(), [rows])
  const years = useMemo(() => [...new Set(rows.map(r => String(r.my ?? '')).filter(Boolean))].sort().reverse(), [rows])
  // Global filters (side bar). Windows with their own make / year controls get those set to the filter;
  // windows without them get only the matching records. Win / Loss compares two makes, so it follows the year only.
  const yearRows = useMemo(() => (globalYear ? rows.filter(r => String(r.my ?? '') === globalYear) : rows), [rows, globalYear])

  function handleRefreshDb() {
    setRefreshCount(c => c + 1)
    setLastRefreshed(new Date().toLocaleTimeString())
  }

  // Window Management Functions. Pane numbers are 1-based positions in `panes`.
  const paneIndex = (pane: number | undefined) => Math.min(Math.max((pane ?? focusedPane + 1) - 1, 0), panes.length - 1)

  function updatePane(index: number, update: (pane: Pane) => Pane) {
    setPanes(prev => prev.map((p, i) => (i === index ? update(p) : p)))
  }

  /** Removes the pane at `index`, giving its width to a neighbour; the last pane is never removed. */
  const withoutPane = (list: Pane[], index: number): Pane[] => {
    if (list.length <= 1) return [{ ...list[0], tabs: [], active: null, size: 1 }]
    const heir = index > 0 ? index - 1 : 1
    return list
      .map((p, i) => (i === heir ? { ...p, size: p.size + list[index].size } : p))
      .filter((_, i) => i !== index)
  }

  function openWindow(
    windowId: WindowId,
    pane?: number,
    split = false,
    config?: WindowConfig,
    /** A tab (the Home tab an option was picked on) that the opened window takes the place of. */
    replaceKey?: string
  ) {
    setActiveMenu(null)

    // Leaving the full-screen chat (e.g. from a menu): it closes rather than docking, and a hint points
    // to where it lives. Leaving the home screen needs no hint, since the chat was not open. The side panel
    // stays on what it shows (e.g. the Workbench a tab was opened from) until the user changes it.
    if (!hasOpenTabs && chatLandingOpen) setChatHint(true)

    const key = tabKey(windowId, config)
    // `split` opens the window in a new pane at the end; otherwise in the given (or focused) pane.
    const target = split ? panes.length : paneIndex(pane)
    setPanes(prev => {
      const list = split ? [...prev, newPane(prev[prev.length - 1].size)] : prev
      return list.map((p, i) => {
        if (i !== target) return p
        const existing = p.tabs.find(t => t.key === key)
        // Reopening with new settings replaces them (and remounts the window); otherwise just switch to it.
        const resolved = config ?? existing?.config ?? ALL_WINDOWS.find(w => w.id === windowId)?.presetConfig
        const tab: Tab = { key, windowId, config: resolved, version: existing ? existing.version + (config ? 1 : 0) : 0 }
        // Picked on the Home tab: the window takes Home's place in the row (or, if already open, Home just goes)
        if (replaceKey && replaceKey !== key && p.tabs.some(t => t.key === replaceKey)) {
          const tabs = existing
            ? p.tabs.filter(t => t.key !== replaceKey).map(t => (t.key === key ? tab : t))
            : p.tabs.map(t => (t.key === replaceKey ? { ...tab, replaced: true } : t))
          return { ...p, tabs, active: key }
        }
        return {
          ...p,
          // Home (from the + button) always moves to the end of the tab row; other windows keep their place
          tabs: windowId === 'home' ? [...p.tabs.filter(t => t.key !== key), tab] : existing ? p.tabs.map(t => (t.key === key ? tab : t)) : [...p.tabs, tab],
          active: key,
        }
      })
    })
    setFocusedPane(target)
  }

  /** Splits `pane` in two: the new, empty pane opens beside it on the welcome screen. */
  function splitPane(pane?: number) {
    const index = paneIndex(pane)
    setPanes(prev => {
      const half = prev[index].size / 2
      return [...prev.slice(0, index), { ...prev[index], size: half }, newPane(half), ...prev.slice(index + 1)]
    })
    setFocusedPane(index + 1)
  }

  function closePane(pane: number) {
    const index = paneIndex(pane)
    const remaining = withoutPane(panes, index)
    setPanes(remaining)
    setFocusedPane(f => Math.max(0, Math.min(f >= index ? f - 1 : f, remaining.length - 1)))
    if (!remaining.some(p => p.tabs.length)) setSidebarOpen(false)
  }

  function closeTab(pane: number, key: string) {
    const index = paneIndex(pane)
    const tabs = panes[index].tabs.filter(t => t.key !== key)
    // A split pane closes with its last tab; the only pane stays (and shows the home screen).
    if (!tabs.length && panes.length > 1) return closePane(pane)
    updatePane(index, cur => ({ ...cur, tabs, active: cur.active === key ? tabs[tabs.length - 1]?.key ?? null : cur.active }))
    if (!tabs.length && !panes.some((q, i) => i !== index && q.tabs.length)) setSidebarOpen(false)
  }

  /**
   * Moves a tab within its pane (reorder) or into another pane. A pane left empty by the move closes,
   * so dragging the only tab of a split pane back into the other pane returns to full screen.
   */
  function moveTab(from: { pane: number; index: number }, toPane: number, toIndex: number | null) {
    const src = from.pane - 1
    const dst = toPane - 1
    const tab = panes[src]?.tabs[from.index]
    if (!tab) return
    setPanes(prev => {
      let list = prev.map((p, i) => {
        if (i === src && i === dst) {
          const tabs = p.tabs.filter((_, j) => j !== from.index)
          const at = toIndex === null ? tabs.length : toIndex > from.index ? toIndex - 1 : toIndex
          tabs.splice(at, 0, tab)
          return { ...p, tabs, active: tab.key }
        }
        if (i === src) {
          const tabs = p.tabs.filter((_, j) => j !== from.index)
          return { ...p, tabs, active: p.active === tab.key ? tabs[tabs.length - 1]?.key ?? null : p.active }
        }
        if (i === dst) {
          const tabs = p.tabs.filter(t => t.key !== tab.key)
          tabs.splice(toIndex === null ? tabs.length : Math.min(toIndex, tabs.length), 0, tab)
          return { ...p, tabs, active: tab.key }
        }
        return p
      })
      if (src !== dst && !list[src].tabs.length) list = withoutPane(list, src)
      return list
    })
    setFocusedPane(src !== dst && panes[src].tabs.length === 1 && src < dst ? dst - 1 : dst)
  }

  /**
   * Drops a dragged tab on the left or right edge of a pane: a new pane opens on that side holding the tab.
   * The pane it came from closes if the move leaves it empty.
   */
  function splitWithTab(from: { pane: number; index: number }, toPane: number, side: 'left' | 'right') {
    const src = from.pane - 1
    const dst = toPane - 1
    const tab = panes[src]?.tabs[from.index]
    // A pane's only tab has nothing to split off from
    if (!tab || (src === dst && panes[src].tabs.length === 1)) return
    const at = side === 'left' ? dst : dst + 1
    const srcAfter = src >= at ? src + 1 : src
    const srcEmptied = panes[src].tabs.length === 1
    setPanes(prev => {
      const half = prev[dst].size / 2
      let list = prev.map((p, i) => {
        let next = i === dst ? { ...p, size: half } : p
        if (i === src) {
          const tabs = next.tabs.filter((_, j) => j !== from.index)
          next = { ...next, tabs, active: next.active === tab.key ? tabs[tabs.length - 1]?.key ?? null : next.active }
        }
        return next
      })
      list = [...list.slice(0, at), { ...newPane(half), tabs: [tab], active: tab.key }, ...list.slice(at)]
      if (srcEmptied) list = withoutPane(list, srcAfter)
      return list
    })
    setFocusedPane(srcEmptied && srcAfter < at ? at - 1 : at)
  }

  /** Drags the divider after pane `index`, trading width between it and the next pane. */
  function startResize(index: number, e: { preventDefault: () => void; clientX: number }) {
    e.preventDefault()
    const row = panesRowRef.current
    if (!row) return
    const total = panes.reduce((sum, p) => sum + p.size, 0)
    const pair = panes[index].size + panes[index + 1].size
    const startX = e.clientX
    const startLeft = panes[index].size
    const width = row.getBoundingClientRect().width
    const move = (ev: MouseEvent) => {
      const delta = ((ev.clientX - startX) / width) * total
      const min = MIN_PANE_SHARE * total
      const left = Math.min(Math.max(startLeft + delta, min), pair - min)
      setPanes(prev => prev.map((p, i) => (i === index ? { ...p, size: left } : i === index + 1 ? { ...p, size: pair - left } : p)))
    }
    const stop = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stop)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
  }

  function closeActiveWindow(pane?: number) {
    setActiveMenu(null)
    const active = panes[paneIndex(pane)].active
    if (active) closeTab(paneIndex(pane) + 1, active)
  }

  /** With a pane: closes that pane's windows (and the pane itself when split). Without: back to one empty pane. */
  function closeAllWindows(pane?: number) {
    setActiveMenu(null)
    if (pane !== undefined && panes.length > 1) return closePane(pane)
    setPanes([homePane()])
    setFocusedPane(0)
    setSidebarOpen(false)
  }

  /** View menu layout: one pane (merging every pane's tabs into it), or side by side. */
  function setSplitLayout(mode: SplitMode) {
    if (mode !== 'none') {
      if (panes.length === 1) splitPane(1)
      return
    }
    setPanes(prev => {
      const tabs = prev.flatMap(p => p.tabs).filter((t, i, all) => all.findIndex(o => o.key === t.key) === i)
      return [{ ...prev[0], tabs, active: (prev[focusedPane] ?? prev[0]).active ?? tabs[0]?.key ?? null, size: 1 }]
    })
    setFocusedPane(0)
  }

  /** The Honda logo / title: show the home screen in the focused pane, keeping every open tab (and split pane).
   *  Switches to that pane's Home tab where it already has one (where it sits), otherwise opens one. */
  function goHome() {
    setActiveMenu(null)
    setChatLandingOpen(false)
    const index = paneIndex(undefined)
    const home = panes[index]?.tabs.find(t => t.windowId === 'home')
    if (home) updatePane(index, cur => ({ ...cur, active: home.key }))
    else openWindow('home', index + 1)
  }

  function closeChatLanding() {
    setChatLandingOpen(false)
    setChatHint(true)
  }

  // Picking an option in the chat opens it and closes the chat; the hint shows how to get back.
  function openFromChat(windowId: WindowId, split?: boolean, config?: WindowConfig) {
    openWindow(windowId, undefined, split, config)
    setSidebarOpen(false)
    setChatHint(true)
  }

  function openAllWindows(pane?: number) {
    setActiveMenu(null)
    const tabs: Tab[] = ALL_WINDOWS.map(w => ({ key: tabKey(w.id, w.presetConfig), windowId: w.id, config: w.presetConfig, version: 0 }))
    updatePane(paneIndex(pane), cur => ({ ...cur, tabs, active: 'insights' }))
  }

  /** Tab strip label and icon: SubSets show their own name ("Graph 1"), other windows their title. */
  function tabView(tab: Tab): PaneTab {
    if (tab.windowId === 'home') return { key: tab.key, title: 'Home', Icon: Home }
    const win = ALL_WINDOWS.find(w => w.id === tab.windowId)
    const sessionId = tab.windowId === 'builder' ? tab.config?.graphSessionId : undefined
    return {
      key: tab.key,
      title: sessionId ? getGraphSession(sessionId)?.title || 'Graph' : win?.title ?? tab.windowId,
      Icon: sessionId ? Database : win?.Icon,
      replaced: tab.replaced,
    }
  }

  function handleOpenEvidence(r: Row, f: string) {
    setInspectedCell({ row: r, field: f })
    setBottomPanelOpen(true)
    setBottomPanelTab('evidence')
  }

  // Open tabs only redraw when something they show changes (see KeptTab), so the actions they hold go through
  // these, which always call the latest version
  const latest = useRef({ openWindow, handleOpenEvidence })
  latest.current = { openWindow, handleOpenEvidence }
  const openWindowNow: typeof openWindow = (...args) => latest.current.openWindow(...args)
  const openEvidenceNow: typeof handleOpenEvidence = (...args) => latest.current.handleOpenEvidence(...args)

  function renderTab(tab: Tab | undefined, paneNumber: number) {
    if (!tab) return null
    const { windowId } = tab
    const cfg = tab.config ?? ALL_WINDOWS.find(w => w.id === windowId)?.presetConfig ?? {}
    const compKey = `${tab.key}_v${tab.version}_${refreshCount}`

    switch (windowId) {
      case 'home':
        return <HomeScreen key={compKey} paneNumber={paneNumber} onOpenWindow={(id, pane, split, config) => openWindowNow(id, pane, split, config, split ? undefined : tab.key)} />
      case 'insights':
        return (
          <SeatInsights
            key={compKey}
            globalMaker={globalMaker}
            globalYear={globalYear}
          />
        )
      case 'graphdashboard':
        return <GraphDashboard key={compKey} onOpen={id => openWindowNow('builder', paneNumber, false, { graphSessionId: id })} />
      case 'winloss':
        return (
          <WinLossBenchmark
            key={compKey}
            rows={yearRows}
            onOpenEvidence={openEvidenceNow}
            targetModelPattern={cfg.targetModelPattern ?? 'cr-v'}
            compModelPattern={cfg.compModelPattern ?? 'rav4'}
          />
        )
      case 'raw':
        return (
          // The Database is the SubSet page's data view over every record, with the same Add section system
          <GraphBuilderPage
            key={compKey}
            mode="database"
            focusMaker={cfg.maker}
            focusModel={cfg.model}
            focusYear={cfg.year}
            globalFilters={{ maker: globalMaker, year: globalYear }}
            onOpenGraphs={() => openWindowNow('graphdashboard', paneNumber, false)}
          />
        )
      case 'builder':
        // A saved graph opened from Graphs; without one there is nothing to show, so Graphs opens instead.
        if (cfg.graphSessionId) {
          return (
            <GraphBuilderPage
              key={compKey}
              sessionId={cfg.graphSessionId}
              globalFilters={{ maker: globalMaker, year: globalYear }}
              onDashboard={() => openWindowNow('graphdashboard', paneNumber, false)}
            />
          )
        }
        return <GraphDashboard key={compKey} onOpen={id => openWindowNow('builder', paneNumber, false, { graphSessionId: id })} />
      case 'verbatims':
        return (
          <VerbatimsPage
            key={`${tab.key}_v${tab.version}`}
            initialTopic={cfg.topic ?? 'cushion'}
            initialSentiment={cfg.sentiment ?? 'negative'}
            initialMake={cfg.maker ?? globalMaker}
            initialModel={cfg.model}
            initialYear={cfg.year ?? globalYear}
          />
        )
      case 'pictures':
        return <FeaturePictures key={compKey} />
      default:
        return null
    }
  }

  // What Adam sees: the window in the focused pane and any global filters.
  const focusedConfig = focusedTab?.config
  const workspaceContext = {
    active_window: focusedTab && focusedTab.windowId !== 'home' ? focusedTab.windowId : null,
    split_mode: splitMode,
    focused_vehicle: focusedConfig
      ? {
          maker: focusedConfig.maker || globalMaker || undefined,
          model: focusedConfig.model || undefined,
          my: focusedConfig.year || globalYear || undefined,
        }
      : globalMaker || globalYear
      ? {
          maker: globalMaker || undefined,
          my: globalYear || undefined,
        }
      : null,
    global_filters: { maker: globalMaker, year: globalYear },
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
        setSplitMode={setSplitLayout}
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
        onShowTutorial={showTutorial}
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
          onCloseChatLanding={() => setChatLandingOpen(false)}
          showChatHint={chatHint}
          onDismissChatHint={() => setChatHint(false)}
        />

        {/* Primary Side Bar (Collapsible, 340px) */}
        {sidebarOpen && (hasOpenTabs || activeActivity !== 'chat') && (
          <aside
            ref={sidebarRef}
            className={`w-80 sm:w-88 relative bg-slate-950 border-r border-slate-800 flex flex-col shrink-0 overflow-hidden z-10 animate-in fade-in duration-100`}
          >
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize side panel"
              title="Drag to resize (double-click for the usual width)"
              onMouseDown={startSidebarResize}
              onDoubleClick={() => { if (sidebarRef.current) sidebarRef.current.style.width = '' }}
              className="side-panel-resizer"
            />
            {activeActivity === 'chat' && (
              <ChatbotSidebar
                rows={rows}
                onOpenWindow={openFromChat}
                onApplyFilter={mk => {
                  openFromChat('raw', false, mk ? { maker: mk } : undefined)
                }}
                onClose={() => setSidebarOpen(false)}
                workspaceContext={workspaceContext}
                scrapeRequest={scrapeRequest}
              />
            )}

            {activeActivity === 'explorer' && (
              <ExplorerSidebar
                openTabsPane1={panes[0].tabs.map(t => t.windowId)}
                openTabsPane2={panes.slice(1).flatMap(p => p.tabs.map(t => t.windowId))}
                splitMode={splitMode}
                onOpenWindow={openWindow}
                onOpenAllWindows={openAllWindows}
                onClose={() => setSidebarOpen(false)}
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
          {/* Main Editor Panes: columns side by side, each with its own tab-strip segment. A divider between
              columns runs through the strip and the content, and can be dragged to resize. */}
          <div ref={panesRowRef} className="flex-1 flex flex-row overflow-hidden">
            {panes.map((pane, index) => (
              <Fragment key={pane.id}>
                {index > 0 && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize panes"
                    title="Drag to resize"
                    onMouseDown={e => startResize(index - 1, e)}
                    className="pane-divider"
                  />
                )}
                <EditorPane
                  paneNumber={index + 1}
                  paneCount={panes.length}
                  size={pane.size}
                  isFocused={index === focusedPane}
                  onFocus={() => setFocusedPane(index)}
                  tabs={pane.tabs.map(tabView)}
                  activeKey={pane.active}
                  onSelectTab={key => updatePane(index, cur => ({ ...cur, active: key }))}
                  onCloseTab={key => closeTab(index + 1, key)}
                  onCloseAll={() => closeAllWindows(index + 1)}
                  onSplit={() => splitPane(index + 1)}
                  onClosePane={() => closePane(index + 1)}
                  isDragging={draggedTab !== null}
                  onTabDragStart={tabIndex => setDraggedTab({ pane: index + 1, index: tabIndex })}
                  dragPreview={draggedTab && panes[draggedTab.pane - 1]?.tabs[draggedTab.index]
                    ? { ...tabView(panes[draggedTab.pane - 1].tabs[draggedTab.index]), fromPane: draggedTab.pane, fromIndex: draggedTab.index }
                    : null}
                  onTabDrop={toIndex => {
                    if (draggedTab) moveTab(draggedTab, index + 1, toIndex)
                    setDraggedTab(null)
                  }}
                  onTabSplit={side => {
                    if (draggedTab) splitWithTab(draggedTab, index + 1, side)
                    setDraggedTab(null)
                  }}
                  onTabDragEnd={() => setDraggedTab(null)}
                  onOpenWindow={openWindow}
                  // Every open tab stays mounted (only the active one is shown), so switching back is instant: no reload, same scroll and settings
                  content={pane.tabs.map(t => <KeptTab key={t.key} tab={t} active={t.key === pane.active} title={tabView(t).title}
                    deps={[index + 1, globalMaker, globalYear, refreshCount, t.windowId === 'winloss' ? yearRows : null]}
                    render={() => renderTab(t, index + 1)} />)}
                  renderLanding={
                    panes.length === 1 && !hasOpenTabs && chatLandingOpen
                      ? () => (
                          <ChatbotSidebar
                            rows={rows}
                            onOpenWindow={openFromChat}
                            onApplyFilter={mk => {
                              openFromChat('raw', false, mk ? { maker: mk } : undefined)
                            }}
                            workspaceContext={workspaceContext}
                            isLanding={true}
                            onClose={closeChatLanding}
                          />
                        )
                      : undefined
                  }
                />
              </Fragment>
            ))}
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

      <EditHost />

      {/* 5. VS Code Bottom Status Bar (24px) */}
      <StatusBar
        totalRows={rows.length}
        lastAdded={lastAdded}
        onViewScrape={job => openWindow('raw', undefined, false, { maker: job.brand, model: job.model, year: job.year ? String(job.year) : undefined })}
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
        onShowTutorial={showTutorial}
      />

      {/* URL Ingestion Window Modal */}
      <IngestModal isOpen={showIngestModal} onClose={() => setShowIngestModal(false)} />

      <Tutorial
        open={tutorialOpen}
        onClose={() => {
          setTutorialOpen(false)
          setChatHint(true)
        }}
      />
    </div>
  )
}

/**
 * One open tab's page. Every open tab stays mounted (only the active one shows), and redrawing them all whenever
 * anything in the workspace changed made opening a tab (e.g. Home with "+") stall mid-animation. Showing or hiding
 * a tab now only toggles it; its page redraws only when the tab itself or something it uses changes (`deps`: its
 * pane, the global filters, a data refresh, the rows Wins and Losses is given).
 */
function KeptTab({ active, ...page }: { tab: unknown; active: boolean; title: string; deps: unknown[]; render: () => ReactNode }) {
  return <div hidden={!active} className="tab-view"><KeptPage {...page} /></div>
}
const KeptPage = memo(function KeptPage({ title, render }: { tab: unknown; title: string; deps: unknown[]; render: () => ReactNode }) {
  return <TabErrorBoundary name={title}>{render()}</TabErrorBoundary>
}, (a, b) => a.tab === b.tab && a.title === b.title &&
  a.deps.length === b.deps.length && a.deps.every((d, i) => Object.is(d, b.deps[i])))
